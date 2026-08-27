/**
 * @monile/core — the architecture layer for AI-native mobile apps.
 *
 * Subsystems compose into one pipeline:
 *
 *   input → context → memory → privacy → responder → actions →
 *   feedback → readiness
 *
 * Zero runtime dependencies. Platform-agnostic TypeScript that runs in
 * React Native, Node, and the browser; native adapters live in
 * sibling packages.
 */

export const VERSION = "0.1.0";

// Errors
export { InvalidInputError, PrivacyBlockedError, RunInProgressError } from "./errors.js";

// Utilities
export { createId } from "./id.js";
export { systemClock, toIso, ageInDays, type Clock } from "./clock.js";

// Context
export {
  ContextEngine,
  createContextEngine,
  type ContextSignal,
  type ContextSignalType,
  type ContextSnapshot,
  type SnapshotOptions,
} from "./context/context.js";

// Memory
export { InMemoryStore } from "./memory/in-memory-store.js";
export {
  MemoryEngine,
  createMemoryEngine,
  type MemoryEngineOptions,
} from "./memory/memory-engine.js";
export {
  tokenize,
  textSimilarity,
  recencyScore,
  relevanceScore,
  SIMILARITY_WEIGHT,
  IMPORTANCE_WEIGHT,
  RECENCY_WEIGHT,
} from "./memory/scoring.js";
export type {
  MemoryItem,
  MemoryStore,
  MemoryMatch,
  RememberOptions,
  RecallOptions,
} from "./memory/types.js";

// Privacy
export { PrivacyGuard, createPrivacyGuard, type PrivacyGuardOptions } from "./privacy/privacy-guard.js";
export { luhnValid, detectSpans, DETECTORS, type RawSpan } from "./privacy/detectors.js";
export {
  defaultPrivacyPolicy,
  defaultPlaceholder,
  type PiiKind,
  type PiiFinding,
  type PrivacyReport,
  type PrivacyPolicyConfig,
  type PrivacyMode,
} from "./privacy/types.js";

// Actions
export { ActionPolicy, createActionPolicy, type ActionPolicyOptions } from "./actions/action-policy.js";
export { ActionRouter, createActionRouter } from "./actions/action-router.js";
export { createAgentAction } from "./actions/create-action.js";
export {
  ACTION_TYPES,
  DEFAULT_ACTION_POLICY,
  type ActionContext,
  type ActionHandler,
  type ActionRecord,
  type ActionStatus,
  type AgentAction,
  type ActionPolicyConfig,
} from "./actions/types.js";

// Feedback
export {
  FeedbackLoop,
  createFeedbackLoop,
  type FeedbackEntry,
  type FeedbackStats,
  type Rating,
} from "./feedback/feedback-loop.js";

// Readiness
export {
  ReadinessScorer,
  createReadinessEvaluator,
  READINESS_WEIGHTS,
  totalWeight,
} from "./readiness/readiness.js";
export {
  READINESS_DIMENSIONS,
  levelFor,
  type ReadinessCapabilities,
  type ReadinessDimensionName,
  type ReadinessEvaluator,
  type ReadinessInput,
  type ReadinessLevel,
  type ReadinessReport,
  type ReadinessTelemetry,
  type DimensionReport,
  type OfflineSupport,
  type UxContinuity,
  type ReleaseReadiness,
} from "./readiness/types.js";

// Agent
export {
  AgentRuntime,
  createAgent,
  type AgentRuntimeOptions,
  type AgentRunResult,
  type AgentSession,
  type SessionStatus,
  type SubsystemOption,
} from "./agent/runtime.js";
export {
  offlineResponder,
  type Responder,
  type ResponderInput,
  type ResponderOutput,
} from "./agent/responder.js";
export {
  createAgentEvent,
  PIPELINE_STAGES,
  type AgentEvent,
  type AgentEventType,
} from "./agent/events.js";
