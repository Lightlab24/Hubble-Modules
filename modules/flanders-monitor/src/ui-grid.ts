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
const ROW_HEIGHT = 36;
const key = (address: SpreadsheetAddress) => `${address.rowId}/${address.columnId}`;
/** Writes an attribute only when it changes, so a status update leaves every other cell untouched. */
const setAttribute = (element: Element, name: string, value: string) => {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
};
const labelOf = (columnId: string) => columns.find((column) => column.id === columnId)?.label ?? columnId;
// One stable provider, so the shared choice editor isn't rebuilt on every refresh.
const whenInUseProvider = async (query: string, signal: AbortSignal) => {
  signal.throwIfAborted();
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return whenInUseChoices.filter((choice) => words.every((word) => `${choice.label} ${choice.value}`.toLowerCase().includes(word)));
};

/**
 * The monitor list, drawn by the page and edited through Hubble's shared
 * spreadsheet controls: selection, fill, clipboard, choice editor, checkboxes,
 * menus, resize, row moves and zoom are the same as in the Button Matrix. Hubble also draws each
 * cell's state (module-spreadsheet-cell-states-v1): Status as a dot and a word, and a value that
 * was not saved in the failure colour with its reason.
 */
export async function createMonitorGrid(options: GridOptions) {
  const { table, viewport, store } = options;
  const tracks = table.querySelector("colgroup")!;
  const head = table.createTHead();
  const headerRow = head.insertRow();
  const body = table.createTBody();
  const rows = new Map<string, HTMLTableRowElement>();
  const cells = new Map<string, HTMLTableCellElement>();
  const headers = new Map<string, HTMLTableCellElement>();
  const disposables: { dispose(): void }[] = [];
  let active: SpreadsheetAddress | undefined;
  let editor: { address: SpreadsheetAddress; cell: HTMLTableCellElement } | undefined;
  let disposed = false;
  let zoom = 1;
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
  /** The cell with its state, for Hubble to draw: a value that was not saved, with the reason. */
  function stated(address: SpreadsheetAddress): SpreadsheetCell | null {
    const cell = cellValue(address);
    const invalid = store.invalid.get(key(address));
    return cell && invalid ? { ...cell, invalid: invalid.message } : cell;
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
  corner.className = "row-number corner";
  corner.setAttribute("aria-label", "Monitor rows");
  headerRow.append(corner);
  const gutterTrack = document.createElement("col");
  gutterTrack.style.width = `${GUTTER}px`;
  tracks.append(gutterTrack);
  const columnTracks = new Map<string, HTMLTableColElement>();
  for (const column of columns) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = column.label;
    th.dataset.columnId = column.id;
    if (column.id === "name") th.className = "frozen";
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
    getCell: stated,
    onEdit: (batch) => {
      submit(batch.edits);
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
        ...(columnId && columnId !== "status" && columnId !== "enabled" && columnId !== "whenInUse"
          ? [{ id: "edit", label: "Edit cell", run: () => startEdit(target) }]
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
    getScale: () => zoom,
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
        size: view().rowHeights[row.id] ?? ROW_HEIGHT,
        min: 28,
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

  const zoomControls = await mountSpreadsheetViewport({
    root: table,
    viewport,
    onZoom(ratio) {
      zoom = ratio;
      controls.refresh();
      resize.refresh();
      reorder.refresh();
    },
  });
  disposables.push(zoomControls);

  /** The package's own text editor for Monitor, IP address and Port. */
  function startEdit(cell: HTMLTableCellElement, initial?: string): boolean {
    const rowId = cell.dataset.rowId;
    const columnId = cell.dataset.columnId;
    if (!rowId || !columnId) return false;
    const address = { rowId, columnId };
    const current = cellValue(address);
    const row = rowOf(rowId);
    if (!current || !row || current.readOnly || current.choices || current.kind) return false;
    const input = document.createElement("input");
    input.className = "cell-input";
    input.setAttribute("aria-label", `Edit ${labelOf(columnId)}`);
    input.spellcheck = false;
    input.value = initial ?? store.invalid.get(key(address))?.edit.value ?? current.value;
    const expected = valueOf(row, columnId);
    const retrying = store.invalid.has(key(address));
    editor = { address, cell };
    const finish = (commit: boolean, focus: boolean) => {
      if (editor?.cell !== cell) return;
      editor = undefined;
      if (commit && (retrying || input.value !== current.value)) submit([{ ...address, value: input.value }], expected);
      render();
      if (focus) controls.select(address);
    };
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || !["Escape", "Tab", "Enter"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      finish(event.key !== "Escape", true);
      if (event.key === "Tab") controls.move?.(event.shiftKey ? -1 : 1, 0);
      else if (event.key === "Enter") controls.move?.(0, 1);
    });
    input.addEventListener("blur", () => finish(true, false), { once: true });
    delete cell.dataset.empty;
    shown.delete(cell);
    cell.replaceChildren(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    return true;
  }
  table.addEventListener(
    "keydown",
    (event) => {
      if (event.target !== table || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const cell = table.querySelector<HTMLTableCellElement>('[data-hubble-spreadsheet-active="true"]');
      if (cell && (event.key === "F2" || event.key === "Enter" || event.key.length === 1) && startEdit(cell, event.key.length === 1 ? event.key : undefined)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    { capture: true },
  );
  // Tab reaches the grid with no cell chosen yet: choose the first, so the arrow keys have somewhere
  // to start and the selection shows where the keyboard is. A click chooses its own cell.
  table.addEventListener("focus", () => {
    const first = drawn[0];
    if (first && table.matches(":focus-visible") && !table.querySelector('[data-hubble-spreadsheet-active="true"]')) controls.select({ rowId: first, columnId: "name" });
  });
  table.addEventListener("dblclick", (event) => {
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLTableCellElement>("td");
    if (cell && table.contains(cell) && !editor) startEdit(cell);
  });

  function ensureRow(row: MonitorRow) {
    if (rows.has(row.id)) return;
    const tr = document.createElement("tr");
    tr.dataset.rowId = row.id;
    const number = document.createElement("th");
    number.scope = "row";
    number.className = "row-number";
    number.dataset.rowId = row.id;
    tr.append(number);
    for (const column of columns) {
      const cell = tr.insertCell();
      cell.setAttribute("role", "gridcell");
      cell.dataset.rowId = row.id;
      cell.dataset.columnId = column.id;
      cell.dataset.hubbleRow = row.id;
      cell.dataset.hubbleColumn = column.id;
      if (column.id === "name") cell.className = "frozen";
      cells.set(`${row.id}/${column.id}`, cell);
    }
    rows.set(row.id, tr);
  }

  /** One cell's value, as saved or as a typed value that was not saved. Never the cell being typed in. */
  function paint(row: MonitorRow, column: (typeof columns)[number], cell: HTMLTableCellElement) {
    if (cell === editor?.cell) return;
    const address = { rowId: row.id, columnId: column.id };
    const value = cellValue(address)!;
    const invalid = store.invalid.get(key(address));
    setAttribute(cell, "aria-readonly", String(!!value.readOnly));
    if (invalid) setAttribute(cell, "aria-invalid", "true");
    else cell.removeAttribute("aria-invalid");
    const reason = invalid ? (invalid.refused ? `Not saved: ${invalid.message}` : invalid.message) : "";
    if (cell.title !== reason) cell.title = reason;
    // Hubble draws Status, its dot then the word, from the cell's state, so the cell's name carries the word.
    setAttribute(cell, "aria-label", `${column.label}${value.status ? `: ${value.status.text}` : ""}${reason ? `: ${reason}` : ""}`);
    if (value.status) return;
    if (value.kind === "boolean" && !invalid) {
      delete cell.dataset.empty;
      if (!cell.firstElementChild?.hasAttribute("data-hubble-boolean")) {
        const slot = document.createElement("span");
        slot.setAttribute("data-hubble-boolean", "");
        cell.replaceChildren(slot);
        shown.delete(cell);
      }
      return;
    }
    const text = invalid?.edit.value ?? (column.id === "whenInUse" ? whenInUseChoices.find((choice) => choice.value === value.value)?.label : undefined) ?? value.value;
    if (shown.get(cell) !== text) {
      cell.textContent = text;
      shown.set(cell, text);
    }
    if (!text && !value.readOnly) cell.dataset.empty = "true";
    else delete cell.dataset.empty;
  }

  /**
   * Whether a cell is being typed in: the page's own editor, or Hubble's choice list on a cell.
   * Rows stay as they are until it is finished, so that cell never moves or clears.
   */
  const typing = () => !!editor || !!(document.activeElement as Element | null)?.closest?.("[data-hubble-cell-editor]");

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
    table.style.setProperty("--grid-text-size", `${view().textSize ?? 13}px`);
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
    headers.get("name")!.style.left = `${GUTTER}px`;
    corner.style.left = "0px";
    for (const [index, row] of store.document.monitors.entries()) {
      ensureRow(row);
      const tr = rows.get(row.id)!;
      if (body.children[index] !== tr) body.insertBefore(tr, body.children[index] ?? null);
      tr.style.height = `${view().rowHeights[row.id] ?? ROW_HEIGHT}px`;
      const number = tr.cells[0]!;
      if (number.textContent !== String(index + 1)) number.textContent = String(index + 1);
      setAttribute(number, "aria-label", valueOf(row, "name"));
      for (const column of columns) {
        const cell = cells.get(`${row.id}/${column.id}`)!;
        if (column.id === "name") cell.style.left = `${GUTTER}px`;
        paint(row, column, cell);
      }
    }
    while (body.children.length > store.document.monitors.length) body.lastElementChild!.remove();
    drawn = store.document.monitors.map((row) => row.id);
    controls.refresh();
    resize.refresh();
    reorder.refresh();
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
