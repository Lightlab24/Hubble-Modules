import {
  resourceMatchesSearch,
  type RouteCrosspointsResult,
} from "../page-contract.js";
import type { RouterDraftMapping, StagedRouteChange } from "./router-state.js";
import type { DestinationsLayout } from "../destinations-layout.js";
import { getTourSampleLevelNames, levelNames } from "./level-names-client.js";

/**
 * What the sheet shows for a cell whose route has been requested but not observed. "failed" is
 * a Take that did not reach the router: the cell keeps the source that was asked for, in
 * Hubble's failure look, until it is tried again or removed.
 */
export type RouteCellPhase =
  | "staged"
  | "queued"
  | "sending"
  | "confirming"
  | "failed";

export interface RouteCellOverlay {
  readonly source: number;
  readonly phase: RouteCellPhase;
  /** Why a failed route failed, for the cell's pointer text. */
  readonly reason?: string;
}

export interface RoutesSheetColumn {
  readonly id: string;
  readonly label: string;
  /** Every level a pick in this column routes. */
  readonly levels: readonly number[];
}

export type RoutesSheetCell =
  | { readonly kind: "unknown"; readonly phase: null }
  | { readonly kind: "mixed"; readonly phase: RouteCellPhase | null }
  | {
      readonly kind: "source";
      readonly source: number;
      readonly phase: RouteCellPhase | null;
    };

export interface RoutePick {
  readonly destination: number;
  readonly levels: readonly number[];
  readonly source: number;
}

export interface RouteSendOutcome {
  readonly succeededLevels: readonly number[];
  readonly failedLevels: readonly number[];
  readonly message: string | null;
}

export const ALL_LEVELS_COLUMN_ID = "all";

/**
 * A level's name in a heading: Hubble's own name for it, saved in the workspace from the Names
 * tab, and until it is named today's L1, L2. Draw with `useLevelNames()` so a heading follows a
 * rename.
 */
export function levelName(level: number): string {
  const realNames = levelNames.view().names;
  const real = realNames.get(level)?.name;
  if (real) return real;
  if (realNames.size === 0) {
    const sample = getTourSampleLevelNames()?.get(level)?.name;
    if (sample) return sample;
  }
  return `L${String(level)}`;
}

export function routeCellKey(destination: number, level: number): string {
  return `${String(destination)}:${String(level)}`;
}

/**
 * One column per level. A router with more than one level also gets an All
 * column, where a pick routes every level of that destination.
 */
export function routesSheetColumns(
  levelCount: number,
  showsLevels: boolean,
  nameLevel: (level: number) => string = levelName,
): readonly RoutesSheetColumn[] {
  const count = Math.max(1, Math.floor(levelCount));
  const levels = Array.from({ length: count }, (_, index) => index + 1);
  const perLevel = levels.map((level) => ({
    id: `level:${String(level)}`,
    label: showsLevels ? nameLevel(level) : "Source",
    levels: [level],
  }));
  return count > 1
    ? [{ id: ALL_LEVELS_COLUMN_ID, label: "All", levels }, ...perLevel]
    : perLevel;
}

/** The one level a level column routes, or null for All and for a one-level router's Source. */
export function columnLevel(column: RoutesSheetColumn): number | null {
  return column.id !== ALL_LEVELS_COLUMN_ID && column.levels.length === 1
    ? (column.levels[0] ?? null)
    : null;
}

/** Whether the Sources lane has anything to fold: All and at least one level column. */
export function sourcesFold(columns: readonly RoutesSheetColumn[]): boolean {
  return columns.some(({ id }) => id === ALL_LEVELS_COLUMN_ID);
}

/**
 * The Sources lane's columns on screen. Open, all of them. Folded, All and the levels kept in the
 * Columns menu, in the router's order; a kept level the router no longer has is left out.
 */
export function visibleSourceColumns(
  columns: readonly RoutesSheetColumn[],
  layout: DestinationsLayout,
): readonly RoutesSheetColumn[] {
  if (!layout.sourcesFolded || !sourcesFold(columns)) return columns;
  return columns.filter((column) => {
    const level = columnLevel(column);
    return level === null || layout.keptLevels.includes(level);
  });
}

/**
 * The kit's ids for the columns a folded lane keeps (All and the kept levels), and back: the kit
 * reports its own "Shown when collapsed" choice as ids.
 */
export function keptColumnIds(
  columns: readonly RoutesSheetColumn[],
  layout: DestinationsLayout,
): readonly string[] {
  return columns
    .filter((column) => {
      const level = columnLevel(column);
      return level === null || layout.keptLevels.includes(level);
    })
    .map(({ id }) => id);
}
export function keptLevelsFromColumnIds(
  columns: readonly RoutesSheetColumn[],
  ids: readonly string[],
): readonly number[] {
  return columns.flatMap((column) => {
    const level = columnLevel(column);
    return level !== null && ids.includes(column.id) ? [level] : [];
  });
}

