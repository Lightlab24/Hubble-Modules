import { ModuleMatrixSchema, type ModuleValues } from "@hubble/module-sdk";
import { z } from "zod";

/** The three older ways to open a feed. Each has its own cell for what it opens. */
const FEED_SELECTORS = ["select-feed-number", "select-feed-id", "select-feed"] as const;
/** Commands that act on one feed, named in the Feed cell. */
const FEED_COMMANDS = [
  "apply-power-grade",
  "apply-fx-preset",
  "set-node-state",
  "select-node",
] as const;
const COMMANDS = [
  ...FEED_SELECTORS,
  ...FEED_COMMANDS,
  "set-lut-fade",
  "set-panel-lock",
] as const;
const SWITCH_CHOICES = [
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
  { value: "toggle", label: "Toggle" },
];

export const matrix = ModuleMatrixSchema.parse({
  id: "feed-selection",
  label: "CyanView Studio",
  actionId: "matrix",
  feedbackId: "matrix",
  primaryField: "feedNumber",
  inactiveWhen: [
    // Only a feed row with nothing to open is unconfigured. A panel lock or fade row names
    // no feed and still runs; a blank Action leaves the row unconfigured as before.
    { field: "actionType", values: [...FEED_SELECTORS, "", null] },
    { field: "feedNumber", values: [null] },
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
      width: 230,
      choices: [
        { value: "select-feed-number", label: "Select feed number" },
        { value: "select-feed-id", label: "Select feed ID" },
        { value: "select-feed", label: "Select camera ID" },
        { value: "apply-power-grade", label: "Apply Power Grade" },
        { value: "apply-fx-preset", label: "Apply FX preset" },
        { value: "set-node-state", label: "Turn node on or off" },
        { value: "select-node", label: "Select node" },
        { value: "set-lut-fade", label: "Set LUT fade" },
        { value: "set-panel-lock", label: "Lock or unlock panels" },
      ],
    },
    {
      fill: "series",
      id: "feedNumber",
      label: "Feed number",
      type: "number",
      default: null,
      integer: true,
      min: 1,
      formula: true,
      required: false,
      width: 180,
      enabledWhen: [{ field: "actionType", values: ["select-feed-number"] }],
    },
    {
      fill: "series",
      id: "feedId",
      label: "Feed ID",
      type: "number",
      default: null,
      integer: true,
      formula: true,
      required: false,
      width: 180,
      enabledWhen: [{ field: "actionType", values: ["select-feed-id"] }],
    },
    {
      fill: "copy",
      id: "cameraId",
      label: "Camera ID",
      type: "text",
      default: "",
      formula: true,
      required: false,
      width: 200,
      enabledWhen: [{ field: "actionType", values: ["select-feed"] }],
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
      enabledWhen: [{ field: "actionType", values: [...FEED_COMMANDS] }],
    },
    {
      fill: "copy",
      id: "module.powerGrade",
      label: "Power Grade",
      type: "text",
      default: "",
      formula: true,
      required: true,
      width: 200,
      choiceProvider: "power-grades",
      emptyMessage:
        "Studio lists no Power Grades. Save one in Studio, or type its name.",
      enabledWhen: [{ field: "actionType", values: ["apply-power-grade"] }],
    },
    {
      fill: "copy",
      id: "module.fxPreset",
      label: "FX Preset",
      type: "text",
      default: "",
      formula: true,
      required: true,
      width: 200,
      choiceProvider: "fx-presets",
      emptyMessage:
        "Studio lists no FX presets. Save one in Studio, or type its name or number.",
      enabledWhen: [{ field: "actionType", values: ["apply-fx-preset"] }],
    },
    {
      fill: "copy",
      id: "module.node",
      // A name survives a Power Grade, which replaces the nodes and their ids.
      label: "Node",
      type: "text",
      default: "",
      formula: true,
      required: true,
      width: 200,
      choiceProvider: "nodes",
      emptyMessage:
        "This feed has no nodes in Studio. Type the node's name or number.",
      enabledWhen: [
        { field: "actionType", values: ["set-node-state", "select-node"] },
      ],
    },
    {
      fill: "copy",
      id: "module.state",
      label: "State",
      type: "choice",
      default: "on",
      width: 150,
      choices: SWITCH_CHOICES,
      rules: [
        {
          when: [{ field: "actionType", values: ["set-panel-lock"] }],
          set: {
            choices: [
              { value: "on", label: "Lock" },
              { value: "off", label: "Unlock" },
              { value: "toggle", label: "Toggle" },
            ],
          },
        },
        {
          when: [{ field: "actionType", values: ["set-lut-fade"] }],
          set: {
            choices: [
              ...SWITCH_CHOICES,
              { value: "keep", label: "Don't change" },
            ],
          },
        },
      ],
      enabledWhen: [
        {
          field: "actionType",
          values: ["set-node-state", "set-panel-lock", "set-lut-fade"],
        },
      ],
    },
    {
      fill: "copy",
      id: "module.fadeDurationMs",
      // Blank leaves Studio's duration as it is.
      label: "Fade Duration (ms)",
      type: "number",
      default: null,
      integer: true,
      min: 0,
      max: 60000,
      formula: true,
      required: false,
      width: 170,
      enabledWhen: [{ field: "actionType", values: ["set-lut-fade"] }],
    },
    {
      fill: "copy",
      id: "module.fadeSteps",
      // Blank leaves Studio's steps as they are.
      label: "Fade Steps",
      type: "number",
      default: null,
      integer: true,
      min: 0,
      max: 199,
      formula: true,
      required: false,
      width: 130,
      enabledWhen: [{ field: "actionType", values: ["set-lut-fade"] }],
    },
  ],
});

