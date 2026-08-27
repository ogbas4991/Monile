<div align="center">

# Monile

**The architecture layer for AI-native mobile apps**

[![CI](https://img.shields.io/badge/CI-github--actions-2088FF)](.github/ci.yml.disabled)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)](tsconfig.base.json)
[![Tests](https://img.shields.io/badge/tests-99%20passing-14B8A6)](packages/core)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

</div>

Most AI mobile apps start as a chatbot shell: a text input, an LLM call, a
wall of text. Real AI-native products need **context**, **memory**,
**privacy**, **real actions**, **offline behaviour**, and a way to know when
they're actually production-ready.

Monile turns those requirements into a small, fully-tested TypeScript core
that runs anywhere JavaScript does — React Native, Node, the browser — with
native adapters planned for Kotlin and Swift.

> **Not a chatbot starter kit.** A runtime pipeline, a local memory engine,
> a privacy guard, a policy-enforced action router, and a readiness scorer —
> as composable architecture.

---

## How it works

Every run flows through an 8-stage pipeline, emitting observable events at
each stage:

```text
User input
   ↓
1  run_started            input accepted (content-free event)
   ↓
2  context_captured       device/user/app signals, sensitive values redacted
   ↓
3  memory_retrieved       relevant local memories, ranked by score
   ↓
4  privacy_inspected      PII detected and redacted *before* anything else
   ↓
5  response_generated     your responder (LLM adapter) produces a reply
   ↓
6  actions_proposed       actions gated by policy + confirmation
   ↓
7  readiness_scored       7-dimension quality score from live telemetry
   ↓
8  run_completed          result + session log + feedback
```

## Quick start

```bash
npm install
npm test        # 99 tests
npm run build   # compiles @monile/core to packages/core/dist
```

### The 30-second agent

```ts
import { createAgent } from "@monile/core";

const agent = createAgent({ userId: "ada" });

// Subscribe to the pipeline (great for driving a UI timeline).
agent.on((event) => console.log(event.type));

const run = await agent.run("Remember: I love jollof rice");

run.response;          // deterministic reply from the offline responder
run.actionRecords;     // [{ type: "save_memory", status: "succeeded" }]
run.privacy;           // PII report for this run
run.readiness.overall; // live 0–100 quality score

// The memory persisted — the next run recalls it:
const next = await agent.run("What food do I love?");
next.memoriesUsed;     // the jollof rice memory, ranked
```

Everything works out of the box: the default memory engine stores the
`save_memory` action, the privacy guard redacts PII before the responder
ever sees the input, and every stage is logged as events.

### Bring your own model

The default responder is deterministic and offline. Swap in any LLM:

```ts
import { createAgent } from "@monile/core";

const agent = createAgent({
  userId: "ada",
  responder: async ({ sanitizedInput, memories, context }) => {
    // sanitizedInput is already PII-scrubbed.
    // memories are ranked; context is a redacted snapshot.
    const completion = await callYourModel({
      prompt: sanitizedInput,
      context: memories.map((m) => m.item.content),
    });
    return {
      text: completion.text,
      actions: completion.actions, // optional AgentAction[]
    };
  },
});
```

## The subsystems

| Subsystem | What it does | Key design decision |
|---|---|---|
| **Context** | Typed signals (`device`/`user`/`app`/…) captured per run | `sensitive` signals are redacted in snapshots **by default** |
| **Memory** | Local store + retrieval | Ranked by **60% similarity · 25% importance · 15% recency decay**, not substring matching |
| **Privacy** | PII detection & redaction (7 kinds) | Single-pass span-based redaction; Luhn-validated cards; originals never stored in reports |
| **Actions** | Policy-enforced native actions | Real **awaiting-confirmation workflow** (`execute → confirm/deny`), per-session budgets |
| **Feedback** | Session telemetry + thumbs up/down | Feeds readiness scoring with real signals |
| **Readiness** | 7-dimension quality score, 0–100 | Derived from **live telemetry** (memory hit rate, action success rate, privacy coverage) — not static checkboxes |

### Privacy guard in action

```ts
import { createPrivacyGuard } from "@monile/core";

const guard = createPrivacyGuard();
const report = guard.redact(
  "Email ada@example.com or call +234 803 123 4567, card 4111 1111 1111 1111",
);
// "Email [REDACTED:EMAIL] or call [REDACTED:PHONE], card [REDACTED:CREDIT_CARD]"
report.findings[0]; // { kind: "email", start: 6, end: 21, ... } — no original text kept
```

Detects email, phone, credit cards (Luhn-validated — `4111111111111112`
is *not* flagged), SSNs, prefixed API keys, opaque ≥32-char tokens, and
IPv4 addresses. Overlapping matches resolve longest-first so an API key
containing an email is redacted once, correctly.

### Actions with confirmation

```ts
import { createActionRouter, createAgentAction } from "@monile/core";

const router = createActionRouter({ allowedTypes: ["delete_note"] });
router.register("delete_note", (action) => deleteNote(action.params["id"]));

// A destructive action parks instead of failing:
const run = await agent.run("delete my note");
run.pendingActions[0];                       // awaiting confirmation
await agent.confirmAction(id);               // executes now
agent.denyAction(id);                        // …or cancels
```

## Packages

| Package | Status | Description |
|---|---|---|
| [`@monile/core`](packages/core) | ✅ v0.1 | The complete pipeline, tested (99 tests) |
| `@monile/react-native` | 🗓 planned | Hooks & UI components (timeline, memory panel, action center) |
| `@monile/compose` | 🗓 planned | Kotlin + Jetpack Compose adapter |
| `@monile/swift` | 🗓 planned | Swift + SwiftUI adapter |

## Project layout

```text
packages/core/src/
├── agent/       runtime pipeline, events, offline responder
├── context/     signal engine & redacting snapshots
├── memory/      store interface, in-memory store, relevance scoring
├── privacy/     detectors (Luhn, IPv4, …), span overlap resolution, guard
├── actions/     policy, router with confirmation workflow
├── feedback/    event + rating telemetry
└── readiness/   7-dimension scorer with telemetry-aware dimensions
```

Zero runtime dependencies. TypeScript strict mode (`noUncheckedIndexedAccess`,
`noImplicitOverride`). Every subsystem is injectable: pass `false` to disable
it, an instance to customise it, or nothing for a working default.

## Documentation

- [Architecture guide](docs/architecture.md) — subsystems in depth
- [Pipeline & events reference](docs/pipeline.md) — every event and payload

## Attribution

Monile is an original implementation, written from scratch. The project was
inspired by the architecture concepts popularised by
[MobileAgentOS](https://github.com/serkannkara/MobileAgentOS) (MIT), and
improves on them with pluggable responders, scored memory retrieval,
span-based redaction, real confirmation workflows, and telemetry-derived
readiness scoring.

## License

[MIT](LICENSE)
