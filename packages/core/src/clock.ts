/**
 * A clock abstraction so time-dependent behaviour (memory recency decay,
 * timestamps) is deterministic under test and injectable in production.
 */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

export function toIso(clock: Clock): string {
  return clock().toISOString();
}

/** Age in (fractional) days between an ISO timestamp and "now". */
export function ageInDays(iso: string, now: Date): number {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return Number.POSITIVE_INFINITY;
  const ms = now.getTime() - then;
  return ms / (24 * 60 * 60 * 1000);
}
