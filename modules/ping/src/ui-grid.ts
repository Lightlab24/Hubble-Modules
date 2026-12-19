import {
  createSpreadsheetContextMenu,
  keepSpreadsheetRoom,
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
  type SpreadsheetMenuItem,
  type SpreadsheetViewportControls,
} from "@hubble/module-sdk/spreadsheet-controls";
import { cellEdits, resizeChange } from "./changes.js";
import type { DraftStore } from "./draft-store.js";
import {
  columnOf,
  columns,
  foldLane,
  hiddenOf,
  setLanesHidden,
  type PingDocument,
  formatInterval,
  formatMs,
  keptOf,
  laneOf,
  moveLaneBefore,
  moveRowInLane,
  moveRows,
  moveRowsToLane,
  rulesOf,
  ruleText,
  spanOf,
  valueOf,
  type CellEdit,
  type Column,
  type DeviceRow,
  type Lane,
  type View,
} from "./model.js";
import { answerColor, devicePinged, deviceState, deviceStatus } from "./status.js";
import { drawStrip } from "./timeline.js";
import type { DeviceSummary } from "./watch.js";

export interface GridOptions {
  readonly table: HTMLTableElement;
  readonly viewport: HTMLElement;
  readonly store: DraftStore;
  live(): Record<string, DeviceSummary>;
  /** The devices on show: the open sheet's, in list order. */
  rows(): DeviceRow[];
  /** The open sheet's lanes, in order: each is drawn beside the last, with its own devices under it. */
  lanes(): Lane[];
  /** The commands of a lane's own menu (rename, add, move, match, remove), which the page runs. */
  laneItems(lane: Lane): SpreadsheetMenuItem[];
  /** A name typed over a lane's own, after a double-click on it. */
  onRenameLane(laneId: string, name: string): void;
  /** A press on a lane's own Pinging switch: off pauses its devices, on pings them again. */
  onPauseLane(laneId: string, paused: boolean): void;
  /** The Show last this window shows, which the strip column is named after. */
  span(): string;
  /**
   * The ID of the sheet on show. Hubble keeps each sheet's zoom under it, so a pane opens a sheet
   * at the zoom it was left at, and a tab switched to opens at its own.
   */
  sheet(): string;
  /** An empty element where Hubble draws this list's zoom control: −, the percentage and +. */
  readonly zoomSlot: HTMLElement;
  /** A device typed into the free row under a lane's last device: the values typed, by column. */
  onCreate(laneId: string, values: Record<string, string>): void;
  /** The button after the last lane: another lane on this sheet. */
  onAddLane(): void;
  /** A new device in a lane, before a device of it or at its end. */
  onInsert(laneId: string, beforeId: string | null): void;
  /** Removes these devices as one step. */
  onRemove(rowIds: readonly string[]): void;
  /** A device's cell was selected. */
  onSelect(rowId: string): void;
  onError(message: string): void;
}

/** The bare sheet at the left of the first lane, which stays put as the list scrolls sideways. The list has no row numbers: a row of the sheet is not one device. */
const GUTTER = 12;
const key = (address: { rowId: string; columnId: string }) => `${address.rowId}/${address.columnId}`;
/** A grid row: the Nth device of every lane. A cell's column says which lane and which of its columns. */
const slotId = (index: number) => `slot-${index}`;
const slotIndex = (id: string) => Number(id.slice(5));
const SEPARATOR = "|";
const columnKey = (laneId: string, columnId: string) => `${laneId}${SEPARATOR}${columnId}`;
const splitColumn = (id: string) => {
  const at = id.lastIndexOf(SEPARATOR);
  return { laneId: id.slice(0, at), columnId: id.slice(at + 1) };
};
/** Where an alert cell left empty takes its value from: the Alerts toolbar. */
const INHERITED_FROM = "Alerts for every device";
const LANE = SPREADSHEET_LANE_ATTRIBUTES;
const SHEET = SHEET_ATTRIBUTES;
/** The least of a lane's name line kept in the window: its collapse box, some of its name and its menu button. */
const LANE_LINE_MIN = 150;
/** The room after the last lane for its + Lane button. */
const ADD_LANE_WIDTH = 108;
/** The columns of the free row under a lane's last device that can be typed in: typing in one makes a device. */
const FREE_ROW_COLUMNS: readonly string[] = ["name", "host", "over", "lost"];
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Why a cell's words are Ping's own, in a span of their own inside the cell Hubble draws. Each is a
 * declared exception to Hubble's look; the cell round them stays Hubble's.
 */
