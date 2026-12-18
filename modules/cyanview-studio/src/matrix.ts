import { ModuleMatrixSchema, type ModuleValues } from "@hubble/module-sdk";
import { z } from "zod";

/** The ways to open a feed. Their Value is the feed's number, its database ID or its camera ID. */
const FEED_SELECTORS = ["select-feed-number", "select-feed-id", "select-feed"] as const;
const NODE_SWITCHES = ["node-on", "node-off", "node-toggle"] as const;
const FADE_SWITCHES = ["fade-on", "fade-off", "fade-toggle"] as const;
const PANEL_SWITCHES = ["lock-panels", "unlock-panels", "toggle-panels"] as const;
/** Commands that act on one feed, named in the Feed cell, or the feed open in Studio. */
const FEED_COMMANDS = [
  "apply-power-grade",
  "apply-fx-preset",
  ...NODE_SWITCHES,
  "select-node",
] as const;
/** Every action, in the order the Action list shows them. */
const ACTIONS = [
  ["select-feed-number", "Select feed"],
  ["select-feed-id", "Select feed ID"],
  ["select-feed", "Select camera ID"],
  ["apply-power-grade", "Apply Power Grade"],
  ["apply-fx-preset", "Apply FX preset"],
  ["node-on", "Node on"],
  ["node-off", "Node off"],
  ["node-toggle", "Toggle node"],
  ["select-node", "Select node"],
  ["fade-on", "LUT fade on"],
  ["fade-off", "LUT fade off"],
  ["fade-toggle", "Toggle LUT fade"],
  ["lock-panels", "Lock panels"],
  ["unlock-panels", "Unlock panels"],
  ["toggle-panels", "Toggle panel lock"],
] as const;
export type CyanViewStudioRowAction = (typeof ACTIONS)[number][0];
const COMMANDS = ACTIONS.map(([value]) => value) as [
  CyanViewStudioRowAction,
  ...CyanViewStudioRowAction[],
];
/** What the Value cell holds for each action that has one, for the cell's list. */
export const VALUE_LISTS: Readonly<Partial<Record<CyanViewStudioRowAction, string>>> = {
  "select-feed-number": "feeds",
  "select-feed-id": "feed-ids",
  "select-feed": "camera-ids",
  "apply-power-grade": "power-grades",
  "apply-fx-preset": "fx-presets",
  "node-on": "nodes",
  "node-off": "nodes",
  "node-toggle": "nodes",
  "select-node": "nodes",
};
/** The actions whose keys show Studio's state. Apply FX preset has none Studio reports. */
const LIT_ACTIONS = COMMANDS.filter((action) => action !== "apply-fx-preset");
const ON = "#1FA34A";
const OFF = "#C62828";
const NODE = { id: "node", label: "Node" };
const only = (...actions: string[]) => [{ field: "actionType", values: actions }];
const when = (...actions: readonly string[]) => [{ field: "actionType", values: [...actions] }];
/** A Value that names something in Studio: typed, or picked from the cell's list. */
const NAMED = { type: "text", fill: "copy", required: true } as const;

