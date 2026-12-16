# Spreadsheet controls in a custom layout

This is the reference for Hubble's typed spreadsheet controls API. For
package-owned controls, use the
[spreadsheet styling and implementation guide](spreadsheet-styling.md).
You can use the guide for your layout and mount individual API controls
where you want shared behavior.

Use `@hubble/module-sdk/spreadsheet-controls` (kit 1.8.0-dev.2 or newer)
inside a [package-owned custom page](custom-pages.md). Declare API 1, minimum
Hubble `2.0.18`, and these required host features:

```json
{
  "minimumVersion": "2.0.18",
  "requiredFeatures": [
    "module-pages-v1",
    "module-custom-pages-v1",
    "module-spreadsheet-controls-v1"
  ]
}
```

Also declare `module-workspace-instances-v1` if the package registers a workspace
instance, as the example does. Check the host's actual `describe` feature list:
older builds reporting the same version can predate this capability. The
versioned runtime comes from the host; the kit bundles only the loader and
types. It runs in the existing opaque frame with no new permissions or preload.
Copy and paste use the focused browser's user-initiated clipboard events.

## Attach to a layout

The module creates and styles its own DOM. Give the root an accessible name and
use grid, row, and gridcell semantics. Mark each cell with `data-hubble-row` and
`data-hubble-column` equal to its stable IDs. Return the visible rows and columns
in display order. The controls add selection styling and render the fill handle,
dropdown button and the actual Button Matrix choice editor. Keep cell elements
and the grid root mounted during feedback, or call `refresh()` after changing
the layout or values. Call `dispose()` when removing the grid.

```ts
import { mountSpreadsheetControls } from "@hubble/module-sdk/spreadsheet-controls";

const controls = await mountSpreadsheetControls({
  root: gridElement,
  getRows: () => visibleRowIds,
  getColumns: () => [
    { id: "route", label: "Route", fill: "copy" },
    { id: "name", label: "Name", fill: "series" },
  ],
  getCell(address) {
    // Return null for an unavailable cell: with cellStates, Hubble draws it read-only.
    // value is the stored string.
    return draftCell(address);
  },
  onEdit(batch) {
    updateVisibleDraft(batch.edits);
    enqueueModuleSave(batch);
  },
  onError(error) {
    showError(error.message);
  },
});
```

A choice cell supplies `choices` as an array of `{ value, label, group? }` or a
function `(query, signal) => options | Promise<options>`. Use stable unique
`value` IDs; display labels may be duplicated or renamed. The editor groups
choices and filters by label/group first, then by stored ID. The button,
Enter, F2, Option+Down, or typing into a selected cell opens it. Up/Down move
through results, Enter chooses, and Escape dismisses. The host aborts stale
queries and ignores their results. To replace a live provider while the editor
is open, expose a new provider function through the adapter and call `refresh()`.
Keep the function identity stable during unrelated feedback. The example
uses the scoped page command bridge as its provider; it checks cancellation
before returning a result.

## Selection, clipboard, and fill

