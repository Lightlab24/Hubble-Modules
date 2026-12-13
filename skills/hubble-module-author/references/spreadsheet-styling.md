# Spreadsheet styling and implementation guide

Use this guide when your module renders and implements its own spreadsheet.
The examples describe the Patch Sheet presentation and interaction states you
should match. The guide itself has no spreadsheet runtime requirement. If you
want Hubble to supply any of the controls, use the
[spreadsheet controls API](spreadsheet-controls.md) for those features. You can
use both approaches in the same view.

## Visual baseline

Hubble draws the sheet. Mark your grid as [the page kit's sheet](page-kit-sheet.md) says and
mount the controls with `cellStates` and `cellEditor`: the cells, the field names, the row
numbers, the selection, each cell state and the cell editor are then Hubble's, the same as the
Button Matrix's. Write no CSS for any of them, and no editor of your own. Your stylesheet for
a sheet holds column widths and where the grid sits on the page.

What is still yours to draw:

| Element                  | Presentation                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Color cell               | Paint the whole cell with the selected color, and declare it as your own drawing on that cell (see the page kit).      |
| Columns popup            | Use checkmarks for visibility, grip handles and arrow buttons for ordering. Labels should be legible and unselectable. |
| A cell that is a picture | A graph, a still or a meter of your device's data is yours. Declare it on the cell, with the reason.                   |

The rest of the page around the sheet follows [the module page layout](page-layout.md).

Use stable column widths. A collapsed column group shows its configured summary
fields and a **+** control. Expanding it reveals additional fields to the right
without shrinking or moving earlier columns. Show **−** to collapse it again.
Give resize and reorder separate targets. Show an insertion marker during a
reorder. Use a checkbox for a Boolean cell, with a disabled state if protected.

## Behavior to match

- Use accessible grid, row, header and cell semantics, stable row and column
  IDs, and a visible keyboard focus. Move with arrows, extend with Shift, and
  support Command/Ctrl-click for separate cells. Keep keyboard focus in the
  grid after an edit or menu action when appropriate.
- Typing, F2, a double press, Enter, Tab and Escape in a text cell are Hubble's
  cell editor on a grid mounted with `cellEditor`: handle none of them yourself,
  and take the text from `onEdit`. For choice cells, typing searches grouped
  options. Up and Down navigate, Enter chooses, and Escape dismisses. Ignore
  stale live search results and store stable IDs independently of labels.
- Use quoted TSV for plain text clipboard data, including embedded tabs,
  quotes and newlines. Preserve the shape of a sparse selection when copying
  and pasting within your grid. Clear all selected editable cells in one edit.
- Apply copy or series fill per column. For series, use the seed values to
  continue numbers, padded names or IPv4 addresses. Keep the extended range
  selected after filling.
- Skip read-only and unavailable destinations for paste, fill and clear.
  Send one edit batch per gesture to the module for validation and saving.
  Apply the visible edit immediately, preserve newer edits when a save
  finishes, and surface a failure while keeping the grid usable.
- Make the formula bar, extra toolbar controls and multiple worksheets
  opt-in. If you implement formulas, keep source separate from the computed
  value and preserve absolute references when copying or filling.

## Own the parts you build

Your module owns the markup, input handling, validation, persistence and
device send rules for controls you implement yourself. Scope your styles to
your page. Use the [custom page bridge](custom-pages.md) for backend commands
and the [document service](documents.md) for portable data. Declare those
host capabilities when you use them. Native menu dispatch and richer
clipboard behavior require integration and testing in the installed renderer.

If you mount any shared control, use its documented options and manifest
capability. The host supplies that control's interaction and presentation.
Use module CSS for the surrounding layout and column widths, without depending
on private host class names. Patch Sheet in `examples/custom-spreadsheet`
shows this combination and includes a native workbook page over the same
document.
