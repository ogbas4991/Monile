import { describe, expect, it } from "vitest";
import { ContextEngine, createContextEngine } from "./context.js";

describe("ContextEngine", () => {
  it("stores and reads signals keyed by type:key", () => {
    const ctx = createContextEngine();
    ctx.set({ type: "device", key: "battery", value: 0.42 });
    ctx.set({ type: "user", key: "battery", value: "prefers dark mode" });

    expect(ctx.get("device", "battery")).toMatchObject({ value: 0.42 });
    expect(ctx.get("user", "battery")).toMatchObject({
      value: "prefers dark mode",
    });
    expect(ctx.get("device", "missing")).toBeUndefined();
  });

  it("setAll and list return every signal", () => {
    const ctx = new ContextEngine();
    ctx.setAll([
      { type: "app", key: "screen", value: "home" },
      { type: "environment", key: "network", value: "wifi" },
      { type: "custom", key: "mood", value: "focused" },
    ]);
    expect(ctx.list()).toHaveLength(3);
  });

  it("removes and clears signals", () => {
    const ctx = new ContextEngine();
    ctx.set({ type: "device", key: "battery", value: 1 });
    expect(ctx.remove("device", "battery")).toBe(true);
    expect(ctx.remove("device", "battery")).toBe(false);
    ctx.set({ type: "device", key: "battery", value: 1 });
    ctx.clear();
    expect(ctx.list()).toHaveLength(0);
  });

  it("snapshots redact sensitive values by default", () => {
    const ctx = new ContextEngine();
    ctx.set({ type: "user", key: "name", value: "Ada", sensitive: true });
    ctx.set({ type: "device", key: "os", value: "iOS 18" });

    const snap = ctx.snapshot("user-1");
    expect(snap.userId).toBe("user-1");
    expect(snap.capturedAt).toBeTypeOf("string");
    const name = snap.signals.find((s) => s.key === "name");
    expect(name?.value).toBe("[REDACTED]");

    const explicit = ctx.snapshot("user-1", { includeSensitive: true });
    expect(
      explicit.signals.find((s) => s.key === "name")?.value,
    ).toBe("Ada");
  });

  it("signal values are not mutated by snapshots", () => {
    const ctx = new ContextEngine();
    ctx.set({ type: "user", key: "name", value: "Ada", sensitive: true });
    ctx.snapshot("u");
    expect(ctx.get("user", "name")?.value).toBe("Ada");
  });
});
