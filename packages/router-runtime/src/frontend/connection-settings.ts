import {
  moduleFieldDefault,
  moduleFieldVisible,
  validateModuleFields,
  type ModuleField,
  type ModuleValues,
} from "@hubble/module-sdk";
import { routerSettings } from "../router-settings.js";
import type { RouterConnectionDefinition } from "../types.js";

/**
 * The Connection side of the Router page's Settings tab: the router's own connection settings,
 * declared once in router-settings.ts, staged on the page and saved together through Hubble's
 * settings save, which checks them the way Module Connections does and restarts the module.
 */
export type RouterType = RouterConnectionDefinition["type"];
export type SettingValue = string | number | boolean | null;
export type SavedSettings = Readonly<Record<string, SettingValue>>;

/** What the operator has in each box: words for a text or number box, the pick otherwise. */
export type Draft = Readonly<Record<string, string | boolean>>;

/** The port each router listens on, and what it speaks there, for the Port hint. */
const PORT_HINTS: Record<RouterType, string> = {
  "ross-ultrix-ogp": "Ross OGP, 5254 unless changed",
  "evertz-quartz": "Quartz remote control, 23 unless changed",
  "blackmagic-videohub": "Videohub Ethernet protocol, 9990 unless changed",
  "aja-kumo": "KUMO web control, 80 unless changed",
};

/** The tab's own words for each setting: shorter than Module Connections', the unit after. */
const PAGE_LABELS: Record<string, string> = {
  host: "Host",
  port: "Port",
  sourceLimit: "Sources to load",
  destinationLimit: "Destinations to load",
  levels: "Levels",
  levelSystem: "Level system",
  requestTimeoutMs: "Request timeout",
  reconnectDelayMs: "Reconnect delay",
  refreshIntervalSeconds: "Refresh interval",
};
const UNITS: Record<string, string> = {
  requestTimeoutMs: "ms",
  reconnectDelayMs: "ms",
  refreshIntervalSeconds: "seconds",
};

/** The groups the Connection side draws, each under a line. */
export type FieldGroup = "address" | "size" | "timing";
const GROUPS: Record<string, FieldGroup> = {
  host: "address",
  port: "address",
  sourceLimit: "size",
  destinationLimit: "size",
  levels: "size",
  levelSystem: "size",
  requestTimeoutMs: "timing",
  reconnectDelayMs: "timing",
  refreshIntervalSeconds: "timing",
};

export interface ConnectionField {
  readonly id: string;
  readonly label: string;
  readonly unit: string | null;
  readonly group: FieldGroup;
  readonly field: ModuleField;
}

export interface ConnectionModel {
  readonly type: RouterType;
  /** Every setting the page saves, in the order the module declares them. */
  readonly declared: readonly ModuleField[];
  /** The boxes the Connection side draws: every declared setting but Simulated. */
  readonly fields: readonly ConnectionField[];
  /** Whether the router has a password, which only Module Connections sets (a secret). */
  readonly hasPassword: boolean;
  readonly portHint: string;
}

export function connectionModel(type: RouterType): ConnectionModel {
  const all = routerSettings(type);
  const declared = all.filter(
    (field) => !("secret" in field && field.secret === true),
  );
  return {
    type,
    declared,
    fields: declared
      .filter((field) => field.id !== "simulated")
      .map((field) => ({
        id: field.id,
        label: PAGE_LABELS[field.id] ?? field.label,
        unit: UNITS[field.id] ?? null,
        group: GROUPS[field.id] ?? "timing",
        field,
      })),
    hasPassword: all.some(
      (field) => "secret" in field && field.secret === true,
    ),
    portHint: PORT_HINTS[type],
  };
}

/** A number box with a blank meaning ("Max") shows that word for its value, and an empty box. */
function blankValue(field: ModuleField): number | null {
  return field.type === "number" && field.blank
    ? (field.blank.value ?? null)
    : null;
}

/** The saved values, defaults filled in, as the boxes show them. */
export function draftFrom(
  model: ConnectionModel,
  saved: SavedSettings,
): Record<string, string | boolean> {
  return Object.fromEntries(
    model.declared.map((field) => {
      const value =
        saved[field.id] ?? (moduleFieldDefault(field) as SettingValue);
      if (field.type === "boolean") return [field.id, value === true];
      if (field.type === "number") {
        if (value === null || value === undefined) return [field.id, ""];
        if (value === blankValue(field)) return [field.id, ""];
        return [field.id, String(value)];
      }
      return [
        field.id,
        typeof value === "string" ? value : String(value ?? ""),
      ];
    }),
  );
}

/** What the boxes hold, as the setting's own values, or why a box cannot be saved. */
type Parsed =
  | { readonly ok: true; readonly value: SettingValue }
  | { readonly ok: false; readonly reason: string };

