import type {
  ModulePageTable,
  ModuleTableRow,
  ModuleTableViewState,
} from "./index.js";
import type {
  SheetCellControlKind,
  SheetCellEditControls,
  SheetSelectionControls,
  SheetCellMultiChoiceKind,
  SheetCellMultiChoiceOptions,
  SheetCellStates,
  SheetChoiceDetails,
  SheetControlsOptions,
  SheetTextSizeControls,
  SheetToolbarOptions,
} from "./page-kit-contracts/k5-sheet.contract.js";
import { SHEET_ATTRIBUTES as SHEET_MARKS } from "./page-kit-contracts/k5-sheet.contract.js";

/**
 * The marks of a sheet Hubble draws (module-page-kit-v1), what the kit adds to a cell, the
 * sheet's text size, and Hubble's cell editors. The page kit's contract file
 * (page-kit-contracts/k5-sheet.contract.ts) is Hubble's, copied as it is by
 * scripts/sync-page-kit.mjs; the interfaces below extend it, so they never fall behind it.
 */
export {
  SHEET_ATTRIBUTES,
  SHEET_PROPERTIES,
  sheetChoicesValue,
  sheetChosenValues,
} from "./page-kit-contracts/k5-sheet.contract.js";
export type {
  ChoiceStatus,
  SheetCellAddress,
  SheetCellControlKind,
  SheetCellEditControls,
  SheetCellEditing,
  SheetCellEditor,
  SheetCellMultiChoiceKind,
  SheetCellMultiChoiceOptions,
  SheetCellStates,
  SheetChoiceDetails,
  SheetControlsOptions,
  SheetEditCellOptions,
  SheetEditEnd,
  SheetEditStart,
  SheetSelection,
  SheetSelectionControls,
  SheetTextSizeControls,
  SheetTextSizeMetrics,
  SheetToolbarOptions,
} from "./page-kit-contracts/k5-sheet.contract.js";
/** Host-rendered interaction controls for a package-owned layout. API feature v1. */
export const MODULE_SPREADSHEET_CONTROLS_FEATURE =
  "module-spreadsheet-controls-v1";
export const MODULE_SPREADSHEET_COLUMN_GROUPS_FEATURE =
  "module-spreadsheet-column-groups-v1";
export const MODULE_SPREADSHEET_COLUMN_EDITOR_FEATURE =
  "module-spreadsheet-column-editor-v1";
export const MODULE_SPREADSHEET_COLUMN_VISIBILITY_FEATURE =
  "module-spreadsheet-column-visibility-v1";
export const MODULE_SPREADSHEET_COLUMN_PAINT_FEATURE =
  "module-spreadsheet-column-paint-v1";
export const MODULE_SPREADSHEET_COLUMN_SEARCH_FEATURE =
  "module-spreadsheet-column-search-v1";
/** The Button Matrix's search field: Find, Rows and Columns. */
export const MODULE_SPREADSHEET_SEARCH_FEATURE = "module-spreadsheet-search-v1";
/** Undo and redo that Hubble keeps for a grid mounted with `history`. */
export const MODULE_SPREADSHEET_CELL_STATES_FEATURE =
  "module-spreadsheet-cell-states-v1";
export const MODULE_SPREADSHEET_LANES_FEATURE = "module-spreadsheet-lanes-v1";
export const MODULE_SPREADSHEET_EMPTY_LANES_FEATURE =
  "module-spreadsheet-empty-lanes-v1";
/** A lane's switch takes `text`, a word drawn right before it. An older Hubble draws the switch alone. */
export const MODULE_SPREADSHEET_LANE_SWITCH_TEXT_FEATURE =
  "module-spreadsheet-lane-switch-text-v1";
export const MODULE_SPREADSHEET_HISTORY_FEATURE =
  "module-spreadsheet-history-v1";
/** Clear all columns in the Columns menu: Hubble asks first, then offers Undo and ⌘Z. */
export const MODULE_SPREADSHEET_COLUMN_CLEAR_FEATURE =
  "module-spreadsheet-column-clear-v1";
/** − and + count whole-number choice IDs, such as router sources, in a `series` column. */
export const MODULE_SPREADSHEET_CHOICE_SERIES_FEATURE =
  "module-spreadsheet-choice-series-v1";
export const MODULE_SPREADSHEET_COLUMN_SECTIONS_FEATURE =
  "module-spreadsheet-column-sections-v1";
export const MODULE_SPREADSHEET_TEXT_SIZE_FEATURE =
  "module-spreadsheet-text-size-v1";
export const MODULE_SPREADSHEET_WORKBOOK_TOOLS_FEATURE =
  "module-spreadsheet-workbook-tools-v1";
export const MODULE_SPREADSHEET_TOOLBAR_SECTIONS_FEATURE =
  "module-spreadsheet-toolbar-sections-v1";
export const MODULE_SPREADSHEET_EXTENDED_EDITING_FEATURE =
  "module-spreadsheet-extended-editing-v1";
export const MODULE_SPREADSHEET_LAYOUT_FEATURE = "module-spreadsheet-layout-v1";

export interface SpreadsheetAddress {
  readonly rowId: string;
  readonly columnId: string;
}
export interface SpreadsheetChoice extends SheetChoiceDetails {
  /** Stable stored and clipboard value. Labels may change or be duplicated. */
  readonly value: string;
  readonly label: string;
  readonly group?: string;
}
export interface SpreadsheetCell
  extends SheetCellStates,
    SheetCellMultiChoiceOptions {
  readonly value: string;
  readonly readOnly?: boolean;
  /**
   * Checkbox cells use TRUE/FALSE on the wire. `segmented`, `switch` and `button` are
   * controls Hubble draws in the cell's `data-hubble-cell-control` slot (the page kit,
   * module-page-kit-v1); a segmented cell's `choices` is a list. `multi-choice` is several of
   * a list of `choices` at once: Hubble draws their names in that slot and picks them in its list,
   * which closes after a pick when the cell has `closeAfterPick`.
   */
  readonly kind?:
    | "boolean"
    | "color"
    | SheetCellControlKind
    | SheetCellMultiChoiceKind;
  readonly formula?: string;
  readonly acceptsFormula?: boolean;
  readonly choices?:
    | readonly SpreadsheetChoice[]
    | ((
        query: string,
        signal: AbortSignal,
      ) =>
        readonly SpreadsheetChoice[] | Promise<readonly SpreadsheetChoice[]>);
  // The rest are cell states (module-spreadsheet-cell-states-v1). Hubble draws them on a grid
  // mounted with `cellStates`; an older Hubble ignores them.
  /**
   * A change that has not reached its device. `waitingFor` names the device when it is the reason.
   * Hubble draws the Not sent tag at the cell's right, fitted to a cell too narrow for all of it,
   * over the row's tint; the page draws no fill or mark of its own for it. The tag says "Pending"
   * when `waitingFor` names a device, and "Not sent" when it does not.
   */
  readonly notSent?: boolean | { readonly waitingFor: string };
  /** The last known value of a device that is offline. `reason` is what the resting pointer is told. */
  readonly stale?: boolean | { readonly reason: string };
  /** Something to look at, with the reason. */
  readonly attention?: string;
  /**
   * Not valid, with the reason. The typed value stays visible. Use it for a value the workspace
   * or the device refused too: on such a cell Enter or Tab in Hubble's editor (module-page-kit-v1)
   * reports the text to onEdit even when it is unchanged, so Enter, Enter sends a refused value
   * again. It does so only when the editor opened on that refused value and the cell still shows
   * it; a press elsewhere reports only a change.
   */
  readonly invalid?: string;
  /**
   * A dot and a word, for a status the device reports. The cell is read-only whatever
   * `readOnly` says. Hubble draws the dot; it draws the word too when the cell is left empty.
   */
  readonly status?: SpreadsheetCellStatus;
  /** A read-only cell that names its row (a device, a setting): it keeps its bright text. */
  readonly identifies?: boolean;
}
export interface SpreadsheetCellStatus {
  readonly tone: "healthy" | "attention" | "failure" | "off" | "simulated";
  readonly text: string;
}
export interface SpreadsheetColumn {
  readonly id: string;
  readonly label: string;
  /**
   * Defaults to copy. Choice cells copy their stable IDs, except whole-number IDs in a
   * `series` column (module-spreadsheet-choice-series-v1): − and + count those, keeping
   * only results that are among the cell's choices.
   */
  readonly fill?: "copy" | "series";
}
export interface SpreadsheetColumnGroup {
  readonly id: string;
  readonly label: string;
  /** All fields in this group, in display order. */
  readonly columns: readonly SpreadsheetColumn[];
  readonly expanded: boolean;
  /** Empty keeps only the module-owned header. Requires column-visibility-v1. */
  readonly collapsedColumnIds: readonly string[];
  // The rest say a lane (module-spreadsheet-lanes-v1). Hubble draws them in a grid that carries
  // `data-hubble-lanes`; in any other grid, and on an older Hubble, they are ignored.
  /** Stands apart from the group before it, as its own lane. Absent: joined, with a divider. */
  readonly separate?: boolean;
  /** A quiet line after the name, such as the unit's address or what the group holds. */
  readonly subLabel?: string;
  /** The header dot. `text` is required unless the tone is healthy: a dot never speaks alone. */
  readonly status?: SpreadsheetLaneStatus;
  /**
   * The lane's identity colour, drawn as the page kit's swatch (a 3px bar) right before the name,
   * as a pane's or a column's heading draws one. A CSS colour of the page's own; one the browser
   * cannot read draws no bar. It is a mark only: the lane is heard by its name.
   */
  readonly swatch?: string;
  /** The strip under the lane: what the page counts in it, and what needs attention. */
  readonly footer?: { readonly text?: string; readonly warning?: string };
  /**
   * An on/off switch alone at the far right of the header. A press reports the group through
   * onChange with `checked` flipped; `label` is the switch's name. `text`
   * (module-spreadsheet-lane-switch-text-v1) is a word drawn right before the switch, for a
   * switch that is not the lane's own on/off ("Master"); a press on the word flips the switch
   * too, and an older Hubble ignores it.
   */
  readonly toggle?: {
    readonly checked: boolean;
    readonly label: string;
    readonly text?: string;
  };
  /**
   * The lane shows none of its columns (module-spreadsheet-empty-lanes-v1), such as when every
   * column it would show is hidden. A lane that is collapsed and keeps no column shows none
   * without it. Hubble draws such a lane as its header alone, on two lines: the collapse box,
   * dot, name, "+N" and state words, with the switch under the name. Give the lane's one track
   * `emptyWidth()` from its controls, so the lane is that header and nothing wider.
   */
  readonly empty?: boolean;
}
export interface SpreadsheetLaneStatus {
  readonly tone: "healthy" | "attention" | "off";
  readonly text?: string;
}
/** A line of bare sheet that names the rows under it, such as one unit of several. */
export interface SpreadsheetLaneHeading {
  readonly label: string;
  readonly subLabel?: string;
  readonly status?: SpreadsheetLaneStatus;
  /** The lane's identity colour before the name, as a column group's `swatch`. */
  readonly swatch?: string;
}
export interface SpreadsheetLaneHeadingOptions {
  /** An empty slot in a cell that carries `data-hubble-lane-heading`. */
  readonly root: HTMLElement;
  getHeading(): SpreadsheetLaneHeading;
  onError?(error: Error): void;
}
/**
 * How a grid says its lanes to Hubble's stylesheet. The page puts these on its own elements;
 * Hubble draws the planes, the gaps, the corners, the divider and the row tints from them.
 */
