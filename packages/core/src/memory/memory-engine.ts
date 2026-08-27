import { createId } from "../id.js";
import { systemClock, toIso, type Clock } from "../clock.js";
import { InMemoryStore } from "./in-memory-store.js";
import { relevanceScore } from "./scoring.js";
import type {
  MemoryItem,
  MemoryMatch,
  MemoryStore,
  RecallOptions,
  RememberOptions,
} from "./types.js";

export interface MemoryEngineOptions {
  clock?: Clock;
  /** Recency half-life in days for ranking. Default 14. */
  recencyHalfLifeDays?: number;
}

/**
 * Retrieval-augmented local memory: write memories, then recall them
 * ranked by a blend of text similarity (60%), importance (25%), and
 * recency decay (15%).
 *
 * Unlike naive substring matching, this ranks partial word overlap and
 * prefers fresh, important memories when relevance ties.
 */
export class MemoryEngine {
  private readonly store: MemoryStore;
  private readonly clock: Clock;
  private readonly halfLifeDays: number;

  constructor(store: MemoryStore, options: MemoryEngineOptions = {}) {
    this.store = store;
    this.clock = options.clock ?? systemClock;
    this.halfLifeDays = options.recencyHalfLifeDays ?? 14;
  }

  /** Store a new memory and return it (with generated id and timestamps). */
  async remember(
    userId: string,
    content: string,
    options: RememberOptions = {},
  ): Promise<MemoryItem> {
    const now = toIso(this.clock);
    const item: MemoryItem = {
      id: createId("mem"),
      userId,
      content,
      tags: [...(options.tags ?? [])],
      importance: normalizeImportance(options.importance),
      createdAt: now,
      updatedAt: now,
    };
    await this.store.add(item);
    return item;
  }

  /** Retrieve memories relevant to a query, best match first. */
  async recall(
    userId: string,
    query: string,
    options: RecallOptions = {},
  ): Promise<MemoryMatch[]> {
    const limit = options.limit ?? 5;
    const minScore = options.minScore ?? 0;
    const touch = options.touch ?? true;
    const now = this.clock();
    const items = await this.store.list(userId);

    const matches = items
      .map((item) => ({
        item,
        score: relevanceScore({
          query,
          content: item.content,
          tags: item.tags,
          importance: item.importance,
          createdAt: item.createdAt,
          now,
        }),
      }))
      .filter((m) => m.score >= minScore)
      .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
      .slice(0, Math.max(0, limit));

    if (touch && matches.length > 0) {
      const accessedAt = toIso(this.clock);
      for (const m of matches) {
        m.item.lastAccessedAt = accessedAt;
      }
    }

    return matches;
  }

  /** List every memory for a user, oldest first. */
  async list(userId: string): Promise<MemoryItem[]> {
    const items = await this.store.list(userId);
    return [...items].sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt),
    );
  }

  /** Forget one memory. Returns true when something was removed. */
  async forget(userId: string, id: string): Promise<boolean> {
    if (!this.store.remove) return false;
    const items = await this.store.list(userId);
    if (!items.some((m) => m.id === id)) return false;
    await this.store.remove(userId, id);
    return true;
  }

  /** Forget everything stored for a user. */
  async clear(userId: string): Promise<void> {
    await this.store.clear(userId);
  }
}

/**
 * Default engine over an {@link InMemoryStore}.
 * Pass your own store to persist memories elsewhere.
 */
export function createMemoryEngine(
  options?: MemoryEngineOptions & { store?: MemoryStore },
): MemoryEngine {
  const { store, ...rest } = options ?? {};
  return new MemoryEngine(store ?? new InMemoryStore(), rest);
}

function normalizeImportance(importance: number | undefined): number {
  if (importance === undefined) return 0.5;
  if (Number.isNaN(importance)) return 0.5;
  return Math.min(1, Math.max(0, importance));
}
