# The page kit: a sheet

A sheet on your page is your own grid, marked so Hubble draws it. You keep the elements, the
data and the column widths. Hubble draws every cell, its states, the selection, the editor and
the controls inside a cell, the way the Button Matrix draws its own. This is part of
[the page kit](page-kit.md); the grid's behaviour is still
[the spreadsheet controls](spreadsheet-controls.md).

Use a sheet when the operator edits many rows of the same fields. Use a list or a table from
[the page kit](page-kit.md) when the rows are only read or picked.

## Mark the grid

Put the marks on your own elements. A `<table>` or a grid of `<div>`s both work.

```html
<main data-hubble-sheet-scroll>
  <table data-hubble-sheet aria-label="Channels">
    <thead>
      <tr>
        <th data-hubble-corner data-hubble-pinned></th>
        <th
          data-hubble-column-heading="start"
          data-hubble-column="label"
          data-hubble-pinned
        >
          Label
        </th>
        <th
          data-hubble-column-heading="end"
          data-hubble-column="gain"
          data-hubble-pinned
        >
          Gain
        </th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <th data-hubble-row-number>1</th>
        <td data-hubble-row="ch-1" data-hubble-column="label">Stage left</td>
        <td data-hubble-row="ch-1" data-hubble-column="gain">
          <span data-hubble-cell-empty></span>
        </td>
      </tr>
    </tbody>
  </table>
</main>
```

| Mark                                     | Where it goes                                                                                                                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data-hubble-sheet`                      | The grid: the element that holds the cells, and the `root` you give `mountSpreadsheetControls`                                                    |
| `data-hubble-sheet-scroll`               | What the grid scrolls in, when that is not the grid itself                                                                                        |
| `data-hubble-row` + `data-hubble-column` | Every cell, with the stable IDs of its row and column                                                                                             |
| `data-hubble-column-heading`             | The cell that names a column. In a table without lanes, give the first one the value `start` and the last one `end`. Add `data-hubble-column` too |
| `data-hubble-row-number`                 | The cell that holds a row's number                                                                                                                |
| `data-hubble-corner`                     | The empty cell where the numbers meet the headings                                                                                                |
| `data-hubble-pinned`                     | A cell that stays put when the sheet scrolls down. Set `--hubble-sheet-pinned-top` on it when it does not stay at the very top                    |
| `data-hubble-frozen`                     | A cell that stays put when the sheet scrolls sideways. Set `--hubble-frozen-left` on it. Give the last frozen column the value `edge`             |
| `data-hubble-cell-empty`                 | An empty `<span>` inside a cell that holds no value. Hubble draws the dash and names it "Empty"                                                   |
| `data-hubble-cell-control`               | An empty `<span>` inside a cell whose `kind` is `segmented`, `switch` or `button`. Hubble draws the control in it                                 |

Lanes work as before: add `data-hubble-lanes` to the grid and `data-hubble-lane` to its cells
(see [lanes](spreadsheet-controls.md#lanes-drawn-by-hubble)). Use lanes only where there are
separate units; one table with headings everywhere else.

## Mount the controls

```ts
const controls = await mountSpreadsheetControls({
  root: table,
  viewport: scroller,
  cellStates: true,
  cellEditor: true,
  getRows,
  getColumns,
  getCell,
  onEdit(batch) {
    plan.apply(batch.edits); // show it at once, then queue the save
    draw();
  },
  onCellAction({ rowId, columnId }) {
    plan.recall(rowId);
    draw();
  },
});
```

Call `controls.refresh()` after every draw, as before.

## Typing in a cell

Hubble's editors are Hubble's: the text editor, the choice list and the colour editor. Your page
finds no element of them, reads no class or attribute of them and sends them no keys. They tell
you what you need and open where you ask.

```ts
let typed: { address: SpreadsheetAddress; expected: string } | undefined;
const controls = await mountSpreadsheetControls({
  // …as above, with cellEditor: true
  onEditStart({ address, by, was, text }) {
    // An editor opened on `address`: by is 'text' (typing began), 'choices' (the choice list)
    // or 'color' (the colour editor). `was` is what the cell held (its formula, or its value: a
    // refused value you still show, if it shows one); `text` is what the editor opened with.
    // Note what your own saved value is now, to tell another window's change from this one.
    typed = { address, expected: plan.saved(address) };
    holdRedraws(); // keep the row under the editor where it is
  },
  onEdit(batch) {
    // A batch from an editor comes before onEditEnd, so `typed` is still the start of it.
    const expected = typed?.expected;
    plan.apply(batch.edits, expected);
    draw();
  },
  onEditEnd({ address, by, was, text, how, reported }) {
    // how: 'commit' (Enter, Tab, a press elsewhere; a choice made), 'cancel' (Escape; a list
    // closed with nothing chosen) or 'gone' (the cell's row or column left the sheet while it
    // was open). `reported`: it reached onEdit. `text`: what was typed, or the value chosen.
    typed = undefined;
    releaseRedraws(); // and draw what waited
  },
});

