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
  /**
   * On the grid, beside `sheet`: `short` asks for 30px rows in place of Hubble's 38px, for a
   * dense sheet of many rows that are read more than typed in (a long list of destinations). The
   * cells, the row numbers, the corner and the column headings' row are all 30px at every text
   * size, and `metrics().rowHeight` says 30 on that sheet, so a virtualised sheet places its rows
   * by it and a row resize takes it as its least. A lane's header (`laneHeader`) stays 38px.
   * Zoom multiplies it as it multiplies every row. Without the mark the rows are 38px.
   */
  rows: 'data-hubble-sheet-rows',
  /**
   * On the grid, beside `sheet`: `tint` draws a cell that is `notSent` as the Not sent tag's own
   * words and fill on the whole cell (the Not sent yellow on its tint) with no tag, for a sheet
   * where the operator stages many changes at once and a tag in each would cover the values (a
   * page of staged connections). The state, its "Pending" for a device, its description and what the
   * cell is heard as are the same as the tag's; it wins over the row's tints as the tag does, and
   * a Mixed cell that is not sent says Mixed in the yellow. Without the mark a cell draws the tag.
   */
  notSent: 'data-hubble-sheet-not-sent',
  /** On the element the grid scrolls in, when that is not the grid itself. */
  scroll: 'data-hubble-sheet-scroll',
  /**
   * Hubble writes this on the `viewport` a page gives `mountSpreadsheetViewport`: the ways it
   * scrolls in now, `x`, `y`, `x y` or nothing, read again as the sheet grows, shrinks or zooms.
   * A pan stops at the sheet's end in those ways only, so the page around a sheet that scrolls
   * only sideways still scrolls down over it. The page writes and styles none of it.
   */
  scrolls: 'data-hubble-sheet-scrolls',
  /**
   * On the `viewport` a page gives `mountSpreadsheetViewport` while its sheet waits to open at a
   * zoom other than 100%: the SDK writes it as the page asks for the viewport, before the sheet is
   * first drawn, when HubDash has already said the sheet opens at such a zoom (kept, or seeded with
   * none kept); Hubble's runtime takes it off once the grid is laid out at that zoom, or once it
   * hears the sheet opens at 100% after all. The theme hides the box meanwhile, so a sheet the
   * page draws before Hubble's runtime has loaded is not drawn at 100% and then at its zoom (a
   * router's Matrix kept at 150%: 100% for about 170ms, review of round 10a). A sheet at 100% is
   * never marked. The page writes and styles none of it.
   */
  opening: 'data-hubble-sheet-opening',
  /** On the cell that holds a row's number. */
  rowNumber: 'data-hubble-row-number',
  /**
   * On a heading of the page's own at the start of a row of the sheet, not a cell of the sheet:
   * the row's number (`rowNumber`) or the cell that names the row (`role="rowheader"`, such as a
   * destination's name). Its value is the ID of a column of the sheet, and the heading then
   * stands for its row's cell in that column. A press on it with the primary button (mouse, touch
   * or pen) is a press on that cell for the selection only: plain, the cell becomes the active
   * cell and the whole selection; with Shift, the selection runs from the active cell to it; with
   * Command (Control off macOS) on a grid with `extendedEditing`, it is added to the selection;
   * each as on the cell itself, with the same anchor and limits. A drag from it, or over such
   * headings, runs the selection to the cells they stand for. No editor opens, a double press on
   * it opens none, and `onCellAction` is not called, on a crosspoint or a button cell either. The
   * keyboard is on the sheet after it, as after a press on the cell: typing, F2 or Enter opens the
   * active cell, its choice list too, shown first when it is under the frozen columns or scrolled
   * out of view. `selection()` and `onSelection` say it as they do for the cell, and the
   * selection holds a read-only or disabled cell, as a press on it does. A second Command-press
   * does not take a selected cell out, as on the cell.
   *
   * The row is read off the cells of the sheet in the heading's row (`<tr>` or `role="row"`), so
   * the named column's cell need not be drawn: a virtualised sheet scrolls to it from
   * `onSelection`. On a virtualised sheet scrolled away from the active cell, a key opens it as
   * on a drawn cell once the page has drawn its row, which Hubble asks for with `revealCell`;
   * without `revealCell`, Hubble leaves such a key to the page. A column or a row that is not on
   * the sheet (`getColumns`, `getRows`) makes a press do nothing, as before, and a drag passes
   * over the heading: name a column that is always there, such as the first one a folded group
   * keeps.
   *
   * A press on a control of the page's own inside the heading is the control's, and selects
   * nothing: a native one (a button, a field, a link), or an element with a control's role
   * (`button`, `link`, `checkbox` and the rest), a `tabindex`, a `label` or a `summary`. The rest
   * of the heading is the sheet's: Hubble holds the pointer from the press, as on a cell, so the
   * page's own `click` and `dblclick` listeners on the heading, and on what it holds that is not
   * such a control, do not fire once it is marked. The context-menu button and Control on macOS
   * select nothing, as on a cell, and a row's reorder handle is the reorder's: do not mark one.
   *
   * Hubble draws the heading as before: on its plane under the pointer (decision 21) and with the
   * selected row's tint in the active cell's row. Two things are new: it shows the cell's
   * pointer, and a heading in a lane (`data-hubble-lane`) takes a range's tint while the cell it
   * stands for is selected, so a selection made on the names shows on them with the cells panned
   * out of view (Hubble writes `data-hubble-spreadsheet-range` on it, as on a lane cell of the
   * page's own that a range runs across). A screen reader hears it as before, and the cell it
   * selected as the active cell. A heading without the mark selects nothing (decision 22, Dec 12,
   * 2026; its review, Dec 12, 2026).
   */
  rowSelects: 'data-hubble-row-selects',
  /** On the empty cell where the row numbers meet the column headings. */
  corner: 'data-hubble-corner',
  /**
   * On a cell that stays put when the sheet scrolls sideways. `--hubble-frozen-left` is how far
   * from the left it stays. The value `edge` is the last frozen column, which casts the shadow.
   * Hubble keeps the active cell clear of the frozen cells before it in its row: the keys scroll
   * it out from under them, and its arrow, the fill pill and its outline are drawn only past them.
   */
  frozen: 'data-hubble-frozen',
  /**
   * On a cell that stays put when the sheet scrolls down. `--hubble-sheet-pinned-top` is where.
   * Hubble keeps the active cell clear of these as it does of the frozen cells.
   */
  pinned: 'data-hubble-pinned',
  /**
   * On the cell that names a column. Its words say where it is in a table that has no lanes:
   * `start` and `end` for the first and last heading. `data-hubble-column` beside it is the
   * column's ID, which is how the keyboard reaches a sort heading inside it.
   */
  columnHeading: 'data-hubble-column-heading',
  /**
   * On a heading cell drawn as the Button Matrix draws a lane's header: the cell above a lane's
   * column headings, or above a group of columns that are one thing (a band such as "Lens"
   * over its fields), or a heading row inside a lane. Hubble draws it a lane header high (38px)
   * at every text size, on the lane's plane when it carries `data-hubble-lane` and on the
   * heading band when it does not, with words in it in the lane header's name: 12px, weight
   * 600, the strong text, 8px in from each side. A cell that holds Hubble's own lane header (a
   * column group's slot, or a lane heading's) has no room of its own: the header brings its
   * own. Its words say where it is in a table that has no lanes, as a column heading's do:
   * `start` and `end` for the first and last cell of the top row. Where it stays as the sheet
   * scrolls is the page's (`data-hubble-pinned`); the column headings pinned under it stand at
   * `--hubble-sheet-pinned-top: var(--hubble-lane-header-height)`.
   */
  laneHeader: 'data-hubble-lane-header',
  /** On an empty element inside a cell that holds no value: Hubble draws the dash and names it. */
  cellEmpty: 'data-hubble-cell-empty',
  /** On an empty element inside a cell whose `kind` is a control: Hubble draws the control in it. */
  cellControl: 'data-hubble-cell-control',
  /**
   * On an element at the start of a cell's words that holds a number leading them, such as a
   * source's or a destination's number before its name (`<span data-hubble-cell-number>12</span>
   * Camera 2`). Hubble draws it in the field-name grey with figures of one width, at the cell's
   * own text size, as it draws a list's number and an empty cell's dash, in every state of the
   * cell. The number is part of what the cell shows, not of its value: `getCell` still says the
   * value the cell copies and edits.
   */
  cellNumber: 'data-hubble-cell-number',
  /**
   * On an element after a cell's words, or after the control Hubble draws in it, that holds a
   * quiet note about it, such as what the control follows or what a job on the row is doing
   * (`Model 6 <span data-hubble-cell-note>set on the device</span>`, or
   * `<span data-hubble-cell-control></span><span data-hubble-cell-note>follows Desk 2</span>`).
   * Write a space between words and the note, as words are written, so the cell's text reads
   * right as plain text too. Hubble draws the note in the field-name grey, a pixel under the
   * cell's text, 6px after what comes before it (a space you wrote included), on the cell's line
   * and cut by the cell's ellipsis, and the row stays 38px. In a cell that holds a control, the
   * control and a button after it (`<span data-hubble-cell-control></span><button
   * data-hubble-button="quiet" data-icon-only="true" …>…</button><span
   * data-hubble-cell-note>follows Desk 2</span>`, all straight in the cell) stand at their own
   * width and the cell draws no ellipsis, so a narrow column cuts them at its edge and nothing is
   * drawn over them; the note alone shrinks, from 6px after them to the cell's room, cut with an
   * ellipsis of its own, and is not drawn where there is no room. A screen reader hears it as
   * words of their own either way: Hubble puts a space before them in the cell's name where you
   * wrote none, and a space you wrote is heard once. Inside a `cellLines` holder it is the second
   * line, or said in the cell's hint where two lines do not fit. The note is part of what the
   * cell shows, not of its value: `getCell` still says the value the cell copies and edits. A
   * note that says a state Hubble draws (Not sent, sending, a refused value, a status, "Mixed")
   * is that state instead.
   */
  cellNote: 'data-hubble-cell-note',
  /**
   * On an element in a cell that holds its words on two lines: the words in its first element,
   * and a `cellNote` after them, such as a copy's model and where it comes from
   * (`<span data-hubble-cell-lines><span>Model 7</span><span data-hubble-cell-note>from Desk
   * 2</span></span>`). Hubble draws the two lines centred in the row, the words in the cell's
   * colour and size and the note under them as a note is drawn, each cut with an ellipsis at the
   * cell's edge, while both fit in the 38px row with 3px clear above and below, as the Button
   * Matrix draws a cell's words on two lines (to 13px text). From 14px, where they do not fit
   * (from 11px in a short sheet's 30px row), the cell shows its words only, in the middle of the
   * row and cut with an ellipsis at its edge, and the note is said in Hubble's hint under the
   * resting pointer. The note's words stay in the cell, so a screen reader still hears them in
   * its name at every size.
   *
   * Such a cell has one hint, wherever in it the pointer rests, which puts each part on a line
   * of its own: first the reason Hubble gives the cell (`invalid`, `attention`, `disabledReason`,
   * `stale`, `inherited`; not `sending`, nor `notSent` with or without `waitingFor`, which the
   * cell's tag, spinner and description say, and which say nothing in a hint: the reason a
   * one-line cell's `title` gives the pointer), then each `data-hubble-tip` of yours
   * on the cell
   * or in it, in the order they stand, then the note while it is not drawn. A part the same as an
   * earlier one is said once, and the note is left out where a hint of yours says it whole, with
   * no letter or digit next to it, nor one just past a hyphen or a point: so a hint of yours that
   * holds the whole words and the note says the note once, and "Desk 2" is still said beside
   * "Follows Desk 21" or "Desk 2-B". The reason never stands for the note. Hubble gives such a cell no `title` (its reason is still its description, heard
   * where the keyboard is); write none of your own, which the browser would show as a second
   * tip. It holds words only, not a control. As with a note, `getCell` still says the value.
   */
  cellLines: 'data-hubble-cell-lines',
  /**
   * On the heading and every cell of a crosspoint column: one of many 28px columns that cross the
   * rows, such as many sources across a list of destinations. The heading holds a `crosspointName`
   * and a `crosspointNumber`; Hubble stands the name on end over the number, the heading as tall
   * as its longest name (up to 96px of it), and keeps the name 9px or more on screen when the
   * sheet is zoomed out. A cell holds one `crosspointMark` or nothing, centred. The value
   * `pointed` on a column's heading and cells tints the column, as a row is tinted under the
   * pointer. The page pins the heading with `pinned`, as any heading, and gives the column's
   * track `var(--hubble-sheet-crosspoint-width)`. On a grid mounted with `cellStates`, Hubble
   * writes `data-hubble-cell-disabled` on the heading at each `refresh()` while no crosspoint
   * drawn in its column can be pressed, so the heading of the column under the pointer stays
   * with the other headings over a column that does not lift; the page writes nothing for it.
   */
  crosspoint: 'data-hubble-crosspoint',
  /** In a crosspoint column's heading: the column's name, which Hubble stands on end. */
  crosspointName: 'data-hubble-crosspoint-name',
  /** In a crosspoint column's heading, after the name: the column's number, under it. */
  crosspointNumber: 'data-hubble-crosspoint-number',
  /**
   * In a crosspoint cell: the mark Hubble draws, by its value. `on` (a dot), `some` (a dot half
   * filled), `staged` (the Not sent yellow, ringed), `leaving` (an empty ring), `failed` (the
   * failure red, ringed). Write the state in words inside it ("Staged"): Hubble keeps them out of
   * sight and assistive technology hears them.
   */
  crosspointMark: 'data-hubble-crosspoint-mark',
  /**
   * Hubble writes this on the empty element a page passes as `zoomControl` to
   * `mountSpreadsheetViewport`, and draws its zoom control in it: −
   * (`data-hubble-sheet-zoom-step="out"`), the percentage, which puts the sheet back to 100%
   * (`data-hubble-sheet-zoom-reset`), and + (`data-hubble-sheet-zoom-step="in"`). The page writes
   * none of these marks and styles none of them: the control is Hubble's, as the pinch is.
   */
  zoom: 'data-hubble-sheet-zoom',
  zoomStep: 'data-hubble-sheet-zoom-step',
  zoomReset: 'data-hubble-sheet-zoom-reset',
  /**
   * Sync zoom between sheets (owner, December 14, 2026): on a page with sheet tabs
   * (`mountSpreadsheetSheets`), Hubble's zoom control has a fourth part, a pressed button that
   * holds every sheet of the page to one zoom. Hubble writes `data-hubble-sheet-zoom-syncs` on
   * the control while it has the part, and keeps whether it is on with the page's zooms, on
   * this Mac. The page writes neither mark and does nothing for it.
   */
  zoomSync: 'data-hubble-sheet-zoom-sync',
  zoomSyncs: 'data-hubble-sheet-zoom-syncs',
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

