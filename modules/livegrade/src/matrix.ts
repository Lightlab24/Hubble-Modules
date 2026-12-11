import {
  ModuleMatrixSchema,
  hostSupports,
  moduleMatrixColumnActionId,
  type ModuleFeedback,
  type ModuleValues,
} from "@hubble/module-sdk";
import type { MatrixObservation } from "@hubble/module-runtime-helpers/matrix";
import {
  LIVEGRADE_APPLICATIONS,
  LiveGradeApplicationSchema,
  liveGradeActionApplication,
  resolveLiveGradeSlotQuery,
} from "./config.js";
import type {
  LiveGradeConnectionPhase,
  ManagedLiveGradeConnectionSnapshot,
} from "./livegrade-connection-manager.js";
import { z } from "zod";

export const matrix = ModuleMatrixSchema.parse({
  id: "slots",
  label: "LiveGrade",
  actionId: "matrix",
  feedbackId: "matrix",
  primaryField: "slotId",
  inactiveWhen: [
    { field: "sequence", values: [null] },
    { field: "slotId", values: ["", null] },
  ],
  legacy: {
    adapter: "livegrade",
    connectionType: "livegrade",
    normalize: true,
  },
  variants: [
    {
      when: [{ field: "generation", values: [6] }],
      fields: { "module.application": { default: "6" } },
    },
    {
      when: [{ field: "edition", values: ["frontier"] }],
      fields: { "module.application": { default: "frontier" } },
    },
    ...LIVEGRADE_APPLICATIONS.map(({ value }) => ({
      when: [{ field: "column.commandId", values: [`select-slot-${value}`] }],
      fields: { "module.application": { default: value } },
    })),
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
      id: "module.application",
      label: "Application",
      type: "choice",
      default: "7",
      required: true,
      width: 240,
      choices: LIVEGRADE_APPLICATIONS,
    },
    {
      fill: "copy",
      id: "assignmentMode",
      // How Slot / Query is matched: a letter or a number, or the slot's exact name.
      label: "Slot Match",
      type: "choice",
      default: "auto-alphanumeric",
      width: 190,
      choices: [
        { value: "auto-alphanumeric", label: "Letter or number" },
        { value: "manual", label: "Exact name" },
      ],
    },
    {
      id: "sequence",
      label: "Menu Position",
      type: "number",
      default: null,
      min: 1,
      max: 4096,
      integer: true,
      formula: true,
      fill: "series",
      width: 150,
      rules: [
        {
          when: [{ field: "module.application", values: ["6", "pro6"] }],
          set: { max: 26 },
        },
      ],
    },
    {
      fill: "series",
      id: "slotId",
      label: "Slot / Query",
      type: "text",
      default: "",
      formula: true,
      width: 270,
      choiceProvider: "slots",
      choiceFields: ["slotId", "sequence", "assignmentMode"],
      // Shown only when the application is running and nothing matches: every other
      // reason (closed, no Accessibility access, no menu) is said by discoverChoices.
      emptyMessage: "No slot matches. Type a slot name or a menu position.",
    },
  ],
});

/** The name an operator knows an application by: "LiveGrade 7". */
export function liveGradeApplicationLabel(application: unknown): string {
  return (
    LIVEGRADE_APPLICATIONS.find((item) => item.value === application)?.label ??
    "LiveGrade"
  );
}
/**
 * Why an application's slots cannot be read, with what to do about it. `null` when they can.
 * One sentence per cause, used by the slot list, the lane and a stale cell's reason.
 */
export function liveGradeUnavailableReason(
  application: unknown,
  phase: LiveGradeConnectionPhase | undefined,
): string | null {
  const label = liveGradeApplicationLabel(application);
  switch (phase) {
    case "ready":
      return null;
    case "not-running":
      return `${label} is not running. Open it, or type a slot name.`;
    case "permission-required":
      return "Hubble needs Accessibility access. Allow it in System Settings > Privacy & Security > Accessibility.";
    case "menu-unavailable":
      return `${label} has no slot menu right now. Open a project in it, or type a slot name.`;
    case "error":
      return `Hubble could not read the slots of ${label}. Type a slot name, or try again.`;
    default:
      return `Looking for ${label}. Type a slot name, or try again in a moment.`;
  }
}
/** The few words that go beside the lane's name for the same causes. */
function laneAttention(
  application: unknown,
  phase: LiveGradeConnectionPhase | undefined,
): string | null {
  switch (phase) {
    case "ready":
    case "discovering":
    case undefined:
      return null;
    case "permission-required":
      return "Accessibility access needed";
    case "not-running":
      return `${liveGradeApplicationLabel(application)} not running`.slice(0, 40);
    default:
      return `${liveGradeApplicationLabel(application)} slots unavailable`.slice(
        0,
        40,
      );
  }
}
/**
 * The label a slot cell last had, by application and query, so a cell keeps "3 — LOOK A"
 * (marked stale) when LiveGrade quits instead of dropping to the bare text. The
 * applications are this Mac's, so one map serves every connection in the worker.
 */
const lastLabels = new Map<string, string>();
function rememberLabel(key: string, label: string): void {
  lastLabels.delete(key);
  lastLabels.set(key, label);
  if (lastLabels.size > 4096)
    lastLabels.delete(lastLabels.keys().next().value!);
}
/** The time given to a row before LiveGrade has reported anything. */
const LOADED_AT = new Date().toISOString();