/**
 * One pick from a cell's source list, made while several cells are selected, is a pick for every
 * selected cell that can take a route: each gets the same source on its own column's levels.
 * The picked cell is always in it. Anything else (a paste, a fill, Delete) is left as it came.
 */
export function pickForSelection(
  batch: RouteEditBatch,
  selected: readonly { readonly rowId: string; readonly columnId: string }[],
): RouteEditBatch {
  const [edit] = batch.edits;
  if (batch.source !== "choice" || batch.edits.length !== 1 || edit === undefined)
    return batch;
  const cells = new Map<string, { rowId: string; columnId: string }>();
  cells.set(`${edit.rowId}\u0000${edit.columnId}`, edit);
  for (const cell of selected)
    cells.set(`${cell.rowId}\u0000${cell.columnId}`, cell);
  if (cells.size === 1) return batch;
  return {
    source: batch.source,
    edits: [...cells.values()].map(({ rowId, columnId }) => ({
      rowId,
      columnId,
      value: edit.value,
    })),
  };
}

/**
 * The sheet has every destination loaded, so its search runs here on each key
 * press, using the same number-or-name rule as the Patch view's search.
 */
export function routesSheetRowsMatching<
  Row extends { readonly address: number; readonly label: string | null },
>(rows: readonly Row[], search: string | null): readonly Row[] {
  return search === null
    ? rows
    : rows.filter(({ address, label }) =>
        resourceMatchesSearch(address, label, search),
      );
}

export function routesSheetCell(
  column: RoutesSheetColumn,
  truth: (level: number) => number | null | undefined,
  overlay: (level: number) => RouteCellOverlay | undefined,
  unassignedRoutable = false,
): RoutesSheetCell {
  let first = true;
  let shared: number | null = null;
  let mixed = false;
  let phase: RouteCellPhase | null = null;
  for (const level of column.levels) {
    const pending = overlay(level);
    const observed = truth(level) ?? null;
    if (observed === null && pending === undefined && !unassignedRoutable)
      return { kind: "unknown", phase: null };
    const source = pending?.source ?? observed;
    phase ??= pending?.phase ?? null;
    if (first) shared = source;
    else if (shared !== source) mixed = true;
    first = false;
  }
  if (mixed) return { kind: "mixed", phase };
  return shared === null
    ? { kind: "unknown", phase: null }
    : { kind: "source", source: shared, phase };
}

/** Routes held for Take, or running through it, keyed by destination and level. */
export function draftRouteOverlays(
  drafts: readonly RouterDraftMapping[],
): ReadonlyMap<string, RouteCellOverlay> {
  const overlays = new Map<string, RouteCellOverlay>();
  for (const draft of drafts) {
    const phase: RouteCellPhase | null =
      draft.status === "staged"
        ? "staged"
        : draft.status === "submitting" || draft.status === "pending"
          ? "sending"
          : draft.status === "failed" || draft.status === "unconfirmed"
            ? "failed"
            : null;
    if (phase === null) continue;
    const reason =
      phase === "failed" ? failedDraftReason(draft) : undefined;
    for (const level of draft.levels)
      overlays.set(routeCellKey(draft.destination, level), {
        source: draft.source,
        phase,
        ...(reason === undefined ? {} : { reason }),
      });
  }
  return overlays;
}

/** A failed or unconfirmed Take's reason, in the words the failed row and the cell share. */
export function failedDraftReason(draft: RouterDraftMapping): string {
  if (draft.status === "unconfirmed") return "Not confirmed: the router did not confirm it";
  const reported = [
    ...new Set(
      draft.dispatchDiagnostics.length > 0
        ? draft.dispatchDiagnostics
        : draft.targets.flatMap(({ dispatchOutcome }) =>
            dispatchOutcome === null ? [] : [dispatchOutcome],
          ),
    ),
  ].filter((outcome) => !/^(accepted|ok|sent|success)/iu.test(outcome));
  return reported.length === 0
    ? "Failed"
    : `Failed: ${reported.map((outcome) => outcome.split("_").join(" ")).join(", ")}`;
}

/** The first reason a cell's levels give for a failed route. */
export function failedCellReason(
  column: RoutesSheetColumn,
  overlay: (level: number) => RouteCellOverlay | undefined,
): string {
  for (const level of column.levels) {
    const found = overlay(level);
    if (found?.phase === "failed" && found.reason !== undefined)
      return found.reason;
  }
  return "Failed";
}

export interface RouteEditBatch {
  readonly source: string;
  readonly edits: readonly {
    readonly rowId: string;
    readonly columnId: string;
    readonly value: string;
  }[];
}

/** Routes the sheet can't show as a cell change alone, so each has a row over the last line. */
export function draftsNeedingAttention(
  drafts: readonly RouterDraftMapping[],
): readonly RouterDraftMapping[] {
  return drafts.filter(({ status }) =>
    ["conflict", "failed", "stale", "unconfirmed"].includes(status),
  );
}

