import { ACTION_TYPES } from "../actions/types.js";
import { createAgentAction } from "../actions/create-action.js";
import type { AgentAction } from "../actions/types.js";
import type { ContextSnapshot } from "../context/context.js";
import type { MemoryMatch } from "../memory/types.js";

/** Everything a responder needs to produce a reply and propose actions. */
export interface ResponderInput {
  /** User text after privacy redaction. Safe to embed. */
  readonly sanitizedInput: string;
  /** Number of PII findings removed from the raw input. */
  readonly findings: number;
  readonly context?: ContextSnapshot;
  readonly memories: readonly MemoryMatch[];
  readonly sessionId: string;
  readonly userId: string;
}

export interface ResponderOutput {
  readonly text: string;
  /** Actions the agent proposes; the router will gate their execution. */
  readonly actions?: readonly AgentAction[];
}

export type Responder = (
  input: ResponderInput,
) => ResponderOutput | Promise<ResponderOutput>;

const PREVIEW_LIMIT = 80;

/**
 * The built-in responder: fully deterministic, zero network, zero model.
 * It echoes the sanitized input, acknowledges recalled memories, and
 * proposes a `save_memory` action — enough to exercise the whole
 * pipeline offline and to serve as a template for real model adapters.
 */
export function offlineResponder(input: ResponderInput): ResponderOutput {
  const parts: string[] = [`Understood: "${input.sanitizedInput}".`];

  if (input.memories.length > 0) {
    const best = input.memories[0]!.item.content;
    const preview =
      best.length > PREVIEW_LIMIT ? `${best.slice(0, PREVIEW_LIMIT)}…` : best;
    parts.push(
      `Drawing on ${input.memories.length} related memories — closest: "${preview}".`,
    );
  } else {
    parts.push("I don't have any stored memories about this yet.");
  }

  if (input.findings > 0) {
    parts.push(
      `I removed ${input.findings} sensitive detail(s) from your message before processing.`,
    );
  }

  const actions: AgentAction[] = [
    createAgentAction(
      ACTION_TYPES.saveMemory,
      "Remember this",
      { content: input.sanitizedInput },
      { description: "Store this input as a memory for future recall" },
    ),
  ];

  return { text: parts.join(" "), actions };
}
