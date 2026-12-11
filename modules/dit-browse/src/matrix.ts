import {
  ModuleMatrixSchema,
  hostSupports,
  moduleMatrixColumnActionId,
  type ModuleFeedback,
  type ModuleValues,
} from "@hubble/module-sdk";
import type { MatrixObservation } from "@hubble/module-runtime-helpers/matrix";
import type { DitBrowseConnectionSnapshot } from "@hubble/dit-browse-client";
import { z } from "zod";

const commands = [
  "focus-camera",
  "switch-workspace",
  "show-grid",
  "cycle-workspaces",
  "set-grid-lock",
  "toggle-grid-lock",
] as const;
const feedbackCommands = [
  "focus-camera",
  "switch-workspace",
  "set-grid-lock",
  "toggle-grid-lock",
];
export const matrix = ModuleMatrixSchema.parse({
  id: "workspace-control",
  label: "DIT Browse",
  actionId: "matrix",
  feedbackId: "matrix",
  primaryField: "actionType",
  inactiveWhen: [{ field: "actionType", values: [""] }],
  legacy: {
    adapter: "dit-browse",
    connectionType: "dit-browse",
    normalize: true,
  },
  fields: [
    {
      fill: "copy",
      id: "actionType",
      label: "Action",
      type: "choice",
      default: "",
      required: false,
      width: 220,
      choices: [
        { value: "", label: "Choose action" },
        ...commands.map((value, i) => ({
          value,
          label: [
            "Focus camera",
            "Switch workspace",
            "Toggle grid view",
            "Cycle workspaces",
            "Set grid lock",
            "Toggle grid lock",
          ][i],
        })),
      ],
    },
    {
      fill: "copy",
      id: "actionValue",
      label: "Value",
      type: "text",
      default: "",
      required: true,
      formula: true,
      choiceProvider: "matrix-values",
      emptyMessage:
        "DIT Browse reports no cameras or workspaces here. Check that DIT Browse is open, or type the number.",
      enabledWhen: [
        {
          field: "actionType",
          values: ["focus-camera", "switch-workspace", "set-grid-lock"],
        },
      ],
      rules: [
        {
          when: [{ field: "actionType", values: ["focus-camera"] }],
          set: {
            type: "number",
            integer: true,
            min: 1,
            max: 999999,
            fill: "series",
          },
        },
        {
          when: [{ field: "actionType", values: ["switch-workspace"] }],
          set: {
            type: "number",
            integer: true,
            min: 1,
            max: Number.MAX_SAFE_INTEGER,
            fill: "series",
          },
        },
        {
          when: [{ field: "actionType", values: ["set-grid-lock"] }],
          set: {
            type: "choice",
            fill: "copy",
            choices: [
              { value: "TRUE", label: "Lock grid" },
              { value: "FALSE", label: "Unlock grid" },
            ],
          },
        },
      ],
    },
    {
      fill: "copy",
      id: "feedback",
      label: "Feedback",
      type: "boolean",
      default: false,
      width: 112,
      enabledWhen: [{ field: "actionType", values: feedbackCommands }],
    },
    {
      fill: "copy",
      id: "feedbackColor",
      label: "Feedback Color",
      type: "color",
      default: "#37A65B",
      width: 148,
      enabledWhen: [{ field: "actionType", values: feedbackCommands }],
      rules: [
        {
          when: [{ field: "actionType", values: ["toggle-grid-lock"] }],
          set: { colorMode: "pair" },
        },
      ],
    },
  ],
});
function colors(source: unknown) {
  const values = z
    .array(z.string().regex(/^#[0-9a-f]{6}$/iu))
    .min(1)
    .max(2)
    .parse(
      String(source || "#37A65B")
        .split("|")
        .map((value) => value.trim()),
    );
  return {
    active: values.at(-1)!,
    inactive: values.length === 2 ? values[0]! : null,
  };
}
/** One way to write a camera: in the Value cell, in its list and in the old editor's list. */
export function cameraName(cameraNumber: number, title: string): string {
  return `${cameraNumber} — ${title || "No name"}`.slice(0, 160);
}
/**
 * A failed check here is what the operator reads as the press's result, so each one is a
 * sentence that names the cell, never a schema's own report.
 */
function whole(value: unknown, max: number, message: string): number {
  const parsed = z.int().min(1).max(max).safeParse(value);
  if (!parsed.success) throw new Error(message);
  return parsed.data;
}
export function matrixAction(fields: ModuleValues) {
  const record = z.record(z.string(), z.json()).safeParse(fields.values);
  if (!record.success) throw new Error("Choose an action for this row.");
  const values = record.data;
  const chosen = z.enum(commands).safeParse(values.actionType);
  if (!chosen.success) throw new Error("Choose an action for this row.");
  const command = chosen.data;
  const lock = String(values.actionValue).toUpperCase();
  if (command === "set-grid-lock" && lock !== "TRUE" && lock !== "FALSE")
    throw new Error("Value must be Lock grid or Unlock grid.");
  const specific: ModuleValues =
    command === "focus-camera"
      ? {
          cameraNumber: whole(
            values.actionValue,
            999999,
            "Camera number must be a whole number from 1 to 999999. Check the Value cell.",
          ),
        }
      : command === "switch-workspace"
        ? {
            workspaceNumber: whole(
              values.actionValue,
              Number.MAX_SAFE_INTEGER,
              "Workspace number must be a whole number of 1 or more. Check the Value cell.",
            ),
          }
        : command === "set-grid-lock"
          ? { locked: lock === "TRUE" }
          : {};
  if (!feedbackCommands.includes(command))
    return { id: `dit-browse.${command}`, fields: specific };
  const color = colors(values.feedbackColor);
  if (color.inactive && command !== "toggle-grid-lock")
    throw new Error("This action uses one feedback colour");
  return {
    id: `dit-browse.${command}`,
    fields: {
      ...specific,
      drivesTally: values.feedback === true,
      feedbackColor: color.active,
      ...(command === "toggle-grid-lock"
        ? { feedbackInactiveColor: color.inactive }
        : {}),
    },
  };
}
type Catalog = DitBrowseConnectionSnapshot["catalog"];
/**
 * While DIT Browse is away the camera keeps the name it last had (`lastCatalog`, kept by
 * module.ts, since the client empties its own list on a disconnect). With no name ever
 * seen the cell shows the saved number alone.
 */
function cameraLabel(
  values: ModuleValues,
  connection: DitBrowseConnectionSnapshot | undefined,
  lastCatalog: Catalog,
) {
  if (values.actionType !== "focus-camera") return undefined;
  const cameraNumber = Number(values.actionValue);
  if (!Number.isInteger(cameraNumber) || cameraNumber < 1) return undefined;
  const catalog = connection?.connected ? connection.catalog : lastCatalog;
  const camera = catalog.find((item) => item.cameraNumber === cameraNumber);
  if (!connection?.connected && !camera) return undefined;
  return cameraName(cameraNumber, camera?.title ?? "");
}
/** Live presentation of the Value cell. The saved value is never changed. */
function valueCell(
  values: ModuleValues,
  connection: DitBrowseConnectionSnapshot | undefined,
  lastCatalog: Catalog,
  color: string | null,
  hostFeatures: readonly string[] | undefined,
): NonNullable<NonNullable<ModuleFeedback["appearance"]>["cells"]> {
  const label = cameraLabel(values, connection, lastCatalog);
  // A name shown while DIT Browse is away is the last one seen, and is marked as such.
  const stale =
    label !== undefined &&
    !connection?.connected &&
    hostSupports({ hostFeatures }, "module-matrix-cell-states-v1");
  return label === undefined && color === null
    ? {}
    : {
        actionValue: {
          color,
          ...(label === undefined ? {} : { label }),
          ...(stale ? { stale: { reason: "DIT Browse is offline" } } : {}),
        },
      };
}
/** What the lane says about DIT Browse as a whole, on the column's own subscription. */
function laneState(connection: DitBrowseConnectionSnapshot | undefined) {
  if (!connection?.connected) return { attention: "DIT Browse offline" };
  const status = connection.status;
  if (!status) return null;
  const parts = [
    ...(status.activeWorkspaceNumber === undefined
      ? []
      : [`Workspace ${status.activeWorkspaceNumber}`]),
    ...(status.focusMode && typeof status.selectedCameraNumber === "number"
      ? [
          `Camera ${cameraName(
            status.selectedCameraNumber,
            connection.catalog.find(
              (camera) => camera.cameraNumber === status.selectedCameraNumber,
            )?.title ?? "",
          )}`,
        ]
      : []),
    ...(status.expansionEnabled ? [] : ["Grid locked"]),
  ];
  return parts.length ? { summary: parts.join(" · ").slice(0, 80) } : null;
}
export function matrixFeedback({
  state,
  fields,
  hostFeatures,
}: MatrixObservation) {
  const values = (fields.values ?? {}) as ModuleValues;
  const connection = state?.values.legacySnapshot as unknown as
    | DitBrowseConnectionSnapshot
    | undefined;
  const lastCatalog = (state?.values.lastCatalog ?? []) as unknown as Catalog;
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
  const observing =
    values.enabled !== false &&
    values.feedback === true &&
    feedbackCommands.includes(String(values.actionType));
  if (!observing)
    return {
      state: "inactive" as const,
      observedAt: new Date().toISOString(),
      appearance: {
        backgroundColor: null,
        cells: valueCell(values, connection, lastCatalog, null, hostFeatures),
      },
    };
  let active: boolean | null = false;
  if (!state?.observedAt || !connection?.connected || !connection.status)
    active = null;
  else
    switch (values.actionType) {
      case "focus-camera":
        active =
          connection.status.expansionEnabled &&
          connection.status.focusMode &&
          connection.status.selectedCameraNumber === Number(values.actionValue);
        break;
      case "switch-workspace":
        active =
          connection.status.activeWorkspaceNumber === undefined
            ? null
            : connection.status.activeWorkspaceNumber ===
              Number(values.actionValue);
        break;
      case "set-grid-lock":
        active =
          !connection.status.expansionEnabled ===
          (String(values.actionValue).toUpperCase() === "TRUE");
        break;
      case "toggle-grid-lock":
        active = !connection.status.expansionEnabled;
        break;
    }

  const color = colors(values.feedbackColor);
  const backgroundColor =
    values.enabled === false || values.feedback !== true || active === null
      ? null
      : active
        ? color.active
        : values.actionType === "toggle-grid-lock"
          ? color.inactive
          : null;
  return {
    state:
      active === null
        ? ("unavailable" as const)
        : active
          ? ("active" as const)
          : ("inactive" as const),
    observedAt: active === null ? null : (state?.observedAt ?? null),
    appearance: {
      backgroundColor,
      cells: valueCell(
        values,
        connection,
        lastCatalog,
        values.actionType === "toggle-grid-lock" ? null : backgroundColor,
        hostFeatures,
      ),
    },
  };
}
