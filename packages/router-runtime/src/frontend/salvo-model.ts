/**
 * What the Salvos tab works out from a salvo and the routes on air now, kept apart from the view
 * so it can be tested on its own: what Recall changes on each destination, the last line's
 * count, a Matrix press, "Set from on air", and a failed Recall in its cells.
 */
import type { SalvoRecallFailure } from "../salvo-recall.js";
import { MAX_SALVO_NAME_LENGTH, type Salvo, type SalvoEdit, type SalvoRow } from "../salvos.js";
import type { MatrixFailure, MatrixRouteTable } from "./matrix-model.js";
import { levelName, routeCellKey } from "./routes-sheet-model.js";

/**
 * A level's heading on the Salvos tab, as on Routes: Hubble's own name for it (Names), else L1, L2.
 * Draw with `useLevelNames()` so every heading on this tab follows a rename.
 */
export function salvoLevelName(level: number): string {
  return levelName(level);
}

/** The source on air now on one level, or null/undefined where none is known. */
export type OnAir = (destination: number, level: number) => number | null | undefined;

/**
 * What Recall does to one destination of the salvo: "changes" when a level it holds has another
 * source on air, "no-change" when every one is on air already, "locked" when the router keeps the
 * destination locked (Recall leaves it). Null for a row that routes nothing.
 */
export type OnRecall = "changes" | "no-change" | "locked";

export function onRecall(
  row: SalvoRow | undefined,
  live: OnAir,
  locked: ReadonlySet<number>,
): OnRecall | null {
  if (row === undefined || row.destination === null || row.routes.length === 0) return null;
  if (locked.has(row.destination)) return "locked";
  return row.routes.every(
    ({ level, source }) => live(row.destination!, level) === source,
  )
    ? "no-change"
    : "changes";
}

/** The On Recall column's words. A locked destination says what it stays on, when known. */
export function onRecallWords(
  status: OnRecall | null,
  stays: string | null,
): string {
  if (status === "changes") return "Changes";
  if (status === "no-change") return "No change";
  if (status === "locked")
    return stays === null ? "Locked on the router" : `Locked on the router · stays ${stays}`;
  return "";
}

export interface SalvoRecallCount {
  /** Destinations the salvo routes something to. */
  readonly total: number;
  /** Of those, the ones Recall changes. */
  readonly changes: number;
  /** Of those, the ones the router has locked, which Recall leaves. */
  readonly locked: number;
}

export function salvoRecallCount(
  salvo: Salvo,
  live: OnAir,
  locked: ReadonlySet<number>,
): SalvoRecallCount {
  let total = 0;
  let changes = 0;
  let lockedCount = 0;
  for (const row of salvo.rows) {
    const status = onRecall(row, live, locked);
    if (status === null) continue;
    total++;
    if (status === "changes") changes++;
    if (status === "locked") lockedCount++;
  }
  return { total, changes, locked: lockedCount };
}

/**
 * The last line before Recall: the router by name, the salvo, and what Recall changes.
 * "Truck A · Show open changes 5 of 12 destinations · 1 locked".
 */
export function recallLine(input: {
  readonly routerName: string | null;
  readonly salvoName: string;
  readonly count: SalvoRecallCount;
}): string {
  const { routerName, salvoName, count } = input;
  const router = routerName === null || routerName.trim() === "" ? "" : `${routerName.trim()} · `;
  if (count.total === 0) return `${router}${salvoName} has no routes yet`;
  const locked = count.locked === 0 ? "" : ` · ${String(count.locked)} locked`;
  if (count.changes === 0) return `${router}${salvoName} is on the router now${locked}`;
  const of = `${String(count.total)} ${count.total === 1 ? "destination" : "destinations"}`;
  return `${router}${salvoName} changes ${String(count.changes)} of ${of}${locked}`;
}

/** How many destinations a salvo routes to, as the list and the toolbar say it: "12 routes". */
export function salvoRoutesWords(salvo: Salvo): string {
  const routed = salvo.rows.filter(
    ({ destination, routes }) => destination !== null && routes.length > 0,
  ).length;
  if (routed > 0) return `${String(routed)} ${routed === 1 ? "route" : "routes"}`;
  if (salvo.rows.length === 0) return "Empty";
  return `${String(salvo.rows.length)} ${salvo.rows.length === 1 ? "row" : "rows"} set up`;
}

/** A salvo's routes for the Matrix view: the source per destination and level. */
export function salvoRouteTable(salvo: Salvo | null): MatrixRouteTable {
  const table = new Map<number, Map<number, number>>();
  for (const row of salvo?.rows ?? []) {
    if (row.destination === null) continue;
    table.set(row.destination, new Map(row.routes.map(({ level, source }) => [level, source])));
  }
  return table;
}

