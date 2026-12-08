import type { Macro, Step } from "./model.js";

/** The triggers a Switch node key reports. The operator sets how each looks in its Feedback cell. */
export const NODE_ON = "node-on";
export const NODE_OFF = "node-off";

/** One Switch node step's node. key names the node, so steps and keys that switch it share it. */
export type NodeSwitch = { key: string; mode: "on" | "off" | "toggle"; on: boolean };

/**
 * What a key whose macro has Switch node steps shows. The helper reads each step's node the way a
 * run finds it: active (On) when every node is in the state its step sets (On for On and Toggle, Off
 * for Off, the last step deciding for a node switched twice), inactive (Off) otherwise, and
 * unavailable when any node can't be read.
 */
export type NodeView = {
  state: "active" | "inactive" | "unavailable";
  message: string;
  /** The switch steps the reading was for, so an edited macro never shows its old nodes' state. */
  steps: string;
  /** Each switch step's node in step order, when every node was read. A press is shown from these. */
  switches?: NodeSwitch[];
};
export const switchSteps = (macro: Macro): Step[] => macro.steps.filter((step) => step.kind === "switch");
export const switchSignature = (macro: Macro) => JSON.stringify(switchSteps(macro));
export const unknownNodes = (message: string, steps: string): NodeView => ({ state: "unavailable", message, steps });

/** The helper's rule: lit when every node is in the state the last step that switches it sets. */
export function switchState(switches: readonly NodeSwitch[]): "active" | "inactive" {
  const last = new Map(switches.map((s) => [s.key, s] as const));
  return [...last.values()].every((s) => s.on === (s.mode !== "off")) ? "active" : "inactive";
}

function readSwitches(value: unknown): NodeSwitch[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 64) return undefined;
  const switches: NodeSwitch[] = [];
  for (const item of value) {
    const s = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    if (typeof s.key !== "string" || !s.key || s.key.length > 2048 || typeof s.on !== "boolean" ||
        (s.mode !== "on" && s.mode !== "off" && s.mode !== "toggle"))
      return undefined;
    switches.push({ key: s.key, mode: s.mode, on: s.on });
  }
  return switches;
}

export function readNodeView(value: unknown, steps: string): NodeView {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (v.state !== "active" && v.state !== "inactive" && v.state !== "unavailable")
    return unknownNodes("Resolve returned no node state.", steps);
  const message = typeof v.message === "string" ? v.message.slice(0, 500) : "";
  const switches = v.state === "unavailable" ? undefined : readSwitches(v.switches);
  // Nodes that don't add up to the helper's own answer are never used to show a press.
  return { state: v.state, message, steps, ...(switches && switchState(switches) === v.state ? { switches } : {}) };
}

/** Each node's state as these switches leave it: its last step's. */
export const nodeStates = (switches: readonly NodeSwitch[]) => new Map(switches.map((s) => [s.key, s.on] as const));

/** What pressing a key with these switches leaves its nodes at, worked out from the states it shows. */
export function afterPress(switches: readonly NodeSwitch[]): Map<string, boolean> {
  const states = nodeStates(switches);
  for (const s of switches) states.set(s.key, s.mode === "toggle" ? !states.get(s.key) : s.mode === "on");
  return states;
}

/** A key's view with some nodes in other states. Its state follows from its own steps. */
export function withNodes(view: NodeView, states: ReadonlyMap<string, boolean>): NodeView {
  if (!view.switches?.some((s) => states.has(s.key))) return view;
  const switches = view.switches.map((s) => (states.has(s.key) ? { ...s, on: states.get(s.key)! } : s));
  return { ...view, state: switchState(switches), message: "", switches };
}
