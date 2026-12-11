import { ModuleMatrixSchema } from "@hubble/module-sdk";
import { defineModuleManifest } from "@hubble/module-sdk/authoring";
import { clipLayers, layerChoice } from "./clip-layers.js";
import { NODE_OFF, NODE_ON } from "./node-feedback.js";

const commands = [
  ["read", "Read saved macros"],
  ["save", "Save a macro as it is edited"],
  ["delete", "Remove macro"],
  ["discover", "Search Resolve"],
  ["run", "Run saved macro"],
  ["status", "Read last run"],
  ["resume", "Continue paused macro"],
  ["cancel", "Cancel an unfinished run"],
  ["clipLayers", "Read the clip’s node layers"],
];
const NODE_ON_COLOR = "#1FA34A";
const NODE_OFF_COLOR = "#C62828";
const node = { id: "node", label: "Node" };
// On and Off belong only to keys with a macro, other than a clip layer. A row with no macro shows
// nothing, and listing them there made "same looks on every key" take in every row of the column.
const withMacro = [{ field: "module.macro", values: ["", null, ...clipLayers.map(layerChoice)], negate: true }];
export default defineModuleManifest({
  formatVersion: 1,
  apiVersion: 1,
  configVersion: 1,
  instanceScope: "workspace",
  host: {
    minimumVersion: "2.4.0-beta.14",
    requiredFeatures: [
      "module-workspace-instances-v1",
      "module-workspace-matrix-choices-v1",
      "module-pages-v1",
      "module-custom-pages-v1",
      "module-custom-pages-full-page-v1",
      "module-page-icons-v1",
      "module-controls-v1",
      // Every general piece of the page is Hubble's, from the page kit, with no copy for an older Hubble.
      "module-page-kit-v1",
      // Undo after a step is removed.
      "module-buttons-v1",
      "module-page-toast-undo-v1",
      "module-documents-v1",
      "module-matrix-v1",
      "module-matrix-quiet-incomplete-v1",
      "module-feedback-observers-v1",
      // A Switch node key lights On or Off, and the operator sets both looks in its Feedback cell.
      "module-feedback-triggers-v1",
      "module-feedback-trigger-conditions-v1",
      "module-feedback-trigger-groups-v1",
      "module-fields-v2",
      "module-choices-v2",
      "host-service-registry-v1",
      "module-helpers-v1",
    ],
  },
  capabilities: ["service.page.macros", "host.documents", "host.helpers"],
  settings: [],
  documents: [
    {
      id: "macros",
      label: "Resolve macros",
      version: 1,
      defaultValue: { macros: [] },
    },
  ],
  actions: [
    {
      id: "run-macro",
      label: "Run macro",
      description: "Run a saved Resolve macro or select a named clip layer.",
      completion: "response",
      timeoutMs: 115000,
      fields: [
        {
          id: "macroId",
          label: "Macro",
          type: "choice",
          choices: [],
          choiceProvider: "macros",
          required: false,
          default: "",
        },
      ],
    },
  ],
  feedback: [
    {
      id: "macro-result",
      label: "Last macro run",
      description: "On or Off for a Switch node macro (On when its nodes are as it sets them, so a Toggle key is On while its node is on), the current Resolve graph for a layer button, or the last execution result for any other macro.",
      fields: [],
    },
  ],
  matrix: ModuleMatrixSchema.parse({
    id: "resolve",
    label: "Resolve",
    actionId: "run-macro",
    feedbackId: "macro-result",
    primaryField: "module.macro",
    fields: [
      {
        id: "module.macro",
        label: "Macro",
        type: "text",
        required: true,
        // A row with no macro yet is fine: Hubble doesn't flag it, and a press runs nothing.
        showIncompleteWarning: false,
        default: "",
        choiceProvider: "macros",
        fill: "copy",
      },
      // Shows and edits how On and Off look on this row's key. Hubble keeps the value but draws the triggers.
      { id: "module.feedbackColor", label: "Feedback Color", type: "color", default: NODE_ON_COLOR, fill: "copy", width: 155 },
    ],
    // Default looks: On lights the key green and Off lights it red, so Off never looks like a key with
    // nothing to show. A key Resolve can't be read for lights neither. Clip layer keys keep their own look.
    triggers: [
      { id: NODE_ON, label: "On", part: "background", color: NODE_ON_COLOR, group: node, when: withMacro },
      { id: NODE_OFF, label: "Off", part: "background", color: NODE_OFF_COLOR, group: node, when: withMacro },
    ],
    triggerField: "module.feedbackColor",
  }),
  helpers: [
    {
      id: "resolve",
      label: "Local DaVinci Resolve",
      variants: (["arm64", "x64"] as const).map((arch) => ({
        platform: "darwin",
        arch,
        runtime: "node",
        nodeMajor: 22,
        entry: "helpers/resolve.mjs",
      })),
      methods: [
        { id: "discover", readOnly: true, timeoutMs: 25000 },
        { id: "status", readOnly: true, timeoutMs: 9000 },
        { id: "run", readOnly: false, timeoutMs: 108000 },
        { id: "resume", readOnly: false, timeoutMs: 108000 },
        { id: "cancel", readOnly: false, timeoutMs: 9000 },
        { id: "clipLayers", readOnly: true, timeoutMs: 9000 },
        // Whether the nodes that subscribed keys' Switch node steps target are on. Reads only.
        { id: "nodeStates", readOnly: true, timeoutMs: 9000 },
        { id: "selectClipLayer", readOnly: false, timeoutMs: 9000 },
      ],
      maxConcurrent: 3,
      memoryMb: 128,
      readinessTimeoutMs: 5000,
    },
  ],
  pages: [
    {
      id: "macros",
      label: "Resolve",
      // DaVinci Resolve's own icon, shown in Hubble's sidebar and in Module Connections.
      icon: "ui/logo.png",
      layout: "full-page",
      sections: [
        {
          id: "editor",
          label: "Macro editor",
          type: "custom",
          entry: "ui/index.html",
          height: 560,
          commands: commands.map(([id, label]) => ({ id, label })),
        },
      ],
    },
  ],
});
