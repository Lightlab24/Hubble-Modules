import {
  ModuleMatrixSchema,
  hostSupports,
  moduleMatrixColumnActionId,
  type ModuleValues,
} from "@hubble/module-sdk";
import type { MatrixObservation } from "@hubble/module-runtime-helpers/matrix";
import { z } from "zod";
import {
  LightEncodeSlotNumberSchema,
  LightEncodeTimerMinutesSchema,
} from "./schema/actions.js";
import type { ManagedLightEncodeConnectionSnapshot } from "./lightencode-connection-manager.js";

export const matrix = ModuleMatrixSchema.parse({
  id: "recording",
  label: "Light Encode",
  actionId: "matrix",
  feedbackId: "matrix",
  primaryField: "actionType",
  inactiveWhen: [{ field: "actionType", values: [""] }],
  legacy: {
    adapter: "lightencode",
    connectionType: "lightencode",
    normalize: true,
  },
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
      default: "",
      width: 230,
      choices: [
        { value: "", label: "Choose action" },
        { value: "record-toggle-all", label: "Record / stop all" },
        { value: "record-toggle-slot", label: "Record / stop slot" },
        { value: "timer-toggle", label: "Timer on / off" },
        { value: "timer-set-minutes", label: "Set timer minutes" },
      ],
      required: false,
    },
    {
      fill: "copy",
      id: "actionValue",
      // A slot (1 to 999) for Record / stop slot, minutes (0 to 1440) for Set timer minutes.
      label: "Slot / Minutes",
      type: "number",
      default: null,
      required: true,
      integer: true,
      min: 0,
      max: 1440,
      formula: true,
      enabledWhen: [
        {
          field: "actionType",
          values: ["record-toggle-slot", "timer-set-minutes"],
        },
      ],
      rules: [
        {
          when: [{ field: "actionType", values: ["record-toggle-slot"] }],
          set: { min: 1, max: 999, fill: "series" },
        },
      ],
    },
    {
      fill: "copy",
      id: "feedback",
      label: "Feedback",
      type: "boolean",
      // Both record actions are toggles: with the key unlit there is no telling whether the
      // next press starts or stops. Only new rows take this; saved rows keep their value.
      default: true,
      width: 112,
    },
    {
      fill: "copy",
      id: "feedbackColor",
      label: "Feedback Color",
      type: "color",
      default: "#37A65B",
      width: 148,
    },
  ],
});

/** A failed check here is the press's result, so it is a sentence that names the cell. */
function checked<Value>(schema: z.ZodType<Value>, value: unknown, message: string) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(message);
  return parsed.data;
}
export function matrixAction(fields: ModuleValues) {
  const values = checked(
    z.record(z.string(), z.json()),
    fields.values,
    "Choose an action for this row.",
  );
  const command = checked(
    z.enum([
      "record-toggle-all",
      "record-toggle-slot",
      "timer-toggle",
      "timer-set-minutes",
    ]),
    values.actionType,
    "Choose an action for this row.",
  );
  const specific: ModuleValues =
    command === "record-toggle-slot"
      ? {
          slotNumber: checked(
            LightEncodeSlotNumberSchema,
            values.actionValue,
            "Slot must be a whole number from 1 to 999. Check the Slot / Minutes cell.",
          ),
        }
      : command === "timer-set-minutes"
        ? {
            minutes: checked(
              LightEncodeTimerMinutesSchema,
              values.actionValue,
              "Minutes must be a whole number from 0 to 1440. Check the Slot / Minutes cell.",
            ),
          }
        : {};
  return {
    id: `lightencode.${command}`,
    fields: {
      ...specific,
      drivesTally: values.feedback === true,
      feedbackColor: values.feedbackColor || "#37A65B",
    },
  };
}

/** The time given to a row that shows nothing before Light Encode has reported any state. */
const LOADED_AT = new Date().toISOString();
/**
 * What the lane says about Light Encode as a whole: how many slots record, and the timer.
 * Nothing while it is away: the installed module's lane has no offline note (owner decision 15).
 */
function laneState(
  connection: ManagedLightEncodeConnectionSnapshot["connection"] | undefined,
) {
  const current = connection?.phase === "connected" ? connection.state : null;
  if (!current) return null;
  const slots = current.pipelines.length;
  const recording = current.pipelines.filter(
    (pipeline) => pipeline.recordingState === "recording",
  ).length;
  return {
    summary: [
      recording === 0
        ? "Not recording"
        : `Recording ${recording} of ${slots} ${slots === 1 ? "slot" : "slots"}`,
      ...(current.app.timerEnabled
        ? [`Timer ${current.app.timerMinutes} min`]
        : []),
    ].join(" · "),
  };
}
export function matrixFeedback({
  state,
  data,
  fields,
  hostFeatures,
}: MatrixObservation) {
  const values = (fields.values ?? {}) as ModuleValues;
  const connection = (
    data.get("driver.snapshots") as
      | readonly ManagedLightEncodeConnectionSnapshot[]
      | undefined
  )?.[0]?.connection;
  // The column's own subscription carries the lane's state. A Hubble without the feature
  // refuses feedback that has a lane, so there it is answered as any other row.
  if (
    hostSupports({ hostFeatures }, "module-matrix-summary-v1") &&
    typeof fields.actionColumnId === "string" &&
    fields.actionId === moduleMatrixColumnActionId(fields.actionColumnId)
  )
    return {
      state: "unavailable" as const,
      observedAt: null,
      appearance: { lane: state ? laneState(connection) : null },
    };
  // A row that shows nothing changes only when the recorder's state does, so its time is
  // the state's: a clock time here would republish every such row on every snapshot.
  if (values.enabled === false || values.feedback !== true)
    return {
      state: "inactive" as const,
      observedAt: state?.observedAt ?? LOADED_AT,
      appearance: { backgroundColor: null },
    };
  let active: boolean | null = false;
  if (
    !state?.observedAt ||
    state.phase !== "ready" ||
    connection?.phase !== "connected" ||
    !connection.state
  )
    active = null;
  else {
    switch (values.actionType) {
      case "record-toggle-all":
        active = connection.state.app.anyRecording;
        break;
      case "record-toggle-slot": {
        const pipeline =
          connection.state.pipelines[Number(values.actionValue) - 1];
        active = pipeline ? pipeline.recordingState === "recording" : null;
        break;
      }
      case "timer-toggle":
        active = connection.state.app.timerEnabled;
        break;
      case "timer-set-minutes":
        active =
          connection.state.app.timerMinutes === Number(values.actionValue);
        break;
    }
  }

  return {
    state:
      active === null
        ? ("unavailable" as const)
        : active
          ? ("active" as const)
          : ("inactive" as const),
    observedAt: active === null ? null : (state?.observedAt ?? null),
    appearance: {
      backgroundColor:
        active && typeof values.feedbackColor === "string"
          ? values.feedbackColor
          : null,
    },
  };
}