export const SPREADSHEET_LANE_ATTRIBUTES = {
  /** On the grid: its cells are drawn as lanes. Set it only where spreadsheetLanesSupported(). */
  grid: "data-hubble-lanes",
  /**
   * On every cell of a lane, header and footer cells too. Its words say where the cell is:
   * `start` and `end` for the lane's first and last column, `top` and `bottom` for its first
   * and last row, and `divider` for the first column of a group joined to the one before it.
   * spreadsheetLaneCell() writes them.
   */
  cell: "data-hubble-lane",
  /** On an empty cell of bare sheet before a lane that stands apart. */
  gap: "data-hubble-lane-gap",
  /** On a cell of bare sheet across the grid that holds a heading for the rows under it. */
  heading: "data-hubble-lane-heading",
} as const;

/** The words for a lane cell's place, for `data-hubble-lane`. */
export function spreadsheetLaneCell(place: {
  /** The cell's column within its group, and how many columns the group shows. A cell that spans the group is 0 of 1. */
  readonly column: number;
  readonly columns: number;
  /** The lane's first row: its header. */
  readonly top?: boolean;
  /** The lane's last row: its footer, or its last row when it has none. */
  readonly bottom?: boolean;
  /** The group is joined to the group before it: its first column takes the divider. */
  readonly joined?: boolean;
  /** A group joined to this one comes after it, so its last column is not the lane's end. */
  readonly joinedAfter?: boolean;
}): string {
  const words: string[] = [];
  if (place.column <= 0 && !place.joined) words.push("start");
  if (place.column >= place.columns - 1 && !place.joinedAfter)
    words.push("end");
  if (place.top) words.push("top");
  if (place.bottom) words.push("bottom");
  if (place.column <= 0 && place.joined) words.push("divider");
  return words.join(" ");
}
export interface SpreadsheetColumnGroupOptions {
  /** An empty, module-owned header slot. Plain columns need no group control. */
  readonly root: HTMLElement;
  getGroup(): SpreadsheetColumnGroup;
  /** Update the visible layout immediately, then queue any module-owned save. */
  onChange(group: SpreadsheetColumnGroup): void;
  onError?(error: Error): void;
  /** Lanes: an empty slot in the lane's last row, where Hubble writes the group's `footer`. */
  readonly footer?: HTMLElement;
}
export interface SpreadsheetColumnGroupControls {
  refresh(): void;
  /**
   * How wide a lane that shows no column is (module-spreadsheet-empty-lanes-v1): its header
   * alone, as Hubble draws it then, in the grid's own pixels at any zoom. Draws the header from
   * `getGroup()` first, so call it while laying out and give the result to the lane's one track.
   * A lane that shows columns answers 0: its columns say its width. Absent on a Hubble without
   * the feature, and on a lane heading's controls.
   *
   * `openWidth` (module-spreadsheet-empty-lane-open-width-v1) is how wide the lane is with its
   * columns shown, in the grid's pixels: the answer is then no more than that, so minimizing a
   * lane never widens it. The state words give way and then the name is cut short; the box,
   * "+N" and the switch stay whole, so a lane open narrower than those answers their width.
   * Leave it out for a lane that opens to nothing. An older Hubble ignores it.
   */
  emptyWidth?(openWidth?: number): number;
  dispose(): void;
}
export interface SpreadsheetEdit extends SpreadsheetAddress {
  readonly value: string;
  readonly formula?: string;
}
export interface SpreadsheetEditBatch {
  /**
   * `undo` and `redo` reach only a grid mounted with `history`, and `text` (typed in Hubble's
   * cell editor) only one mounted with `cellEditor`.
   */
  readonly source:
    | "text"
    | "choice"
    | "paste"
    | "fill"
    | "clear"
    | "toggle"
    | "cut"
    | "color"
    | "undo"
    | "redo";
  readonly edits: readonly SpreadsheetEdit[];
}
/**
 * A change that is not a cell edit, such as adding or removing a unit, a row
 * or a sheet. Hubble's undo puts it back by asking the module.
 */
export interface SpreadsheetHistoryChange {
  /**
   * Puts the change back: removes the unit that was added, or adds back,
   * where it was, the unit that was removed with everything it held. Apply it
   * at once and save it as any other edit. If that save fails, roll it back
   * and pass `attempt` to `forget`, so the step can be undone again.
   */
  undo(attempt: object): void;
  /** Makes the change again, as `undo` describes. */
  redo(attempt: object): void;
}
/** Undo and redo that Hubble keeps for a grid mounted with `history`. */
export interface SpreadsheetHistory {
  state(): { undo: boolean; redo: boolean };
  undo(): void;
  redo(): void;
  /**
   * Remembers an edit the module makes itself, such as typed text, as one
   * step. Call it just before applying the edit, while getCell still returns
   * the old values. Returns a token for `forget`.
   */
  record(edits: readonly SpreadsheetEdit[]): object;
  /**
   * Remembers a change the module makes that is not a cell edit, such as
   * adding or removing a unit, as one step in the same history. Returns a
   * token for `forget`.
   */
  recordChange(change: SpreadsheetHistoryChange): object;
  /**
   * A save failed: pass the batch onEdit received, a `record` or
   * `recordChange` token, or the `attempt` a change's undo or redo was given.
   * A gesture's step is dropped, so Undo never brings back a value that never
   * held; a refused undo or redo goes back where it was.
   */
  forget(batchOrToken: object): void;
  clear(): void;
}
export interface SpreadsheetControlsOptions extends SheetControlsOptions {
  readonly root: HTMLElement;
  /** Scroll viewport for chrome clipping. */
  readonly viewport?: HTMLElement;
  /** Enables modifier selection and Delete/Backspace batches. */
  readonly extendedEditing?: boolean;
  readonly workbookEditing?: boolean;
  translateFormula?(source: string, columns: number, rows: number): string;
  formulaPoint?(
    address: SpreadsheetAddress,
  ): { row: number; column: number; sheetId: string } | undefined;
  readonly colorFavorites?: {
    get(): readonly string[];
    set(colors: readonly string[]): void;
  };
  onHistory?(direction: "undo" | "redo"): void;
  /**
   * Lets Hubble keep undo and redo for this grid. Requires
   * module-spreadsheet-history-v1. Each paste, fill, clear, cut, choice,
   * toggle, colour and recorded edit is one step, up to `limit` (200). Undo
   * and Redo send the cells back through onEdit with source `undo` or `redo`,
   * and leave a cell that changed since this grid's step (in another window,
   * or by the module) as it is. When set, onHistory is not called.
   */
  readonly history?: boolean | { readonly limit?: number };
  /**
   * Lets Hubble draw each cell's state (module-spreadsheet-cell-states-v1): read-only, not
   * sent, stale, needs attention, not valid and a reported status, as getCell says them.
   * Hubble reads every cell on screen at each refresh(), so call refresh() after the page
   * draws. Check spreadsheetCellStatesSupported() first: an older Hubble ignores it, and the
   * page then draws its own states as before.
   */
  readonly cellStates?: boolean;
  onHistoryChange?(state: { undo: boolean; redo: boolean }): void;
  /**
   * The cells Undo or Redo left as they are because they changed since.
   * Without it, Hubble says so through onError.
   */
  onHistoryLeft?(
    cells: readonly SpreadsheetAddress[],
    direction: "undo" | "redo",
  ): void;
  /**
   * The selection changed: called with the active cell, or undefined when nothing is selected,
   * and with the end of the active cell's range (`end`, the active cell itself when the range is
   * that one cell): the cell Shift and an arrow move, and the one Hubble shows after a key. It is
   * called when a press, a key or Escape sets the selection, also when the active cell stays where
   * it was (Shift and an arrow, a Shift-press extending the range, an arrow that cannot move), and
   * once when a drag of the selection or of the fill pill ends with another range than it began
   * with, that call with `dragged: true`; not while a drag grows it. Read `selection()` for every
   * selected cell.
   *
   * Hubble shows the cell a key moved to only when it is drawn. A page that draws only the rows
   * near the view scrolls there itself: to `end` when a drag ended, to the active cell when it is
   * another cell than last time, and to `end` when the active cell stays. Scrolled to the active
   * cell on a Shift-press, the cell pressed moves out from under the pointer; scrolled to nothing
   * after Shift and an arrow, the range grows where the operator cannot see it. `end` on a press
   * is the cell under the pointer. A fill moves the active cell to the filled range's top-left
   * corner, which can be far from where the pill was let go: after a fill down or right, `end` is
   * that cell.
   */
  onSelection?(
    address: SpreadsheetAddress | undefined,
    range?: { readonly end: SpreadsheetAddress; readonly dragged?: boolean },
  ): void;
  onReferencePick?(address: SpreadsheetAddress): boolean;
  /** Visible rows and columns in display order; IDs must be unique and stable. */
  getRows(): readonly string[];
  getColumns(): readonly SpreadsheetColumn[];
  /**
   * Return null when the cell is unavailable. Nothing in it can be changed: with `cellStates`,
   * Hubble marks it read-only (`data-hubble-cell-read-only`), so it has the read-only look and
   * stays on the plane in a hovered row. Write the words that say why in the cell yourself.
   */
  getCell(address: SpreadsheetAddress): SpreadsheetCell | null;
  /** Called synchronously once per gesture. The module owns draft, validation and saves. */
  onEdit(batch: SpreadsheetEditBatch): void;
  onError?(error: Error): void;
}
/**
 * `setTextSize` and `metrics` (SheetTextSizeControls) and `editCell`, `insertText` and
 * `editing` (SheetCellEditControls) come with module-page-kit-v1: an older Hubble, without the
 * kit, does not supply them. `selection()` (SheetSelectionControls) is the kit's too: a page
 * on an older Hubble checks it is a function before calling it.
 */
