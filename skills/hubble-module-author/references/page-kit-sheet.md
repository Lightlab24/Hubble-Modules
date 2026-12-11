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

## What the operator gets

- **Rows** are 38px with 12px text; field names and row numbers are 11px in the field-name
  grey. There are no grid lines. The row under the pointer lifts, the selected row is tinted,
  and the active cell has the 2px selection outline.
- **Tab** into the grid lands on the first cell that can be edited. One more Tab, or one
  Shift+Tab, leaves it. Nothing inside the grid is a Tab stop.
- **Typing** in a text cell opens Hubble's editor on the cell: the cell's own box and text with
  the selection ring. Enter, F2 or a double press opens it on what the cell holds. Enter
  commits and goes down, Tab commits and goes right, Escape cancels, a press elsewhere commits.
  The text reaches `onEdit` as one edit with `source: 'text'`.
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
until the operator mends it.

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
- No editor element of your own, and no key handling for typing, Enter, Tab or Escape in the
  grid.
- No dash typed into an empty cell, no "Mixed" typed into a cell, no spinner of your own.
- No `tabindex` on anything inside the grid.
- No copy of Hubble's look for an older Hubble. The page requires [the page kit](page-kit.md).

To depart from Hubble's look on one of your own cells, such as a cell that pictures your
device's data, put `data-hubble-own="<reason>"` on that cell
(see [the page kit](page-kit.md)). The validator lists every one.