export function matrixAction(fields: ModuleValues): {
  id: string;
  fields: ModuleValues;
} {
  const values = z.record(z.string(), z.json()).parse(fields.values);
  const command = z.enum(COMMANDS).parse(values.actionType);
  const id = `cyanview-studio.${command}`;
  switch (command) {
    case "select-feed-number":
      return { id, fields: { feedNumber: values.feedNumber ?? null } };
    case "select-feed-id":
      return { id, fields: { feedId: values.feedId ?? null } };
    case "select-feed":
      return { id, fields: { cameraId: values.cameraId ?? null } };
    case "set-lut-fade":
      return {
        id,
        fields: {
          state: state(values, ["on", "off", "toggle", "keep"]),
          durationMs: values["module.fadeDurationMs"] ?? null,
          steps: values["module.fadeSteps"] ?? null,
        },
      };
    case "apply-power-grade":
      return {
        id,
        fields: {
          feed: optionalFeed(values),
          powerGrade: entered(values, "module.powerGrade", "Power Grade"),
        },
      };
    case "apply-fx-preset":
      return {
        id,
        fields: {
          feed: optionalFeed(values),
          preset: entered(values, "module.fxPreset", "FX Preset"),
        },
      };
    case "set-node-state":
      return {
        id,
        fields: {
          feed: optionalFeed(values),
          node: entered(values, "module.node", "Node"),
          state: state(values, ["on", "off", "toggle"]),
        },
      };
    case "select-node":
      return {
        id,
        fields: {
          feed: optionalFeed(values),
          node: entered(values, "module.node", "Node"),
        },
      };
    case "set-panel-lock":
      return { id, fields: { state: state(values, ["on", "off", "toggle"]) } };
  }
}

/** The Feed cell, or null when it is empty: the feed open in Studio when the key is pressed. */
function optionalFeed(values: Readonly<Record<string, unknown>>): string | number | null {
  const value = values["module.feed"];
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  if (typeof value === "number" || typeof value === "string") return value;
  throw new Error("Feed must be a feed number, id:42 or camera:cam1");
}

/** A cell the command cannot run without. Its heading names it in the failure. */
function entered(
  values: Readonly<Record<string, unknown>>,
  field: string,
  label: string,
): string | number {
  const value = values[field];
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 1)
    return value;
  if (typeof value === "string" && value.trim() !== "") return value;
  throw new Error(`Enter ${label} for this action`);
}

function state<const Allowed extends readonly string[]>(
  values: Readonly<Record<string, unknown>>,
  allowed: Allowed,
): Allowed[number] {
  const value = values["module.state"] ?? "on";
  if (typeof value === "string" && allowed.includes(value)) return value;
  throw new Error("Choose a State this action has: On, Off or Toggle");
}
