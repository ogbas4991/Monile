import { describe, expect, it } from "vitest";
import { FeedbackLoop } from "./feedback-loop.js";

describe("FeedbackLoop", () => {
  it("records named events with payloads", () => {
    const loop = new FeedbackLoop();
    const entry = loop.record("privacy_redacted", { findings: 2 });

    expect(entry.kind).toBe("event");
    if (entry.kind === "event") {
      expect(entry.name).toBe("privacy_redacted");
      expect(entry.payload).toEqual({ findings: 2 });
    }
    expect(entry.id).toMatch(/^fb_/);
  });

  it("records up/down ratings with an optional reference", () => {
    const loop = new FeedbackLoop();
    loop.rate("up", { ref: "resp_1" });
    loop.rate("down", { ref: "resp_2", note: "wrong screen" });

    const ratings = loop.list().filter((e) => e.kind === "rating");
    expect(ratings).toHaveLength(2);
    expect(ratings[1]).toMatchObject({ rating: "down", note: "wrong screen" });
  });

  it("stats aggregate counts and approval rate", () => {
    const loop = new FeedbackLoop();
    loop.record("run_completed");
    loop.record("run_completed");
    loop.record("privacy_redacted");
    loop.rate("up");
    loop.rate("up");
    loop.rate("down");

    const stats = loop.stats();
    expect(stats.totalEntries).toBe(6);
    expect(stats.eventsByName).toEqual({
      run_completed: 2,
      privacy_redacted: 1,
    });
    expect(stats.up).toBe(2);
    expect(stats.down).toBe(1);
    expect(stats.approvalRate).toBeCloseTo(2 / 3, 5);
  });

  it("approvalRate is null before any rating", () => {
    const loop = new FeedbackLoop();
    loop.record("run_completed");
    expect(loop.stats().approvalRate).toBeNull();
  });

  it("clear empties the loop", () => {
    const loop = new FeedbackLoop();
    loop.record("x");
    loop.rate("up");
    loop.clear();
    expect(loop.stats().totalEntries).toBe(0);
  });
});
