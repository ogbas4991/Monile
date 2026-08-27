/** Thrown when `privacyMode: "block"` stops a run because PII was detected. */
export class PrivacyBlockedError extends Error {
  readonly code = "MONILE_PRIVACY_BLOCKED";
  readonly findings: number;

  constructor(findings: number) {
    super(
      `Run blocked by privacy guard: ${findings} PII finding(s) detected and privacyMode is "block".`,
    );
    this.name = "PrivacyBlockedError";
    this.findings = findings;
  }
}

/** Thrown when `run()` is called with unusable input (e.g. empty text). */
export class InvalidInputError extends Error {
  readonly code = "MONILE_INVALID_INPUT";

  constructor(reason: string) {
    super(`Invalid agent input: ${reason}`);
    this.name = "InvalidInputError";
  }
}

/** Thrown when `run()` is called while another run is still in flight. */
export class RunInProgressError extends Error {
  readonly code = "MONILE_RUN_IN_PROGRESS";

  constructor(sessionId: string) {
    super(
      `A run is already in progress (session ${sessionId}). Await the previous run() before starting another.`,
    );
    this.name = "RunInProgressError";
  }
}

