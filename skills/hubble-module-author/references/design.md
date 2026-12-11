# The design of a module page

Hubble's look was redesigned in December 2026: pill buttons, sheets drawn as lanes, one set of
state colours and one wording for a change that has not reached its device. This guide is what a
module page follows so it reads as the same app. [The module page layout](page-layout.md) says
where the strips go. [Hubble's look](theme.md) lists the names. This guide says what to do with
them.

Everything here is drawn with names from Hubble's stylesheet, each with a fallback, so a page
keeps working on an older Hubble and follows Hubble when its look changes. The names in this
guide arrive with `module-theme-design-v1`. A page that cannot work without them lists that in
`requires`.

## The rules

1. **Redesign the frame, not the cell.** Check marks, colour cells, choice lists and what a cell
   says stay as the shared sheet draws them.
2. **A gap means a different thing.** Columns that belong to separate units stand apart as lanes.
   Columns of one thing stay joined.
3. **Colour means state.** Green, amber and red are never decoration, and a status dot always has
   words beside it when it is not green.
4. **Nothing that acts on a device is the loudest control**, unless acting on the device is what
   the page is for.
5. **Undo over dialogs.** If it can be put back, offer Undo. Ask first only when it cannot.
6. **Edits show at once**, before any save or device answer.

## Lanes

A lane is a group of columns drawn as its own plane, with a gap of bare sheet before it. Use
lanes only where the columns belong to separate units:

| The sheet                                    | Draw it as                                       |
| -------------------------------------------- | ------------------------------------------------ |
| One row per device, columns grouped by topic | One table. Groups joined, with a divider between |
| One row per setting, one column per unit     | A lane per unit (each camera, each panel)        |
| One row per setting, one column per preset   | A lane per preset                                |
| A list a person only reads                   | One table, joined groups, every cell read-only   |

Do not put lanes everywhere. A page of nothing but gaps is as hard to read as a page of nothing
but lines.

With `module-spreadsheet-lanes-v1` Hubble draws lanes on a grid that uses the shared sheet:
the planes, the gaps, the header with its dot, words and switch, the footer and a heading
for the rows of each unit. The page marks its cells and says each lane as a column group.
[Lanes drawn by Hubble](spreadsheet-controls.md#lanes-drawn-by-hubble) has the API. Check
`spreadsheetLanesSupported()` and mark the grid only where it answers yes.

A lane anywhere else (a list that is not the shared sheet, or a page on an older Hubble that
must still show lanes) is drawn by the page from the names:

```css
.sheet-scroll {
  background: var(--hubble-sheet, #060606);
}
.lane {
  background: var(--hubble-lane, #0e0f10);
  border-radius: var(--hubble-radius-surface, 8px);
  margin-left: var(--hubble-lane-gap, 12px);
}
.lane + .lane.joined {
  margin-left: 0;
  border-radius: 0;
  box-shadow: inset 1px 0 0 var(--hubble-lane-divider, #2a2b2c);
}
.lane-header {
  height: var(--hubble-lane-header-height, 38px);
  display: flex;
  align-items: center;
  gap: var(--hubble-space-3, 6px);
  padding: 0 var(--hubble-space-4, 8px);
  color: var(--hubble-text-strong, #f4f4f4);
}
.lane-footer {
  height: var(--hubble-lane-footer-height, 28px);
  color: var(--hubble-text-field-name, #8f8f8f);
  font-size: 11px;
}
.lane-footer .warning {
  color: var(--hubble-warning, #d8c85b);
}
```

- **No grid lines inside a lane.** The plane is the separation. Column names are 11 px in
  `--hubble-text-field-name`.
- **Header, left to right:** the collapse control, a 6 px status dot, the name at weight 600, a
  quiet sub-label, the state in words when it is not healthy, then space, then an on/off switch
  alone at the far right if the lane has one. The collapse control and the switch are never
  neighbours.
- **A collapsed lane** says what it hides: `+4 columns`. Hubble slides the lanes to its right
  as it opens or closes; the page hides and shows the columns in one step.
- **Footer:** what the page counts in the lane (`4 cameras`, `2 not sent`), with anything that
  needs attention in `--hubble-warning`.
- **The lane that says which row this is** (Device, Camera, Setting) is frozen, so it stays put
  when the sheet scrolls sideways.
- **Rows:** the row under the pointer is `--hubble-lane-hover`, the selected row
  `--hubble-lane-selected-row`, and the other cells of a selected range `--hubble-lane-range`.
  A range's tint runs across the gaps it spans.

## Buttons

Buttons are pills in four kinds. Use one kind per job.

With `module-buttons-v1` Hubble's stylesheet draws them. Name the kind on the element and
write no button CSS:

```html
<button data-hubble-button="main">
  Send all <span data-hubble-count>2</span>
</button>
<button data-hubble-button="other">Refresh all</button>
<button data-hubble-button="quiet">Columns</button>
<button data-hubble-button="danger">Delete device</button>
<button data-hubble-button="other" aria-busy="true" disabled>Sending</button>
```

- Hover, pressed, keyboard focus, disabled and busy come with it. `aria-busy="true"` keeps
  the button's look and runs a line along its bottom edge; say the verb in the label.
- A count is a `span` marked `data-hubble-count` after the label. Hubble draws it quieter.
  Any other `span` in the button (a label, a plus sign, a chevron) is left as it is.
- The element can be a `button` or a link. An icon alone takes `data-icon-only="true"`.
- Hubble's rules carry no weight, so any rule of yours for the same button wins. That is
  how you place or size one, and it is why a page's older button CSS has to step aside:
  `hubbleDrawsButtons()` (from `@hubble/module-sdk/controls`) says whether this Hubble draws
  them, after the page has linked Hubble's stylesheet. Where it answers no, keep the rules
  below; where it answers yes, do not apply them.

```ts
document.documentElement.classList.toggle("own-buttons", !hubbleDrawsButtons());
```

The rules below are for `.own-buttons`: an older Hubble, with the same look from the names.

| Kind         | Use it for                                            | At most             |
| ------------ | ----------------------------------------------------- | ------------------- |
| Main action  | The one thing the strip is for: **Send all**          | One per strip       |
| Other action | Commands that matter: **Refresh all**, **Add device** | A few               |
| Quiet        | Everything else: **Columns**, **Expand all**          | As many as needed   |
| Destructive  | **Delete device**, **Clear history**                  | Alone, at the right |

```css
button {
  height: var(--hubble-control-height, 26px);
  padding: 0 11px;
  border: 0;
  border-radius: var(--hubble-radius-button, 13px);
  font-size: var(--hubble-button-text-size, 11.5px);
  font-weight: var(--hubble-button-text-weight, 500);
  color: var(--hubble-button-quiet-ink, #dedede);
  background: transparent;
}
button:hover {
  background: var(--hubble-button-quiet-hover, #191a1b);
}
button:active {
  background: var(--hubble-button-quiet-pressed, #232425);
}
button.main {
  color: var(--hubble-button-main-ink, #0b0d10);
  background: var(--hubble-button-main, #ecedef);
  font-weight: 600;
}
button.main:hover {
  background: var(--hubble-button-main-hover, #fff);
}
button.other {
  color: var(--hubble-button-other-ink, #ececec);
  background: var(--hubble-button-other, rgb(14 15 16 / 80%));
  box-shadow: inset 0 0 0 1px
    var(--hubble-button-other-line, rgb(85 199 170 / 60%));
}
button.other:hover {
  background: var(--hubble-button-other-hover, #12201c);
  box-shadow: inset 0 0 0 1px var(--hubble-button-other-line-strong, #55c7aa);
}
button.danger {
  color: var(--hubble-button-danger-ink, #e88c86);
}
button.danger:hover {
  color: var(--hubble-button-danger-ink-hover, #f3b0ab);
  background: var(--hubble-button-danger-hover, #2a1a19);
}
```

- **The main action** is a light fill. A page that sends settings to a device may make **Send
  all** its main action. A button that fires a show action, such as a test press, is never the
  main action.
- **A destructive button** is quiet and red on the page. It is solid
  (`--hubble-button-danger-solid` with `--hubble-button-danger-solid-ink`) only inside the
  question that confirms it, which is Hubble's `confirm`.
- **Busy** keeps the button's look and adds a spinner and a verb (`Sending`). Do not grey a busy
  button out.
- **Disabled** steps back to 45% and says why in its `title`.
- **Focus** comes from Hubble's stylesheet. Never remove an outline without a visible
  replacement.
- **One of a few** is `mountSegmented`. **On or off** is `mountSwitch`. Do not draw either.
- A button that shows a count puts it after the label, quieter: **Not sent** `2`.

## Cell states

| State               | How it shows                                                         | How to say it to the sheet                |
| ------------------- | -------------------------------------------------------------------- | ----------------------------------------- |
| Editable            | `--hubble-text`                                                      | The default                               |
| Read-only           | `--hubble-text-readonly`, no caret, no fill handle                   | `readOnly` on the cell, or `availability` |
| Read-only, selected | A 1 px `--hubble-cell-readonly-outline` in place of the blue outline | The same                                  |
| Selected            | A 2 px `--hubble-selection` outline                                  | The shared sheet draws it                 |
| Not sent            | The new value, with a **Not sent** tag                               | `notSent` on the cell                     |
| Stale               | The last known value at `--hubble-stale-opacity`                     | `stale` on the cell                       |
| Needs attention     | `--hubble-warning` on the cell's left edge                           | `attention` on the cell                   |
| Not valid           | `--hubble-failure` outline, with the reason in words                 | `invalid` on the cell                     |
| A reported status   | A 6 px dot and a word                                                | `status` on the cell                      |
| Failed              | `--hubble-failure` text, with a way forward                          | Drawn by the page                         |

Hubble draws the states in the last column on a grid mounted with `cellStates: true`
(`module-spreadsheet-cell-states-v1`).
[Cell states drawn by Hubble](spreadsheet-controls.md#cell-states-drawn-by-hubble) has the
fields. On an older Hubble the page draws them itself, as below.

- **A read-only column that names the row** (a device name, a setting name) keeps
  `--hubble-text-strong`. It still has no caret and no fill handle.
- **A value the device reports** (a status, a version, a reading) is read-only, even when the
  cell beside it is not.
- **The Not sent tag** is `--hubble-not-sent-ink` on `--hubble-not-sent-fill`, 10.5 px, with a
  corner of 8 px.
- **A status in a cell** is a 6 px dot and a word. The word is the status; the dot's colour only
  repeats it.

## Status and wording

- **The header dot** is `--hubble-status-dot-healthy`, `--hubble-status-dot-attention` or
  `--hubble-status-dot-off`, with words beside it: `3 of 4 online · 2 alerts`.
- **Meaning** is `--hubble-healthy`, `--hubble-warning`, `--hubble-failure` and
  `--hubble-simulated`. Use them the same way everywhere on the page. Colours a device owns, such
  as a tally lamp or a key's colour, are the device's and stay as they are.
- **A change that has not reached its device is "Not sent"**, and "Waiting for" plus the device's
  name when the device is the reason. Not Pending, Queued, Changed or Waits. The button that
  lists them is **Not sent**, and the footer says `2 changes not sent`.
- [Names and wording](naming.md) has the rest.

## Undo and asking first

- A row deleted, a list cleared, a lane switched off: do it, then `showToast` with `undo` where
  Hubble offers it (`module-page-toast-undo-v1`, checked with `toastUndoSupported()`).
- A device removed, a capture deleted, anything that cannot be put back: `confirm` first. Its
  title says what will happen and its button repeats the verb.

## Spacing

Seven steps: `--hubble-space-1` to `--hubble-space-7`, which are 2, 4, 6, 8, 12, 16 and 24 px.
Tight inside a group (4 to 8 px), a clear step between groups (8 px or a divider), 12 px between
lanes. Uniform medium gaps everywhere read as undecided.

## Check it

- Put the page beside the Button Matrix. Buttons, lanes and status dots match.
- Tab through the page. Every control shows where focus is.
- Click a read-only cell. It shows no caret and no fill handle, and typing changes nothing.
- Take the device offline. Its values stay readable, dimmed, and the header says so in words.
- Change a setting in manual send. The cell says **Not sent**, and so do the button and the
  footer.
- Change one of the names in a local copy of the stylesheet. Every surface that should follow it
  follows it.
