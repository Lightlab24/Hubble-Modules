import { mountSwitch, showToast, type MountedControl, type ToastHandle } from "@hubble/module-sdk/controls";
import {
  createSpreadsheetContextMenu,
  mountSpreadsheetColumnGroup,
  mountSpreadsheetControls,
  mountSpreadsheetViewport,
  SPREADSHEET_LANE_ATTRIBUTES,
  spreadsheetLaneCell,
  type SpreadsheetAddress,
  type SpreadsheetCell,
  type SpreadsheetColumn,
  type SpreadsheetColumnGroup,
  type SpreadsheetControlsOptions,
  type SpreadsheetEdit,
  type SpreadsheetEditBatch,
  type SpreadsheetHistoryChange,
  type SheetEditEnd,
} from "@hubble/module-sdk/spreadsheet-controls";
import type { RoutingLive, RoutingRow, RoutingSave, RoutingSnapshot } from "./routing.js";
import { applyRoutingChange, noRoutingChange, routingChange, type RoutingChange } from "./changes.js";
import { NEEDED, unsetReason } from "./routing-blank.js";

/** The routing engine's on-air lamps, as the operator reads them. */
const INDICATORS = [
  { value: "default", label: "Default" },
  { value: "flag1", label: "Tally 1" },
  { value: "flag2", label: "Tally 2" },
  { value: "flag3", label: "Tally 3" },
  { value: "flag4", label: "Tally 4" },
  { value: "left", label: "Left" },
  { value: "text", label: "Text" },
  { value: "right", label: "Right" },
] as const;
type Indicator = (typeof INDICATORS)[number]["value"];
/** The lamps by name, for the reason a wrong one is refused: "Default, Tally 1, … or Right". */
const INDICATOR_NAMES = `${INDICATORS.slice(0, -1)
  .map((item) => item.label)
  .join(", ")} or ${INDICATORS.at(-1)!.label}`;
type Numeric = "address" | "destination" | "source" | "level" | "screen";
const NUMBERS: Record<Numeric, { min: number; max: number; label: string }> = {
  address: { min: 0, max: 65534, label: "Address" },
  destination: { min: 1, max: 65536, label: "Output" },
  source: { min: 1, max: 65536, label: "Source" },
  level: { min: 1, max: 256, label: "Level" },
  screen: { min: 0, max: 65534, label: "Screen" },
};
interface Column extends SpreadsheetColumn {
  readonly width: number;
  readonly numeric?: boolean;
  /** The group the column belongs to: one of GROUPS. */
  readonly group: string;
}
/**
 * The sheet's columns in four groups of one thing, a camera's row. Where Hubble draws lanes they
 * are one lane: the first group names the row, and the others are joined to it with a divider.
 */
const GROUPS = [
  { id: "camera", label: "Camera" },
  { id: "route", label: "Route when on air" },
  { id: "lamp", label: "Lamp" },
  { id: "result", label: "Result" },
] as const;
// Widths that fit every column, Router shows included, on a 1252-point page: each header in
// full, "Unknown" under Tally, "Ross Ultrix OGP", "Sent · source 134 → output 12" and
// "✗ Not routed · shows source 134".
const COLUMNS: readonly Column[] = [
  { id: "name", label: "Camera", width: 104, fill: "series", group: "camera" },
  { id: "enabled", label: "Enabled", width: 64, group: "camera" },
  { id: "address", label: "Address", width: 72, fill: "series", numeric: true, group: "camera" },
  { id: "program", label: "Tally", width: 80, group: "camera" },
  { id: "router", label: "Router", width: 120, group: "route" },
  { id: "destination", label: "Output", width: 66, numeric: true, group: "route" },
  { id: "source", label: "Source", width: 66, fill: "series", numeric: true, group: "route" },
  { id: "level", label: "Level", width: 52, numeric: true, group: "route" },
  { id: "screen", label: "Screen", width: 66, numeric: true, group: "lamp" },
  { id: "indicator", label: "On-air lamp", width: 96, group: "lamp" },
  { id: "status", label: "Routing status", width: 196, group: "result" },
  // What the router itself reports on the camera's output: the route was made, or not.
  { id: "confirm", label: "Router shows", width: 224, group: "result" },
];
const READ_ONLY = new Set(["program", "status", "confirm"]);
const ROW_NUMBER_WIDTH = 44;
const LANE = SPREADSHEET_LANE_ATTRIBUTES;
/** Where each column is in its group, in the words Hubble draws a lane from. */
const LANE_PLACES = new Map(
  GROUPS.flatMap((group, index) => {
    const columns = COLUMNS.filter((column) => column.group === group.id);
    const joined = index > 0;
    const joinedAfter = index < GROUPS.length - 1;
    return columns.map(
      (column, at) => [column.id, spreadsheetLaneCell({ column: at, columns: columns.length, joined, joinedAfter })] as const,
    );
  }),
);
/** What Router shows says with a colour, as the tone of the dot Hubble draws before its words. */
const ROUTER_TONES = { ok: "healthy", wait: "attention", bad: "failure" } as const;
/** Router shows without its own tick or cross, which the dot stands in for: the words still fit the column. */
const afterDot = (words: string) => words.replace(/^[✓✗] /u, "");
/** A camera's value in an editable column, as the grid holds it: what Undo compares and puts back. */
const valueOf = (row: RoutingRow, columnId: string): string => {
  switch (columnId) {
    case "name":
      return row.name;
    case "enabled":
      return row.enabled ? "TRUE" : "FALSE";
    case "router":
      return row.router;
    case "indicator":
      return row.indicator ?? "";
    default:
      // A cell left blank holds nothing, and reads as nothing.
      return columnId in NUMBERS ? String(row[columnId as Numeric] ?? "") : "";
  }
};
const EDITABLE = COLUMNS.filter((column) => !READ_ONLY.has(column.id)).map((column) => column.id);