/**
 * A cell whose value is several of its `choices` at once, such as the cameras a controller
 * carries. Hubble draws the chosen choices' names, in the order of `choices`, in the cell's
 * `data-hubble-cell-control` slot (the dash of an empty cell when none is chosen, "Mixed" when
 * the cell is `mixed`, and a value that is not a set, such as refused pasted words, as itself),
 * and picks them in its own choice list, where each choice has a check circle:
 *
 * - The list opens as a choice cell's does: Enter, F2, Alt+Down, Space, typing (which goes to the
 *   first choice whose name starts with what is typed, from the key that opened the list on), the
 *   cell's arrow, or `editCell`.
 * - A press on a choice, or Space on the one the arrows are on, picks it or takes it off, and the
 *   list stays open for the next. A space typed while a name is being typed is part of the name.
 *   Up, Down, Home and End move in the list. A cell with `closeAfterPick` closes it after a pick
 *   instead (`SheetCellMultiChoiceOptions`).
 * - Each pick reaches `onEdit` at once, as its own `choice` batch with the cell's whole new set as
 *   its `value` (`sheetChoicesValue`): the page shows it and saves it, as for any edit, and Undo
 *   takes back one pick. A choice with `disabledReason` is not picked. The next pick is made from
 *   what `getCell` returns, so `onEdit` must have the cell return the new set before it returns,
 *   as the immediate interface asks of every edit: a page that shows a pick only after its save
 *   answers loses the first of two quick picks.
 * - Enter or Escape closes the list, and so does Tab or a press elsewhere. Neither takes back a
 *   pick: each is already the page's.
 *
 * `choices` is a list, not a function. `value` is `sheetChoicesValue(chosen)`; read it with
 * `sheetChosenValues`. Copy, paste, fill and clear work on that value as on any other cell: a
 * paste may bring text that is not one, which `sheetChosenValues` answers with `undefined`.
 */
