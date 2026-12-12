import { resourceMatchesSearch } from "../page-contract.js";
import type { StagedRouteChange } from "./router-state.js";
import { routeCellKey, type RouteCellOverlay } from "./routes-sheet-model.js";

/**
 * What the Matrix view draws and what a press on it means, with no React and no page: the
 * Routes tab hands it live routes, the Salvos tab a salvo, and both get the same marks.
 */

/** A destination row or a source column. */
export interface MatrixEndpoint {
  readonly address: number;
  readonly label: string | null;
  /**
   * A destination's lock as the router says it (Quartz: "Unlocked", "Locked", "Owned · panel 2"),
   * shown after its name. Absent where the router says nothing of locks.
   */
  readonly lock?: string;
}

/** One of the router's levels, by the name the page shows for it. */
export interface MatrixLevel {
  readonly level: number;
  readonly name: string;
}

/** The source on each level of one destination; undefined or null where none is known. */
export interface MatrixLevelRoutes {
  get(level: number): number | null | undefined;
}

/**
 * The routes the sheet draws, by destination. A `ReadonlyMap<number, MatrixLevelRoutes>` fits, and
 * so does `{ get: (destination) => state.destinations.get(destination)?.routes }`.
 */
export interface MatrixRouteTable {
  get(destination: number): MatrixLevelRoutes | undefined;
}

/** A route that failed, by `routeCellKey(destination, level)`. */
export interface MatrixFailure {
  readonly source: number;
  readonly reason: string;
}

/**
 * - `full`: the source is on every ticked level (live routes) or the salvo holds it there.
 * - `half`: the same on some ticked levels.
 * - `staged`: a press put it here and it waits for Take.
 * - `sending`: it is on its way to the router.
 * - `ring`: on air now, and a staged route (or Recall) will replace it.
 * - `failed`: the router refused it.
 */
export type MatrixMark =
  | "full"
  | "half"
  | "staged"
  | "sending"
  | "ring"
  | "failed";

/** What the sheet shows: live routes, or a salvo against what is on air now. */
export type MatrixSubject = "routes" | "salvo";

export interface MatrixCellInput {
  readonly destination: number;
  readonly source: number;
  /** The ticked levels, in order. */
  readonly levels: readonly number[];
  /** Live routes, or the salvo's routes when the subject is a salvo. */
  readonly routes: MatrixRouteTable;
  /** A salvo only: what is on air now. */
  readonly onAir?: MatrixRouteTable | undefined;
  readonly staged: ReadonlyMap<string, RouteCellOverlay>;
  readonly failed: ReadonlyMap<string, MatrixFailure>;
}

/** The one mark a crosspoint shows, or null for none. Failed wins, then staged, ring, full, half. */
export function matrixMark(input: MatrixCellInput): MatrixMark | null {
  const { destination, source, levels, routes, onAir, staged, failed } =
    input;
  if (levels.length === 0) return null;
  const held = routes.get(destination);
  const live = onAir === undefined ? held : onAir.get(destination);
  let holds = 0;
  let stagedHere: MatrixMark | null = null;
  let leaving = false;
  let failedHere = false;
  for (const level of levels) {
    const key = routeCellKey(destination, level);
    const failure = failed.get(key);
    const overlay = staged.get(key);
    if (failure?.source === source) failedHere = true;
    if (overlay?.source === source)
      stagedHere =
        overlay.phase === "staged" || stagedHere === "staged"
          ? "staged"
          : "sending";
    const heldSource = held?.get(level) ?? null;
    if (heldSource === source) holds += 1;
    const liveSource = live?.get(level) ?? null;
    if (liveSource !== source) continue;
    if (onAir !== undefined) {
      // A salvo replaces what is on air on the levels it holds.
      if (heldSource !== null && heldSource !== source) leaving = true;
    } else {
      const replacing = overlay ?? failure;
      if (replacing !== undefined && replacing.source !== source)
        leaving = true;
    }
  }
  if (failedHere) return "failed";
  if (stagedHere !== null) return stagedHere;
  if (leaving) return "ring";
  if (holds === levels.length) return "full";
  return holds > 0 ? "half" : null;
}

