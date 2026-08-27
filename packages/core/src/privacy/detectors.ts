import type { PiiKind } from "./types.js";

/** A raw detector hit before overlap resolution. */
export interface RawSpan {
  readonly kind: PiiKind;
  readonly start: number;
  readonly end: number;
}

/**
 * When two detectors match overlapping text, the longer match wins;
 * ties break by this priority order (most specific kind first).
 */
const KIND_PRIORITY: readonly PiiKind[] = [
  "creditCard",
  "ssn",
  "apiKey",
  "email",
  "phone",
  "token",
  "ip",
];

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

// Phone: optional country code, optional (area) parentheses, then either
// 3-4 or 3-3-4 digit groups. Lookarounds prevent matching inside longer
// digit runs (e.g. credit cards) or after a digit+separator sequence.
const PHONE =
  /(?<!\d)(?<!\d[\s.-])(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?(?:\d{3}[\s.-]?\d{4}|\d{3}[\s.-]?\d{3}[\s.-]?\d{4})(?!\d)/g;

// Credit card: 16 digits in 4 groups, or 15-digit Amex layout.
// Every candidate is additionally Luhn-validated before being reported.
const CREDIT_CARD =
  /(?<!\d)(?:\d{4}[\s.-]?\d{4}[\s.-]?\d{4}[\s.-]?\d{4}|\d{4}[\s.-]?\d{6}[\s.-]?\d{5})(?!\d)/g;

const SSN = /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/g;

// API/service keys with common prefixes: sk-…, pk_…, api_…
const API_KEY =
  /(?<![A-Za-z0-9_-])(?:sk|pk|api)[_-][A-Za-z0-9_-]{16,}(?![A-Za-z0-9_-])/g;

// Opaque tokens: ≥32 chars of base64url/JWT-segment alphabet.
// Deliberately excludes "." "/" "+" so URLs and sentences don't trip it.
const TOKEN = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])/g;

const IPV4 = /(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])/g;

type Detector = (text: string) => RawSpan[];

function scan(re: RegExp, kind: PiiKind, validate?: (match: string) => boolean): Detector {
  return (text) => {
    const spans: RawSpan[] = [];
    const rx = new RegExp(re.source, re.flags);
    let m: RegExpExecArray | null;
    while ((m = rx.exec(text)) !== null) {
      if (m[0].length === 0) break; // safety: no zero-length loops
      if (!validate || validate(m[0])) {
        spans.push({ kind, start: m.index, end: m.index + m[0].length });
      }
    }
    return spans;
  };
}

export const DETECTORS: Readonly<Record<PiiKind, Detector>> = {
  email: scan(EMAIL, "email"),
  phone: scan(PHONE, "phone"),
  creditCard: scan(CREDIT_CARD, "creditCard", luhnValid),
  ssn: scan(SSN, "ssn"),
  apiKey: scan(API_KEY, "apiKey"),
  token: scan(TOKEN, "token"),
  ip: scan(IPV4, "ip", octetsValid),
};

/**
 * Run all detectors and resolve overlaps: longest match wins, ties break
 * by {@link KIND_PRIORITY}. Returned spans are ordered by position.
 */
export function detectSpans(
  text: string,
  enabled: Readonly<Record<PiiKind, boolean>>,
): RawSpan[] {
  const all: RawSpan[] = [];
  for (const kind of KIND_PRIORITY) {
    if (enabled[kind]) all.push(...DETECTORS[kind](text));
  }
  return resolveOverlaps(all);
}

function resolveOverlaps(spans: readonly RawSpan[]): RawSpan[] {
  const sorted = [...spans].sort((a, b) => {
    const lenA = a.end - a.start;
    const lenB = b.end - b.start;
    if (lenA !== lenB) return lenB - lenA;
    return KIND_PRIORITY.indexOf(a.kind) - KIND_PRIORITY.indexOf(b.kind);
  });

  const accepted: RawSpan[] = [];
  for (const span of sorted) {
    const overlaps = accepted.some(
      (s) => span.start < s.end && s.start < span.end,
    );
    if (!overlaps) accepted.push(span);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

/** Standard Luhn checksum used by credit card numbers. */
export function luhnValid(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, "");
  if (digits.length < 12) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    let n = d;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

function octetsValid(candidate: string): boolean {
  return candidate.split(".").every((o) => Number(o) <= 255);
}
