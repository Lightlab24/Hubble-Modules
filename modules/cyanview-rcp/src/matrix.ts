import {
  ModuleMatrixSchema,
  hostSupports,
  moduleMatrixColumnActionId,
  type ModuleValues,
} from "@hubble/module-sdk";
import type { MatrixObservation } from "@hubble/module-runtime-helpers/matrix";
import { z } from "zod";

const commands = [
  "select-camera",
  "record-camera",
  "record-group-all",
  "start-enabled-cameras",
  "stop-enabled-cameras",
] as const;
export const matrix = ModuleMatrixSchema.parse({
  id: "camera-control",
  label: "CyanView RCP",
  actionId: "matrix",
  feedbackId: "matrix",
  primaryField: "cameraNumber",
  inactiveWhen: [
    { field: "actionType", values: ["select-camera", "record-camera"] },
    { field: "cameraNumber", values: [null] },
  ],
  legacy: {
    adapter: "cyanview-rcp",
    connectionType: "cyanview-rcp",
    normalize: true,
  },
  variants: commands.map((command) => ({
    when: [{ field: "column.commandId", values: [command] }],
    fields: { actionType: { default: command } },
  })),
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
      default: "select-camera",
      width: 240,
      // Rows saved with an older action keep it and refuse when pressed. New rows can only switch.
      choices: [{ value: "select-camera", label: "Select camera" }],
    },
    {
      fill: "series",
      id: "cameraNumber",
      label: "Camera Number",
      type: "number",
      default: null,
      required: false,
      min: 1,
      max: 999999,
      integer: true,
      formula: true,
      enabledWhen: [
        { field: "actionType", values: ["select-camera", "record-camera"] },
      ],
    },
    {
      fill: "copy",
      id: "drivesTally",
      label: "Feedback",
      type: "boolean",
      default: false,
      width: 112,
      enabledWhen: [{ field: "actionType", values: ["select-camera"] }],
    },
    {
      fill: "copy",
      id: "feedbackColor",
      label: "Feedback Color",
      type: "color",
      default: "#37A65B",
      width: 148,
      enabledWhen: [{ field: "actionType", values: ["select-camera"] }],
    },
  ],
});
export function matrixAction(fields: ModuleValues) {
  const values = z.record(z.string(), z.json()).parse(fields.values);
  const command = z.enum(commands).parse(values.actionType);
  const specific: ModuleValues =
    command === "select-camera" || command === "record-camera"
      ? { cameraNumber: z.int().min(1).max(999999).parse(values.cameraNumber) }
      : {};
  return {
    id: `cyanview-rcp.${command}`,
    fields: {
      ...specific,
      ...(command === "select-camera"
        ? {
            drivesTally: values.drivesTally === true,
            feedbackColor: values.feedbackColor || "#37A65B",
          }
        : {}),
    },
  };
}
export function matrixFeedback({
  state,
  data,
  fields,
  hostFeatures,
}: MatrixObservation) {
  const values = (fields.values ?? {}) as ModuleValues;
  const snapshot = (
    data.get("driver.snapshots") as
      | { phase: string; activeCameraNumber: number | null }[]
      | undefined
  )?.[0];
  // The column's own subscription has no row. It carries what only this module knows about its
  // lane in Hubble's Button Matrix: the camera the panel is on now. One connection is one panel,
  // so a panel that is offline is this module not being ready, which Hubble already says. A Hubble
  // without the feature refuses feedback that carries a lane, so there the subscription is
  // answered as it was before 1.4.0.
  if (
    hostSupports({ hostFeatures }, "module-matrix-summary-v1") &&
    typeof fields.actionColumnId === "string" &&
    fields.actionId === moduleMatrixColumnActionId(fields.actionColumnId)
  ) {
    const camera =
      state?.phase === "ready" && snapshot?.phase === "ready"
        ? snapshot.activeCameraNumber
        : null;
    return {
      state: "unavailable" as const,
      observedAt: null,
      appearance: {
        lane:
          camera === null
            ? null
            : { summary: "Active camera: " + String(camera) },
      },
    };
  }
  const observing =
    values.enabled !== false &&
    values.actionType === "select-camera" &&
    values.drivesTally === true;
  if (!observing)
    return {
      state: "inactive" as const,
      observedAt: new Date().toISOString(),
      appearance: { backgroundColor: null },
    };
  const unknown =
    !state?.observedAt ||
    state.phase !== "ready" ||
    snapshot?.phase !== "ready" ||
    snapshot.activeCameraNumber === null;
  const active =
    observing &&
    !unknown &&
    snapshot?.activeCameraNumber === values.cameraNumber;
  return {
    state: unknown
      ? ("unavailable" as const)
      : active
        ? ("active" as const)
        : ("inactive" as const),
    observedAt: unknown ? null : (state?.observedAt ?? null),
    appearance: {
      backgroundColor:
        active && typeof values.feedbackColor === "string"
          ? values.feedbackColor
          : null,
    },
  };
}