// A row menu's "Edit cell": opens the cell as F2 does, with the keyboard in it.
menuItem.run = () => controls.editCell({ rowId, columnId });

// While a cell is open in any of the three: { rowId, columnId, by }, or undefined.
if (controls.editing()) deferRedraw();
```

- `editCell` selects the cell, shows it, and opens its choice list or colour editor when it has
  one, else the text editor over what it holds. The list opens even while the row menu that
  called it is still closing over the cell's end. It returns false for a read-only cell, a
  control, a cell not on the sheet, or a text cell on a grid mounted without `cellEditor`.
  Typing in another cell is kept first, as a press on another cell keeps it.
- On a virtualised sheet, `editCell` on a row you have not drawn returns false and leaves the
  selection where it was. Scroll the row into the rows you draw, draw them, then call it (for
  example to type in a row you just added).
- `editing()` is the cell any of Hubble's editors is open on, with `by` for which one. Hold your
  rows still while it says one is open, and draw what waited at `onEditEnd`: no poll.
- **A refused value is sent again with Enter, Enter.** Return the typed text as `value` with
  `invalid: '<reason>'` (see [states a cell can say](#states-a-cell-can-say)). When the editor
  opens on such a cell, Enter or Tab reports that text to `onEdit` even when it is unchanged, so
  pressing Enter on the cell and Enter again asks again, as your own editor did. Only that
  value: if, while the editor is open, your page draws another value or another refusal in the
  cell (another window's), or clears `invalid`, an unchanged Enter reports nothing. A press
  elsewhere reports only a change, and on any other cell an unchanged Enter reports nothing.
  Clear `invalid` once the value is saved or mended; until then each Enter, Enter sends it.

## Text size

The sheet's text size is the one value of the sheet that is yours: keep it in your own saved
view, as the Button Matrix keeps its own, and give it to Hubble. Hubble draws the cells' text
and the column headings' text from it, in rows it keeps. You write no `font-size`,
`line-height`, row height or zoom for the sheet, and you never set `--hubble-sheet-text-size`
yourself.

With the toolbar's text size tool, mount it for the sheet:

```ts
const controls = await mountSpreadsheetControls({
  root: table,
  textSize: view.textSize, // your saved size, or leave it out for Hubble's own
  // …
});
const textSize = await mountSpreadsheetToolbar({
  root: toolbarSlot, // inside your data-hubble-strip="toolbar"
  sheet: table,
  textSize: {
    get: () => view.textSize ?? controls.metrics().baseTextSize,
    onChange(size) {
      view.textSize = size; // the sheet already shows it: save it as your own setting
      draw(); // place your rows with metrics().rowHeight
      controls.refresh();
      textSize.refresh();
    },
  },
});
```

Hubble draws the sheet at `get()` when the tool mounts and at every `textSize.refresh()`, so
after an undo or a refused save, put the saved size back and call `refresh()`. The sheet has the
size when the call returns: `controls.metrics()` read next gives its row, so place your rows
after it. A press of − or + draws the new size in the same frame, before `onChange` is called.
The tool sits in your toolbar strip as Hubble draws it: no rule of yours for its frame.

Without the tool, call `controls.setTextSize(size)` with your saved size. It returns the size it
drew.

| Text size | Cell text | Column headings | Row  |
| --------- | --------- | --------------- | ---- |
| 9         | 9px       | 8px             | 38px |
| 12        | 12px      | 11px            | 38px |
| 16        | 16px      | 15px            | 38px |
| 20        | 20px      | 19px            | 38px |
| 24        | 24px      | 23px            | 38px |

The sizes are those of the Button Matrix's text size: 9 to 24 in whole pixels, 12 when you set
none, and field names a pixel under the cells. The row is the Matrix's row for one line of text,
38px at every size: a one-line Matrix row is 38px from 9 to 24 (measured with the probe), and a
cell of yours is always one line. Row numbers, the controls in a cell, the Not sent tag, the dot
and the spinner keep their sizes. The cell editor opens at the cell's size, and an open editor
follows a change.

Never copy these numbers. Read them from the controls: `controls.metrics()` gives `textSize`,
`baseTextSize`, `minTextSize`, `maxTextSize`, `fieldNameSize` and `rowHeight` for the size the
sheet is drawn at now, and `controls.metrics(size)` for another. A virtualised sheet places its
rows with `rowHeight`, and a row resize takes it as `min`. A row the operator resized keeps its
own height on its row element; Hubble's row is its least. Hubble's zoom (⌘+ and ⌘−, and the
sheet's pinch) multiplies all of it on screen, so the resize's `getScale` is the pinch's ratio
alone. `--hubble-sheet-row-height` is the row at every size, so CSS that places something by
the row may read it. `--hubble-sheet-cell-text-size` and `--hubble-sheet-field-name-size` are
Hubble's own text at 12px, not the text at your size: the validator warns where your page reads
them (`kit-sheet-fixed-text`).

Hubble draws a new size in the frame it is set, with nothing eased in: a `transition`, `zoom` or
`scale` of yours on the sheet or anything the size draws changes none of it. Hubble registers
`--hubble-sheet-text-size` as a length; never register, set or ease it yourself.

The size is your module's own saved setting. Hubble saves nothing of it.

### Moving off a zoom wrapper

A module that scaled a wrapper round its sheet (`.sheet-scale` with `zoom`, 13 as scale 1) saved
its sizes in that wrapper's units, in a document that lives in the operator's workspace.
Dropping the wrapper changes what those saved values mean, so it comes with a document migration
(`module-document-migrations-v1`, see [portable documents](documents.md)) and that module's own
import and export coverage:

- **The text size.** The wrapper drew Hubble's 12px text at a scale of `s / 13`, so a saved `s`
  showed text at `12 × s / 13`. Map it once to `round(12 × s / 13)`, kept from 9 to 24: 13
  becomes 12, Hubble's own (or no size at all). Left alone, an untouched view of 13 draws 13px
  text where it showed 12px, and every other size grows by about a pixel.
- **Widths and row heights.** A resize under the wrapper saved them before its zoom (its
  `getScale` was the pinch times `s / 13`). Hubble does not scale a width by the text size, so
  decide whether to multiply saved widths and row heights by `s / 13` to keep what the operator
  saw. Left alone, a view saved at 18 shows each column at 72% of the width the operator set, and
  each resized row as much shorter. The wrapper also scaled Hubble's own 38px row (53px at 18);
  without it a row with no height of its own is 38px at every size, as a one-line Button Matrix
  row is.
- **Rows under Hubble's row.** A saved row shorter than `controls.metrics().rowHeight` is drawn
  at that row: rows saved at 28 to 37px draw at 38px.
- **New documents** start with no text size, not 13.

A module whose saved size was already its sheet's font size keeps its values, and only stops
writing 13 into a new view.

## What the operator gets

- **Rows** are 38px at every text size, with 12px text at Hubble's own size and your size's
  text otherwise (see above); field names are a pixel under the cells' text and row numbers are
  11px, in the field-name grey. There are no grid lines. The row under the pointer lifts, the
  selected row is tinted, and the active cell has the 2px selection outline.
- **Tab** into the grid lands on the first cell that can be edited. One more Tab, or one
  Shift+Tab, leaves it. Nothing inside the grid is a Tab stop.
- **Typing** in a text cell opens Hubble's editor on the cell: the cell's own box and text with
  the selection ring. Enter, F2, a double press or `controls.editCell` opens it on what the
  cell holds. Enter commits and goes down, Tab commits and goes right, Escape cancels, a press
  elsewhere commits. The text reaches `onEdit` as one edit with `source: 'text'` when it
  changed, and on a refused (`invalid`) cell on Enter or Tab even unchanged.
- **After a redraw** the keyboard is where it was: the same row ID and column ID are active,
  even when every cell is a new element, and an open editor keeps its text.
- **A sort heading** inside a column heading is reached with Up from the column's first row.
  Left and Right move between sort headings; Down or Escape goes back to the cells.

## States a cell can say

Return these from `getCell`, beside the states in
[cell states](spreadsheet-controls.md#cell-states-drawn-by-hubble). Hubble draws them on a grid
mounted with `cellStates: true`.

| Field            | What the operator sees                                                                                                     | Use it when                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `sending`        | The value at full strength with a spinner at the cell's right, in place of the Not sent tag. The pointer is told "Sending" | The value is on its way to the device                       |
| `mixed`          | "Mixed" in quieter text. Leave `value` empty and the cell empty: Hubble writes the word. It can be typed over              | The cell stands for several rows that hold different values |
| `inherited`      | The value in quieter text. With `{ from }` the pointer is told "Inherited from …". It can be edited                        | The value comes from somewhere else until it is set here    |
| `disabledReason` | Disabled text, and the reason for the resting pointer. The cell is not edited, pasted over, filled or cleared              | The cell cannot be changed now. Say why, in words           |

A refused edit keeps what was typed: return the typed text as `value` with `invalid: '<reason>'`
until the operator mends it. Enter, Enter on that cell sends it again
([typing in a cell](#typing-in-a-cell)).

## Controls inside a cell

Set `kind` on the cell and leave a `data-hubble-cell-control` slot in it.

| `kind`      | `value`                    | What it does                                                                                                                                                                                    |
| ----------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `segmented` | The chosen choice's value  | `choices` is a list of two to five. A press chooses. From the keyboard: Enter on the cell, then Left and Right; Escape or Enter hands the arrows back. Reaches `onEdit` with `source: 'choice'` |
| `switch`    | `TRUE` or `FALSE`          | A press or Space turns it. Reaches `onEdit` with `source: 'toggle'`                                                                                                                             |
| `button`    | The button's words, a verb | A press, Enter or Space calls `onCellAction`. With `sending: true` it shows a spinner before the same words and takes no second press                                                           |

- With `disabledReason` the control is dimmed and the reason is its `title`.
- Keep a button's words the same while it works, so nothing in the cell moves.
- Use a switch only for on and off. A choice of more than five is a dropdown: give `choices`
  without `kind`.

## What not to write

- No CSS for cells, headings, row numbers, the selection, the editor or cell states. Your
  stylesheet for a sheet is column widths and where the grid sits.
- No text size, line height, row height or zoom of your own for the sheet, and no wrapper that
  scales it: give your size to `setTextSize` or the toolbar's `sheet`. No 38 or 12 in your code:
  read `controls.metrics()`.
- No rule for `.hubble-spreadsheet-workbook-tools` or any other class of Hubble's.
- No editor element of your own, and no key handling for typing, Enter, Tab or Escape in the
  grid.
- Nothing that finds Hubble's editors (`.hubble-spreadsheet-cell-editor`,
  `[data-hubble-cell-editor]`, a `focusin` that looks for them) and no made-up `F2` sent to the
  grid: use `onEditStart`, `onEditEnd`, `controls.editing()` and `controls.editCell()`.
- No "Try saving again" that sends a refused value round the editor: Enter, Enter does it.
- No dash typed into an empty cell, no "Mixed" typed into a cell, no spinner of your own.
- No `tabindex` on anything inside the grid.
- No copy of Hubble's look for an older Hubble. The page requires [the page kit](page-kit.md).

## What `validate` checks for a sheet

| Code                      | Level   | It means                                                                                 |
| ------------------------- | ------- | ---------------------------------------------------------------------------------------- |
| `kit-sheet-own-editor`    | error   | An editor of your own for a cell                                                         |
| `kit-sheet-editor-class`  | error   | Your page finds Hubble's editors by class or attribute: use `onEditStart`, `editing()`   |
| `kit-sheet-synthetic-key` | error   | A made-up F2 `keydown` sent to open a cell: call `controls.editCell(address)`            |
| `kit-sheet-not-marked`    | warning | Sheet controls mounted on a grid with no `data-hubble-sheet`                             |
| `kit-sheet-cell-look`     | error   | Your CSS draws a cell's look                                                             |
| `kit-sheet-text-size`     | error   | Your CSS sets a font, line height, height, zoom or scale for the sheet, headings or rows |
| `kit-sheet-scaled`        | error   | Your CSS or markup zooms an element (`zoom:`): Hubble draws the size and owns zoom       |
| `kit-sheet-scaled-code`   | error   | Your code zooms an element (`.style.zoom =`, `setProperty('zoom', …)`)                   |
| `kit-sheet-fixed-text`    | warning | Your page reads Hubble's 12px sheet text sizes: read `controls.metrics()`                |
| `kit-sheet-tools-frame`   | warning | A rule for Hubble's `.hubble-spreadsheet-workbook-tools`                                 |
| `kit-sheet-empty-dash`    | warning | A dash typed into an empty cell                                                          |

To depart from Hubble's look on one of your own cells, such as a cell that pictures your
device's data, put `data-hubble-own="<reason>"` on that cell
(see [the page kit](page-kit.md)). The validator lists every one.