export type SheetCellMultiChoiceKind = 'multi-choice'

/** What a multi-choice cell may say besides its `kind`, `value` and `choices`. */
export interface SheetCellMultiChoiceOptions {
  /**
   * The list closes after a pick, as a choice cell's list does, and focus goes back to the
   * cell: for a cell that may hold several but usually holds one, such as the cameras on a
   * device that carries one. Enter picks the choice the arrows are on, unless it is already
   * picked, and closes the list. Taking a choice off leaves the list open, so one can be
   * swapped for another in one visit. A pick the page does not take leaves it open too. The
   * cell can still hold several. Default: the list stays open after every pick.
   */
  readonly closeAfterPick?: boolean
}

/** A status a choice or a menu item names: the dot's tone and the words it stands for. */
export interface ChoiceStatus {
  readonly tone: 'healthy' | 'attention' | 'failure' | 'off' | 'simulated'
  /** Always given: a healthy dot stands alone, and this is what a screen reader says for it. */
  readonly text: string
}

/** What a choice of a cell's list may say besides its value, label and group. */
export interface SheetChoiceDetails {
  /** Quiet words at the choice's trailing edge in the list, such as where it is now. */
  readonly note?: string
  /** Why the choice cannot be picked or taken off now. It stays in the list with the reason. */
  readonly disabledReason?: string
  /**
   * How what the choice names is doing, such as a device that is online
   * (`module-choice-status-v1`). Hubble draws a dot in the tone before the label, and the text at
   * the trailing edge unless the tone is healthy.
   */
  readonly status?: ChoiceStatus
}

