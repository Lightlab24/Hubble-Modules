import { ModuleMatrixSchema } from "@hubble/module-sdk";
import { defineModuleManifest } from "@hubble/module-sdk/authoring";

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
export default defineModuleManifest({
  formatVersion: 1,
  apiVersion: 1,
  configVersion: 1,
  instanceScope: "workspace",
  host: {
    minimumVersion: "2.0.22",
    requiredFeatures: [
      "module-workspace-instances-v1",
      "module-workspace-matrix-choices-v1",
      "module-pages-v1",
      "module-custom-pages-v1",
      "module-custom-pages-full-page-v1",
      "module-page-icons-v1",
      "module-controls-v1",
      "module-documents-v1",
      "module-matrix-v1",
      "module-matrix-quiet-incomplete-v1",
      "module-feedback-observers-v1",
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
      description: "Whether a Switch node macro's nodes are in the state it sets, the current Resolve graph for a layer button, or the last execution result for any other macro.",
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
    ],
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
