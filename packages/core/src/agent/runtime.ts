import { systemClock, toIso, type Clock } from "../clock.js";
import {
  InvalidInputError,
  PrivacyBlockedError,
  RunInProgressError,
} from "../errors.js";
import { createId } from "../id.js";
import type { ActionRecord, AgentAction } from "../actions/types.js";
import { ACTION_TYPES } from "../actions/types.js";
import { ActionRouter } from "../actions/action-router.js";
import { ContextEngine, type ContextSnapshot } from "../context/context.js";
import { FeedbackLoop } from "../feedback/feedback-loop.js";
import { createMemoryEngine, type MemoryEngine } from "../memory/memory-engine.js";
import type { MemoryMatch } from "../memory/types.js";
import { PrivacyGuard } from "../privacy/privacy-guard.js";
import type { PrivacyReport } from "../privacy/types.js";
import { createReadinessEvaluator } from "../readiness/readiness.js";
import type {
  OfflineSupport,
  ReadinessEvaluator,
  ReadinessInput,
  ReadinessReport,
  ReleaseReadiness,
  UxContinuity,
} from "../readiness/types.js";
import {
  createAgentEvent,
  type AgentEvent,
  type AgentEventType,
} from "./events.js";
import { offlineResponder, type Responder } from "./responder.js";

export type SessionStatus = "running" | "completed" | "failed";

export interface AgentSession {
  readonly id: string;
  readonly userId: string;
  readonly startedAt: string;
  readonly events: AgentEvent[];
  readonly feedback: FeedbackLoop;
  status: SessionStatus;
  completedAt?: string;
}

/**
 * A subsystem option: `undefined` installs the default engine,
 * `false` disables the subsystem entirely, an instance customises it.
 */
export type SubsystemOption<T> = T | false | undefined;

export interface AgentRuntimeOptions {
  /** User this agent acts for; scopes memory and actions. */
  readonly userId: string;
  /** Display name. Default `"Monile Agent"`. */
  readonly name?: string;
  readonly context?: SubsystemOption<ContextEngine>;
  readonly memory?: SubsystemOption<MemoryEngine>;
  readonly privacy?: SubsystemOption<PrivacyGuard>;
  readonly actions?: SubsystemOption<ActionRouter>;
  /** Model adapter. Default: deterministic {@link offlineResponder}. */
  readonly responder?: Responder;
  readonly readinessEvaluator?: ReadinessEvaluator;
  /** Product-level readiness answers. Defaults: partial / good / review. */
  readonly readinessInput?: {
    readonly offline?: OfflineSupport;
    readonly ux?: UxContinuity;
    readonly release?: ReleaseReadiness;
  };
  /** `redact` (default) scrubs PII; `block` fails the run when PII is found. */
  readonly privacyMode?: "redact" | "block";
  /** Execute proposed actions through the router. Default `true`. */
  readonly executeActions?: boolean;
  /** Cap on proposed actions per run. Default `5`. */
  readonly maxProposedActions?: number;
  /** Memories fetched per run. Default `5`. */
  readonly memoryLimit?: number;
  readonly clock?: Clock;
}

export interface AgentRunResult {
  readonly sessionId: string;
  readonly response: string;
  readonly proposedActions: readonly AgentAction[];
  readonly actionRecords: readonly ActionRecord[];
  /** Actions parked as `awaiting_confirmation` for this run. */
  readonly pendingActions: readonly AgentAction[];
  readonly memoriesUsed: readonly MemoryMatch[];
  readonly privacy: PrivacyReport | null;
  readonly readiness: ReadinessReport;
}

type EventListener = (event: AgentEvent) => void;

const PREVIEW_LIMIT = 100;

