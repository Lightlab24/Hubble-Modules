# Hubble's look on a page a module draws

A page a module draws itself must look like part of Hubble, and must keep looking like it
when Hubble's look changes. Hubble hands every module page its colours, text sizes,
control sizes and corners by name. Use the names. Never copy a value out of Hubble, and
never write a second copy of Hubble's colour list into a module.

Hubble serves the stylesheet from `module-theme-v1` on. Link it before the page's own:

```html
<link rel="stylesheet" href="/api/module-controls/theme-v1.css" />
<link rel="stylesheet" href="./app.css" />
```

The page's frame may load it: it is served from the same place as the control bundles.
It also smooths every word on your page as HubDash smooths its own
(`-webkit-font-smoothing: antialiased` on the page's root), so your words are the same weight
as the same words in HubDash. Set no smoothing of your own.

Write a name without a fallback: `var(--hubble-sheet)`. A page requires
[the page kit](page-kit.md), and every Hubble that has the kit serves every name here.

## The names

| Name                                             | Use it for                                        |
| ------------------------------------------------ | ------------------------------------------------- |
| `--hubble-sheet`                                 | The page and the sheet behind the rows            |
| `--hubble-bar`                                   | Header, toolbar and footer strips                 |
| `--hubble-raised`                                | Menus, floating lists, pills, raised panels       |
| `--hubble-hover`, `--hubble-selected`            | A row or button under the pointer, and the chosen |
| `--hubble-line-soft`, `--hubble-line`            | Lines between strips                              |
| `--hubble-line-strong`                           | A control's own border                            |
| `--hubble-sheet-header`, `--hubble-sheet-line`   | A sheet's heading row and grid lines              |
| `--hubble-text`, `--hubble-text-strong`          | Body text, and headings or values that must stand |
| `--hubble-text-secondary`                        | Labels and quiet text                             |
| `--hubble-text-disabled`                         | Text that cannot be used                          |
| `--hubble-focus`                                 | The keyboard focus outline                        |
| `--hubble-on`, `--hubble-ring`                   | A true mark, and the ring of a false one          |
| `--hubble-font`                                  | Every piece of text                               |
| `--hubble-text-size`, `--hubble-text-size-small` | Body text (13 px) and labels (12 px)              |
| `--hubble-control-text-size`                     | Text inside toolbar controls (11 px)              |
| `--hubble-control-height`                        | Toolbar buttons, filters, sheet tools (26 px)     |
| `--hubble-control-height-row`                    | Header actions and rows (30 px)                   |
| `--hubble-control-height-field`                  | Settings boxes and the main button (34 px)        |
| `--hubble-radius-control`                        | Every control's corner                            |
| `--hubble-radius-surface`                        | Panels and dialogs                                |
| `--hubble-radius-menu-item`                      | A row inside a list or menu                       |
| `--hubble-shadow-floating`                       | Anything that floats over the page                |
| `--hubble-control-transition`                    | How a control changes colour (120 ms)             |
| `--hubble-control-duration`                      | The same 120 ms, for what is not a colour         |

`--hubble-control-transition` is a whole `transition` value: give a control you draw yourself
`transition: var(--hubble-control-transition)` and it changes colour at Hubble's speed, and in
one step under reduced motion. `--hubble-control-duration` is the same time alone, `0ms` under
reduced motion, for a knob that slides or a ring that grows: `transition: transform
var(--hubble-control-duration) ease`. Use either only for what the pointer does to a control at
rest. What a press changes (pressed, held, chosen, lit, open) is drawn at once: give that state
`transition: none`. The durations and easings themselves have names too, `--hubble-motion-*` and
`--hubble-ease-*`; [the page kit](page-kit.md#motion-names) lists them.

These two and the four `--hubble-toast-*` sizes (the height and text size of Hubble's toast,
which only Hubble's own toast needs) come with `module-theme-motion-v1`. Write no fallback beside a name: a page that
[requires the page kit](page-kit.md) only opens in a Hubble that hands every one of them over.

`--hubble-sidebar` is Hubble's own sidebar colour. A module page sits beside it and has no
use for it, other than a strip that should match the sidebar exactly.

## The design names

From `module-theme-design-v1` on, the same stylesheet also carries the names of Hubble's
December 2026 design: pill buttons, lanes, state colours, cell states and spacing.
[The design of a module page](design.md) says how to use them. They follow the same rule: no
fallback.

| Name                                                                | Use it for                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------- |
| `--hubble-radius-button`                                            | Every button: a pill                                    |
| `--hubble-button-text-size`, `--hubble-button-text-weight`          | Text in a button (11.5 px, 500)                         |
| `--hubble-button-main`, `-main-hover`, `-main-pressed`, `-main-ink` | The one main action in a strip                          |
| `--hubble-button-other`, `-other-hover`, `-other-pressed`           | Other actions: the fill                                 |
| `--hubble-button-other-line`, `-other-line-strong`, `-other-ink`    | Other actions: the thin line, solid on hover, text      |
| `--hubble-button-quiet-ink`, `-quiet-hover`, `-quiet-pressed`       | Quiet actions: words only                               |
| `--hubble-button-danger-ink`, `-danger-ink-hover`                   | Destructive actions: the text                           |
| `--hubble-button-danger-hover`, `-danger-pressed`                   | Destructive actions: the fill under the pointer         |
| `--hubble-button-danger-solid`, `-danger-solid-hover`, `-solid-ink` | The button that confirms a delete, and nowhere else     |
| `--hubble-segment-track`, `-segment-line`, `-segment-selected`      | A pill group Hubble does not draw, as `mountSegmented`  |
| `--hubble-segment-ink`, `-segment-hover`, `-segment-padding`        | Its unchosen text, its no-fill hover, its 10 px sides   |
| `--hubble-switch-off-ring`                                          | The edge of an off switch, to match `mountSwitch`       |
| `--hubble-space-1` to `--hubble-space-7`                            | Gaps and padding: 2, 4, 6, 8, 12, 16 and 24 px          |
| `--hubble-selection`                                                | The selected cell's outline, a range's, a copied range  |
| `--hubble-text-field-name`                                          | Column names and a lane's footer                        |
| `--hubble-text-readonly`                                            | A value that cannot be edited where it is shown         |
| `--hubble-healthy`, `--hubble-warning`, `--hubble-failure`          | What a colour means: fine, needs attention, failed      |
| `--hubble-simulated`                                                | A simulated device                                      |
| `--hubble-status-dot-healthy`, `-dot-attention`, `-dot-off`         | The dot in a page or lane header                        |
| `--hubble-not-sent-ink`, `--hubble-not-sent-fill`                   | The **Not sent** tag                                    |
| `--hubble-cell-readonly-outline`                                    | A selected cell that cannot be edited                   |
| `--hubble-stale-opacity`                                            | The last known value of a device that is offline        |
| `--hubble-lane`                                                     | A lane's plane, on `--hubble-sheet`                     |
| `--hubble-lane-hover`, `-lane-selected-row`, `-lane-range`          | Rows in a lane: under the pointer, selected, in a range |
| `--hubble-lane-divider`                                             | The line between joined groups                          |
| `--hubble-lane-gap`                                                 | The bare sheet between lanes (12 px)                    |
| `--hubble-lane-header-height`, `--hubble-lane-footer-height`        | A lane's header (38 px) and footer (28 px)              |
| `--hubble-sheet-row-height`, `--hubble-sheet-cell-padding`          | A row (38 px) and a cell's side room (10 px) on a sheet |
| `--hubble-sheet-text-size-min`, `--hubble-sheet-text-size-max`      | A sheet's least and greatest text size (9 and 24 px)    |
| `--hubble-strip-header-height`, `--hubble-strip-toolbar-height`     | A page's header and toolbar (48 px each)                |
| `--hubble-strip-footer-height`, `--hubble-tabs-height`              | A page's footer (28 px) and view tabs (36 px)           |

These `--hubble-sheet-*` sizes are for placing something beside [a sheet Hubble
draws](page-kit-sheet.md). Its row is 38px at every text size, and its text follows your page's
text size, so read the text's sizes from `controls.metrics()`: the validator warns where a page
reads Hubble's 12px text sizes (`kit-sheet-fixed-text`). Hubble reads more names that begin
`--hubble-sheet-` to draw the cells; a page has no use for them.

The four strip and tab heights are for placing something beside [a strip Hubble
draws](page-kit-strips.md). The names that begin `--hubble-tag-` and `--hubble-state-`, and
`--hubble-status-dot-failure` and `-simulated`, are what Hubble draws tags, region states and
status dots with; mark the piece instead of reading them.

The names that begin `--hubble-field-` are the edge of [a field Hubble draws](page-kit-controls.md)
and the colours of a value that is not valid; mark the field instead of reading them.

`--hubble-veil`, `--hubble-dialog-width`, `--hubble-panel-width`, `--hubble-panel-header-height`,
`--hubble-popover-width`, `--hubble-menu-min-width`, `--hubble-menu-item-height` and
`--hubble-tip-max-width` are what Hubble draws [a dialog, side panel, popover, menu and
tooltip](page-kit-overlays.md) with; ask for the piece instead of reading them.

`--hubble-swatch-width`, `--hubble-swatch-height`, the three `--hubble-list-disclosure-` names,
`--hubble-table-cell-padding`, `--hubble-progress-height` and `--hubble-progress-width` are what
Hubble draws [a list, a table, a swatch and a progress bar](page-kit-lists.md) with; mark the
piece instead of reading them. `--hubble-swatch` is not one of them: it is the one name you set,
the colour of a swatch.

A shortened name in the table continues the one before it: `-main-hover` is
`--hubble-button-main-hover`, `-solid-ink` is `--hubble-button-danger-solid-ink`, and
`-dot-off` is `--hubble-status-dot-off`.

The controls Hubble mounts ([controls](controls.md), [sliders](sliders.md)) read these names
themselves once the page links the stylesheet. Do not restyle them to match: link the
stylesheet, and a switch, a segmented control, a button, a stepper and a slider already are
Hubble's.

Colours a device owns, such as a tally lamp's, are never Hubble's.

## What the stylesheet does without being asked

- **Dropdowns.** Every `<select>` on the page opens Hubble's list, never the system's.
  Do not build a list of your own for a plain choice, and do not hide a `<select>` behind
  one. In a sheet cell, declare the column's `choices` and the shared sheet opens the same
  list.
- **Focus.** Buttons, boxes and anything with `tabindex` get Hubble's focus outline.
- **Reduced motion.** When the person has asked the system for less motion,
  `--hubble-control-transition` is `none` and the buttons Hubble draws change in one step.
  Your own animations are yours to stop, in `@media (prefers-reduced-motion: reduce)`.
- **Highlighting.** A drag, a double-click or Select All never highlights the page's labels,
  buttons and cells: only typing fields select by themselves. This is what stops a drag that
  starts on a blank part of the page, or runs off a slider or a grid, from painting the whole
  page blue.

## Text a person copies out

With highlighting off, the only read-only text that can still be selected is an error
message in an element with `role="alert"`, which a person copies to ask for help. Everything
else waits for the page to say so. Say so for every value a person may want to paste somewhere
else: a serial number, a device ID, an address, a version, a path, a message a device sent
back. Give that element `user-select: text`, or the class `hubble-copyable`:

```html
<td class="hubble-copyable">CY-RCP-46-197</td>
```

```css
#error,
.device-serial {
  user-select: text;
}
```

- Mark the value, not the box around it. A whole panel that can be highlighted brings the
  blue sweep back inside that panel.
- Leave labels, headings, buttons, tabs and status words unmarked.
- Do not mark the cells of a sheet that uses the shared spreadsheet controls. A person copies
  those with the sheet's own selection and Copy.
- A value inside a button or a row that acts on a click cannot be both pressed and
  highlighted. Show it again somewhere that does nothing on a click, or leave it unmarked.

Both the class and the property do nothing on a Hubble that does not turn highlighting off,
where everything can still be highlighted, so a page that marks its values needs no entry in
`requires`. A page that wants all of its text highlighted as before sets
`user-select: text` on its own root element.

The rules for highlighting have no weight of their own, so a page's own rule for the same
thing still wins. That is only so for highlighting: the look of a button, a dropdown and every
other piece is Hubble's and wins over a page's own rule ([the page kit](page-kit.md)).

### Write a value only when it changed

A highlight lasts only while its text is left alone. Writing text into an element replaces
that text even when it is the same text, and the highlight on it is gone. A page that draws
itself again on every update from its device, which can be every second, never lets a
person finish copying. Write a value only when it differs from what is drawn:

```js
const setText = (node, value) => {
  if (node.textContent !== value) node.textContent = value;
};
```

- Compare before every write the page repeats. That is each `textContent`, and above all
  each `innerHTML` and `replaceChildren`, which make everything inside the element again.
- Keep the elements of a list or a panel and change only the ones that differ. Making the
  whole panel again because one value moved drops a highlight on every other value in it.
- A value that really changed loses its highlight. That is right: what was highlighted is no
  longer what is shown.

Check it against a device or simulator that keeps sending: highlight a value with the
mouse, wait five seconds, and copy it.

## Checking it

Change a value in a local copy of the stylesheet and reload the page. Every surface that
should follow it follows it. A surface that stays is still using a copied value.