export interface RoutingViewOptions {
  readonly snapshot: RoutingSnapshot;
  readonly live: RoutingLive;
  /** Asks the backend, and again while the module restarts. */
  ask(command: string, value?: unknown): Promise<unknown>;
  failed(message: string): void;
  /**
   * A cell is drawn not valid, with the reason, or none this copy has to speak of is any more ("").
   * It holds a value the sheet refused, or it was just left blank and its camera cannot work
   * without it. The cell says the reason itself, so this is for the page's status line: no toast,
   * since nothing failed.
   */
  refused(message: string): void;
  isDisposed(): boolean;
}

/**
 * The Routing tab: the camera mappings and Follow, merged in from TALLY Switch. Edits show at
 * once and save in order behind; a save the workspace refuses puts back only that edit.
 *
 * The page can be open in several HubDash windows at once. Each copy sends only what it changed,
 * which the backend puts onto what is saved now, and each follows what the others save without a
 * reload. The cell being typed in is never redrawn, moved or taken away while typing goes on.
 *
 * With Hubble's grid undo (module-spreadsheet-history-v1), Command+Z and Shift+Command+Z undo
 * and redo cell edits and added or deleted cameras, one gesture at a time, in this copy. An Undo
 * is saved like any other change, so every copy shows it, but it puts back only what this copy
 * did: a cell or camera another window has changed since is left as it is, and the page says so.
 *
 * Hubble draws the sheet to its own design, and the manifest requires each part:
 * lanes (module-spreadsheet-lanes-v1) make the four column groups one lane with a header each and
 * a strip under the cameras that counts them; cell states (module-spreadsheet-cell-states-v1) draw
 * what the module reports as read-only, Router shows as a dot and its words, a camera with no
 * router as needing attention, and a value the sheet refused as not valid, kept as typed.
 */
