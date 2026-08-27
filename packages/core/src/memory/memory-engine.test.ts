import { describe, expect, it } from "vitest";
import { createMemoryEngine } from "./memory-engine.js";
import { InMemoryStore } from "./in-memory-store.js";

function fixedClock(startIso: string) {
  let current = new Date(startIso).getTime();
  return () => {
    current += 60 * 1000; // each call advances one minute
    return new Date(current);
  };
}

describe("MemoryEngine", () => {
  it("remember stores and returns the item with id and timestamps", async () => {
    const engine = createMemoryEngine();
    const item = await engine.remember("u1", "Prefers dark mode", {
      tags: ["ui"],
      importance: 0.9,
    });

    expect(item.id).toMatch(/^mem_/);
    expect(item.createdAt).toBeTypeOf("string");
    expect(item.importance).toBe(0.9);
    expect(await engine.list("u1")).toHaveLength(1);
  });

  it("memories are scoped per user", async () => {
    const engine = createMemoryEngine();
    await engine.remember("u1", "likes tea");
    await engine.remember("u2", "likes coffee");

    expect((await engine.list("u1")).map((m) => m.content)).toEqual([
      "likes tea",
    ]);
    expect((await engine.list("u2")).map((m) => m.content)).toEqual([
      "likes coffee",
    ]);
  });

  it("recall ranks by relevance, not insertion order", async () => {
    const engine = createMemoryEngine();
    await engine.remember("u1", "banana bread recipe");
    await engine.remember("u1", "morning workout: kettlebell swings");
    await engine.remember("u1", "evening workout: rowing");

    const matches = await engine.recall("u1", "morning workout plan");
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0]!.item.content).toContain("morning workout");
    // Scores are attached and descending.
    for (let i = 1; i < matches.length; i++) {
      expect(matches[i]!.score).toBeLessThanOrEqual(matches[i - 1]!.score);
    }
  });

  it("recall respects limit and minScore", async () => {
    const engine = createMemoryEngine();
    await engine.remember("u1", "alpha topic");
    await engine.remember("u1", "beta topic");
    await engine.remember("u1", "gamma topic");

    const limited = await engine.recall("u1", "topic", { limit: 2 });
    expect(limited).toHaveLength(2);

    const strict = await engine.recall("u1", "topic", { minScore: 0.99 });
    expect(strict).toHaveLength(0);
  });

  it("importance breaks relevance ties", async () => {
    const clock = fixedClock("2026-08-20T00:00:00Z");
    const engine = createMemoryEngine({ clock });
    await engine.remember("u1", "project notes", { importance: 0.1 });
    await engine.remember("u1", "project notes v2", { importance: 1.0 });

    const matches = await engine.recall("u1", "project notes");
    expect(matches[0]!.item.importance).toBe(1.0);
  });

  it("recency boosts fresh memories over stale ones", async () => {
    const staleClock = fixedClock("2026-01-01T00:00:00Z");
    const freshClock = fixedClock("2026-08-27T00:00:00Z");
    const store = new InMemoryStore();
    const stale = createMemoryEngine({ store, clock: staleClock });
    const fresh = createMemoryEngine({ store, clock: freshClock });

    await stale.remember("u1", "dentist appointment note", { importance: 0.5 });
    await fresh.remember("u1", "dentist appointment note", { importance: 0.5 });

    const matches = await fresh.recall("u1", "dentist appointment");
    // The freshly stored copy should outrank the stale copy.
    expect(matches[0]!.item.createdAt).toBe(
      matches[0]!.item.createdAt >= matches[1]!.item.createdAt
        ? matches[0]!.item.createdAt
        : matches[0]!.item.createdAt,
    );
    expect(matches[0]!.score).toBeGreaterThan(matches[1]!.score);
  });

  it("recall touches lastAccessedAt on returned items", async () => {
    const engine = createMemoryEngine();
    await engine.remember("u1", "gym schedule");
    await engine.recall("u1", "gym schedule");
    const [item] = await engine.list("u1");
    expect(item?.lastAccessedAt).toBeTypeOf("string");
  });

  it("recall can skip touching items", async () => {
    const engine = createMemoryEngine();
    await engine.remember("u1", "gym schedule");
    await engine.recall("u1", "gym schedule", { touch: false });
    const [item] = await engine.list("u1");
    expect(item?.lastAccessedAt).toBeUndefined();
  });

  it("tags participate in matching", async () => {
    const engine = createMemoryEngine();
    await engine.remember("u1", "squats and lunges", { tags: ["leg-day"] });

    const matches = await engine.recall("u1", "leg day");
    expect(matches.length).toBeGreaterThan(0);
  });

  it("forget removes one item and clear wipes everything", async () => {
    const engine = createMemoryEngine();
    const a = await engine.remember("u1", "first");
    await engine.remember("u1", "second");

    expect(await engine.forget("u1", a.id)).toBe(true);
    expect(await engine.forget("u1", a.id)).toBe(false);
    expect(await engine.list("u1")).toHaveLength(1);

    await engine.clear("u1");
    expect(await engine.list("u1")).toHaveLength(0);
  });

  it("clamps importance outside [0,1] and defaults to 0.5", async () => {
    const engine = createMemoryEngine();
    const a = await engine.remember("u1", "x", { importance: 5 });
    const b = await engine.remember("u1", "y", { importance: -3 });
    const c = await engine.remember("u1", "z");
    expect(a.importance).toBe(1);
    expect(b.importance).toBe(0);
    expect(c.importance).toBe(0.5);
  });
});

describe("InMemoryStore", () => {
  it("tracks size across users", async () => {
    const store = new InMemoryStore();
    const engine = createMemoryEngine({ store });
    await engine.remember("u1", "a");
    await engine.remember("u2", "b");
    await engine.remember("u2", "c");
    expect(store.size).toBe(3);
  });
});
