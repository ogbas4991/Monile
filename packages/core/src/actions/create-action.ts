import { createId } from "../id.js";
import type { AgentAction } from "./types.js";

/**
 * Build an {@link AgentAction} with a generated id.
 *
 * ```ts
 * const a = createAgentAction("open_screen", "Open plan", {
 *   screen: "plan",
 * });
 * ```
 */
export function createAgentAction(
  type: string,
  title: string,
  params: Readonly<Record<string, unknown>> = {},
  extra: Pick<AgentAction, "description" | "confirmationRequired" | "destructive"> = {},
): AgentAction {
  return {
    id: createId("act"),
    type,
    title,
    params,
    ...extra,
  };
}