/**
 * Orchestrates the full agent pipeline for one user:
 *
 *   input → context snapshot → memory recall → privacy guard →
 *   responder → action routing → readiness scoring → completion
 *
 * Every stage emits an {@link AgentEvent} (subscribe with {@link on}),
 * is appended to the session log, and mirrors into the session's
 * {@link FeedbackLoop}. Failed runs never emit `run_completed`; they
 * emit `run_failed` with the stage and reason.
 */
export class AgentRuntime {
  readonly name: string;
  readonly userId: string;

  private readonly context?: ContextEngine;
  private readonly memory?: MemoryEngine;
  private readonly privacy?: PrivacyGuard;
  private readonly actions?: ActionRouter;
  private readonly responder: Responder;
  private readonly readiness: ReadinessEvaluator;
  private readonly readinessProduct: {
    offline: OfflineSupport;
    ux: UxContinuity;
    release: ReleaseReadiness;
  };
  private readonly privacyMode: "redact" | "block";
  private readonly executeActions: boolean;
  private readonly maxProposedActions: number;
  private readonly memoryLimit: number;
  private readonly clock: Clock;

  private readonly sessionsById = new Map<string, AgentSession>();
  private readonly listeners = new Set<EventListener>();
  private current?: AgentSession;
  private inFlight = false;
  private last?: AgentRunResult;

  // Telemetry for readiness scoring.
  private totalRuns = 0;
  private memoryRuns = 0;
  private memoryHits = 0;
  private privacyRuns = 0;

  constructor(options: AgentRuntimeOptions) {
    if (!options.userId || typeof options.userId !== "string") {
      throw new InvalidInputError("options.userId is required");
    }
    this.userId = options.userId;
    this.name = options.name ?? "Monile Agent";
    this.context = subsystem(options.context, () => new ContextEngine());
    this.memory = subsystem(options.memory, () => createMemoryEngine());
    this.privacy = subsystem(options.privacy, () => new PrivacyGuard());
    this.actions = subsystem(options.actions, () => new ActionRouter());

    // The default router ships with one handler wired to the default
    // memory engine, so "remember this" works out of the box.
    if (!options.actions && this.actions && this.memory) {
      const memory = this.memory;
      const userId = this.userId;
      this.actions.register(ACTION_TYPES.saveMemory, async (action) => {
        const content = action.params["content"];
        if (typeof content !== "string" || content.trim().length === 0) {
          throw new Error("save_memory requires a non-empty string 'content' param");
        }
        return memory.remember(userId, content, {
          tags: Array.isArray(action.params["tags"])
            ? (action.params["tags"] as string[])
            : [],
        });
      });
    }
    this.responder = options.responder ?? offlineResponder;
    this.readiness = options.readinessEvaluator ?? createReadinessEvaluator();
    const ri = options.readinessInput ?? {};
    this.readinessProduct = {
      offline: ri.offline ?? "partial",
      ux: ri.ux ?? "good",
      release: ri.release ?? "review",
    };
    this.privacyMode = options.privacyMode ?? "redact";
    this.executeActions = options.executeActions ?? true;
    this.maxProposedActions = options.maxProposedActions ?? 5;
    this.memoryLimit = options.memoryLimit ?? 5;
    this.clock = options.clock ?? systemClock;
  }

  /**
   * Run the pipeline for one user input. Sessions are per-run; one run
   * at a time (concurrent `run()` calls reject with
   * {@link RunInProgressError}).
   */
  async run(input: string | { text: string }): Promise<AgentRunResult> {
    const text = typeof input === "string" ? input : input?.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      throw new InvalidInputError("input text must be a non-empty string");
    }
    if (this.inFlight && this.current) {
      throw new RunInProgressError(this.current.id);
    }

    this.inFlight = true;
    const session = this.beginSession();
    this.current = session;

