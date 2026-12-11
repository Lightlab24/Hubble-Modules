/**
 * The page kit's sheet (K5): what a module marks, and what its cells and its mounted sheet
 * controls may say. Nothing here imports from the app, so the public SDK copies the file as it is.
 *
 * A module marks its own grid and Hubble draws it. The grid's behaviour is still
 * `mountSpreadsheetControls`; these are the fields and options the kit adds to it.
 */

/** The marks of a sheet. The page puts them on its own elements; Hubble's stylesheet draws them. */
export const SHEET_ATTRIBUTES = {
  /** On the grid: the element that holds the cells, and the `root` of the sheet controls. */
  sheet: 'data-hubble-sheet',
  /** On the element the grid scrolls in, when that is not the grid itself. */
  scroll: 'data-hubble-sheet-scroll',
  /** On the cell that holds a row's number. */
  rowNumber: 'data-hubble-row-number',
  /** On the empty cell where the row numbers meet the column headings. */
  corner: 'data-hubble-corner',
  /**
   * On a cell that stays put when the sheet scrolls sideways. `--hubble-frozen-left` is how far
   * from the left it stays. The value `edge` is the last frozen column, which casts the shadow.
   */
  frozen: 'data-hubble-frozen',
  /** On a cell that stays put when the sheet scrolls down. `--hubble-sheet-pinned-top` is where. */
  pinned: 'data-hubble-pinned',
  /**
   * On the cell that names a column. Its words say where it is in a table that has no lanes:
   * `start` and `end` for the first and last heading. `data-hubble-column` beside it is the
   * column's ID, which is how the keyboard reaches a sort heading inside it.
   */
  columnHeading: 'data-hubble-column-heading',
  /** On an empty element inside a cell that holds no value: Hubble draws the dash and names it. */
  cellEmpty: 'data-hubble-cell-empty',
  /** On an empty element inside a cell whose `kind` is a control: Hubble draws the control in it. */
  cellControl: 'data-hubble-cell-control',
} as const

/** A cell, by the stable IDs of its row and its column. */
export interface SheetCellAddress {
  readonly rowId: string
  readonly columnId: string
}

/**
 * A control Hubble draws inside a cell, in the cell's `data-hubble-cell-control` slot:
 *
 * - `segmented`: one of the cell's `choices` (a list, two to five of them). `value` is the chosen
 *   one's value. A press changes it; from the keyboard, Enter on the cell and then Left and Right.
 * - `switch`: on or off. `value` is `TRUE` or `FALSE`. A press or Space changes it.
 * - `button`: `value` is its words. A press, Enter or Space calls `onCellAction`.
 */
export type SheetCellControlKind = 'segmented' | 'switch' | 'button'

/** What a cell may say besides the states it already had. Drawn on a grid mounted with `cellStates`. */
export interface SheetCellStates {
  /**
   * The value is on its way to the device. The cell keeps its value at full strength and shows a
   * spinner at its trailing edge, in place of the Not sent tag.
   */
  readonly sending?: boolean
  /** The rows this cell stands for hold different values. Leave `value` empty: Hubble writes "Mixed". */
  readonly mixed?: boolean
  /** The value comes from somewhere else until it is set here. Quieter text; still editable. */
  readonly inherited?: boolean | { readonly from: string }
  /**
   * Why the cell cannot be changed now, in words the resting pointer is told. The cell is not
   * edited, pasted over, filled or cleared, and a control in it is disabled.
   */
  readonly disabledReason?: string
}

/**
 * The one value of a sheet that is the page's: the size of its text. Hubble draws the cells'
 * text and the column headings' text from it, in rows Hubble keeps, as the Button Matrix's text
 * size does, and the page writes no `font-size`, `line-height` or row height of its own.
 */
export const SHEET_PROPERTIES = {
  /**
   * On the sheet: its text size, a length from 9px to 24px (12px when unset), in whole pixels.
   * Hubble writes it, from `setTextSize`, the `textSize` the controls are mounted with and the
   * toolbar's `sheet`; the page never writes, registers or eases it itself (the validator's
   * `kit-sets-hubble-name` and `kit-registers-hubble-name`). Hubble registers it as a length, in
   * the theme and from script, so a value that is not one is never drawn.
   */
  textSize: '--hubble-sheet-text-size',
} as const

/**
 * A sheet's sizes at one text size, in CSS pixels before any zoom. Read them from Hubble on the
 * page that draws the sheet, never copy the numbers: they are Hubble's and may change.
 */
export interface SheetTextSizeMetrics {
  /** The size of a cell's text: the size asked for, rounded and kept in range. */
  readonly textSize: number
  /** Hubble's own size, which a sheet is drawn at when the page sets none. Start a new view here. */
  readonly baseTextSize: number
  /** The smallest and largest sizes, the ends of the toolbar's − and + buttons. */
  readonly minTextSize: number
  readonly maxTextSize: number
  /** A column heading's text, a pixel under a cell's, as the Button Matrix draws field names. */
  readonly fieldNameSize: number
  /**
   * A row's height, and the column headings' row: what a row with no height of its own is drawn
   * at, and the shortest a row resize may make one. A virtualised sheet places its rows with it.
   */
  readonly rowHeight: number
}

/** What the kit adds to the sheet controls `mountSpreadsheetControls` returns. */
export interface SheetTextSizeControls {
  /**
   * Draws the sheet at this text size, in the same frame: the cells, the headings, the rows and
   * an open editor. Returns the size drawn. The size is the page's own saved setting;
   * call this again with the saved size after an undo or a refused save.
   */
  setTextSize(size: number): number
  /** The sheet's sizes now, or at `size` when one is given (to lay out rows before setting it). */
  metrics(size?: number): SheetTextSizeMetrics
}

