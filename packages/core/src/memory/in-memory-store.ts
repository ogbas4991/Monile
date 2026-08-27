import type { MemoryItem, MemoryStore } from "./types.js";

/**
 * Thread-safe-by-isolation in-memory store: a plain `Map` keyed by user.
 * Suitable for development, demos, and tests; swap in a persistent
 * `MemoryStore` for production.
 */
export class InMemoryStore implements MemoryStore {
  private readonly memories = new Map<string, MemoryItem[]>();

  add(item: MemoryItem): void {
    const list = this.memories.get(item.userId);
    if (list) list.push(item);
    else this.memories.set(item.userId, [item]);
  }

  list(userId: string): MemoryItem[] {
    return [...(this.memories.get(userId) ?? [])];
  }

  remove(userId: string, id: string): void {
    const list = this.memories.get(userId);
    if (!list) return;
    const idx = list.findIndex((m) => m.id === id);
    if (idx >= 0) list.splice(idx, 1);
  }

  clear(userId: string): void {
    this.memories.delete(userId);
  }

  clearAll(): void {
    this.memories.clear();
  }

  get size(): number {
    let total = 0;
    for (const list of this.memories.values()) total += list.length;
    return total;
  }
}
