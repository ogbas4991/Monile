import { systemClock, toIso, type Clock } from "../clock.js";

/** Broad category a context signal belongs to. */
export type ContextSignalType =
  | "device"
  | "user"
  | "app"
  | "environment"
  | "custom";

/**
 * A single piece of contextual information, e.g.
 * `{ type: "device", key: "batteryLevel", value: 0.4 }`.
 *
 * Mark a signal `sensitive: true` to have its value redacted from
 * snapshots by default (opt in with `{ includeSensitive: true }`).
 */
export interface ContextSignal {
  readonly type: ContextSignalType;
  readonly key: string;
  readonly value: unknown;
  readonly sensitive?: boolean;
}

/** An immutable point-in-time capture of all registered signals. */
export interface ContextSnapshot {
  readonly userId: string;
  readonly capturedAt: string;
  readonly signals: readonly ContextSignal[];
}

export interface SnapshotOptions {
  /** Include values of `sensitive` signals. Defaults to `false`. */
  includeSensitive?: boolean;
}

const REDACTED = "[REDACTED]";

/**
 * Collects typed context signals and produces privacy-aware snapshots.
 *
 * Signals are keyed by `type:key`, so a device battery level and a user
 * preference called "batteryLevel" can coexist.
 */
export class ContextEngine {
  private readonly signals = new Map<string, ContextSignal>();
  private readonly clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.clock = clock;
  }

  /** Register or replace a signal. */
  set(signal: ContextSignal): this {
    this.signals.set(`${signal.type}:${signal.key}`, signal);
    return this;
  }

  /** Convenience for setting several signals at once. */
  setAll(signals: readonly ContextSignal[]): this {
    for (const s of signals) this.set(s);
    return this;
  }

  get(type: ContextSignalType, key: string): ContextSignal | undefined {
    return this.signals.get(`${type}:${key}`);
  }

  remove(type: ContextSignalType, key: string): boolean {
    return this.signals.delete(`${type}:${key}`);
  }

  list(): ContextSignal[] {
    return [...this.signals.values()];
  }

  clear(): void {
    this.signals.clear();
  }

  /**
   * Capture a snapshot. Sensitive values are replaced with
   * `[REDACTED]` unless `includeSensitive` is set — snapshots are what
   * the runtime writes into session events, so privacy is the default.
   */
  snapshot(userId: string, options: SnapshotOptions = {}): ContextSnapshot {
    const includeSensitive = options.includeSensitive ?? false;
    const signals = [...this.signals.values()].map((signal) =>
      signal.sensitive && !includeSensitive
        ? { ...signal, value: REDACTED }
        : signal,
    );
    return {
      userId,
      capturedAt: toIso(this.clock),
      signals,
    };
  }
}

export function createContextEngine(clock?: Clock): ContextEngine {
  return new ContextEngine(clock);
}
