import { describe, expect, it, vi } from "vitest";
import { createAgentAction } from "./create-action.js";
import { ActionRouter } from "./action-router.js";

const ctx = { sessionId: "session_1", userId: "u1" };

function action(
  extra: { description?: string; confirmationRequired?: boolean; destructive?: boolean } = {},
) {
  return createAgentAction("open_screen", "Open home", { screen: "home" }, extra);
}

describe("ActionRouter", () => {
  it("executes a registered handler and records success", async () => {
    const router = new ActionRouter();
    const handler = vi.fn(async (a) => ({ screen: a.params["screen"] }));
    router.register("open_screen", handler);

    const act = action();
    const record = await router.execute(act, ctx);

    expect(handler).toHaveBeenCalledOnce();
    expect(record).toMatchObject({
      actionId: act.id,
      type: "open_screen",
      status: "succeeded",
      result: { screen: "home" },
    });
    expect(router.history()).toHaveLength(1);
  });

  it("records handler errors as failures, not crashes", async () => {
    const router = new ActionRouter();
    router.register("boom", async () => {
      throw new Error("kaboom");
    });

    const record = await router.execute(
      createAgentAction("boom", "Explode"),
      ctx,
    );
    expect(record.status).toBe("failed");
    expect(record.error).toBe("kaboom");
  });

  it("fails actions with no registered handler", async () => {
    const router = new ActionRouter();
    const record = await router.execute(
      createAgentAction("unregistered", "Nothing"),
      ctx,
    );
    expect(record.status).toBe("failed");
    expect(record.error).toContain("No handler registered");
  });

  it("blocks action types outside the allowlist", async () => {
    const router = new ActionRouter({ allowedTypes: ["save_memory"] });
    router.register("open_screen", () => "ok");

    const record = await router.execute(action(), ctx);
    expect(record.status).toBe("blocked");
    expect(record.reason).toContain("not allowed");
  });

  it("parks confirmation-gated actions instead of executing them", async () => {
    const router = new ActionRouter();
    const handler = vi.fn(() => "done");
    router.register("delete_all", handler);

    const act = createAgentAction(
      "delete_all",
      "Delete everything",
      {},
      { destructive: true },
    );
    const record = await router.execute(act, ctx);

    expect(record.status).toBe("awaiting_confirmation");
    expect(handler).not.toHaveBeenCalled();
    expect(router.isPending(act.id)).toBe(true);
    expect(router.pendingActions().map((a) => a.id)).toEqual([act.id]);
  });

  it("confirm() executes a parked action", async () => {
    const router = new ActionRouter();
    const handler = vi.fn(() => "done");
    router.register("delete_all", handler);

    const act = createAgentAction("delete_all", "Delete", {}, { destructive: true });
    await router.execute(act, ctx);

    const record = await router.confirm(act.id);
    expect(record?.status).toBe("succeeded");
    expect(handler).toHaveBeenCalledOnce();
    expect(router.isPending(act.id)).toBe(false);
    expect(await router.confirm(act.id)).toBeUndefined();
  });

  it("deny() cancels a parked action without executing it", async () => {
    const router = new ActionRouter();
    const handler = vi.fn(() => "done");
    router.register("delete_all", handler);

    const act = createAgentAction("delete_all", "Delete", {}, { destructive: true });
    await router.execute(act, ctx);

    const record = router.deny(act.id);
    expect(record?.status).toBe("denied");
    expect(handler).not.toHaveBeenCalled();
    expect(router.pendingActions()).toHaveLength(0);
  });

  it("confirmationRequired forces confirmation even for safe types", async () => {
    const router = new ActionRouter();
    const handler = vi.fn(() => "ok");
    router.register("open_screen", handler);

    const act = createAgentAction("open_screen", "Open", {}, {
      confirmationRequired: true,
    });
    const record = await router.execute(act, ctx);
    expect(record.status).toBe("awaiting_confirmation");
  });

  it("can disable confirmation for destructive actions", async () => {
    const router = new ActionRouter({ requireConfirmationForDestructive: false });
    const handler = vi.fn(() => "gone");
    router.register("delete_all", handler);

    const record = await router.execute(
      createAgentAction("delete_all", "Delete", {}, { destructive: true }),
      ctx,
    );
    expect(record.status).toBe("succeeded");
  });

  it("enforces a per-session attempt budget", async () => {
    const router = new ActionRouter({ maxPerSession: 2 });
    router.register("noop", () => null);

    const first = await router.execute(createAgentAction("noop", "One"), ctx);
    const second = await router.execute(createAgentAction("noop", "Two"), ctx);
    const third = await router.execute(createAgentAction("noop", "Three"), ctx);

    expect(first.status).toBe("succeeded");
    expect(second.status).toBe("succeeded");
    expect(third.status).toBe("blocked");
    expect(third.reason).toContain("Session limit");

    // A different session still has budget.
    const other = await router.execute(createAgentAction("noop", "Four"), {
      sessionId: "session_2",
      userId: "u1",
    });
    expect(other.status).toBe("succeeded");
  });

  it("registerAll wires several handlers at once", async () => {
    const router = new ActionRouter().registerAll({
      a: () => 1,
      b: () => 2,
    });
    expect(router.registeredTypes.sort()).toEqual(["a", "b"]);
  });
});
