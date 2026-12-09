import { ModuleMatrixSchema } from "@hubble/module-sdk";

/**
 * Button Tally is a switch with three positions for its own TSL column (Dec 8, 2026: "a toggle
 * that turns on the tally, turns on the button switch and turns it off, so three positions"):
 * Off, Tally (the camera keys light with tally) and Tally + Button (they light, and the on-air
 * camera's key is pressed).
 *
 * From 1.9.0 it is one choice whose checklist says which positions a press steps through, in
 * which order (Dec 8, 2026: "a checklist here that can combine what you want the button to do
 * in the switch", "you can drag in the drop down what it does"). Each press goes to the next
 * ticked position; from one that isn't ticked, to the first.
 */
export const BUTTON_TALLY_POSITIONS = ["press", "tally", "off"] as const;
export type ButtonTallyPosition = (typeof BUTTON_TALLY_POSITIONS)[number];
/**
 * The choices before 1.9.0, kept as spellings of Button Tally with the checklist each one acts
 * like, so saved keys keep working and open showing it. Follow and Unfollow were Tally + Button
 * and Off; Toggle stepped Off → Tally → Tally + Button.
 */
export const BUTTON_TALLY_SPELLINGS: Record<string, ButtonTallyPosition[]> = {
  "button-tally-toggle": ["off", "tally", "press"],
  "button-tally-tally-press": ["press", "tally"],
  "button-tally-off-press": ["press", "off"],
  "button-tally-tally": ["tally"],
  "button-tally-follow": ["press"],
  "button-tally-unfollow": ["off"],
};
/** Actions that turn following on or off, whose keys light while following. */
export const CONTROL_ACTIONS = [
  "button-tally",
  ...Object.keys(BUTTON_TALLY_SPELLINGS),
  ...["toggle", "follow", "unfollow"].map((mode) => `tally-switch-${mode}`),
  "follow-tally",
  "tally-switch",
] as const;
/** The field whose cell shows a row's feedback looks; Hubble's key Feedback column edits them. */
export const FEEDBACK_FIELD = "feedbackColor";
/**
 * What lights a key (Dec 2, 2026: "we should have one for green tally and red tally"). A Tally
 * Feedback row has Red tally (program) and Green tally (preview), which can both be on; a row that
 * turns following on or off has Following. Each is set in the key's Feedback column.
 */
export const TRIGGERS = [
  {
    id: "red",
    label: "Red tally",
    part: "background",
    color: "#B91C1C",
    when: [{ field: "actionType", choice: true, values: ["tally-feedback"] }],
  },
  {
    id: "green",
    label: "Green tally",
    part: "outline",
    color: "#16A34A",
    when: [{ field: "actionType", choice: true, values: ["tally-feedback"] }],
  },
  {
    id: "following",
    label: "Following",
    part: "background",
    color: "#B91C1C",
    when: [{ field: "actionType", choice: true, values: [...CONTROL_ACTIONS] }],
  },
  {
    // Button Tally's middle position: its keys light, and nothing is pressed. Following is
    // Tally + Button.
    id: "tally-only",
    label: "Tally only",
    part: "background",
    color: "#B45309",
    when: [
      {
        field: "actionType",
        choice: true,
        values: ["button-tally", ...Object.keys(BUTTON_TALLY_SPELLINGS)],
      },
    ],
  },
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
  triggers: TRIGGERS.map((trigger) => ({
    ...trigger,
    when: (trigger.when as readonly { field: string; choice: boolean; values: readonly string[] }[]).map(
      (item) => ({ ...item, values: [...item.values] }),
    ),
  })),
  triggerField: FEEDBACK_FIELD,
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
      label: "Red tally flag (3.1)",
      type: "number",
      required: true,
      default: 2,
      integer: true,
      min: 1,
      max: 4,
    },
    {
      id: "previewFlag",
      label: "Green tally flag (3.1)",
      type: "number",
      required: true,
      default: 1,
      integer: true,
      min: 1,
      max: 4,
    },
    {
      // Which of a TSL 5.0 display's three lamps to read: red on any is Red tally, green on any is
      // Green tally, amber is both.
      id: "redFields",
      label: "Tally lamps (5.0)",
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
      label: "Glow on red tally",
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
          {
            value: "button-tally",
            label: "Button Tally",
            description:
              "Switches this column between the ticked positions, in this order. Tally lights the camera keys; Tally + Button also presses the on-air camera's key.",
            parameters: [
              {
                id: "steps",
                label: "Switches between",
                type: "ordered-checklist",
                options: [
                  { id: "press", label: "Tally + Button", color: "#B91C1C" },
                  { id: "tally", label: "Tally", color: "#B45309" },
                  { id: "off", label: "Off" },
                ],
                default: ["press", "tally"],
              },
            ],
            preserveParameters: true,
            aliases: Object.entries(BUTTON_TALLY_SPELLINGS).flatMap(([value, steps]) => [
              { value, parameters: { steps } },
              { value: `${value}-glow`, parameters: { steps, glow: true } },
            ]),
          },
          ...["toggle", "follow", "unfollow"].map((mode) => ({
            value: `tally-switch-${mode}`,
            label: `TALLY Switch — ${mode[0]!.toUpperCase()}${mode.slice(1)}`,
            parameters: [],
            preserveParameters: true,
            aliases: [
              { value: `tally-switch-${mode}-glow`, parameters: { glow: true } },
            ],
          })),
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
      // Shows and edits this row's Red tally, Green tally or Following looks. Hubble keeps it out
      // of the TSL column: the key's Feedback column is where they are set.
      fill: "copy",
      id: FEEDBACK_FIELD,
      label: "Feedback Color",
      type: "color",
      default: "#B91C1C",
      width: 160,
      enabledWhen: [
        {
          field: "actionType",
          choice: true,
          values: ["tally-feedback", ...CONTROL_ACTIONS],
        },
      ],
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
