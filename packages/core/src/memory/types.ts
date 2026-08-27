/** A single stored memory, scoped to a user. */
export interface MemoryItem {
  readonly id: string;
  readonly userId: string;
  readonly content: string;
  readonly tags: readonly string[];
  /** Importance in [0, 1]; biases retrieval ranking. Defaults to 0.5. */
  readonly importance: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Set when the memory was last returned by a retrieval. */
  lastAccessedAt?: string;
}

/**
 * Persistence contract for memory storage. Ship any backend you like —
 * an in-memory map, SQLite, MMKV — as long as it fulfils this interface.
 */
export interface MemoryStore {
  add(item: MemoryItem): void | Promise<void>;
  list(userId: string): MemoryItem[] | Promise<MemoryItem[]>;
  /** Optional: remove one memory by id. */
  remove?(userId: string, id: string): void | Promise<void>;
  /** Remove every memory for a user. */
  clear(userId: string): void | Promise<void>;
}

/** A retrieval result with its relevance score in [0, 1]. */
export interface MemoryMatch {
  readonly item: MemoryItem;
  readonly score: number;
}

export interface RememberOptions {
  tags?: readonly string[];
  importance?: number;
}

export interface RecallOptions {
  /** Maximum number of results. Default 5. */
  limit?: number;
  /** Drop matches scoring below this threshold. Default 0. */
  minScore?: number;
  /** Update `lastAccessedAt` on returned items. Default true. */
  touch?: boolean;
}