Click or drag to select; Shift+click and Shift+arrows extend the rectangle.
`controls.select(anchor, end?)` focuses a range programmatically. Embedded text
inputs, buttons and other editing controls retain their own input behavior.
A row's own heading or number with `data-hubble-row-selects` naming a column
selects that row's cell in the column when pressed, with Shift and Command as
on the cell, and opens and presses nothing
([a row's heading that selects](page-kit-sheet.md#a-rows-heading-that-selects)).

- Copy produces rectangular plain text TSV with quoted tabs, newlines and
  quotes. Choice cells export their IDs. Paste preserves strings as supplied;
  the module can validate IDs without needing to query the live catalog.
  Paste starts at the anchor, or tiles the source when it fits the selected
  rectangle exactly. Unavailable source cells copy as empty TSV fields.
- Drag the selected range's bottom corner to preview and fill in one direction.
  Columns default to `copy`; `series` extends a consistent difference between
  seeds, including signed numbers, decimals, numbered names with padding, and
  IPv4 addresses with octet carry. With no consistent difference, the seed
  pattern repeats. Choice targets copy IDs, except whole-number IDs in a
  `series` column on a Hubble with `module-spreadsheet-choice-series-v1`, such
  as a router's source numbers: − and + count those, and a count that isn't one
  of the target's choices leaves that cell alone. An older Hubble copies them.
  A skipped target still counts toward the series distance. IPv4 values outside the address space are
  skipped. The seeds and filled cells remain selected after the drop, with the
  handle at the corner of the extended range.
- Paste and fill skip unavailable, read-only, out-of-grid and unchanged
  destinations. Edits retain their original coordinates and go to `onEdit` as
  one `{ source, edits: [{ rowId, columnId, value }] }` batch per gesture. An empty
  edit set produces no callback. Each interaction is bounded to 10,000 cells;
  the shared TSV codec limits text to 2 MiB.

Apply drafts synchronously, queue saves in order, reconcile only the batch
acknowledged, and show validation failures. The host does not write data,
convert values to domain types, send device commands, or roll back a failed
save for these custom controls. It keeps undo only for a grid that asks, as
[Undo kept by Hubble](#undo-kept-by-hubble) describes. Your backend can
validate the entire batch before writing or sending. Use a portable module document for saved workspace data.
For the full host Matrix surface with formulas, toolbar, workbook transfer and
history, compose a [native workbook](native-workbooks.md) alongside the page.

## Optional expandable column groups

Kit 1.8.0-dev.9 adds `mountSpreadsheetColumnGroup`. Require
`module-spreadsheet-column-groups-v1` and check the installed host's feature
list. Earlier hosts can supply cell controls without this optional header API.

Create an empty slot in your group header and give the control the group's full
field list, display order, expanded state, and fields to keep visible while
collapsed. Plain columns need no group control. The host supplies **+** and **−**,
the **Expand/Collapse** context command, and the **Shown when collapsed**
submenu with checkboxes and field reordering.

```ts
import {
  mountSpreadsheetColumnGroup,
  type SpreadsheetColumnGroup,
} from "@hubble/module-sdk/spreadsheet-controls";

let group: SpreadsheetColumnGroup = {
  id: "routing",
  label: "Routing",
  columns: [
    { id: "source", label: "Source" },
    { id: "destination", label: "Destination" },
    { id: "level", label: "Level" },
  ],
  expanded: false,
  collapsedColumnIds: ["source"],
};
const header = await mountSpreadsheetColumnGroup({
  root: groupHeaderSlot,
  getGroup: () => group,
  onChange(next) {
    group = next;
    const visible = group.columns.filter(
      (column) =>
        group.expanded || group.collapsedColumnIds.includes(column.id),
    );
    renderGroupColumns(visible);
    controls.refresh();
  },
});
```

Every group has a stable ID and unique fields. Require
`module-spreadsheet-column-visibility-v1` to allow an empty `collapsedColumnIds`.
Render a header-sized placeholder track/cell when no fields are shown so the
operator can still expand the section; placeholders have no editable address.
Older hosts require at least one collapsed field. The module renders and hides its own cells and returns their
visible order to the spreadsheet adapter. Update that layout synchronously.
Use `header.refresh()` for incoming module state and `header.dispose()` when
removing the slot. The module decides whether to keep layout state transient
or save it in a portable document with its validation and save queue.

**Folded, a group keeps the columns you name.** `collapsedColumnIds` is the
whole list kept while `expanded` is false, in any number and in the group's
order: a router's Sources lane keeps All and the levels ticked
(`['all', 'l2']`), not its first column. In a lane, the header's chip counts
the columns hidden (`+2 columns`), and a group that keeps every column has no
collapse box. Every change, the fold and the kept columns, reaches `onChange`
with the whole new group: save `expanded` and `collapsedColumnIds` from it, and
draw the group from them when the page opens.

**A Columns menu in the toolbar** chooses the kept columns from a button,
with Hubble's menu headed "Show when folded" (page kit,
[`mountColumnsMenu`](page-kit-overlays.md#columns-menu)):

```ts
import { mountColumnsMenu } from "@hubble/module-sdk/page-kit";

mountColumnsMenu({
  anchor: columnsButton, // <button data-hubble-button="quiet" data-hubble-key="columns">Columns</button>
  columns: () =>
    levels.map((level) => ({ id: level.id, label: levelName(level) })),
  kept: () => group.collapsedColumnIds,
  onChange(kept) {
    // All, which the menu does not offer, stays first: ['all', ...ticked levels].
    group = { ...group, collapsedColumnIds: kept };
    renderGroupColumns(visibleColumns(group));
    header.refresh();
    controls.refresh();
    save(group); // the page's own saved layout
  },
});
```

## Shared menus and row/column dragging

Kit 1.8.0-dev.11 adds `createSpreadsheetContextMenu` and
`mountSpreadsheetReorder`. Both require `module-spreadsheet-layout-v1`.
The host supplies the actual Matrix menu CSS and Radix menu behavior, including
submenus, keyboard navigation, disabled commands, separators, and danger items.
The module supplies labels and callbacks; the host adds no Copy, Select, or Move
Left/Right commands.

```ts
import {
  createSpreadsheetContextMenu,
  mountSpreadsheetReorder,
} from "@hubble/module-sdk/spreadsheet-controls";

const menu = await createSpreadsheetContextMenu({ root: gridElement });
menu.open({
  x: event.clientX,
  y: event.clientY,
  label: "Row",
  items: [
    { id: "insert", label: "Insert row above", icon: "add", run: insertRow },
    { separator: true },
    {
      id: "delete",
      label: "Delete row",
      icon: "delete",
      danger: true,
      run: deleteRow,
    },
  ],
});
const reorder = await mountSpreadsheetReorder({
  root: gridElement,
  getItems: () =>
    visibleRows.map((row) => ({
      id: row.id,
      label: row.label,
      axis: "row",
      handle: row.headerElement,
      elements: row.visibleCellElements,
    })),
  getSelectedRows: () => selectedWholeRowIds,
  onSelect(item, extend) {
    selectWholeRow(item.id, extend);
  },
  onMove(move) {
    applyVisibleMove(move);
    enqueueModuleSave(move);
  },
});
```

Hold a header for 300 ms to lift it; moving more than 8 px before that cancels.
The control reuses Matrix's hold threshold, column translation, neighbor
animation calculations, lift styling and insertion guides. DOM snapshots keep
the module's live inputs mounted. A column or group moves horizontally; selected
whole rows move vertically in their original order. Escape cancels. With a
header focused, Option/Alt+Shift+Left/Right moves a column, and Up/Down moves a row.
Scrolling, resizing or changed layout geometry cancels a gesture. Value-only
feedback refreshes keep the active drag intact.

For columns, return `axis: "column"`. Use `scope` to constrain peers (for example,
top-level columns versus fields inside one group). A group is one item whose
`elements` contain its visible headers and cells. IDs must be unique within each
axis and scope. Hidden elements are excluded from previews and drop targets.
Interactive buttons inside headers, including +/−, retain their own behavior.

One completed move calls `onMove({ axis, scope?, ids, beforeId })`. A null
`beforeId` means the end. No-op and cancelled drags emit nothing. This callback
does not save, validate, delete, or send device commands. Apply it immediately;
use stable IDs and expected row order in the module's ordered save queue.
On failure, roll back dependent moves while preserving unrelated cell edits.
The workbook session below demonstrates this with held-save tests.

After DOM/layout changes call `reorder.refresh()` and `controls.refresh()`.
Call `menu.dispose()` and `reorder.dispose()` when removing the custom view.
The APIs run inside the existing sandbox and require no extra frame permissions.
Persistent row order belongs in the portable document; custom view-only column
order may stay transient when it must not change the separate native workbook.

## Extended editing and resize handles

Kit 1.8.0-dev.12 adds `module-spreadsheet-extended-editing-v1`. Require this
feature for the following controls. Set `extendedEditing: true` on the grid
adapter to enable clear and separate selections.

- Delete and Backspace clear all selected editable cells in one `clear` batch.
  A menu command can call `controls.clear()` for the same behavior. Each cell
  gets an empty value, also one that is already empty, so the module can discard
  a rejected draft. See [a blank cell](#a-blank-cell) for what to do with it.
- Hold Command on Mac or Ctrl elsewhere while clicking or dragging to add
  another selection. Copy writes quoted TSV with blank gaps and a Hubble
  clipboard format that preserves which cells were selected. With that format,
  paste at a cell keeps the copied offsets and skips the gaps. When pasting into
  a separate selection, one value broadcasts or an equal number of values maps
  in row-major order. Other counts are rejected. Plain TSV is the interchange
  format for apps that discard the Hubble format. Fill requires one rectangle.
- Return `kind: "boolean"` with canonical `TRUE` or `FALSE` values and provide
  an empty `data-hubble-boolean` slot inside the cell. The runtime supplies the
  styled checkbox and its accessible checked state. Click it or press Space on
  the selected cell to emit one `toggle` edit. Read-only checkboxes are disabled.
  Persist native booleans in the module document and translate the clipboard
  wire values at the adapter boundary.

Use `mountSpreadsheetResize({ root, viewport, getItems, onResize })` for the
Matrix column-edge handles, row gutter edges, and resize guide. Each visible
item supplies `id`, `label`, `axis`, `header`, `size`, `min`, and `max`.
Sizes are pixels. Drag an edge or focus it and use the corresponding arrow keys.
The callback receives the item and final size once per completed drag. Escape
cancels. Call `refresh()` after layout changes and `dispose()` on removal.

Give each column its own width and let the scroll viewport contain a wider
table. Expanding a group adds width to the grid, preserving earlier column
positions and widths. The example styles its viewport's native scrollbar
with a thin thumb and the dark grid palette. Patch Sheet's custom column widths and row heights are
view state for the current page. Its native workbook has separate saved layout.

### A blank cell

Take the empty value and save it: Delete leaves a cell blank, and a blank is not a wrong
value ([names and wording](naming.md#delete-leaves-a-cell-blank)). No feature is needed
for it. What `getCell` returns for a blank cell says how it is drawn:

```ts
getCell({ rowId, columnId }) {
  const row = rows.get(rowId);
  const refused = drafts.get(`${rowId}/${columnId}`);
  // A value typed wrong: kept as typed, with why it was refused.
  if (refused) return { value: refused.value, invalid: refused.reason };
  // Saved blank, and the row cannot work without it: still blank, with what the blank costs.
  if (columnId === "output" && row.output === null)
    return { value: "", invalid: "Output is not set, so this camera is not routed" };
  // Saved blank, and nothing depends on it.
  if (columnId === "name") return { value: row.name, blank: true };
  return { value: String(row[columnId] ?? "") };
}
```

- Keep a blank apart in what you save, as `null`, and never as `0` or the default. The
  backend leaves undone what needs the cell, and only that.
- `invalid` on a blank cell is the failure outline and the reason, as on a refused value.
  The edit was not refused: the camera holds the blank, and Undo puts back what was there.
- An emptied editor, a pasted blank and a Cut send the same empty value. Treat them alike.

## Undo kept by Hubble

A grid with no undo of its own can ask Hubble to keep it. Require
`module-spreadsheet-history-v1` and pass `history: true` to
`mountSpreadsheetControls`; on a host without the feature the mount throws.
With `history` set, `onHistory` is not called, so don't pass both.

```ts
const controls = await mountSpreadsheetControls({
  root: gridElement,
  history: true, // Or { limit: 50 }. The default is 200 steps.
  onHistoryChange: (state) => showUndoRedo(state),
  getRows,
  getColumns,
  getCell,
  onEdit(batch) {
    applyDraft(batch.edits); // Sources "undo" and "redo" too.
    enqueueSave(batch).catch(() => {
      rollBack(batch);
      controls.history?.forget(batch);
    });
  },
});
```

- Each paste, fill, clear, cut, choice, toggle and colour change is one step.
  Hubble reads the cells with `getCell` just before it calls `onEdit`, so apply
  the edit inside `onEdit`, not before it.
- Command+Z and Shift+Command+Z (Ctrl+Z and Ctrl+Y elsewhere) and HubDash's
  Edit menu reach the grid while it has the keyboard. Hubble calls `onEdit`
  with source `undo` or `redo` and the cells to write, then selects them, as
  one range when they fill one, and scrolls to them. Treat those batches like
  any other edit: show them at once, validate, save in order.
- Cells that have gone, are read-only or already hold the step's values are
  left out. A step with nothing left is passed over, so one press reaches the
  newest step that still changes something.
- A cell that changed since the grid's step, in another window or by the
  module, is left as it is, and Hubble says so: it calls
  `onHistoryLeft(cells, direction)`, or reports it through `onError`
  (`Source was changed since, so Undo left it as it is`). It compares with
  what the cell showed once the module had applied the step, so a value the
  module tidied, such as a trimmed name or an address given its mask, is no
  change. A step left whole goes, and that press does nothing more. Hubble
  knows only what this window has seen: a page open in several windows also
  checks when it saves, so a save from another window it hasn't read yet is
  not overwritten.
- Edits the module makes itself, such as typed text, join the history when you
  call `controls.history.record(edits)` **just before** applying them, while
  `getCell` still returns the old values. It returns a token for `forget`.
- Changes that are not cell edits, such as adding or removing a unit, a row or
  a sheet, join the same history through `controls.history.recordChange`, as
  below. Hubble calls `undo(attempt)` or `redo(attempt)` in turn with the cell
  steps around them; the module applies the change at once and saves it like
  any other. Keep what a removed unit held and where it was, so it comes back
  whole, in its place.
- When a save fails, roll the change back and call
  `controls.history.forget(...)` with the batch `onEdit` received or the token
  from `record` or `recordChange`. The step goes, so Undo never brings back a
  value that never held. For a refused `undo` or `redo` batch, or the
  `attempt` a change's `undo` or `redo` was given, the step goes back where it
  was, ready to try again.
- For Undo and Redo buttons, mount the toolbar's history section with
  `getHistory: () => controls.history.state()` and
  `onHistory: (direction) => controls.history[direction]()`, and call the
  toolbar's `refresh()` from `onHistoryChange`.
- With the search field on Rows, call `search.reveal(address)` for the cells of
  an `undo` or `redo` batch, so a row the search hides comes back.
- Hubble remembers cell values itself, and anything else only through
  `recordChange`. Layout and view changes, such as column widths, are not
  steps. The history lasts until the grid is disposed, and
  `controls.history.clear()` empties it, for example after the page loads a
  different document.

```ts
// Removing a unit, undoable with the cell edits around it.
function removeUnit(unit) {
  const index = units.indexOf(unit);
  applyRemove(unit);
  const token = controls.history.recordChange({
    undo(attempt) {
      applyInsert(unit, index); // Back where it was, with everything it held.
      saveUnits().catch(() => {
        applyRemove(unit);
        controls.history.forget(attempt);
      });
    },
    redo(attempt) {
      applyRemove(unit);
      saveUnits().catch(() => {
        applyInsert(unit, index);
        controls.history.forget(attempt);
      });
    },
  });
  saveUnits().catch(() => {
    applyInsert(unit, index);
    controls.history.forget(token);
  });
}
```

## Cell states drawn by Hubble

With `module-spreadsheet-cell-states-v1`, a grid mounted with `cellStates: true` has Hubble
draw each cell's state as [the design of a module page](design.md) says. The page says the
state through `getCell` and writes no CSS for it.

```ts
const controls = await mountSpreadsheetControls({
  root: table,
  cellStates: true,
  getCell({ rowId, columnId }) {
    const cell = plan.cell(rowId, columnId);
    return {
      value: cell.value,
      readOnly: cell.locked,
      // A change the unit does not have yet. Name the unit only when it is the reason.
      ...(cell.waiting
        ? { notSent: unit.offline ? { waitingFor: unit.name } : true }
        : {}),
      // The last known value of a unit that is offline.
      ...(unit.offline ? { stale: { reason: `${unit.name} is offline` } } : {}),
      ...(cell.refused ? { invalid: cell.refused } : {}),
    };
  },
  // ...
});
```

| Field        | What Hubble draws                                                                                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `readOnly`   | Read-only text colour, no caret and no fill pill. Selected, a thin grey outline in place of the blue one                                                                                                                                                                                                                  |
| `identifies` | A read-only cell that names its row (a device, a setting) keeps bright text                                                                                                                                                                                                                                               |
| `notSent`    | The value with a **Not sent** tag, fitted to a narrow cell. With `{ waitingFor }` the tag says **Pending** and the cell's description names who, for a screen reader; the pointer gets no bubble for it. On a sheet marked `data-hubble-sheet-not-sent="tint"`, the words in the Not sent yellow on its tint, with no tag |
| `stale`      | The value, and anything the page drew in the cell, at 60%. `{ reason }` is what the pointer is told                                                                                                                                                                                                                       |
| `attention`  | The warning colour on the cell's left edge. The text is the reason                                                                                                                                                                                                                                                        |
| `invalid`    | The failure colour around the cell. The typed value stays; the text is the reason                                                                                                                                                                                                                                         |
| `status`     | A 6 px dot in the tone's colour before the word. The cell is read-only whatever `readOnly` says                                                                                                                                                                                                                           |

- **Call `controls.refresh()` after every draw.** Hubble reads each cell on screen then and
  writes only what changed. It does not watch your data. `refresh()` writes the cells' states
  and the selection's marks at once and reads no layout: what Hubble draws over the cells (the
  arrow, the fill pill, the editor) is placed in the coming frame, once for every grid on the
  page, before it is drawn. A page that redraws on every report from its devices may call it each
  time, once after the report's drawing: each call still asks you for every cell on screen
  (`getCell`), so not once a cell. Draw only what changed: a cell written again on every report, even with the same markup,
  is restyled and laid out again each time. Compare with what you last wrote, not with the cell's
  `innerHTML`, which the browser writes its own way (`<span data-hubble-cell-empty></span>` reads
  back as `<span data-hubble-cell-empty=""></span>`, so the two never match).
- **The reason is the cell's `title`.** Hubble writes it when the cell has no `title` of its own,
  and takes it away with the state. A `title` the page sets always wins. It is also the cell's
  description, so the keyboard's cell is heard with it. `notSent`, with `{ waitingFor }` too, and
  `sending` are the description only, with no `title`: the cell already shows them, and the browser
  would show a title as a second bubble beside your hint. On a sheet you marked,
  the reason of an `invalid`, `attention` or `disabledReason` cell also shows under the cell the
  keyboard is on, the reason alone; no other hint does
  ([hints in a sheet](page-kit-sheet.md#hints-in-a-sheet)). A cell that holds
  [two lines](page-kit-sheet.md#words-in-a-cell-besides-its-value) gets no `title`: its reason
  is in Hubble's hint, before your own hint and its note, so the pointer sees one tip (Not sent
  and sending are not said there: its tag and its spinner say them).
- **A status cell** may be left empty: Hubble then writes `status.text` after the dot. Write
  the word yourself when the cell holds more than the word.
- **A cell `getCell` returns null for is unavailable.** Nothing in it can be changed, so Hubble
  draws it as a `readOnly` cell: the read-only text colour, and on the plane in a hovered row.
  Write the words that say why in the cell yourself, such as "Unavailable for this camera".
- **Paste, fill, clear, Undo and Redo pass over** read-only and status cells.
- **On a sheet you marked, Hubble's look wins.** Mark the grid as
  [the page kit's sheet](page-kit-sheet.md) says and take out every rule of your own that
  drew a cell or a state. On a grid without the mark the colours have no weight of their
  own, so a colour your stylesheet gives a cell still wins there.

### More a cell can say, on a marked sheet

A grid marked for [the page kit's sheet](page-kit-sheet.md) and mounted with `cellStates: true`
also draws these `getCell` fields. That page says when to use each one.

| Field            | What Hubble draws                                                                                                                                                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sending`        | The value at full strength with a spinner at the cell's right, in place of the Not sent tag                                                                                                                                                                                             |
| `mixed`          | "Mixed" in quieter text, when `value` and the cell are left empty                                                                                                                                                                                                                       |
| `inherited`      | The value in quieter text. `{ from }` is what the pointer is told                                                                                                                                                                                                                       |
| `disabledReason` | Disabled text; the words are the reason. The cell is read-only whatever `readOnly` says                                                                                                                                                                                                 |
| `blank`          | Nothing where an empty cell shows the dash, and no "Empty" heard. Leave `value` empty ([states a cell can say](page-kit-sheet.md#states-a-cell-can-say))                                                                                                                                |
| `kind`           | `segmented`, `switch` or `button`: a control Hubble draws in the cell's `data-hubble-cell-control` slot. `multi-choice`: several of `choices` at once, their names in that slot, picked in Hubble's list ([several choices in one cell](page-kit-sheet.md#several-choices-in-one-cell)) |

These options and methods go with them:

| Option or method       | What it does                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cellEditor`           | Hubble makes and owns the editor of a text cell. What is typed reaches `onEdit` as one edit with `source: 'text'`                                                                                                                                                                                                                                                                         |
| `onEditStart(start)`   | An editor opened: `{ address, by, was, text }`; `by` is `text`, `choices`, `multi-choice` or `color`, `was` what the cell held                                                                                                                                                                                                                                                            |
| `onEditEnd(end)`       | It closed: `{ address, by, was, text, how, reported }`, `how` is `commit`, `cancel` or `gone`; after `onEdit` when `reported`                                                                                                                                                                                                                                                             |
| `controls.editCell(a)` | Opens a cell as F2 does (its choice list or colour editor, else the text editor), for a row menu's "Edit cell". Returns whether it opened; false for a row the page has not drawn                                                                                                                                                                                                         |
| `controls.editing()`   | `{ rowId, columnId, by }` for the cell an editor is open on, or `undefined`                                                                                                                                                                                                                                                                                                               |
| `controls.selection()` | `{ active, rows, cells }`: what is selected, from `getRows` and `getColumns`, drawn or not ([reading the selection](page-kit-sheet.md#reading-the-selection))                                                                                                                                                                                                                             |
| `invalid` on a cell    | Also a refused value: when the editor opens on it, Enter or Tab reports it again unchanged while the cell still shows it refused, so Enter, Enter sends it again                                                                                                                                                                                                                          |
| `onCellAction`         | Called with the cell's address when a `button` cell is pressed, by pointer or with Enter or Space, and when a crosspoint cell (`data-hubble-crosspoint`) is pressed. A Shift-press on a crosspoint also passes `{ range: true }`, after selecting the range; a page that reads only the address takes it for a plain press ([a crosspoint column](page-kit-sheet.md#a-crosspoint-column)) |

The editor's element and class are not a contract: see
[typing in a cell](page-kit-sheet.md#typing-in-a-cell).

`getFrozen` items of `mountSpreadsheetViewport` take `edge: true` for the last frozen column,
which casts the sheet's one shadow. On a marked sheet Hubble keeps the active cell clear of
the cells marked `data-hubble-frozen` and `data-hubble-pinned`: the keys scroll it out from under
them, and its dropdown arrow, the fill pill, its list, the editor and its outline are drawn only
past them ([what the operator gets](page-kit-sheet.md#what-the-operator-gets)). A cell marked
`data-hubble-frozen` with no `--hubble-frozen-left` stays at the left edge.

## Lanes drawn by Hubble

With `module-spreadsheet-lanes-v1`, Hubble draws a grid as lanes: planes on bare sheet, a
gap before each lane that stands apart, a header with a status and a switch, a footer, and
headings across the grid. [The design of a module page](design.md) says when to use them.
The page marks its own elements; Hubble draws from the marks.

```ts
table.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, "");
```

Only a grid that carries `data-hubble-lanes` is drawn this way. A page that requires
[the page kit](page-kit.md) sets it without asking: every Hubble that has the kit draws lanes,
and the page keeps no second look for one that does not.

**A lane is a column group.** Say it with the group you already hand
`mountSpreadsheetColumnGroup`:

```ts
await mountSpreadsheetColumnGroup({
  root: headerSlot, // an empty element in the lane's header cell
  footer: footerSlot, // an empty element in the lane's footer cell
  getGroup: () => ({
    id: "hdr",
    label: "HDR",
    subLabel: "Transform and range",
    columns,
    expanded,
    collapsedColumnIds,
    separate: true, // stands apart, with a gap before it
    status: offline
      ? { tone: "attention", text: `${offline} unit offline` }
      : { tone: "healthy" },
    footer: {
      text: `${waiting} changes not sent`,
      warning: `1 waiting for ${unit.name}`,
    },
    toggle: { checked: sends, label: "Send changes to the units" },
  }),
  onChange(next) {
    // Collapse, the columns kept when collapsed, and the switch all arrive here.
    if (next.toggle) setSends(next.toggle.checked);
  },
});
```

| Field      | What Hubble draws                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------- |
| `separate` | Nothing by itself: it tells you to put a gap cell before the group, and to mark its edges       |
| `subLabel` | A quiet line after the name                                                                     |
| `status`   | The header dot, and its `text` beside the name. `text` is required unless the tone is `healthy` |
| `swatch`   | The lane's identity colour, a 3px bar right before the name (a CSS colour of yours)             |
| `footer`   | The strip under the lane: `text` in field-name grey, `warning` in the warning colour            |
| `toggle`   | An on/off switch alone at the far right. A press calls `onChange` with `checked` flipped        |
| `empty`    | The lane shows none of its columns (`module-spreadsheet-empty-lanes-v1`): its header alone      |

`toggle.text` (`module-spreadsheet-lane-switch-text-v1`) is a word drawn right before the switch,
and part of it. Give one when the switch is not the lane's own on/off, such as FS-HDR's
`{ checked, label: "Master row for HDR", text: "Master" }`: a bare switch beside a lane's name
reads as that lane on or off. An older Hubble ignores it and draws the switch alone.

Hubble draws the header in one order: collapse box, dot, name, sub-label, state words, the
`+N columns` chip while collapsed, then space, then the switch. A group whose
`collapsedColumnIds` holds every column has nothing to hide, so it gets no collapse box.

**A lane that shows no column is its header alone** (`module-spreadsheet-empty-lanes-v1`).
That is a lane collapsed with no column kept, or one whose every column the operator hid,
which only the page knows: say it with `empty: true`. Hubble draws such a header on two
lines, the collapse box, dot, name, state words and `+N` on the first and the switch under
the name on the second, and leaves out the sub-label and the chip's word. Keep one empty
column under the header so the table stays aligned. Mark its heading and body cells with
`spreadsheetLaneCell({ column: 0, columns: 1 })` and `aria-hidden="true"`. For a joined group
include `joined` and `joinedAfter` as below. Leave the cells empty, without a sheet address,
text or controls. Hubble draws bare sheet there, including on selected rows, and rounds the
header's exposed bottom corners. Give the track the header's width:

```ts
// openWidth: the lane's width with its columns shown, in the grid's pixels
const width = header.emptyWidth?.(openWidth) || Math.min(ownWidth, openWidth);
placeholderTrack.style.width = `${width}px`;
```

**A minimized lane is never wider than the lane open**
(`module-spreadsheet-empty-lane-open-width-v1`). Pass `emptyWidth` the sum of the widths of the
columns the lane's + would show. Where the header's words need more than that, Hubble drops the
state words and then cuts the name short, and answers the open width; the collapse box, `+N`
and the switch stay whole, so a lane open narrower than those answers their width. Leave it out
for a lane that opens to nothing, such as one whose columns are all hidden by hand. An older
Hubble ignores the argument and answers the header's words, so a lane of one narrow column is
wider minimized than open there. Size a row by the sheet's row height, never by what a lane's
cells hold: a row must be as high with a lane minimized as with it open.

Call `emptyWidth()` while laying the grid out, once the header cell is in the grid. It draws
the header from `getGroup()` first, answers in the grid's own pixels at any zoom, includes the
padding of the cell that holds the header, and answers 0 for a lane that shows columns. A
Hubble without the feature has no `emptyWidth`, so keep a width of your own for it. Do not
size an empty lane from its label: every module's empty lane is then the same, and no wider
than its header. The lane's footer gets the same width, so its words are cut short there.

**Mark the cells.** `spreadsheetLaneCell` writes the words for `data-hubble-lane`:

```ts
// Every cell of a lane: header cell, column names, body cells and footer cell.
cell.setAttribute(
  SPREADSHEET_LANE_ATTRIBUTES.cell,
  spreadsheetLaneCell({
    column: index, // within its group
    columns: count, // a header or footer cell that spans the group is 0 of 1
    top: isHeaderCell,
    bottom: isFooterCell,
    joined: !group.separate, // joined to the group before it: a divider, no gap
    joinedAfter: nextGroupIsJoined, // so this group's right edge stays square
  }),
);
```

| Mark                       | Where                                                         | What Hubble draws                                  |
| -------------------------- | ------------------------------------------------------------- | -------------------------------------------------- |
| `data-hubble-lanes`        | The grid                                                      | Bare sheet behind the lanes, and the rules below   |
| `data-hubble-lane="…"`     | Every cell of a lane                                          | The plane, no grid lines, rounded outer corners    |
| `data-hubble-lane-gap`     | An empty cell before a lane that stands apart, in every row   | 12 px of bare sheet. A range's tint runs across it |
| `data-hubble-lane-heading` | A cell across the grid, holding `mountSpreadsheetLaneHeading` | Bare sheet, with a dot, a name and words           |
| `data-hubble-lane-header`  | The lane's header cell, or a band over a group of its columns | On a kit sheet: a lane header high, on the plane   |

- **The header cell is Hubble's to size.** On a sheet Hubble draws (`data-hubble-sheet`), mark
  the cell that holds the header's slot `data-hubble-lane-header` too, and write no padding or
  height for it: Hubble draws it 38px at every text size with no room around its header. A band
  of words over a group of columns takes the same mark (see
  [the page kit's sheet](page-kit-sheet.md#lane-headers-and-bands)).
- **The gap is a column of your grid.** Give it a track 12 px wide (`--hubble-lane-gap`) and
  an empty cell in every row, header and footer rows too. It has no `data-hubble-column`, so
  it is never selected.
- **A heading for the rows under it**, such as one unit of several, is a row with one cell
  across the grid. Mount `mountSpreadsheetLaneHeading({ root, getHeading })` in it;
  `getHeading` returns `{ label, subLabel, status }`. Its dot follows the same rule: say the
  state in words unless it is healthy.
- **Rows.** Hubble tints the row under the pointer, the selected row and a selected range.
  It finds a row as a `tr` or an element with `role="row"`. Every lane cell of a row takes the
  row's tint, a cell of your own in the lane too (`data-hubble-lane` and no row or column, such
  as a button beside a name), and a range between two selected cells runs across it as across a
  gap. Under the pointer a read-only cell (a `readOnly` cell, a status, a cell with a
  `disabledReason`, a cell `getCell` returns null for, on a grid mounted with `cellStates`) stays
  on the lane's plane, as the Button Matrix lifts only the cells of a hovered row that can be
  edited, and so does a cell of your own that is a heading (`data-hubble-column-heading`), heads
  its row (`role="rowheader"`), is marked `data-hubble-cell-read-only`,
  `data-hubble-cell-disabled` or `aria-readonly="true"`, or is an empty placeholder hidden with
  `aria-hidden="true"`; any other cell of your own lifts, as one that holds a control should. The
  selected row's tint and a range's still cover them. A row with no cell of the sheet in it
  (headers, headings, footers) takes none.
- **Selection.** In a lane the selected cell has the blue outline, and the three fill
  handles are one pill on the selection's bottom edge: count down, copy, count up. The pill
  rests small, about 32 by 12 px, and grows to 50 by 18 px over 120 ms when the pointer comes
  within 6 px of it.
- **Opening and closing a lane.** Hubble slides what is to the right of the lane to where it
  now is, cells with their headers and footers as one piece, in 140 ms. The page does nothing
  for it: hide or show the lane's columns in one step when `onChange` arrives, as before.
  Redraw inside `onChange` or within a few frames of it, because Hubble holds a picture of
  the grid that long. It slides only when the lane's columns are all that moved. A grid that
  shares its width out again among every column changes in one step, and so does any grid
  for an operator who asked for reduced motion. The picture is of the element the grid
  scrolls in and lies over the page while it moves, so anything the page floats over its
  grid, such as an empty-state card, is not seen for those 140 ms: put such a thing inside
  the element that scrolls. Hubble finds that element from the lane's header, as the nearest
  box around it that does not show what overflows it sideways, and cuts the picture to the
  grid's rows, so your toolbar above the grid does not move with a lane wherever you wrote
  `data-hubble-lanes`.
- **These rules are important.** A page's stylesheet from before lanes may be heavier than
  Hubble's, so what makes a lane a lane (the plane, the gap, no grid lines, the row tints,
  the selection outline) is marked `!important`. Text colour, padding and sizes stay yours.
- **Use a table with `border-collapse: separate`**, or a grid of elements. Corners cannot be
  rounded on collapsed borders.
- **The lane that names the row** (Device, Camera, Setting) is the first group. Give it a
  header too, and keep its columns frozen as before.
- **Require the page kit, not this feature.** `module-page-kit-v1` is the one requirement for
  everything Hubble draws on the page, lanes included. Keep no earlier look for a Hubble
  without it.

## Workbook tools for custom layouts

Kit 1.8.0-dev.16 adds `mountSpreadsheetColumnEditor`. Require
`module-spreadsheet-column-editor-v1` to mount the shared Matrix **Columns**
button in a module-chosen slot. The module supplies an ordered list through
`getItems`. Include every field the operator may restore, even when
`visible` is false. A group supplies its own `id`, `label`, and ordered
`fields` with stable IDs. The menu stays open after a visibility change and
includes a search field for section and column labels. With
`module-spreadsheet-column-visibility-v1`, a group may also declare `visible`;
its checkbox calls `onVisibilityChange` with the group ID. Hiding a group must
preserve its field choices, collapsed fields and order for restoration.
Handle `onVisibilityChange` immediately and call `refresh()` with the updated
items. Provide `onMove(id, beforeId)` for drag and arrow reordering within
each sibling list. A null destination means the end of that list.
If a toggle hides the active cell, `select(next, undefined, { focus: false })`
lets the grid update its selection without closing the picker. Save layout
through the module's existing preferences. This button can mount by itself.

Require `module-spreadsheet-column-paint-v1` and provide
`onVisibilityChanges(changes)` to opt in to drag painting. Starting on a checked
field previews hiding the range; starting on an unchecked field previews showing
it. Release submits one batch, suitable for one optimistic save and undo step.
Escape cancels without a callback. The list scrolls near its edges. Field drags
affect fields, section drags affect sections, and reorder grips remain separate.
Apply the batch against the current layout synchronously before saving, preserve
unrelated preferences and refresh the editor after receipts or rollback.

### Column sections

Require `module-spreadsheet-column-sections-v1` to give the Columns editor the
same sections as the Button Matrix. A group item adds `expanded`, and each of
its fields adds `shownWhenCollapsed`. Each field's `visible` is then its
**Show** tick alone: collapsing never changes it. The editor lists every
column, including those a collapsed section tucks away, with a word for where
it is now (Showing, Collapsed or Hidden). Big sections fold in the list, and
each section's row has an Expanded / Collapsed word and a tick-all for Show and
for **When collapsed**. Provide `onExpandedChange(groupId, expanded)` and
`onShownWhenCollapsedChanges(changes)`; a tick-all arrives as one batch.
A section's Show tick-all uses `onVisibilityChanges` when provided.

Draw exactly what `spreadsheetColumnsOnScreen(items)` returns:
`visible && (expanded || shownWhenCollapsed)`. Don't add a section-wide
`visible` to a column-sections group; a section with no Show ticks is hidden.
Older hosts ignore the new fields and show the plain editor, so keep the
module's own collapsed-field header until it requires this feature.

### Clear all columns

Require `module-spreadsheet-column-clear-v1` (check
`spreadsheetColumnClearSupported()`) and pass `onClearAll()` to the Columns
editor. Hubble draws **Clear all…** in the menu's top row, asks before anything
changes, then calls `onClearAll()` to hide every column in the list. Return a
function that puts them back as they were. Hubble's toast offers it as **Undo**
for five seconds, and ⌘Z anywhere on the page outside typed text runs it while
the toast shows. Keep the clear in the page's own undo too, so ⌘Z in the grid
reaches it after the toast has gone. Don't list a "Clear all" row of your own
on a Hubble that has this; an older one needs that row, with `confirm()` first.

### Commands of your own

Require `module-spreadsheet-column-actions-v1` (check
`spreadsheetColumnActionsSupported()` first) to put commands of the page's own
in the Columns menu's top row, before Clear all: a command for the whole list,
such as one that gives every section the columns of one. Return up to four from
`getActions`, each with its own `id` and a `label` of up to 32 characters,
`disabled` when it has nothing to do, and a `title` saying what it does.
Choosing one calls `onAction(id)` and leaves the menu open, redrawn from
`getItems` and `getActions`, so the ticks show what changed. Apply the change
synchronously, as one undo step. An older Hubble draws no such row, so keep the
command elsewhere on the page for it.

### Search field

Require `module-spreadsheet-search-v1` to mount the Button Matrix's search field
in a module-chosen slot with `mountSpreadsheetSearch`. It is one field with
three choices. **Find** marks the cells whose text has every typed word and
steps through them; **Rows** keeps only the rows holding one; **Columns** keeps
only the columns whose names have every word, and a section's name keeps all
its columns. Hubble searches, counts, and marks matching cells with
`data-hubble-search="match"` or `"current"`. The page hides rows and columns and
selects.

- `getItems` is the Columns menu's list. `onColumns(found)` receives the query,
  `fieldIds` and `groupIds`, or null to show every column. Keep the columns that
  name each row, show matching columns inside collapsed sections, and leave
  columns whose **Show** tick is off hidden.
- `grid`, `getRows`, `getColumns` and `getText` let Find and Rows read cells.
  `getColumns` lists the columns the page shows with no search. Cells carry
  `data-hubble-row` and `data-hubble-column`; supply `getCellAttributes` when a
  flipped layout swaps them.
- `onRows(rowIds)` receives the rows to show in display order, an empty list
  when nothing matched, or null for every row. Rows are worked out as the
  operator types, not when data changes, so an edited row stays on screen.
  `getRowGroup` keeps rows together.
- `onSelect` stands on the current match. `onFocusGrid` hands the keyboard back
  on Return in Columns, and on Escape, which also clears the words.
- `mode` picks the starting choice. The field keeps the operator's choice while
  the page is open. Nothing about a search is saved, exported or sent.
- Call `refresh()` after the data or the column list changes, and
  `reveal(address)` when Undo changes a row that Rows hides.

`mountSpreadsheetSearch` throws on a host without the feature. Fall back to
`mountSpreadsheetColumnSearch` (`module-spreadsheet-column-search-v1`), the
earlier field that only searches column names, or leave the slot empty.

Require `module-spreadsheet-text-size-v1` to mount only the Matrix text-size
section with `mountSpreadsheetToolbar({ root, textSize: { get, onChange } })`.
The shared − / + buttons use the native 9–24 range and preserve editor focus.
The package saves the size in its portable layout. Default older documents
explicitly; do not persist viewport zoom as text size. Other toolbar sections
are unchanged.

On a sheet Hubble draws (`data-hubble-sheet`, the page kit), pass the sheet as
`sheet` and Hubble draws the size: the cells' text and the headings, in rows
that stay 38px as the Matrix's one-line rows do, at mount, at every `refresh()`
and at a press before `onChange`. The sheet has the size when the mount or
`refresh()` returns. Write no size of your own, and read the row height from
`controls.metrics()`. Without the
tool, call `controls.setTextSize(size)`. See
[the page kit's sheet](page-kit-sheet.md#text-size). On a grid that is not a
kit sheet the package still applies the size to its own table. Without the
formula bar the tools sit in the page's toolbar strip with no frame of their
own.

Kit 1.8.0-dev.14 includes `module-spreadsheet-workbook-tools-v1`. Add it to the
manifest when using the workbook tools. The module selects the tools to mount
and owns the data, validation, layout, save receipts, and device rules.

| Tool                                    | Adapter behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createSpreadsheetWorkbookTools(table)` | Reuse the native workbook's optimistic history session, row builders, dependent-choice resets, formula calculation and reference remapping, and portable workbook codec.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `mountSpreadsheetToolbar`               | Opt in to a toolbar with any combination of the source editor, history buttons, and freeze and text-size controls. Expose the selected source using stable IDs and pass reference clicks through `pickReference`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `mountSpreadsheetViewport`              | Apply the Matrix pinch and Ctrl-wheel zoom curve (10% to 400%, or `min` to `max`) and freeze module-supplied cells at their logical offsets. Pass `sheet`, a name for the sheet, and Hubble keeps its zoom on this Mac and opens it at that zoom again; pass `zoomControl`, an empty slot, and Hubble draws its zoom control there (−, the percentage that resets to 100%, +). The returned controls add `ratio()`, `zoomTo(ratio, { anchor })`, `zoomBy(step)` and `reset()`, which lay the sheet out at once with no picture. Call resize refresh on zoom and pass the ratio to resize through `getScale`. While a pinch runs Hubble draws the viewport as a scaled picture and lays the grid out only now and then, so `onZoom(ratio, laid)` is called when the grid is laid out, not on every step, and last with the ratio the pinch rests at: `ratio` is the zoom shown and `laid` the zoom the grid is laid out at. Read the grid's layout in `onZoom` or after it, never from the ratio alone. Hubble sets `transform`, `clip-path` and `will-change` on the viewport and `translate` on its sticky cells for the length of a pinch, and puts back what they were. See [pan and zoom](page-kit-sheet.md#pan-and-zoom). |
| `seedSpreadsheetZoom`                   | Carry a zoom the page saved itself before Hubble kept one per sheet over once (owner decision 35): `seedSpreadsheetZoom({ sheets, ratio })` keeps `ratio` for each named sheet that has no zoom kept on this Mac and was not zoomed in this page, so it opens at it as at any kept zoom, now or in a later opening; a sheet with a zoom of its own keeps it. Call it with every sheet name the page uses (once for each zoom, when its sheets had different ones): from the page's first script, before its sheets mount, no sheet is drawn at 100% first; a later call lays out a sheet already on screen at the seed. Its promise is `true` once Hubble has kept the seed, when the page deletes its own copy from its saved data, and `false` when HubDash did not answer in time, having kept nothing. See [pan and zoom](page-kit-sheet.md#pan-and-zoom).                                                                                                                                                                                                                                                                                                                                                                 |
| `keepSpreadsheetRoom`                   | Keep room for a sheet's headings and first rows (two unless told) in a window shorter than the page: it writes the least height of the sheet's box that shows them, at the zoom the grid is laid out at, as a px property on the area that holds only that box, for your CSS to give as that area's least height. Call its `zoom(laid)` from the viewport's `onZoom`, `refresh()` after a change it cannot see and `dispose()` when the sheet goes. Needs no feature. See [room in a short window](page-kit-sheet.md#room-for-the-sheet-in-a-short-window).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `createSpreadsheetWorkbookTransfer`     | Open a focused copy or paste dialog for native clipboard events. The module supplies the encoded workbook and handles validated replacement.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `mountSpreadsheetSheets`                | Mount sheet tabs only when the module opts in. The module supplies sheets, selected ID, row counts and callbacks for add, rename, reorder, remove, and optional moves between sheets.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Sheet tabs keep the last sheet unless `getState()` gives `minSheets: 0`: then Remove sheet stays
on for the last one and "Keep at least one sheet" is not shown, for a page whose sheets are
optional beside views of its own (1 when left out). Give `reservedNames` (such as the names of
those views) and the sheet name dialog refuses each, in any case, under the field with the name
kept as typed, as it refuses a name another sheet has; a sheet that already has one may keep it.
Refuse nothing yourself after the dialog closes. When a sheet is removed from its own menu, Hubble puts the
keyboard on the tab now shown, or on Add sheet when no sheet is left; move it nowhere yourself.

The grid mounts without a toolbar. To compose individual sections with Kit
1.8.0-dev.15, require `module-spreadsheet-toolbar-sections-v1` in addition to
the workbook tools feature. Pass `getSource` and `onSource` for the formula
bar, `getHistory` and `onHistory` for the history buttons, or `layout` for
freeze and text size. Omit the mount entirely for a grid-only layout. Inline
formulas and grid history shortcuts work independently of the toolbar.

Turn on `workbookEditing` in `mountSpreadsheetControls` for Cut, formula
clipboard metadata, and Tab navigation. Provide `onHistory` for Undo and
Redo shortcuts, or pass `history: true` to have Hubble keep them. Cell editors can call `move(columns, rows)` after committing
on Tab or Enter. Cut holds a source snapshot until a compatible paste into
the same grid. A successful move emits one batch. A changed or protected
source, or an incompatible destination, leaves the source intact. A different
grid receives a copy. Paste and fill translate relative formula references
from `formulaPoint` using `translateFormula` from the workbook tools. Absolute
references stay fixed. Return `formula` and
`acceptsFormula` from the cell adapter and persist source and result separately.

For formulas, use `calculate({ rows, view })` before saving the projected
document. The runtime sends a bounded snapshot to the existing formula worker
through the current sandbox frame. Use the same formula coordinate view in both
custom and native layouts when sharing a document. Keep formula sources and
reference mapping independent of presentation-only reordering. The module can
keep a rejected formula visible as a local draft and show its calculation error.
In an inline formula editor, consume the grid's `onReferencePick` callback
while the input is focused. Use the workbook tools' `reference` method to
insert the clicked cell's address at the caret. Patch Sheet demonstrates this
in Number and Name without mounting the formula bar.
The example uses `workbook.formulaChoiceValues: "label"` in both layouts so
a reference to Route or Area evaluates to its visible label.

Return `kind: "color"` on a color cell to open the Matrix picker. Provide
`colorFavorites` to save favorites in module-owned preferences. Patch Sheet
uses the hex value as the full cell background and gives the label and
selection outline a contrasting color. For related
choices, declare `choiceDependencies` and use `resetChoices` after projecting
a batch. Explicit batch values take precedence and the module validates them
against the resulting context. Supply a live choices provider keyed by context.

Store a custom view separately from the native workbook layout if the same
document has both views. Call the shared session's `edit` with the next
snapshot, a revision-checked save callback, and an error handler. The session
projects edits and history immediately and preserves independent observations
during ordered saves. Use stable row IDs for layout and transfer. The workbook
codec verifies column compatibility and remaps copied row and sheet IDs. Persist
module-owned layout fields in the portable document and include them in a
transfer round trip. One custom sheet is sufficient and creates no sheet UI.

## Runnable example

From the extracted kit, build and pack the example:

```sh
node module-tool.mjs build examples/custom-spreadsheet
node module-tool.mjs test examples/custom-spreadsheet
node module-tool.mjs pack examples/custom-spreadsheet example-custom-spreadsheet.hubble-module
```

Import and select it in a test workspace. The **Patch Sheet** custom page and **Patch Workbook** native page use the same
[portable document](documents.md). The example manifest lists the extra
capabilities required by that composition.

- In **Patch Sheet**, type to replace an editable text or number cell.
  Double-click or press F2 to edit the current value. Enter commits and
  Escape cancels. In a Route cell, typing searches the live choice provider.
  Drag the corner of the first two rows to exercise copy and series fill.
  Enabled demonstrates checkboxes, including a disabled checkbox on the locked
  row. Use the column edges or the bottom edges of row numbers to resize.
- The package-owned input feeds the same ordered edit queue as choice,
  paste, and fill gestures. Each edit carries the expected value so a
  delayed batch cannot overwrite a newer edit to the same cell. Submit
  `10.0.0.999` in Address to see the rejected text stay visible with its
  error. It stays local and can be corrected in place. Right-click a cell
  for edit, clear, or discard commands. The module declares a **Patch
  details** group containing Name, Address, and Note. Its shared **+** header
  reveals all three fields, and **−** returns to the configured collapsed
  fields. Right-click the group header to choose those fields or reorder them.
  Route and Number are ordinary columns. The example saves group layout in
  the document's custom view. Navigation, clipboard, and fill use its visible
  field order.
  Hold and drag the column headers, group header, or row numbers to reorder.
  Row moves save to the shared document. The row menu inserts and deletes rows;
  the column menu hides columns. Click **Columns** above the grid to restore
  unchecked fields and reorder them with grips or arrows. Checking a field
  in a collapsed group adds that field to the compact view. Keyboard and
  native clipboard commands still work.
- In **Patch Workbook**, use the host's editing and sheet tools on the same
  data. Try `=8+4` in Number. In **Patch Sheet**, type `=` in Number or Name,
  click a source cell, and press Enter. Both pages use the same field
  restrictions and document validation. The custom example opens without a
  toolbar. Its `toolbarSections` declaration in `src/frontend.ts` can enable
  each section separately.

See the example's README for the source map. The example stores workspace data
and demonstrates local editing only.