/**
 * Which of Hubble's editors a cell is open in. `text`: the editor of a text cell, typed in.
 * `choices`: the choice list of a cell that has `choices`. `color`: the colour editor of a cell
 * whose `kind` is `color`.
 */
export type SheetCellEditor = 'text' | 'choices' | 'color'

/** A cell open in one of Hubble's editors (`editing()`), and which one. */
export interface SheetCellEditing extends SheetCellAddress {
  readonly by: SheetCellEditor
}

/** One of Hubble's editors opened on a cell (`onEditStart`). */
export interface SheetEditStart {
  /** The cell being edited. */
  readonly address: SheetCellAddress
  /** Which editor opened: typing began in the text editor, or the choice list or colour editor. */
  readonly by: SheetCellEditor
  /**
   * What the cell held when the editor opened: its `formula`, or its `value`, as `getCell` gave
   * it. On a cell that shows a refused value, that value. Read the page's own saved value here
   * too when a typed value is checked against what was saved when the typing began.
   */
  readonly was: string
  /**
   * What the editor opened with: `was`, or the key that began typing over it. A choice list or a
   * colour editor opens with `was`: a key typed into the list only finds a choice in it.
   */
  readonly text: string
}

/** One of Hubble's editors closed (`onEditEnd`). */
export interface SheetEditEnd {
  readonly address: SheetCellAddress
  /** Which editor closed, as in `SheetEditStart`. */
  readonly by: SheetCellEditor
  /** What the cell held when the editor opened, as in `SheetEditStart`. */
  readonly was: string
  /**
   * The text in the editor as it closed, kept or not. For a choice list or a colour editor, the
   * value chosen, or `was` when none was.
   */
  readonly text: string
  /**
   * How it closed. `commit`: the text editor's Enter, Tab, a press elsewhere or `editCell` on
   * another cell, and the text was kept; or a choice or colour was chosen. `cancel`: Escape, and
   * the text was dropped; or a choice list or colour editor closed with nothing chosen (Escape, a
   * press elsewhere, its cell scrolled out of view). `gone`: the cell's row or column left the
   * sheet while it was open, and nothing was kept.
   */
  readonly how: 'commit' | 'cancel' | 'gone'
  /**
   * Whether `onEdit` was called with it, just before this: a `text` batch from the text editor,
   * a `choice` or `color` batch from the others (only when the value chosen differs).
   */
  readonly reported: boolean
}

/** What the kit adds to the sheet controls for Hubble's editors. */
export interface SheetCellEditControls {
  /**
   * Opens a cell as F2 does: it selects the cell, shows it, and opens its choice list or colour
   * editor when it has one, else Hubble's editor on its text, with the keyboard in it. For a row
   * menu's "Edit cell": the list opens even while the menu that called this is still closing over
   * the cell. Typing in another cell is kept first, as a press on another cell keeps it.
   *
   * Returns false when the cell cannot be opened: it is read-only, a control, not on the sheet,
   * or a text cell on a grid mounted without `cellEditor`. It also returns false, and leaves the
   * selection where it was, for a cell the page has not drawn: a virtualised sheet draws only the
   * rows near the view, so bring the row into them and draw it, then call this.
   */
  editCell(address: SheetCellAddress): boolean
  /**
   * The cell one of Hubble's editors is open on, and which editor, or undefined. A page that
   * holds its rows still while a cell is edited asks this, and redraws at `onEditEnd`.
   */
  editing(): SheetCellEditing | undefined
}

/** What the kit adds to the options of `mountSpreadsheetToolbar`. */
export interface SheetToolbarOptions {
  /**
   * The sheet (`data-hubble-sheet`) the toolbar's text size is for, or the sheets when one size
   * is for several (a sheet per tab). Hubble draws them at the size `textSize.get()` (or
   * `layout.get().textSize`) returns, at mount and at every `refresh()`, and at a press of − or +
   * draws the new size before it calls `onChange`. The sheet has the size when the mount or the
   * `refresh()` returns, so `metrics()` read next gives the row it is drawn with.
   */
  readonly sheet?: HTMLElement | readonly HTMLElement[]
}

/** What the kit adds to the options of `mountSpreadsheetControls`. */
export interface SheetControlsOptions {
  /**
   * Hubble makes and owns the editor of a text cell: the cell's own box and text with the
   * selection ring. Typing, Enter, F2, a double press or `editCell` opens it; Enter and Tab
   * commit, Escape cancels, a press elsewhere commits. The typed text reaches `onEdit` with
   * source `text` when it differs from what the cell held. On a cell that showed a refused value
   * (`invalid`) when the editor opened, Enter or Tab sends that value again unchanged, so Enter,
   * Enter asks again; not when the cell still shows another value, or no refusal, by then (a
   * value another window set while the editor was open is never sent over). The page writes no
   * editor and reads none of its elements: it is told through `onEditStart` and `onEditEnd`.
   */
  readonly cellEditor?: boolean
  /**
   * One of Hubble's editors opened on a cell. The text editor has the keyboard already; a choice
   * list or a colour editor is told as it opens, before it is drawn.
   */
  onEditStart?(start: SheetEditStart): void
  /** That editor closed, after `onEdit` when what it chose was reported. */
  onEditEnd?(end: SheetEditEnd): void
  /** A `button` cell was pressed. */
  onCellAction?(address: SheetCellAddress): void
  /** The text size to draw the sheet at from the start: the page's saved size. See `setTextSize`. */
  readonly textSize?: number
}