export interface SpreadsheetControls
  extends SheetTextSizeControls,
    SheetCellEditControls,
    SheetSelectionControls {
  refresh(): void;
  select(
    anchor: SpreadsheetAddress,
    end?: SpreadsheetAddress,
    options?: { focus?: boolean },
  ): void;
  /** Clear all editable selected cells in one batch on extended-editing hosts. */
  clear?(): void;
  move?(columns: number, rows: number): boolean;
  /** Present when the grid was mounted with `history`. */
  readonly history?: SpreadsheetHistory;
  dispose(): void;
}
/** Matrix context-menu chrome; commands and their effects remain module-owned. */
export type SpreadsheetMenuItem =
  | { readonly separator: true }
  | {
      readonly id: string;
      readonly label: string;
      readonly disabled?: boolean;
      readonly danger?: boolean;
      readonly icon?: "add" | "delete";
      readonly items?: readonly SpreadsheetMenuItem[];
      readonly run?: () => void;
    };
export interface SpreadsheetMenuRequest {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly issue?: string;
  readonly items: readonly SpreadsheetMenuItem[];
}
export interface SpreadsheetMenuOptions {
  /** Return keyboard focus here when the menu closes. */
  readonly root: HTMLElement;
  onError?(error: Error): void;
}
export interface SpreadsheetMenu {
  open(request: SpreadsheetMenuRequest): void;
  close(): void;
  dispose(): void;
}
export interface SpreadsheetReorderItem {
  readonly id: string;
  readonly label: string;
  readonly axis: "row" | "column";
  /** Items can move only among peers in the same axis and scope. */
  readonly scope?: string;
  readonly handle: HTMLElement;
  /** Visible cells/header fragments, used for the floating preview. */
  readonly elements: readonly HTMLElement[];
}
export interface SpreadsheetMove {
  readonly axis: "row" | "column";
  readonly scope?: string;
  readonly ids: readonly string[];
  /** Stable peer ID; null means after the last peer. */
  readonly beforeId: string | null;
}
export interface SpreadsheetReorderOptions {
  readonly root: HTMLElement;
  /** Visible items in display order, with stable IDs unique within each scope. */
  getItems(): readonly SpreadsheetReorderItem[];
  /** Optional full-row selection. A column gesture moves one column/group. */
  getSelectedRows?(): readonly string[];
  onSelect?(item: SpreadsheetReorderItem, extend: boolean): void;
  /** One synchronous callback per completed move. Update before saving. */
  onMove(move: SpreadsheetMove): void;
  onError?(error: Error): void;
}
export interface SpreadsheetReorderControls {
  /** Rebind handles after a module update. Changed geometry cancels an active drag. */
  refresh(): void;
  dispose(): void;
}

/** Load the matching host runtime from inside the opaque Hubble custom page. */
export async function mountSpreadsheetControls(
  options: SpreadsheetControlsOptions,
): Promise<SpreadsheetControls> {
  const runtime = await loadRuntime();
  if (typeof runtime.mount !== "function") {
    throw new Error(`Invalid ${MODULE_SPREADSHEET_CONTROLS_FEATURE} runtime`);
  }
  if (options.extendedEditing && typeof runtime.mountResize !== "function")
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_EXTENDED_EDITING_FEATURE}`,
    );
  if (options.workbookEditing) requireWorkbookTools(runtime.mountToolbar);
  if (options.history && runtime.historySupported !== true)
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_HISTORY_FEATURE}`,
    );
  return runtime.mount(options);
}

/** Optional Matrix-style expandable header for a module-defined field group. */
export async function mountSpreadsheetColumnGroup(
  options: SpreadsheetColumnGroupOptions,
): Promise<SpreadsheetColumnGroupControls> {
  const runtime = await loadRuntime();
  if (typeof runtime.mountColumnGroup !== "function") {
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_COLUMN_GROUPS_FEATURE}`,
    );
  }
  return runtime.mountColumnGroup(options);
}

function isCustomPage() {
  return (
    window.parent !== window &&
    /^\/api\/module-pages\/[A-Za-z0-9_-]{43}\/ui\//u.test(location.pathname)
  );
}

function requireCustomPage() {
  if (!isCustomPage()) {
    throw new Error("Spreadsheet controls require a Hubble custom page");
  }
}

/**
 * Hubble's sheet runtime once it has loaded. A second `import()` of it is a task away even when it
 * is loaded, and the browser may draw a frame in between: a sheet mounted in the commit that draws
 * it would be drawn once before its zoom is mounted. Kept, the call settles within the same task.
 */
let loadedRuntime: Awaited<ReturnType<typeof importRuntime>> | undefined;
let loadingRuntime: ReturnType<typeof importRuntime> | undefined;

async function loadRuntime() {
  requireCustomPage();
  if (loadedRuntime) return loadedRuntime;
  loadingRuntime ??= importRuntime().then(
    (runtime) => {
      loadedRuntime = runtime;
      return runtime;
    },
    (cause: unknown) => {
      loadingRuntime = undefined;
      throw cause;
    },
  );
  return loadingRuntime;
}

/**
 * Starts loading Hubble's sheet runtime now. Call it once from the first script of a page that
 * draws a sheet, before its first sheet call. The runtime lays each sheet out at the zoom HubDash
 * keeps for it, and asks HubDash for those zooms as it loads, so the earlier it loads, the sooner a
 * sheet is laid out at its zoom: a page that waited for its first sheet call drew its sheet at 100%
 * for a frame or two, then at the kept zoom. This file also asks HubDash as it loads, long before
 * the runtime, which sheets open at another zoom; a sheet drawn before the runtime has laid it out
 * at that zoom is hidden until it has (`markOpening`), so it is first seen at its zoom. A page with
 * no sheet does not call it, so it does not fetch and run the runtime (about 3 MB) for nothing. A
 * load that fails here is tried again by the first call that needs it, which reports the failure.
 * Outside a Hubble custom page it does nothing.
 */
export function prepareSpreadsheetRuntime(): void {
  if (typeof window === "undefined" || typeof location === "undefined" || !isCustomPage()) return;
  loadRuntime().catch(() => undefined);
}

async function importRuntime() {
  const url = new URL("/api/module-controls/spreadsheet-v1.js", location.href)
    .href;
  let runtime: {
    mount?: (input: SpreadsheetControlsOptions) => SpreadsheetControls;
    mountColumnGroup?: (
      input: SpreadsheetColumnGroupOptions,
    ) => SpreadsheetColumnGroupControls;
    mountColumnEditor?: (
      options: SpreadsheetColumnEditorOptions,
    ) => SpreadsheetResizeControls;
    mountToolbar?: (options: SpreadsheetToolbarOptions) => SpreadsheetToolbar;
    mountColumnSearch?: (
      options: SpreadsheetColumnSearchOptions,
    ) => SpreadsheetColumnSearchControls;
    mountSearch?: (
      options: SpreadsheetSearchOptions,
    ) => SpreadsheetSearchControls;
    spreadsheetColumnsOnScreen?: (
      items: readonly SpreadsheetColumnEditorItem[],
    ) => string[];
    mountSheets?: (
      options: SpreadsheetSheetsOptions,
    ) => SpreadsheetResizeControls;
    mountViewport?: (
      options: SpreadsheetViewportOptions,
    ) => SpreadsheetViewportControls;
    seedZoom?: (seed: SpreadsheetZoomSeed) => Promise<boolean>;
    createTransfer?: (root: HTMLElement) => SpreadsheetWorkbookTransfer;
    mountResize?: (
      input: SpreadsheetResizeOptions,
    ) => SpreadsheetResizeControls;
    createContextMenu?: (input: SpreadsheetMenuOptions) => SpreadsheetMenu;
    mountReorder?: (
      input: SpreadsheetReorderOptions,
    ) => SpreadsheetReorderControls;
    historySupported?: boolean;
    columnClearSupported?: boolean;
    columnActionsSupported?: boolean;
    cellStatesSupported?: boolean;
    lanesSupported?: boolean;
    emptyLanesSupported?: boolean;
    emptyLaneOpenWidthSupported?: boolean;
    mountLaneHeading?: (
      options: SpreadsheetLaneHeadingOptions,
    ) => SpreadsheetColumnGroupControls;
  };
  try {
    runtime = await import(/* @vite-ignore */ url);
  } catch (cause) {
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_CONTROLS_FEATURE}`,
      { cause },
    );
  }
  return runtime;
}