/**
 * A multi-choice cell's `value` for these chosen values: empty for none, else a JSON array of
 * them. Hubble writes each pick so, in the order of the cell's `choices`, with any value that is
 * no longer among them kept after the rest.
 */
export function sheetChoicesValue(values: readonly string[]): string {
  const unique = [...new Set(values)]
  return unique.length ? JSON.stringify(unique) : ''
}

/**
 * The chosen values a multi-choice cell's `value` holds: none for an empty value, or the values
 * of `sheetChoicesValue`. Anything else, such as pasted words, is `undefined`: refuse it, or
 * read it as the page reads its own text.
 */
export function sheetChosenValues(value: string): string[] | undefined {
  if (value.trim() === '') return []
  try {
    const read: unknown = JSON.parse(value)
    return Array.isArray(read) && read.every((each) => typeof each === 'string')
      ? [...new Set(read)]
      : undefined
  } catch {
    return undefined
  }
}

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
  /**
   * Left blank on purpose, such as a name the operator cleared: the cell shows nothing, not the
   * quiet dash of an empty value (decision 38, Dec 13, 2026). Leave `value` empty and write no
   * `data-hubble-cell-empty` in the cell. Hubble draws no dash in it: it writes
   * `data-hubble-cell-blank` on the cell while its value is empty, and a dash left in it, by a
   * page that draws every empty cell the same way, is neither drawn nor heard; in a multi-choice
   * cell with nothing chosen it draws nothing in the slot. Everything else is as on any cell: it
   * is edited, selected, read-only and told its reason as before, its row keeps its height, and
   * its name is the page's, with no "Empty" in it. Words in the value are drawn as ever, and the
   * mark goes with them. A cell left empty without it keeps the dash.
   */
  readonly blank?: true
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
   * 38 on a sheet of Hubble's own rows, 30 on one marked `data-hubble-sheet-rows="short"`.
   */
  readonly rowHeight: number
}

