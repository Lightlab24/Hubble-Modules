import {
  createSpreadsheetContextMenu,
  mountSpreadsheetControls,
  mountSpreadsheetReorder,
  mountSpreadsheetResize,
  mountSpreadsheetViewport,
  type SpreadsheetAddress,
  type SpreadsheetCell,
  type SpreadsheetCellStatus,
  type SpreadsheetControls,
  type SpreadsheetEdit,
} from "@hubble/module-sdk/spreadsheet-controls";
import type { Statuses } from "./backend.js";
import { cellEdits, resizeChange } from "./changes.js";
import type { DraftStore } from "./draft-store.js";
import { columns, idleStatus, moveRows, valueOf, whenInUseChoices, type CellEdit, type MonitorRow } from "./model.js";

/** The dot Hubble draws before each Status word. A monitor never contacted has the quiet one. */
const STATUS_TONES: Record<string, SpreadsheetCellStatus["tone"]> = { ok: "healthy", held: "attention", failed: "failure" };

export interface GridOptions {
  readonly table: HTMLTableElement;
  readonly viewport: HTMLElement;
  readonly store: DraftStore;
  statuses(): Statuses;
  onInsert(beforeId: string | null): void;
  onRemove(rowId: string): void;
  onError(message: string): void;
}

const GUTTER = 34;
/**
 * The height Hubble draws a sheet row at, which is also the shortest row a resize can make. Read from
 * Hubble's published name, so a change in Hubble reaches this sheet: only a row the operator resized
 * carries a height of its own.
 */
const sheetRowHeight = () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--hubble-sheet-row-height")) || 0;
/** Hubble's own text editor for a cell: one input in its layer over the grid. */
const EDITOR = ".hubble-spreadsheet-cell-editor";
/** Edit cell opens Hubble's editor the way F2 does: the SDK has no call that opens it yet. */
const openEditor = (table: HTMLElement) => table.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
/** The columns typed into: Monitor, IP address and Port. The others are a check, a choice or read only. */
const TYPED = new Set(["name", "host", "port"]);
/** The text size a new list starts at (model.ts), which shows the sheet at Hubble's own size. */
const DEFAULT_TEXT_SIZE = 13;
/**
 * The toolbar's text size, as a scale on the sheet's wrapper. A sheet Hubble draws keeps Hubble's
 * text size (--hubble-sheet-cell-text-size), so the size scales the whole sheet: at the default it is
 * Hubble's sheet exactly, and each step up or down scales it by one part in 13. Relative on purpose,
 * so the sheet follows when Hubble changes its text size.
 */
function textScale(table: HTMLElement, size: number | undefined) {
  const scale = (size ?? DEFAULT_TEXT_SIZE) / DEFAULT_TEXT_SIZE;
  const wrapper = table.parentElement;
  if (wrapper?.classList.contains("sheet-scale") && wrapper.style.zoom !== String(scale)) wrapper.style.zoom = String(scale);
  return scale;
}
const key = (address: SpreadsheetAddress) => `${address.rowId}/${address.columnId}`;
/** Writes an attribute only when it changes, so a status update leaves every other cell untouched. */
const setAttribute = (element: Element, name: string, value: string) => {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
};
// One stable provider, so the shared choice editor isn't rebuilt on every refresh.
const whenInUseProvider = async (query: string, signal: AbortSignal) => {
  signal.throwIfAborted();
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return whenInUseChoices.filter((choice) => words.every((word) => `${choice.label} ${choice.value}`.toLowerCase().includes(word)));
};

/**
 * The monitor list: the page's own table, marked as a sheet so Hubble draws it (the page kit) and
 * edited through Hubble's shared spreadsheet controls. Cells, headings, selection, the text
 * editor, the choice list, check circles, menus, resize, row moves and zoom are the same as in the
 * Button Matrix. Hubble also draws each cell's state: Status as a dot and a word, and a value that
 * was not saved in the failure colour with its reason. The page gives the rows, the values and
 * the column widths.
 */