/** Matrix menu appearance and keyboard behavior with module-owned commands. */
export async function createSpreadsheetContextMenu(
  options: SpreadsheetMenuOptions,
): Promise<SpreadsheetMenu> {
  const runtime = await loadRuntime();
  if (typeof runtime.createContextMenu !== "function")
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_LAYOUT_FEATURE}`,
    );
  return runtime.createContextMenu(options);
}

/** Optional Matrix hold-to-lift column/group and row dragging for custom layouts. */
export async function mountSpreadsheetReorder(
  options: SpreadsheetReorderOptions,
): Promise<SpreadsheetReorderControls> {
  const runtime = await loadRuntime();
  if (typeof runtime.mountReorder !== "function")
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_LAYOUT_FEATURE}`,
    );
  return runtime.mountReorder(options);
}

export interface SpreadsheetResizeItem {
  readonly id: string;
  readonly label: string;
  readonly axis: "row" | "column";
  readonly header: HTMLElement;
  readonly size: number;
  readonly min: number;
  readonly max: number;
}

export interface SpreadsheetResizeOptions {
  readonly root: HTMLElement;
  /** Scroll viewport, if the grid can extend outside its visible container. */
  readonly viewport?: HTMLElement;
  getItems(): readonly SpreadsheetResizeItem[];
  getScale?(): number;
  /** Update the visible size immediately. Persistence is module-owned. */
  onResize(item: SpreadsheetResizeItem, size: number): void;
}

export interface SpreadsheetResizeControls {
  refresh(): void;
  dispose(): void;
}

