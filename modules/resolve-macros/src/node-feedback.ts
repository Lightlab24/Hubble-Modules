import type { Macro, Step } from "./model.js";

/**
 * What a key whose macro has Switch node steps shows. The helper reads each step's node the way a
 * run finds it: active when every node is in the state its step sets (On for On and Toggle, Off for
 * Off, the last step deciding for a node switched twice), inactive otherwise, and unavailable when
 * any node can't be read.
 */
export type NodeView = {
  state: "active" | "inactive" | "unavailable";
  message: string;
  /** The switch steps the reading was for, so an edited macro never shows its old nodes' state. */
  steps: string;
};
export const switchSteps = (macro: Macro): Step[] => macro.steps.filter((step) => step.kind === "switch");
export const switchSignature = (macro: Macro) => JSON.stringify(switchSteps(macro));
export const unknownNodes = (message: string, steps: string): NodeView => ({ state: "unavailable", message, steps });
export function readNodeView(value: unknown, steps: string): NodeView {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (v.state !== "active" && v.state !== "inactive" && v.state !== "unavailable")
    return unknownNodes("Resolve returned no node state.", steps);
  return { state: v.state, message: typeof v.message === "string" ? v.message.slice(0, 500) : "", steps };
}