function parseField(field: ModuleField, text: string | boolean): Parsed {
  if (field.type === "boolean") return { ok: true, value: text === true };
  const raw = typeof text === "string" ? text.trim() : "";
  if (field.type === "number") {
    const range =
      field.min !== undefined && field.max !== undefined
        ? ` from ${String(field.min)} to ${String(field.max)}`
        : "";
    if (raw === "") {
      const blank = blankValue(field);
      if (blank !== null) return { ok: true, value: blank };
      if (!field.required) return { ok: true, value: null };
      return {
        ok: false,
        reason: `Enter ${field.integer ? "a whole number" : "a number"}${range}`,
      };
    }
    if (!/^-?\d+(?:\.\d+)?$/u.test(raw))
      return {
        ok: false,
        reason: `Enter ${field.integer ? "a whole number" : "a number"}${range}`,
      };
    const value = Number(raw);
    if (
      (field.integer && !Number.isInteger(value)) ||
      (field.min !== undefined && value < field.min) ||
      (field.max !== undefined && value > field.max)
    )
      return {
        ok: false,
        reason: `Enter ${field.integer ? "a whole number" : "a number"}${range}`,
      };
    return { ok: true, value };
  }
  if (field.type === "choice") return { ok: true, value: raw };
  // A text setting: the module's own words when it gives them.
  if (field.required && raw === "")
    return {
      ok: false,
      reason:
        field.validation?.message ?? `Enter the ${field.label.toLowerCase()}`,
    };
  if (
    field.validation &&
    (raw.length < (field.validation.minLength ?? 0) ||
      raw.length > (field.validation.maxLength ?? 16_384))
  )
    return {
      ok: false,
      reason:
        field.validation.message ?? `Check the ${field.label.toLowerCase()}`,
    };
  return { ok: true, value: raw };
}

export interface Staged {
  /** The settings whose boxes differ from what is saved, with the values they would save. */
  readonly changes: Readonly<Record<string, SettingValue>>;
  /** Why a box cannot be saved, by setting. Only boxes the router uses are checked. */
  readonly errors: Readonly<Record<string, string>>;
  /** Shown boxes, as Module Connections shows them: Simulated hides the address and timing. */
  readonly visible: ReadonlySet<string>;
}

/** Compares the boxes with what is saved, and checks each box the router will use. */
export function stage(
  model: ConnectionModel,
  saved: SavedSettings,
  draft: Draft,
): Staged {
  const savedDraft = draftFrom(model, saved);
  const parsed = new Map(
    model.declared.map((field) => [
      field.id,
      parseField(field, draft[field.id] ?? savedDraft[field.id] ?? ""),
    ]),
  );
  const values: ModuleValues = Object.fromEntries(
    [...parsed].map(([id, result]) => [
      id,
      result.ok ? result.value : (saved[id] ?? null),
    ]),
  );
  const visible = new Set(
    model.declared
      .filter((field) => moduleFieldVisible(field, values))
      .map(({ id }) => id),
  );
  const changes: Record<string, SettingValue> = {};
  const errors: Record<string, string> = {};
  for (const field of model.declared) {
    const result = parsed.get(field.id);
    // A hidden box keeps what is saved: Module Connections does not check it either.
    if (!result || !visible.has(field.id)) continue;
    // Every box shown is checked, edited or not: switching to the router shows an empty Host
    // that must be filled before the switch can be saved.
    if (!result.ok) {
      errors[field.id] = result.reason;
      continue;
    }
    const text = draft[field.id];
    if (text === undefined || text === savedDraft[field.id]) continue;
    if (result.value !== (saved[field.id] ?? moduleFieldDefault(field)))
      changes[field.id] = result.value;
  }
  return { changes, errors, visible };
}

/**
 * The whole set Hubble will check, as Module Connections checks it. Throws its message when the
 * module's own rules refuse the result, which the page's own checks should already have caught.
 */
export function checkWithModuleRules(
  model: ConnectionModel,
  saved: SavedSettings,
  changes: Readonly<Record<string, SettingValue>>,
): void {
  const merged: ModuleValues = Object.fromEntries(
    model.declared.map((field) => [
      field.id,
      changes[field.id] ?? saved[field.id] ?? moduleFieldDefault(field),
    ]),
  );
  validateModuleFields(model.declared, merged);
}

/**
 * "Host → 10.0.40.23", "Router at 10.0.40.22:5254", "Simulator", "3 settings": what the last line
 * says will change.
 */
export function changeSummary(
  model: ConnectionModel,
  changes: Readonly<Record<string, SettingValue>>,
  saved: SavedSettings = {},
): string {
  const ids = Object.keys(changes);
  if (ids.length === 0) return "";
  if ("simulated" in changes)
    return changes.simulated === true
      ? "Simulator"
      : `Router at ${addressOf({ ...saved, ...changes })}`;
  if (ids.length > 2) return `${String(ids.length)} settings`;
  return ids
    .map((id) => {
      const shown = model.fields.find((item) => item.id === id);
      const field = shown?.field;
      const value = changes[id];
      const words =
        field?.type === "number" && field.blank && value === field.blank.value
          ? field.blank.label
          : field?.type === "choice"
            ? (field.choices.find((choice) => choice.id === value)?.label ??
              String(value))
            : value === null
              ? "Max"
              : String(value);
      return `${shown?.label ?? id} → ${words}${shown?.unit ? ` ${shown.unit}` : ""}`;
    })
    .join(" · ");
}

/** "10.0.40.22:5254", or the simulator: where the connection goes with these settings. */
export function addressOf(values: SavedSettings): string {
  if (values.simulated === true) return "the simulator";
  const host = typeof values.host === "string" ? values.host : "";
  const port = typeof values.port === "number" ? `:${String(values.port)}` : "";
  return host === "" ? "no address" : `${host}${port}`;
}
