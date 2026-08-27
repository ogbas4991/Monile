/** Runtime context handed to action handlers. */
export interface ActionContext {
  readonly sessionId: string;
  readonly userId: string;
}

/**
 * A task the agent proposes, e.g. open a screen, save a memory,
 * export a summary. `type` is a plain string so apps can define
 * their own beyond the conventional ones below.
 */
export interface AgentAction {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly description?: string;
  readonly params: Readonly<Record<string, unknown>>;
  /** Force a confirmation step regardless of policy. */
  readonly confirmationRequired?: boolean;
  /** Destructive actions always require confirmation by default policy. */
  readonly destructive?: boolean;
}

/** Conventional action types; apps are free to add more. */
export const ACTION_TYPES = {
  saveMemory: "save_memory",
  openScreen: "open_screen",
  exportSummary: "export_summary",
  createPlan: "create_plan",
} as const;

export type ActionStatus =
  | "awaiting_confirmation"
  | "succeeded"
  | "failed"
  | "blocked"
  | "denied";

/** The outcome of routing one action. */
export interface ActionRecord {
  readonly actionId: string;
  readonly type: string;
  readonly status: ActionStatus;
  /** Why the action was blocked, when `status === "blocked"`. */
  readonly reason?: string;
  /** Handler error message, when `status === "failed"`. */
  readonly error?: string;
  readonly result?: unknown;
  readonly at: string;
}

export interface ActionPolicyConfig {
  /** Allowlist of action types. `undefined` allows everything. */
  readonly allowedTypes?: readonly string[];
  /** Destructive actions need explicit confirmation. Default `true`. */
  readonly requireConfirmationForDestructive: boolean;
  /** Execution attempts allowed per session. Default `10`. */
  readonly maxPerSession: number;
}

export const DEFAULT_ACTION_POLICY: ActionPolicyConfig = {
  requireConfirmationForDestructive: true,
  maxPerSession: 10,
};

/** A handler registered for an action type. */
export type ActionHandler = (
  action: AgentAction,
  context: ActionContext,
) => unknown | Promise<unknown>;