/**
 * A press on a crosspoint of a salvo, on the ticked levels: the source goes into the salvo there,
 * or, when the salvo holds it on every ticked level already, comes back out (and a destination
 * left with nothing leaves the salvo). Saved data only; nothing reaches the router.
 */
export function salvoMatrixEdits(input: {
  readonly salvo: Salvo;
  readonly destination: number;
  readonly source: number;
  readonly levels: readonly number[];
  readonly newRowId: string;
}): readonly SalvoEdit[] {
  const { salvo, destination, source, levels, newRowId } = input;
  if (levels.length === 0) return [];
  const row = salvo.rows.find((item) => item.destination === destination);
  const holds = (level: number) =>
    row?.routes.find((route) => route.level === level)?.source === source;
  if (row !== undefined && levels.every(holds)) {
    const leavesNothing = row.routes.every(({ level }) => levels.includes(level));
    return [
      leavesNothing
        ? { type: "remove-destination", salvoId: salvo.id, destination }
        : {
            type: "set-sources",
            salvoId: salvo.id,
            changes: [{ target: { rowId: row.id }, levels: [...levels], source: null }],
          },
    ];
  }
  return [
    {
      type: "set-sources",
      salvoId: salvo.id,
      changes: [{ target: { destination, newRowId }, levels: [...levels], source }],
    },
  ];
}

/**
 * "Set from on air": every level the salvo holds takes the source on air there now. A level with
 * nothing known on air is left as it is. `undo` puts back what was there.
 */
export function setFromOnAirEdits(
  salvo: Salvo,
  live: OnAir,
): { readonly edits: readonly SalvoEdit[]; readonly undo: readonly SalvoEdit[]; readonly destinations: number } {
  type Change = Extract<SalvoEdit, { type: "set-sources" }>["changes"][number];
  const changes: Change[] = [];
  const undo: Change[] = [];
  let destinations = 0;
  for (const row of salvo.rows) {
    if (row.destination === null) continue;
    const next = new Map<number, number[]>();
    const back = new Map<number, number[]>();
    for (const { level, source } of row.routes) {
      const now = live(row.destination, level);
      if (typeof now !== "number" || now === source) continue;
      next.set(now, [...(next.get(now) ?? []), level]);
      back.set(source, [...(back.get(source) ?? []), level]);
    }
    if (next.size === 0) continue;
    destinations++;
    for (const [source, levels] of next)
      changes.push({ target: { rowId: row.id }, levels, source });
    for (const [source, levels] of back)
      undo.push({ target: { rowId: row.id }, levels, source });
  }
  if (changes.length === 0) return { edits: [], undo: [], destinations: 0 };
  return {
    edits: [{ type: "set-sources", salvoId: salvo.id, changes }],
    undo: [{ type: "set-sources", salvoId: salvo.id, changes: undo }],
    destinations,
  };
}

/** A failed Recall in its cells: the failed source and why, by destination and level. */
export function recallFailureCells(
  failed: readonly SalvoRecallFailure[],
): ReadonlyMap<string, MatrixFailure> {
  const cells = new Map<string, MatrixFailure>();
  for (const { destination, source, levels, reason } of failed)
    for (const level of levels)
      cells.set(routeCellKey(destination, level), { source, reason: sentenceCase(reason) });
  return cells;
}

/** "the router refused it" → "The router refused it". */
export function sentenceCase(text: string): string {
  return text.length === 0 ? text : text[0]!.toLocaleUpperCase("en-US") + text.slice(1);
}

/**
 * A copy of a salvo, put straight after it: every row with a new identity, and the first free
 * "<name> copy", "<name> copy 2", cut to fit a salvo name.
 */
export function duplicateSalvoEdit(
  salvos: readonly Salvo[],
  salvo: Salvo,
  newId: () => string,
): Extract<SalvoEdit, { type: "restore-salvo" }> {
  const used = new Set(salvos.map(({ name }) => name.trim().toLocaleLowerCase("en-US")));
  let name = "";
  for (let index = 1; ; index++) {
    const tail = index === 1 ? " copy" : ` copy ${String(index)}`;
    name = `${salvo.name.slice(0, MAX_SALVO_NAME_LENGTH - tail.length).trimEnd()}${tail}`;
    if (!used.has(name.toLocaleLowerCase("en-US"))) break;
  }
  return {
    type: "restore-salvo",
    salvo: {
      id: newId(),
      name,
      rows: salvo.rows.map((row) => ({
        id: newId(),
        destination: row.destination,
        routes: row.routes.map((route) => ({ ...route })),
      })),
    },
    index: Math.max(0, salvos.findIndex(({ id }) => id === salvo.id) + 1),
  };
}