export async function mountSpreadsheetResize(
  options: SpreadsheetResizeOptions,
): Promise<SpreadsheetResizeControls> {
  const runtime = await loadRuntime();
  if (typeof runtime.mountResize !== "function")
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_EXTENDED_EDITING_FEATURE}`,
    );
  return runtime.mountResize(options);
}

export interface SpreadsheetWorkbookSnapshot {
  rows: ModuleTableRow[];
  view: ModuleTableViewState;
}
type SaveWorkbook = (
  next: SpreadsheetWorkbookSnapshot,
  before: SpreadsheetWorkbookSnapshot,
) => Promise<
  SpreadsheetWorkbookSnapshot & {
    normalization?: {
      before: SpreadsheetWorkbookSnapshot;
      after: SpreadsheetWorkbookSnapshot;
    };
  }
>;
/** Optimistic, ordered editing session shared with the native workbook. */
export interface SpreadsheetWorkbookSession {
  readonly current: SpreadsheetWorkbookSnapshot;
  readonly pendingCount: number;
  readonly undo: readonly unknown[];
  readonly redo: readonly unknown[];
  observe(snapshot: SpreadsheetWorkbookSnapshot): void;
  subscribe(listener: () => void): () => void;
  edit(
    next: SpreadsheetWorkbookSnapshot,
    save: SaveWorkbook,
    fail: (error: unknown) => void,
    remember?: boolean,
  ): void;
  history(
    forward: boolean,
    save: SaveWorkbook,
    fail: (error: unknown) => void,
  ): void;
  cancel(): void;
}
export interface SpreadsheetWorkbookTools {
  createSession(
    snapshot: SpreadsheetWorkbookSnapshot,
  ): SpreadsheetWorkbookSession;
  createRow(index: number): ModuleTableRow;
  duplicateRow(row: ModuleTableRow): ModuleTableRow;
  calculate(snapshot: SpreadsheetWorkbookSnapshot): Promise<{
    rows: ModuleTableRow[];
    errors: Record<string, Record<string, string>>;
  }>;
  translateFormula(source: string, columns: number, rows: number): string;
  remapFormulas(
    before: SpreadsheetWorkbookSnapshot,
    after: SpreadsheetWorkbookSnapshot,
  ): ModuleTableRow[];
  coordinate(
    snapshot: SpreadsheetWorkbookSnapshot,
    address: SpreadsheetAddress,
  ): { row: number; column: number; sheetId: string } | undefined;
  reference(
    snapshot: SpreadsheetWorkbookSnapshot,
    address: SpreadsheetAddress,
    from?: SpreadsheetAddress,
  ): string;
  copyWorkbook(snapshot: SpreadsheetWorkbookSnapshot): string;
  pasteWorkbook(text: string): SpreadsheetWorkbookSnapshot;
  rowsForSheet(
    snapshot: SpreadsheetWorkbookSnapshot,
    id: string,
  ): ModuleTableRow[];
  removeSheet(
    snapshot: SpreadsheetWorkbookSnapshot,
    id: string,
  ): ModuleTableViewState;
  resetChoices(
    before: ModuleTableRow[],
    after: ModuleTableRow[],
    edits: readonly SpreadsheetAddress[],
  ): ModuleTableRow[];
}

/** `sheet` (SheetToolbarOptions) comes with module-page-kit-v1. */
export interface SpreadsheetToolbarOptions extends SheetToolbarOptions {
  readonly root: HTMLElement;
  /** Supply both getSource and onSource to show the formula bar. */
  getSource?():
    | {
        id: string;
        reference: string;
        value: string;
        resolved: string;
        editable: boolean;
      }
    | undefined;
  /** Supply both getHistory and onHistory to show the history buttons. */
  getHistory?(): { undo: boolean; redo: boolean };
  onHistory?(direction: "undo" | "redo"): void;
  onSource?(value: string): boolean | void;
  onFocusGrid?(): void;
  /**
   * Standalone Matrix text-size controls; no freeze control is mounted. Requires
   * module-spreadsheet-text-size-v1. With `sheet`, Hubble draws the sheet at `get()` at mount
   * and at every refresh(), and draws a press's size before it calls `onChange`.
   */
  readonly textSize?: { get(): number; onChange(value: number): void };
  readonly layout?: {
    get(): { textSize: number; frozenColumns: number };
    onChange(update: { textSize?: number; frozenColumns?: number }): void;
  };
}
export interface SpreadsheetToolbar extends SpreadsheetResizeControls {
  pickReference(reference: string): boolean;
}
export interface SpreadsheetColumnEditorField {
  readonly id: string;
  readonly label: string;
  /** With column sections, the Show tick alone: collapsing never changes it. */
  readonly visible: boolean;
  /** Column sections: the When collapsed tick, on screen while its section is collapsed. */
  readonly shownWhenCollapsed?: boolean;
}
export type SpreadsheetColumnEditorItem =
  | SpreadsheetColumnEditorField
  | {
      readonly id: string;
      readonly label: string;
      /** Optional independent group toggle. Requires column-visibility-v1. Not with column sections. */
      readonly visible?: boolean;
      /** Column sections: the section is expanded on the page. Requires column-sections-v1. */
      readonly expanded?: boolean;
      readonly fields: readonly SpreadsheetColumnEditorField[];
    };

/**
 * The one rule for column sections: a column is on screen when its Show is ticked and its
 * section is expanded or it is ticked When collapsed. Hubble's editor uses the same rule.
 */
export function spreadsheetColumnsOnScreen(
  items: readonly SpreadsheetColumnEditorItem[],
): string[] {
  return items.flatMap((item) =>
    "fields" in item
      ? item.fields
          .filter(
            (field) =>
              field.visible &&
              (item.expanded !== false || field.shownWhenCollapsed === true),
          )
          .map((field) => field.id)
      : item.visible
        ? [item.id]
        : [],
  );
}

/** What `keepSpreadsheetRoom` is given. */
export interface SpreadsheetRoomOptions {
  /** The grid: a `<table>` marked `data-hubble-sheet`. */
  readonly root: HTMLTableElement;
  /**
   * The element whose least height the page's CSS reads from `property`: the sheet's work area,
   * holding only the box the sheet scrolls in (the value is the box's least height; anything else
   * the area holds is the page's to add in its CSS). Grids shown one at a time may share one:
   * only the grid drawn writes it.
   */
  readonly area: HTMLElement;
  /** The custom property written on `area`, such as `--work-area-room`, in px. */
  readonly property: `--${string}`;
  /** How many rows under the headings to keep room for. 2 when not given. */
  readonly rows?: number;
}
export interface SpreadsheetRoom {
  /** The zoom the grid is laid out at: call it from the viewport's `onZoom` with its `laid`. */
  zoom(laid: number): void;
  /**
   * Measures again. Changes to the grid's rows, headings and marks, what is hidden or shown in
   * `area` (in the box above the grid too), the window's size and the box's size and scrollbars
   * are heard by themselves; call it after a change they do not show, such as an element added
   * to or taken from `area` outside the grid, or a stylesheet that hides rows or moves the grid
   * in its box.
   */
  refresh(): void;
  dispose(): void;
}

/**
 * Room for a sheet's headings and its first rows in a window shorter than the page. A page that
 * scrolls its own content down there gives its sheet's area a least height (DESIGN.md, "A window
 * smaller than its page"); a fixed height fits one layout at 100%, not more heading rows, another
 * orientation or a zoom. This writes on `area`, as `property`, the least height of the box the
 * grid scrolls in (marked `data-hubble-sheet-scroll`) that shows the grid's headings and its
 * `rows`th row under them whole: from the top of what the box scrolls (inside its edge, so its
 * padding and the grid's own margin count) to the end of that row, at the zoom the grid is laid
 * out at, with the box's edges and a scrollbar along its bottom that takes room (a Mac with a
 * mouse: 11px) added. It is the box's height, not the area's: the area holds only the box, or the
 * page adds what else it holds in its CSS (`calc(var(--work-area-room) + 30px)` for a 30px strip
 * above the box). The page's CSS gives it as the area's least height:
 *
 *     .work-area { min-height: var(--work-area-room, calc(4 * var(--hubble-sheet-row-height) + 2px)); }
 *
 * A row whose every cell is `aria-hidden` (a filler) is passed over, its height kept; a lane
 * header or a band is a row; a row the grid does not have counts as Hubble's row height. It is
 * written in the task that changes it, so the frame drawn next has it: after the grid's rows or
 * headings change or anything in `area` is hidden or shown, in the box above the grid too, but
 * not Hubble's own chrome over the grid (a mutation observer, which runs before the frame is
 * drawn); when the window is resized (its `resize`, before the frame's resize observers run),
 * which can bring a scrollbar along the box's bottom or take one away; and on `zoom(laid)`, in
 * the task Hubble lays the zoom out in. The grid's part is measured in its own lengths, which its
 * zoom does not change, so a pinch's picture does not count. Any other change to the box's size
 * is heard by a resize observer of the box's border box that only reads; the room is written in
 * the next frame, before it is drawn, since Hubble's viewport observes the same box and a write
 * there would raise a ResizeObserver loop. (Its content box would also hear a scrollbar come and
 * go while Hubble's own observers run, and be left undelivered, which is a loop error too.) Once
 * a scrollbar along the box's bottom is counted, its room is kept until the box's width, the
 * grid's width or the zoom changes: a box that grows by it and no longer needs it would otherwise
 * shrink, need it again, and never settle. With no such box the room is measured from the grid's
 * top. For a grid that draws its rows from the top: a virtualised grid's spacer rows would count
 * as rows.
 */
export function keepSpreadsheetRoom(
  options: SpreadsheetRoomOptions,
): SpreadsheetRoom {
  const { root, area, property } = options;
  const wanted = Math.max(1, Math.floor(options.rows ?? 2));
  const box = spreadsheetRoomBox(root, area);
  /** The grid's part at 100%, its own top margin included, or undefined while it is not drawn. */
  let grid: number | undefined;
  /** The box's part, which the grid's zoom does not change: what it holds above the grid (its padding). */
  let above = 0;
  /** The box's edges and a scrollbar along its bottom that takes room, and the widths they were read at. */
  let edges = 0;
  let edgesAt = "";
  let laid = 1;
  let gone = false;
  /** The frame a change of the box's size or scrollbars is measured in. */
  let soon: number | undefined;
  const write = () => {
    if (gone || grid === undefined) return;
    const value = `${String(Math.round((above + edges + grid * laid) * 100) / 100)}px`;
    if (area.style.getPropertyValue(property) !== value)
      area.style.setProperty(property, value);
  };
  /** The widths that decide whether a scrollbar runs along the box's bottom. */
  const widths = () =>
    box === undefined
      ? ""
      : `${String(box.offsetWidth)} ${String(root.offsetWidth)} ${String(laid)}`;
  const readEdges = () => {
    if (box === undefined) return;
    const at = widths();
    const now = Math.max(0, box.offsetHeight - box.clientHeight);
    edges = at === edgesAt ? Math.max(edges, now) : now;
    edgesAt = at;
  };
  const measure = () => {
    if (gone) return;
    const rows = spreadsheetRoomHeight(root, wanted);
    if (rows === undefined) {
      grid = undefined;
      return;
    }
    const margin = spreadsheetOwnLength(root, "marginTop");
    grid = rows + margin;
    above = box === undefined ? 0 : spreadsheetAboveGrid(root, box, margin);
    readEdges();
    write();
  };
  const observer =
    typeof MutationObserver === "function"
      ? new MutationObserver((records) => {
          if (records.some((record) => changesRows(root, record)))
            measure();
        })
      : undefined;
  observer?.observe(area, { subtree: true, childList: true, attributes: true });
  // Only reads: a write here changes the box Hubble's viewport observes, in the same frame. Its
  // border box: a scrollbar does not change it, a width that brings one does.
  const resized =
    box !== undefined &&
    typeof ResizeObserver === "function" &&
    typeof requestAnimationFrame === "function"
      ? new ResizeObserver(() => {
          if (gone || grid === undefined || soon !== undefined) return;
          if (
            widths() === edgesAt &&
            box.offsetHeight - box.clientHeight <= edges
          )
            return;
          soon = requestAnimationFrame(() => {
            soon = undefined;
            measure();
          });
        })
      : undefined;
  if (box !== undefined) resized?.observe(box, { box: "border-box" });
  // The window's own resize comes in the frame before its animation callbacks and resize
  // observers run, so a room measured there is in the first frame drawn at the new size, and no
  // observer of the box has yet seen it change, so no loop. Heard only by the resize observer, it
  // was written a frame late: one painted frame showed VENICE's box 11px short, its new
  // scrollbar over the second row (December 12, 2026).
  const view = area.ownerDocument?.defaultView;
  const resizedWindow = () => {
    if (soon !== undefined && typeof cancelAnimationFrame === "function")
      cancelAnimationFrame(soon);
    soon = undefined;
    measure();
  };
  view?.addEventListener("resize", resizedWindow);
  measure();
  return {
    zoom(next) {
      if (!(next > 0) || next === laid) return;
      laid = next;
      // Hubble has just laid the box out at this zoom, so whether a scrollbar runs along its
      // bottom now is read with no layout of its own.
      if (grid !== undefined) readEdges();
      write();
    },
    refresh: measure,
    dispose() {
      gone = true;
      observer?.disconnect();
      resized?.disconnect();
      view?.removeEventListener("resize", resizedWindow);
      if (soon !== undefined && typeof cancelAnimationFrame === "function")
        cancelAnimationFrame(soon);
      soon = undefined;
    },
  };
}

/** The box the grid scrolls in, inside `area`, or undefined. */
function spreadsheetRoomBox(
  root: HTMLTableElement,
  area: HTMLElement,
): HTMLElement | undefined {
  const box =
    typeof root.closest === "function"
      ? root.closest<HTMLElement>(`[${SHEET_MARKS.scroll}]`)
      : null;
  return box !== null && box !== root && area.contains(box) ? box : undefined;
}

/** One of the grid's own lengths from its style, in px at 100% (0 where it has none). */
function spreadsheetOwnLength(
  root: HTMLTableElement,
  name: "marginTop",
): number {
  if (typeof getComputedStyle !== "function") return 0;
  const length = Number.parseFloat(getComputedStyle(root)[name]);
  return Number.isFinite(length) ? length : 0;
}

/**
 * What the box holds above the grid, from the top of what it scrolls (inside its edge) to the top
 * of the grid's margin, which the grid's zoom does not change: the box's padding, and anything
 * the page puts above the grid in it. Read in the box's layout, with a pinch's picture (a
 * transform on the box) taken off and its scroll put back to the top. The picture's scale is
 * read from the transform: the box's drawn height over its offsetHeight, a whole number, is off
 * by up to half a pixel in its height, and a room measured with it changed with the scroll.
 */
function spreadsheetAboveGrid(
  root: HTMLTableElement,
  box: HTMLElement,
  margin: number,
): number {
  const outer = box.getBoundingClientRect();
  const inner = root.getBoundingClientRect();
  const styled = typeof getComputedStyle === "function";
  const picture = styled ? spreadsheetPictureScale(getComputedStyle(box).transform) : 1;
  const zoom = styled ? Number.parseFloat(getComputedStyle(root).zoom) : Number.NaN;
  const top = (inner.top - outer.top) / picture - box.clientTop + box.scrollTop;
  return Math.max(0, top - margin * (zoom > 0 ? zoom : 1));
}

/** The up and down scale of a transform as getComputedStyle gives it (`none`, `matrix()` or `matrix3d()`). */
function spreadsheetPictureScale(transform: string | undefined): number {
  const values = /^matrix(3d)?\(([^)]*)\)$/u.exec(transform ?? "");
  if (values === null) return 1;
  const scale = Number.parseFloat(values[2]?.split(",")[values[1] ? 5 : 3] ?? "");
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

/** Marks that a grid changes as it is used and that never change a row's height. */
const ROOM_QUIET_ATTRIBUTE =
  /^(?:aria-|data-hubble-spreadsheet-|data-hubble-cell-|data-hubble-tip|tabindex$|id$|title$)/u;

/** The layer Hubble draws its chrome over the grid in, inside the grid's box (runtime.tsx). */
const HUBBLE_SHEET_CHROME = ".hubble-spreadsheet-chrome";

/**
 * A change that can move the grid's headings or rows: anything hidden or shown in the area, in
 * the box above the grid too (a notice of the page's); rows or cells added or taken away; what is
 * in a heading cell (`th`: a lane header's own content comes a frame or two after its row); a
 * mark on the grid, a row or a cell, apart from those a grid changes as it is used (selection,
 * cell states, tips). What a data cell (`td`) holds does not count, its marks and content alike
 * (a slider being dragged, a value arriving): a row keeps its height whatever its cells say. Nor
 * does Hubble's chrome over the grid in its box (its layer, with the fill handle and a cell's list
 * button), which it shows and hides as its box is resized, in a resize observer: measured there, a
 * room that changed would be written while the box's observers run. Only that layer is passed
 * over: passing over all the box held outside the grid left a notice of the page's above the grid
 * unheard, so the room stayed as it was until `refresh()` (December 12, 2026).
 */
function changesRows(root: HTMLTableElement, record: MutationRecord): boolean {
  const target = record.target;
  const element =
    target.nodeType === 1 ? (target as Element) : target.parentElement;
  if (
    typeof element?.closest === "function" &&
    element.closest(HUBBLE_SHEET_CHROME) !== null
  )
    return false;
  if (record.type === "attributes" && record.attributeName === "hidden")
    return true;
  if (target !== root && !root.contains(target)) return false;
  if (element === null) return false;
  const cell = element.closest("td, th");
  if (cell !== null && cell !== element && cell.nodeName === "TD") return false;
  if (record.type === "attributes")
    return !ROOM_QUIET_ATTRIBUTE.test(record.attributeName ?? "");
  if (/^(?:TABLE|THEAD|TBODY|TFOOT|TR)$/u.test(element.nodeName)) return true;
  return cell !== null && cell.nodeName === "TH";
}

/**
 * From the grid's top to the end of its `wanted`th row under the headings, at 100% (offsetTop and
 * offsetHeight are the grid's own lengths under its zoom); undefined when it is not drawn.
 */
function spreadsheetRoomHeight(
  root: HTMLTableElement,
  wanted: number,
): number | undefined {
  if (!root.isConnected || root.offsetHeight === 0) return undefined;
  const head = root.tHead;
  let end =
    head && head.offsetHeight > 0 ? head.offsetTop + head.offsetHeight : 0;
  let count = 0;
  for (const body of Array.from(root.tBodies))
    for (const row of Array.from(body.rows)) {
      if (row.offsetHeight === 0) continue;
      if (
        Array.from(row.cells).every(
          (cell) => cell.getAttribute("aria-hidden") === "true",
        )
      )
        continue;
      end = row.offsetTop + row.offsetHeight;
      if (++count === wanted) return end;
    }
  const row =
    typeof getComputedStyle === "function"
      ? Number.parseFloat(
          getComputedStyle(root).getPropertyValue("--hubble-sheet-row-height"),
        )
      : Number.NaN;
  return end + (wanted - count) * (row > 0 ? row : 38);
}

/**
 * Whether this Hubble draws each cell's state on a grid mounted with `cellStates`
 * (module-spreadsheet-cell-states-v1). Where it does not, the page draws its own as before.
 */
export async function spreadsheetCellStatesSupported(): Promise<boolean> {
  const runtime = await loadRuntime();
  return runtime.cellStatesSupported === true;
}
/**
 * Whether this Hubble draws lanes (module-spreadsheet-lanes-v1). Put `data-hubble-lanes` on
 * the grid, and the lane marks on its cells, only where it does.
 */
export async function spreadsheetLanesSupported(): Promise<boolean> {
  const runtime = await loadRuntime();
  return runtime.lanesSupported === true;
}
/**
 * Whether this Hubble draws a lane that shows no column as its header alone and says how wide
 * that is (module-spreadsheet-empty-lanes-v1). Where it does not, a page keeps a width of its own
 * for such a lane.
 */
export async function spreadsheetEmptyLanesSupported(): Promise<boolean> {
  const runtime = await loadRuntime();
  return runtime.emptyLanesSupported === true;
}
/**
 * Whether this Hubble keeps a lane that shows no column no wider than the lane open, given
 * `emptyWidth(openWidth)` (module-spreadsheet-empty-lane-open-width-v1). Where it does not, the
 * argument is ignored and a lane of one narrow column can be wider minimized than open.
 */
export async function spreadsheetEmptyLaneOpenWidthSupported(): Promise<boolean> {
  const runtime = await loadRuntime();
  return runtime.emptyLaneOpenWidthSupported === true;
}
/** A heading across the grid for the rows under it, in a cell that carries `data-hubble-lane-heading`. */
export async function mountSpreadsheetLaneHeading(
  options: SpreadsheetLaneHeadingOptions,
): Promise<SpreadsheetColumnGroupControls> {
  const runtime = await loadRuntime();
  if (typeof runtime.mountLaneHeading !== "function")
    throw new Error(`Host does not supply ${MODULE_SPREADSHEET_LANES_FEATURE}`);
  return runtime.mountLaneHeading(options);
}
/** Whether this Hubble's Columns menu draws Clear all columns for `onClearAll`. */
export async function spreadsheetColumnClearSupported(): Promise<boolean> {
  const runtime = await loadRuntime();
  return runtime.columnClearSupported === true;
}
/** Whether this Hubble's Columns menu draws the page's own commands from `getActions`. */
export async function spreadsheetColumnActionsSupported(): Promise<boolean> {
  const runtime = await loadRuntime();
  return runtime.columnActionsSupported === true;
}
/** Whether this Hubble's Columns editor has column sections. Older hosts show the plain editor. */
export async function spreadsheetColumnSectionsSupported(): Promise<boolean> {
  const runtime = await loadRuntime();
  return typeof runtime.spreadsheetColumnsOnScreen === "function";
}
export interface SpreadsheetColumnEditorOptions {
  readonly root: HTMLElement;
  /** Include hidden fields and use unique, stable IDs for fields and groups. */
  getItems(): readonly SpreadsheetColumnEditorItem[];
  onVisibilityChange(id: string, visible: boolean): void;
  /** One batch per drag; apply immediately and save once. Requires column-paint-v1. */
  onVisibilityChanges?(
    changes: readonly { id: string; visible: boolean }[],
  ): void;
  /** Move a field or group before a sibling. Null means the end of its list. */
  onMove?(id: string, beforeId: string | null): void;
  /** Column sections: the Expanded / Collapsed word on a section's row. Requires column-sections-v1. */
  onExpandedChange?(groupId: string, expanded: boolean): void;
  /** Column sections: When collapsed ticks; a section's tick-all arrives as one batch. */
  onShownWhenCollapsedChanges?(
    changes: readonly {
      readonly id: string;
      readonly shownWhenCollapsed: boolean;
    }[],
  ): void;
  /**
   * Clear all columns, at the foot of the menu. Requires column-clear-v1: check
   * spreadsheetColumnClearSupported() first, because an older Hubble draws no such row.
   * Hubble asks before anything changes, then calls this to hide every column in the list.
   * Return a function that puts them back as they were: Hubble's toast offers it as Undo
   * for five seconds, and ⌘Z runs it while the toast shows. Keep the step in the page's
   * own undo too, so a later ⌘Z in the grid still reaches it.
   */
  onClearAll?(): (() => void) | void;
  /**
   * Commands of the page's own for the whole list, such as Match lanes, in the menu's top row
   * before Clear all. Requires column-actions-v1: check spreadsheetColumnActionsSupported()
   * first, because an older Hubble draws none, and keep the command somewhere else on the page
   * for it. Up to four, each with its own id and a label of up to 32 characters. Read on every
   * refresh(); choosing one calls `onAction` and leaves the menu open, redrawn, so the ticks
   * show what it changed.
   */
  getActions?(): readonly SpreadsheetColumnEditorAction[];
  onAction?(id: string): void;
}
/** A command of the page's own in the Columns menu's top row. */
export interface SpreadsheetColumnEditorAction {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
  /** What it does, or why it is disabled, as its tip. */
  readonly title?: string;
}
/** A search field for the page's own toolbar. Requires column-search-v1. */
export interface SpreadsheetColumnSearchOptions {
  /** An empty slot in the page's toolbar. The field keeps one width. */
  readonly root: HTMLElement;
  /** The same items as the Columns menu: every column the page has, by stable ID. */
  getItems(): readonly SpreadsheetColumnEditorItem[];
  /**
   * Called as the operator types, again after refresh() when the items change what
   * the search matches, and with null once it is cleared. Show only the matching
   * columns and keep the ones that name each row. It is a view: never save it.
   */
  onSearch(search: SpreadsheetColumnSearch | null): void;
  /** Enter, Down Arrow, or Escape in an empty field hand the keyboard back to the sheet. */
  onFocusGrid?(): void;
}
export interface SpreadsheetColumnSearch {
  /** What the operator typed, trimmed. */
  readonly query: string;
  /** Columns whose own name, or whose section's name, has every typed word. In item order. */
  readonly fieldIds: readonly string[];
  /** Sections whose name matches or that hold a matching column. */
  readonly groupIds: readonly string[];
}
export interface SpreadsheetColumnSearchControls {
  /** Call after the items change, such as on another tab. */
  refresh(): void;
  /** Show every column again. */
  clear(): void;
  /** Put the cursor in the field, as Command-F does. */
  focus(): void;
  dispose(): void;
}
/** What the search field does: mark matching cells, keep matching rows, or keep matching columns. */
export type SpreadsheetSearchMode = "find" | "rows" | "columns";
/**
 * The Button Matrix's search field in a module page (module-spreadsheet-search-v1). The operator
 * picks what it does. Find marks the cells whose text has every typed word and steps through
 * them; Rows keeps only the rows holding one; Columns keeps only the columns whose names have
 * them, as the column search does. Hubble searches, counts and marks the cells; the page hides
 * rows and columns and selects. It is a view: never save it.
 */
export interface SpreadsheetSearchOptions {
  /** An empty slot in the page's own toolbar or header. */
  readonly root: HTMLElement;
  /** The choice the field starts on. Defaults to "find". */
  readonly mode?: SpreadsheetSearchMode;
  /** Columns: the same items as the Columns menu, every column the page has, by stable ID. */
  getItems(): readonly SpreadsheetColumnEditorItem[];
  /**
   * Columns: called as the operator types, again after refresh() when the items change what the
   * search matches, and with null once it is cleared or another choice is picked. Show only the
   * matching columns and keep the ones that name each row, exactly as for onSearch.
   */
  onColumns(search: SpreadsheetColumnSearch | null): void;
  /** Find and Rows: the element holding cells with data-hubble-row and data-hubble-column. */
  grid(): HTMLElement | null;
  /** Find and Rows: every row that can show, in display order, whatever Rows hides now. */
  getRows(): readonly string[];
  /**
   * Find and Rows: the columns the page shows when the search hides none, in display order. Their
   * cells are searched. The page's own Show ticks and collapsed sections still apply.
   */
  getColumns(): readonly string[];
  /** What the cell shows. Return an empty string for cells that should not be searched. */
  getText(address: SpreadsheetAddress): string;
  /**
   * Where a cell sits in the grid when its data-hubble-row and data-hubble-column differ from
   * its address, as when a layout draws columns as rows.
   */
  getCellAttributes?(address: SpreadsheetAddress): SpreadsheetAddress;
  /** Rows that stay together when one of them matches. */
  getRowGroup?(rowId: string): string;
  /**
   * Rows: called with the rows to show, in display order, and with null to show every row again.
   * No row matched gives an empty list. Rows are worked out as the operator types and not when
   * data changes, so a row being edited never vanishes under the editor.
   */
  onRows(rowIds: readonly string[] | null): void;
  /** Find and Rows: select and scroll to the match the search stands on. */
  onSelect?(address: SpreadsheetAddress): void;
  /** Return in Columns, or Escape: the sheet takes the keyboard back. */
  onFocusGrid?(): void;
  onError?(error: Error): void;
}
export interface SpreadsheetSearchControls {
  /** The cells or the items changed: search again. Rows keeps the rows it shows. */
  refresh(): void;
  /** Bring back a row Rows hides, for example after Undo changed one of its cells. */
  reveal(address: SpreadsheetAddress): void;
  /** Put the cursor in the field, as Command-F does. */
  focus(): void;
  /** Clear the words; everything shows again. The choice stays. */
  clear(): void;
  /** Where the search stands, for a page's own checks. */
  state(): {
    query: string;
    mode: SpreadsheetSearchMode;
    matches: number;
    rows: number | null;
    columns: number | null;
  };
  dispose(): void;
}
export interface SpreadsheetSheetsOptions {
  readonly root: HTMLElement;
  getState(): {
    sheets: { id: string; name: string }[];
    activeSheetId: string;
    counts: ReadonlyMap<string, number>;
    canMoveSelection?: boolean;
    /**
     * The fewest sheets the page keeps: Remove sheet is disabled while there are this many or
     * fewer, and "Keep at least one sheet" says why when it is 1. 1 when left out. 0 lets the last
     * sheet go, for a page whose sheets are optional beside views of its own, as a converter
     * page's channel sheets are; it then shows no tab until a sheet is added.
     */
    minSheets?: 0 | 1;
    /**
     * Names a sheet may not take on this page, such as the names of the page's own views beside
     * its sheets. The sheet name dialog refuses one in any case, with spaces round it or not,
     * inline under the field with the name kept as typed, as it refuses a name another sheet
     * has; a sheet that already has one may keep it when renamed.
     */
    reservedNames?: readonly string[];
  };
  onSelect(id: string): void;
  onCreate(name: string): void;
  onRename(id: string, name: string): void;
  onRemove(id: string): void;
  onReorder(id: string, beforeId: string | null): void;
  onMoveSelection?(id: string): void;
}
export interface SpreadsheetViewportOptions {
  readonly root: HTMLElement;
  readonly viewport: HTMLElement;
  /** `edge` marks the last frozen column, which casts the shadow on a sheet drawn by marks. */
  getFrozen?(): readonly {
    element: HTMLElement;
    left: number;
    edge?: boolean;
  }[];
  /**
   * The grid was laid out at a new zoom: `ratio` is the zoom shown and `laid` the zoom the grid
   * is laid out at. While a pinch runs the grid is drawn as a picture between layouts, so the two
   * differ until it rests, when this is called with both at the ratio it rests at. A sheet that
   * places its own rows (a virtualised one) works them out from `laid`.
   */
  onZoom?(ratio: number, laid: number): void;
  /**
   * The sheet's name on its page, such as `cameras`: Hubble keeps its zoom on this Mac under the
   * module, page and this name, 250ms after it last changed, and opens the sheet at it again.
   * One sheet, one name; a sheet per tab has a name per tab (`showSheet` when one grid shows
   * each tab in turn). Without it the zoom is not kept.
   * Up to 120 characters.
   */
  readonly sheet?: string;
  /** The smallest and largest zoom, inside 0.1 to 4 (the defaults), for pinch and buttons alike. */
  readonly min?: number;
  readonly max?: number;
  /**
   * An empty element where Hubble draws its zoom control: −, the percentage (which puts the
   * sheet back to 100%) and +. It drives the same zoom as a pinch and shows it as it changes.
   * Give it a place in the sheet's toolbar, not its footer: the control is one of the toolbar's
   * controls, 26px as they are, and a footer strip holds the page's quiet words. Hubble marks it
   * `data-hubble-sheet-zoom` and owns what is in it until `dispose`.
   */
  readonly zoomControl?: HTMLElement;
}
/**
 * A zoom the page saved itself before Hubble kept one for each sheet, such as one zoom for the
 * whole page, carried over once (owner decision 35). `seedSpreadsheetZoom` keeps `ratio` for
 * each of `sheets` that has no zoom kept on this Mac and was not zoomed in this page, as if the
 * operator had left it there: the sheet opens at it, in this opening or a later one, in any
 * window of the page, as at any kept zoom, and a sheet on screen at 100% with nothing kept is laid
 * out at it in the next frame. A sheet with a zoom of its own keeps it; 100%, or a zoom outside
 * 10% to 400%, keeps nothing. Its promise is true once Hubble knows which sheets have a zoom kept
 * and has kept the seed for the rest, so the page may delete its own copy; false when HubDash did
 * not answer in time, having kept nothing, so the page keeps its copy for its next opening. Name
 * every sheet the page uses, shown or not. A call before the page's sheets mount (from its first
 * script) means no sheet is drawn at 100% first; a later call lays out a sheet already on screen
 * at the seed. Each call keeps its own `ratio` for its own `sheets`, so a page whose sheets had
 * different zooms calls it once for each.
 */
export interface SpreadsheetZoomSeed {
  /** Every sheet name the page keeps a zoom under (`SpreadsheetViewportOptions.sheet`). */
  readonly sheets: readonly string[];
  /** The zoom to keep, as a ratio: 1.25 for 125%. */
  readonly ratio: number;
}
export interface SpreadsheetViewportControls {
  /** Reads `getFrozen` again, after the page has drawn its frozen cells anew. */
  refresh(): void;
  /** The zoom shown: what a pinch, the zoom control or `zoomTo` last set. */
  ratio(): number;
  /**
   * Lays the sheet out at `ratio` (kept inside `min` and `max`) at once, with no picture, and
   * keeps it. What was under `anchor` (a point of the viewport's box, from its top left corner;
   * the middle when not given) stays there. Returns the zoom set.
   */
  zoomTo(
    ratio: number,
    options?: { readonly anchor?: { readonly x: number; readonly y: number } },
  ): number;
  /** Zooms `step` stops in (positive) or out (negative), as − and + do. Returns the zoom set. */
  zoomBy(step: number): number;
  /** Back to 100%. Returns 1. */
  reset(): number;
  /**
   * The grid now shows another sheet, such as the tab just opened in it: Hubble keeps the zoom
   * under `sheet` from here on and lays the grid out at the zoom kept for it (100% when none
   * is), in the same task when Hubble has it already, so no frame shows the sheet before's zoom
   * or 100%. The zoom of the sheet before is kept under its own name. Call it in place of
   * `dispose` and a new mount when one grid shows one tab at a time.
   */
  showSheet(sheet: string): void;
  /** Puts the sheet back at 100% and takes the control away. False when already disposed. */
  dispose(): boolean;
}
export interface SpreadsheetWorkbookTransfer {
  copy(text: string): void;
  paste(write: (text: string) => void): void;
  dispose(): void;
}
function requireWorkbookTools<T>(factory: T | undefined): T {
  if (typeof factory !== "function")
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_WORKBOOK_TOOLS_FEATURE}`,
    );
  return factory;
}
export async function createSpreadsheetWorkbookTools(table: ModulePageTable) {
  requireCustomPage();
  const url = new URL(
    "/api/module-controls/workbook-tools-v1.js",
    location.href,
  ).href;
  let runtime: {
    workbookTools?: (input: ModulePageTable) => SpreadsheetWorkbookTools;
  };
  try {
    runtime = await import(/* @vite-ignore */ url);
  } catch (cause) {
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_WORKBOOK_TOOLS_FEATURE}`,
      { cause },
    );
  }
  return requireWorkbookTools(runtime.workbookTools)(table);
}
export async function mountSpreadsheetToolbar(
  options: SpreadsheetToolbarOptions,
) {
  return requireWorkbookTools((await loadRuntime()).mountToolbar)(options);
}
export async function mountSpreadsheetColumnEditor(
  options: SpreadsheetColumnEditorOptions,
) {
  const { mountColumnEditor } = await loadRuntime();
  if (!mountColumnEditor)
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_COLUMN_EDITOR_FEATURE}`,
    );
  return mountColumnEditor(options);
}
/** The shared column search field in a module-chosen toolbar slot. */
export async function mountSpreadsheetColumnSearch(
  options: SpreadsheetColumnSearchOptions,
): Promise<SpreadsheetColumnSearchControls> {
  const { mountColumnSearch } = await loadRuntime();
  if (!mountColumnSearch)
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_COLUMN_SEARCH_FEATURE}`,
    );
  return mountColumnSearch(options);
}
/** The search field with Find, Rows and Columns, in a module-chosen slot. */
export async function mountSpreadsheetSearch(
  options: SpreadsheetSearchOptions,
): Promise<SpreadsheetSearchControls> {
  const { mountSearch } = await loadRuntime();
  if (!mountSearch)
    throw new Error(
      `Host does not supply ${MODULE_SPREADSHEET_SEARCH_FEATURE}`,
    );
  return mountSearch(options);
}
export async function mountSpreadsheetSheets(
  options: SpreadsheetSheetsOptions,
) {
  return requireWorkbookTools((await loadRuntime()).mountSheets)(options);
}
export async function mountSpreadsheetViewport(
  options: SpreadsheetViewportOptions,
): Promise<SpreadsheetViewportControls> {
  const opening = markOpening(options);
  try {
    return requireWorkbookTools((await loadRuntime()).mountViewport)(options);
  } catch (error) {
    if (opening) {
      options.viewport.removeAttribute(SHEET_OPENING);
      openingBeforeAnswer.delete(options.viewport);
    }
    throw error;
  }
}

/** On a sheet's box while it waits to open at a zoom other than 100% (K5's `opening`). */
const SHEET_OPENING = SHEET_MARKS.opening;
/** HubDash's question and answer about the zoom it keeps for each of a page's sheets. */
const SHEET_ZOOM_MESSAGE = "hubble.module.spreadsheet.zoom.v1";
/**
 * The zoom HubDash keeps for each of the page's sheets, as it said when the page started: asked
 * once as this file loads in a Hubble custom page, long before Hubble's sheet runtime (about 3 MB)
 * has loaded. Undefined until it answers. Hubble's runtime asks again for itself; this answer only
 * says which sheets to hide until they open at their zoom (`markOpening`).
 */
let startZooms: Readonly<Record<string, number>> | undefined;
/** Whether HubDash has been asked and has not answered yet (`askStartZooms`). */
let askingStartZooms = false;
/**
 * The named sheets' boxes hidden while HubDash's answer was still on its way (`markOpening`), each
 * with its sheet's name: shown again when the answer says the sheet opens at 100%.
 */
const openingBeforeAnswer = new Map<HTMLElement, string>();
/**
 * The seed the page asked for each sheet (`seedSpreadsheetZoom`), for a sheet with no zoom kept,
 * from every call, as Hubble's runtime keeps them: a page whose sheets had different zooms calls it
 * once for each zoom, and every call's sheets are hidden until they open at their seed, not only the
 * last call's. A sheet named in two calls keeps the first call's ratio, and a ratio Hubble keeps
 * nothing for (100%, or outside 10% to 400%) is not one, so a later call may still seed that sheet.
 */
const startSeeds = new Map<string, number>();
/** A ratio Hubble keeps for a seed: inside 10% to 400% and not 100% (its sheet-zoom-preference). */
const seedRatio = (ratio: number): boolean =>
  Number.isFinite(ratio) && ratio >= 0.1 && ratio <= 4 && Math.abs(ratio - 1) > 0.001;

function askStartZooms(): void {
  if (
    typeof window === "undefined" ||
    typeof location === "undefined" ||
    typeof MessageChannel === "undefined" ||
    !isCustomPage()
  )
    return;
  const channel = new MessageChannel();
  // No answer: the boxes hidden meanwhile are the runtime's to show, as it asks HubDash itself and
  // shows each sheet once it knows its zoom, or when no answer comes.
  const timer = setTimeout(() => {
    channel.port1.close();
    askingStartZooms = false;
    openingBeforeAnswer.clear();
  }, 400);
  channel.port1.onmessage = ({ data }: MessageEvent<unknown>) => {
    clearTimeout(timer);
    channel.port1.close();
    askingStartZooms = false;
    const zooms =
      typeof data === "object" && data !== null && "zooms" in data
        ? (data as { zooms: unknown }).zooms
        : undefined;
    startZooms = Object.fromEntries(
      typeof zooms !== "object" || zooms === null
        ? []
        : Object.entries(zooms).filter(
            (entry): entry is [string, number] =>
              typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] > 0,
          ),
    );
    // A sheet hidden before the answer came that opens at 100% after all is shown at once.
    for (const [box, sheet] of openingBeforeAnswer)
      if (!opensZoomed(sheet)) box.removeAttribute(SHEET_OPENING);
    openingBeforeAnswer.clear();
  };
  try {
    window.parent.postMessage(
      { type: SHEET_ZOOM_MESSAGE, read: true },
      new URL(location.href).origin,
      [channel.port2],
    );
    askingStartZooms = true;
  } catch {
    clearTimeout(timer);
    channel.port1.close();
  }
}

/** Whether HubDash's answer, or the page's seed with none kept, opens `sheet` at another zoom. */
function opensZoomed(sheet: string): boolean {
  const ratio = startZooms?.[sheet] ?? startSeeds.get(sheet);
  return ratio !== undefined && Math.abs(ratio - 1) >= 1e-6;
}
askStartZooms();

/**
 * Hides a named sheet's box until Hubble's runtime has laid the sheet out at its zoom, when HubDash
 * has said the sheet opens at a zoom other than 100% (kept, or the page's seed with none kept).
 * Written before the sheet is first drawn, in the call the page makes as it draws it; the runtime
 * takes it off in the frame the grid is laid out at the zoom, or as it hears the sheet opens at 100%
 * after all, and this file takes it off if the runtime cannot mount. A sheet at 100% is never
 * hidden. A runtime that knows the zoom already lays it out before the next frame is drawn, so the
 * box is hidden in no frame then; one that has loaded but not yet heard HubDash's answer keeps it
 * hidden until it has (a router's seeded sheet, drawn just after the runtime loaded). Before, a
 * router's Matrix kept at 150% was drawn at 100% for about 170ms while the runtime loaded, then at
 * 150% (Hubble's review of round 10a). A named sheet drawn while HubDash's answer is still on its
 * way is hidden too, and shown again as soon as the answer says it opens at 100%: it was drawn at
 * 100% for a few frames and then jumped to its zoom when the answer came late (Cyanview's Devices
 * and Camera Configuration on a preview with slow requests; the check of merge 12).
 */
function markOpening(options: SpreadsheetViewportOptions): boolean {
  const sheet = options.sheet;
  if (typeof sheet !== "string") return false;
  const waiting = startZooms === undefined;
  if (waiting ? !askingStartZooms : !opensZoomed(sheet)) return false;
  const box = options.viewport as HTMLElement | undefined;
  if (typeof box?.setAttribute !== "function") return false;
  box.setAttribute(SHEET_OPENING, "");
  if (waiting) openingBeforeAnswer.set(box, sheet);
  return true;
}
/**
 * Seeds the page's sheets' zoom once from a zoom the page saved itself before Hubble kept one per
 * sheet (`SpreadsheetZoomSeed`, owner decision 35). Each call keeps its own ratio for its own
 * sheets. Part of the page kit: a Hubble without `module-page-kit-v1` does not supply it.
 */
export async function seedSpreadsheetZoom(
  seed: SpreadsheetZoomSeed,
): Promise<boolean> {
  if (seedRatio(seed.ratio))
    for (const sheet of seed.sheets)
      if (!startSeeds.has(sheet)) startSeeds.set(sheet, seed.ratio);
  const { seedZoom } = await loadRuntime();
  if (typeof seedZoom !== "function")
    throw new Error("Host does not supply module-page-kit-v1");
  return seedZoom(seed);
}
export async function createSpreadsheetWorkbookTransfer(root: HTMLElement) {
  return requireWorkbookTools((await loadRuntime()).createTransfer)(root);
}
