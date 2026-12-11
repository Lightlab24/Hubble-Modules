import { defineModuleManifest } from "@hubble/module-sdk/authoring";
import { matrix } from "./matrix.js";

export default defineModuleManifest({
  formatVersion: 1,
  apiVersion: 1,
  host: {
    minimumVersion: "2.0.15",
    requiredFeatures: [
      "host-services-v1",
      "module-fields-v2",
      "module-matrix-v1",
      "module-feedback-observers-v1",
      "module-matrix-context-v1",
      "module-matrix-row-fields-v1",
      "module-matrix-fill-rules-v1",
    ],
  },
  configVersion: 1,
  matrix,
  capabilities: [
    "persistent-connection",
    "state-feedback",
    "service.toggleAll",
    "service.toggleSlot",
    "service.toggleTimer",
    "service.setTimerMinutes",
  ],
  settings: [
    {
      id: "host",
      label: "Host or IP address",
      type: "text",
      required: true,
      default: "127.0.0.1",
      description:
        "Hostname, IPv4 address, or bare IPv6 address. Light Encode listens on port 59613.",
    },
    {
      id: "requestTimeoutMs",
      label: "Request timeout (ms)",
      description:
        "How long to wait for Light Encode to confirm a command. 100 to 10000 ms.",
      type: "number",
      required: true,
      default: 3000,
      integer: true,
      min: 100,
      max: 10000,
    },
  ],
  actions: [
    {
      id: "matrix",
      label: "Light Encode action",
      description: "Does what this row's Action says in Light Encode.",
      completion: "state-confirmed",
      timeoutMs: 30000,
      fields: [],
      legacy: true,
    },
    {
      id: "lightencode.record-toggle-all",
      label: "Record or stop all slots",
      description: "Starts recording on every slot, or stops them all.",
      completion: "state-confirmed",
      timeoutMs: 30000,
      fields: [],
      legacy: true,
    },
    {
      id: "lightencode.record-toggle-slot",
      label: "Record or stop one slot",
      description: "Starts or stops recording on one slot.",
      completion: "state-confirmed",
      timeoutMs: 30000,
      fields: [],
      legacy: true,
    },
    {
      id: "lightencode.timer-toggle",
      label: "Turn the record timer on or off",
      description: "Turns the record timer on, or off if it is on.",
      completion: "state-confirmed",
      timeoutMs: 30000,
      fields: [],
      legacy: true,
    },
    {
      id: "lightencode.timer-set-minutes",
      label: "Set the record timer",
      description: "Sets how many minutes the record timer runs.",
      completion: "state-confirmed",
      timeoutMs: 30000,
      fields: [],
      legacy: true,
    },
  ],
  feedback: [
    {
      id: "matrix",
      label: "Recording and timer",
      description:
        "Lights while this row's slot is recording, or its timer setting is the current one.",
      fields: [],
    },
  ],
});
