# Lists, tables, progress and zoom on a page a module draws

These pieces belong to [the page kit](page-kit.md). The page marks its own elements and Hubble
draws them: row height, colours, hover, selected, focus ring and motion. The page's stylesheet
says only where a piece sits and how wide it is. Write no CSS for how a piece looks.

## Which one

| The rows are                                                            | Use      |
| ----------------------------------------------------------------------- | -------- |
| Things to pick, open or act on: inputs, devices, presets, sections      | A list   |
| Facts to read across columns: a log, saved presets with dates           | A table  |
| Values a person edits in place, selects in ranges, fills down or pastes | A sheet  |
| One measure of how far a job has got                                    | Progress |

A list row is pressed as a whole. A table row is read. If a cell is edited, it is a sheet, and the
[sheet page of the page kit](page-kit-sheet.md) covers it.

## List

Put `data-hubble-list` on the element that holds the rows and `data-hubble-list-row` on each row.
Give the list the role that is true: `listbox` with `option` rows when a row is chosen, `list` with
`listitem` rows when rows are only shown or are links and buttons, `tree` with `treeitem` rows when
rows open.

```html
<h2 id="inputs-title">Inputs</h2>
<div data-hubble-list role="listbox" aria-labelledby="inputs-title">
  <div
    data-hubble-list-row
    data-hubble-key="input-1"
    role="option"
    aria-selected="true"
  >
    <span data-hubble-list-number>1</span>
    <span data-hubble-list-label>Input 1</span>
    <span data-hubble-list-trail
      ><span data-hubble-list-note>to 3 outputs</span></span
    >
  </div>
  <div
    data-hubble-list-row
    data-hubble-key="input-2"
    role="option"
    aria-selected="false"
  >
    <span data-hubble-list-number>2</span>
    <span data-hubble-list-label>Input 2</span>
  </div>
</div>
```

Parts of a row, all optional, in this order:

| Mark                      | What it is                                                              |
| ------------------------- | ----------------------------------------------------------------------- |
| `data-hubble-swatch`      | The identity colour bar. See Swatch below                               |
| `data-hubble-list-number` | A number before the name, right-aligned in its own narrow column        |
| `data-hubble-list-label`  | The name. It takes the room there is and ends in an ellipsis            |
| `data-hubble-list-trail`  | The far edge of the row: a tag, a spinner, a note                       |
| `data-hubble-list-note`   | Quieter words or figures. With `data-tone="failure"` they say it failed |

`data-hubble-list-heading` is a small heading over a group of rows inside a list.

The list is as wide as the room you give it, never wider: a heading or row whose words do not fit
shortens them, the label with an ellipsis. A trail keeps its width, so keep a trail's words short
enough for the narrowest place the list is shown, such as a 320px side panel. Words of your own in
a heading shorten only if you let them (`min-width: 0`, `overflow: hidden`,
`text-overflow: ellipsis`).

A row may be a `div`, an `li`, a `button` or an `a`. A row that does something on a press is best a
`button`, or an `a` when it goes somewhere: the keyboard then presses it with no code of yours.

### States

Set the state on the row. Hubble draws it.

| State                 | Set                                                 | The operator sees                                     |
| --------------------- | --------------------------------------------------- | ----------------------------------------------------- |
| Chosen                | `aria-selected="true"`                              | The selected-row tint and stronger text               |
| The current place     | `aria-current="page"` (or `"true"`)                 | The same tint                                         |
| Cannot be used        | `aria-disabled="true"`, or `disabled` on a `button` | Quieter text, no hover tint                           |
| Working               | `aria-busy="true"`                                  | The row as it was, a spinner, a waiting pointer       |
| Failed                | A note with `data-tone="failure"` in the trail      | The row as it was, and the reason in red words        |
| Changed, not yet sent | The Not sent tag in the trail                       | The row as it was, and the tag                        |
| Last known            | `data-hubble-list="stale"` on the list              | Each row's own words faded; notes and tags stay       |
| Opens                 | `aria-expanded="true"` or `"false"` on the row      | The collapse box: a minus when open, a plus when shut |

- A row that cannot be used stays in the list and says why: put the reason in `aria-description`
  and, when the page kit's tooltip is used, in the tip as well. Never remove the row in place of
  disabling it, and never disable without a reason.
- A failed row keeps its name and its place. The red words say what failed ("Did not route"), not
  "Error".
- Rows under a row that opens go in a nested `data-hubble-list` with `role="group"`, straight after
  the row. Hide it with the `hidden` attribute when the row is shut. Hubble sets the nested rows in.

The page changes the ARIA state when something happens; Hubble redraws from it. Do not add a class
for selected or hover, and do not set colours from script. Set `aria-selected` in the handler of
the press or the key itself: Hubble draws the chosen row, and lets the one before it go, in that
frame. Only the hover tint eases.

### Keyboard

Call `attachPage` once, as [the page kit](page-kit.md) says. It gives each list one Tab stop and
moves between rows on Up, Down, Home and End, stopping at the ends; Space presses the row. Hubble
sets `tabindex` on the rows, so write none: Tab lands on the row in use (`aria-selected` or
`aria-current`), or where the operator last was. Give every row a `data-hubble-key` that stays
the same when the page redraws, so that focus returns to the same row.

- A tree is one Tab stop. Up and Down pass through the rows of every open group; the rows of a
  group that is `hidden` are skipped.
- A list with `role="list"` only shows its rows. The keys reach its rows that are a `button` or
  an `a`, and a row of words alone is never a Tab stop.
