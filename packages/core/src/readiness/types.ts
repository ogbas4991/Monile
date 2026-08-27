export const READINESS_DIMENSIONS = [
  "contextAwareness",
  "memory",
  "privacySafety",
  "actionReliability",
  "offlineResilience",
  "uxContinuity",
  "releaseReadiness",
] as const;

export type ReadinessDimensionName = (typeof READINESS_DIMENSIONS)[number];

export type ReadinessLevel = "critical" | "weak" | "solid" | "strong";

export interface ReadinessCapabilities {
  readonly context: boolean;
  readonly memory: boolean;
  readonly privacy: boolean;
  readonly actions: boolean;
}

/** Optional live signals that adjust dimension scores. All in [0, 1]. */
export interface ReadinessTelemetry {
  /** Share of runs that retrieved at least one relevant memory. */
  readonly memoryHitRate?: number;
  /** Share of executed actions that succeeded. */
  readonly actionSuccessRate?: number;
  /** Share of runs that passed through the privacy guard. */
  readonly privacyCoverage?: number;
}

export type OfflineSupport = "none" | "partial" | "full";
export type UxContinuity = "poor" | "fair" | "good" | "excellent";
export type ReleaseReadiness = "not_ready" | "review" | "ready";

export interface ReadinessInput {
  readonly capabilities: ReadinessCapabilities;
  readonly telemetry?: ReadinessTelemetry;
  readonly offline: OfflineSupport;
  readonly ux: UxContinuity;
  readonly release: ReleaseReadiness;
}

export interface DimensionReport {
  readonly dimension: ReadinessDimensionName;
  readonly score: number;
  readonly level: ReadinessLevel;
  readonly findings: readonly string[];
  readonly recommendations: readonly string[];
}

export interface ReadinessReport {
  /** Weighted overall score in [0, 100]. */
  readonly overall: number;
  readonly level: ReadinessLevel;
  readonly dimensions: readonly DimensionReport[];
  readonly computedAt: string;
}

/** Anything that can turn a {@link ReadinessInput} into a report. */
export interface ReadinessEvaluator {
  evaluate(input: ReadinessInput): ReadinessReport;
}

/** Map a 0–100 score to a human-readable level. */
export function levelFor(score: number): ReadinessLevel {
  if (score < 40) return "critical";
  if (score < 60) return "weak";
  if (score < 80) return "solid";
  return "strong";
}