export function liveGradeMatrixAction(
  fields: ModuleValues,
  settings: ModuleValues,
) {
  const values = z.record(z.string(), z.json()).parse(fields.values);
  const application = LiveGradeApplicationSchema.parse(
    values["module.application"] ??
      values.application ??
      liveGradeActionApplication("select-slot", {
        generation: settings.generation === 6 ? 6 : 7,
        edition: settings.edition === "frontier" ? "frontier" : "standard",
      }),
  );
  const assignmentMode = z
    .enum(["auto-alphanumeric", "manual"])
    .parse(values.assignmentMode ?? "auto-alphanumeric");
  let sequence =
    values.sequence === null || values.sequence === undefined
      ? null
      : z.int().min(1).max(4096).parse(values.sequence);
  let slotId = z
    .string()
    .max(256)
    .parse(values.slotId ?? "");
  if (application === "6" || application === "pro6") {
    const source = slotId.trim().toUpperCase();
    const letter = /^[A-Z]$/u.test(source) ? source.charCodeAt(0) - 64 : null;
    const numeric = /^\d+$/u.test(source) ? Number(source) : null;
    const candidate =
      letter ?? (assignmentMode === "auto-alphanumeric" ? numeric : null);
    if (
      (assignmentMode === "manual" && letter === null) ||
      (source && candidate === null) ||
      (sequence !== null && candidate !== null && sequence !== candidate)
    )
      throw new Error(
        sequence !== null && candidate !== null && sequence !== candidate
          ? `Slot "${source}" is position ${candidate}, but Menu Position says ${sequence}. Clear one of them.`
          : assignmentMode === "manual"
            ? `${liveGradeApplicationLabel(application)} slots are single letters, A to Z. Type one letter in Slot / Query.`
            : `${liveGradeApplicationLabel(application)} slots are a letter, A to Z, or a number, 1 to 26. Check Slot / Query.`,
      );
    sequence = z
      .int()
      .min(1)
      .max(26)
      .parse(sequence ?? candidate);
    slotId = String.fromCharCode(64 + sequence);
  }
  if (sequence === null && !slotId.trim())
    throw new Error("Choose a slot, or type a menu position.");
  return {
    id: "livegrade.select-slot",
    fields: { application, assignmentMode, sequence, slotId },
  };
}

export function liveGradeMatrixFeedback({
  state,
  fields,
  settings,
  data,
  hostFeatures,
}: MatrixObservation): Pick<
  ModuleFeedback,
  "state" | "observedAt" | "appearance"
> {
  const snapshot = (
    data.get("driver.snapshots") as
      | readonly ManagedLiveGradeConnectionSnapshot[]
      | undefined
  )?.[0];
  // The column's own subscription carries the lane's state: the application its rows use
  // unless they say otherwise, when that one cannot be reached. A Hubble without the
  // feature refuses feedback that has a lane, so there the column is answered as a row.
  if (
    hostSupports({ hostFeatures }, "module-matrix-summary-v1") &&
    typeof fields.actionColumnId === "string" &&
    fields.actionId === moduleMatrixColumnActionId(fields.actionColumnId)
  ) {
    const application = liveGradeActionApplication("select-slot", {
      generation: settings.generation === 6 ? 6 : 7,
      edition: settings.edition === "frontier" ? "frontier" : "standard",
    });
    const attention = laneAttention(
      application,
      snapshot?.applications?.find((item) => item.application === application)
        ?.phase,
    );
    return {
      state: "unavailable" as const,
      observedAt: null,
      appearance: { lane: attention === null ? null : { attention } },
    };
  }
  const action = liveGradeMatrixAction(fields, settings);
  const app = snapshot?.applications?.find(
    (item) => item.application === action.fields.application,
  );
  const query = action.fields.slotId || String(action.fields.sequence);
  const key = `${action.fields.application}\n${query}`;
  const resolved =
    app?.phase === "ready"
      ? resolveLiveGradeSlotQuery(app.slots, query)
      : null;
  const slot = resolved?.kind === "resolved" ? resolved.slot : null;
  if (slot)
    rememberLabel(key, `${slot.position} — ${slot.menuTitle}`.slice(0, 160));
  else if (app?.phase === "ready") lastLabels.delete(key);
  // While the application cannot be reached the cell keeps the name it last had, marked
  // stale where Hubble draws that. Once it is reachable and the slot is gone, so is the name.
  const reason = liveGradeUnavailableReason(
    action.fields.application,
    app?.phase,
  );
  const kept = slot || reason === null ? undefined : lastLabels.get(key);
  const stale =
    kept !== undefined &&
    hostSupports({ hostFeatures }, "module-matrix-cell-states-v1");
  return {
    state: "inactive" as const,
    // The time of the last change, not of the clock: a clock time would republish every
    // row on every probe of LiveGrade.
    observedAt: state?.observedAt ?? LOADED_AT,
    // A menu catalog supplies a display label only; it does not prove selected state.
    appearance: {
      backgroundColor: null,
      glow: null,
      cells: slot
        ? { slotId: { label: lastLabels.get(key)!, color: null } }
        : kept !== undefined
          ? {
              slotId: {
                label: kept,
                color: null,
                ...(stale
                  ? { stale: { reason: reason!.split(". ")[0]!.slice(0, 80) } }
                  : {}),
              },
            }
          : {},
    },
  };
}
