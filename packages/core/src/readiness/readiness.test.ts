import { describe, expect, it } from "vitest";
import { createReadinessEvaluator, READINESS_WEIGHTS, totalWeight } from "./readiness.js";
import { READINESS_DIMENSIONS, levelFor, type ReadinessInput } from "./types.js";

function input(overrides: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    capabilities: { context: true, memory: true, privacy: true, actions: true },
    offline: "partial",
    ux: "good",
    release: "review",
    ...overrides,
  };
}

const evaluator = createReadinessEvaluator();

describe("ReadinessScorer", () => {
  it("dimension weights sum to 1", () => {
    expect(totalWeight()).toBeCloseTo(1, 10);
    expect(READINESS_DIMENSIONS).toHaveLength(7);
    expect(Object.keys(READINESS_WEIGHTS)).toHaveLength(7);
  });

  it("produces all seven dimensions and a weighted overall score", () => {
    const report = evaluator.evaluate(input());

    expect(report.dimensions.map((d) => d.dimension)).toEqual([
      "contextAwareness",
      "memory",
      "privacySafety",
      "actionReliability",
      "offlineResilience",
      "uxContinuity",
      "releaseReadiness",
    ]);

    let weighted = 0;
    for (const d of report.dimensions) {
      weighted += READINESS_WEIGHTS[d.dimension] * d.score;
    }
    expect(report.overall).toBe(Math.round(weighted));
    expect(report.level).toBe(levelFor(report.overall));
  });

  it("every score is clamped to [0, 100]", () => {
    const report = evaluator.evaluate(
      input({ telemetry: { actionSuccessRate: 99, memoryHitRate: -5 } }),
    );
    for (const d of report.dimensions) {
      expect(d.score).toBeGreaterThanOrEqual(0);
      expect(d.score).toBeLessThanOrEqual(100);
    }
  });

  it("full telemetry raises the overall score", () => {
    const baseline = evaluator.evaluate(input()).overall;
    const strong = evaluator.evaluate(
      input({ telemetry: { memoryHitRate: 1, actionSuccessRate: 1, privacyCoverage: 1 } }),
    ).overall;
    const weak = evaluator.evaluate(
      input({ telemetry: { memoryHitRate: 0, actionSuccessRate: 0, privacyCoverage: 0.2 } }),
    ).overall;

    expect(strong).toBeGreaterThan(baseline);
    expect(weak).toBeLessThan(baseline);
  });

  it("disabled capabilities tank their dimensions", () => {
    const report = evaluator.evaluate(
      input({
        capabilities: { context: false, memory: false, privacy: false, actions: false },
      }),
    );
    const byDim = new Map(report.dimensions.map((d) => [d.dimension, d.score]));

    expect(byDim.get("privacySafety")).toBeLessThanOrEqual(10);
    expect(byDim.get("actionReliability")).toBeLessThanOrEqual(20);
    expect(byDim.get("memory")).toBe(20);
    expect(byDim.get("contextAwareness")).toBe(20);
    expect(report.level).toBe("critical");
  });

  it("maps qualitative levels to scores", () => {
    const byProduct = (o: Partial<ReadinessInput>) =>
      evaluator.evaluate(input(o)).dimensions;

    const offline = byProduct({ offline: "full" }).find(
      (d) => d.dimension === "offlineResilience",
    );
    expect(offline?.score).toBe(95);

    const ux = byProduct({ ux: "poor" }).find((d) => d.dimension === "uxContinuity");
    expect(ux?.score).toBe(25);

    const release = byProduct({ release: "ready" }).find(
      (d) => d.dimension === "releaseReadiness",
    );
    expect(release?.score).toBe(95);
  });

  it("weak dimensions get recommendations, strong ones none", () => {
    const report = evaluator.evaluate(input({ telemetry: { actionSuccessRate: 0 } }));
    const actions = report.dimensions.find((d) => d.dimension === "actionReliability")!;
    // 35 + 60*0 = 35 -> critical band.
    expect(actions.score).toBe(35);
    expect(actions.level).toBe("critical");
    expect(actions.recommendations.length).toBeGreaterThan(0);

    const middling = evaluator.evaluate(
      input({ telemetry: { actionSuccessRate: 0.5 } }),
    ).dimensions.find((d) => d.dimension === "actionReliability")!;
    expect(middling.score).toBe(65);
    expect(middling.level).toBe("solid");
    expect(middling.recommendations.length).toBeGreaterThan(0);

    const strong = evaluator.evaluate(
      input({ telemetry: { actionSuccessRate: 1 } }),
    ).dimensions.find((d) => d.dimension === "actionReliability")!;
    expect(strong.score).toBe(95);
    expect(strong.recommendations).toHaveLength(0);
  });

  it("levelFor maps score bands", () => {
    expect(levelFor(0)).toBe("critical");
    expect(levelFor(39)).toBe("critical");
    expect(levelFor(40)).toBe("weak");
    expect(levelFor(59)).toBe("weak");
    expect(levelFor(60)).toBe("solid");
    expect(levelFor(79)).toBe("solid");
    expect(levelFor(80)).toBe("strong");
    expect(levelFor(100)).toBe("strong");
  });
});
