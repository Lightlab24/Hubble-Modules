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
| `data-hubble-lane-header`                | A heading cell drawn as the Button Matrix's lane header: a lane's header cell, or a band over a group of columns (see below)                      |
| `data-hubble-row-number`                 | The cell that holds a row's number                                                                                                                |
| `data-hubble-row-selects`                | Your row's heading or number: the ID of the column whose cell a press on it selects ([a heading that selects](#a-rows-heading-that-selects))      |
| `data-hubble-corner`                     | The empty cell where the numbers meet the headings                                                                                                |
| `data-hubble-pinned`                     | A cell that stays put when the sheet scrolls down. Set `--hubble-sheet-pinned-top` on it when it does not stay at the very top                    |
| `data-hubble-frozen`                     | A cell that stays put when the sheet scrolls sideways. Set `--hubble-frozen-left` on it. Give the last frozen column the value `edge`             |
| `data-hubble-cell-empty`                 | An empty `<span>` inside a cell that holds no value. Hubble draws the dash and names it "Empty"                                                   |
| `data-hubble-cell-control`               | An empty `<span>` inside a cell whose `kind` is `segmented`, `switch` or `button`. Hubble draws the control in it                                 |
| `data-hubble-cell-number`                | A `<span>` at the start of a cell's words holding a number that leads them, such as a source's number before its name                             |
| `data-hubble-cell-note`                  | A `<span>` after a cell's words or its control slot holding a quiet note about it, such as what a switch follows (see below)                      |
| `data-hubble-cell-lines`                 | A `<span>` holding a cell's words on two lines: a `<span>` of words, then a `data-hubble-cell-note` (see below)                                   |
| `data-hubble-sheet-rows="short"`         | On the grid: 30px rows in place of 38px ([short rows](#short-rows))                                                                               |
| `data-hubble-sheet-not-sent="tint"`      | Accepted and changes nothing: every sheet draws a held change as the Not sent yellow, with no tag ([not sent as a tint](#not-sent-as-a-tint))     |
| `data-hubble-crosspoint`                 | The heading and every cell of a 28px crosspoint column ([a crosspoint column](#a-crosspoint-column))                                              |

Hubble draws a cell's leading number (`SHEET_ATTRIBUTES.cellNumber`) in the field-name grey
with figures of one width, at the cell's own size, in every state of the cell:
`<span data-hubble-cell-number>12</span> Camera 2`. It is what the cell shows, not its value:
`getCell` still gives the value the cell copies and edits. Write no colour or font for it, and
no `data-hubble-own` exception for it.

### Words in a cell besides its value

Every word in a cell is drawn by Hubble at the sheet's text size, in the 38px row. Write no
font size, colour, line height or vertical alignment for any of them: words of your own at 11px
made a row 39px. Pick the piece by what the words say:

| The words                                                     | Write                                                                                                    |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A result or message with no tone ("In sync", "Ready")         | The words as the cell's own text. A read-only cell draws them in its grey, cut at its edge               |
| Nothing to say                                                | `<span data-hubble-cell-empty></span>`                                                                   |
| Nothing, on purpose: a value the operator cleared             | `blank: true` from `getCell`, the cell left empty                                                        |
| A result in a tone ("Verified", "Invalid IP")                 | A tag straight in the cell: `<span data-hubble-tag data-tone="healthy">Verified</span>`                  |
| A status the device reports, with its dot ("Online")          | `status: { tone, text }` from `getCell`, the cell left empty                                             |
| Not sent, sending, a refused value, Mixed                     | The cell state from `getCell` (`notSent`, `sending`, `invalid`, `mixed`), never words                    |
| A quiet note after the words or the control                   | `Model 6 <span data-hubble-cell-note>set on the device</span>`, a space after words                      |
| The words and a note under them, such as where a copy is from | `<span data-hubble-cell-lines><span>Model 7</span><span data-hubble-cell-note>from Desk 2</span></span>` |

- **A note** (`SHEET_ATTRIBUTES.cellNote`) is in the field-name grey, a pixel under the cell's
  text, 6px after what comes before it (a space you write after words included), on the cell's
  line, and the cell's ellipsis cuts it. A screen reader hears it as words of their own: Hubble
  puts a space before them in the cell's name where you wrote none, and a space you wrote is
  heard once. Write the space after words anyway, so the cell's text reads right as plain text.
- **A note after a control** follows the control slot, and a button of yours if the cell has
  one, all straight in the cell:
  `<span data-hubble-cell-control></span><button data-hubble-button="quiet" data-icon-only="true" …>…</button><span data-hubble-cell-note>Refreshing</span>`.
  The control and the button stand at their own width and the cell draws no ellipsis, so a
  narrow column cuts them at its edge and nothing is drawn over them; the note alone shrinks,
  from 6px after them to the cell's room, with an ellipsis of its own, and is not drawn where
  there is no room. Hubble puts the button 4px after the control in the middle of the row at
  every text size: write no margin or alignment for it, and no box of your own around the three.
  Hubble marks the cell when you call `refresh()`, as it draws the control in the slot, so call
  it after you draw the cell, as always.
- **Two lines** (`SHEET_ATTRIBUTES.cellLines`): Hubble centres the words and the note under them
  in the row while both fit with 3px clear above and below, as the Button Matrix draws two lines
  in its row (to 13px text), each cut with its own ellipsis at the cell's edge. From 14px, where
  they do not fit (from 11px with [short rows](#short-rows)), the cell shows its words only, in
  the middle of the row, and the note is said in Hubble's hint under the resting pointer. The
  note stays in the cell, so a screen reader hears it in the cell's name at every size: never
  hide it or take it out yourself. It holds words, not a control.
- **A two-line cell's hint** is one for the whole cell, each part on a line of its own: the
  reason Hubble gives the cell (`invalid`, `attention`, `disabledReason`, `stale`,
  `inherited`) first, but not `notSent` or `sending`, which the cell's yellow and spinner say, then
  every `data-hubble-tip` of yours on the cell or in it, then the note while
  it is not drawn. A part the same as an earlier one is said once, and the note is left out
  where a hint of yours says it whole, with no letter or digit next to it, nor one just past a
  hyphen or a point: so a hint of yours with the whole words and the note
  (`data-hubble-tip="Venice-IP · Stage RIO"` on the holder) says the note once, and "Desk 2" is
  still said beside "Follows Desk 21" or "Desk 2-B". The reason never stands for the note. Hubble gives such a cell no `title`; write none of your own, which the browser would
  show as a second tip beside Hubble's.
- **A tag** put straight in a cell (a child of the cell, as its words) is centred in the row at
  every text size, 10px in. Its look is the tag's ([the page kit](page-kit.md)).
- A note, two lines and a tag are what the cell shows, not its value: `getCell` still gives the
  value the cell copies and edits. Words cut short can say themselves whole to a resting pointer
  in `data-hubble-tip` on the element that holds them.

### The box the sheet scrolls in

Give each sheet one scroller: the element you mark `data-hubble-sheet-scroll`, with the grid
inside it and nothing around it scrolling the grid too. Its layout is yours, and Hubble draws the
rest:

- **Yours:** where it goes and how big it is. Besides the placement every piece takes (margin,
  position, `flex`, `width`, …), on this one mark you set `overflow` (and `overflow-x`,
  `overflow-y`), `height`, `min-height` and `max-height` (and their `block-size` forms). A
  scroller in a flex column is typically `flex: 1 1 auto; min-height: 0; overflow: auto`. These are
  not overrides: Hubble's rules set none of them there, and `validate` lets them be. In a window
  shorter than your page, keep room for the sheet's headings and first rows with the SDK's
  `keepSpreadsheetRoom` ([below](#room-for-the-sheet-in-a-short-window)).
- **Hubble's:** the sheet's colour behind the grid, its thin scrollbar, and where a pan stops
  (`overscroll-behavior`, contained in the ways the box scrolls in, so a pan stops at the
  sheet's end instead of moving the page around it, and a scroll the box cannot take goes on to
  the page). A rule of yours for any of these, or for any other look on the box (a border,
  padding, a transform), does nothing and fails `validate` (`kit-undeclared-override`).

The sheet itself (`data-hubble-sheet`) and its cells take no overflow or height of yours: those
are Hubble's (`kit-sheet-text-size`).

Lanes work as before: add `data-hubble-lanes` to the grid and `data-hubble-lane` to its cells
(see [lanes](spreadsheet-controls.md#lanes-drawn-by-hubble)). Use lanes only where there are
separate units; one table with headings everywhere else.

A cell of your own in a lane, one that is not a cell of the sheet (no `data-hubble-row` and
`data-hubble-column`), such as a remove button beside a name, takes `data-hubble-lane` like the
cells around it and nothing else. Hubble draws the lane's plane on it and tints it with its row:
in the selected row and inside a range that runs across it, as the Button Matrix tints its
selected row whole, and under the pointer, as the Matrix lifts the cells of a hovered row that
can be edited. Write no background for it: the plane is Hubble's and a tint of yours does
nothing. Hubble does not look at what the cell holds, so one that holds a control, such as the
remove button, lifts with its row, and so does any other cell of yours unless you say nothing in
it can be changed. Hubble marks such a cell in a row of the sheet when you call `refresh()`, and
a lane's header, footer or heading row, which holds no cell of the sheet, takes no tint. Say so and it stays on the plane under the pointer, as a read-only cell of the
sheet does: mark it `data-hubble-cell-read-only="true"` (or `data-hubble-cell-disabled="true"`),
or give it `aria-readonly="true"`, or `role="rowheader"` when it names its row, such as a
destination's name. An empty placeholder you hide from assistive technology
(`aria-hidden="true"`), such as one cell standing for a folded group of settings, stays on the
plane too. A heading of yours that names a row at its start, such as a setting's name in a sheet of
settings (`data-hubble-column-heading` and `data-hubble-lane`, no address), takes the selected
row's tint and a range's, and stays on the lane's plane under the pointer: the Button Matrix
lifts only the cells of a hovered row that can be edited, and a heading never can. A row's
number and the corner stay the bare sheet whatever you mark them with, so a page that marks every
cell of its table as one lane may give them the lane's mark too.

### Lane headers and bands

A heading above the column headings that names what is under it is the Button Matrix's lane
header. Mark the cell `data-hubble-lane-header` and Hubble draws it, in a sheet with lanes or
without:

- **A lane's header cell**, the one that holds `mountSpreadsheetColumnGroup`'s slot. Hubble's
  header brings its own room, so the cell has none: write no `padding: 0` and no height for it.
- **A band over a group of columns** that are one thing, such as "Lens" over its fields or a
  section's name over its settings. Put the words straight in the cell.
- **A heading row inside a lane** that the lane's plane runs through, such as a section of the
  settings each unit has.

Hubble draws it 38px high at every text size, as the Matrix's lane header is, on the lane's
plane when the cell carries `data-hubble-lane` (and on the heading band when it does not), with
its words in the lane header's name: 12px, weight 600, the strong text, 8px in, on one line. In
a lane it keeps the lane's top corners and its divider; in a table without lanes give the first
and last cell of the top row the words `start` and `end`, as a column heading's, and leave them
off the column headings under it.

```html
<thead>
  <tr>
    <th
      data-hubble-corner
      data-hubble-frozen
      data-hubble-pinned
      rowspan="2"
    ></th>
    <th
      data-hubble-lane-header
      data-hubble-lane="start top"
      data-hubble-pinned
      colspan="2"
    >
      Setup
    </th>
    <th
      data-hubble-lane-header
      data-hubble-lane="end top divider"
      data-hubble-pinned
      colspan="3"
    >
      Lens
    </th>
  </tr>
  <tr class="names">
    <th
      data-hubble-column-heading
      data-hubble-column="model"
      data-hubble-lane="start"
      data-hubble-pinned
    >
      Model
    </th>
    <!-- … -->
  </tr>
</thead>
```

A lane's swatch goes first in a band of words: `<th data-hubble-lane-header><span
data-hubble-swatch style="--hubble-swatch: #8b5ce5"></span>Destinations</th>`. Hubble puts it
8px before the words and centres it in the header. In the header Hubble draws for a column group
or a lane heading, give the group `swatch: "#8b5ce5"` instead
([lanes](spreadsheet-controls.md#lanes-drawn-by-hubble)). See the swatch in
[lists](page-kit-lists.md).

Where it stays is yours, as for any heading: `data-hubble-pinned`. Pin the column headings
under it a lane header down, reading Hubble's height rather than copying it:

```css
.names > th {
  --hubble-sheet-pinned-top: var(--hubble-lane-header-height);
}
```

Hubble keeps the active cell clear of both rows. A press on a band selects nothing, and the
keyboard passes it by: it is no row of the grid and no Tab stop.

`data-hubble-lane-heading` is another thing: a heading of bare sheet across the whole grid for
the rows under it (one unit of several), between lanes. It is drawn only on a grid with lanes.

## Short rows

A sheet of many rows that are read more than typed in, such as a router's destinations, asks
for short rows on its grid:

```html
<table
  data-hubble-sheet
  data-hubble-lanes
  data-hubble-sheet-rows="short"
></table>
```

- Every row, the column headings' row, the row numbers and the corner are 30px at every text
  size. A lane's header (`data-hubble-lane-header`) stays 38px.
- `controls.metrics().rowHeight` says 30 on that sheet, so a virtualised sheet places its rows
  by it and a row resize takes it as its least. Read it; never write 30.
- Hubble's zoom multiplies it as it multiplies any row. The controls in a cell, the Not sent
  tag, the dot and the spinner keep their sizes, centred in the shorter row; a tag put straight
  in a cell is centred too.
- CSS of yours that places something by the row reads `--hubble-sheet-row-height-short` on this
  sheet (`--hubble-sheet-row-height` is the 38px row).
- Without the mark the rows are Hubble's 38px. Use it only for a dense sheet: a sheet the
  operator types in most of the time keeps the Button Matrix's row.

## Not sent as a tint

Every sheet draws a held change as a tint, with no tag (since Hubble's change of December 14,
2026: the owner asked for the yellow highlight back "for everything"). A sheet marked
`data-hubble-sheet-not-sent="tint"`, which asked for it before, is drawn the same; the mark
changes nothing now.

- A cell that is `notSent` (from `getCell`, as always) draws its words in the Not sent yellow on
  the yellow's tint, the tag's own colours, over the whole cell, with no tag and no room kept for
  one.
- Everything else is the same as the tag's: "Pending" for a device, no bubble from the pointer or
  the keyboard, the cell's description, and what it is heard as: its words, then its tag's word
  ("Not sent", or "Pending" for a device).
- It wins over the row's tints as the tag does, so a staged cell in the selected row still says
  it. A Mixed cell that is not sent (`mixed` and `notSent`) says Mixed in the yellow: on a
  router, a pick in one level stages that level and All says Mixed.
- It works on a lane cell and on a cell of a sheet with no lanes. `sending` takes its place, as
  it takes the tag's.
- The mark is the whole grid's. Write no fill or colour of your own for a held cell
  (`kit-sheet-not-sent-fill`).

## A crosspoint column

Many narrow columns that cross the rows, such as a router's sources across its destinations,
are crosspoint columns. Mark the heading and every cell of each one `data-hubble-crosspoint`:

```html
<colgroup>
  <col style="width: 32px" />
  <col style="width: 140px" />
  <col style="width: var(--hubble-sheet-crosspoint-width)" />
  <!-- one per source -->
</colgroup>
<thead>
  <tr>
    <th data-hubble-corner data-hubble-pinned data-hubble-frozen></th>
    <th
      data-hubble-column-heading="start"
      data-hubble-column="name"
      data-hubble-pinned
      data-hubble-frozen="edge"
    >
      Destination
    </th>
    <th
      data-hubble-column-heading
      data-hubble-column="s3"
      data-hubble-crosspoint
      data-hubble-pinned
    >
      <span data-hubble-crosspoint-name>CAM 3</span>
      <span data-hubble-crosspoint-number>3</span>
    </th>
  </tr>
</thead>
<tbody>
  <tr>
    <!-- … -->
    <td data-hubble-row="d2" data-hubble-column="s3" data-hubble-crosspoint>
      <span data-hubble-crosspoint-mark="staged">Staged</span>
    </td>
  </tr>
</tbody>
```

| Mark                            | What Hubble draws                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `data-hubble-crosspoint`        | On the heading and the cells: a 28px column (`--hubble-sheet-crosspoint-width`), nothing in from its edge |
| `data-hubble-crosspoint-name`   | In the heading: the name stood on end, read from the bottom up, cut with an ellipsis past 96px            |
| `data-hubble-crosspoint-number` | In the heading, after the name: the number under it                                                       |
| `data-hubble-crosspoint-mark`   | In a cell: one mark, centred. `on`, `some`, `staged`, `leaving` or `failed`                               |

- **The heading** is as tall as the longest name in its row, up to 96px of name, in the
  field-name grey at the field-name size. The other headings of that row (the destinations'
  own) sit at its foot: Hubble knows the row by the name or the number in a crosspoint heading,
  so put them straight in the heading. Pin it with `data-hubble-pinned` as any heading.
- **Zoomed out**, the name and the number are never under 9px on screen: Hubble grows their text
  against the sheet's zoom, up to what the column holds standing. At 50% a name is 9px on screen,
  not 5.5px.
- **The marks**: `on`, a dot; `some`, a dot half filled; `staged`, the Not sent yellow ringed in
  its tint; `leaving`, an empty ring; `failed`, the failure red ringed in its tint. Each keeps its
  size at every text size. Write the state in words inside the mark ("Staged"): Hubble keeps
  them out of sight, and the cell is heard by them. A cell with nothing to say holds no mark.
- **A press** on a crosspoint, or Enter or Space on it while it is the active cell, calls
  `onCellAction({ rowId, columnId })`, as a button cell does: stage it there, or take it back.
  It passes the address alone, nothing after it. A press dragged off the crosspoint into a
  range calls nothing, even brought back to it before it is let go. A cell with
  `disabledReason` takes no press; a read-only cell does (that only keeps the editor off it), so
  return `readOnly: true` for a crosspoint.
- **A Shift-press** on a crosspoint (Shift alone, while a cell on the sheet is active) first
  selects the range from the active cell to it, as Shift does on any cell, the active cell
  staying where it was. When the pointer comes up on the same crosspoint, Hubble calls
  `onCellAction({ rowId, columnId }, { range: true })`, and `controls.selection()` already holds
  the range: stage the pressed crosspoint's source on every selected row, say. Dragged off or
  cancelled, or on a cell with `disabledReason`, it calls nothing.
- **A drag that presses.** Mount with `crosspointDrag: 'press'` and a plain press dragged onto
  other crosspoints presses each one it crosses, the first included, once as it is entered:
  `onCellAction({ rowId, columnId }, { range: false, drag: true })`. No range is selected, and
  letting go presses nothing more. A crosspoint counts as entered at its middle: its outer 30%
  on each side presses nothing, so a diagonal does not press the crosspoints beside its line. Do not take a mark back on a `drag` press, as a second click
  might. A Shift-drag still selects. A Hubble from before the option selects on every drag and
  never passes `drag`, so the page needs no check. With no active cell on the
  sheet (none yet, or you took its row off, as a search does), a Shift-press is a plain press on
  the crosspoint. Shift and the arrow keys only select, and Shift with Space or Enter presses
  nothing, so a range is pressed from the keyboard with Space or Enter on the selection: they
  pass the address alone, so read `selection()` for them too.
- **A page that reads only the address** is called on a Shift-press as well, and takes it for a
  plain press on that crosspoint. Read the second argument, or return on `press?.range` to leave
  a Shift-press a selection.
- **Hubble refuses only the crosspoint pressed** when it has `disabledReason`. The other rows of
  a range are yours: skip each whose crosspoint in that column you disabled.

```ts
onCellAction(address, press) {
  const { rows, cells } = controls.selection();
  // A Shift-press, or Space or Enter on a selection in the pressed column: every selected row.
  const range =
    rows.includes(address.rowId) &&
    (press?.range === true || cells.every((cell) => cell.columnId === address.columnId));
  const pressed = (range ? rows : [address.rowId]).filter(
    (rowId) => !getCell({ rowId, columnId: address.columnId })?.disabledReason,
  );
  stage(pressed, address.columnId);
  draw();
},
```

- **The column under the pointer**: set `data-hubble-crosspoint="pointed"` on its heading and
  cells and Hubble tints it as a hovered row and lights the heading's words. Change the
  attribute on the cells you have; do not draw the grid again for it.
- **A crosspoint lifts with its row under the pointer** though it is `readOnly`: a press still
  changes it. One with a `disabledReason` takes no press and stays on the sheet, in a hovered row
  and in the column under the pointer. The column's heading lifts with its column: while none of
  its crosspoints on the sheet can be pressed, it stays with the other headings and only its
  words light. Hubble marks such a heading itself at each `refresh()`; write nothing for it.
- **Lines**: Hubble draws very faint lines between the grid's rows and between its columns
  (`--hubble-sheet-crosspoint-line`), inside the crosspoint cells, at rest, under the pointer
  and in the selected row, one CSS pixel wide at every zoom (two device pixels on a 2x display).
  They show inside a range too. The first row, the first column after your frozen columns and
  the grid's end get none, so the grid has no frame. Draw no borders or lines of your own there.
- **A range of crosspoints** is drawn as the Button Matrix draws a range: its tint, the lines
  inside it and one blue outline round the whole range, 2px of the screen on every side at every
  zoom, with no box round each crosspoint (decision 54). Hubble writes the sides of the range on
  the crosspoints along it (`data-hubble-spreadsheet-range-edge`) and on the crosspoints just after
  it, the column after it and the row below it, which draw its right and bottom sides over its last
  column and row (`data-hubble-spreadsheet-range-after`, whose `down` and `across` say the side
  goes on past them; the range's own cells then leave them,
  `data-hubble-spreadsheet-range-edge-after`), at each `refresh()`; write nothing for it
  and draw no outline, border or shadow of your own on a crosspoint. Keep each row's crosspoints in
  one row element, the rows one after another: where the crosspoint after a range is not drawn right
  after it, as past a spacer or a heading row of your own, the range's own cells draw that side alone,
  and it can lose half its depth at some zooms.
- Draw only the marks: no dot, ring, colour, line or size of your own in a crosspoint cell.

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

## Reading the selection

`controls.selection()` says what is selected now, from your rows and columns (`getRows`,
`getColumns`), not from the cells you drew: on a virtualised sheet, a row out of view counts.

```ts
onEdit(batch) {
  // One pick in a cell, applied to every selected row.
  const { rows } = controls.selection();
  for (const edit of batch.edits)
    for (const rowId of rows.includes(edit.rowId) ? rows : [edit.rowId])
      plan.stage(rowId, edit.columnId, edit.value);
  draw();
},
```

| Field    | What it holds                                                                             |
| -------- | ----------------------------------------------------------------------------------------- |
| `active` | The active cell, where the keyboard is; `undefined` when nothing is selected              |
| `rows`   | Every row with a selected cell, once each, in the sheet's order                           |
| `cells`  | Every selected cell once, row by row, in the columns' order: each range Command added too |

`onSelection(active, { end })` is called with the active cell and the end of its range when a
press, a key or Escape sets the selection, also when the active cell stays where it was: Shift and
an arrow, or a Shift-press, grow the range from it, and `end` is the cell the key moved to or the
one pressed. A drag of the selection or of the fill pill is told once when it ends with another
range, not while it grows, with `{ end, dragged: true }`, so read `controls.selection()` when you
act rather than keeping a count from each call. Hubble shows the cell a key moved to only when you
drew it. On a virtualised sheet, scroll there yourself: keep the last active cell, scroll to `end`
when a drag ended, to the active cell when it is another cell, and to `end` when it stays.
Scrolled to the active cell on a Shift-press, the crosspoint pressed moves out from under the
pointer, which then comes up on another cell and presses nothing; scrolled to nothing after Shift
and an arrow, the range grows out of sight. A fill moves the active cell to the filled range's
top-left corner: scrolled there after a fill down, the view leaves the cell the pill was let go on.

```ts
let last;
const onSelection = (active, range) => {
  const moved =
    active !== undefined &&
    (last === undefined ||
      last.rowId !== active.rowId ||
      last.columnId !== active.columnId);
  last = active;
  if (range?.dragged) scrollToCell(range.end);
  else if (moved) scrollToCell(active);
  else if (range) scrollToCell(range.end);
};
```

Read no `data-hubble-spreadsheet-*` mark off your cells for it: those are Hubble's, and only on
the cells you drew.

### A key on a row you have not drawn

On a virtualised sheet, the active cell's row can be out of the rows you draw: a selection made
and the sheet then scrolled away from it, or a Shift-press on a name far down after the first
name scrolled away. Give `revealCell` among the options of `mountSpreadsheetControls`, and
typing, F2, Enter or Alt+Down on that cell opens it as on a drawn cell: Hubble asks you for the
cell, holds the key while your scroll draws its row, then shows the cell whole (clear of the
pinned headings and the frozen columns) and opens it with the key. What is typed meanwhile
follows the key.

```js
// rowHeight is controls.metrics().rowHeight, laid the zoom onZoom gave (1 before any).
const revealCell = ({ rowId }) => {
  const row = rowHeight * laid;
  const top = getRows().indexOf(rowId) * row;
  if (top < viewport.scrollTop) viewport.scrollTop = top;
  else if (top + row > viewport.scrollTop + viewport.clientHeight)
    viewport.scrollTop = top + row - viewport.clientHeight;
};
```

- Scroll so that your scroll draws the row, now or in its next draw: Hubble opens the cell once
  it is in the page, and shows it whole itself, so the scroll need not be exact. It sees a row
  you add and a kept row whose `data-hubble-row` you rewrite in place (a list keyed by index, or
  a reused set of rows) as it happens, and checks again at your `refresh()` after the draw.
- Nothing opens, and the key is dropped, when the cell is not drawn within a second, or when the
  operator presses, the selection moves or another key comes first. That key does nothing else,
  since it was meant for the editor: a Backspace clears no cell.
- A key that opens nothing on the cell as `getCell` says it (`readOnly`, a control) is not held,
  and `revealCell` is not called. The arrow keys never call it: scroll to the cell they move to
  from `onSelection`, as above.
- Without `revealCell`, such a key is left to you, not prevented, as before; so it is when
  `revealCell` throws, with the error sent to `onError`.

### A row's heading that selects

A row's own heading, such as a destination's name, can stand for one cell of its row, so a press
on the name selects what a press on that cell would: give the heading and the row's number
`data-hubble-row-selects` with the ID of that column.

```html
<tr>
  <th
    role="rowheader"
    scope="row"
    data-hubble-row-number
    data-hubble-row-selects="all"
  >
    12
  </th>
  <td role="rowheader" data-hubble-row-selects="all">CAM 2 MON</td>
  <td data-hubble-row="12" data-hubble-column="all">CAM 2</td>
</tr>
```

- A press on it is a press on the row's cell in that column, for the selection only: plain, it
  selects the cell; Shift runs the selection from the active cell to it; Command (Control off
  macOS) adds it, on a grid with `extendedEditing`; a drag over such headings runs the selection
  down them. Touch and pen press it as the mouse does. Hubble's own rules for Shift, Command and
  the active cell are the ones a press on the cell follows, so do not write your own.
- Nothing opens and nothing is pressed: no editor, not on a double press either, and no
  `onCellAction`, also when the column is a crosspoint or a button cell. The keyboard is on the
  sheet after it, so typing, F2 or Enter opens the cell, its choice list too, and `onSelection`
  and `selection()` say it as for a press on the cell. A cell that cannot be changed is selected
  all the same, as a press on it selects it.
- Name a column that is always a column of the sheet, such as the first one a folded group keeps:
  a press on a heading whose column or row is not on the sheet (`getColumns`, `getRows`) does
  nothing, and a drag passes over it. The cell need not be drawn: Hubble reads the row from your
  row's cells, and on a virtualised sheet you scroll to it from `onSelection`. The press scrolls
  nothing, so on a sheet panned sideways it can select a cell under the frozen columns; the first
  key shows it and opens it.
- On a virtualised sheet, a key on an active cell whose row you have not drawn (a Shift-press on
  a name far down, after the first name scrolled away) opens the cell once your scroll draws its
  row: give `revealCell` (see "A key on a row you have not drawn" above).
- A control of yours inside the heading keeps its own press and selects nothing: a native one
  (`button`, a field, a link), or an element with a control's role (`role="button"`, `link`,
  `checkbox` and the rest), a `tabindex`, a `label` or a `summary`. Give such a control its own
  pointer: it would show the heading's. The rest of the heading is the sheet's, as a cell is:
  Hubble holds the pointer from the press, so your own `click` and `dblclick` listeners on the
  heading, and on anything in it that is not such a control, do not fire once it is marked. Do
  not put the mark on a row's reorder handle: its press is the reorder's. The mark on a cell of
  the sheet is not read.
- Hubble draws the heading as a heading: it stays on its plane under the pointer and takes the
  selected row's tint in the active cell's row. It shows the cell's pointer, and a heading in a
  lane takes a range's tint while the cell it stands for is selected, so a selection made on the
  names shows on them when the cells are panned out of view (Hubble writes
  `data-hubble-spreadsheet-range` on it, as on a lane cell of yours that a range runs across:
  read nothing off it). A screen reader hears it as before. Leave a heading that should not
  select without the mark, as a router's Matrix does.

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

// A control of your own in a cell, such as a slider, has the keyboard for its arrows. A digit
// typed on it opens Hubble's editor on its cell with the digit in it, as typing over the cell
// does on the Button Matrix. Prevent the key's default, or it is typed twice.
slider.addEventListener("keydown", (event) => {
  if (!/^[0-9]$/.test(event.key)) return;
  event.preventDefault();
  controls.editCell(address, { text: event.key });
});

// A button of yours that puts a token in what is being typed, where the caret is.
token.addEventListener("mousedown", (event) => event.preventDefault()); // keep the keyboard
token.addEventListener("click", () => {
  if (controls.insertText("%number%")) return;
  // No cell is being typed in: open the one last used on what it holds, then put the token
  // after it. Cmd+Z in the editor then takes out the token alone, as it does after typing.
  if (controls.editCell(lastUsed)) controls.insertText("%number%");
});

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
- `editCell(address, { text, caret })` opens the text editor typed over with `text`, as a key
  typed over the cell does: the caret after it, or at `caret` (characters from the start, kept
  within the text; `caret` alone puts it in what the cell holds). `onEditStart` says it as its
  `text`, and Escape puts back what the cell held. On a cell with a choice list the text finds
  a choice, as a typed key does. On the cell already being typed in, the editor's text and
  caret change and the typing goes on, with no second `onEditStart`.
- `insertText(text)` puts text in the open text editor at its caret, over what is selected in
  it, and leaves the caret after it, as typing does: the editor's own Undo (Cmd+Z) takes it out,
  and only it, even straight after typing, and the cell changes only when the typing is kept, as
  one edit. A press on your button would take the keyboard, and the editor closes when it loses
  it, so prevent the default of the button's `mousedown`. It returns false, and changes nothing,
  when no text editor is open (or a choice list or colour editor is): then open the cell on what
  it holds and put the token in, `if (controls.editCell(address)) controls.insertText(token)`.
  An editor opened with `{ text }` holding the token cannot Undo it: only Escape takes it out.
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
The tool sits in your toolbar strip as Hubble draws it: no rule of yours for its frame. It is a
toolbar control high (26px), as the zoom control you put beside it and every other control in
your toolbar, so the row is one height; give the slot no height or padding of its own.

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
cell of yours is always one line. Row numbers, the controls in a cell, the dot and the spinner
keep their sizes. The cell editor opens at the cell's size, and an open editor
follows a change.

On a sheet of [short rows](#short-rows) every row in the table is 30px.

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

### Moving off your own text size and zoom

No installed module scaled a wrapper round its sheet. Each drew its own text size, its own zoom,
or both, and that is where a move onto the kit starts:

- **Text size.** Flanders, FS-HDR, VENICE and Ping wrote the size on their table themselves
  (`--grid-text-size` or `--camera-text-size`, set from the toolbar's text size tool): a saved
  size `s` drew `s`px text, and a view with no size drew 13px. Saved widths and row heights were
  their own pixels at every size. So keep a saved size as it is
  (kept from 9 to 24), give a view with none 13, which is what it showed (Hubble's own is 12),
  and leave every saved width and row height as it is, only kept inside your own limits. Delete
  your own `font-size`, `line-height`, row height and size variable for the sheet, and give
  Hubble the size (`textSize`, the toolbar's `sheet`, or `controls.setTextSize`). A row saved
  shorter than `controls.metrics().rowHeight` is drawn at that row: rows saved at 28 to 37px draw
  at 38px. Writing 13 into views that had none changes what a saved document holds, so it comes
  with a document migration (`module-document-migrations-v1`, see
  [portable documents](documents.md)) and the module's own import and export coverage, with a
  test that a document saved by the installed module draws the same text, widths and rows.
  **New documents** start with no text size, which is Hubble's 12.
- **Zoom.** FS-HDR and VENICE showed the pinch's zoom as a figure in their footer ("100% · Pinch
  to zoom", written from `onZoom`); the routers zoomed their routing area with CSS `zoom` and
  their own −, percentage and + buttons, and saved that zoom in the module's settings; Cyanview
  drew −, a percentage and + for each sheet and drove Hubble's viewport with made-up gesture
  events, kept for its window. Hubble's one zoom control replaces all of them (owner decision
  17, December 11, 2026): give `mountSpreadsheetViewport` a `sheet` name and an empty
  `zoomControl` element where your own control was ([Pan and zoom](#pan-and-zoom)), and delete
  your buttons, your figure, your CSS `zoom` and your made-up events. Hubble keeps each sheet's
  zoom on this Mac, as it keeps the Button Matrix's, and nothing of it is in a workspace. Hubble
  does not read a zoom your module saved, so carry it over once (owner decision 35): hand it to
  `seedSpreadsheetZoom` with every sheet name the page uses, and once that answers `true`, take
  it out of your saved data ([A zoom you saved before](#pan-and-zoom)). Each sheet with no zoom
  of its own then opens at it, in this opening or a later one. The validator refuses a CSS `zoom`
  (`kit-sheet-scaled`) and warns of a made-up gesture, pointer, wheel or key event
  (`kit-synthetic-input`).

The text size is still yours to keep, in your own saved view; the zoom is Hubble's. The two
multiply on screen, so a resize's `getScale` is the zoom alone.

## What the operator gets

- **Rows** are 38px at every text size, with 12px text at Hubble's own size and your size's
  text otherwise (see above); field names are a pixel under the cells' text and row numbers are
  11px, in the field-name grey. There are no grid lines. The row under the pointer lifts but
  for the cells that cannot be changed (read-only, a status, a cell with a `disabledReason`, a
  cell `getCell` returns null for), as on the Button Matrix; the selected row is tinted whole, and the active cell has the 2px
  selection outline.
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
- **Frozen columns and pinned headings** (`data-hubble-frozen`, `data-hubble-pinned`) stay over
  the cells that scroll under them, and Hubble keeps the active cell clear of them: the arrow
  keys, `editCell`, typing and Enter scroll it whole into the part of the view that scrolls, and
  its dropdown arrow, the fill pill, its list, the editor and its outline are drawn only there.
  Write no scrolling of your own for it, and give the frozen cells the marks so Hubble finds
  them: a sticky cell of your own that is not marked is not counted.

## States a cell can say

Return these from `getCell`, beside the states in
[cell states](spreadsheet-controls.md#cell-states-drawn-by-hubble). Hubble draws them on a grid
mounted with `cellStates: true`.

| Field            | What the operator sees                                                                                                       | Use it when                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `sending`        | The value at full strength with a spinner at the cell's right. A screen reader is told "Sending"                             | The value is on its way to the device                       |
| `mixed`          | "Mixed" in quieter text. Leave `value` empty and the cell empty: Hubble writes the word. It can be typed over                | The cell stands for several rows that hold different values |
| `inherited`      | The value in quieter text. With `{ from }` the pointer is told "Inherited from …". It can be edited                          | The value comes from somewhere else until it is set here    |
| `disabledReason` | Disabled text, and the reason for the pointer and the keys. The cell is not edited, pasted over, filled or cleared           | The cell cannot be changed now. Say why, in words           |
| `blank: true`    | Nothing: not the dash of an empty cell, and nothing heard for one. Leave `value` empty and write no `data-hubble-cell-empty` | The operator cleared the value on purpose, such as a name   |

A `blank` cell is an empty value the operator chose, such as an FS-HDR's name cleared to blank
(decision 38): an empty cell without it keeps the dash, which says there is no value yet. Hubble
marks a blank cell `data-hubble-cell-blank` while its value is empty and draws no dash in it, so a
dash you still write there is neither drawn nor heard; in a `multi-choice` cell with nothing chosen
it draws nothing in the slot. The cell is edited, selected and read-only as any other, its states
and reasons are drawn and told as ever, and its row keeps its height. In a two-line cell
(`data-hubble-cell-lines`) the empty first line keeps a line's height, so the note stays on the
second line, under where the words go. Words in the value are drawn as on any cell. It needs a Hubble with `blank` (decision 38); an older one draws the dash you
write, and none where you write none.

A cell with `disabledReason` is read-only to assistive technology (`aria-readonly`), with the
reason as its description. Hubble's control in it is disabled; a button of your own in the cell
still works and is heard as it is, so disable it yourself when what it does cannot happen now.

A refused edit keeps what was typed: return the typed text as `value` with `invalid: '<reason>'`
until the operator mends it. Enter, Enter on that cell sends it again
([typing in a cell](#typing-in-a-cell)). Say the reason on the page's status line too, and raise
no toast for it ([when a failure toast is right](page-kit-toast.md#when-a-failure-toast-is-right)).

### Hints in a sheet

A cell's reason (`invalid`, `attention`, `disabledReason`, `sending`, `notSent`, `stale`,
`inherited`) is its description, so the cell the keyboard is on is heard with it, and its `title`
for the resting pointer, except `sending` and `notSent` (with `{ waitingFor }` too), which the cell
already shows: they get no `title`, so a pointer resting there gets no bubble for them, only your
own hint. A cell that
holds [two lines](#words-in-a-cell-besides-its-value) gets no `title`: Hubble's one hint for it says
the same reason, then your own hints, then the note while it is not drawn. From the
keyboard, the reason of a cell that is `invalid`, has `attention` or has a `disabledReason` also
shows just under the active cell, in Hubble's hint, following the active cell as the keys move it; a
press takes it away and the next key brings it back (Shift, Control, Alt or Command held alone is
not one). It says the reason alone, never a two-line cell's note. `sending`, `notSent`, `stale`
and `inherited` show nothing under the cell from the
keyboard: the keyboard walks a sheet cell by cell, and a "Not sent" drawn under the active cell
covered the cell below after every pick. Write nothing of your own for it.

A `data-hubble-tip` you put on anything in the grid (a cell, a sort heading, a button in a cell)
shows Hubble's hint under the resting pointer only, and it goes when the pointer leaves, also
from what has the keyboard; what takes the keyboard there, such as a sort heading, is described
by the hint's words while it has it. One hint shows at a time, the one asked for last: the
keyboard's reason coming up puts away a hint the pointer brought up before the key (a key that
brings no reason leaves it), and the pointer coming to rest on a hint, or onto an element with a
`title`, puts the keyboard's reason away until the pointer leaves it or the next key. Outside the
sheet, a
hint still shows on keyboard focus ([tooltips](page-kit-overlays.md#tooltip)). A `data-hubble-tip`
on a cell is not heard or shown from the keyboard: say what matters in the cell's words or its
state.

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

## Several choices in one cell

For a cell that holds several of a list at once (the cameras a controller carries, the outputs
a source feeds), set `kind: 'multi-choice'`, give `choices` as a list, and leave a
`data-hubble-cell-control` slot in the cell. Hubble writes the chosen names in it, in the order
of `choices`, cut with an ellipsis where the cell ends, or the empty cell's dash when none is
chosen (nothing, for a cell that is `blank`). A cell that is `mixed` with none chosen says
"Mixed", and a value that is not a set (pasted words you refused) is shown as it is.

```ts
import { sheetChoicesValue, sheetChosenValues } from "@hubble/module-sdk/page-kit";

getCell({ rowId, columnId }) {
  if (columnId === "cameras")
    return {
      kind: "multi-choice",
      value: sheetChoicesValue(plan.cameras(rowId)), // [] is ""
      choices: cameras.map((camera) => ({
        value: camera.id,
        label: `${camera.number} · ${camera.name}`,
        group: camera.studio ? "Studio" : "Field",
        note: camera.elsewhere ? `on ${camera.elsewhere}` : undefined,
        disabledReason: camera.locked ? `${camera.name} is sending` : undefined,
      })),
    };
  // …
},
onEdit(batch) {
  for (const edit of batch.edits) {
    if (edit.columnId !== "cameras") continue;
    const chosen = sheetChosenValues(edit.value);
    if (chosen === undefined) plan.refuse(edit, "Not a list of cameras"); // pasted words
    else plan.setCameras(edit.rowId, chosen); // show it at once, then save
  }
  draw();
},
```

| What the operator does                                                    | What happens                                                                                                          |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Enter, F2, Alt+Down or Space on the cell, the cell's arrow, or `editCell` | Hubble's list opens, with a check circle on each choice, on the first one chosen                                      |
| Typing on the cell, or in the open list                                   | The list goes to the first choice whose name starts with what is typed; a space in the middle of a name is part of it |
| Up, Down, Home, End                                                       | Move in the list                                                                                                      |
| A press on a choice, or Space on its own                                  | Picks it or takes it off. The list stays open for the next                                                            |
| Enter, Escape, Tab, or a press elsewhere                                  | Closes the list. Nothing is taken back: each pick is already yours                                                    |

- **Each pick reaches `onEdit` at once**, as its own `choice` batch whose `value` is the cell's
  whole new set (`sheetChoicesValue`, in the order of `choices`). Show it and save it as any
  other edit; on a grid with `history`, Undo takes back one pick. The list redraws from
  `getCell`, so a pick you do not take leaves its circle as you draw it.
- **Have `getCell` return the new set before `onEdit` returns.** The next pick is made from
  what `getCell` says, so a page that shows a pick only after its save answers loses the first
  of two quick picks. This is the immediate interface every edit needs anyway.
- **`value` is `sheetChoicesValue(chosen)`**: empty for none, else a JSON array of the values.
  Read it with `sheetChosenValues`, which answers `undefined` for anything else. Copy, paste,
  fill and clear work on it as on any cell: a pasted cell from another multi-choice cell is a
  set, pasted words are `undefined` (refuse them with `invalid`), and clear is the empty set.
- **`onEditStart` and `onEditEnd`** say `by: 'multi-choice'`. The end's `text` is the cell's
  value as the list closed, `reported` is whether any pick reached `onEdit`, and `how` is
  `commit` when one did, `cancel` when none did, or `gone` if the row or column left the sheet
  (then `text` is `was`; picks already reported are still yours).
- `note` is quiet words at a choice's trailing edge; `disabledReason` keeps the choice in the
  list, reachable, with the reason as its note, and a press or Space leaves it as it is.
- `status` on a choice, of a multi-choice cell or one where a single value is picked, is a dot
  before its label: `{ tone: 'healthy', text: 'Online' }`. The text stands at the trailing edge
  unless the tone is `healthy`. It needs `module-choice-status-v1`, and an older Hubble ignores it.
- `choices` must be a list: a search function is a single choice's.
- No list, popup or `role="listbox"` of your own for it (`kit-sheet-own-choice-list`).

### A list that closes after one pick

For a cell that may hold several but usually holds one (the cameras on a device that carries
one camera, such as a RIO), add `closeAfterPick: true` to the cell. The cell still holds
several; only the list behaves like a choice cell's:

```ts
return {
  kind: "multi-choice",
  value: sheetChoicesValue(plan.cameras(rowId)),
  choices,
  closeAfterPick: device.kind === "RIO", // an RCP's list stays open
};
```

| What the operator does                         | What happens                                                |
| ---------------------------------------------- | ----------------------------------------------------------- |
| A press or Space on a choice not picked        | Picks it, closes the list and puts focus back on the cell   |
| Enter on a choice not picked                   | The same                                                    |
| A press or Space on a picked choice            | Takes it off. The list stays open, so another can be picked |
| Enter on a picked choice, Escape, Tab, outside | Closes the list. Nothing is taken off                       |

A pick you do not take (after `onEdit`, `getCell` still answers without it) leaves the list
open on it, drawn as you draw it. Each
pick still reaches `onEdit` at once as its own `choice` batch, and `onEditEnd` reports the
close as `commit`. Delete the page's own list and its "close on a pick for a RIO" code when
you move onto this.

Outside a sheet, several choices from a button are a [menu](page-kit-overlays.md#action-menu) whose
items have `checked`: choosing one leaves the menu open for the next.

## Pan and zoom

Mount `mountSpreadsheetViewport` on every sheet, with a name for each sheet and a slot for
Hubble's zoom control. That is all a page writes for zoom.

```ts
const view = await mountSpreadsheetViewport({
  root: table,
  viewport: scroller, // the element marked data-hubble-sheet-scroll
  getFrozen: () => frozenCells,
  // One name a sheet, a name per tab: Hubble keeps the zoom under the module, page and name.
  sheet: "cameras",
  // An empty element in the sheet's toolbar: Hubble draws −, the percentage and + in it.
  zoomControl: zoomSlot,
  onZoom(ratio, laid) {
    controls.refresh();
    resize.refresh();
  },
});
```

- **One zoom a sheet.** A pinch and Control-scroll zoom it from 10% to 400% (narrower with `min`
  and `max`), drawn as a picture until the fingers rest. Hubble's zoom control drives the same
  zoom: − and + step through the stops a browser zooms by, the percentage puts it back to 100%,
  and it shows the zoom as it changes. The buttons lay the sheet out at once, with no picture.
  At 67% or less a row is too short for a list cell's arrow, which Hubble then does not draw;
  typing, F2, Enter and Alt+Down still open the list.
- **Kept.** With `sheet`, Hubble keeps the zoom on this Mac 250ms after it last changed and opens
  the sheet at it, laid out before it is first drawn when it can. Your frame has no storage, so
  Hubble keeps it for you; it is never in a workspace export. Without `sheet` it is not kept.
  Hubble asks HubDash for the kept zooms as its sheet runtime loads, so a page with a sheet
  calls `prepareSpreadsheetRuntime()` (from `@hubble/module-sdk/spreadsheet-controls`) once from
  its first script, not from a later `import()` or its first sheet call: the load then starts as
  the page starts. A sheet you draw before the runtime has loaded, and mount in the same commit, is
  not drawn at 100% first: when HubDash has said, as the page started, that it opens at another
  zoom (kept, or seeded with none kept), the SDK hides its box (`data-hubble-sheet-opening`) until
  Hubble has laid it out at that zoom, and it is first drawn at it. A sheet at 100% is never hidden,
  but one drawn while HubDash's answer is still on its way waits for it, and is shown as soon as it
  comes. Write and style none of it. A page with no sheet does not call `prepareSpreadsheetRuntime()`,
  and does not fetch and run the runtime.
- **A zoom you saved before.** A page that saved a zoom of its own before Hubble kept one for
  each sheet (one zoom for the whole page, or one for each sheet in its own settings) carries it
  over once. Call it from the first script, before any sheet mounts, so no sheet is drawn at 100%
  first; a later call lays out a sheet already on screen at the seed. A page whose sheets had
  different zooms calls it once for each zoom, with that zoom's sheets; each call keeps its own:

  ```ts
  const seed = oldZoomPercent / 100; // read from your saved data, as the old page read it
  void seedSpreadsheetZoom({
    // Every name the page keeps a zoom under, shown now or not: a tab, a part window, a dialog.
    sheets: ["matrix", "routes", "salvo"],
    ratio: seed,
  }).then((seeded) => {
    if (seeded) void bridge.call("forget-old-zoom"); // your own command: delete it, save once
  });
  ```

  Hubble keeps the seed for each named sheet that has no zoom kept on this Mac and was not zoomed
  in this page, as if the operator had left it there, so the sheet opens at it as at any kept
  zoom: in this opening, a later one or another window of the page, laid out before it is first
  drawn when it can. A sheet with a zoom of its own keeps it; 100%, or a zoom outside 10% to 400%,
  keeps nothing. The promise is `true` once Hubble knows which sheets have a zoom kept and has
  kept the seed for the rest: take the old zoom out of your saved data then, in your own command,
  so no later opening seeds again and it does not stay in the workspace. It is `false` when
  HubDash did not answer in time, having kept nothing: keep the old zoom for the next opening.
  Map the old value as your old page read it (a value it showed as 100% seeds nothing), and say
  how in your module. The kept zoom is this Mac's, so another Mac opening the workspace after the
  old zoom is gone opens at 100%. Taking the field out changes your saved data: cover it with
  your own tests, an older file that imports with it, seeds and exports without it, and a newer
  one left unchanged and unsaved.

- **One grid, one tab at a time.** When the grid shows another tab, call
  `view.showSheet("presets")` with that tab's name, in place of `dispose` and a new mount. Hubble
  keeps the tab before's zoom under its name and lays the grid out at the new tab's kept zoom
  (100% when none is) in the same task, so no frame shows the old zoom or 100%. A dispose and a
  new mount drew one frame at 100% when the page switched the tab inside a frame.
- **Read and set it** with `view.ratio()`, `view.zoomTo(ratio, { anchor })`, `view.zoomBy(step)`
  and `view.reset()`. `zoomTo` lays the sheet out once and keeps what was under `anchor` (a point
  of the viewport's box, from its top left; the middle when not given) where it was.
- **`onZoom(ratio, laid)`** is called each time the grid is laid out at a new zoom: `ratio` is the
  zoom shown, `laid` the zoom the grid is laid out at. While a pinch runs they differ by the
  picture's scale; at rest both are the ratio it rests at. A sheet that places its own rows (a
  virtualised one) works its row window out in laid-out pixels: `scrollTop / (rowHeight × laid)`.
- **What moves with the cells.** The dropdown arrow, the fill pill and its targets sit in a layer
  Hubble puts inside your scroller, so they move with their cell in every frame and a wheel or
  pinch on them is the sheet's. Hubble makes the scroller a containing block
  (`position: relative`) when it is not one. Leave the layer alone, and ignore events from inside
  `.hubble-spreadsheet-cell-chrome` in any handler of your own on the scroller.
- **A lane wider than the view** keeps its header just right of the frozen columns through a
  sideways pan, its collapse box and name in view. Hubble's lane header cell clips without being
  a scroll container; write no `overflow` for it.
- **Headings stay on their edge** through a pinch, a heading under a few pixels of room too, and a
  lane wider than the view keeps its collapse box and name just right of the frozen columns.
- **The zoom control goes in the toolbar.** It is one of the toolbar's controls, 26px as your
  buttons, fields and search boxes there are, and a footer strip holds your page's quiet words.
  `validate` warns of a slot in a footer strip when the slot carries `data-hubble-sheet-zoom` in
  markup it can read (`kit-sheet-zoom-in-footer`). A page of panes side by side, each its own
  sheet, puts each pane's control in that pane's own bar, with one pane too, so the control stays
  with the sheet it zooms.
- **A pan stops at the sheet's end** in the ways the box marked `data-hubble-sheet-scroll`
  scrolls in, and only those: the viewport writes them on the box (`data-hubble-sheet-scrolls`,
  `x`, `y`, both or neither) and reads them again as the sheet grows, shrinks or zooms, and
  Hubble contains `overscroll-behavior` in those ways. A sheet that scrolls only sideways, in a
  list or a form, lets the page scroll down over it. Write no `overscroll-behavior` and no
  `data-hubble-sheet-scrolls` of your own, and mark the box even when it scrolls one way only.
- **A sheet you stretch to its box** (`min-width: 100%` or `width: 100%`) zooms as a picture of
  itself: while it is zoomed, Hubble holds its width at 100% as its least width (an inline
  `min-width` on the grid), so the columns keep their share and a pinch rests where it was. At
  100% your own rule is back. Do not write a `min-width` on the grid from code while it is
  zoomed.
- **Large sheets.** On a sheet laid out as a fixed table (`table-layout: fixed`), a cell far out
  of view is not drawn until it comes near the view, so a pinch rests sooner. A sheet that keeps
  thousands of cells it does not show (every cell of a collapsed lane) still pays for them at
  every zoom: draw only the cells of open lanes.

Do not draw a zoom of your own: no zoom buttons, no zoom figure, no zoom saving and no made-up
pinch (`new WheelEvent('wheel', { ctrlKey: true })`). Hubble owns Cmd +, Cmd − and Cmd 0 too.

## Room for the sheet in a short window

HubDash's window goes down to 420 by 280px, and a page taller than its window scrolls its own
content down: Hubble's pages keep their height and scroll, rather than squeeze. A sheet's box
that takes the height its page leaves it (a flex child with `min-height: 0`) is then left a
sliver, or nothing. Give the area that holds the box a least height instead: the room for the
sheet's headings and its first rows, so the page scrolls to the rest and the sheet stays usable.
Use it on a page whose sheet shares a column with toolbars, panels or other content; a sheet
that is the whole page needs none.

A fixed least height fits one layout at 100%: not more heading rows, a lane header, another
orientation or a zoom. Let the SDK measure it with `keepSpreadsheetRoom`, from
`@hubble/module-sdk/spreadsheet-controls`. It needs no Hubble feature.

```ts
import { keepSpreadsheetRoom } from "@hubble/module-sdk/spreadsheet-controls";

// The area holding the box marked data-hubble-sheet-scroll; its CSS reads --work-area-room.
const area = scroller.closest<HTMLElement>(".work-area");
const room = area
  ? keepSpreadsheetRoom({ root: table, area, property: "--work-area-room" })
  : undefined;
const view = await mountSpreadsheetViewport({
  root: table,
  viewport: scroller,
  sheet: "cameras",
  zoomControl: zoomSlot,
  onZoom(ratio, laid) {
    room?.zoom(laid);
    controls.refresh();
  },
});
// When the sheet goes: room?.dispose()
```

```css
.work-area {
  /* Before the first measure: two heading rows and two rows at 100%. */
  min-height: var(
    --work-area-room,
    calc(4 * var(--hubble-sheet-row-height) + 2px)
  );
}
```

- **What you give it:** `root`, the grid marked `data-hubble-sheet`; `area`, the element whose
  least height your CSS reads; `property`, the custom property it writes there (`--` and a name
  of yours); and `rows`, how many rows under the headings to keep room for (2 when not given).
- **What it writes:** on `area`, as `property` in px, the least height of the box the grid
  scrolls in (marked `data-hubble-sheet-scroll`) that shows the grid's headings (its `<thead>`,
  whatever it holds) and its first `rows` rows whole, at the zoom the grid is laid out at: from
  the top of what the box scrolls (its padding and the grid's own margin count) to the end of
  that row, with the box's edges and a scrollbar along its bottom that takes room. Among the
  rows, a lane header or a band counts as one, a row whose every cell is `aria-hidden` (a filler)
  is passed over, and a grid with fewer rows counts each missing one as Hubble's row height. It
  writes nothing while the grid is not drawn, so the fallback in your CSS holds until then. With
  no such box it is measured from the grid's top.
- **The area holds only the box.** The value is the box's height, not the area's: anything else
  of yours in the area, such as a strip or a filter line above the box, is not in it, and the box
  would be short by that much. Put such things outside the area, or add their height in your CSS
  (`calc(var(--work-area-room) + 30px)`).
- **When it measures:** by itself, before the next frame, when the grid's rows or headings
  change, a mark on the grid, a row or a cell changes (not the ones a grid changes as it is used,
  such as the selection and a cell's state), or anything in `area` is hidden or shown with the
  `hidden` attribute, inside the box above the grid too (not Hubble's own pieces over the grid);
  when the window is resized, in the same frame, which can bring a scrollbar along the box's
  bottom or take it away; when the box's size changes for another reason, in the next frame; and
  on `zoom(laid)`, which you call from the viewport's `onZoom` with the zoom the grid is laid
  out at (a pinch's picture does not count). Call `refresh()` after a change it cannot see, such
  as an element you add or remove outside the grid or a stylesheet of yours that hides rows or
  moves the grid in its box, and `dispose()` when the grid goes.
- **Grids shown one at a time** can share one area: only the grid that is drawn writes it.
- **Not for a virtualised grid** that stands spacer rows in for rows out of view: they would
  count as rows. Keep a least height of your own there.

## What not to write

- No CSS for cells, headings, row numbers, the selection, the editor or cell states. Your
  stylesheet for a sheet is column widths and where the grid sits.
- No text size, line height, row height or zoom of your own for the sheet, and no wrapper that
  scales it (a dense sheet asks for `data-hubble-sheet-rows="short"`): give your size to `setTextSize` or the toolbar's `sheet`. No 38 or 12 in your code:
  read `controls.metrics()`.
- No zoom buttons, zoom figure or zoom saving of your own, and no made-up pinch: pass `sheet` and
  `zoomControl` to `mountSpreadsheetViewport`, and call `zoomTo`, `zoomBy` or `reset`.
- No rule for `.hubble-spreadsheet-workbook-tools` or any other class of Hubble's.
- No editor element of your own, and no key handling for typing, Enter, Tab or Escape in the
  grid. A digit typed on a control of yours in a cell is `editCell(address, { text })`, and a
  token your button puts in is `insertText`: no text of yours written into the cell around them.
- No padding, height, colour or text for a lane's header cell or a band over columns: mark it
  `data-hubble-lane-header`.
- Nothing that finds Hubble's editors (`.hubble-spreadsheet-cell-editor`,
  `[data-hubble-cell-editor]`, a `focusin` that looks for them) and no made-up `F2` sent to the
  grid: use `onEditStart`, `onEditEnd`, `controls.editing()` and `controls.editCell()`.
- No "Try saving again" that sends a refused value round the editor: Enter, Enter does it.
- No dash typed into an empty cell, no "Mixed" typed into a cell, no spinner of your own.
- No size, colour, line height or vertical alignment for words in a cell, a note or a second
  line of your own: use the cell's text, `data-hubble-cell-note`, `data-hubble-cell-lines` or a
  tag (see [words in a cell](#words-in-a-cell-besides-its-value)).
- No Not sent fill, dot or tag of your own on a cell, however narrow: return `notSent` from
  `getCell`, and mark the grid `data-hubble-sheet-not-sent="tint"` for the tint with no tag. Hubble fits the tag to a cell too narrow for all of it and draws it over the row's
  tint, the selected row's too, which covers any fill of yours.
- No `tabindex` on anything inside the grid.
- No copy of Hubble's look for an older Hubble. The page requires [the page kit](page-kit.md).

## What `validate` checks for a sheet

| Code                        | Level   | It means                                                                                                                                                                                                                                                                                      |
| --------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kit-sheet-own-editor`      | error   | An editor of your own for a cell                                                                                                                                                                                                                                                              |
| `kit-sheet-editor-class`    | error   | Your page finds Hubble's editors by class or attribute: use `onEditStart`, `editing()`                                                                                                                                                                                                        |
| `kit-sheet-synthetic-key`   | error   | A made-up F2 `keydown` sent to open a cell: call `controls.editCell(address)`                                                                                                                                                                                                                 |
| `kit-sheet-not-marked`      | error   | A `<table>` or `role="grid"` with none of `data-hubble-sheet`, `data-hubble-table` or `data-hubble-own` on its own tag; or one your code makes or names (`createElement('table')`, `role = 'grid'`) and does not mark in that file (itself or by a helper) or find by its mark or a marked id |
| `kit-sheet-cell-look`       | error   | Your CSS draws a cell's look                                                                                                                                                                                                                                                                  |
| `kit-sheet-text-size`       | error   | Your CSS sets a font, line height, height, zoom or scale for the sheet, headings, lane headers or rows                                                                                                                                                                                        |
| `kit-sheet-own-lane-header` | warning | Your CSS sizes a heading to the lane header (`height: var(--hubble-lane-header-height)`): mark it `data-hubble-lane-header`                                                                                                                                                                   |
| `kit-sheet-scaled`          | error   | Your CSS or markup zooms an element (`zoom:`): Hubble draws the size and owns zoom                                                                                                                                                                                                            |
| `kit-sheet-scaled-code`     | error   | Your code zooms an element (`.style.zoom =`, `setProperty('zoom', …)`)                                                                                                                                                                                                                        |
| `kit-sheet-fixed-text`      | warning | Your page reads Hubble's 12px sheet text sizes: read `controls.metrics()`                                                                                                                                                                                                                     |
| `kit-sheet-tools-frame`     | warning | A rule for Hubble's `.hubble-spreadsheet-workbook-tools`                                                                                                                                                                                                                                      |
| `kit-sheet-not-sent-fill`   | warning | Your CSS gives a cell the Not sent fill: return `notSent` and leave the cell's fill alone                                                                                                                                                                                                     |
| `kit-sheet-own-choice-list` | warning | Your page opens a list of its own (`role` or `aria-haspopup` `listbox`): use `choices`, `kind: 'multi-choice'` or a menu                                                                                                                                                                      |
| `kit-sheet-empty-dash`      | warning | A dash typed into an empty cell                                                                                                                                                                                                                                                               |
| `kit-sheet-zoom-not-kept`   | warning | `mountSpreadsheetViewport` with no `sheet`: the sheet's zoom is not kept                                                                                                                                                                                                                      |
| `kit-sheet-own-zoom`        | warning | Zoom buttons of your own ("Zoom in", "Zoom out"): pass `zoomControl` and delete them                                                                                                                                                                                                          |
| `kit-sheet-zoom-in-footer`  | warning | A zoom slot marked `data-hubble-sheet-zoom` inside a footer strip: give it a place in the toolbar                                                                                                                                                                                             |
| `kit-sheet-synthetic-pinch` | error   | A made-up Control-wheel or gesture event: call the viewport's `zoomTo`, `zoomBy` or `reset`                                                                                                                                                                                                   |

To depart from Hubble's look on one of your own cells, such as a cell that pictures your
device's data, put `data-hubble-own="<reason>"` on that cell
(see [the page kit](page-kit.md)). The validator lists every one.
