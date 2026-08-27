/** Categories of personally identifiable information Monile can detect. */
export type PiiKind =
  | "email"
  | "phone"
  | "creditCard"
  | "ssn"
  | "apiKey"
  | "token"
  | "ip";

/** A detected PII occurrence in the *original* text. */
export interface PiiFinding {
  readonly kind: PiiKind;
  /** Start offset (inclusive) in the original text. */
  readonly start: number;
  /** End offset (exclusive) in the original text. */
  readonly end: number;
  /** Placeholder that replaces the finding. */
  readonly replacement: string;
}

export interface PrivacyReport {
  /** The processed text (redacted by {@link PrivacyGuard.redact}). */
  readonly text: string;
  /** All findings, ordered by position. Originals are never stored. */
  readonly findings: readonly PiiFinding[];
  /** True when nothing was detected. */
  readonly safe: boolean;
}

export type PrivacyMode = "redact" | "detect";

export interface PrivacyPolicyConfig {
  /** Which detectors are active. Defaults to all. */
  readonly enabled: Readonly<Record<PiiKind, boolean>>;
  /** `redact` rewrites the text; `detect` leaves it untouched. */
  readonly mode: PrivacyMode;
  /** Placeholder per kind, e.g. `email -> "[REDACTED:EMAIL]"`. */
  readonly placeholders: Readonly<Record<PiiKind, string>>;
}

/** Placeholder template for a kind: `[REDACTED:EMAIL]`, `[REDACTED:IP]`, … */
export function defaultPlaceholder(kind: PiiKind): string {
  return `[REDACTED:${kind.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase()}]`;
}

export function defaultPrivacyPolicy(): PrivacyPolicyConfig {
  const kinds: PiiKind[] = [
    "email",
    "phone",
    "creditCard",
    "ssn",
    "apiKey",
    "token",
    "ip",
  ];
  const enabled = {} as Record<PiiKind, boolean>;
  const placeholders = {} as Record<PiiKind, string>;
  for (const k of kinds) {
    enabled[k] = true;
    placeholders[k] = defaultPlaceholder(k);
  }
  return { enabled, mode: "redact", placeholders };
}
