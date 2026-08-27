import { systemClock, toIso, type Clock } from "../clock.js";
import {
  levelFor,
  READINESS_DIMENSIONS,
  type DimensionReport,
  type OfflineSupport,
  type ReadinessDimensionName,
  type ReadinessEvaluator,
  type ReadinessInput,
  type ReadinessReport,
  type ReadinessTelemetry,
  type ReleaseReadiness,
  type UxContinuity,
} from "./types.js";
export const READINESS_WEIGHTS: Readonly<Record<ReadinessDimensionName, number>> = {
  contextAwareness: 0.15,
  memory: 0.15,
  privacySafety: 0.2,
  actionReliability: 0.2,
  offlineResilience: 0.1,
  uxContinuity: 0.1,
  releaseReadiness: 0.1,
};

const OFFLINE_SCORES: Readonly<Record<OfflineSupport, number>> = {
  none: 15,
  partial: 65,
  full: 95,
};

const UX_SCORES: Readonly<Record<UxContinuity, number>> = {
  poor: 25,
  fair: 55,
  good: 85,
  excellent: 95,
};

const RELEASE_SCORES: Readonly<Record<ReleaseReadiness, number>> = {
  not_ready: 15,
  review: 60,
  ready: 95,
};

const RECOMMENDATIONS: Readonly<Record<ReadinessDimensionName, readonly string[]>> = {
  contextAwareness: [
    "Register meaningful context signals (device, user, app) before the run",
  ],
  memory: [
    "Enable the memory engine and let recall feed the responder",
    "Persist the memory store so memories survive restarts",
  ],
  privacySafety: [
    "Enable the privacy guard so PII is redacted before it leaves the device",
    "Route every run through the guard — coverage below 100% leaks data",
  ],
  actionReliability: [
    "Enable the action router and register handlers for proposed actions",
    "Audit failing handlers; reliability below 80% erodes trust",
  ],
  offlineResilience: [
    "Cache last responses and queue actions for offline use",
  ],
  uxContinuity: [
    "Keep agent surfaces (timeline, memory, actions) consistent across platforms",
  ],
  releaseReadiness: [
    "Complete privacy review, crash hardening, and store checklist before shipping",
  ],
};

function clampScore(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function dimension(
  name: ReadinessDimensionName,
  score: number,
  findings: string[],
): DimensionReport {
  const s = clampScore(score);
  return {
    dimension: name,
    score: s,
    level: levelFor(s),
    findings,
    recommendations: s < 80 ? RECOMMENDATIONS[name] : [],
  };
}

/**
 * Scores an AI-native mobile product across 7 dimensions, 0–100 each,
 * blended into a weighted overall score.
 *
 * Unlike static checklists, dimensions absorb live telemetry: memory hit
 * rate, action success rate, and privacy coverage adjust scores up or
 * down so the number reflects how the agent actually behaves, not just
 * how it is configured.
 */
export class ReadinessScorer implements ReadinessEvaluator {
  private readonly clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.clock = clock;
  }

  evaluate(input: ReadinessInput): ReadinessReport {
    const t = input.telemetry ?? {};
    const dimensions: DimensionReport[] = [
      this.contextAwareness(input),
      this.memory(input, t),
      this.privacySafety(input, t),
      this.actionReliability(input, t),
      this.offlineResilience(input),
      this.uxContinuity(input),
      this.releaseReadiness(input),
    ];

    let weighted = 0;
    for (const d of dimensions) {
      weighted += READINESS_WEIGHTS[d.dimension] * d.score;
    }
    const overall = clampScore(weighted);
    return {
      overall,
      level: levelFor(overall),
      dimensions,
      computedAt: toIso(this.clock),
    };
  }

  private contextAwareness(input: ReadinessInput): DimensionReport {
    return dimension(
      "contextAwareness",
      input.capabilities.context ? 70 : 20,
      [input.capabilities.context ? "Context engine active" : "No context engine"],
    );
  }

  private memory(
    input: ReadinessInput,
    t: ReadinessTelemetry,
  ): DimensionReport {
    if (!input.capabilities.memory) {
      return dimension("memory", 20, ["Memory engine disabled"]);
    }
    const base = 55;
    const hitRate = t.memoryHitRate ?? 0.6; // neutral default when unknown
    const score = base + 40 * hitRate;
    return dimension("memory", score, [
      "Memory engine active",
      `Memory hit rate: ${Math.round(hitRate * 100)}%`,
    ]);
  }

  private privacySafety(
    input: ReadinessInput,
    t: ReadinessTelemetry,
  ): DimensionReport {
    if (!input.capabilities.privacy) {
      return dimension("privacySafety", 8, ["Privacy guard disabled"]);
    }
    const coverage = t.privacyCoverage ?? 1;
    const score = 40 + 55 * coverage;
    return dimension("privacySafety", score, [
      "Privacy guard active",
      `Privacy coverage: ${Math.round(coverage * 100)}% of runs inspected`,
    ]);
  }

  private actionReliability(
    input: ReadinessInput,
    t: ReadinessTelemetry,
  ): DimensionReport {
    if (!input.capabilities.actions) {
      return dimension("actionReliability", 15, ["Action router disabled"]);
    }
    const successRate = t.actionSuccessRate ?? 0.7; // neutral default
    const score = 35 + 60 * successRate;
    return dimension("actionReliability", score, [
      "Action router active",
      `Action success rate: ${Math.round(successRate * 100)}%`,
    ]);
  }

  private offlineResilience(input: ReadinessInput): DimensionReport {
    return dimension(
      "offlineResilience",
      OFFLINE_SCORES[input.offline],
      [`Offline support: ${input.offline}`],
    );
  }

  private uxContinuity(input: ReadinessInput): DimensionReport {
    return dimension(
      "uxContinuity",
      UX_SCORES[input.ux],
      [`UX continuity: ${input.ux}`],
    );
  }

  private releaseReadiness(input: ReadinessInput): DimensionReport {
    return dimension(
      "releaseReadiness",
      RELEASE_SCORES[input.release],
      [`Release readiness: ${input.release}`],
    );
  }
}

export function createReadinessEvaluator(clock?: Clock): ReadinessEvaluator {
  return new ReadinessScorer(clock);
}

/** Sum of all dimension weights — asserted in tests to equal 1. */
export function totalWeight(): number {
  return READINESS_DIMENSIONS.reduce(
    (sum, d) => sum + READINESS_WEIGHTS[d],
    0,
  );
}
