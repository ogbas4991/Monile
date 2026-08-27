import { createId } from "../id.js";

/**
 * The observable lifecycle of one agent run. Stages 1–8 form the core
 * pipeline; `action_executed` repeats per action and `run_failed` fires
 * instead of `run_completed` when a run aborts.
 */
export type AgentEventType =
  | "run_started" // 1
  | "context_captured" // 2
  | "memory_retrieved" // 3
  | "privacy_inspected" // 4
  | "response_generated" // 5
  | "actions_proposed" // 6
  | "action_executed" // repeats per action
  | "readiness_scored" // 7
  | "run_completed" // 8
  | "run_failed";

export interface AgentEvent {
  readonly id: string;
  readonly sessionId: string;
  readonly type: AgentEventType;
  readonly at: string;
  readonly payload?: Readonly<Record<string, unknown>>;
}

export function createAgentEvent(
  sessionId: string,
  type: AgentEventType,
  at: string,
  payload?: Readonly<Record<string, unknown>>,
): AgentEvent {
  return {
    id: createId("evt"),
    sessionId,
    type,
    at,
    ...(payload ? { payload } : {}),
  };
}

export const PIPELINE_STAGES: readonly AgentEventType[] = [
  "run_started",
  "context_captured",
  "memory_retrieved",
  "privacy_inspected",
  "response_generated",
  "actions_proposed",
  "readiness_scored",
  "run_completed",
];