export async function createMonitorGrid(options: GridOptions) {
  const { table, viewport, store } = options;
  const rowHeight = sheetRowHeight();
  const tracks = table.querySelector("colgroup")!;
  const head = table.createTHead();
  const headerRow = head.insertRow();
  const body = table.createTBody();
  const rows = new Map<string, HTMLTableRowElement>();
  const cells = new Map<string, HTMLTableCellElement>();
  const headers = new Map<string, HTMLTableCellElement>();
  const disposables: { dispose(): void }[] = [];
  let active: SpreadsheetAddress | undefined;
  /** The cell Hubble's text editor is open on, and what that cell held when the typing began. */
  let typed: { address: SpreadsheetAddress; expected: string } | undefined;
  let disposed = false;
  let zoom = 1;
  /** The toolbar text size's scale on the sheet (textScale). */
  let scaled = 1;
  /** The monitors drawn, in order. The shared controls are told only of these, so they always match the cells on screen. */
  let drawn: string[] = store.document.monitors.map((row) => row.id);
  /** A save arrived while a cell was being typed in, so the rows wait until it is finished. */
  let deferred: ReturnType<typeof setTimeout> | undefined;
  /** What each cell last showed, so a redraw writes only the cells whose text changed. */
  const shown = new WeakMap<HTMLTableCellElement, string>();

  const view = () => store.document.view;
  const widthOf = (columnId: string) => view().widths[columnId] ?? columns.find((column) => column.id === columnId)!.width;
  const rowOf = (id: string) => store.document.monitors.find((row) => row.id === id);
  /** The monitors on screen that are still on the list. */
  const drawnRows = () => drawn.map(rowOf).filter((row): row is MonitorRow => !!row && rows.has(row.id));

  function statusOf(row: MonitorRow) {
    const status = options.statuses()[row.id];
    return status && status.host === valueOf(row, "host") && status.port === valueOf(row, "port") ? status : undefined;
  }

  function cellValue(address: SpreadsheetAddress): SpreadsheetCell | null {
    const row = rowOf(address.rowId);
    if (!row) return null;
    switch (address.columnId) {
      case "name":
      case "host":
      case "port":
        return { value: valueOf(row, address.columnId) };
      case "enabled":
        return { value: valueOf(row, "enabled"), kind: "boolean" };
      case "whenInUse":
        return { value: valueOf(row, "whenInUse"), choices: whenInUseProvider };
      case "status": {
        const status = statusOf(row);
        const text = status?.text ?? idleStatus(row);
        const tone = status ? STATUS_TONES[status.tone]! : text === "Needs an IP address" ? "attention" : "off";
        return { value: text, readOnly: true, status: { tone, text } };
      }
      default:
        return null;
    }
  }
  /** Why a cell's value was not saved, in the words the pointer and a screen reader are given. */
  const reasonOf = (address: SpreadsheetAddress) => {
    const invalid = store.invalid.get(key(address));
    return invalid ? (invalid.refused ? `Not saved: ${invalid.message}` : invalid.message) : "";
  };
  /** The cell with its state, for Hubble to draw: what was typed and not saved stays, with the reason. */
  function stated(address: SpreadsheetAddress): SpreadsheetCell | null {
    const cell = cellValue(address);
    const invalid = store.invalid.get(key(address));
    return cell && invalid ? { ...cell, value: invalid.edit.value, invalid: reasonOf(address) } : cell;
  }

  function submit(edits: readonly SpreadsheetEdit[], expected?: string): boolean {
    // Another window can take a monitor off while its cell is being typed in here.
    if (edits.some((edit) => !rowOf(edit.rowId))) options.onError("That monitor is no longer on the list, so what you typed wasn't kept.");
    const changes: CellEdit[] = cellEdits(store.document, edits, expected);
    // Putting back the saved value is no change to save, but it does settle a red draft in that cell.
    for (const change of changes)
      if (change.value === change.expected && store.invalid.has(key(change))) store.discard(change.rowId, change.columnId);
    const real = changes.filter((change) => change.value !== change.expected);
    return real.length ? store.submit({ kind: "edit", edits: real }) : true;
  }

  // Header: the row-number corner, then one header per column.
  const corner = document.createElement("th");
  corner.setAttribute("data-hubble-corner", "");
  corner.setAttribute("data-hubble-pinned", "");
  corner.setAttribute("aria-label", "Monitor rows");
  headerRow.append(corner);
  const gutterTrack = document.createElement("col");
  gutterTrack.style.width = `${GUTTER}px`;
  tracks.append(gutterTrack);
  const columnTracks = new Map<string, HTMLTableColElement>();
  for (const [index, column] of columns.entries()) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = column.label;
    th.dataset.columnId = column.id;
    // The heading row is one band, with the sheet's corners at its two ends.
    th.setAttribute("data-hubble-column-heading", index === 0 ? "start" : index === columns.length - 1 ? "end" : "");
    th.setAttribute("data-hubble-column", column.id);
    th.setAttribute("data-hubble-pinned", "");
    headers.set(column.id, th);
    headerRow.append(th);
    const track = document.createElement("col");
    columnTracks.set(column.id, track);
    tracks.append(track);
  }

  // Draw the saved rows before mounting, so every control finds its cells.
  for (const row of store.document.monitors) {
    ensureRow(row);
    body.append(rows.get(row.id)!);
  }
  const controls: SpreadsheetControls = await mountSpreadsheetControls({
    root: table,
    viewport,
    extendedEditing: true,
    workbookEditing: true,
    getRows: () => drawn,
    getColumns: () => columns.map((column) => ({ id: column.id, label: column.label, fill: column.fill })),
    cellStates: true,
    // Hubble makes and owns the editor of Monitor, IP address and Port.
    cellEditor: true,
    getCell: stated,
    onEdit: (batch) => {
      // What is typed is checked against what the cell held when the typing began, so a value another
      // window saved meanwhile is noticed and said.
      const [only] = batch.edits;
      const began = batch.source === "text" && batch.edits.length === 1 && typed && key(typed.address) === key(only!) ? typed.expected : undefined;
      typed = undefined;
      submit(batch.edits, began);
    },
    onSelection(address) {
      active = address;
    },
    onHistory(direction) {
      if (active && store.invalid.has(key(active))) {
        store.discard(active.rowId, active.columnId);
        return;
      }
      // The value whose save just failed is the last thing done here, so Undo takes that back first.
      const refused = direction === "undo" ? store.refused.at(-1) : undefined;
      if (refused) store.discard(refused.edit.rowId, refused.edit.columnId);
      else store.history(direction === "redo");
    },
    onError: (error) => options.onError(error.message),
  });
  disposables.push(controls);

  const menu = await createSpreadsheetContextMenu({ root: table, onError: (error) => options.onError(error.message) });
  disposables.push(menu);
  table.addEventListener("contextmenu", (event) => {
    const target = (event.target as Element).closest<HTMLTableCellElement>("td,th");
    const rowId = target?.dataset.rowId;
    if (!rowId) return;
    event.preventDefault();
    const index = drawn.indexOf(rowId);
    const columnId = target.dataset.columnId;
    menu.open({
      x: event.clientX,
      y: event.clientY,
      label: valueOf(rowOf(rowId)!, "name") || "Monitor",
      items: [
        ...(columnId && TYPED.has(columnId)
          ? [{ id: "edit", label: "Edit cell", run: () => { controls.select({ rowId, columnId }); openEditor(table); } }]
          : []),
        ...(columnId && store.invalid.get(`${rowId}/${columnId}`)?.refused ? [{ id: "retry", label: "Try saving again", run: () => void store.retry() }] : []),
        ...(columnId && store.invalid.has(`${rowId}/${columnId}`)
          ? [{ id: "discard", label: "Discard unsaved value", run: () => store.discard(rowId, columnId) }]
          : []),
        { id: "above", label: "Add monitor above", icon: "add", run: () => options.onInsert(rowId) },
        { id: "below", label: "Add monitor below", icon: "add", run: () => options.onInsert(drawn[index + 1] ?? null) },
        { separator: true },
        { id: "remove", label: "Remove monitor", icon: "delete", danger: true, run: () => options.onRemove(rowId) },
      ],
    });
  });

  const resize = await mountSpreadsheetResize({
    root: table,
    viewport,
    getScale: () => zoom * scaled,
    getItems: () => [
      ...columns.map((column) => ({
        id: column.id,
        label: column.label,
        axis: "column" as const,
        header: headers.get(column.id)!,
        size: widthOf(column.id),
        min: 60,
        max: 800,
      })),
      // Only rows already drawn: the controls ask while mounting, before the first render.
      ...drawnRows().map((row) => ({
        id: row.id,
        label: valueOf(row, "name"),
        axis: "row" as const,
        header: rows.get(row.id)!.cells[0] as HTMLElement,
        size: view().rowHeights[row.id] ?? rowHeight,
        min: rowHeight,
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
    onMove(move) {
      const operation = moveRows(store.document, move.ids, move.beforeId);
      if (operation) store.submit(operation);
    },
    onError: (error) => options.onError(error.message),
  });
  disposables.push(reorder);

  // Hubble's text editor takes the keyboard when typing begins in the active cell.
  const noteTyping = (event: FocusEvent) => {
    const row = active && rowOf(active.rowId);
    if (active && row && (event.target as Element | null)?.closest?.(EDITOR)) typed = { address: active, expected: valueOf(row, active.columnId) };
  };
  document.addEventListener("focusin", noteTyping);
  disposables.push({ dispose: () => document.removeEventListener("focusin", noteTyping) });

  const zoomControls = await mountSpreadsheetViewport({
    root: table,
    viewport,
    // Row numbers and the Monitor column stay while the sheet scrolls sideways. Hubble places them.
    getFrozen: () => [
      { element: corner, left: 0 },
      { element: headers.get("name")!, left: GUTTER, edge: true },
      ...[...rows.values()].flatMap((tr) => [
        { element: tr.cells[0] as HTMLElement, left: 0 },
        { element: tr.cells[1] as HTMLElement, left: GUTTER, edge: true },
      ]),
    ],
    onZoom(ratio) {
      zoom = ratio;
      controls.refresh();
      resize.refresh();
      reorder.refresh();
    },
  });
  disposables.push(zoomControls);

  function ensureRow(row: MonitorRow) {
    if (rows.has(row.id)) return;
    const tr = document.createElement("tr");
    tr.dataset.rowId = row.id;
    const number = document.createElement("th");
    number.scope = "row";
    number.setAttribute("data-hubble-row-number", "");
    number.dataset.rowId = row.id;
    tr.append(number);
    for (const column of columns) {
      const cell = tr.insertCell();
      cell.setAttribute("role", "gridcell");
      cell.dataset.rowId = row.id;
      cell.dataset.columnId = column.id;
      cell.dataset.hubbleRow = row.id;
      cell.dataset.hubbleColumn = column.id;
      cells.set(`${row.id}/${column.id}`, cell);
    }
    rows.set(row.id, tr);
  }

  /** One cell's value, as saved or as a typed value that was not saved. Hubble draws its state and Status. */
  function paint(row: MonitorRow, column: (typeof columns)[number], cell: HTMLTableCellElement) {
    const address = { rowId: row.id, columnId: column.id };
    const value = cellValue(address)!;
    const invalid = store.invalid.get(key(address));
    const reason = reasonOf(address);
    setAttribute(cell, "aria-readonly", String(!!value.readOnly));
    if (invalid) setAttribute(cell, "aria-invalid", "true");
    else cell.removeAttribute("aria-invalid");
    // Hubble draws Status, its dot then the word, from the cell's state, so the cell's name carries the word.
    setAttribute(cell, "aria-label", `${column.label}${value.status ? `: ${value.status.text}` : ""}${reason ? `: ${reason}` : ""}`);
    if (value.status) return;
    if (value.kind === "boolean" && !invalid) {
      if (!cell.firstElementChild?.hasAttribute("data-hubble-boolean")) {
        const slot = document.createElement("span");
        slot.setAttribute("data-hubble-boolean", "");
        cell.replaceChildren(slot);
        shown.delete(cell);
      }
      return;
    }
    const text = invalid?.edit.value ?? (column.id === "whenInUse" ? whenInUseChoices.find((choice) => choice.value === value.value)?.label : undefined) ?? value.value;
    if (shown.get(cell) === text) return;
    // An empty value is Hubble's dash, which it also names "Empty".
    if (text || value.readOnly) cell.textContent = text;
    else {
      const none = document.createElement("span");
      none.setAttribute("data-hubble-cell-empty", "");
      cell.replaceChildren(none);
    }
    shown.set(cell, text);
  }

  /**
   * Whether a cell is being typed in: Hubble's text editor or its choice list. Rows stay as they are
   * until it is finished, so the cell under the editor never moves.
   */
  const typing = () => !!(document.activeElement as Element | null)?.closest?.(`${EDITOR}, [data-hubble-cell-editor]`);

  function render() {
    if (disposed) return;
    if (typing()) {
      // While a cell is being typed in, other windows' saves change only the text of the other cells.
      for (const row of drawnRows())
        for (const column of columns) {
          const cell = cells.get(`${row.id}/${column.id}`);
          if (cell) paint(row, column, cell);
        }
      controls.refresh();
      // Draw the rest once the typing is finished, however it ends.
      deferred ??= setTimeout(function check() {
        deferred = undefined;
        if (disposed) return;
        if (typing()) deferred = setTimeout(check, 200);
        else render();
      }, 200);
      return;
    }
    if (deferred) {
      clearTimeout(deferred);
      deferred = undefined;
    }
    const ids = new Set(store.document.monitors.map((row) => row.id));
    for (const [id, tr] of rows)
      if (!ids.has(id)) {
        tr.remove();
        rows.delete(id);
        for (const column of columns) cells.delete(`${id}/${column.id}`);
      }
    let width = GUTTER;
    for (const column of columns) {
      const columnWidth = widthOf(column.id);
      columnTracks.get(column.id)!.style.width = `${columnWidth}px`;
      width += columnWidth;
    }
    table.style.width = `${width}px`;
    scaled = textScale(table, view().textSize);
    for (const [index, row] of store.document.monitors.entries()) {
      ensureRow(row);
      const tr = rows.get(row.id)!;
      if (body.children[index] !== tr) body.insertBefore(tr, body.children[index] ?? null);
      // Only a row the operator resized has a height of its own; every other row is Hubble's height.
      const resized = view().rowHeights[row.id];
      const height = resized === undefined ? "" : `${resized}px`;
      if (tr.style.height !== height) tr.style.height = height;
      const number = tr.cells[0]!;
      if (number.textContent !== String(index + 1)) number.textContent = String(index + 1);
      setAttribute(number, "aria-label", valueOf(row, "name"));
      for (const column of columns) {
        const cell = cells.get(`${row.id}/${column.id}`)!;
        paint(row, column, cell);
      }
    }
    while (body.children.length > store.document.monitors.length) body.lastElementChild!.remove();
    drawn = store.document.monitors.map((row) => row.id);
    controls.refresh();
    resize.refresh();
    reorder.refresh();
    zoomControls.refresh?.();
  }

  const unsubscribe = store.subscribe(render);
  render();
  return {
    refresh: render,
    select: (address: SpreadsheetAddress) => controls.select(address),
    dispose() {
      disposed = true;
      clearTimeout(deferred);
      unsubscribe();
      for (const control of disposables.reverse()) control.dispose();
    },
  };
}
