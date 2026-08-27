import { describe, expect, it } from "vitest";
import {
  recencyScore,
  textSimilarity,
  tokenize,
} from "./scoring.js";

describe("tokenize", () => {
  it("lowercases, strips punctuation, drops stopwords", () => {
    // Apostrophes are removed so possessives stay whole words.
    expect(tokenize("The User's Preferences!")).toEqual([
      "users",
      "preferences",
    ]);
  });

  it("keeps numbers and splits on any non-alphanumeric run", () => {
    expect(tokenize("iOS 18.2 — battery_saver")).toEqual([
      "ios",
      "18",
      "2",
      "battery",
      "saver",
    ]);
  });

  it("returns empty for stopword-only text", () => {
    expect(tokenize("the and of to")).toEqual([]);
  });
});

describe("textSimilarity", () => {
  it("is 1 for identical texts", () => {
    expect(textSimilarity("morning workout plan", "morning workout plan")).toBe(1);
  });

  it("is 0 with no shared tokens", () => {
    expect(textSimilarity("kettlebell swings", "banana bread recipe")).toBe(0);
  });

  it("scores partial overlap between 0 and 1", () => {
    const s = textSimilarity("morning workout", "morning workout with weights");
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThan(1);
  });

  it("is 0 when either side tokenizes to nothing", () => {
    expect(textSimilarity("the", "banana bread")).toBe(0);
    expect(textSimilarity("banana", "the and of")).toBe(0);
  });
});

describe("recencyScore", () => {
  const now = new Date("2026-08-27T12:00:00Z");

  it("is 1 for a memory created right now", () => {
    expect(recencyScore(now.toISOString(), now)).toBe(1);
  });

  it("halves per half-life", () => {
    const fourteenDaysAgo = new Date(
      now.getTime() - 14 * 24 * 60 * 60 * 1000,
    ).toISOString();
    expect(recencyScore(fourteenDaysAgo, now, 14)).toBeCloseTo(0.5, 5);
  });

  it("clamps future timestamps to 1", () => {
    const future = new Date(now.getTime() + 86400000).toISOString();
    expect(recencyScore(future, now)).toBe(1);
  });
});
