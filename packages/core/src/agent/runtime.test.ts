import { describe, expect, it, vi } from "vitest";
import { createAgent } from "./runtime.js";
import type { AgentRuntimeOptions } from "./runtime.js";
import type { AgentEvent } from "./events.js";
import { createMemoryEngine } from "../memory/memory-engine.js";
import { InMemoryStore } from "../memory/in-memory-store.js";
import { createContextEngine } from "../context/context.js";
import { createActionRouter } from "../actions/action-router.js";
import { createAgentAction } from "../actions/create-action.js";
import { ACTION_TYPES } from "../actions/types.js";
import { createPrivacyGuard } from "../privacy/privacy-guard.js";
import {
  InvalidInputError,
  PrivacyBlockedError,
  RunInProgressError,
} from "../errors.js";
import type { ResponderInput } from "./responder.js";

function collectEvents(agent: ReturnType<typeof createAgent>): AgentEvent[] {
  const events: AgentEvent[] = [];
  agent.on((e) => events.push(e));
  return events;
}

describe("AgentRuntime", () => {
  it("runs the full 8-stage pipeline in order", async () => {
    const agent = createAgent({ userId: "u1" });
    const events = collectEvents(agent);

    const result = await agent.run("what should I cook tonight");

    expect(events.map((e) => e.type)).toEqual([
      "run_started",
      "context_captured",
      "memory_retrieved",
      "privacy_inspected",
      "response_generated",
      "actions_proposed",
      "action_executed",
      "readiness_scored",
      "run_completed",
    ]);
    expect(result.sessionId).toBe(agent.currentSession?.id);
    expect(result.response).toContain("what should I cook tonight");
  });

  it("saves proposed memories through the default handler", async () => {
    const agent = createAgent({ userId: "u1" });

    const first = await agent.run("I love jollof rice");
    expect(first.proposedActions.map((a) => a.type)).toEqual([
      ACTION_TYPES.saveMemory,
    ]);
    expect(first.actionRecords).toHaveLength(1);
    expect(first.actionRecords[0]).toMatchObject({ status: "succeeded" });

    // The saved memory is recalled on the next related run.
    const second = await agent.run("jollof rice again please");
    expect(second.memoriesUsed.length).toBeGreaterThan(0);
    expect(second.response).toContain("related memories");
  });

  it("redacts PII before the responder sees the input", async () => {
    const seen: ResponderInput[] = [];
    const agent = createAgent({
      userId: "u1",
      responder: (input) => {
        seen.push(input);
        return { text: "ok" };
      },
    });

    const result = await agent.run("email me at ada@example.com thanks");

    expect(seen[0]!.sanitizedInput).not.toContain("ada@example.com");
    expect(seen[0]!.sanitizedInput).toContain("[REDACTED:EMAIL]");
    expect(seen[0]!.findings).toBe(1);
    expect(result.privacy?.findings).toHaveLength(1);
    expect(result.response).not.toContain("ada@example.com");
  });

  it("feeds context and memories into the responder", async () => {
    const context = createContextEngine();
    context.set({ type: "device", key: "battery", value: 0.2 });
    const memory = createMemoryEngine();
    await memory.remember("u1", "prefers yoruba captions", { tags: ["lang"] });

    const seen: ResponderInput[] = [];
    const agent = createAgent({
      userId: "u1",
      context,
      memory,
      responder: (input) => {
        seen.push(input);
        return { text: "ok" };
      },
    });

    await agent.run("captions for the video");

    expect(seen[0]!.context?.signals).toContainEqual(
      expect.objectContaining({ type: "device", key: "battery", value: 0.2 }),
    );
    expect(seen[0]!.memories.length).toBeGreaterThan(0);
  });

  it("redacts sensitive context signals in snapshots", async () => {
    const context = createContextEngine();
    context.set({ type: "user", key: "name", value: "Ada", sensitive: true });

    const seen: ResponderInput[] = [];
    const agent = createAgent({
      userId: "u1",
      context,
      responder: (input) => {
        seen.push(input);
        return { text: "ok" };
      },
    });
    await agent.run("hello");

    const snapshotEvent = agent
      .currentSession!.events.find((e) => e.type === "context_captured");
    expect(snapshotEvent?.payload).toMatchObject({ signalCount: 1 });
    // The responder gets a snapshot too; sensitive values are redacted.
    expect(JSON.stringify(seen[0]!.context)).not.toContain("Ada");
  });

  it("blocks the run in privacy 'block' mode", async () => {
    const agent = createAgent({ userId: "u1", privacyMode: "block" });
    const events = collectEvents(agent);

    await expect(agent.run("my ssn is 123-45-6789")).rejects.toBeInstanceOf(
      PrivacyBlockedError,
    );

    expect(agent.currentSession?.status).toBe("failed");
    const types = events.map((e) => e.type);
    expect(types).toContain("run_failed");
    expect(types).not.toContain("run_completed");
    expect(types).not.toContain("response_generated");
    const failed = events.find((e) => e.type === "run_failed");
    expect(failed?.payload).toMatchObject({ stage: "privacy" });
  });

  it("fails the run when the responder throws", async () => {
    const agent = createAgent({
      userId: "u1",
      responder: () => {
        throw new Error("model exploded");
      },
    });
    const events = collectEvents(agent);

    await expect(agent.run("hello")).rejects.toThrow("model exploded");

    expect(agent.currentSession?.status).toBe("failed");
    const failed = events.find((e) => e.type === "run_failed");
    expect(failed?.payload).toMatchObject({ stage: "responder" });
    expect(events.map((e) => e.type)).not.toContain("run_completed");
  });

  it("skips action execution when executeActions is false", async () => {
    const agent = createAgent({ userId: "u1", executeActions: false });
    const events = collectEvents(agent);

    const result = await agent.run("hello");

    expect(result.proposedActions).toHaveLength(1);
    expect(result.actionRecords).toHaveLength(0);
    expect(events.map((e) => e.type)).not.toContain("action_executed");
    const proposed = events.find((e) => e.type === "actions_proposed");
    expect(proposed?.payload).toMatchObject({ executing: false });
  });

  it("caps proposed actions at maxProposedActions", async () => {
    const many = Array.from({ length: 7 }, (_, i) =>
      createAgentAction("noop", `Action ${i}`),
    );
    const agent = createAgent({
      userId: "u1",
      responder: () => ({ text: "ok", actions: many }),
    });

    const result = await agent.run("hello");

    expect(result.proposedActions).toHaveLength(5);
    const proposed = agent
      .currentSession!.events.find((e) => e.type === "actions_proposed");
    expect(proposed?.payload).toMatchObject({ count: 5, dropped: 2 });
  });

  it("supports the confirm/deny workflow from a run", async () => {
    const router = createActionRouter();
    const handler = vi.fn(() => "deleted");
    router.register("delete_note", handler);

    const agent = createAgent({
      userId: "u1",
      actions: router,
      responder: () => ({
        text: "ok",
        actions: [
          createAgentAction("delete_note", "Delete note", { id: "n1" }, {
            destructive: true,
          }),
        ],
      }),
    });

    const result = await agent.run("delete my note");
    expect(result.pendingActions).toHaveLength(1);
    expect(result.actionRecords[0]).toMatchObject({
      status: "awaiting_confirmation",
    });
    expect(handler).not.toHaveBeenCalled();

    const confirmed = await agent.confirmAction(result.pendingActions[0]!.id);
    expect(confirmed).toMatchObject({ status: "succeeded" });
    expect(handler).toHaveBeenCalledOnce();
  });

  it("routes actions through the policy allowlist", async () => {
    const router = createActionRouter({ allowedTypes: ["save_memory"] });
    router.register("open_screen", () => "ok");
    const agent = createAgent({
      userId: "u1",
      actions: router,
      responder: () => ({
        text: "ok",
        actions: [createAgentAction("open_screen", "Open")],
      }),
    });

    const result = await agent.run("go home");
    expect(result.actionRecords[0]).toMatchObject({ status: "blocked" });
  });

  it("disables a subsystem when passed false", async () => {
    const agent = createAgent({ userId: "u1", memory: false, actions: false });
    const events = collectEvents(agent);

    const result = await agent.run("hello");

    expect(events.map((e) => e.type)).not.toContain("memory_retrieved");
    expect(events.map((e) => e.type)).not.toContain("action_executed");
    expect(result.memoriesUsed).toHaveLength(0);
    const memoryDim = result.readiness.dimensions.find(
      (d) => d.dimension === "memory",
    );
    expect(memoryDim?.score).toBe(20);
  });

  it("rejects empty input without creating a session", async () => {
    const agent = createAgent({ userId: "u1" });
    const before = agent.sessions().length;

    await expect(agent.run("")).rejects.toBeInstanceOf(InvalidInputError);
    await expect(agent.run("   ")).rejects.toBeInstanceOf(InvalidInputError);
    await expect(agent.run({ text: "" })).rejects.toBeInstanceOf(
      InvalidInputError,
    );
    expect(agent.sessions().length).toBe(before);
  });

  it("requires userId", () => {
    expect(() => createAgent({ userId: "" })).toThrow(InvalidInputError);
  });

  it("rejects concurrent runs", async () => {
    const agent = createAgent({ userId: "u1" });
    const first = agent.run("slow one");
    await expect(agent.run("second")).rejects.toBeInstanceOf(
      RunInProgressError,
    );
    await first;
    // After completion a new run is allowed.
    await expect(agent.run("next")).resolves.toBeTruthy();
  });

  it("listener errors never break the pipeline", async () => {
    const agent = createAgent({ userId: "u1" });
    agent.on(() => {
      throw new Error("bad listener");
    });
    const result = await agent.run("hello");
    expect(result.response).toContain("hello");
  });

  it("unsubscribes listeners", async () => {
    const agent = createAgent({ userId: "u1" });
    const seen: AgentEvent[] = [];
    const off = agent.on((e) => seen.push(e));
    await agent.run("first");
    off();
    await agent.run("second");
    const firstRunEvents = seen.filter(
      (e) => e.type === "run_started",
    ).length;
    expect(firstRunEvents).toBe(1);
  });

  it("records feedback for the session", async () => {
    const agent = createAgent({ userId: "u1" });
    const result = await agent.run("email ada@example.com");

    const stats = agent.session(result.sessionId)!.feedback.stats();
    expect(stats.eventsByName["run_completed"]).toBe(1);
    expect(stats.eventsByName["privacy_redacted"]).toBe(1);
    expect(stats.eventsByName["action_executed"]).toBe(1);
  });

  it("derives readiness from live telemetry", async () => {
    const router = createActionRouter();
    let call = 0;
    router.register("flaky", () => {
      call++;
      if (call === 1) throw new Error("first attempt fails");
      return "ok";
    });
    const agent = createAgent({
      userId: "u1",
      actions: router,
      responder: () => ({
        text: "ok",
        actions: [createAgentAction("flaky", "Try it")],
      }),
    });

    const first = await agent.run("one");
    expect(first.actionRecords[0]).toMatchObject({ status: "failed" });

    const second = await agent.run("two");
    expect(second.actionRecords[0]).toMatchObject({ status: "succeeded" });

    const actionsDim = second.readiness.dimensions.find(
      (d) => d.dimension === "actionReliability",
    );
    // 1 success / 2 attempts = 0.5 -> 35 + 60*0.5 = 65
    expect(actionsDim?.score).toBe(65);
    expect(actionsDim?.findings.join(" ")).toContain("50%");
  });

  it("honours product-level readiness input", async () => {
    const tuned = createAgent({
      userId: "u1",
      readinessInput: { offline: "full", ux: "excellent", release: "ready" },
    });
    const result = await tuned.run("hello");
    const byDim = new Map(
      result.readiness.dimensions.map((d) => [d.dimension, d.score]),
    );
    expect(byDim.get("offlineResilience")).toBe(95);
    expect(byDim.get("uxContinuity")).toBe(95);
    expect(byDim.get("releaseReadiness")).toBe(95);
    expect(result.readiness.overall).toBeGreaterThan(80);
  });

  it("keeps sessions queryable with their event logs", async () => {
    const agent = createAgent({ userId: "u1" });
    const r1 = await agent.run("first");
    const r2 = await agent.run("second");

    expect(agent.sessions().map((s) => s.status)).toEqual([
      "completed",
      "completed",
    ]);
    const s1 = agent.session(r1.sessionId)!;
    expect(s1.events.length).toBeGreaterThanOrEqual(8);
    expect(s1.startedAt).toBeTypeOf("string");
    expect(agent.lastResult?.sessionId).toBe(r2.sessionId);
  });

  it("exposes a store-backed memory engine option", async () => {
    const store = new InMemoryStore();
    const options: AgentRuntimeOptions = {
      userId: "u1",
      memory: createMemoryEngine({ store }),
    };
    const agent = createAgent(options);
    await agent.run("remember the dry cleaner");
    expect(store.size).toBe(1);
  });

  it("uses a custom privacy guard when provided", async () => {
    const agent = createAgent({
      userId: "u1",
      privacy: createPrivacyGuard({ placeholders: { email: "<EMAIL>" } }),
    });
    const result = await agent.run("ada@example.com");
    expect(result.privacy?.text).toBe("<EMAIL>");
  });
});