export const matrix = ModuleMatrixSchema.parse({
  id: "feed-selection",
  label: "CyanView Studio",
  actionId: "matrix",
  feedbackId: "matrix",
  primaryField: "feedNumber",
  // What a key shows, highest first. Operators change each look per key in its Feedback Color cell.
  triggers: [
    { id: "node-on", label: "Node on", part: "background", color: ON, group: NODE, when: only(...NODE_SWITCHES) },
    { id: "node-off", label: "Node off", part: "background", color: OFF, group: NODE, when: only(...NODE_SWITCHES) },
    { id: "node-selected", label: "Node selected", part: "outline", color: "#2563EB", when: only(...NODE_SWITCHES) },
    { id: "selected-node", label: "Selected", part: "background", color: ON, when: only("select-node") },
    { id: "grade-applied", label: "Applied", part: "background", color: ON, when: only("apply-power-grade") },
    { id: "fade-on", label: "Fade on", part: "background", color: ON, when: only(...FADE_SWITCHES) },
    { id: "panels-locked", label: "Locked", part: "background", color: "#B45309", when: only(...PANEL_SWITCHES) },
    { id: "feed-open", label: "Open", part: "background", color: ON, when: only(...FEED_SELECTORS) },
  ],
  triggerField: "feedbackColor",
  inactiveWhen: [
    // Only a feed row with nothing to open is unconfigured. A panel lock or fade row names
    // no feed and still runs; a blank Action leaves the row unconfigured as before.
    { field: "actionType", values: [...FEED_SELECTORS, "", null] },
    { field: "feedNumber", values: ["", null] },
    { field: "feedId", values: [null] },
    { field: "cameraId", values: ["", null] },
  ],
  legacy: {
    adapter: "cyanview-studio",
    normalize: true,
    connectionType: "cyanview-studio",
  },
  variants: FEED_SELECTORS.map(
    (command) => ({
      when: [{ field: "column.commandId", values: [command] }],
      fields: { actionType: { default: command } },
    }),
  ),
  fields: [
    {
      fill: "copy",
      id: "enabled",
      label: "Enabled",
      type: "boolean",
      default: true,
      width: 88,
    },
    {
      fill: "copy",
      id: "actionType",
      label: "Action",
      type: "choice",
      default: "select-feed-number",
      width: 200,
      choices: ACTIONS.map(([value, label]) => ({ value, label })),
    },
    {
      // What the action acts on. It keeps the Feed number cell's ID, so rows saved before
      // the cell was shared still open their feed.
      fill: "series",
      id: "feedNumber",
      label: "Value",
      type: "text",
      default: "",
      formula: true,
      required: false,
      width: 200,
      choiceProvider: "values",
      emptyMessage:
        "CyanView Studio has nothing to list for this action. Check the project open in Studio, or type the value.",
      enabledWhen: when(...FEED_SELECTORS, ...FEED_COMMANDS, ...FADE_SWITCHES),
      rules: [
        {
          when: when("select-feed-number"),
          set: { type: "number", integer: true, min: 1, max: 9999, fill: "series", required: false },
        },
        {
          when: when("select-feed-id"),
          set: { type: "number", integer: true, fill: "series", required: false },
        },
        // An empty feed row is left unconfigured (inactiveWhen), as the old cells were.
        { when: when("select-feed"), set: { ...NAMED, required: false } },
        { when: when(...FEED_COMMANDS), set: NAMED },
        {
          // A fade's duration in milliseconds. Blank keeps the duration set in Studio.
          when: when(...FADE_SWITCHES),
          set: { type: "number", integer: true, min: 0, max: 60000, fill: "copy", required: false },
        },
      ],
    },
    {
      fill: "series",
      id: "module.feed",
      // A feed as Studio takes it: its number in the list, id:42, or camera:cam1. Empty is the
      // feed open in Studio when the key is pressed.
      label: "Feed",
      type: "text",
      default: "",
      formula: true,
      required: false,
      width: 150,
      choiceProvider: "feeds",
      emptyMessage:
        "Studio lists no feeds. Open the project in Studio, or type the feed number.",
      enabledWhen: when(...FEED_COMMANDS),
    },
    {
      // Shows and edits how this row's key looks for each state Studio reports. Hubble keeps the
      // value but draws the triggers.
      fill: "copy",
      id: "feedbackColor",
      label: "Feedback Color",
      type: "color",
      default: ON,
      width: 160,
      enabledWhen: when(...LIT_ACTIONS),
    },
    {
      // Older rows kept a feed ID here. The Value cell holds it now; this one is still read.
      fill: "series",
      id: "feedId",
      label: "Feed ID",
      type: "number",
      default: null,
      integer: true,
      formula: true,
      required: false,
      hidden: true,
      width: 120,
      enabledWhen: when("select-feed-id"),
    },
    {
      // Older rows kept a camera ID here. The Value cell holds it now; this one is still read.
      fill: "copy",
      id: "cameraId",
      label: "Camera ID",
      type: "text",
      default: "",
      formula: true,
      required: false,
      hidden: true,
      width: 120,
      enabledWhen: when("select-feed"),
    },
  ],
});

/** A row as the module reads it: its action, its Value cell and its Feed cell. */
export interface CyanViewStudioRow {
  readonly action: CyanViewStudioRowAction | null;
  /** The Value cell; for an older feed row, the cell it kept its feed in. Null when empty. */
  readonly value: string | number | null;
  /** The Feed cell. Null when empty: the feed open in Studio when the key is pressed. */
  readonly feed: string | number | null;
}

export function cyanViewStudioRow(values: Readonly<Record<string, unknown>>): CyanViewStudioRow {
  const chosen = z.enum(COMMANDS).safeParse(values.actionType);
  const action = chosen.success ? chosen.data : null;
  const own = filled(values.feedNumber);
  const older =
    action === "select-feed-id"
      ? filled(values.feedId)
      : action === "select-feed"
        ? filled(values.cameraId)
        : null;
  return { action, value: own ?? older, feed: filled(values["module.feed"]) };
}

export function matrixAction(fields: ModuleValues): {
  id: string;
  fields: ModuleValues;
} {
  const record = z.record(z.string(), z.json()).safeParse(fields.values);
  if (!record.success) throw new Error("Choose an action for this row");
  const row = cyanViewStudioRow(record.data);
  const action = row.action;
  if (action === null) throw new Error("Choose an action for this row");
  const command = (id: string, values: ModuleValues) => ({
    id: `cyanview-studio.${id}`,
    fields: values,
  });
  switch (action) {
    case "select-feed-number":
      return command(action, { feedNumber: row.value });
    case "select-feed-id":
      return command(action, { feedId: row.value });
    case "select-feed":
      return command(action, { cameraId: row.value });
    case "apply-power-grade":
      return command(action, { feed: row.feed, powerGrade: entered(row, "Power Grade") });
    case "apply-fx-preset":
      return command(action, { feed: row.feed, preset: entered(row, "FX preset") });
    case "node-on":
    case "node-off":
    case "node-toggle":
      return command("set-node-state", {
        feed: row.feed,
        node: entered(row, "node"),
        state: action === "node-on" ? "on" : action === "node-off" ? "off" : "toggle",
      });
    case "select-node":
      return command(action, { feed: row.feed, node: entered(row, "node") });
    case "fade-on":
    case "fade-off":
    case "fade-toggle":
      return command("set-lut-fade", {
        state: action === "fade-on" ? "on" : action === "fade-off" ? "off" : "toggle",
        durationMs: row.value,
        steps: null,
      });
    case "lock-panels":
    case "unlock-panels":
    case "toggle-panels":
      return command("set-panel-lock", {
        state: action === "lock-panels" ? "on" : action === "unlock-panels" ? "off" : "toggle",
      });
  }
}

/** A cell's value, or null when it is empty. */
function filled(value: unknown): string | number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  return null;
}

/** The Value an action cannot run without. The failure says what to enter. */
function entered(row: CyanViewStudioRow, what: string): string | number {
  if (row.value === null) throw new Error(`Enter the ${what} in Value`);
  return row.value;
}