/** What a press on one crosspoint asks for. */
export interface MatrixPress {
  readonly destination: number;
  readonly source: number;
  /**
   * - `stage`: route the source on the ticked levels (at once, with Automatic Take on).
   * - `unstage`: a second press on a staged or failed mark takes it back.
   * - `none`: the source is already on every ticked level and nothing is staged: no change.
   */
  readonly action: "stage" | "unstage" | "none";
  /** The levels the press changes: the ticked ones to stage, the staged ones to take back. */
  readonly levels: readonly number[];
  /** The same as changes for `changeStagedRoutes`; empty for `none`. */
  readonly changes: readonly StagedRouteChange[];
}

/**
 * A press on a crosspoint. It stages that source to that destination on the ticked levels; a
 * press on a staged (or failed) mark takes back the levels staged from that source. A level
 * already on that source is not staged again (`changeStagedRoutes` leaves it too).
 */
export function matrixPress(
  input: Omit<MatrixCellInput, "onAir">,
): MatrixPress {
  const { destination, source, levels, routes, staged, failed } = input;
  const back = levels.filter((level) => {
    const key = routeCellKey(destination, level);
    return (
      staged.get(key)?.source === source || failed.get(key)?.source === source
    );
  });
  if (back.length > 0)
    return Object.freeze({
      destination,
      source,
      action: "unstage",
      levels: Object.freeze(back),
      changes: Object.freeze([
        Object.freeze({ destination, levels: Object.freeze(back), source: null }),
      ]),
    });
  const held = routes.get(destination);
  const change = levels.filter(
    (level) =>
      (held?.get(level) ?? null) !== source ||
      staged.has(routeCellKey(destination, level)),
  );
  if (change.length === 0)
    return Object.freeze({
      destination,
      source,
      action: "none",
      levels: Object.freeze([]),
      changes: Object.freeze([]),
    });
  return Object.freeze({
    destination,
    source,
    action: "stage",
    levels: Object.freeze(change),
    changes: Object.freeze([
      Object.freeze({ destination, levels: Object.freeze(change), source }),
    ]),
  });
}

/** What the toolbar's readout says of the crosspoint under the pointer or the keyboard. */
export function crosspointReadout({
  destination,
  source,
  mark,
  subject,
}: {
  readonly destination: MatrixEndpoint;
  readonly source: MatrixEndpoint;
  readonly mark: MatrixMark | null;
  readonly subject: MatrixSubject;
}): string {
  const route = `${endpointName(source)} → ${endpointName(destination)}`;
  const state =
    mark === null
      ? null
      : subject === "salvo"
        ? {
            full: "in salvo",
            half: "in salvo on some levels",
            ring: "on air, replaced on Recall",
            staged: "staged",
            sending: "sending",
            failed: "failed",
          }[mark]
        : {
            full: "on air",
            half: "on air on some levels",
            ring: "leaving",
            staged: "staged",
            sending: "sending",
            failed: "failed",
          }[mark];
  return state === null ? route : `${route} · ${state}`;
}

/** A source's or destination's name, or its number when it has none. */
export function endpointName({ address, label }: MatrixEndpoint): string {
  const trimmed = label?.trim() ?? "";
  return trimmed === "" ? String(address) : trimmed;
}

/** Until level names are Hubble's (router-names-levels), a level is called L1, L2. */
export function defaultLevelName(level: number): string {
  return `L${String(level)}`;
}

/**
 * The ticked levels in words for the Levels button and the last line: "All", "None",
 * "Video, Audio 1–2". Runs of names that differ only by a following number are joined.
 */
