import {
  createSpreadsheetContextMenu,
  mountSpreadsheetColumnGroup,
  mountSpreadsheetControls,
  mountSpreadsheetReorder,
  mountSpreadsheetResize,
  mountSpreadsheetViewport,
  spreadsheetLaneCell,
  SHEET_ATTRIBUTES,
  SPREADSHEET_LANE_ATTRIBUTES,
  type SpreadsheetAddress,
  type SpreadsheetCell,
  type SpreadsheetColumnGroup,
  type SpreadsheetColumnGroupControls,
  type SpreadsheetControls,
  type SpreadsheetEdit,
  type SpreadsheetViewportControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import { cellEdits, hideColumnChange, resizeChange } from "./changes.js";
import type { DraftStore } from "./draft-store.js";
import {
  columnOf,
  columns,
  formatInterval,
  formatMs,
  moveRows,
  rulesOf,
  ruleText,
  spanOf,
  valueOf,
  type CellEdit,
  type Column,
  type DeviceRow,
  type View,
} from "./model.js";
import { drawStrip } from "./timeline.js";
import type { DeviceSummary } from "./watch.js";

export interface GridOptions {
  readonly table: HTMLTableElement;
  readonly viewport: HTMLElement;
  readonly store: DraftStore;
  live(): Record<string, DeviceSummary>;
  /** The devices on show: the open sheet's, in list order. */
  rows(): DeviceRow[];
  /** The Show last this window shows, which the strip column is named after. */
  span(): string;
  /**
   * The ID of the sheet on show. Hubble keeps each sheet's zoom under it, so a pane opens a sheet
   * at the zoom it was left at, and a tab switched to opens at its own.
   */
  sheet(): string;
  /** An empty element where Hubble draws this list's zoom control: −, the percentage and +. */
  readonly zoomSlot: HTMLElement;
  onInsert(beforeId: string | null): void;
  /** Removes these devices as one step. */
  onRemove(rowIds: readonly string[]): void;
  onSelect(rowId: string): void;
  onError(message: string): void;
}

/** The row numbers' column: Ping's placement, which the device's name, the lane's name and its strip stay beside. */
const GUTTER = 34;
const key = (address: SpreadsheetAddress) => `${address.rowId}/${address.columnId}`;
const STATE_LABELS = { "not-checked": "Not checked", online: "Online", slow: "Slow", offline: "Offline" } as const;
/**
 * The states Hubble's cell status draws: a dot in the tone's colour before the word. Offline is not
 * one of them: it is Ping's own purple (owner decision 15), which the page draws in the cell.
 */
const STATUS_TONES = { "not-checked": "off", online: "healthy", slow: "attention" } as const;
/** Where an alert cell left empty takes its value from: the Alerts toolbar. */
const INHERITED_FROM = "Alerts for every device";
const LANE = SPREADSHEET_LANE_ATTRIBUTES;
const SHEET = SHEET_ATTRIBUTES;
const LANE_ID = "devices";
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Why a cell's words are Ping's own, in a span of their own inside the cell Hubble draws. Each is a
 * declared exception to Hubble's look; the cell round them stays Hubble's.
 */
type Own = "off" | "inherited" | "offline";
function ownWords(kind: Own): HTMLSpanElement {
  const words = document.createElement("span");
  words.dataset.own = kind;
  // Each reason is written out, so the module validator lists it.
  if (kind === "offline")
    words.setAttribute("data-hubble-own", "An offline device is Ping's own purple, its dot and its word (owner decision 15): no Hubble tone is that purple");
  else if (kind === "off")
    words.setAttribute("data-hubble-own", "A device switched off is dimmed and can still be typed in: the kit's sheet has no state for a row that is off but editable");
  else words.setAttribute("data-hubble-own", "In italics as well as Hubble's quieter inherited text, so a value that follows Alerts for every device does not rest on colour alone");
  return words;
}
/**
 * Writes a cell's words: Hubble's dash for an empty one (data-hubble-cell-empty), the text, or the
 * text in Ping's own spans (an off row's outside an inherited value's). Only what differs is
 * written, so a ping every second never replaces the text a person is selecting.
 */
function writeWords(cell: HTMLElement, text: string, kinds: readonly Own[] = []) {
  const shape = text ? kinds.join(" ") || "text" : "empty";
  if (cell.dataset.words === shape) {
    if (!text) return;
    // The words are in the innermost of Ping's own spans, or the cell itself.
    let inner: HTMLElement = cell;
    while (inner.firstElementChild instanceof HTMLElement && inner.firstElementChild.dataset.own) inner = inner.firstElementChild;
    if (inner.textContent !== text) inner.textContent = text;
    return;
  }
  cell.dataset.words = shape;
  if (!text) {
    const empty = document.createElement("span");
    empty.setAttribute(SHEET.cellEmpty, "");
    cell.replaceChildren(empty);
    return;
  }
  let holder: HTMLElement = cell;
  const outer: HTMLElement[] = [];
  for (const kind of kinds) {
    const words = ownWords(kind);
    if (holder === cell) outer.push(words);
    else holder.append(words);
    holder = words;
  }
  holder.textContent = text;
  if (outer.length) cell.replaceChildren(...outer);
}
/**
 * "N offline" at the end of the lane's name or of its strip: Ping's own words in its No answer
 * purple. Hubble's lane says only what is slow, in amber; it has no tone that is Ping's purple.
 */
function offlineNote(where: "head" | "foot"): HTMLSpanElement {
  const note = document.createElement("span");
  note.className = "lane-offline";
  note.dataset.own = `offline-${where}`;
  note.setAttribute(
    "data-hubble-own",
    "Devices that do not answer, counted in Ping's own No answer purple beside the lane Hubble draws (owner decision 15): a lane's status and strip have no tone that is that purple",
  );
  note.hidden = true;
  return note;
}
/** The lane's name or strip in Hubble's slot, then Ping's offline count, on one line that stays in the window. */
function laneLine(slot: HTMLElement, note: HTMLElement): HTMLDivElement {
  const line = document.createElement("div");
  line.className = "lane-line";
  line.append(slot, note);
  return line;
}
/**
 * Puts the offline count just after the last of Hubble's words in the lane's name or strip (the
 * name, "1 slow", or the strip's count and warning), at their size and with the gap Hubble leaves
 * between its own words, as Hubble places a lane's notes. The line's end is kept for the count, so
 * in a narrow pane Hubble's words are cut short before it, as they would be before a note of
 * Hubble's. The words are found by their text, so nothing here names an element of Hubble's.
 * `watch` is given each element holding words, so a change in their size (a font arriving, words
 * cut short) places the count again.
 */
function placeOffline(line: HTMLElement, slot: HTMLElement, note: HTMLElement, watch: (words: Element) => void) {
  if (note.hidden) {
    if (slot.style.marginRight) slot.style.removeProperty("margin-right");
    return;
  }
  const words = slot.firstElementChild;
  const look = words ? getComputedStyle(words) : undefined;
  const gap = look ? Number.parseFloat(look.columnGap) || 0 : 0;
  // At the size of Hubble's words in that line: the lane's name line, or its strip's smaller words.
  if (look && note.style.fontSize !== look.fontSize) note.style.fontSize = look.fontSize;
  const room = `${Math.ceil(note.offsetWidth + gap)}px`;
  if (slot.style.marginRight !== room) slot.style.marginRight = room;
  const box = line.getBoundingClientRect();
  // Zoom and a pinch's picture scale what is drawn; the count is placed in the line's own pixels.
  const scale = line.offsetWidth > 0 ? box.width / line.offsetWidth : 1;
  let end = 0;
  const walker = document.createTreeWalker(slot, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const holder = text.parentElement;
    if (!text.textContent?.trim() || !holder) continue;
    watch(holder);
    range.selectNodeContents(text);
    const drawn = range.getBoundingClientRect();
    if (drawn.width <= 0) continue;
    // Words cut short with an ellipsis end where their element does.
    const right = Math.min(drawn.right, holder.getBoundingClientRect().right);
    end = Math.max(end, (right - box.left) / scale);
  }
  const at = `${Math.round((end + gap) * 2) / 2}px`;
  if (note.style.left !== at) note.style.left = at;
}
/**
 * A row's number: plain, or, while the row is picked by its number, in a span of Ping's own on
 * the selected tint (frontend.css). Only what differs is written.
 */
function writeNumber(cell: HTMLElement, number: string, picked: boolean) {
  const inner = cell.firstElementChild as HTMLElement | null;
  if (!picked) {
    if (inner || cell.textContent !== number) cell.textContent = number;
    return;
  }
  if (inner?.dataset.own === "picked") {
    if (inner.textContent !== number) inner.textContent = number;
    return;
  }
  const own = document.createElement("span");
  own.dataset.own = "picked";
  own.setAttribute("data-hubble-own", "The number of a row picked by its number, on the selected tint: the kit's row numbers have no state for a picked row");
  own.textContent = number;
  cell.replaceChildren(own);
}
/** Marks a cell that stays put as the list scrolls sideways, `left` px from the left. The last frozen column is the `edge`. */
function freeze(cell: HTMLElement, left: number, edge = false) {
  const words = edge ? "edge" : "";
  if (cell.getAttribute(SHEET.frozen) !== words) cell.setAttribute(SHEET.frozen, words);
  if (cell.style.getPropertyValue("--hubble-frozen-left") !== `${left}px`) cell.style.setProperty("--hubble-frozen-left", `${left}px`);
}
/** Marks a cell that stays put as the list scrolls down; where is the page's stylesheet's (frontend.css). */
const pin = (cell: HTMLElement) => cell.setAttribute(SHEET.pinned, "");

/** The columns on show, in the saved order. Device is always first and always shown. */
export function visibleColumns(view: View): Column[] {
  const hidden = new Set(view.hidden);
  const ordered = view.order.map((id) => columnOf(id)!).filter((column) => column.id !== "name" && !hidden.has(column.id));
  return [columnOf("name")!, ...ordered];
}

/**
 * The device list: one of Hubble's sheets (data-hubble-sheet), as one lane. The page keeps the
 * elements, their marks, the column widths, the text size and what each cell says; Hubble draws
 * the cells, the headings, the row numbers, the lane, the text at that size in its rows, the
 * selection and the editor, and edits through its shared spreadsheet controls: selection, fill,
 * clipboard, editor, checkboxes, menus, resize, row moves and zoom are the same as in the Button
 * Matrix. Ping results are written into their own cells without touching the others. The strip
 * in each row is Ping's own canvas.
 */
export async function createDeviceGrid(options: GridOptions) {
  const { table, viewport, store } = options;
  // Hubble draws the list as a lane, and its cells' states: the manifest requires both features.
  const tracks = table.querySelector("colgroup")!;
  const head = table.createTHead();
  /** As a lane, the list's name sits in a row of its own over the column names. */
  const laneRow = head.insertRow();
  const headerRow = head.insertRow();
  // The column names stay under the lane's name as the list scrolls down (frontend.css says where).
  headerRow.className = "names";
  const body = table.createTBody();
  /** As a lane, a strip under the list counts its devices and says which need a look. */
  const foot = table.createTFoot();
  const laneHead = document.createElement("th");
  const laneHeadSlot = document.createElement("div");
  const laneFoot = document.createElement("td");
  const laneFootSlot = document.createElement("div");
  const footCorner = document.createElement("td");
  /** The devices that do not answer, in Ping's own purple at the end of the lane's name and of its strip. */
  const headOffline = offlineNote("head");
  const footOffline = offlineNote("foot");
  laneHead.scope = "colgroup";
  laneHead.className = "lane-head";
  // The lane's name stays at the top as the list scrolls down.
  pin(laneHead);
  laneHeadSlot.className = "lane-slot";
  laneHead.append(laneLine(laneHeadSlot, headOffline));
  laneFoot.className = "lane-foot";
  laneFootSlot.className = "lane-slot";
  laneFoot.append(laneLine(laneFootSlot, footOffline));
  // Bare sheet under the row numbers, beside the lane's strip; it stays at the left like them.
  footCorner.className = "foot-corner";
  freeze(footCorner, 0);
  foot.insertRow().append(footCorner, laneFoot);
  table.setAttribute(LANE.grid, "");
  let lane: SpreadsheetColumnGroupControls | undefined;
  /** What the lane's strip last said, and each device's state as Hubble last drew it. */
  let footerShown = "";
  let statesShown = "";
  const rows = new Map<string, HTMLTableRowElement>();
  const cells = new Map<string, HTMLTableCellElement>();
  const headers = new Map<string, HTMLTableCellElement>();
  const columnTracks = new Map<string, HTMLTableColElement>();
  const disposables: { dispose(): void }[] = [];
  let shown: Column[] = [];
  let shownKey = "";
  /** The devices drawn, in order. The shared controls are told only of these, so they always match the cells on screen. */
  let drawn: string[] = [];
  /** A save arrived while one of Hubble's editors was open on a cell, so the rows and columns wait until it closes. */
  let deferred = false;
  let active: SpreadsheetAddress | undefined;
  /**
   * What the cell held as typing began in Hubble's editor, so a value another window saved
   * meanwhile is noticed (cellEdits' `expected`). Hubble says when its editor opens (onEditStart).
   */
  let typingFrom: { key: string; expected: string } | undefined;
  let disposed = false;
  /** The zoom shown, which a resize reads; and the zoom the list is laid out at, which the lane's width is worked out in. */
  let zoom = 1;
  let laid = 1;
  let refitLane = () => {};
  /** Whole rows picked by their row numbers: click one, Shift-click to a range, Command-click to add or drop one. */
  let pickedRows: string[] = [];
  let pickAnchor: string | undefined;
  let commandHeld = false;
  let rightPress = false;

  const view = () => store.document.view;
  const widthOf = (columnId: string) => view().widths[columnId] ?? columnOf(columnId)!.width;
  const rowOf = (id: string) => store.document.devices.find((row) => row.id === id);
  /** The devices on screen that are still on the list. */
  const drawnRows = () => drawn.map(rowOf).filter((row): row is DeviceRow => !!row && rows.has(row.id));
  const headingOf = (column: Column) => (column.id === "strip" ? spanOf(options.span()).heading : column.label);
  const isOff = (row: DeviceRow) => valueOf(row, "enabled") !== "TRUE";
  const pinged = (row: DeviceRow) => !isOff(row) && store.document.settings.pinging;
  /** What Ping knows of a device: Not checked while it is off, has no address, or pinging is paused. */
  const stateOf = (row: DeviceRow) => (pinged(row) && valueOf(row, "host") ? (options.live()[row.id]?.state ?? "not-checked") : "not-checked");

  /** A measured cell's words; empty where there is nothing to show, which Hubble draws as its dash. */
  function liveText(row: DeviceRow, columnId: string): string {
    const summary = options.live()[row.id];
    const state = stateOf(row);
    if (columnId === "status") return !valueOf(row, "host") && !isOff(row) ? "No IP address" : STATE_LABELS[state];
    if (!summary || state === "not-checked") return "";
    const value = { now: summary.now, average: summary.average, best: summary.best, worst: summary.worst, jitter: summary.jitter }[columnId];
    if (columnId === "lostPct") return summary.lostPct === null ? "" : `${summary.lostPct.toFixed(1)}%`;
    return value === null || value === undefined ? "" : formatMs(value);
  }

  function cellValue(address: SpreadsheetAddress): SpreadsheetCell | null {
    const row = rowOf(address.rowId);
    const column = columnOf(address.columnId);
    if (!row || !column) return null;
    if (column.live) return { value: column.id === "strip" ? "" : liveText(row, column.id), readOnly: true };
    if (column.id === "enabled") return { value: valueOf(row, "enabled"), kind: "boolean" };
    // A value Ping refused stays as typed, so Hubble's editor opens on it to be mended, or sent again.
    return { value: store.invalid.get(key(address))?.edit.value ?? valueOf(row, column.id) };
  }
  /**
   * The cell with its state, for Hubble to draw: Status as a dot and a word (but Offline, which is
   * Ping's own purple), a value Ping refused with the reason, and an alert cell left empty as
   * inherited from the Alerts toolbar. Ping sends nothing to a device, so no cell is ever waiting.
   */
  function stated(address: SpreadsheetAddress): SpreadsheetCell | null {
    const cell = cellValue(address);
    const row = rowOf(address.rowId);
    if (!cell || !row) return cell;
    if (address.columnId === "status") {
      const state = stateOf(row);
      return state === "offline" ? cell : { ...cell, status: { tone: STATUS_TONES[state], text: cell.value } };
    }
    const invalid = store.invalid.get(key(address));
    if (invalid) return { ...cell, invalid: invalid.message };
    if ((address.columnId === "over" || address.columnId === "lost") && ruleText(address.columnId, cell.value, store.document.settings).inherited)
      return { ...cell, inherited: { from: INHERITED_FROM } };
    return cell;
  }
  /** The one lane: every column on show. It has nothing to tuck away, so Hubble gives it no collapse box. */
  /** The devices drawn, and how many of them are slow and do not answer. */
  function laneCounts() {
    const states = drawnRows().map(stateOf);
    const count = (state: string) => states.filter((item) => item === state).length;
    return { devices: states.length, slow: count("slow"), offline: count("offline") };
  }
  function laneGroup(counts = laneCounts()): SpreadsheetColumnGroup {
    const settings = store.document.settings;
    const { slow } = counts;
    // Amber is slow, and only slow: a device that does not answer is Ping's purple (offlineNote).
    const warning = slow ? `${slow} slow` : "";
    const sending = settings.pinging ? `${settings.sizeBytes} bytes every ${formatInterval(settings.intervalMs)}` : "Paused";
    return {
      id: LANE_ID,
      label: "Devices",
      columns: shown.map((column) => ({ id: column.id, label: headingOf(column), fill: column.fill })),
      expanded: true,
      collapsedColumnIds: shown.map((column) => column.id),
      separate: true,
      // What needs a look is said beside the lane's name too: the strip is off screen in a long list.
      ...(warning ? { status: { tone: "attention" as const, text: warning } } : {}),
      footer: { text: `${plural(counts.devices, "device")} · ${sending}`, ...(warning ? { warning } : {}) },
    };
  }
  /** Draws the lane's name and strip again when what they say has changed, and the offline count beside them. */
  function refreshLane() {
    if (!lane) return;
    const counts = laneCounts();
    const footer = laneGroup(counts).footer!;
    const { offline } = counts;
    const said = `${footer.text}|${footer.warning ?? ""}|${offline}`;
    if (said === footerShown) return;
    footerShown = said;
    for (const note of [headOffline, footOffline]) {
      note.hidden = offline === 0;
      note.textContent = offline ? `${offline} offline` : "";
    }
    lane.refresh();
    placeNotes();
  }
  /** The offline counts after Hubble's words in the lane's name and strip, wherever those now end. */
  function placeNotes() {
    placeOffline(laneHead.firstElementChild as HTMLElement, laneHeadSlot, headOffline, watchWords);
    placeOffline(laneFoot.firstElementChild as HTMLElement, laneFootSlot, footOffline, watchWords);
  }
  /** Hubble's elements holding words in the lane, each watched once for a change in size. */
  const wordsWatched = new WeakSet<Element>();
  let watchWords = (_words: Element) => {};
  /** Where a cell is in the lane, for Hubble to draw the plane and round its corners. */
  const mark = (cell: HTMLElement, index: number, bottom = false) => {
    const words = spreadsheetLaneCell({ column: index, columns: shown.length, bottom });
    if (cell.getAttribute(LANE.cell) !== words) cell.setAttribute(LANE.cell, words);
  };

  function submit(edits: readonly SpreadsheetEdit[], expected?: string): boolean {
    // Another window can take a device off while its cell is being typed in here.
    if (edits.some((edit) => !rowOf(edit.rowId))) options.onError("That device is no longer on the list, so what you typed wasn't kept.");
    const changes: CellEdit[] = cellEdits(store.document, edits, expected);
    // Putting back the saved value is no change to save, but it does settle a red draft in that cell.
    for (const change of changes)
      if (change.value === change.expected && store.invalid.has(key(change))) store.discard(change.rowId, change.columnId);
    const real = changes.filter((change) => change.value !== change.expected);
    return real.length ? store.submit({ kind: "edit", edits: real }) : true;
  }

  const corner = document.createElement("th");
  corner.setAttribute(SHEET.corner, "");
  corner.setAttribute("aria-label", "Device rows");
  pin(corner);
  freeze(corner, 0);
  const gutterTrack = document.createElement("col");
  gutterTrack.style.width = `${GUTTER}px`;

  /** Rebuilds the header and every row's cells when the columns on show change. */
  function buildColumns() {
    shown = visibleColumns(view());
    shownKey = shown.map((column) => column.id).join(",");
    headers.clear();
    columnTracks.clear();
    cells.clear();
    rows.clear();
    // The corner runs down both header rows, and the lane's name runs across every column.
    corner.rowSpan = 2;
    laneHead.colSpan = laneFoot.colSpan = shown.length;
    laneHead.setAttribute(LANE.cell, spreadsheetLaneCell({ column: 0, columns: 1, top: true }));
    laneFoot.setAttribute(LANE.cell, spreadsheetLaneCell({ column: 0, columns: 1, bottom: true }));
    laneRow.replaceChildren(corner, laneHead);
    headerRow.replaceChildren();
    tracks.replaceChildren(gutterTrack);
    body.replaceChildren();
    for (const [index, column] of shown.entries()) {
      const th = document.createElement("th");
      th.scope = "col";
      th.dataset.columnId = column.id;
      // In a lane a heading has no place words: the lane's name above it has the corners.
      th.setAttribute(SHEET.columnHeading, "");
      th.dataset.hubbleColumn = column.id;
      pin(th);
      if (column.id === "name") freeze(th, GUTTER, true);
      mark(th, index);
      headers.set(column.id, th);
      headerRow.append(th);
      const track = document.createElement("col");
      columnTracks.set(column.id, track);
      tracks.append(track);
    }
    for (const row of options.rows()) {
      ensureRow(row);
      body.append(rows.get(row.id)!);
    }
    drawn = options.rows().map((row) => row.id);
  }

  function ensureRow(row: DeviceRow) {
    if (rows.has(row.id)) return;
    const tr = document.createElement("tr");
    tr.dataset.rowId = row.id;
    const number = document.createElement("th");
    number.scope = "row";
    number.setAttribute(SHEET.rowNumber, "");
    freeze(number, 0);
    number.dataset.rowId = row.id;
    tr.append(number);
    for (const [index, column] of shown.entries()) {
      const cell = tr.insertCell();
      mark(cell, index);
      cell.setAttribute("role", "gridcell");
      cell.dataset.rowId = row.id;
      cell.dataset.columnId = column.id;
      cell.dataset.hubbleRow = row.id;
      cell.dataset.hubbleColumn = column.id;
      if (column.id === "name") freeze(cell, GUTTER, true);
      if (column.id === "strip") {
        cell.className = "strip";
        cell.append(document.createElement("canvas"));
      }
      cells.set(`${row.id}/${column.id}`, cell);
    }
    rows.set(row.id, tr);
  }

  // Draw the saved rows before mounting, so every control finds its cells.
  buildColumns();
  const controls: SpreadsheetControls = await mountSpreadsheetControls({
    root: table,
    viewport,
    extendedEditing: true,
    workbookEditing: true,
    getRows: () => drawn,
    getColumns: () => shown.map((column) => ({ id: column.id, label: headingOf(column), fill: column.fill })),
    cellStates: true,
    // Hubble's own editor on Device, IP Address and the two alert cells: typing, Enter, F2, a
    // double press or Edit cell opens it on the cell; Enter, Tab, Escape and a press elsewhere close it.
    cellEditor: true,
    // The text size is this list's own saved setting; Hubble draws it, in its rows (see render).
    ...(view().textSize !== undefined ? { textSize: view().textSize } : {}),
    getCell: stated,
    onEditStart({ address }) {
      const row = rowOf(address.rowId);
      if (row) typingFrom = { key: key(address), expected: valueOf(row, address.columnId) };
    },
    onEdit: (batch) => {
      const one = batch.edits.length === 1 ? batch.edits[0]! : undefined;
      // Typed text is checked against what the cell held as typing began; anything else against now.
      // A batch from the editor comes before onEditEnd, so typingFrom is still the start of it.
      submit(batch.edits, batch.source === "text" && one && typingFrom?.key === key(one) ? typingFrom.expected : undefined);
    },
    onEditEnd() {
      typingFrom = undefined;
      // Draw what waited for the editor to close, once Hubble has finished closing it.
      if (deferred)
        queueMicrotask(() => {
          if (deferred && !controls.editing()) render();
        });
    },
    onSelection(address) {
      active = address;
      if (address) options.onSelect(address.rowId);
    },
    onHistory(direction) {
      if (active && store.invalid.has(key(active))) {
        store.discard(active.rowId, active.columnId);
        return;
      }
      store.history(direction === "redo");
    },
    onError: (error) => options.onError(error.message),
  });
  disposables.push(controls);
  {
    lane = await mountSpreadsheetColumnGroup({
      root: laneHeadSlot,
      footer: laneFootSlot,
      getGroup: () => laneGroup(),
      onChange() {
        // Nothing in this lane collapses, and it has no switch.
      },
      onError: (error) => options.onError(error.message),
    });
    disposables.push(lane);
    // Hubble's words in the lane change as it draws them (a slow count comes or goes), move as it
    // places them by the frozen columns (written on its elements' style) and shorten as the line
    // narrows: the offline counts follow in the same frame.
    const moved = new MutationObserver(placeNotes);
    for (const slot of [laneHeadSlot, laneFootSlot]) moved.observe(slot, { subtree: true, childList: true, characterData: true, attributes: true });
    const sized = new ResizeObserver(placeNotes);
    for (const slot of [laneHeadSlot, laneFootSlot]) sized.observe(slot);
    watchWords = (words) => {
      if (wordsWatched.has(words)) return;
      wordsWatched.add(words);
      sized.observe(words);
    };
    disposables.push({ dispose: () => (moved.disconnect(), sized.disconnect()) });
    // The lane's name and its strip stay at the left edge of the window while the list scrolls sideways.
    const fit = () => table.style.setProperty("--lane-view", `${Math.max(0, viewport.clientWidth / laid - GUTTER)}px`);
    const watch = new ResizeObserver(fit);
    watch.observe(viewport);
    disposables.push({ dispose: () => watch.disconnect() });
    refitLane = fit;
  }

  const menu = await createSpreadsheetContextMenu({ root: table, onError: (error) => options.onError(error.message) });
  disposables.push(menu);
  table.addEventListener("contextmenu", (event) => {
    const target = (event.target as Element).closest<HTMLTableCellElement>("td,th");
    if (!target) return;
    const rowId = target.dataset.rowId;
    const columnId = target.dataset.columnId;
    if (!rowId) {
      // A column header: hide it, unless it is the device's name.
      if (!columnId || columnId === "name") return;
      event.preventDefault();
      menu.open({
        x: event.clientX,
        y: event.clientY,
        label: headingOf(columnOf(columnId)!),
        items: [{ id: "hide", label: "Hide column", run: () => store.submit(hideColumnChange(store.document, columnId)) }],
      });
      return;
    }
    event.preventDefault();
    const index = drawn.indexOf(rowId);
    // Remove acts on everything selected when the click is inside the selection, and on this row alone when it isn't.
    const selected = selectedRowIds();
    const targets = selected.includes(rowId) ? selected : [rowId];
    const column = columnId ? columnOf(columnId) : undefined;
    menu.open({
      x: event.clientX,
      y: event.clientY,
      label: targets.length > 1 ? `${targets.length} devices` : valueOf(rowOf(rowId)!, "name") || "Device",
      items: [
        // Opens Hubble's editor on the cell, as F2 does, with the keyboard in it.
        ...(column && !column.live && column.id !== "enabled" ? [{ id: "edit", label: "Edit cell", run: () => void controls.editCell({ rowId, columnId: column.id }) }] : []),
        ...(columnId && store.invalid.has(`${rowId}/${columnId}`)
          ? [{ id: "discard", label: "Discard invalid draft", run: () => store.discard(rowId, columnId) }]
          : []),
        { id: "above", label: "Add device above", icon: "add", run: () => options.onInsert(rowId) },
        { id: "below", label: "Add device below", icon: "add", run: () => options.onInsert(drawn[index + 1] ?? null) },
        { separator: true },
        {
          id: "remove",
          label: targets.length > 1 ? `Remove ${targets.length} devices` : "Remove device",
          icon: "delete",
          danger: true,
          run: () => {
            pickedRows = [];
            options.onRemove(targets);
          },
        },
      ],
    });
  });

  /** A row's height: the one the operator gave it, or Hubble's row; never under Hubble's row. */
  const rowHeight = (row: DeviceRow) => Math.max(controls.metrics().rowHeight, view().rowHeights[row.id] ?? 0);
  const resize = await mountSpreadsheetResize({
    root: table,
    viewport,
    getScale: () => zoom,
    getItems: () => [
      ...shown.filter((column) => headers.has(column.id)).map((column) => ({
        id: column.id,
        label: headingOf(column),
        axis: "column" as const,
        header: headers.get(column.id)!,
        size: widthOf(column.id),
        min: 50,
        max: 1200,
      })),
      // Only rows already drawn: the controls ask while mounting, before the first render.
      ...drawnRows().map((row) => ({
        id: row.id,
        label: valueOf(row, "name"),
        axis: "row" as const,
        header: rows.get(row.id)!.cells[0] as HTMLElement,
        size: rowHeight(row),
        min: controls.metrics().rowHeight,
        max: 200,
      })),
    ],
    onResize: (item, size) => store.submit(resizeChange(store.document, item.axis, item.id, size)),
  });
  disposables.push(resize);

  const reorder = await mountSpreadsheetReorder({
    root: table,
    getItems: () =>
      drawnRows().map((row) => ({
        id: row.id,
        label: valueOf(row, "name"),
        axis: "row" as const,
        handle: rows.get(row.id)!.cells[0] as HTMLElement,
        elements: [...rows.get(row.id)!.cells] as HTMLElement[],
      })),
    getSelectedRows: () => pickedRows,
    onSelect(item, extend) {
      // A right-click opens the menu for what is already picked; it never changes the pick.
      if (rightPress) return;
      // The shared control reports a plain or Shift click; Command is read from the press that caused it.
      pickRow(item.id, extend ? "range" : commandHeld ? "toggle" : "one");
    },
    onMove(move) {
      const operation = moveRows(store.document, move.ids, move.beforeId);
      if (operation) store.submit(operation);
    },
    onError: (error) => options.onError(error.message),
  });
  disposables.push(reorder);

  /**
   * Pan and zoom, as on the Button Matrix: a pinch or Control-scroll about the pointer, and
   * Hubble's zoom control under the list. Each sheet has its own zoom, which Hubble keeps on this
   * Mac under the sheet's ID and opens the sheet at, so a tab switched to in this pane is drawn at
   * its own: the old sheet's viewport is let go (Hubble keeps its zoom) and one for the new sheet
   * is mounted. One is mounted at a time, in the order the sheets were opened.
   */
  const rezoom = (ratio: number, at: number) => {
    zoom = ratio;
    laid = at;
    refitLane();
    controls.refresh();
    resize.refresh();
    reorder.refresh();
  };
  const mountZoom = (id: string) =>
    mountSpreadsheetViewport({ root: table, viewport, sheet: id, zoomControl: options.zoomSlot, onZoom: rezoom });
  /** The sheet the pane shows, and the one the mounted viewport is for. */
  let zoomSheet = options.sheet();
  let zoomMounted = zoomSheet;
  let zoomControls: SpreadsheetViewportControls | undefined = await mountZoom(zoomSheet);
  let zoomQueue = Promise.resolve();
  /** After a draw: when the pane now shows another sheet, its viewport follows. */
  function followSheet() {
    const sheet = options.sheet();
    if (sheet === zoomSheet) return;
    zoomSheet = sheet;
    zoomQueue = zoomQueue
      .then(async () => {
        // A later switch mounts its own; this one is already out of date, or back where it was.
        if (disposed || zoomSheet !== sheet || zoomMounted === sheet) return;
        zoomControls?.dispose();
        zoomControls = undefined;
        zoomMounted = sheet;
        // Let go, the list is back at 100% until the new sheet's kept zoom is laid out.
        rezoom(1, 1);
        const next = await mountZoom(sheet);
        if (disposed) next.dispose();
        else zoomControls = next;
      })
      .catch((error: unknown) => options.onError(error instanceof Error ? error.message : String(error)));
  }
  disposables.push({ dispose: () => zoomControls?.dispose() });

  /** Rows the operator has selected: whole rows picked by number, or else every row with a selected cell. */
  function selectedRowIds(): string[] {
    const order = drawn;
    if (pickedRows.length) return order.filter((id) => pickedRows.includes(id));
    const withCells = new Set<string>();
    for (const cell of table.querySelectorAll<HTMLElement>('td[data-hubble-spreadsheet-selected="true"], td[data-hubble-spreadsheet-active="true"]'))
      if (cell.dataset.rowId) withCells.add(cell.dataset.rowId);
    return order.filter((id) => withCells.has(id));
  }
  function pickRow(id: string, how: "one" | "range" | "toggle") {
    const order = drawn;
    if (how === "range" && pickAnchor && order.includes(pickAnchor)) {
      const [from, to] = [order.indexOf(pickAnchor), order.indexOf(id)].sort((a, b) => a - b);
      pickedRows = order.slice(from, to! + 1);
    } else if (how === "toggle") {
      pickedRows = pickedRows.includes(id) ? pickedRows.filter((item) => item !== id) : [...pickedRows, id];
      pickAnchor = id;
    } else {
      pickedRows = [id];
      pickAnchor = id;
    }
    markPicked();
    options.onSelect(id);
  }
  /**
   * Tints the rows picked by their numbers, as declared exceptions on each row and its number
   * (frontend.css draws them): the kit's sheet has no state for rows picked apart.
   */
  function markPicked() {
    for (const [id, tr] of rows) {
      const picked = pickedRows.includes(id);
      writeNumber(tr.cells[0]!, tr.cells[0]!.textContent ?? "", picked);
      if (picked) {
        if (tr.dataset.picked === "true") continue;
        tr.dataset.picked = "true";
        tr.setAttribute("data-hubble-own", "Rows picked by their numbers (Shift for a range, Command to add or drop one) take the selected row's tint: the sheet controls select one range of cells, not rows picked apart");
      } else if (tr.dataset.picked) {
        delete tr.dataset.picked;
        tr.removeAttribute("data-hubble-own");
      }
    }
  }
  // Command-click on a row number adds or drops that row. Pressing on a cell goes back to cell selection.
  // Listened for on the window, so the keys held are known before the shared control reports the click.
  const pressed = (event: PointerEvent) => {
    commandHeld = event.metaKey || event.ctrlKey;
    rightPress = event.button === 2 || (event.button === 0 && event.ctrlKey && !event.metaKey && navigator.platform.startsWith("Mac"));
    if (event.button !== 0 || !pickedRows.length) return;
    // Every pane has a list of its own; this one's cells are the ones in its own table.
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>("td") : null;
    if (target && table.contains(target)) {
      pickedRows = [];
      markPicked();
    }
  };
  window.addEventListener("pointerdown", pressed, true);
  disposables.push({ dispose: () => window.removeEventListener("pointerdown", pressed, true) });

  /** Writes ping results into their cells. It never touches an editable cell, so typing is never interrupted. */
  function renderLive(drawing = false) {
    if (disposed) return;
    const live = options.live();
    let states = "";
    for (const row of drawnRows()) {
      const on = pinged(row) && valueOf(row, "host") !== "";
      const summary = live[row.id];
      const limit = rulesOf(row, store.document.settings).overMs;
      const state = stateOf(row);
      states += `${row.id}:${state},`;
      for (const column of shown) {
        if (!column.live) continue;
        const cell = cells.get(`${row.id}/${column.id}`);
        if (!cell) continue;
        if (column.id === "strip") {
          drawStrip(cell.firstElementChild as HTMLCanvasElement, on ? summary?.strip : undefined, limit, store.document.view.bands);
          continue;
        }
        writeWords(cell, liveText(row, column.id), column.id === "status" && state === "offline" ? ["offline"] : isOff(row) ? ["off"] : []);
      }
    }
    refreshLane();
    // Hubble reads a cell's state only when asked, so ask when a device's state has changed between draws.
    if (states !== statesShown) {
      statesShown = states;
      if (!drawing) controls.refresh();
    }
  }

  /** One editable cell's value, as saved or as a typed draft Ping refused. Never the editor over it, which is Hubble's. */
  function paint(row: DeviceRow, column: Column, cell: HTMLTableCellElement) {
    if (column.live) return;
    const address = { rowId: row.id, columnId: column.id };
    const value = cellValue(address)!;
    const invalid = store.invalid.get(key(address));
    // An alert cell left empty follows the global setting, and shows it as inherited.
    const rule = !invalid && (column.id === "over" || column.id === "lost") ? ruleText(column.id, value.value, store.document.settings) : undefined;
    // A value that follows Alerts for every device says so, since its quieter look is not read out.
    cell.setAttribute("aria-label", `${column.label}${invalid ? `: ${invalid.message}` : rule?.inherited ? `, from ${INHERITED_FROM}` : ""}`);
    if (value.kind === "boolean" && !invalid) {
      if (!cell.firstElementChild?.hasAttribute("data-hubble-boolean")) {
        const slot = document.createElement("span");
        slot.setAttribute("data-hubble-boolean", "");
        cell.replaceChildren(slot);
      }
      delete cell.dataset.words;
      return;
    }
    const kinds: Own[] = [];
    if (isOff(row)) kinds.push("off");
    if (rule?.inherited) kinds.push("inherited");
    writeWords(cell, invalid?.edit.value ?? rule?.text ?? value.value, kinds);
  }

  /** Whether one of Hubble's editors is open on a cell. Rows and columns stay as they are until it closes, so that cell never moves. */
  const typing = () => !!controls.editing();
  /** The list's text size, as Hubble draws it: the saved size, or Hubble's own. An open editor follows it. */
  const drawTextSize = () => controls.setTextSize(view().textSize ?? controls.metrics().baseTextSize);
  /** While a cell is being typed in, other windows' saves change only the text of the other cells. */
  function renderValues() {
    drawTextSize();
    for (const row of drawnRows()) {
      const tr = rows.get(row.id)!;
      tr.dataset.off = String(isOff(row));
      tr.cells[0]!.setAttribute("aria-label", valueOf(row, "name"));
      for (const column of shown) {
        const cell = cells.get(`${row.id}/${column.id}`);
        if (cell) paint(row, column, cell);
      }
    }
    renderLive(true);
    controls.refresh();
  }

  function render() {
    if (disposed) return;
    if (typing()) {
      renderValues();
      // The rest is drawn when the editor closes, however it ends (onEditEnd).
      deferred = true;
      return;
    }
    deferred = false;
    drawTextSize();
    if (visibleColumns(view()).map((column) => column.id).join(",") !== shownKey) buildColumns();
    const ids = new Set(options.rows().map((row) => row.id));
    for (const [id, tr] of rows)
      if (!ids.has(id)) {
        tr.remove();
        rows.delete(id);
        for (const column of columns) cells.delete(`${id}/${column.id}`);
      }
    let width = GUTTER;
    for (const column of shown) {
      const columnWidth = widthOf(column.id);
      columnTracks.get(column.id)!.style.width = `${columnWidth}px`;
      width += columnWidth;
      const header = headers.get(column.id)!;
      const heading = headingOf(column);
      if (header.textContent !== heading) header.textContent = heading;
    }
    table.style.width = `${width}px`;
    for (const [index, row] of options.rows().entries()) {
      ensureRow(row);
      const tr = rows.get(row.id)!;
      if (body.children[index] !== tr) body.insertBefore(tr, body.children[index] ?? null);
      // A row the operator made taller keeps its height; any other is Hubble's row, which a
      // height saved under it (Ping's rows were 36px) no longer shortens.
      const height = rowHeight(row);
      if (height === controls.metrics().rowHeight) tr.style.removeProperty("height");
      else tr.style.height = `${height}px`;
      tr.dataset.off = String(isOff(row));
      writeNumber(tr.cells[0]!, String(index + 1), pickedRows.includes(row.id));
      tr.cells[0]!.setAttribute("aria-label", valueOf(row, "name"));
      for (const column of shown) {
        const cell = cells.get(`${row.id}/${column.id}`)!;
        cell.setAttribute("aria-readonly", String(!!column.live));
        paint(row, column, cell);
      }
    }
    while (body.children.length > options.rows().length) body.lastElementChild!.remove();
    drawn = options.rows().map((row) => row.id);
    pickedRows = pickedRows.filter((id) => ids.has(id));
    markPicked();
    // An empty sheet shows its own words where the strip would be, so the column names end the lane.
    foot.hidden = !drawn.length;
    for (const [index, column] of shown.entries()) mark(headers.get(column.id)!, index, !drawn.length);
    renderLive(true);
    controls.refresh();
    resize.refresh();
    reorder.refresh();
    followSheet();
  }

  const unsubscribe = store.subscribe(render);
  render();
  return {
    refresh: render,
    refreshLive: () => renderLive(),
    select: (address: SpreadsheetAddress, focus = true) => controls.select(address, undefined, focus ? undefined : { focus: false }),
    selected: () => active,
    /** The devices selected: whole rows picked by number, or rows with a selected cell. */
    selectedRows: selectedRowIds,
    /** The list's sizes at the text size it is drawn at (Hubble's). */
    metrics: () => controls.metrics(),
    dispose() {
      disposed = true;
      unsubscribe();
      for (const control of disposables.reverse()) control.dispose();
    },
  };
}