/** What a staged cell will replace, for its hover text. */
export function stagedCellReplaces(
  column: RoutesSheetColumn,
  truth: (level: number) => number | null | undefined,
  overlay: (level: number) => RouteCellOverlay | undefined,
  labels: ReadonlyMap<number, string | null>,
): string | undefined {
  const replaced = new Set<number | null>();
  for (const level of column.levels) {
    if (overlay(level)?.phase === "staged") replaced.add(truth(level) ?? null);
  }
  if (replaced.size === 0) return undefined;
  if (replaced.size > 1) return "Replaces mixed sources";
  const [source = null] = replaced;
  return source === null
    ? "Replaces nothing routed"
    : `Replaces ${String(source)} ${labels.get(source) ?? ""}`.trimEnd();
}

/**
 * What a sheet gesture stages while Take is held back. Null means the gesture
 * has a value that can't be a route here, so none of it should apply. A blank
 * in a paste or fill leaves its cell alone; only Delete takes a route back out.
 */
export function stagedChangesFromEdit(
  batch: RouteEditBatch,
  columns: readonly RoutesSheetColumn[],
  isSource: (source: number) => boolean,
): readonly StagedRouteChange[] | null {
  if (!["choice", "paste", "fill", "clear"].includes(batch.source)) return null;
  const columnsById = new Map(columns.map((column) => [column.id, column]));
  const changes: StagedRouteChange[] = [];
  for (const edit of batch.edits) {
    const column = columnsById.get(edit.columnId);
    const destination = Number(edit.rowId);
    if (column === undefined || !Number.isInteger(destination)) return null;
    if (batch.source === "clear") {
      changes.push({ destination, levels: column.levels, source: null });
      continue;
    }
    const text = edit.value.trim();
    if (text === "" && batch.source !== "choice") continue;
    const source = /^\d+$/u.test(text) ? Number(text) : Number.NaN;
    if (!isSource(source)) return null;
    changes.push({ destination, levels: column.levels, source });
  }
  return changes;
}

/**
 * With Automatic Take on, only a single pick from a cell's source list is a
 * route. Paste and fill can span hundreds of live crosspoints, so they never
 * send anything.
 */
export function routePickFromEdit(
  batch: RouteEditBatch,
  columns: readonly RoutesSheetColumn[],
): RoutePick | null {
  if (batch.source !== "choice" || batch.edits.length !== 1) return null;
  return routePicksFromEdit(batch, columns)?.[0] ?? null;
}

/**
 * The routes one pick sends with Automatic Take on: the picked cell, and every other selected
 * cell the pick was made for (pickForSelection). Null when it isn't a pick or a cell can't be a
 * route, so none of it is sent.
 */
export function routePicksFromEdit(
  batch: RouteEditBatch,
  columns: readonly RoutesSheetColumn[],
): readonly RoutePick[] | null {
  if (batch.source !== "choice" || batch.edits.length === 0) return null;
  const picks: RoutePick[] = [];
  for (const edit of batch.edits) {
    const column = columns.find(({ id }) => id === edit.columnId);
    const destination = Number(edit.rowId);
    const source = Number(edit.value);
    if (
      column === undefined ||
      !Number.isInteger(destination) ||
      !Number.isInteger(source) ||
      destination < 1 ||
      source < 1
    )
      return null;
    picks.push({ destination, source, levels: column.levels });
  }
  return picks;
}

export function sourceChoices(
  sources: readonly {
    readonly address: number;
    readonly label: string | null;
  }[],
): readonly { readonly value: string; readonly label: string }[] {
  return sources.map(({ address, label }) => ({
    value: String(address),
    label: `${String(address)} — ${label || "Unlabeled"}`,
  }));
}

const OUTCOME_REASONS: Readonly<Record<string, string>> = {
  conflict: "the route changed before it could be sent",
  nak: "the router refused it",
  timeout: "the router didn't answer in time",
  not_attempted: "it wasn't sent",
};

export function routeSendOutcome(
  pick: RoutePick,
  result: RouteCrosspointsResult | null,
): RouteSendOutcome {
  const failed = (message: string): RouteSendOutcome => ({
    succeededLevels: [],
    failedLevels: pick.levels,
    message,
  });
  const name = `Destination ${String(pick.destination)} wasn't routed`;
  if (result === null) return failed(`${name}: the router page changed.`);
  if (result.status === "rejected")
    return failed(`${name}: ${result.message}.`);
  const succeededLevels: number[] = [];
  const failedLevels: number[] = [];
  let reason: string | null = null;
  // The command may carry other destinations' picks: only this pick's outcomes count.
  for (const { destination, level, outcome } of result.outcomes) {
    if (destination !== pick.destination) continue;
    if (outcome === "acknowledged" || outcome === "already_confirmed") {
      succeededLevels.push(level);
    } else {
      failedLevels.push(level);
      reason ??= OUTCOME_REASONS[outcome] ?? "the route failed";
    }
  }
  return {
    succeededLevels,
    failedLevels,
    message:
      failedLevels.length === 0
        ? null
        : `${name} on level ${failedLevels.join(", ")}: ${reason ?? "the route failed"}.`,
  };
}
