/**
 * Creates a prefixed, collision-resistant identifier.
 *
 * Format: `<prefix>_<uuid>` e.g. `run_9b4c1f2e-...`
 *
 * Falls back to a `Math.random`-based generator when
 * `crypto.randomUUID` is unavailable (older runtimes).
 */
export function createId(prefix: string): string {
  const uuid = randomUuid();
  return `${prefix}_${uuid}`;
}

function randomUuid(): string {
  const g = globalThis as { crypto?: { randomUUID?: () => string } };
  if (typeof g.crypto?.randomUUID === "function") {
    return g.crypto.randomUUID();
  }
  // Fallback: RFC4122 v4 shape without crypto guarantees.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
