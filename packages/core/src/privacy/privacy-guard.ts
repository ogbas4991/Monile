import { detectSpans } from "./detectors.js";
import {
  defaultPrivacyPolicy,
  type PiiFinding,
  type PiiKind,
  type PrivacyPolicyConfig,
  type PrivacyReport,
} from "./types.js";

export interface PrivacyGuardOptions {
  /** Disable specific detectors: `{ ip: false }`. */
  readonly disable?: readonly PiiKind[];
  /** Override placeholders: `{ email: "<email>" }`. */
  readonly placeholders?: Readonly<Partial<Record<PiiKind, string>>>;
  /** `redact` (default) rewrites text; `detect` reports without rewriting. */
  readonly mode?: PrivacyPolicyConfig["mode"];
}

/**
 * Scans text for personally identifiable information and redacts it with
 * placeholders.
 *
 * Design notes:
 * - Redaction is a single pass over resolved, non-overlapping spans —
 *   placeholders can never be re-matched by a later detector.
 * - Detected originals are never retained in the report; only kind,
 *   position, and the replacement placeholder are kept.
 */
export class PrivacyGuard {
  private readonly policy: PrivacyPolicyConfig;

  constructor(options: PrivacyGuardOptions = {}) {
    const base = defaultPrivacyPolicy();
    const enabled = { ...base.enabled };
    for (const kind of options.disable ?? []) enabled[kind] = false;
    this.policy = {
      enabled,
      mode: options.mode ?? base.mode,
      placeholders: { ...base.placeholders, ...options.placeholders },
    };
  }

  /** All detectors that are currently active. */
  get enabledKinds(): PiiKind[] {
    return (Object.keys(this.policy.enabled) as PiiKind[]).filter(
      (k) => this.policy.enabled[k],
    );
  }

  /** Detect PII without altering the text. */
  detect(text: string): PiiFinding[] {
    return detectSpans(text, this.policy.enabled).map((span) => ({
      kind: span.kind,
      start: span.start,
      end: span.end,
      replacement: this.placeholderFor(span.kind),
    }));
  }

  /** Detect PII and rewrite it with placeholders. */
  redact(text: string): PrivacyReport {
    const findings = this.detect(text);
    if (findings.length === 0 || this.policy.mode === "detect") {
      return { text, findings, safe: findings.length === 0 };
    }

    // Walk backwards so earlier splices don't shift later offsets.
    let redacted = text;
    for (let i = findings.length - 1; i >= 0; i--) {
      const f = findings[i]!;
      redacted =
        redacted.slice(0, f.start) + f.replacement + redacted.slice(f.end);
    }
    return { text: redacted, findings, safe: false };
  }

  /** Placeholder configured for a kind. */
  placeholderFor(kind: PiiKind): string {
    return this.policy.placeholders[kind] ?? `[REDACTED:${kind}]`;
  }
}

export function createPrivacyGuard(options?: PrivacyGuardOptions): PrivacyGuard {
  return new PrivacyGuard(options);
}
