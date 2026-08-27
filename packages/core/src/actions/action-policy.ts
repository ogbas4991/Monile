import type { ActionPolicyConfig, AgentAction } from "./types.js";
import { DEFAULT_ACTION_POLICY } from "./types.js";

export interface ActionPolicyOptions {
  readonly allowedTypes?: readonly string[];
  readonly requireConfirmationForDestructive?: boolean;
  readonly maxPerSession?: number;
}

/**
 * Decides whether an action may run, and whether it must pause for the
 * user to confirm first. Policies are data, so they can be shipped from
 * a remote config or baked into the app.
 */
export class ActionPolicy {
  readonly config: ActionPolicyConfig;

  constructor(options: ActionPolicyOptions = {}) {
    this.config = {
      allowedTypes: options.allowedTypes,
      requireConfirmationForDestructive:
        options.requireConfirmationForDestructive ??
        DEFAULT_ACTION_POLICY.requireConfirmationForDestructive,
      maxPerSession: options.maxPerSession ?? DEFAULT_ACTION_POLICY.maxPerSession,
    };
  }

  /** Is this action type permitted at all? */
  isAllowed(action: AgentAction): boolean {
    if (!this.config.allowedTypes) return true;
    return this.config.allowedTypes.includes(action.type);
  }

  /** Must the user confirm before this action executes? */
  requiresConfirmation(action: AgentAction): boolean {
    if (action.confirmationRequired) return true;
    if (action.destructive && this.config.requireConfirmationForDestructive) {
      return true;
    }
    return false;
  }

  /** Has the session exceeded its execution budget? */
  withinSessionLimit(attempts: number): boolean {
    return attempts < this.config.maxPerSession;
  }
}

export function createActionPolicy(options?: ActionPolicyOptions): ActionPolicy {
  return new ActionPolicy(options);
}
