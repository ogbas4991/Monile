import { describe, expect, it } from "vitest";
import { offlineResponder, type ResponderInput } from "./responder.js";
import { ACTION_TYPES } from "../actions/types.js";
import type { MemoryItem, MemoryMatch } from "../memory/types.js";

function memory(content: string): MemoryMatch {
  const item: MemoryItem = {
    id: `mem_${content.length}`,
    userId: "u1",
    content,
    tags: [],
    importance: 0.5,
    createdAt: "2026-08-27T00:00:00.000Z",
    updatedAt: "2026-08-27T00:00:00.000Z",
  };
  return { item, score: 0.5 };
}

function input(overrides: Partial<ResponderInput> = {}): ResponderInput {
  return {
    sanitizedInput: "plan my morning workout",
    findings: 0,
    memories: [],
    sessionId: "session_1",
    userId: "u1",
    ...overrides,
  };
}

describe("offlineResponder", () => {
  it("echoes the sanitized input deterministically", () => {
    const out = offlineResponder(input());
    expect(out.text).toContain('Understood: "plan my morning workout".');
    expect(out.text).not.toContain("I removed");
  });

  it("acknowledges when there are no memories", () => {
    const out = offlineResponder(input());
    expect(out.text).toContain(
      "I don't have any stored memories about this yet.",
    );
  });

  it("mentions the closest memory when some are recalled", () => {
    const out = offlineResponder(
      input({
        memories: [
          memory("morning workout: kettlebell swings"),
          memory("evening rowing"),
        ],
      }),
    );
    expect(out.text).toContain("2 related memories");
    expect(out.text).toContain("morning workout: kettlebell swings");
  });

  it("previews very long memories with an ellipsis", () => {
    const long = "x".repeat(200);
    const out = offlineResponder(input({ memories: [memory(long)] }));
    expect(out.text).toContain("…");
    expect(out.text).not.toContain(long);
  });

  it("notes privacy redactions", () => {
    const out = offlineResponder(input({ findings: 3 }));
    expect(out.text).toContain("I removed 3 sensitive detail(s)");
  });

  it("proposes a single save_memory action carrying the sanitized input", () => {
    const out = offlineResponder(input());
    expect(out.actions).toHaveLength(1);
    const action = out.actions![0]!;
    expect(action.type).toBe(ACTION_TYPES.saveMemory);
    expect(action.params).toEqual({ content: "plan my morning workout" });
    expect(action.confirmationRequired).toBeFalsy();
  });
});
