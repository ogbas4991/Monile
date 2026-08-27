# @monile/core

The architecture layer for AI-native mobile apps — zero-dependency
TypeScript, fully tested.

```bash
npm install @monile/core
```

```ts
import { createAgent } from "@monile/core";

const agent = createAgent({ userId: "ada" });
const run = await agent.run("Remember: I love jollof rice");

run.response;            // agent reply
run.actionRecords;       // routed actions + outcomes
run.privacy;             // PII report (or null)
run.memoriesUsed;        // ranked memory matches
run.readiness.overall;   // 0–100 live quality score
```

## Subsystems

Each subsystem is usable standalone:

```ts
import {
  createContextEngine,
  createMemoryEngine,
  createPrivacyGuard,
  createActionRouter,
  createFeedbackLoop,
  createReadinessEvaluator,
} from "@monile/core";
```

### Context

```ts
const context = createContextEngine();
context.set({ type: "device", key: "battery", value: 0.4 });
context.set({ type: "user", key: "name", value: "Ada", sensitive: true });

context.snapshot("ada");
// signals: [{ device battery 0.4 }, { user name "[REDACTED]" }]
```

### Memory

```ts
const memory = createMemoryEngine();
await memory.remember("ada", "prefers dark mode", { tags: ["ui"], importance: 0.9 });
await memory.recall("ada", "ui preferences"); // [{ item, score }]
```

Ranking blends text similarity (0.6), importance (0.25), and exponential
recency decay with a 14-day half-life (0.15). Swap the store:

```ts
import type { MemoryStore } from "@monile/core";

const myStore: MemoryStore = {
  add: (item) => sqlite().insert(item),
  list: (userId) => sqlite().select(userId),
  clear: (userId) => sqlite().delete(userId),
};
createMemoryEngine({ store: myStore });
```

### Privacy

```ts
const guard = createPrivacyGuard({
  disable: ["ip"],                        // turn detectors off
  placeholders: { email: "<EMAIL>" },     // custom placeholders
  mode: "detect",                         // scan without rewriting
});
guard.redact("hi ada@example.com");       // findings + redacted text
```

Kinds: `email`, `phone`, `creditCard` (Luhn-validated), `ssn`, `apiKey`,
`token` (≥32 opaque chars), `ip`. Overlaps resolve longest-first; the most
specific kind wins ties. Reports never contain the matched originals.

### Actions

```ts
const router = createActionRouter({
  allowedTypes: ["save_memory", "open_screen"],
  maxPerSession: 10,
});
router.register("open_screen", (action) => navigate(action.params["screen"]));

const record = await router.execute(action, { sessionId, userId });
// status: succeeded | failed | blocked | awaiting_confirmation | denied

await router.confirm(action.id);  // run a parked action
router.deny(action.id);           // cancel it
```

### Readiness

```ts
const report = createReadinessEvaluator().evaluate({
  capabilities: { context: true, memory: true, privacy: true, actions: true },
  telemetry: { memoryHitRate: 0.8, actionSuccessRate: 0.95, privacyCoverage: 1 },
  offline: "partial",
  ux: "good",
  release: "review",
});
report.overall;  // weighted 0–100
report.dimensions.map((d) => `${d.dimension}: ${d.score} (${d.level})`);
```

## Requirements

Node 20+ or any modern JS runtime (React Native Hermes, browsers). No
runtime dependencies.

## License

MIT