export async function mountRoutingView(options: RoutingViewOptions) {
  const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const grid = el<HTMLTableElement>("routing-grid");
  const viewport = el("routing-scroll");
  const body = grid.tBodies[0]!;
  /** The cameras as shown: what is saved, with this copy's changes on their way on top. */
  let rows: RoutingRow[] = structuredClone([...options.snapshot.rows]);
  /** The cameras as saved, as far as this copy knows: its own changes are counted from these. */
  let base: RoutingRow[] = structuredClone(rows);
  let revision = options.snapshot.revision;
  /** The newest revision the backend has said it holds, and how many times it has said one. */
  let announced = options.snapshot.revision;
  let announcements = 0;
  let live: RoutingLive = options.live;
  let following = options.snapshot.following;
  let followPending = 0;
  let saving: Promise<void> | undefined;
  /** Counts this copy's own changes, so a read that crossed one is not taken in over it. */
  let edits = 0;
  /** Cameras saved elsewhere are being read in. */
  let rereading = false;
  /**
   * The value this copy last put in each cell. An Undo or Redo puts a cell back, or takes a camera
   * away, only while it still holds that, so it never undoes a change another window made since.
   */
  const mine = new Map<string, string>();
  /** A change Hubble's undo holds: what `history.forget` takes, and `mine` as it was before it. */
  interface Step {
    readonly owner: object;
    readonly before: readonly (readonly [cell: string, value: string | undefined])[];
  }
  /** Steps whose change is shown here but not saved yet, so a refused save can hand them back. */
  let unsaved: Step[] = [];
  /** Cells an Undo or Redo set, and cameras one took away, not sent yet: they go only over what this copy last read. */
  const stepped = new Set<string>();
  const rowElements = new Map<string, HTMLTableRowElement>();
  const cells = new Map<string, HTMLTableCellElement>();
  const key = (address: SpreadsheetAddress) => `${address.rowId}/${address.columnId}`;
  /** Notes what this copy now holds in cells it changed, and returns what it held there before. */
  const own = (edits: readonly SpreadsheetEdit[]) =>
    edits.map((edit) => {
      const before = [key(edit), mine.get(key(edit))] as const;
      mine.set(key(edit), edit.value);
      return before;
    });
  /** Every editable cell of a camera, as this copy now holds it. */
  const cellsOf = (row: RoutingRow): SpreadsheetEdit[] =>
    EDITABLE.map((columnId) => ({ rowId: row.id, columnId, value: valueOf(row, columnId) }));
  /** A cell another window has changed since this copy last did. */
  const changedElsewhere = (row: RoutingRow, columnId: string) => {
    const left = mine.get(key({ rowId: row.id, columnId }));
    return left !== undefined && left !== valueOf(row, columnId);
  };
  /**
   * What was typed or pasted into a cell and refused, with the reason. The cell keeps showing it,
   * marked not valid, until a value it can take is put there, or Delete or Escape lets it go; the
   * camera keeps the value it had.
   */
  const refused = new Map<string, { readonly value: string; readonly reason: string }>();
  /** The cell this copy last left blank that its camera cannot work without, until it is filled in. */
  let leftBlank: SpreadsheetAddress | undefined;
  /**
   * The status line says the newest refused value's reason while a cell shows one, else why the
   * cell just left blank matters, and lets go of it once neither is so.
   */
  let toldRefused = "";
  const tellRefused = () => {
    const blankRow = leftBlank && rows.find((row) => row.id === leftBlank!.rowId);
    const blank = blankRow && leftBlank ? unsetReason(blankRow, leftBlank.columnId) : "";
    if (!blank) leftBlank = undefined;
    const reason = [...refused.values()].at(-1)?.reason ?? blank;
    if (reason === toldRefused) return;
    toldRefused = reason;
    options.refused(reason);
  };
  const statusOf = (id: string) => live.statuses.find((item) => item.id === id);
  const routerLabel = (id: string) => live.routers.find((router) => router.id === id)?.label;

  /** Scrolled sideways, the row number and the camera's name stay: they say which row the rest belongs to. */
  const FROZEN = "name";
  const freeze = (cell: HTMLElement) => {
    cell.setAttribute("data-hubble-frozen", "edge");
    cell.style.setProperty("--hubble-frozen-left", `${ROW_NUMBER_WIDTH}px`);
  };

  // ----- Head: fixed widths, so nothing moves as values change -----
  const colgroup = grid.querySelector("colgroup")!;
  // The table is exactly as wide as its columns, so they keep these widths (table-layout: fixed)
  // and a long router name is cut rather than pushing Router shows off the page.
  grid.style.width = `${ROW_NUMBER_WIDTH + COLUMNS.reduce((sum, column) => sum + column.width, 0)}px`;
  colgroup.replaceChildren(
    ...[ROW_NUMBER_WIDTH, ...COLUMNS.map((column) => column.width)].map((width) => {
      const col = document.createElement("col");
      col.style.width = `${width}px`;
      return col;
    }),
  );
  const headRow = document.createElement("tr");
  const corner = document.createElement("th");
  corner.scope = "col";
  corner.setAttribute("data-hubble-corner", "");
  corner.setAttribute("data-hubble-frozen", "");
  corner.setAttribute("data-hubble-pinned", "");
  for (const column of COLUMNS) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = column.label;
    th.setAttribute("data-hubble-column-heading", "");
    th.setAttribute("data-hubble-column", column.id);
    th.setAttribute("data-hubble-pinned", "");
    th.style.setProperty("--hubble-sheet-pinned-top", "var(--hubble-lane-header-height)");
    if (column.id === FROZEN) freeze(th);
    th.setAttribute(LANE.cell, LANE_PLACES.get(column.id)!);
    headRow.append(th);
  }
  /** Each group's slots where Hubble draws a lane's header and the strip under it. */
  const laneSlots = new Map<string, { header: HTMLElement; footer: HTMLElement }>();
  const foot = grid.createTFoot();
  // As a lane: a header over each group, the column names under it, and a strip under the cameras.
  grid.setAttribute(LANE.grid, "");
  const laneRow = document.createElement("tr");
  const footRow = foot.insertRow();
  const footCorner = document.createElement("td");
  corner.rowSpan = 2;
  footCorner.setAttribute("data-hubble-frozen", "");
  laneRow.append(corner);
  footRow.append(footCorner);
  GROUPS.forEach((group, index) => {
    const span = COLUMNS.filter((column) => column.group === group.id).length;
    const place = { column: 0, columns: 1, joined: index > 0, joinedAfter: index < GROUPS.length - 1 };
    const head = document.createElement("th");
    const under = document.createElement("td");
    const header = document.createElement("div");
    const footer = document.createElement("div");
    head.scope = "colgroup";
    head.colSpan = under.colSpan = span;
    head.className = "lane-head";
    under.className = "lane-foot";
    head.setAttribute("data-hubble-pinned", "");
    head.setAttribute(LANE.cell, spreadsheetLaneCell({ ...place, top: true }));
    under.setAttribute(LANE.cell, spreadsheetLaneCell({ ...place, bottom: true }));
    head.append(header);
    under.append(footer);
    laneRow.append(head);
    footRow.append(under);
    laneSlots.set(group.id, { header, footer });
  });
  grid.tHead!.replaceChildren(laneRow, headRow);
  /** A group as Hubble draws its lane. Nothing in it collapses, so its header has no collapse box. */
  const laneOf = (group: (typeof GROUPS)[number]): SpreadsheetColumnGroup => {
    const columns = COLUMNS.filter((column) => column.group === group.id);
    const disabled = rows.filter((row) => !row.enabled).length;
    return {
      id: group.id,
      label: group.label,
      columns: columns.map(({ id, label, fill }) => ({ id, label, ...(fill ? { fill } : {}) })),
      expanded: true,
      collapsedColumnIds: columns.map((column) => column.id),
      // Under the group that names the row: how many cameras, and how many of them are switched off.
      ...(group.id === GROUPS[0].id
        ? {
            footer: {
              text: `${rows.length} ${rows.length === 1 ? "camera" : "cameras"}`,
              ...(disabled ? { warning: `${disabled} disabled` } : {}),
            },
          }
        : {}),
    };
  };
  const lanes: { refresh(): void; dispose(): void }[] = [];

  // ----- Cells -----
  /** Why a camera's router needs looking at: none chosen, or one this workspace no longer has. */
  const routerProblem = (row: RoutingRow) =>
    !row.router
      ? "No router chosen, so this camera is not routed"
      : routerLabel(row.router)
        ? ""
        : "This router is not in the workspace, so this camera is not routed";
  /** A cell's value. What it says of its state is for Hubble to draw. */
  const cellOf = (address: SpreadsheetAddress): SpreadsheetCell | null => {
    const row = rows.find((item) => item.id === address.rowId) ?? (ghost?.row.id === address.rowId ? ghost.row : undefined);
    if (!row) return null;
    const bad = refused.get(key(address));
    const invalid = bad ? { invalid: bad.reason } : {};
    // A cell left blank that the camera cannot work without is drawn not valid too, with what the
    // blank costs: nothing was refused, the blank is saved, and the camera waits for it.
    const unsetNow = bad ? "" : unsetReason(row, address.columnId);
    const needs = unsetNow ? { invalid: unsetNow } : {};
    switch (address.columnId) {
      case "name":
        return { value: bad?.value ?? valueOf(row, "name"), ...invalid };
      case "enabled":
        return { value: valueOf(row, "enabled"), kind: "boolean", ...invalid };
      // The tally lamp keeps the switcher's own red, so it is a value the module reports, not a dot.
      case "program":
        return { value: statusOf(row.id)?.program ?? "Unknown", readOnly: true };
      case "status": {
        const value = statusOf(row.id)?.status ?? "";
        // The one routing status that is a failure. The rest say what the tab is waiting for.
        const failed = value.startsWith("Route failed");
        return { value, readOnly: true, ...(failed ? { status: { tone: "failure" as const, text: value } } : {}) };
      }
      case "confirm": {
        const status = statusOf(row.id);
        const value = status?.router ?? "";
        const tone = status ? ROUTER_TONES[status.routerTone as keyof typeof ROUTER_TONES] : undefined;
        // Routed, waiting for the router or not routed: a dot in that tone before the router's words.
        return { value, readOnly: true, ...(tone && value ? { status: { tone, text: afterDot(value) } } : {}) };
      }
      case "router": {
        const problem = bad ? "" : routerProblem(row);
        return {
          value: valueOf(row, "router"),
          choices: live.routers.map((router) => ({ value: router.id, label: router.label })),
          ...(problem ? { attention: problem } : {}),
          ...invalid,
        };
      }
      case "indicator":
        return { value: valueOf(row, "indicator"), choices: INDICATORS, ...invalid, ...needs };
      default:
        return address.columnId in NUMBERS ? { value: bad?.value ?? valueOf(row, address.columnId), ...invalid, ...needs } : null;
    }
  };
  const paint = (address: SpreadsheetAddress) => {
    const cell = cells.get(key(address));
    const row = rows.find((item) => item.id === address.rowId);
    if (!cell || !row) return;
    const field = cellOf(address);
    const value = field?.value ?? "";
    // Hubble draws the circle of a true or false cell in its slot, and a status's dot and words.
    if (address.columnId === "enabled") return;
    // Beside a dot Hubble draws, the words are the status's own. A refused value stays as it was
    // typed; Hubble marks the cell not valid.
    let text = field?.status?.text ?? value;
    if (address.columnId === "router" && !refused.has(key(address)))
      text = row.router ? (routerLabel(row.router) ?? "Router missing") : "Choose a router";
    else if (address.columnId === "indicator")
      text = INDICATORS.find((item) => item.value === row.indicator)?.label ?? row.indicator ?? "";
    // The camera on air wears the switcher's own tally red, as the dot of a tag Hubble draws.
    const lamp = address.columnId === "program" && value === "ON AIR";
    if (lamp) {
      if (cell.firstElementChild?.textContent !== text) {
        const chip = document.createElement("span");
        chip.className = "on-air";
        chip.setAttribute("data-hubble-tag", "");
        chip.dataset.tone = "device";
        chip.style.setProperty("--hubble-tag-swatch", "var(--tally-red)");
        chip.textContent = text;
        cell.replaceChildren(chip);
      }
    } else if (cell.textContent !== text || (address.columnId === "program" && cell.firstElementChild)) cell.textContent = text;
    // The camera the router really has on its output: a bar at the start of its name, which stays in view
    // where the Router shows column can be scrolled away. The words are in that column.
    if (address.columnId === "name") {
      const on = statusOf(row.id)?.onOutput === true;
      const bar = cell.querySelector(":scope > .on-output");
      if (on && !bar) {
        const mark = document.createElement("span");
        mark.className = "on-output";
        mark.setAttribute("data-hubble-own", "The camera the router has on its output: a bar in the name cell, which the kit has no mark for");
        mark.setAttribute("aria-hidden", "true");
        cell.prepend(mark);
      } else if (!on && bar) bar.remove();
    }
  };
  /** The cameras as last drawn, and the editor whose camera went away while it was typed in. */
  let drawnRows: RoutingRow[] = rows;
  /**
   * A camera deleted elsewhere while its cell is typed in here: kept in the sheet until the typing
   * ends (Hubble's onEditEnd). `was` is what the camera held in that cell when it went, so typing
   * that changed nothing is not reported as lost.
   */
  let ghost: { readonly row: RoutingRow; readonly index: number; readonly was: string } | undefined;
  const sheetRows = () => {
    const ids = rows.map((row) => row.id);
    if (ghost && !ids.includes(ghost.row.id)) ids.splice(Math.min(ghost.index, ids.length), 0, ghost.row.id);
    return ids;
  };
  /** The cell Hubble's text editor is open on, as Hubble says. */
  const typingIn = () => {
    const at = controls.editing();
    return at?.by === "text" ? { rowId: at.rowId, columnId: at.columnId } : undefined;
  };
  /** Hubble's editor closed: a camera kept for it goes, and typing that was kept for it is said to be lost. */
  const editEnded = ({ address, text, how }: SheetEditEnd) => {
    if (!ghost || ghost.row.id !== address.rowId) return;
    const { row: camera, was } = ghost;
    ghost = undefined;
    draw();
    if (how === "commit" && text !== was && !rows.some((row) => row.id === address.rowId))
      options.failed(named([camera], [camera.id]));
  };
  const draw = () => {
    const order = rows.map((row) => row.id);
    // A camera deleted in another window while its cell is typed in here stays where it is until
    // the typing ends: then it goes, and the page says what became of what was typed.
    const typed = typingIn();
    const typedIn = typed && !order.includes(typed.rowId) ? rowElements.get(typed.rowId) : undefined;
    const index = typed ? drawnRows.findIndex((row) => row.id === typed.rowId) : -1;
    if (typed && typedIn && !ghost && index >= 0) {
      const camera = drawnRows[index]!;
      // Hubble's sheet still has the row, so its editor stays open on it.
      ghost = { row: camera, index, was: valueOf(camera, typed.columnId) };
    }
    for (const [id, element] of rowElements)
      if (!order.includes(id) && element !== typedIn) {
        element.remove();
        rowElements.delete(id);
        for (const column of COLUMNS) {
          cells.delete(key({ rowId: id, columnId: column.id }));
          refused.delete(key({ rowId: id, columnId: column.id }));
        }
        tellRefused();
      }
    let place = 0;
    order.forEach((id, index) => {
      let element = rowElements.get(id);
      if (!element) {
        element = document.createElement("tr");
        const number = document.createElement("th");
        number.scope = "row";
        number.setAttribute("data-hubble-row-number", "");
        number.setAttribute("data-hubble-frozen", "");
        element.append(number);
        for (const column of COLUMNS) {
          const cell = document.createElement("td");
          cell.dataset.hubbleRow = id;
          cell.dataset.hubbleColumn = column.id;
          cell.setAttribute("role", "gridcell");
          cell.setAttribute("aria-readonly", String(READ_ONLY.has(column.id)));
          if (column.id === FROZEN) freeze(cell);
          if (column.id === "enabled") {
            // The slot Hubble draws the circle in.
            const slot = document.createElement("span");
            slot.setAttribute("data-hubble-boolean", "");
            cell.append(slot);
          }
          cell.setAttribute(LANE.cell, LANE_PLACES.get(column.id)!);
          element.append(cell);
          cells.set(key({ rowId: id, columnId: column.id }), cell);
        }
        rowElements.set(id, element);
      }
      // Rows are placed around the one being typed in, which is never moved.
      if (typedIn && body.children[place] === typedIn) place++;
      if (body.children[place] !== element) body.insertBefore(element, body.children[place] ?? null);
      place++;
      if (element.cells[0]!.textContent !== String(index + 1)) element.cells[0]!.textContent = String(index + 1);
      for (const column of COLUMNS) paint({ rowId: id, columnId: column.id });
    });
    drawnRows = rows;
    el("routing-empty").hidden = rows.length > 0;
    drawToolbar();
    for (const lane of lanes) lane.refresh();
    controls?.refresh();
  };

  // ----- Toolbar: Follow and what it is doing -----
  const drawToolbar = () => {
    const onAir = rows.filter((row) => statusOf(row.id)?.program === "ON AIR" && row.enabled);
    // A camera on air that its router doesn't show is the worst thing here: named first.
    const problem = following && !live.notice ? (live.problem ?? "") : "";
    // The tone of the dot Hubble draws before the words.
    const tone = live.notice ? "attention" : problem ? "failure" : following && onAir.length ? "healthy" : "";
    const status = el("follow-state-text");
    if (tone) status.dataset.tone = tone;
    else delete status.dataset.tone;
    // Written only when they change: this runs on every tally update, and writing the same
    // words again would drop a highlight on them.
    const state = !following
      ? "Not following · nothing is routed"
      : live.notice
        ? `Following · ${live.notice}`
        : problem
          ? `Following · ${problem}`
          : onAir.length
            ? `Following · ${onAir.map((row) => row.name || "Unnamed").join(", ")} on air`
            : "Following · no camera on air";
    if (el("follow-state-text").textContent !== state) el("follow-state-text").textContent = state;
    drawLastRoute();
    const used = [...new Set(rows.map((row) => routerLabel(row.router)).filter(Boolean))];
    const count = `${rows.length} ${rows.length === 1 ? "camera" : "cameras"}${used.length ? ` · ${used.join(", ")}` : ""}`;
    if (el("routing-count").textContent !== count) el("routing-count").textContent = count;
    followControl?.refresh();
  };
  // ----- Under the sheet: the newest route sent, and what the router made of it -----
  const clock = (iso: string) =>
    new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const drawLastRoute = () => {
    const line = document.getElementById("routing-line");
    if (!line) return;
    const sent = live.lastRoute;
    const row = sent ? rows.find((item) => item.id === sent.id) : undefined;
    let text = "";
    if (sent) {
      const status = statusOf(sent.id);
      const shown = status?.router ?? "";
      const onOutput = status?.onOutput === true && row?.source === sent.source;
      const outcome =
        status?.routerTone === "ok" && onOutput
          ? "the router shows it"
          : shown.startsWith("Waiting")
            ? "waiting for the router"
            : shown.startsWith("✗ Not routed · ")
              ? `the router ${shown.slice("✗ Not routed · ".length).replace(/^shows source/u, "still shows source")}`
              : shown
                ? shown.charAt(0).toLowerCase() + shown.slice(1)
                : "";
      text = [
        `${row?.name || "A camera"} went on air ${clock(sent.at)}`,
        `source ${sent.source} sent to output ${sent.destination}`,
        outcome,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    if (line.textContent !== text) line.textContent = text;
    // The newest route takes the place of the footer's own line while this tab shows.
    const status = document.getElementById("status-line");
    if (status) status.hidden = !line.hidden && text !== "";
    if (text && statusOf(sent!.id)?.routerTone === "bad") line.dataset.tone = "failure";
    else delete line.dataset.tone;
  };
  const followControl: MountedControl = await mountSwitch({
    root: el("follow"),
    label: "Follow tally",
    ...({ layout: "inline" } as object),
    getState: () => ({ checked: following }),
    onCheckedChange: (checked) => {
      const before = following;
      following = checked;
      followPending += 1;
      drawToolbar();
      void (options.ask("routing-follow", { mode: checked ? "follow" : "unfollow" }) as Promise<{ following: boolean }>)
        .then((reply) => {
          if (followPending === 1) following = reply.following;
        })
        .catch((error: unknown) => {
          if (followPending === 1) following = before;
          options.failed(error instanceof Error ? error.message : "Follow could not be changed");
        })
        .finally(() => {
          followPending -= 1;
          drawToolbar();
        });
    },
  });

  // ----- Saving: in order, only what changed here, onto what is saved now -----
  const named = (from: readonly RoutingRow[], ids: readonly string[]) =>
    ids.length === 1
      ? `${from.find((row) => row.id === ids[0])?.name || "A camera"} was deleted in another window`
      : `${ids.length} cameras were deleted in another window`;
  /** The cameras as saved now, from the backend, without the live tally. */
  const readSaved = async () => ((await options.ask("saved", { routing: true })) as { routing?: RoutingSnapshot }).routing;
  /** This copy now holds what is saved: shown as it is, unless a change of its own is on its way. */
  const takeSaved = (snapshot: RoutingSnapshot) => {
    base = structuredClone([...snapshot.rows]);
    rows = structuredClone(base);
    revision = snapshot.revision;
    draw();
  };
  /** What an Undo or Redo left as it is, in the operator's words: cells, or a camera it would have taken away. */
  const leftAlone = (items: readonly { readonly id: string; readonly field?: string }[], from: readonly RoutingRow[]) => {
    const [first] = items;
    if (items.length > 1 || !first)
      return `${items.length} ${items.some((item) => !item.field) ? "changes" : "cells"} were changed in another window since, so they were left as they are`;
    const camera = from.find((row) => row.id === first.id)?.name || "An unnamed camera";
    if (!first.field) return `${camera} was changed in another window since, so it was left as it is`;
    const column = COLUMNS.find((item) => item.id === first.field)?.label ?? first.field;
    return `${camera}'s ${column} was changed in another window since, so it was left as it is`;
  };
  /** What an Undo or Redo changed or took away in a change, with each field as this copy last read it. */
  const expectedFor = (change: RoutingChange) => {
    const expected: { id: string; fields: Record<string, unknown> }[] = [];
    const held = (id: string, fields: readonly string[]) => {
      const was = base.find((row) => row.id === id);
      const values: Record<string, unknown> = {};
      for (const field of fields) if (was) values[field] = was[field as keyof RoutingRow];
      if (Object.keys(values).length) expected.push({ id, fields: values });
    };
    for (const { id, fields } of change.changed)
      held(id, Object.keys(fields).filter((field) => stepped.delete(key({ rowId: id, columnId: field }))));
    for (const id of change.removed) if (stepped.delete(id)) held(id, EDITABLE);
    return expected;
  };
  const save = (): Promise<void> => {
    saving ??= (async () => {
      try {
        while (!options.isDisposed()) {
          const change = routingChange(base, rows);
          if (noRoutingChange(change)) {
            // What the steps changed is saved, or came back to what is saved.
            unsaved = [];
            break;
          }
          const sent = rows;
          const carried = unsaved;
          unsaved = [];
          const expected = expectedFor(change);
          try {
            const reply = (await options.ask("routing-save", {
              change: expected.length ? { ...change, expected } : change,
            })) as RoutingSave;
            base = reply.rows;
            revision = reply.revision;
            // A change to a camera that another window deleted is not kept, and says so.
            if (reply.missing.length) options.failed(named(sent, reply.missing));
            // Nor is an Undo of what another window changed a moment ago, before this copy heard.
            else if (reply.kept.length) options.failed(leftAlone(reply.kept, sent));
          } catch (error) {
            if (options.isDisposed()) return;
            // Refused: only this change is put back, and the copy takes what is saved now, so its
            // next change is not refused for the same reason. Undo forgets a change that never held,
            // and keeps an undo or redo that didn't take to try again. What this copy holds in
            // those cells is what it held before, unless it has changed them again since.
            const since = new Set(unsaved.flatMap((step) => step.before.map(([cell]) => cell)));
            for (const step of [...carried].reverse()) {
              controls.history?.forget(step.owner);
              for (const [cell, value] of step.before)
                if (since.has(cell)) continue;
                else if (value === undefined) mine.delete(cell);
                else mine.set(cell, value);
            }
            const fresh = await readSaved().catch(() => undefined);
            if (fresh) {
              base = structuredClone([...fresh.rows]);
              revision = fresh.revision;
            }
            options.failed(error instanceof Error ? error.message : "The camera mappings could not be saved");
          }
          if (options.isDisposed()) return;
          // Changes made here while that one was saving go on top of what is saved now.
          rows = applyRoutingChange(base, routingChange(sent, rows)).rows;
          draw();
        }
      } finally {
        saving = undefined;
      }
      follow();
    })();
    return saving;
  };
  /** The toast that offers Undo for the cameras just deleted, while it shows. */
  let deleted: Promise<ToastHandle | undefined> | undefined;
  /** Shows a change at once and saves it behind. `step` is what Hubble's undo holds for it. */
  const change = (next: RoutingRow[], step?: Step) => {
    // The toast's Undo is the newest step only: any change after the delete takes the toast away.
    void deleted?.then((toast) => toast?.dismiss());
    deleted = undefined;
    rows = next;
    edits += 1;
    if (step) unsaved.push(step);
    draw();
    void save();
  };
  /** Reads in what another window saved. A change of this copy's own, made meanwhile, wins. */
  const follow = () => {
    if (options.isDisposed() || saving || rereading || announced === revision) return;
    rereading = true;
    const at = edits;
    const heard = announcements;
    void readSaved()
      .then((fresh) => {
        // Saving brings back what is saved anyway, this copy's change on top.
        if (!fresh || saving || edits !== at || options.isDisposed()) return;
        takeSaved(fresh);
        // What was read is the newest, unless another revision was announced meanwhile.
        if (announcements === heard) announced = fresh.revision;
        else setTimeout(follow, 50);
      })
      .catch(() => undefined)
      .finally(() => {
        rereading = false;
      });
  };

  // ----- Edits: checked here, shown at once, saved behind -----
  const parse = (row: RoutingRow, edit: SpreadsheetEdit): RoutingRow | string => {
    const raw = edit.value.trim();
    // An empty value leaves the cell blank, in any column: Delete, Backspace, a Cut, an emptied
    // editor and a pasted blank. It is saved as it is. A camera cannot work without some cells
    // (routing-blank.ts), and those are then drawn not valid, but a blank is never refused.
    if (raw === "" && edit.columnId in NEEDED) return { ...row, [edit.columnId]: null };
    switch (edit.columnId) {
      case "name":
        return raw.length > 160 ? "A camera name is at most 160 characters" : { ...row, name: raw };
      case "enabled": {
        const on = /^(true|1|yes|on|✓)$/iu.test(raw);
        const off = /^(false|0|no|off|)$/iu.test(raw);
        return on || off ? { ...row, enabled: on } : "Enabled is on or off";
      }
      case "router": {
        if (raw === "") return { ...row, router: "" };
        const router = live.routers.find(
          (item) => item.id === raw || item.label.toLocaleLowerCase() === raw.toLocaleLowerCase(),
        );
        return router ? { ...row, router: router.id } : `No router here is called ${raw}`;
      }
      case "indicator": {
        const indicator = INDICATORS.find(
          (item) => item.value === raw || item.label.toLocaleLowerCase() === raw.toLocaleLowerCase(),
        );
        return indicator ? { ...row, indicator: indicator.value as Indicator } : `On-air lamp is one of ${INDICATOR_NAMES}`;
      }
      default: {
        const rule = NUMBERS[edit.columnId as Numeric];
        if (!rule) return "That cell can't be changed";
        const number = /^\d+$/u.test(raw) ? Number(raw) : Number.NaN;
        return Number.isInteger(number) && number >= rule.min && number <= rule.max
          ? { ...row, [edit.columnId]: number }
          : `${rule.label} is a whole number from ${rule.min} to ${rule.max}`;
      }
    }
  };
  /** Applies edits from the grid (`batch`: a gesture, an Undo or a Redo) or from typing in a cell (no batch). */
  const submit = (edits: readonly SpreadsheetEdit[], batch?: SpreadsheetEditBatch) => {
    const stepping = batch?.source === "undo" || batch?.source === "redo";
    let next = rows;
    const problems: string[] = [];
    const applied: SpreadsheetEdit[] = [];
    const kept: { id: string; field: string }[] = [];
    /** A refused value was kept or let go, so the sheet is drawn again even when no camera changed. */
    let marked = false;
    for (const edit of edits) {
      const index = next.findIndex((row) => row.id === edit.rowId);
      if (index < 0 || READ_ONLY.has(edit.columnId)) continue;
      // An Undo or Redo puts back only what this copy did, never over another window's change since.
      if (stepping && changedElsewhere(next[index]!, edit.columnId)) {
        kept.push({ id: edit.rowId, field: edit.columnId });
        continue;
      }
      const result = parse(next[index]!, edit);
      if (typeof result === "string") {
        // Hubble marks the cell not valid, and the refused value stays in it as typed, with the reason.
        // An Undo or Redo that cannot be put back marks no cell, so it is said as a failure.
        if (stepping) problems.push(result);
        else {
          refused.set(key(edit), { value: edit.value, reason: result });
          marked = true;
        }
        continue;
      }
      if (refused.delete(key(edit))) marked = true;
      if (JSON.stringify(result) !== JSON.stringify(next[index])) {
        // A needed cell just left blank is what the status line speaks of, until it is filled in.
        if (!stepping && unsetReason(result, edit.columnId)) leftBlank = { rowId: edit.rowId, columnId: edit.columnId };
        next = [...next];
        next[index] = result;
        applied.push({ rowId: edit.rowId, columnId: edit.columnId, value: valueOf(result, edit.columnId) });
      }
    }
    const history = controls.history;
    let owner: object | undefined = stepping && applied.length ? batch : undefined;
    if (history && !stepping) {
      // Hubble remembered the grid's gesture as it was asked for. The step is what this tab took,
      // as it shows it now: a value refused here, a cell Delete found already blank or text that changed
      // nothing is no step. Typing joins here too, before it shows.
      if (batch) history.forget(batch);
      if (applied.length) owner = history.record(applied);
    }
    for (const edit of applied)
      if (stepping) stepped.add(key(edit));
      else stepped.delete(key(edit));
    const before = own(applied);
    if (next !== rows) change(next, owner && { owner, before });
    else if (marked) draw();
    if (kept.length) options.failed(leftAlone(kept, rows));
    else if (problems.length) options.failed(problems[0]!);
    // A refused value is said by its cell and on the status line, with no toast: nothing failed.
    tellRefused();
  };

  const gridOptions: SpreadsheetControlsOptions = {
    root: grid,
    viewport,
    extendedEditing: true,
    getRows: sheetRows,
    getColumns: () => COLUMNS,
    cellStates: true,
    // Hubble makes and owns the editor of a text cell: the page writes none.
    cellEditor: true,
    history: true,
    getCell: cellOf,
    onEdit: (batch) => submit(batch.edits, batch),
    onEditEnd: (end) => {
      if (end.by === "text") editEnded(end);
    },
    onError: (error) => options.failed(error.message),
    // A Hubble whose grid undo itself leaves a cell that changed since names those cells here, in
    // this page's words. The kit's type for it comes later; an earlier Hubble never calls it, and
    // the page's own check below says the same.
    ...({
      onHistoryLeft: (cells: readonly SpreadsheetAddress[]) =>
        options.failed(leftAlone(cells.map(({ rowId, columnId }) => ({ id: rowId, field: columnId })), rows)),
    } as object),
  };
  // Hubble keeps undo for the grid.
  const controls = await mountSpreadsheetControls(gridOptions);
  // Each group's lane header, and the strip under it, are Hubble's to draw.
  for (const group of GROUPS) {
    const slots = laneSlots.get(group.id)!;
    lanes.push(
      await mountSpreadsheetColumnGroup({
        root: slots.header,
        footer: slots.footer,
        getGroup: () => laneOf(group),
        onChange() {
          // Nothing in these lanes collapses or switches.
        },
        onError: (error) => options.failed(error.message),
      }),
    );
  }
  // With its lanes drawn, the sheet pans and zooms as the Button Matrix does: a pinch or
  // Control-scroll about the pointer, and Hubble's zoom control (−, the percentage, +) in the
  // toolbar. Hubble keeps the zoom on this Mac under the name "routing" and opens the sheet at it
  // again. The row numbers and names stay frozen by their own marks (draw), so Hubble is given no
  // frozen cells to look after.
  const view = await mountSpreadsheetViewport({
    root: grid,
    viewport,
    sheet: "routing",
    zoomControl: el("routing-zoom"),
    onZoom: () => controls.refresh(),
  });

  // Escape lets go of a refused value: the cell shows what the camera has again. Typing, Enter, F2,
  // a double press and Tab into the sheet are Hubble's.
  grid.addEventListener(
    "keydown",
    (event) => {
      if (event.target !== grid || event.isComposing || event.key !== "Escape") return;
      const cell = grid.querySelector<HTMLTableCellElement>('[data-hubble-spreadsheet-active="true"]');
      if (!cell) return;
      if (refused.delete(key({ rowId: cell.dataset.hubbleRow ?? "", columnId: cell.dataset.hubbleColumn ?? "" }))) {
        event.preventDefault();
        event.stopImmediatePropagation();
        draw();
        tellRefused();
      }
    },
    { capture: true },
  );

  // ----- Adding and deleting cameras -----
  const nextName = (name: string, count: number) => {
    const match = /^(.*?)(\d+)$/u.exec(name);
    return match ? `${match[1]}${String(Number(match[2]) + 1).padStart(match[2]!.length, "0")}` : `Camera ${count + 1}`;
  };
  const newId = () =>
    [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  /** A camera after `after` (or at the end): the next number, on the same router, output and level. */
  const add = (after?: string) => {
    const index = after ? rows.findIndex((row) => row.id === after) : rows.length - 1;
    const like = rows[index] ?? rows.at(-1);
    const row: RoutingRow = {
      id: newId(),
      name: like ? nextName(like.name, rows.length) : "Camera 1",
      enabled: true,
      screen: like?.screen ?? 0,
      // The next number after the camera it follows. One whose number is blank starts a new camera at 1.
      address: like && like.address !== null ? Math.min(like.address + 1, 65534) : 1,
      indicator: like?.indicator ?? "default",
      router: like?.router ?? (live.routers.length === 1 ? live.routers[0]!.id : ""),
      destination: like?.destination ?? 1,
      source: like && like.source !== null ? Math.min(like.source + 1, 65536) : 1,
      level: like?.level ?? 1,
    };
    if (rows.length >= 512) {
      options.failed("A routing sheet holds at most 512 cameras");
      return;
    }
    const next = [...rows];
    const at = index < 0 ? next.length : index + 1;
    next.splice(at, 0, row);
    const owner = controls.history?.recordChange(cameraChange([{ row, index: at }], true));
    // Every cell of the new camera holds what this copy put there.
    const before = own(cellsOf(row));
    change(next, owner && { owner, before });
    controls.select({ rowId: row.id, columnId: "name" });
  };
  const remove = (ids: readonly string[]) => {
    const gone = rows.flatMap((row, index) => (ids.includes(row.id) ? [{ row, index }] : []));
    if (!gone.length) return;
    const owner = controls.history?.recordChange(cameraChange(gone, false));
    change(
      rows.filter((row) => !ids.includes(row.id)),
      owner && { owner, before: [] },
    );
    // Deleting asks nothing first, so the way back is on screen: the toast's Undo is the grid's own.
    const history = controls.history;
    if (history)
      deleted = showToast({
        kind: "success",
        title: gone.length === 1 ? `Deleted ${gone[0]!.row.name || "an unnamed camera"}` : `Deleted ${gone.length} cameras`,
        undo: () => {
          deleted = undefined;
          history.undo();
        },
      }).catch(() => undefined);
  };
  /**
   * Adding or deleting cameras, as one step of Hubble's undo. Cameras come back whole, as they were
   * when they went, in their places; ones another window has already put back or taken away are
   * left. A camera is taken away only as this copy last left it: one another window has changed
   * since stays, and the page says so.
   */
  const cameraChange = (cameras: readonly { row: RoutingRow; index: number }[], added: boolean): SpreadsheetHistoryChange => {
    const ids = cameras.map(({ row }) => row.id);
    const putBack = (attempt: object) => {
      const next = [...rows];
      const back: RoutingRow[] = [];
      for (const { row, index } of [...cameras].sort((a, b) => a.index - b.index))
        if (!next.some((item) => item.id === row.id)) {
          back.push(structuredClone(row));
          next.splice(Math.min(index, next.length), 0, back.at(-1)!);
        }
      if (!back.length) return;
      change(next, { owner: attempt, before: own(back.flatMap(cellsOf)) });
      controls.select({ rowId: cameras[0]!.row.id, columnId: "name" }, undefined, { focus: document.activeElement === grid });
    };
    const takeAway = (attempt: object) => {
      const here = rows.filter((row) => ids.includes(row.id));
      const kept = here.filter((row) => EDITABLE.some((columnId) => changedElsewhere(row, columnId)));
      const going = new Set(here.filter((row) => !kept.includes(row)).map((row) => row.id));
      if (going.size) {
        for (const id of going) stepped.add(id);
        change(rows.filter((row) => !going.has(row.id)), { owner: attempt, before: [] });
      }
      if (kept.length) options.failed(leftAlone(kept.map((row) => ({ id: row.id })), rows));
    };
    return added ? { undo: takeAway, redo: putBack } : { undo: putBack, redo: takeAway };
  };
  el("add-camera").addEventListener("click", () => add());

  const menu = await createSpreadsheetContextMenu({ root: grid, onError: (error) => options.failed(error.message) });
  let selected: string[] = [];
  grid.addEventListener("contextmenu", (event) => {
    const cell = (event.target as Element | null)?.closest<HTMLElement>("[data-hubble-row]");
    const rowId = cell?.dataset.hubbleRow;
    if (!rowId) return;
    event.preventDefault();
    const active = [...grid.querySelectorAll<HTMLElement>('[data-hubble-spreadsheet-selected]')]
      .map((item) => item.dataset.hubbleRow ?? "")
      .filter(Boolean);
    selected = active.includes(rowId) ? [...new Set(active)] : [rowId];
    const name = rows.find((row) => row.id === rowId)?.name || "this camera";
    menu.open({
      x: event.clientX,
      y: event.clientY,
      label: "Camera",
      items: [
        { id: "add", label: "Add camera below", icon: "add", run: () => add(rowId) },
        { separator: true },
        {
          id: "delete",
          label: selected.length > 1 ? `Delete ${selected.length} cameras` : `Delete ${name}`,
          icon: "delete",
          danger: true,
          run: () => remove(selected),
        },
      ],
    });
  });

  draw();
  return {
    /** Live tally and routing status: drawn in place. Cameras saved elsewhere are read in. */
    live(next: RoutingLive) {
      live = next;
      announced = next.revision;
      announcements += 1;
      follow();
      if (!followPending) following = next.following;
      for (const row of rows) {
        for (const column of ["program", "status", "router", "confirm", "name"]) paint({ rowId: row.id, columnId: column });
      }
      drawToolbar();
      // Hubble draws what the cells now say of their state: the dot beside Router shows, a router gone.
      controls.refresh();
    },
    /** The backend as it stands after a restart: mappings too, unless a change is on its way. */
    take(snapshot: RoutingSnapshot, next: RoutingLive) {
      live = next;
      announced = next.revision;
      announcements += 1;
      if (!followPending) following = next.following;
      if (!saving && noRoutingChange(routingChange(base, rows))) takeSaved(snapshot);
      else draw();
    },
    dispose() {
      followControl.dispose();
      // A zoom changed just before the page closes is still kept.
      view.dispose();
      for (const lane of lanes) lane.dispose();
      controls.dispose();
      menu.dispose();
    },
  };
}