- A `button` row that is `disabled` is passed over. To keep a row reachable so that its reason
  can be read, use `aria-disabled="true"` instead.

Write no arrow-key handler of your own.

## Swatch

A module may have a colour of its own for a kind of thing: inputs one colour, outputs another.
That colour shows as a thin bar and nowhere else.

```html
<span data-hubble-swatch style="--hubble-swatch: var(--inputs-colour)"></span>
```

- Put it first in a list row, and first in the heading of the pane, the column or the sheet's lane
  the rows sit under. Nowhere else. In a lane header Hubble draws, it is the group's `swatch`
  ([a sheet](page-kit-sheet.md#lane-headers-and-bands)).
- Set the colour through `--hubble-swatch`, on the swatch or on an ancestor. Hubble fixes the bar's
  size and shape.
- One colour for a kind, never one for each row.
- Never use the colour for text, for a fill behind text, for a border or for a state. Colour on a
  Hubble page means state; the swatch is the one exception, and it never speaks alone: the heading
  beside it names the kind in words.
- The colour must reach 3:1 against a lane, a hovered row, a selected row and a table heading row.
  Measure it. A bar that fades into a selected row is no use.

## Table

Put `data-hubble-table` on a `<table>`. That is the only mark a plain table needs: Hubble draws the
heading row, the rows, hover and the selected row from the table's own elements.

```html
<table data-hubble-table aria-label="Presets">
  <thead>
    <tr>
      <th scope="col">Preset</th>
      <th scope="col" data-hubble-table-cell="number">Outputs</th>
      <th scope="col">Saved</th>
    </tr>
  </thead>
  <tbody>
    <tr aria-selected="true">
      <td>Show 59.94</td>
      <td data-hubble-table-cell="number">12</td>
      <td data-hubble-table-cell="secondary">Dec 9, 14:02</td>
    </tr>
  </tbody>
</table>
```

- Use real table elements: `thead`, `tbody`, `th scope="col"`. Name the table with `aria-label` or
  a caption.
- `data-hubble-table-cell="number"` right-aligns a column of figures; put it on the heading cell
  too. `data-hubble-table-cell="secondary"` is for a quieter column such as a time.
- Figures line up by themselves: every cell uses tabular numbers.
- `aria-selected="true"` on a `tr` draws the selected row. `aria-disabled="true"` on a `tr` quiets
  it.
- `data-hubble-table="stale"` fades the rows of a device that is offline.
- The heading row stays in view while the rows scroll, when the table is inside the element that
  scrolls.
- A swatch may be the first thing in a column heading.

An empty table keeps its heading row and has one row that says why it is empty and what to do
first:

```html
<tr data-hubble-table-empty>
  <td colspan="3">No presets saved on Device 1 yet</td>
</tr>
```

A table that grows, such as a log:

- Add a row by adding a `tr`. Do not rebuild the table: rebuilding moves the rows a person is
  reading and drops their place.
- Newest at the end, or newest at the top: either is fine. With the newest at the top, add the row
  at the top; when the reader has scrolled down, the rows on screen stay where they are.
- Do not scroll the pane from script when a row arrives.

A table is for reading. Its rows are not focusable. If each row is pressed, use a list. If cells are
edited, use a sheet.

## Progress

Put `data-hubble-progress` on a `<progress>` element. The element carries the role and the value.

```html
<span id="sending-label">Sending presets</span>
<progress
  data-hubble-progress
  aria-labelledby="sending-label"
  max="12"
  value="5"
></progress>
```

- Name it: `aria-labelledby` or `aria-label`, saying what is in progress.
- Leave `value` off while the amount is not known. Hubble then shows a part crossing the bar, and a
  still part when the operator has asked for reduced motion.
- `data-tone="failure"` turns the filled part red when the job stopped part-way. Say what failed in
  words beside it.
- The page sets the width; the height is Hubble's.
- Use it for a job with an end. A level that moves, such as audio, is `mountMeter`. A button that is
  working shows its own spinner.

## Zoom

Hubble owns Command-Plus, Command-Minus and Command-0 on every module page, in the main window and
in a module's own window, whether the page has a sheet or not. The keys zoom every Hubble page
together, and the level is remembered.

- Do not handle those keys. The page is never given them, so a handler for them is dead code.
- Do not offer a zoom of your own for the whole page, and do not store a page zoom level.
- Size things in CSS pixels and let them reflow. At 200% a page has half its width in CSS pixels;
  at 50% it has double.
- A sheet's own pinch zoom is the sheet's and is not affected.

## What not to write

- No CSS for a row's height, padding, colours, corners, hover, focus ring or transition, and none
  for a table's cells, a swatch's size or a progress bar's height. The validator fails a rule that
  sets look on a kit mark.
- No `:hover`, `:focus` or `.selected` rule for a row.
- No hand-made progress bar from `div`s, and no `role="progressbar"` written by hand.
- No `div`s laid out as a table. `data-hubble-table` goes on a `<table>` only.
- No second copy of these pieces for an older Hubble. A page that uses the page kit requires it.
- No `overscroll-behavior` for a list. A list that scrolls holds a pan at its end only in the
  ways it scrolls in now, and hands any other way on; Hubble reads the ways as rows come and go
  ([where a pan stops](page-kit.md#attachpage)).

If a piece truly cannot serve, the page kit's declared exception applies: `data-hubble-own` with
the reason, on that one element.
