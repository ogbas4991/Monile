import { systemClock, toIso, type Clock } from "../clock.js";
import { ActionPolicy, type ActionPolicyOptions } from "./action-policy.js";
import type {
  ActionContext,
  ActionHandler,
  ActionRecord,
  AgentAction,
} from "./types.js";

interface PendingAction {
  readonly action: AgentAction;
  readonly context: ActionContext;
}

/**
 * Routes agent actions through a policy layer to registered handlers,
 * with first-class confirmation workflows:
 *
 * 1. `execute` checks the policy (type allowlist, session budget).
 * 2. If confirmation is required the action parks as
 *    `awaiting_confirmation` — it does not silently fail.
 * 3. `confirm(id)` runs the handler; `deny(id)` cancels.
 *
 * Every attempt is recorded in an append-only history, which the
 * readiness evaluator later uses to compute action reliability.
 */
export class ActionRouter {
  private readonly policy: ActionPolicy;
  private readonly handlers = new Map<string, ActionHandler>();
  private readonly pending = new Map<string, PendingAction>();
  private readonly records: ActionRecord[] = [];
  private readonly attemptsBySession = new Map<string, number>();
  private readonly clock: Clock;

  constructor(options: ActionPolicyOptions & { clock?: Clock } = {}) {
    const { clock, ...policyOptions } = options;
    this.policy = new ActionPolicy(policyOptions);
    this.clock = clock ?? systemClock;
  }

  /** Register the handler for an action type (replaces any previous one). */
  register(type: string, handler: ActionHandler): this {
    this.handlers.set(type, handler);
    return this;
  }

  registerAll(handlers: Record<string, ActionHandler>): this {
    for (const [type, handler] of Object.entries(handlers)) {
      this.register(type, handler);
    }
    return this;
  }

  /** Action types with a registered handler. */
  get registeredTypes(): string[] {
    return [...this.handlers.keys()];
  }

  /**
   * Attempt to execute an action. Confirmation-gated actions are parked
   * and must be resolved with {@link confirm} or {@link deny}.
   */
  async execute(action: AgentAction, context: ActionContext): Promise<ActionRecord> {
    const attempts = this.attemptsBySession.get(context.sessionId) ?? 0;

    if (!this.policy.isAllowed(action)) {
      return this.record(action, context, {
        status: "blocked",
        reason: `Action type "${action.type}" is not allowed by policy`,
      });
    }
    if (!this.policy.withinSessionLimit(attempts)) {
      return this.record(action, context, {
        status: "blocked",
        reason: `Session limit of ${this.policy.config.maxPerSession} action attempts reached`,
      });
    }

    this.attemptsBySession.set(context.sessionId, attempts + 1);

    if (this.policy.requiresConfirmation(action)) {
      this.pending.set(action.id, { action, context });
      return this.record(action, context, { status: "awaiting_confirmation" });
    }

    return this.runHandler(action, context);
  }

  /** Execute a parked action after the user confirmed it. */
  async confirm(actionId: string): Promise<ActionRecord | undefined> {
    const parked = this.pending.get(actionId);
    if (!parked) return undefined;
    this.pending.delete(actionId);
    return this.runHandler(parked.action, parked.context);
  }

  /** Cancel a parked action the user refused. */
  deny(actionId: string): ActionRecord | undefined {
    const parked = this.pending.get(actionId);
    if (!parked) return undefined;
    this.pending.delete(actionId);
    return this.record(parked.action, parked.context, { status: "denied" });
  }

  /** Actions currently awaiting user confirmation. */
  pendingActions(): AgentAction[] {
    return [...this.pending.values()].map((p) => p.action);
  }

  /** Is a specific action parked awaiting confirmation? */
  isPending(actionId: string): boolean {
    return this.pending.has(actionId);
  }

  /** Append-only history of every recorded outcome. */
  history(): ActionRecord[] {
    return [...this.records];
  }

  clearHistory(): void {
    this.records.length = 0;
    this.attemptsBySession.clear();
    this.pending.clear();
  }

  private async runHandler(
    action: AgentAction,
    context: ActionContext,
  ): Promise<ActionRecord> {
    const handler = this.handlers.get(action.type);
    if (!handler) {
      return this.record(action, context, {
        status: "failed",
        error: `No handler registered for action type "${action.type}"`,
      });
    }
    try {
      const result = await handler(action, context);
      return this.record(action, context, { status: "succeeded", result });
    } catch (error) {
      return this.record(action, context, {
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private record(
    action: AgentAction,
    context: ActionContext,
    outcome:
      | { status: "awaiting_confirmation" }
      | { status: "denied" }
      | { status: "blocked"; reason: string }
      | { status: "succeeded"; result: unknown }
      | { status: "failed"; error: string },
  ): ActionRecord {
    const rec: ActionRecord = {
      actionId: action.id,
      type: action.type,
      status: outcome.status,
      ...(outcome.status === "blocked" ? { reason: outcome.reason } : {}),
      ...(outcome.status === "failed" ? { error: outcome.error } : {}),
      ...(outcome.status === "succeeded" ? { result: outcome.result } : {}),
      at: toIso(this.clock),
    };
    this.records.push(rec);
    return rec;
  }
}

export function createActionRouter(
  options?: ActionPolicyOptions & { clock?: Clock },
): ActionRouter {
  return new ActionRouter(options);
}
