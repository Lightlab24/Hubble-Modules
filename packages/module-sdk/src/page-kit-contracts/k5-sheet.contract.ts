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

/** What the kit adds to the options of `mountSpreadsheetControls`. */
export interface SheetControlsOptions {
  /**
   * Hubble makes and owns the editor of a text cell: the cell's own box and text with the
   * selection ring. Typing, Enter, F2 or a double press opens it; Enter and Tab commit, Escape
   * cancels. The typed text reaches `onEdit` with source `text`. The page writes no editor.
   */
  readonly cellEditor?: boolean
  /** A `button` cell was pressed. */
  onCellAction?(address: SheetCellAddress): void
}