export function levelsSummary(
  ticked: readonly number[],
  levels: readonly MatrixLevel[],
): string {
  const chosen = new Set(ticked);
  const picked = levels.filter(({ level }) => chosen.has(level));
  if (picked.length === 0) return "None";
  if (picked.length === levels.length) return "All";
  const parts: string[] = [];
  let run: { prefix: string; first: number; last: number } | null = null;
  const close = (): void => {
    if (run === null) return;
    parts.push(
      run.first === run.last
        ? `${run.prefix}${String(run.first)}`
        : `${run.prefix}${String(run.first)}–${String(run.last)}`,
    );
    run = null;
  };
  for (const { name } of picked) {
    const match = /^(.*?)(\d+)$/u.exec(name);
    if (match === null) {
      close();
      parts.push(name);
      continue;
    }
    const prefix = match[1] ?? "";
    const number = Number(match[2]);
    if (run !== null && run.prefix === prefix && run.last + 1 === number) {
      run.last = number;
      continue;
    }
    close();
    run = { prefix, first: number, last: number };
  }
  close();
  return parts.join(", ");
}

/** Ticks or unticks one level, keeping the router's order. */
export function toggleLevel(
  ticked: readonly number[],
  level: number,
  on: boolean,
  levels: readonly MatrixLevel[],
): readonly number[] {
  const chosen = new Set(ticked);
  if (on) chosen.add(level);
  else chosen.delete(level);
  return levels.map((entry) => entry.level).filter((each) => chosen.has(each));
}

/** Destinations that match the search, and with Fed only, those fed by the armed source. */
export function matrixRowsMatching(
  destinations: readonly MatrixEndpoint[],
  {
    search,
    fedBy,
    routes,
    levels,
  }: {
    readonly search: string | null;
    /** Fed only, with an armed source: keep the destinations it feeds on any ticked level. */
    readonly fedBy: number | null;
    readonly routes: MatrixRouteTable;
    readonly levels: readonly number[];
  },
): readonly MatrixEndpoint[] {
  if (search === null && fedBy === null) return destinations;
  return destinations.filter(({ address, label }) => {
    if (search !== null && !resourceMatchesSearch(address, label, search))
      return false;
    if (fedBy === null) return true;
    const held = routes.get(address);
    return levels.some((level) => (held?.get(level) ?? null) === fedBy);
  });
}

/** Sources that match the search, by number or name as everywhere on the page. */
export function matrixColumnsMatching(
  sources: readonly MatrixEndpoint[],
  search: string | null,
): readonly MatrixEndpoint[] {
  return search === null
    ? sources
    : sources.filter(({ address, label }) =>
        resourceMatchesSearch(address, label, search),
      );
}

/** The search as typed, or null when it holds nothing but spaces. */
export function searchText(typed: string): string | null {
  const trimmed = typed.trim();
  return trimmed === "" ? null : trimmed;
}

/** The slice of rows or columns to draw: what is in view, and `overscan` more each side. */
export function matrixWindow({
  offset,
  extent,
  size,
  count,
  overscan,
}: {
  /** Scrolled past, in laid-out pixels. */
  readonly offset: number;
  /** The view's length, in laid-out pixels. */
  readonly extent: number;
  /** One row's or column's length, in laid-out pixels. */
  readonly size: number;
  readonly count: number;
  readonly overscan: number;
}): { readonly start: number; readonly end: number } {
  if (count === 0 || size <= 0) return { start: 0, end: 0 };
  const first = Math.max(0, Math.floor(offset / size));
  const shown = Math.max(1, Math.ceil(extent / size) + 1);
  return {
    start: Math.max(0, Math.min(count, first - overscan)),
    end: Math.min(count, first + shown + overscan),
  };
}

/** A cell's address on the sheet, as the kit's controls know it. */
export function matrixRowId(destination: number): string {
  return `d${String(destination)}`;
}

export function matrixColumnId(source: number): string {
  return `s${String(source)}`;
}

export function matrixAddressOf(
  rowId: string,
  columnId: string,
): { readonly destination: number; readonly source: number } | null {
  if (!rowId.startsWith("d") || !columnId.startsWith("s")) return null;
  const destination = Number(rowId.slice(1));
  const source = Number(columnId.slice(1));
  return Number.isInteger(destination) && Number.isInteger(source)
    ? { destination, source }
    : null;
}