/** What the kit adds to the sheet controls `mountSpreadsheetControls` returns. */
export interface SheetTextSizeControls {
  /**
   * Draws the sheet at this text size, in the same frame: the cells, the headings, the rows and
   * an open editor. It writes one value on the sheet and reads no layout; the selection's chrome
   * and the editor are placed at the new size before the frame is drawn. Returns the size drawn.
   * The size is the page's own saved setting; call this again with the saved size after an undo
   * or a refused save.
   */
  setTextSize(size: number): number
  /** The sheet's sizes now, or at `size` when one is given (to lay out rows before setting it). */
  metrics(size?: number): SheetTextSizeMetrics
}

/**
 * Which of Hubble's editors a cell is open in. `text`: the editor of a text cell, typed in.
 * `choices`: the choice list of a cell that has `choices`. `color`: the colour editor of a cell
 * whose `kind` is `color`. `multi-choice`: the list of a `multi-choice` cell, with a check circle
 * on each choice.
 */
export type SheetCellEditor = 'text' | 'choices' | 'color' | 'multi-choice'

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
   * What the editor opened with: `was`, the key that began typing over it, or the `text` that
   * `editCell` gave it. A choice list, a multi-choice list or a colour editor opens with `was`:
   * a key typed into the list only finds a choice in it.
   */
  readonly text: string
}

