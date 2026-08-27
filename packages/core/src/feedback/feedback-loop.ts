import { createId } from "../id.js";
import { systemClock, toIso, type Clock } from "../clock.js";

export type Rating = "up" | "down";

export type FeedbackEntry =
  | {
      readonly id: string;
      readonly kind: "event";
      readonly name: string;
      readonly payload?: Readonly<Record<string, unknown>>;
      readonly at: string;
    }
  | {
      readonly id: string;
      readonly kind: "rating";
      readonly rating: Rating;
      readonly note?: string;
      /** What the rating applies to: a response, an action, a session… */
      readonly ref?: string;
      readonly at: string;
    };

export interface FeedbackStats {
  readonly totalEntries: number;
  readonly eventsByName: Readonly<Record<string, number>>;
  readonly up: number;
  readonly down: number;
  /** `up / (up + down)`, or `null` when there are no ratings yet. */
  readonly approvalRate: number | null;
}

/**
 * Lightweight telemetry for a session: automatic events emitted by the
 * runtime (runs, redactions, actions) plus explicit user ratings
 * (thumbs up / down). Feeds readiness scoring with real signals.
 */
export class FeedbackLoop {
  private readonly entries: FeedbackEntry[] = [];
  private readonly clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.clock = clock;
  }

  /** Record a named event, e.g. `privacy_redacted`. */
  record(name: string, payload?: Readonly<Record<string, unknown>>): FeedbackEntry {
    const entry: FeedbackEntry = {
      id: createId("fb"),
      kind: "event",
      name,
      ...(payload ? { payload } : {}),
      at: toIso(this.clock),
    };
    this.entries.push(entry);
    return entry;
  }

  /** Record an explicit user rating. */
  rate(rating: Rating, options: { ref?: string; note?: string } = {}): FeedbackEntry {
    const entry: FeedbackEntry = {
      id: createId("fb"),
      kind: "rating",
      rating,
      ...(options.ref ? { ref: options.ref } : {}),
      ...(options.note ? { note: options.note } : {}),
      at: toIso(this.clock),
    };
    this.entries.push(entry);
    return entry;
  }

  list(): FeedbackEntry[] {
    return [...this.entries];
  }

  stats(): FeedbackStats {
    const eventsByName: Record<string, number> = {};
    let up = 0;
    let down = 0;
    for (const e of this.entries) {
      if (e.kind === "event") {
        eventsByName[e.name] = (eventsByName[e.name] ?? 0) + 1;
      } else if (e.rating === "up") {
        up++;
      } else {
        down++;
      }
    }
    const rated = up + down;
    return {
      totalEntries: this.entries.length,
      eventsByName,
      up,
      down,
      approvalRate: rated === 0 ? null : up / rated,
    };
  }

  clear(): void {
    this.entries.length = 0;
  }
}

export function createFeedbackLoop(clock?: Clock): FeedbackLoop {
  return new FeedbackLoop(clock);
}