type Own = "off" | "inherited" | "offline" | "online" | "level";
function ownWords(kind: Own): HTMLSpanElement {
  const words = document.createElement("span");
  words.dataset.own = kind;
  // Each reason is written out, so the module validator lists it.
  if (kind === "offline")
    words.setAttribute("data-hubble-own", "An offline device is Ping's own purple, its dot and its word (owner decision 15): no Hubble tone is that purple");
  else if (kind === "online")
    words.setAttribute("data-hubble-own", "Online is Hubble's healthy green and bold, so it stands out beside the coloured answer time (the owner's choice): Hubble draws a healthy status's word in the cell's own grey");
  else if (kind === "level")
    words.setAttribute("data-hubble-own", "An answer time in the colour of the timeline's bar for that time, Ping's own levels (the Colors editor): no Hubble tone is each of them");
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
function writeWords(cell: HTMLElement, text: string, kinds: readonly Own[] = [], tint?: string) {
  const shape = text ? kinds.join(" ") || "text" : "empty";
  if (cell.dataset.words === shape) {
    if (!text) return;
    // The words are in the innermost of Ping's own spans, or the cell itself.
    let inner: HTMLElement = cell;
    while (inner.firstElementChild instanceof HTMLElement && inner.firstElementChild.dataset.own) inner = inner.firstElementChild;
    if (inner.textContent !== text) inner.textContent = text;
    if (tint !== undefined && inner !== cell && inner.style.color !== tint) inner.style.color = tint;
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
  // A level's colour is the bar's for that time, which only the page works out.
  if (tint !== undefined && holder !== cell) holder.style.color = tint;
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
 * Hubble's. The words are found by their text, and the lane's Pinging switch, which Hubble draws
 * right after the name with no words of its own, by its role (switch), so nothing here names an
 * element of Hubble's.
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
  // A lane with no state words has its switch last: the count goes after it, never over it.
  for (const control of slot.querySelectorAll<HTMLElement>('[role="switch"]')) {
    watch(control);
    const drawn = control.getBoundingClientRect();
    if (drawn.width > 0) end = Math.max(end, (drawn.right - box.left) / scale);
  }
  const at = `${Math.round((end + gap) * 2) / 2}px`;
  if (note.style.left !== at) note.style.left = at;
}
/**
 * The grip at the left edge of a device's name, which the device is dragged by. It is put back when
 * the name's words are written again. A press anywhere else in the cell selects it, as in any cell.
 */
function ensureGrip(cell: HTMLElement): HTMLElement {
  const last = cell.lastElementChild;
  if (last instanceof HTMLElement && last.classList.contains("device-grip")) return last;
  const grip = document.createElement("span");
  grip.className = "device-grip";
  grip.setAttribute("aria-hidden", "true");
  grip.setAttribute("data-hubble-own", "A grip at the left edge of a device's name, to drag the device to another place in its lane: the kit's sheet has a row's number to drag a row by, and a lane's device is no whole row");
  grip.setAttribute("data-hubble-tip", "Hold and drag to move this device in its lane");
  cell.append(grip);
  return grip;
}
/** Marks a cell that stays put as the list scrolls sideways, `left` px from the left. The last frozen column is the `edge`. */
function freeze(cell: HTMLElement, left: number, edge = false) {
  const words = edge ? "edge" : "";
  if (cell.getAttribute(SHEET.frozen) !== words) cell.setAttribute(SHEET.frozen, words);
  if (cell.style.getPropertyValue("--hubble-frozen-left") !== `${left}px`) cell.style.setProperty("--hubble-frozen-left", `${left}px`);
}
/** Marks a cell that stays put as the list scrolls down; where is the page's stylesheet's (frontend.css). */
const pin = (cell: HTMLElement) => cell.setAttribute(SHEET.pinned, "");

/** The columns a lane shows while open, in the saved order. Device is always first and always shown. */
export function visibleColumns(document: PingDocument, lane: Lane): Column[] {
  const hidden = new Set(hiddenOf(document, lane));
  const ordered = document.view.order.map((id) => columnOf(id)!).filter((column) => column.id !== "name" && !hidden.has(column.id));
  return [columnOf("name")!, ...ordered];
}
/** The columns a lane shows: every one of its columns on show, or, collapsed, Device and the ones it keeps. */
export function laneColumns(document: PingDocument, lane: Lane): Column[] {
  const all = visibleColumns(document, lane);
  if (!lane.collapsed) return all;
  const kept = keptOf(lane);
  return all.filter((column) => column.id === "name" || kept.includes(column.id));
}

/** What the page keeps for one lane: the cells Hubble draws its name and strip in, and Ping's own beside them. */
interface LaneParts {
  readonly head: HTMLTableCellElement;
  readonly headSlot: HTMLDivElement;
  /** The lane's strip: Ping's own plane right under the lane's last device, holding Hubble's words. */
  readonly foot: HTMLDivElement;
  readonly footSlot: HTMLDivElement;
  readonly headOffline: HTMLSpanElement;
  readonly footOffline: HTMLSpanElement;
  readonly more: HTMLButtonElement;
  controls?: SpreadsheetColumnGroupControls;
  /** What the lane's name and strip last said. */
  said: string;
  gone: boolean;
  stop(): void;
}

/**
 * The device list: one of Hubble's sheets (data-hubble-sheet), as lanes side by side. Each lane of
 * the sheet is one of Hubble's lanes (a column group with every column), with its own devices
 * under it: grid row N holds the Nth device of every lane, and a lane with fewer devices has
 * empty cells under its last. Collapsed, a lane keeps Device and the columns it is set to keep.
 * The page keeps the elements, their marks, the column widths, the text size and what each cell
 * says; Hubble draws the cells, the headings, the row numbers, the lanes with their collapse boxes,
 * the selection and the editor, and edits through its shared spreadsheet controls. Ping results
 * are written into their own cells without touching the others. The strip in each row is Ping's
 * own canvas.
 */
export async function createDeviceGrid(options: GridOptions) {
  const { table, viewport, store } = options;
  const tracks = table.querySelector("colgroup")!;
  const head = table.createTHead();
  /** Each lane's name sits in a row of its own over the column names. */
  const laneRow = head.insertRow();
  const headerRow = head.insertRow();
  // The column names stay under the lanes' names as the list scrolls down (frontend.css says where).
  headerRow.className = "names";
  const body = table.createTBody();
  /**
   * A strip under each lane counts its devices and says which need a look. It sits right under the
   * lane's last device, so a lane is only as tall as its devices: the row after a lane's last device
   * holds its strip, and under that the sheet is bare.
   */
  table.setAttribute(LANE.grid, "");
  const laneParts = new Map<string, LaneParts>();
  let statesShown = "";
  /** The grid's rows, by slot; each cell by its row and column; each column heading and track by its column. */
  const rows: HTMLTableRowElement[] = [];
  const cells = new Map<string, HTMLTableCellElement>();
  const headers = new Map<string, HTMLTableCellElement>();
  const columnTracks = new Map<string, HTMLTableColElement>();
  const disposables: { dispose(): void }[] = [];
  /** The lanes drawn, the columns each shows and the devices under each, in order. */
  let lanes: Lane[] = [];
  let shownOf = new Map<string, Column[]>();
  let devicesOf = new Map<string, DeviceRow[]>();
  let layoutKey = "";
  /** How many devices each lane had when the rows were built: a change builds the rows again. */
  let rowsKey = "";
  /** The slots drawn. The shared controls are told only of these, so they always match the cells on screen. */
  let drawn: string[] = [];
  /** A save arrived while one of Hubble's editors was open on a cell, so the rows and columns wait until it closes. */
  let deferred = false;
  let active: SpreadsheetAddress | undefined;
  /** The lane last worked in: the one Add device and the Devices box work on. */
  let activeLaneId: string | undefined;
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

  const view = () => store.document.view;
  const widthOf = (columnId: string) => view().widths[columnId] ?? columnOf(columnId)!.width;
  const headingOf = (column: Column) => (column.id === "strip" ? spanOf(options.span()).heading : column.label);
  const isOff = (row: DeviceRow) => valueOf(row, "enabled") !== "TRUE";
  /** What Ping knows of a device: Not checked while it is off, has no address, or its lane or the page is paused (status.ts). */
  const stateOf = (row: DeviceRow) => deviceState(store.document, row, options.live()[row.id]?.state);
  /** Every column on show in every lane, as the shared controls know them. */
  const gridColumns = () => lanes.flatMap((lane) => shownOf.get(lane.id)!.map((column) => ({ id: columnKey(lane.id, column.id), label: `${lane.name} ${headingOf(column)}`, fill: column.fill })));
  /** The device and column a cell of the grid is: nothing under a lane's last device. */
  function resolve(address: SpreadsheetAddress): { row: DeviceRow; column: Column; laneId: string } | undefined {
    const { laneId, columnId } = splitColumn(address.columnId);
    const row = devicesOf.get(laneId)?.[slotIndex(address.rowId)];
    const column = columnOf(columnId);
    return row && column ? { row, column, laneId } : undefined;
  }
  /** Whether a cell is in the free row of its lane: the row right under the lane's last device. */
  function isFree(address: SpreadsheetAddress): boolean {
    const devices = devicesOf.get(splitColumn(address.columnId).laneId);
    return !!devices && !bare() && slotIndex(address.rowId) === devices.length;
  }
  /** Where a device's cell is in the grid, while its lane shows that column. */
  function addressOf(deviceId: string, columnId: string): SpreadsheetAddress | undefined {
    for (const lane of lanes) {
      const index = devicesOf.get(lane.id)!.findIndex((row) => row.id === deviceId);
      if (index < 0) continue;
      const shown = shownOf.get(lane.id)!;
      return { rowId: slotId(index), columnId: columnKey(lane.id, shown.some((column) => column.id === columnId) ? columnId : "name") };
    }
    return undefined;
  }

  /** A measured cell's words; empty where there is nothing to show, which Hubble draws as its dash. */
  function liveText(row: DeviceRow, columnId: string): string {
    const summary = options.live()[row.id];
    const state = stateOf(row);
    if (columnId === "status") return deviceStatus(store.document, row, options.live()[row.id]?.state).text;
    if (!summary || state === "not-checked") return "";
    const value = { now: summary.now, average: summary.average, best: summary.best, worst: summary.worst, jitter: summary.jitter }[columnId];
    if (columnId === "lostPct") return summary.lostPct === null ? "" : `${summary.lostPct.toFixed(1)}%`;
    return value === null || value === undefined ? "" : formatMs(value);
  }

  function cellValue(row: DeviceRow, column: Column): SpreadsheetCell {
    if (column.live) return { value: column.id === "strip" ? "" : liveText(row, column.id), readOnly: true };
    if (column.id === "enabled") return { value: valueOf(row, "enabled"), kind: "boolean" };
    // A value Ping refused stays as typed, so Hubble's editor opens on it to be mended, or sent again.
    return { value: store.invalid.get(key({ rowId: row.id, columnId: column.id }))?.edit.value ?? valueOf(row, column.id) };
  }
  /**
   * The cell with its state, for Hubble to draw: Status as a dot and a word (but Offline, which is
   * Ping's own purple), a value Ping refused with the reason, and an alert cell left empty as
   * inherited from the Alerts toolbar. Ping sends nothing to a device, so no cell is ever waiting.
   * A cell under a lane's last device is no cell of the sheet.
   */
  function stated(address: SpreadsheetAddress): SpreadsheetCell | null {
    const at = resolve(address);
    // The free row under a lane's last device: empty cells to type a new device into, as on the Button Matrix.
    if (!at) return isFree(address) && FREE_ROW_COLUMNS.includes(splitColumn(address.columnId).columnId) ? { value: "" } : null;
    const { row, column } = at;
    const cell = cellValue(row, column);
    if (column.id === "status") {
      // Online's word is Ping's bold green over Hubble's dot; Offline is all Ping's own purple, with no dot of Hubble's.
      const { tone } = deviceStatus(store.document, row, options.live()[row.id]?.state);
      return tone === null ? cell : { ...cell, status: { tone, text: cell.value } };
    }
    const invalid = store.invalid.get(key({ rowId: row.id, columnId: column.id }));
    if (invalid) return { ...cell, invalid: invalid.message };
    if ((column.id === "over" || column.id === "lost") && ruleText(column.id, cell.value, store.document.settings).inherited)
      return { ...cell, inherited: { from: INHERITED_FROM } };
    return cell;
  }
  /** A lane's devices, and how many of them are slow and do not answer. */
  function laneCounts(lane: Lane) {
    const states = (devicesOf.get(lane.id) ?? []).map(stateOf);
    const count = (state: string) => states.filter((item) => item === state).length;
    return { devices: states.length, slow: count("slow"), offline: count("offline"), checked: states.length - count("not-checked") };
  }
  /** A lane as Hubble draws it: every column on show, folded to Device and the columns the lane keeps. */
  function laneGroup(lane: Lane, counts = laneCounts(lane)): SpreadsheetColumnGroup {
    const settings = store.document.settings;
    const { slow } = counts;
    // The lane's own Pinging switch, off: none of its devices is pinged, whatever the page's switch says.
    const off = lane.paused === true;
    // Amber is slow, and only slow: a device that does not answer is Ping's purple (offlineNote).
    const warning = slow ? `${slow} slow` : "";
    const sending = settings.pinging && !off ? `${settings.sizeBytes} bytes every ${formatInterval(settings.intervalMs)}` : "Paused";
    const all = visibleColumns(store.document, lane);
    const kept = keptOf(lane);
    return {
      id: lane.id,
      label: lane.name,
      columns: all.map((column) => ({ id: columnKey(lane.id, column.id), label: headingOf(column), fill: column.fill })),
      expanded: !lane.collapsed,
      collapsedColumnIds: all.filter((column) => column.id === "name" || kept.includes(column.id)).map((column) => columnKey(lane.id, column.id)),
      separate: true,
      // What needs a look is said beside the lane's name too: the strip is off screen in a long list.
      // A lane whose devices all answer has Hubble's green dot; one with a device that does not answer has Ping's purple count.
      // A paused lane has no status of its own: Hubble's status draws a dot before the name, which moved the name and the
      // switch each time the lane was switched on and off (the owner's report). Its switch, its strip and its devices say Paused.
      ...(off
        ? {}
        : warning
          ? { status: { tone: "attention" as const, text: warning } }
          : counts.checked > 0 && !counts.offline
            ? { status: { tone: "healthy" as const } }
            : {}),
      // One lane says what Ping sends, as the list always did; several lanes each count their own devices, and a paused one says so.
      footer: { text: lanes.length > 1 && !off ? plural(counts.devices, "device") : `${plural(counts.devices, "device")} · ${sending}`, ...(warning ? { warning } : {}) },
      // The lane's own on and off for pinging, at the far right of its header (Hubble's lane switch).
      toggle: { checked: !off, label: `Ping the devices in ${lane.name}` },
    };
  }
  /** The lane as it is saved now: the page's copy may be a draw behind. */
  const laneNow = (id: string) => lanes.find((lane) => lane.id === id);
  /** Hubble's lane header reports a fold or the columns kept: saved as one step, and drawn at once by the store's change. */
  function folded(id: string, next: SpreadsheetColumnGroup) {
    const lane = laneNow(id);
    if (!lane) return;
    const keptShown = next.collapsedColumnIds.map((columnId) => splitColumn(columnId).columnId);
    // A kept column that is hidden just now is not in Hubble's list: it stays kept for when it shows again.
    const keptHidden = keptOf(lane).filter((columnId) => hiddenOf(store.document, lane).includes(columnId));
    const operation = foldLane(store.document, id, !next.expanded, [...keptShown, ...keptHidden]);
    if (operation) store.submit(operation);
    else laneParts.get(id)?.controls?.refresh();
  }
  /** Draws a lane's name and strip again when what they say has changed, and the offline count beside them. */
  function refreshLane(lane: Lane) {
    const parts = laneParts.get(lane.id);
    if (!parts?.controls) return;
    const counts = laneCounts(lane);
    const group = laneGroup(lane, counts);
    const { offline } = counts;
    const said = `${group.label}|${group.expanded}|${group.columns.map((column) => column.id).join(",")}|${group.collapsedColumnIds.join(",")}|${group.footer!.text}|${group.footer!.warning ?? ""}|${offline}|${group.status?.text ?? group.status?.tone ?? ""}|${group.toggle?.checked}`;
    if (said === parts.said) return;
    parts.said = said;
    for (const note of [parts.headOffline, parts.footOffline]) {
      note.hidden = offline === 0;
      note.textContent = offline ? `${offline} offline` : "";
    }
    parts.controls.refresh();
    placeNotes(parts);
  }
  /** The offline counts after Hubble's words in a lane's name and strip, wherever those now end. */
  function placeNotes(parts: LaneParts) {
    placeOffline(parts.headSlot.parentElement!, parts.headSlot, parts.headOffline, watchWords);
    placeOffline(parts.footSlot.parentElement!, parts.footSlot, parts.footOffline, watchWords);
  }
  /** Hubble's elements holding words in the lanes, each watched once for a change in size. */
  const wordsWatched = new WeakSet<Element>();
  const sized = new ResizeObserver(() => laneParts.forEach(placeNotes));
  disposables.push({ dispose: () => sized.disconnect() });
  const watchWords = (words: Element) => {
    if (wordsWatched.has(words)) return;
    wordsWatched.add(words);
    sized.observe(words);
  };
  /** Where a cell is in its lane, for Hubble to draw the plane and round its corners. */
  const mark = (cell: HTMLElement, index: number, count: number, bottom = false) => {
    const words = spreadsheetLaneCell({ column: index, columns: count, bottom });
    if (cell.getAttribute(LANE.cell) !== words) cell.setAttribute(LANE.cell, words);
  };
  /** The 12 px of bare sheet before a lane that is not the first, in every row. */
  function gap(tag: "td" | "th") {
    const cell = document.createElement(tag);
    cell.setAttribute(LANE.gap, "");
    cell.setAttribute("aria-hidden", "true");
    return cell;
  }

  /** The cells of a lane's name and strip, and its own menu button, made once and kept while the lane is on the sheet. */
  function partsOf(lane: Lane): LaneParts {
    const had = laneParts.get(lane.id);
    if (had) return had;
    const headCell = document.createElement("th");
    const headSlot = document.createElement("div");
    const footCell = document.createElement("div");
    const footSlot = document.createElement("div");
    const headOffline = offlineNote("head");
    const footOffline = offlineNote("foot");
    const more = document.createElement("button");
    headCell.scope = "colgroup";
    headCell.className = "lane-head";
    headCell.dataset.laneId = lane.id;
    // The lane's name stays at the top as the list scrolls down.
    pin(headCell);
    headSlot.className = "lane-slot";
    const headLine = laneLine(headSlot, headOffline);
    // The lane's own commands: rename, add a device, move, match, remove. Hubble's header has the fold and the columns kept.
    more.type = "button";
    more.className = "lane-more";
    more.setAttribute("data-hubble-button", "quiet");
    more.dataset.iconOnly = "true";
    more.dataset.hubbleKey = `lane-more:${lane.id}`;
    more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
    more.addEventListener("click", () => {
      const now = laneNow(lane.id);
      if (!now) return;
      activeLaneId = now.id;
      const box = more.getBoundingClientRect();
      menu.open({ x: box.left, y: box.bottom + 2, label: now.name, items: options.laneItems(now) });
    });
    headLine.append(more);
    headCell.append(headLine);
    // A double-click on a lane's name types a new one right there; holding the name still drags the lane.
    headCell.addEventListener("dblclick", (event) => {
      if (event.target instanceof Element && event.target.closest("button, input")) return;
      const now = laneNow(lane.id);
      if (!now) return;
      event.preventDefault();
      const input = document.createElement("input");
      input.type = "text";
      input.className = "lane-rename";
      input.setAttribute("data-hubble-field", "");
      input.dataset.hubbleKey = `lane-rename:${lane.id}`;
      input.maxLength = 64;
      input.autocomplete = "off";
      input.setAttribute("aria-label", "Lane name");
      input.value = now.name;
      let over = false;
      const close = (keep: boolean) => {
        if (over) return;
        over = true;
        const name = input.value.trim();
        input.remove();
        if (keep && name && name !== (laneNow(lane.id)?.name ?? "")) options.onRenameLane(lane.id, name);
      };
      // The field's keys and presses are its own: none reaches the sheet's cells or starts a drag of the lane.
      for (const type of ["pointerdown", "mousedown", "dblclick", "keyup", "keypress", "copy", "cut", "paste"]) input.addEventListener(type, (inner) => inner.stopPropagation());
      input.addEventListener("keydown", (inner) => {
        inner.stopPropagation();
        if (inner.key === "Enter") close(true);
        else if (inner.key === "Escape") close(false);
      });
      input.addEventListener("blur", () => close(true));
      headLine.append(input);
      input.focus();
      input.select();
    });
    footCell.className = "lane-foot";
    footCell.setAttribute(
      "data-hubble-own",
      "A lane's strip on a plane of Ping's own, right under the lane's last device: Hubble's lane footer is one row of the sheet under every lane, and each lane here ends where its own devices do",
    );
    footSlot.className = "lane-slot";
    const footLine = laneLine(footSlot, footOffline);
    // + Device at the end of the lane's strip: a new device at the lane's end, as the free row above it makes one.
    const add = document.createElement("button");
    add.type = "button";
    add.className = "lane-add-device";
    add.setAttribute("data-hubble-button", "quiet");
    add.dataset.hubbleKey = `lane-add-device:${lane.id}`;
    add.setAttribute("aria-label", `Add a device to ${lane.name}`);
    add.textContent = "+ Device";
    add.addEventListener("click", () => options.onInsert(lane.id, null));
    footLine.append(add);
    footCell.append(footLine);
    // Hubble's words in the lane change as it draws them, move as it places them and shorten as the
    // line narrows: the offline counts follow in the same frame.
    const moved = new MutationObserver(() => placeNotes(parts));
    for (const slot of [headSlot, footSlot]) {
      moved.observe(slot, { subtree: true, childList: true, characterData: true, attributes: true });
      sized.observe(slot);
    }
    const parts: LaneParts = {
      head: headCell,
      headSlot,
      foot: footCell,
      footSlot,
      headOffline,
      footOffline,
      more,
      said: "",
      gone: false,
      stop() {
        parts.gone = true;
        moved.disconnect();
        for (const slot of [headSlot, footSlot]) sized.unobserve(slot);
        parts.controls?.dispose();
      },
    };
    laneParts.set(lane.id, parts);
    void mountSpreadsheetColumnGroup({
      root: headSlot,
      footer: footSlot,
      getGroup: () => laneGroup(laneNow(lane.id) ?? lane),
      onChange: (next) => {
        // The lane's switch: its devices paused, or pinged again. A fold arrives with the switch as it was.
        const now = laneNow(lane.id);
        if (now && next.toggle && next.toggle.checked === (now.paused === true)) options.onPauseLane(lane.id, !next.toggle.checked);
        else folded(lane.id, next);
      },
      onError: (error) => options.onError(error.message),
    })
      .then((controls) => {
        if (parts.gone || disposed) controls.dispose();
        else {
          parts.controls = controls;
          placeNotes(parts);
        }
      })
      .catch((error: unknown) => options.onError(error instanceof Error ? error.message : String(error)));
    return parts;
  }

  function submit(edits: readonly SpreadsheetEdit[], expected?: string): boolean {
    // A cell under a lane's last device holds nothing to change; a device another window took off is gone from its slot.
    const fresh = new Map<string, Record<string, string>>();
    const onDevices = edits.flatMap((edit) => {
      const at = resolve(edit);
      if (at) return [{ rowId: at.row.id, columnId: at.column.id, value: edit.value }];
      // Typed, pasted or filled into a lane's free row: a new device at the lane's end, with those values.
      const { laneId, columnId } = splitColumn(edit.columnId);
      if (isFree(edit) && FREE_ROW_COLUMNS.includes(columnId) && edit.value.trim()) fresh.set(laneId, { ...fresh.get(laneId), [columnId]: edit.value });
      return [];
    });
    for (const [laneId, values] of fresh) options.onCreate(laneId, values);
    const changes: CellEdit[] = cellEdits(store.document, onDevices, expected);
    // Putting back the saved value is no change to save, but it does settle a red draft in that cell.
    for (const change of changes)
      if (change.value === change.expected && store.invalid.has(key(change))) store.discard(change.rowId, change.columnId);
    const real = changes.filter((change) => change.value !== change.expected);
    return real.length ? store.submit({ kind: "edit", edits: real }) : true;
  }

  const corner = gap("th");
  corner.rowSpan = 2;
  pin(corner);
  freeze(corner, 0);
  const addLane = document.createElement("button");
  addLane.type = "button";
  addLane.setAttribute("data-hubble-button", "quiet");
  addLane.dataset.hubbleKey = "lane-add";
  addLane.setAttribute("aria-label", "Add lane");
  addLane.textContent = "+ Lane";
  addLane.addEventListener("click", () => options.onAddLane());
  const gutterTrack = document.createElement("col");
  gutterTrack.style.width = `${GUTTER}px`;

  /** Reads the sheet's lanes, the columns each shows and the devices under each. Returns whether the columns changed. */
  function readLayout(): boolean {
    lanes = options.lanes();
    shownOf = new Map(lanes.map((lane) => [lane.id, laneColumns(store.document, lane)]));
    const onSheet = options.rows();
    devicesOf = new Map(lanes.map((lane) => [lane.id, onSheet.filter((row) => laneOf(store.document, row) === lane.id)]));
    if (!activeLaneId || !lanes.some((lane) => lane.id === activeLaneId)) activeLaneId = lanes[0]?.id;
    const next = lanes.map((lane) => `${lane.id}:${shownOf.get(lane.id)!.map((column) => column.id).join(",")}`).join(";");
    if (next === layoutKey) return false;
    layoutKey = next;
    return true;
  }
  /** With one lane, Device stays at the left as the list scrolls sideways, as it always has. */
  const freezesName = () => lanes.length === 1;

  /** A sheet of one lane with no device shows its own words, with no free row and no strip. */
  const bare = () => lanes.length === 1 && devicesOf.get(lanes[0]!.id)!.length === 0;
  /**
   * The sheet's rows: the most devices any lane has, and one more, since every lane has a free
   * row under its last device. One further row, no row of the sheet, holds the longest lane's strip.
   */
  const deviceRows = () => (bare() ? 0 : Math.max(0, ...lanes.map((lane) => devicesOf.get(lane.id)!.length)) + 1);
  /**
   * One row of the grid: its number, then for each lane (with a gap before every lane but the
   * first) its device's cells, then its free row, and past that bare sheet across the lane, which
   * in the first such row holds the lane's strip.
   */
  function buildRow(index: number): HTMLTableRowElement {
    const tr = document.createElement("tr");
    // A row that holds a device of some lane says so, for the page's stylesheet and its checks.
    if (lanes.some((lane) => index < devicesOf.get(lane.id)!.length)) tr.className = "device-row";
    // Bare sheet at the left of the first lane, in every row.
    const number = gap("td");
    freeze(number, 0);
    tr.append(number);
    for (const [at, lane] of lanes.entries()) {
      if (at > 0) tr.append(gap("td"));
      const shown = shownOf.get(lane.id)!;
      // The lane's devices, then its free row.
      const count = devicesOf.get(lane.id)!.length + 1;
      if (index >= count) {
        const under = gap("td");
        under.className = "lane-under";
        under.colSpan = shown.length;
        under.dataset.laneId = lane.id;
        if (index === count) under.append(partsOf(lane).foot);
        tr.append(under);
        continue;
      }
      for (const [position, column] of shown.entries()) {
        const cell = tr.insertCell();
        const columnId = columnKey(lane.id, column.id);
        mark(cell, position, shown.length);
        cell.setAttribute("role", "gridcell");
        cell.dataset.laneId = lane.id;
        cell.dataset.columnId = column.id;
        cell.dataset.hubbleRow = slotId(index);
        cell.dataset.hubbleColumn = columnId;
        if (column.id === "name" && freezesName()) freeze(cell, GUTTER, true);
        if (index === count - 1) {
          cell.dataset.free = "true";
          const typed = FREE_ROW_COLUMNS.includes(column.id);
          cell.setAttribute("aria-readonly", String(!typed));
          if (typed) cell.setAttribute("aria-label", `${column.label} of a new device in ${lane.name}`);
        }
        cells.set(`${slotId(index)}/${columnId}`, cell);
      }
    }
    // Bare sheet after the last lane, under its + Lane button.
    const end = gap("td");
    end.colSpan = 2;
    tr.append(end);
    return tr;
  }

  /** Rebuilds the headers, the tracks and every row's cells when the lanes or the columns they show change. */
  function buildColumns() {
    headers.clear();
    columnTracks.clear();
    cells.clear();
    rows.length = 0;
    const lanesHead: HTMLElement[] = [corner];
    const names: HTMLElement[] = [];
    const cols: HTMLElement[] = [gutterTrack];
    for (const [at, lane] of lanes.entries()) {
      const parts = partsOf(lane);
      const shown = shownOf.get(lane.id)!;
      if (at > 0) {
        lanesHead.push(gap("th"));
        names.push(gap("th"));
        const track = document.createElement("col");
        track.style.width = "var(--hubble-lane-gap)";
        cols.push(track);
      }
      parts.head.colSpan = shown.length;
      parts.head.setAttribute(LANE.cell, spreadsheetLaneCell({ column: 0, columns: 1, top: true }));
      lanesHead.push(parts.head);
      for (const [position, column] of shown.entries()) {
        const columnId = columnKey(lane.id, column.id);
        const th = document.createElement("th");
        th.scope = "col";
        th.dataset.laneId = lane.id;
        th.dataset.columnId = column.id;
        // In a lane a heading has no place words: the lane's name above it has the corners.
        th.setAttribute(SHEET.columnHeading, "");
        th.dataset.hubbleColumn = columnId;
        pin(th);
        if (column.id === "name" && freezesName()) freeze(th, GUTTER, true);
        mark(th, position, shown.length);
        headers.set(columnId, th);
        names.push(th);
        const track = document.createElement("col");
        columnTracks.set(columnId, track);
        cols.push(track);
      }
    }
    // After the last lane: + Lane, on bare sheet, as wide as its button.
    const addCell = gap("th");
    addCell.className = "lane-add";
    addCell.colSpan = 2;
    addCell.removeAttribute("aria-hidden");
    pin(addCell);
    addCell.append(addLane);
    lanesHead.push(addCell);
    const addNames = gap("th");
    addNames.colSpan = 2;
    names.push(addNames);
    for (const width of ["var(--hubble-lane-gap)", `${ADD_LANE_WIDTH}px`]) {
      const track = document.createElement("col");
      track.style.width = width;
      cols.push(track);
    }
    laneRow.replaceChildren(...lanesHead);
    headerRow.replaceChildren(...names);
    tracks.replaceChildren(...cols);
    body.replaceChildren();
    rowsKey = "";
    // The lanes that left the sheet give up their headers.
    for (const [id, parts] of laneParts)
      if (!lanes.some((lane) => lane.id === id)) {
        parts.stop();
        laneParts.delete(id);
      }
  }
  /** Builds the rows again when a lane has more or fewer devices than it was drawn with: each lane ends under its own last device. */
  function fitRows() {
    const next = bare() ? "bare" : lanes.map((lane) => devicesOf.get(lane.id)!.length).join(",");
    if (next !== rowsKey || !rows.length === !bare()) {
      rowsKey = next;
      cells.clear();
      rows.length = 0;
      const count = bare() ? 0 : deviceRows() + 1;
      // (deviceRows counts each lane's free row; the one further row holds the longest lane's strip.)
      for (let index = 0; index < count; index++) rows.push(buildRow(index));
      body.replaceChildren(...rows);
    }
    drawn = rows.slice(0, deviceRows()).map((_tr, index) => slotId(index));
  }

  // Draw the saved lanes and rows before mounting, so every control finds its cells.
  readLayout();
  buildColumns();
  fitRows();
  const controls: SpreadsheetControls = await mountSpreadsheetControls({
    root: table,
    viewport,
    extendedEditing: true,
    workbookEditing: true,
    getRows: () => drawn,
    getColumns: gridColumns,
    cellStates: true,
    // Hubble's own editor on Device, IP Address and the two alert cells: typing, Enter, F2, a
    // double press or Edit cell opens it on the cell; Enter, Tab, Escape and a press elsewhere close it.
    cellEditor: true,
    // The text size is this list's own saved setting; Hubble draws it, in its rows (see render).
    ...(view().textSize !== undefined ? { textSize: view().textSize } : {}),
    getCell: stated,
    onEditStart({ address }) {
      const at = resolve(address);
      if (at) typingFrom = { key: key(address), expected: valueOf(at.row, at.column.id) };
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
      if (!address) return;
      activeLaneId = splitColumn(address.columnId).laneId;
      const at = resolve(address);
      if (at) options.onSelect(at.row.id);
    },
    onHistory(direction) {
      const at = active ? resolve(active) : undefined;
      if (at && store.invalid.has(key({ rowId: at.row.id, columnId: at.column.id }))) {
        store.discard(at.row.id, at.column.id);
        return;
      }
      store.history(direction === "redo");
    },
    onError: (error) => options.onError(error.message),
  });
  disposables.push(controls);
  {
    // Each lane's name and strip stay in the window while the list scrolls sideways.
    // Each line is as wide as the part of its lane the window shows, so the lane's own menu button, at
    // the line's end, is never off the window's right edge while any of the lane is on show.
    const fit = () => {
      const from = viewport.scrollLeft / laid + GUTTER;
      const to = (viewport.scrollLeft + viewport.clientWidth) / laid;
      for (const parts of laneParts.values()) {
        const left = parts.head.offsetLeft;
        const whole = parts.head.offsetWidth;
        if (!whole) continue;
        const start = Math.max(left, from);
        const width = `${Math.round(Math.min(whole, Math.max(LANE_LINE_MIN, Math.min(left + whole, to) - start)))}px`;
        for (const line of [parts.headSlot.parentElement!, parts.footSlot.parentElement!]) if (line.style.width !== width) line.style.width = width;
      }
    };
    const watch = new ResizeObserver(fit);
    watch.observe(viewport);
    viewport.addEventListener("scroll", fit, { passive: true });
    disposables.push({ dispose: () => (watch.disconnect(), viewport.removeEventListener("scroll", fit)) });
    refitLane = fit;
  }

  const menu = await createSpreadsheetContextMenu({ root: table, onError: (error) => options.onError(error.message) });
  disposables.push(menu);
  table.addEventListener("contextmenu", (event) => {
    const target = (event.target as Element).closest<HTMLTableCellElement>("td,th");
    if (!target) return;
    const laneId = target.dataset.laneId;
    const columnId = target.dataset.columnId;
    const slot = target.dataset.hubbleRow;
    const lane = laneId ? laneNow(laneId) : undefined;
    if (!slot) {
      // A column header: hide it in its lane, unless it is the device's name.
      if (!columnId || columnId === "name" || !target.hasAttribute(SHEET.columnHeading)) return;
      event.preventDefault();
      menu.open({
        x: event.clientX,
        y: event.clientY,
        label: headingOf(columnOf(columnId)!),
        items: [
          {
            id: "hide",
            label: "Hide column",
            run: () => {
              if (!lane) return;
              const operation = setLanesHidden(store.document, new Map([[lane.id, [...hiddenOf(store.document, lane), columnId]]]));
              if (operation) store.submit(operation);
            },
          },
        ],
      });
      return;
    }
    if (!lane || !columnId) return;
    event.preventDefault();
    const peers = devicesOf.get(lane.id) ?? [];
    const index = slotIndex(slot);
    const row = peers[index];
    if (!row) {
      // Under the lane's last device: a new one goes at its end.
      menu.open({ x: event.clientX, y: event.clientY, label: lane.name, items: [{ id: "add", label: "Add device", icon: "add", run: () => options.onInsert(lane.id, null) }] });
      return;
    }
    // Remove and Move act on everything selected when the click is inside the selection, and on this device alone when it isn't.
    const selected = selectedRowIds();
    const targets = selected.includes(row.id) ? selected : [row.id];
    const column = columnOf(columnId);
    const several = targets.length > 1;
    const others = lanes.filter((item) => item.id !== lane.id);
    const move = (direction: -1 | 1) => {
      const operation = moveRowInLane(store.document, row.id, direction);
      if (operation && store.submit(operation)) select(row.id, columnId);
    };
    menu.open({
      x: event.clientX,
      y: event.clientY,
      label: several ? `${targets.length} devices` : valueOf(row, "name") || "Device",
      items: [
        // Opens Hubble's editor on the cell, as F2 does, with the keyboard in it.
        ...(column && !column.live && column.id !== "enabled"
          ? [{ id: "edit", label: "Edit cell", run: () => void controls.editCell({ rowId: slot, columnId: columnKey(lane.id, column.id) }) }]
          : []),
        ...(store.invalid.has(`${row.id}/${columnId}`) ? [{ id: "discard", label: "Discard invalid draft", run: () => store.discard(row.id, columnId) }] : []),
        { id: "above", label: "Add device above", icon: "add" as const, run: () => options.onInsert(lane.id, row.id) },
        { id: "below", label: "Add device below", icon: "add" as const, run: () => options.onInsert(lane.id, peers[index + 1]?.id ?? null) },
        { separator: true as const },
        ...(several
          ? []
          : [
              { id: "up", label: "Move up", disabled: index === 0, run: () => move(-1) },
              { id: "down", label: "Move down", disabled: index === peers.length - 1, run: () => move(1) },
            ]),
        ...(others.length
          ? [
              {
                id: "to-lane",
                label: several ? `Move ${targets.length} devices to` : "Move to",
                items: others.map((item) => ({
                  id: `to-lane:${item.id}`,
                  label: item.name,
                  run: () => {
                    const operation = moveRowsToLane(store.document, targets, item.id);
                    if (operation) store.submit(operation);
                  },
                })),
              },
            ]
          : []),
        { separator: true as const },
        { id: "remove", label: several ? `Remove ${targets.length} devices` : "Remove device", icon: "delete" as const, danger: true, run: () => options.onRemove(targets) },
      ],
    });
  });

  const resize = await mountSpreadsheetResize({
    root: table,
    viewport,
    getScale: () => zoom,
    getItems: () => [
      // A column is as wide in every lane, so any lane's heading drags the width for all of them.
      ...lanes.flatMap((lane) =>
        shownOf
          .get(lane.id)!
          .filter((column) => headers.has(columnKey(lane.id, column.id)))
          .map((column) => ({
            id: columnKey(lane.id, column.id),
            label: headingOf(column),
            axis: "column" as const,
            header: headers.get(columnKey(lane.id, column.id))!,
            size: widthOf(column.id),
            min: 50,
            max: 1200,
          })),
      ),
    ],
    onResize: (item, size) => store.submit(resizeChange(store.document, "column", splitColumn(item.id).columnId, size)),
  });
  disposables.push(resize);

  // A lane is dragged by its name to another place among the sheet's lanes: hold it, then move it sideways.
  // A device is dragged by the grip at the left edge of its name to another place in its lane: hold it, then move it up or down.
  const reorder = await mountSpreadsheetReorder({
    root: table,
    getItems: () => [
      ...(lanes.length < 2
        ? []
        : lanes.flatMap((lane) => {
            const parts = laneParts.get(lane.id);
            if (!parts) return [];
            const own = [...table.querySelectorAll<HTMLElement>(`tr.names > th[data-lane-id="${CSS.escape(lane.id)}"], tbody td[data-lane-id="${CSS.escape(lane.id)}"]`)];
            return [{ id: lane.id, label: lane.name, axis: "column" as const, handle: parts.head, elements: [parts.head, ...own, parts.foot] }];
          })),
      // Each lane's devices move among themselves only (scope): Move to, in a device's menu, changes its lane.
      ...lanes.flatMap((lane) => {
        const shown = shownOf.get(lane.id)!;
        const devices = devicesOf.get(lane.id)!;
        if (devices.length < 2) return [];
        return devices.flatMap((row, index) => {
          const own = shown.map((column) => cells.get(`${slotId(index)}/${columnKey(lane.id, column.id)}`)).filter((cell): cell is HTMLTableCellElement => !!cell);
          const name = cells.get(`${slotId(index)}/${columnKey(lane.id, "name")}`);
          const handle = name ? ensureGrip(name) : undefined;
          return handle ? [{ id: row.id, label: valueOf(row, "name"), axis: "row" as const, scope: lane.id, handle, elements: own }] : [];
        });
      }),
    ],
    getSelectedRows: () => [],
    onSelect(item, extend) {
      // A press on a lane's name selects nothing. A press on a device's grip selects its name, and
      // with Shift the range from the active cell to it, as a press on the cell does.
      if (item.axis !== "row") return;
      const address = addressOf(item.id, "name");
      if (!address) return;
      if (extend && active) controls.select(active, address);
      else controls.select(address);
    },
    onMove(move) {
      const id = move.ids[0];
      if (!id) return;
      // A device dropped last in its lane goes after every device: its lane's order is the list's order.
      const operation = move.axis === "row" ? moveRows(store.document, move.ids, move.beforeId) : moveLaneBefore(store.document, id, move.beforeId);
      if (operation) store.submit(operation);
    },
    onError: (error) => options.onError(error.message),
  });
  disposables.push(reorder);

  // A window shorter than the page keeps the sheet's headings and two rows in the pane's work area, at the zoom the sheet is
  // laid out at (frontend.css reads --work-area-room).
  const area = viewport.closest<HTMLElement>(".work-area");
  const room = area ? keepSpreadsheetRoom({ root: table, area, property: "--work-area-room" }) : undefined;
  if (room) disposables.push(room);

  /**
   * Pan and zoom, as on the Button Matrix: a pinch or Control-scroll about the pointer, and
   * Hubble's zoom control under the list. Each sheet has its own zoom, which Hubble keeps on this
   * Mac under the sheet's ID and opens the sheet at, so a tab switched to in this pane is drawn at
   * its own: the pane's one viewport is told the new sheet's ID (`showSheet`), keeps the old
   * sheet's zoom under its ID and lays the list out at the new one's in the same task. A dispose
   * and a new mount drew the list at 100% for a frame on each switch.
   */
  const rezoom = (ratio: number, at: number) => {
    zoom = ratio;
    laid = at;
    room?.zoom(at);
    refitLane();
    controls.refresh();
    resize.refresh();
    reorder.refresh();
  };
  const mountZoom = (id: string) =>
    mountSpreadsheetViewport({ root: table, viewport, sheet: id, zoomControl: options.zoomSlot, onZoom: rezoom });
  /** The sheet the pane shows: the one the viewport keeps the zoom under. */
  let zoomSheet = options.sheet();
  const zoomControls: SpreadsheetViewportControls = await mountZoom(zoomSheet);
  /** After a draw: when the pane now shows another sheet, its viewport follows in the same task. */
  function followSheet() {
    const sheet = options.sheet();
    if (disposed || sheet === zoomSheet) return;
    zoomSheet = sheet;
    zoomControls.showSheet(sheet);
  }
  disposables.push({ dispose: () => zoomControls.dispose() });

  /** The devices the operator has selected: every device with a selected cell, in list order. */
  function selectedRowIds(): string[] {
    const withCells = new Set<string>();
    for (const cell of table.querySelectorAll<HTMLElement>('td[data-hubble-spreadsheet-selected="true"], td[data-hubble-spreadsheet-active="true"]'))
      if (cell.dataset.deviceId) withCells.add(cell.dataset.deviceId);
    return options.rows().map((row) => row.id).filter((id) => withCells.has(id));
  }
  /** Selects a device's cell, wherever its lane has put it. */
  function select(deviceId: string, columnId: string, focus = true) {
    const address = addressOf(deviceId, columnId);
    if (address) void controls.select(address, undefined, focus ? undefined : { focus: false });
  }

  /** Writes ping results into their cells. It never touches an editable cell, so typing is never interrupted. */
  function renderLive(drawing = false) {
    if (disposed) return;
    const live = options.live();
    let states = "";
    for (const lane of lanes) {
      const shown = shownOf.get(lane.id)!;
      for (const [index, row] of devicesOf.get(lane.id)!.entries()) {
        const on = devicePinged(store.document, row);
        const summary = live[row.id];
        const limit = rulesOf(row, store.document.settings).overMs;
        const state = stateOf(row);
        // A lane paused while a device was never checked keeps its state and changes its words (Paused), so both count.
        states += `${row.id}:${state}:${deviceStatus(store.document, row, summary?.state).text},`;
        for (const column of shown) {
          if (!column.live) continue;
          const cell = cells.get(`${slotId(index)}/${columnKey(lane.id, column.id)}`);
          if (!cell) continue;
          if (column.id === "strip") {
            const canvas = cell.firstElementChild instanceof HTMLCanvasElement ? cell.firstElementChild : undefined;
            if (canvas) drawStrip(canvas, on ? summary?.strip : undefined, limit, store.document.view.bands);
            continue;
          }
          const text = liveText(row, column.id);
          if (column.id === "status") {
            const { own } = deviceStatus(store.document, row, summary?.state);
            writeWords(cell, text, own ? [own] : []);
          }
          // Now: the answer time in the colour its bar is drawn in, from the Colors editor's times or the alert limit.
          else if (column.id === "now" && text && summary?.now !== null && summary?.now !== undefined) writeWords(cell, text, ["level"], answerColor(store.document, row, summary.now));
          else writeWords(cell, text, isOff(row) ? ["off"] : []);
        }
      }
      refreshLane(lane);
    }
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
    const value = cellValue(row, column);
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
  /** Every cell of the grid: a device's cells say what they hold, and a cell under a lane's last device is left bare. */
  function paintCells() {
    for (const lane of lanes) {
      const shown = shownOf.get(lane.id)!;
      const devices = devicesOf.get(lane.id)!;
      for (let index = 0; index < rows.length; index++) {
        const row = devices[index];
        for (const column of shown) {
          const cell = cells.get(`${slotId(index)}/${columnKey(lane.id, column.id)}`);
          if (!cell) continue;
          if (!row) {
            // The free row: bare until something is typed in it.
            if (cell.childNodes.length) cell.replaceChildren();
            continue;
          }
          if (cell.dataset.deviceId !== row.id) {
            // Another device is in this place now: what the cell held was the last one's.
            cell.dataset.deviceId = row.id;
            delete cell.dataset.words;
            cell.replaceChildren();
          }
          cell.setAttribute("aria-readonly", String(!!column.live));
          if (column.id === "strip") {
            cell.classList.add("strip");
            if (!(cell.firstElementChild instanceof HTMLCanvasElement)) cell.replaceChildren(document.createElement("canvas"));
          }
          paint(row, column, cell);
          // The grip a device is dragged by, while its lane has another device to move it among.
          if (column.id === "name" && devices.length > 1) ensureGrip(cell);
        }
      }
    }
  }

  /** Whether one of Hubble's editors is open on a cell. Rows and columns stay as they are until it closes, so that cell never moves. */
  const typing = () => !!controls.editing();
  /** The list's text size, as Hubble draws it: the saved size, or Hubble's own. An open editor follows it. */
  const drawTextSize = () => controls.setTextSize(view().textSize ?? controls.metrics().baseTextSize);
  /** While a cell is being typed in, other windows' saves change only the text of the other cells. */
  function renderValues() {
    drawTextSize();
    // Each device stays in the cell it is drawn in, with what it holds now: a device another window
    // added, moved or took off changes the rows only once the editor closes.
    const now = new Map(store.document.devices.map((row) => [row.id, row]));
    for (const [laneId, list] of devicesOf) devicesOf.set(laneId, list.map((row) => now.get(row.id) ?? row));
    for (const lane of lanes) {
      const shown = shownOf.get(lane.id)!;
      for (const [index, row] of devicesOf.get(lane.id)!.entries())
        for (const column of shown) {
          const cell = cells.get(`${slotId(index)}/${columnKey(lane.id, column.id)}`);
          if (cell && cell.dataset.deviceId === row.id) {
            paint(row, column, cell);
            if (column.id === "name" && devicesOf.get(lane.id)!.length > 1) ensureGrip(cell);
          }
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
    if (readLayout()) buildColumns();
    fitRows();
    let width = GUTTER;
    for (const [at, lane] of lanes.entries()) {
      if (at > 0) width += 12;
      const shown = shownOf.get(lane.id)!;
      for (const [position, column] of shown.entries()) {
        const columnId = columnKey(lane.id, column.id);
        const columnWidth = widthOf(column.id);
        columnTracks.get(columnId)!.style.width = `${columnWidth}px`;
        width += columnWidth;
        const header = headers.get(columnId)!;
        const heading = headingOf(column);
        if (header.textContent !== heading) header.textContent = heading;
        // With no device on a sheet of one lane the column names end the lane: the sheet's own words stand under them.
        mark(header, position, shown.length, bare());
      }
    }
    table.style.width = `${width + 12 + ADD_LANE_WIDTH}px`;
    paintCells();
    renderLive(true);
    controls.refresh();
    resize.refresh();
    reorder.refresh();
    followSheet();
    refitLane();
  }

  const unsubscribe = store.subscribe(render);
  render();
  return {
    refresh: render,
    refreshLive: () => renderLive(),
    /** Selects a device's cell; a column its lane does not show just now selects its name. */
    select,
    /** When a column is about to be hidden: a selection in it moves to the device's name, without taking the keyboard. */
    leaveColumn(columnId: string, laneId?: string) {
      const at = active ? resolve(active) : undefined;
      if (at && at.column.id === columnId && (laneId === undefined || at.laneId === laneId)) select(at.row.id, "name", false);
    },
    /** The devices selected: every device with a selected cell. */
    selectedRows: selectedRowIds,
    /** The lane last worked in, which Add device and the Devices box work on: the first until one is. */
    activeLane: () => (activeLaneId && lanes.some((lane) => lane.id === activeLaneId) ? activeLaneId : lanes[0]?.id),
    /** Makes a lane the one Add device and the Devices box work on. */
    setActiveLane(id: string) {
      activeLaneId = id;
    },
    /** The list's sizes at the text size it is drawn at (Hubble's). */
    metrics: () => controls.metrics(),
    dispose() {
      disposed = true;
      unsubscribe();
      for (const parts of laneParts.values()) parts.stop();
      for (const control of disposables.reverse()) control.dispose();
    },
  };
}