/** What `editCell` opens a cell's editor with, besides the cell. */
export interface SheetEditCellOptions {
  /**
   * The text the editor opens with, in place of what the cell holds, as a key typed on the cell
   * types over it on the Button Matrix: give it the key typed on a control of the page's own in
   * the cell, such as a digit on a slider's thumb, from that key's `keydown`, and prevent the
   * key's default so it is not typed twice. `onEditStart` says it as its `text`, and Escape
   * puts back what the cell held. On a cell with a choice list it finds a choice, as a key typed
   * on the cell does; a colour editor opens as it would without it.
   */
  readonly text?: string
  /**
   * Where the caret stands in the editor's text, in characters from its start, kept within it:
   * 0 is before the first. Default: after the last, as after a typed key or F2.
   */
  readonly caret?: number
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
   * value chosen, or `was` when none was. For a multi-choice list, the cell's value as it closed
   * (what `getCell` returned then), or `was` when its row or column has left the sheet.
   */
  readonly text: string
  /**
   * How it closed. `commit`: the text editor's Enter, Tab, a press elsewhere or `editCell` on
   * another cell, and the text was kept; or a choice or colour was chosen. `cancel`: Escape, and
   * the text was dropped; or a choice list or colour editor closed with nothing chosen (Escape, a
   * press elsewhere, its cell scrolled out of view). `gone`: the cell's row or column left the
   * sheet while it was open, and what was in the editor was not kept. A multi-choice list reports
   * each pick as it is made, so it closes as `commit` when at least one pick reached `onEdit`
   * while it was open and `cancel` when none did, or `gone` if its row or column left the sheet;
   * picks already reported stay with the page whichever way it closed.
   */
  readonly how: 'commit' | 'cancel' | 'gone'
  /**
   * Whether `onEdit` was called with it, just before this: a `text` batch from the text editor,
   * a `choice` or `color` batch from the others (only when the value chosen differs). For a
   * multi-choice list, whether any pick reached `onEdit` while it was open.
   */
  readonly reported: boolean
}

