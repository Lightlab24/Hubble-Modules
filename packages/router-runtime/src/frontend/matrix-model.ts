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

/**
 * The one mark a crosspoint shows, or null for none. Failed wins, then staged, ring, full, half.
 * `levels` are the levels whose routes the marks show; `stagedLevels` (default `levels`) are
 * the levels whose staged and failed routes show, so a route staged on a level the marks leave
 * out is still seen (View routes apart from Levels to change).
 */
export function matrixMark(
  input: MatrixCellInput & { readonly stagedLevels?: readonly number[] },
): MatrixMark | null {
  const { destination, source, levels, routes, onAir, staged, failed } =
    input;
  const stagedLevels = input.stagedLevels ?? levels;
  let stagedHere: MatrixMark | null = null;
  let failedHere = false;
  for (const level of stagedLevels) {
    const key = routeCellKey(destination, level);
    if (failed.get(key)?.source === source) failedHere = true;
    const overlay = staged.get(key);
    if (overlay?.source === source)
      stagedHere =
        overlay.phase === "staged" || stagedHere === "staged"
          ? "staged"
          : "sending";
  }
  if (failedHere) return "failed";
  if (stagedHere !== null) return stagedHere;
  if (levels.length === 0) return null;
  const held = routes.get(destination);
  const live = onAir === undefined ? held : onAir.get(destination);
  let holds = 0;
  let leaving = false;
  for (const level of levels) {
    const key = routeCellKey(destination, level);
    const failure = failed.get(key);
    const overlay = staged.get(key);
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
  /**
   * Routes staged from another source that this press would replace, by destination: the page
   * asks "Replace the staged route?" first. Empty when it replaces none, as for `unstage`.
   */
  readonly replaces: readonly MatrixReplacedRoute[];
}

/** A staged route a press would replace: its destination, source and the levels it loses. */
export interface MatrixReplacedRoute {
  readonly destination: number;
  readonly source: number;
  readonly levels: readonly number[];
}

const NOTHING_REPLACED: readonly MatrixReplacedRoute[] = Object.freeze([]);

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
      replaces: NOTHING_REPLACED,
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
      replaces: NOTHING_REPLACED,
    });
  // Staged routes from other sources on the levels this press changes, by source.
  const replacedLevels = new Map<number, number[]>();
  for (const level of change) {
    const overlay = staged.get(routeCellKey(destination, level));
    if (overlay === undefined || overlay.phase !== "staged") continue;
    if (overlay.source === source) continue;
    const list = replacedLevels.get(overlay.source) ?? [];
    list.push(level);
    replacedLevels.set(overlay.source, list);
  }
  return Object.freeze({
    destination,
    source,
    action: "stage",
    levels: Object.freeze(change),
    changes: Object.freeze([
      Object.freeze({ destination, levels: Object.freeze(change), source }),
    ]),
    replaces:
      replacedLevels.size === 0
        ? NOTHING_REPLACED
        : Object.freeze(
            [...replacedLevels].map(([from, levels]) =>
              Object.freeze({
                destination,
                source: from,
                levels: Object.freeze(levels),
              }),
            ),
          ),
  });
}

/**
 * A crosspoint a drag crossed (the sheet's `{ drag: true }` press). It stages as a press does,
 * replacing a route staged from another source, and never takes back: a crosspoint already
 * staged from this source, or failed from it, is left as it is, so a drag back over its own marks
 * changes nothing.
 */
export function matrixDragPress(input: Omit<MatrixCellInput, "onAir">): MatrixPress {
  const press = matrixPress(input);
  if (press.action === "stage") return press;
  return Object.freeze({
    destination: input.destination,
    source: input.source,
    action: "none",
    levels: Object.freeze([]),
    changes: Object.freeze([]),
    replaces: NOTHING_REPLACED,
  });
}

/**
 * One source pressed for several destinations at once: a selection in one source column, then
 * Space or Enter. Each destination is staged as a press on it would stage it, with three
 * differences, as the Patch lists did with a range: a destination already staged from this
 * source keeps it (a range never takes back), one staged from another source keeps that route
 * (nothing is replaced without asking), and one already on this source is left alone. `pressed`
 * is the crosspoint the keyboard is on; the press reports it as its destination.
 */
export function matrixRangePress(
  input: Omit<MatrixCellInput, "onAir" | "destination"> & {
    readonly destinations: readonly number[];
    readonly pressed: number;
  },
): MatrixPress {
  const { destinations, pressed, source, levels, routes, staged, failed } =
    input;
  const changes: StagedRouteChange[] = [];
  const changed = new Set<number>();
  for (const destination of new Set(destinations)) {
    const one = matrixPress({
      destination,
      source,
      levels,
      routes,
      staged,
      failed,
    });
    if (one.action !== "stage" || one.replaces.length > 0) continue;
    // A level already staged from this source needs nothing more.
    const fresh = one.levels.filter(
      (level) => staged.get(routeCellKey(destination, level))?.source !== source,
    );
    if (fresh.length === 0) continue;
    fresh.forEach((level) => changed.add(level));
    changes.push(
      Object.freeze({ destination, levels: Object.freeze(fresh), source }),
    );
  }
  return Object.freeze({
    destination: pressed,
    source,
    action: changes.length === 0 ? "none" : "stage",
    levels: Object.freeze(levels.filter((level) => changed.has(level))),
    changes: Object.freeze(changes),
    replaces: NOTHING_REPLACED,
  });
}

