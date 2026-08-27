# Monile Architecture

Monile is organised around one idea: an AI-native mobile product is a
**pipeline** with clearly separated subsystems, each of which must be
observable, testable, and replaceable.

```text
┌───────────────────────────── AgentRuntime ─────────────────────────────┐
│                                                                        │
│  input ──▶ ContextEngine ──▶ MemoryEngine ──▶ PrivacyGuard ──▶ Responder
│              (signals)       (ranked recall)   (span redaction)  (model)│
│                                                                        │
│  ResponderOutput ──▶ ActionRouter ──▶ FeedbackLoop ──▶ ReadinessScorer  │
│                     (policy/confirm)   (telemetry)     (7 dimensions)   │
│                                                                        │
│  every stage ──▶ AgentEvent ──▶ session log + subscribers               │
└────────────────────────────────────────────────────────────────────────┘
```

## Design principles

1. **Privacy by default.** Raw input never enters session events.
   Detected PII originals are never retained in reports. Sensitive
   context signals are redacted in snapshots unless explicitly included.
   A memory saved from a redacted run stores the redacted text.
2. **Everything is injectable.** Every subsystem accepts three states:
   absent (use a working default), `false` (disable — readiness scoring
   reflects it), or a custom instance.
3. **Deterministic and offline-first.** The default responder needs no
   network, so the entire pipeline is testable and demoable without API
   keys. Real models are one `responder` away.
4. **Fail honestly.** Blocked actions say why. Confirmation-gated actions
   *park* instead of silently failing. Aborted runs emit `run_failed`
   with the stage and reason.

## Subsystems

### Context (`context/`)

Signals are typed (`device`, `user`, `app`, `environment`, `custom`) and
keyed by `type:key`. Snapshots are point-in-time captures attached to each
run. A signal marked `sensitive: true` has its value replaced with
`[REDACTED]` in every snapshot — including the copy handed to the
responder — unless the caller passes `{ includeSensitive: true }`.

### Memory (`memory/`)

A `MemoryStore` interface (add/list/remove/clear) with an in-memory
default. Retrieval scores each candidate:

```
score = 0.60 · similarity(query, content + tags)
      + 0.25 · importance
      + 0.15 · 0.5^(ageDays / 14)
```

Similarity is cosine over binary token vectors (stopwords removed,
apostrophes folded), chosen over Jaccard because it degrades gracefully
when the query is much shorter than stored content. Recency uses a 14-day
half-life so a memory from last week still outranks an identical one from
two months ago. Retrieved items get `lastAccessedAt` stamped.

### Privacy (`privacy/`)

Detectors return **spans**; an overlap resolver sorts candidates by length
(longest first, most-specific kind on ties) and keeps non-overlapping
winners. Redaction then splices placeholders in a single reverse pass:

- Placeholders can never be re-matched by a later detector (a classic bug
  with iterative `String.replace` redaction).
- Credit-card candidates are Luhn-validated — `4111111111111111` is
  flagged, `4111111111111112` is not, and no "phone number" inside a card
  is ever reported.
- Phone lookarounds prevent matches inside longer digit runs.
- Reports carry kind + position + placeholder — never the matched text.

### Actions (`actions/`)

`ActionRouter` enforces an `ActionPolicy` (type allowlist, per-session
attempt budget, destructive-requires-confirmation), then dispatches to a
registered handler. The workflow states:

| Status | Meaning |
|---|---|
| `blocked` | Policy refused (allowlist or session budget); `reason` explains |
| `awaiting_confirmation` | Parked; resolve with `confirm()` / `deny()` |
| `denied` | User refused the parked action |
| `succeeded` | Handler returned |
| `failed` | Handler threw or no handler exists; `error` explains |

Every attempt appends an `ActionRecord` — the audit trail the readiness
scorer reads.

### Feedback (`feedback/`)

Per-session `FeedbackLoop` collects automatic events (`privacy_redacted`,
`action_executed`, `run_completed`, `run_failed`) and explicit ratings
(up/down with optional note and reference). `stats()` aggregates counts
and an approval rate.

### Readiness (`readiness/`)

Seven weighted dimensions, each 0–100:

| Dimension | Weight | Score source |
|---|---|---|
| contextAwareness | 0.15 | capability on/off |
| memory | 0.15 | capability + live memory hit rate |
| privacySafety | 0.20 | capability + privacy coverage across runs |
| actionReliability | 0.20 | capability + live action success rate |
| offlineResilience | 0.10 | none/partial/full |
| uxContinuity | 0.10 | poor/fair/good/excellent |
| releaseReadiness | 0.10 | not_ready/review/ready |

The runtime derives telemetry from its own behaviour: `memoryHitRate` is
the share of runs that recalled at least one memory; `actionSuccessRate`
is successes over executed actions from router history; `privacyCoverage`
is the share of runs that passed through the guard. Dimensions below 80
emit concrete recommendations. Levels: `<40` critical, `<60` weak,
`<80` solid, `≥80` strong.

### Agent (`agent/`)

`AgentRuntime` sequences the pipeline (see [pipeline.md](pipeline.md)),
creates a session per run, emits events to the session log and
subscribers, and guards against concurrent runs
(`RunInProgressError`). The default router ships with a `save_memory`
handler bound to the default memory engine, so memory persistence works
before you write any code. The built-in `offlineResponder` is a template
for real model adapters: it receives only sanitized input, redacted
context, and ranked memories, and returns text plus optional actions.

## Testing posture

99 unit tests cover every subsystem, including adversarial privacy cases
(overlaps, Luhn-negative cards, digit-run boundaries), the confirmation
workflow, per-session budgets, telemetry-derived readiness math, and the
full event order of a run. Time-dependent behaviour (recency decay,
timestamps) is driven by an injected `Clock`, so tests are deterministic.