/** What the kit adds to the sheet controls for Hubble's editors. */
/**
 * What is selected on a sheet now (`controls.selection()`), worked out from the rows and columns
 * the page gives (`getRows`, `getColumns`), not from the cells it drew: a virtualised sheet's
 * cells out of view count too.
 */
export interface SheetSelection {
  /** The active cell, where the keyboard is. Undefined when nothing is selected. */
  readonly active: SheetCellAddress | undefined
  /** Every row with a selected cell, once each, in the sheet's order. */
  readonly rows: readonly string[]
  /**
   * Every selected cell once, row by row in the sheet's order and in the columns' order in a
   * row: the active cell's range and each range added with Command (or Control) held.
   */
  readonly cells: readonly SheetCellAddress[]
}

/** What the kit adds to the sheet controls for reading the selection. */
export interface SheetSelectionControls {
  /**
   * The cells selected now. Read it when the operator acts on the selection, such as a pick in
   * one cell that the page applies to every selected row. `onSelection` is called with the active
   * cell and the end of its range when a press, a key or Escape sets the selection, also when the
   * active cell stays where it was (Shift and an arrow, a Shift-press), and once when a drag ends
   * with another range, not while it grows, that call with `dragged: true`. A page that scrolls
   * cells into view itself scrolls to the range's end when a drag ended (a fill moves the active
   * cell to the filled range's top-left corner), to the active cell when it is another cell than
   * last time, and to the range's end when the active cell stays. A press on a row's heading that
   * stands for a cell (`SHEET_ATTRIBUTES.rowSelects`) is told as the same press on that cell.
   */
  selection(): SheetSelection
}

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
   *
   * With `text`, the text editor opens with it, as a key typed over the cell, and `caret` says
   * where the caret stands (see `SheetEditCellOptions`). On a cell already open in the text
   * editor, the editor's text becomes `text` and its caret moves to `caret`, and the typing goes
   * on: it is not a second `onEditStart`.
   */
  editCell(address: SheetCellAddress, options?: SheetEditCellOptions): boolean
  /**
   * Puts `text` in the open text editor where its caret is, over the part of its text that is
   * selected, and leaves the caret after it with the keyboard in the editor, as if it had been
   * typed: for a page's button that puts a token in what is being typed, such as a wildcard.
   * The editor's own Undo (Cmd+Z while typing) takes it out again, and only it: what was typed
   * just before stays. The cell still changes only when the typing is kept (Enter, Tab or a
   * press elsewhere), as one `text` edit.
   *
   * A press on the page's button takes the keyboard, and the editor closes when it loses the
   * keyboard, keeping what was typed. Prevent the default of the button's `mousedown` so the
   * press leaves the keyboard where it is, then call this from its `click`.
   *
   * Returns false, and changes nothing, when no text editor is open: no cell is being typed in,
   * or a cell's choice list, multi-choice list or colour editor is open. Then open the cell on
   * what it holds and put the token in: `if (controls.editCell(address))
   * controls.insertText(token)`. The editor's Undo then takes the token out and leaves the
   * cell's text, which an editor opened with `{ text }` holding the token could not.
   */
  insertText(text: string): boolean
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
  /**
   * A `button` cell or a crosspoint cell (`crosspoint`) was pressed: by the pointer, or with
   * Enter or Space while it is the active cell. Such a press passes the address alone. A
   * Shift-press on a crosspoint (Shift alone, the primary button, down and up on the same
   * crosspoint, while the sheet has an active cell on it) first makes the selection the range
   * from the active cell to that crosspoint, the active cell staying where it was, as Shift does
   * on any cell, and then passes `{ range: true }` after the address, with `selection()` already
   * holding the range. With no active cell on the sheet (none yet, or its row or column taken
   * off), a Shift-press is a plain press: it selects the crosspoint and passes the address alone.
   * A press dragged off the crosspoint onto another cell calls nothing, even brought back to it
   * before it is let go, and nor does one cancelled or one on a cell with `disabledReason`; the
   * other cells of a range are the page's to check. Shift with the arrow
   * keys only extends the selection, and Shift with Space or Enter presses nothing.
   *
   * A page that reads only the address is called on a Shift-press too, where before the range
   * press it was not, and takes it for a plain press on that crosspoint: it tells the two apart by
   * the second argument, or returns on `press?.range`.
   *
   * A press on a row's heading that stands for the cell (`SHEET_ATTRIBUTES.rowSelects`) only
   * selects it: this is not called.
   *
   * With `crosspointDrag: 'press'`, a press dragged onto other crosspoints passes
   * `{ range: false, drag: true }` for each one, the first included.
   */
  onCellAction?(
    address: SheetCellAddress,
    press?: { readonly range: boolean; readonly drag?: boolean },
  ): void
  /**
   * What a plain press on a crosspoint does when it is dragged onto another crosspoint.
   *
   * - `select` (the default): the drag selects the range, and nothing is pressed.
   * - `press`: the drag presses. When the pointer leaves the crosspoint it went down on, that
   *   crosspoint is pressed, and then each crosspoint the pointer enters, once as it is entered,
   *   with every crosspoint on the straight line between two pointer positions, so a fast drag
   *   misses none: `onCellAction(address, { range: false, drag: true })`. A crosspoint is
   *   entered when the pointer reaches its middle: the outer 30% on each side presses nothing,
   *   so a diagonal drag does not press the crosspoints whose corners it runs along. No range is selected;
   *   the active cell follows the pointer, and `onSelection` is told as for a press on each. A
   *   crosspoint with `disabledReason` is passed over, and so is a cell that is no crosspoint.
   *   Letting go presses nothing more, also back on the first crosspoint. A press that never
   *   leaves its crosspoint is the plain press, with the address alone. A page that takes a
   *   second press on a mark as taking it back should not do so for `drag`. A Shift-drag, and
   *   a drag begun on a cell that is no crosspoint, still select. A drag begun with Option
   *   (Alt) held presses a diagonal through the crosspoint it began on, one crosspoint a row
   *   and a column, to the sheet's first or last row. It takes the way the pointer first leaves
   *   that crosspoint's column (above it or below it; level with it, down to the right or up to
   *   the left), then follows the pointer's column alone, and takes a way again from the column
   *   it began in. While Option is held, Hubble draws an X of four arrows on the crosspoint
   *   under the pointer. Each press is the same `drag` press, so the page does nothing for it.
   *
   * A Hubble from before this option selects, as `select`: the page hears no `drag` press.
   */
  crosspointDrag?: 'select' | 'press'
  /**
   * Hubble needs a cell the page has not drawn: a key typed, F2, Enter or Alt+Down on the active
   * cell, one those keys open, while a virtualised sheet draws its row (or its column) nowhere,
   * such as after a selection made and the sheet then scrolled away from its active cell. Scroll
   * the view so the cell is drawn, now or as your scroll draws: Hubble holds the key until the
   * cell is in the page (a row added, or a kept row's `data-hubble-row` rewritten in place, seen
   * as it happens, or at your `refresh()` after the draw at the latest), then shows it whole and
   * opens it with that key, as on a drawn cell, and
   * what is typed meanwhile follows the key. Any other key meanwhile drops it and does nothing
   * else, since it was meant for the editor: a Backspace clears no cell. A press, the selection
   * moving or the keyboard leaving the sheet drops it too, and so does a second without the cell
   * drawn; then nothing opens. Hubble neither draws nor scrolls to a cell the page has not drawn.
   *
   * Without it, Hubble leaves such a key to the page, not prevented, as before, and so it does
   * when it throws, after reporting the error to `onError`. A key that
   * opens nothing on the cell as `getCell` says it (read-only, a control) is never held, and a
   * held key never presses a crosspoint. Arrow keys do not call it: the page scrolls to the cell
   * they move to from `onSelection`.
   */
  revealCell?(address: SheetCellAddress): void
  /** The text size to draw the sheet at from the start: the page's saved size. See `setTextSize`. */
  readonly textSize?: number
}