/**
 * Words for "Replace the staged route to …?": what becomes what, and on which levels where the
 * router has several. "CAM 3 becomes PGM." / "CAM 3 and CAM 4 become PGM on Video, Audio 1–2."
 */
export function replacedRouteWords({
  replaces,
  source,
  sourceName,
  levels,
}: {
  readonly replaces: readonly MatrixReplacedRoute[];
  readonly source: number;
  readonly sourceName: (address: number) => string;
  /** The router's levels by name; one level says no levels. */
  readonly levels: readonly MatrixLevel[];
}): string {
  const from = [...new Set(replaces.map((route) => route.source))].map(
    sourceName,
  );
  const names =
    from.length <= 1
      ? (from[0] ?? "")
      : `${from.slice(0, -1).join(", ")} and ${from.at(-1) ?? ""}`;
  const verb = from.length > 1 ? "become" : "becomes";
  if (levels.length < 2) return `${names} ${verb} ${sourceName(source)}.`;
  const lost = [...new Set(replaces.flatMap((route) => route.levels))];
  const order = levels.filter(({ level }) => lost.includes(level));
  return `${names} ${verb} ${sourceName(source)} on ${levelsSummary(
    order.map(({ level }) => level),
    levels,
    { all: "every level" },
  )}.`;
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
  words: { readonly all?: string } = {},
): string {
  const chosen = new Set(ticked);
  const picked = levels.filter(({ level }) => chosen.has(level));
  if (picked.length === 0) return "None";
  if (picked.length === levels.length) return words.all ?? "All";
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

/**
 * A Shift-press on one level: that level alone. On the level that is already the only one ticked,
 * the other way round: every level but it.
 */
export function soloLevel(
  ticked: readonly number[],
  level: number,
  levels: readonly MatrixLevel[],
): readonly number[] {
  const alone = ticked.length === 1 && ticked[0] === level;
  return levels
    .map((entry) => entry.level)
    .filter((each) => (each === level) !== alone);
}

/**
 * A drag down the levels: every level from the one the press went down on (`from`) to the one
 * under the pointer (`to`) ticked or unticked as the first one was, and every other level as it
 * was when the press went down (`base`), so dragging back gives the levels passed back.
 */
export function paintLevels(
  base: readonly number[],
  from: number,
  to: number,
  on: boolean,
  levels: readonly MatrixLevel[],
): readonly number[] {
  const order = levels.map((entry) => entry.level);
  const start = order.indexOf(from);
  const end = order.indexOf(to);
  if (start < 0 || end < 0) return base;
  const first = Math.min(start, end);
  const last = Math.max(start, end);
  const chosen = new Set(base);
  return order.filter((each, index) =>
    index >= first && index <= last ? on : chosen.has(each),
  );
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

/**
 * The window to draw given the one drawn before: the one before, while it differs from the new
 * one by no more than half the overscan at each end, so it still covers the view with rows to
 * spare. A view a few pixels shorter once its scrollbar shows, or scrolled by a row, then adds
 * and removes no cells: on Hubble's sheet a row or a column that comes or goes restyles every
 * crosspoint drawn.
 */
export function keptMatrixWindow(
  previous: { readonly start: number; readonly end: number } | null,
  next: { readonly start: number; readonly end: number },
  count: number,
  overscan: number,
): { readonly start: number; readonly end: number } {
  const slack = Math.floor(overscan / 2);
  if (
    previous === null ||
    previous.end > count ||
    previous.end <= previous.start ||
    Math.abs(previous.start - next.start) > slack ||
    Math.abs(previous.end - next.end) > slack ||
    // The first and the last are drawn as soon as the window reaches them.
    (next.start === 0 && previous.start !== 0) ||
    (next.end === count && previous.end !== count)
  )
    return next;
  return previous;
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

/**
 * Which levels' routes the marks show ("View routes"): the levels a press changes (the default,
 * so the page opens as approved), every level, or one level.
 */
export type MatrixRoutesShown = "ticked" | "all" | number;

/** The levels the marks show for a View routes choice; a level the router lost reads as ticked. */
export function matrixShownLevels(
  shown: MatrixRoutesShown,
  ticked: readonly number[],
  levels: readonly MatrixLevel[],
): readonly number[] {
  if (shown === "all") return levels.map(({ level }) => level);
  if (typeof shown === "number" && levels.some(({ level }) => level === shown))
    return [shown];
  return ticked;
}
