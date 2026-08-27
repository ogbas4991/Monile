import { ageInDays } from "../clock.js";

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "of", "to", "in", "on", "at",
  "for", "with", "is", "are", "was", "were", "be", "been", "it", "this",
  "that", "i", "me", "my", "we", "our", "you", "your",
]);

/**
 * Lowercase, strip punctuation (apostrophes are removed so possessives
 * and contractions stay whole: "User's" -> "users"), drop stopwords.
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[''`]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0 && !STOPWORDS.has(t));
}

/**
 * Cosine similarity over binary token vectors:
 * |A ∩ B| / sqrt(|A| · |B|), in [0, 1].
 *
 * Chosen over Jaccard because it saturates less aggressively when the
 * query is much shorter than the stored content (the common case).
 */
export function textSimilarity(a: string, b: string): number {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  if (ta.size === 0 || tb.size === 0) return 0;

  let overlap = 0;
  for (const t of ta) if (tb.has(t)) overlap++;

  return overlap / Math.sqrt(ta.size * tb.size);
}

/**
 * Exponential recency score in [0, 1]: a memory half a half-life old
 * scores 0.5, a fresh memory scores 1. Future timestamps clamp to 1.
 */
export function recencyScore(
  iso: string,
  now: Date,
  halfLifeDays = 14,
): number {
  const age = ageInDays(iso, now);
  if (Number.isNaN(age)) return 0;
  if (age <= 0) return 1;
  return Math.pow(0.5, age / halfLifeDays);
}

export const SIMILARITY_WEIGHT = 0.6;
export const IMPORTANCE_WEIGHT = 0.25;
export const RECENCY_WEIGHT = 0.15;

/** Blend similarity, importance, and recency into one relevance score. */
export function relevanceScore(input: {
  query: string;
  content: string;
  tags: readonly string[];
  importance: number;
  createdAt: string;
  now: Date;
}): number {
  const similarity = textSimilarity(
    input.query,
    `${input.content} ${input.tags.join(" ")}`,
  );
  const recency = recencyScore(input.createdAt, input.now);
  const raw =
    SIMILARITY_WEIGHT * similarity +
    IMPORTANCE_WEIGHT * input.importance +
    RECENCY_WEIGHT * recency;
  return clamp01(raw);
}

export function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}