    try {
      const result = await this.pipeline(session, text);
      session.status = "completed";
      session.completedAt = toIso(this.clock);
      this.last = result;
      return result;
    } catch (error) {
      session.status = "failed";
      session.completedAt = toIso(this.clock);
      throw error;
    } finally {
      this.inFlight = false;
    }
  }

  /** Subscribe to pipeline events across all sessions. Returns unsubscribe. */
  on(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  session(id: string): AgentSession | undefined {
    return this.sessionsById.get(id);
  }

  sessions(): AgentSession[] {
    return [...this.sessionsById.values()];
  }

  get currentSession(): AgentSession | undefined {
    return this.current;
  }

  get lastResult(): AgentRunResult | undefined {
    return this.last;
  }

  /** Confirm a parked action from the most recent run. */
  async confirmAction(actionId: string): Promise<ActionRecord | undefined> {
    return this.actions?.confirm(actionId);
  }

  /** Deny a parked action from the most recent run. */
  denyAction(actionId: string): ActionRecord | undefined {
    return this.actions?.deny(actionId);
  }

  // ── Pipeline ─────────────────────────────────────────────────────────

  private async pipeline(session: AgentSession, text: string): Promise<AgentRunResult> {
    const emit = (
      type: AgentEventType,
      payload?: Readonly<Record<string, unknown>>,
    ) => {
      const event = createAgentEvent(session.id, type, toIso(this.clock), payload);
      session.events.push(event);
      for (const listener of this.listeners) {
        try {
          listener(event);
        } catch {
          // Listener failures must never break the pipeline.
        }
      }
      return event;
    };

    const fail = (stage: string, reason: string, error?: Error) => {
      emit("run_failed", { stage, reason });
      session.feedback.record("run_failed", { stage, reason });
      return error;
    };

    this.totalRuns++;

    // 1. Input
    emit("run_started", { inputLength: text.length });

    // 2. Context snapshot
    let snapshot: ContextSnapshot | undefined;
    if (this.context) {
      snapshot = this.context.snapshot(this.userId);
      const sensitive = snapshot.signals.filter((s) => s.value === "[REDACTED]").length;
      emit("context_captured", {
        signalCount: snapshot.signals.length,
        sensitiveSignals: sensitive,
      });
    }

    // 3. Memory recall
    let memories: MemoryMatch[] = [];
    if (this.memory) {
      this.memoryRuns++;
      memories = await this.memory.recall(this.userId, text, {
        limit: this.memoryLimit,
      });
      if (memories.length > 0) this.memoryHits++;
      emit("memory_retrieved", {
        count: memories.length,
        matches: memories.map((m) => ({
          id: m.item.id,
          score: Number(m.score.toFixed(3)),
          preview: preview(m.item.content),
        })),
      });
    }

    // 4. Privacy guard
    let privacyReport: PrivacyReport | null = null;
    let sanitized = text;
    let findings = 0;
    if (this.privacy) {
      this.privacyRuns++;
      privacyReport = this.privacy.redact(text);
      sanitized = privacyReport.text;
      findings = privacyReport.findings.length;
      emit("privacy_inspected", {
        findings,
        kinds: [...new Set(privacyReport.findings.map((f) => f.kind))],
      });
      if (findings > 0) {
        session.feedback.record("privacy_redacted", { findings });
        if (this.privacyMode === "block") {
          throw fail(
            "privacy",
            "PII detected and privacyMode is 'block'",
            new PrivacyBlockedError(findings),
          );
        }
      }
    }

    // 5. Responder
    const responderOutput = await this.callResponder(session, emit, fail, {
      sanitizedInput: sanitized,
      findings,
      context: snapshot,
      memories,
      sessionId: session.id,
      userId: this.userId,
    });
    emit("response_generated", { preview: preview(responderOutput.text, 200) });

    // 6. Actions
    const proposed = [...(responderOutput.actions ?? [])].slice(
      0,
      this.maxProposedActions,
    );
    const dropped = (responderOutput.actions?.length ?? 0) - proposed.length;
    emit("actions_proposed", {
      count: proposed.length,
      dropped: dropped > 0 ? dropped : 0,
      executing: this.executeActions && !!this.actions,
    });

    const actionRecords: ActionRecord[] = [];
    if (this.executeActions && this.actions) {
      const ctx = { sessionId: session.id, userId: this.userId };
      for (const action of proposed) {
        const record = await this.actions.execute(action, ctx);
        actionRecords.push(record);
        emit("action_executed", {
          actionId: record.actionId,
          type: record.type,
          status: record.status,
          ...(record.reason ? { reason: record.reason } : {}),
          ...(record.error ? { error: record.error } : {}),
        });
        session.feedback.record("action_executed", {
          actionId: record.actionId,
          type: record.type,
          status: record.status,
        });
      }
    }

    // 7. Readiness
    const readiness = this.readiness.evaluate(this.buildReadinessInput());
    emit("readiness_scored", { overall: readiness.overall, level: readiness.level });

    // 8. Completion
    const pendingIds = new Set(
      actionRecords
        .filter((r) => r.status === "awaiting_confirmation")
        .map((r) => r.actionId),
    );
    const result: AgentRunResult = {
      sessionId: session.id,
      response: responderOutput.text,
      proposedActions: proposed,
      actionRecords,
      pendingActions: proposed.filter((a) => pendingIds.has(a.id)),
      memoriesUsed: memories,
      privacy: privacyReport,
      readiness,
    };

    emit("run_completed", {
      redactions: findings,
      actionsExecuted: actionRecords.filter((r) => r.status === "succeeded").length,
      actionsPending: result.pendingActions.length,
      memoriesUsed: memories.length,
      overallReadiness: readiness.overall,
    });
    session.feedback.record("run_completed", {
      redactions: findings,
      actions: actionRecords.length,
      memories: memories.length,
    });

    return result;
  }

  private async callResponder(
    session: AgentSession,
    emit: (type: AgentEventType, payload?: Readonly<Record<string, unknown>>) => void,
    fail: (stage: string, reason: string, error?: Error) => Error | undefined,
    input: Parameters<Responder>[0],
  ) {
    try {
      return await this.responder(input);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw fail(
        "responder",
        `Responder failed: ${message}`,
        error instanceof Error ? error : new Error(message),
      );
    }
  }

  private buildReadinessInput(): ReadinessInput {
    const executed = (this.actions?.history() ?? []).filter(
      (r) => r.status === "succeeded" || r.status === "failed",
    );
    const succeeded = executed.filter((r) => r.status === "succeeded").length;

    return {
      capabilities: {
        context: !!this.context,
        memory: !!this.memory,
        privacy: !!this.privacy,
        actions: !!this.actions,
      },
      telemetry: {
        memoryHitRate:
          this.memoryRuns > 0 ? this.memoryHits / this.memoryRuns : undefined,
        actionSuccessRate:
          executed.length > 0 ? succeeded / executed.length : undefined,
        privacyCoverage:
          this.totalRuns > 0 ? this.privacyRuns / this.totalRuns : undefined,
      },
      offline: this.readinessProduct.offline,
      ux: this.readinessProduct.ux,
      release: this.readinessProduct.release,
    };
  }

  private beginSession(): AgentSession {
    const session: AgentSession = {
      id: createId("session"),
      userId: this.userId,
      startedAt: toIso(this.clock),
      events: [],
      feedback: new FeedbackLoop(this.clock),
      status: "running",
    };
    this.sessionsById.set(session.id, session);
    return session;
  }
}

function subsystem<T>(option: SubsystemOption<T>, createDefault: () => T): T | undefined {
  if (option === false) return undefined;
  return option ?? createDefault();
}

function preview(text: string, limit = PREVIEW_LIMIT): string {
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

/**
 * Create an agent. Every subsystem has a sensible default, so the
 * minimal agent is fully functional out of the box.
 */
export function createAgent(options: AgentRuntimeOptions): AgentRuntime {
  return new AgentRuntime(options);
}
