import { ModuleMatrixSchema } from "@hubble/module-sdk";

/** The actions that light a key, so the ones with a Feedback switch and colour. */
export const FEEDBACK_ACTIONS = [
  "tally-feedback",
  ...["button-tally", "tally-switch"].flatMap((target) =>
    ["toggle", "follow", "unfollow"].map((mode) => `${target}-${mode}`),
  ),
  "follow-tally",
  "tally-switch",
] as const;

/** TSL owns its Matrix contract. Hubble renders this like any other module. */
export const matrix = ModuleMatrixSchema.parse({
  id: "receiver-actions",
  label: "TSL Tally",
  actionId: "matrix",
  feedbackId: "matrix",
  legacy: { adapter: "tsl", settingsKey: "tslSettings" },
  primaryField: "actionType",
  inactiveWhen: [{ field: "actionType", values: [""] }],
  observerWhen: [
    { field: "actionType", values: ["tally-feedback"], choice: true },
  ],
  mapping: {
    label: "Map received tally to a Matrix row",
    description:
      "Choose a camera row, Tally column and received address. Camera names stay as you set them.",
    fields: ["tallyScreen", "tallyAddress"],
    defaults: { actionType: "tally-feedback" },
  },
  columnControls: [{ id: "toggle-following", label: "Toggle indication" }],
  variants: [
    {
      when: [{ field: "protocol", values: ["3.1"] }],
      fields: {
        tallyScreen: { hidden: true, default: 0, max: 0 },
        tallyAddress: { max: 126, onChoose: { tallyScreen: 0 } },
      },
    },
  ],
  columnDescription:
    "Tally follows the receiver without a button press. A row cycle of 0 uses the column default. The fastest active glow wins.",
  columnSettings: [
    {
      id: "indicationEnabled",
      label: "Indication On",
      type: "boolean",
      required: true,
      default: true,
    },
    {
      id: "programFlag",
      label: "Program tally flag (3.1)",
      type: "number",
      required: true,
      default: 2,
      integer: true,
      min: 1,
      max: 4,
    },
    {
      id: "redFields",
      label: "Red fields (5.0)",
      type: "multi-choice",
      required: true,
      default: ["text"],
      minItems: 1,
      maxItems: 3,
      choices: ["left", "text", "right"].map((id) => ({ id, label: id })),
    },
    {
      // Glow was a per-row choice in the Action cell. Feedback is set only in the key's Feedback
      // column now, so whether an on-air row glows is the column's.
      id: "glow",
      label: "Glow when on air",
      type: "boolean",
      required: true,
      default: true,
    },
    {
      id: "cycleMs",
      label: "Pulse cycle (ms)",
      type: "number",
      required: true,
      default: 2000,
      integer: true,
      min: 500,
      max: 10000,
    },
  ],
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
      // Rows start with no action: a new column used to make every row Tally Feedback with no
      // address, so every row read as incomplete. Mapping a camera still sets Tally Feedback.
      default: "",
      width: 300,
      choiceEditor: {
        choices: [
          { value: "", label: "No action" },
          {
            value: "tally-feedback",
            label: "Tally Feedback",
            description: "Lights the key with this row’s received tally.",
            // Its feedback is set in the key's Feedback column (feedback, feedbackColor). Rows saved
            // with feedback, colours and glow in this cell keep them, read as they were.
            parameters: [],
            preserveParameters: true,
          },
          ...["button-tally", "tally-switch"].flatMap((target) =>
            ["toggle", "follow", "unfollow"].map((mode) => ({
              value: `${target}-${mode}`,
              label: `${target === "button-tally" ? "Button Tally" : "TALLY Switch"} — ${mode[0]!.toUpperCase()}${mode.slice(1)}`,
              parameters: [],
              preserveParameters: true,
              aliases: [
                { value: `${target}-${mode}-glow`, parameters: { glow: true } },
              ],
            })),
          ),
          {
            value: "set-indication",
            label: "Set column indication",
            hidden: true,
            parameters: [],
          },
          {
            value: "follow-tally",
            label: "Button Tally (legacy direction)",
            hidden: true,
            parameters: [],
          },
          {
            value: "tally-switch",
            label: "TALLY Switch (legacy direction)",
            hidden: true,
            parameters: [],
          },
        ],
      },
    },
    {
      fill: "copy",
      id: "feedback",
      label: "Feedback",
      type: "boolean",
      default: true,
      width: 112,
      enabledWhen: [{ field: "actionType", choice: true, values: [...FEEDBACK_ACTIONS] }],
    },
    {
      fill: "copy",
      id: "feedbackColor",
      label: "Feedback Color",
      type: "color",
      // On air only: the key keeps its own look off air. Two colours, Off | On air, light it then too.
      default: "#B91C1C",
      width: 160,
      colorMode: "pair",
      enabledWhen: [{ field: "actionType", choice: true, values: [...FEEDBACK_ACTIONS] }],
    },
    {
      id: "tallyAddress",
      fill: "series",
      label: "TSL Address",
      type: "number",
      default: null,
      required: true,
      min: 0,
      max: 65534,
      integer: true,
      formula: true,
      choiceProvider: "matrix-addresses",
      emptyMessage: "No matching addresses received. You can enter an address.",
      enabledWhen: [
        { field: "actionType", choice: true, values: ["tally-feedback"] },
      ],
    },
    {
      fill: "copy",
      id: "followMode",
      label: "Follow / Unfollow",
      type: "choice",
      default: "follow",
      hidden: true,
      choices: ["follow", "unfollow", "toggle"].map((value) => ({
        value,
        label: value,
      })),
      enabledWhen: [
        { field: "actionType", values: ["follow-tally", "tally-switch"] },
      ],
    },
    {
      fill: "copy",
      id: "targetColumnId",
      label: "Target column",
      type: "text",
      default: null,
      hidden: true,
      enabledWhen: [{ field: "actionType", values: ["set-indication"] }],
    },
    {
      fill: "copy",
      id: "indication",
      label: "Indication On",
      type: "boolean",
      default: true,
      hidden: true,
      enabledWhen: [{ field: "actionType", values: ["set-indication"] }],
    },
    {
      fill: "copy",
      id: "tallyScreen",
      label: "Screen (5.0)",
      type: "number",
      default: 0,
      min: 0,
      max: 65534,
      integer: true,
      formula: true,
      enabledWhen: [
        { field: "actionType", choice: true, values: ["tally-feedback"] },
      ],
    },
    {
      fill: "copy",
      id: "glowCycleMs",
      // A row's own pulse time, kept for rows that have one; the column's Pulse cycle is the
      // setting now, so it isn't shown.
      hidden: true,
      numberRanges: [
        { min: 0, max: 0 },
        { min: 500, max: 10000 },
      ],
      label: "Cycle ms (0 = column)",
      type: "number",
      default: 0,
      min: 0,
      max: 10000,
      integer: true,
      formula: true,
      enabledWhen: [
        { field: "actionType", choice: true, values: ["tally-feedback"] },
      ],
    },
  ],
});
