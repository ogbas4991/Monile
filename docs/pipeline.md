# Pipeline & Events Reference

Every `agent.run(text)` creates a **session** and walks it through the
pipeline, emitting one `AgentEvent` per stage. Events are appended to
`session.events`, mirrored into the session's `FeedbackLoop` where
relevant, and broadcast to every subscriber registered with
`agent.on(listener)`.

```ts
import { createAgent, PIPELINE_STAGES } from "@monile/core";

const agent = createAgent({ userId: "ada" });
const off = agent.on((e) => {
  if (e.type === "privacy_inspected") {
    console.log("PII findings:", e.payload?.findings);
  }
});
// …
off(); // unsubscribe
```

## Event shape

```ts
interface AgentEvent {
  id: string;        // evt_<uuid>
  sessionId: string; // session_<uuid>
  type: AgentEventType;
  at: string;        // ISO timestamp
  payload?: Record<string, unknown>;
}
```

## The eight stages

| # | Event | Payload | Notes |
|---|---|---|---|
| 1 | `run_started` | `inputLength` | Content-free by design — raw input never enters the event log |
| 2 | `context_captured` | `signalCount`, `sensitiveSignals` | Skipped when the context engine is disabled |
| 3 | `memory_retrieved` | `count`, `matches: [{ id, score, preview }]` | Skipped when memory is disabled; `preview` is capped at 100 chars |
| 4 | `privacy_inspected` | `findings`, `kinds` | Positional findings live on the run result, not the event |
| 5 | `response_generated` | `preview` | First 200 chars of the response |
| 6 | `actions_proposed` | `count`, `dropped`, `executing` | `dropped` counts proposals beyond `maxProposedActions` |
| 7 | `readiness_scored` | `overall`, `level` | Level: critical / weak / solid / strong |
| 8 | `run_completed` | `redactions`, `actionsExecuted`, `actionsPending`, `memoriesUsed`, `overallReadiness` | |

## Additional events

| Event | Payload | When |
|---|---|---|
| `action_executed` | `actionId`, `type`, `status`, optionally `reason`/`error` | Once per routed action, between stages 6 and 7 |
| `run_failed` | `stage`, `reason` | Instead of `run_completed`; stage is `privacy` or `responder` |

## Failure modes

- **Privacy block** — with `privacyMode: "block"`, any PII finding aborts
  the run. `run()` rejects with `PrivacyBlockedError`; the session status
  becomes `failed`; `run_failed` carries `{ stage: "privacy" }`.
- **Responder crash** — `run()` rethrows the original error after
  emitting `run_failed` with `{ stage: "responder" }`.
- **Invalid input** — empty/whitespace input rejects with
  `InvalidInputError` before any session is created (no `run_started`).
- **Concurrent run** — a second `run()` while one is in flight rejects
  with `RunInProgressError`.

## Session log

```ts
const run = await agent.run("hello");

const session = agent.session(run.sessionId);
session.status;     // "completed" | "failed"
session.events;     // full ordered event log
session.feedback.stats(); // aggregated telemetry + ratings
session.startedAt;  // ISO
```

`agent.sessions()` lists every session; `agent.lastResult` caches the most
recent successful run.
