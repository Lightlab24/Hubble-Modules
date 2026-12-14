# The design of a module page

Hubble's look was redesigned in December 2026: pill buttons, sheets drawn as lanes, one set of
state colours and one wording for a change that has not reached its device. This guide is what a
module page follows so it reads as the same app. [The module page layout](page-layout.md) says
where the strips go. [Hubble's look](theme.md) lists the names. This guide says what to do with
them.

Everything here is drawn by Hubble's page kit, with names from Hubble's stylesheet. A page
lists `module-page-kit-v1` in `host.requiredFeatures`, marks its markup and writes no CSS for
look and no fallback for an older Hubble. [The page kit](page-kit.md) has the rules: what is
yours to place, what is Hubble's to draw, and how to declare an exception.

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
  neighbours. The state words are also the header's tooltip, so they are still read
  when a narrow lane cuts them short.
- **A collapsed lane** says what it hides: `+4 columns`. Hubble slides the lanes to its right
  as it opens or closes; the page hides and shows the columns in one step.
- **Footer:** what the page counts in the lane (`4 cameras`, `2 not sent`), with anything that
  needs attention in `--hubble-warning`.
- **The lane that says which row this is** (Device, Camera, Setting) is frozen, so it stays put
  when the sheet scrolls sideways.
- **Rows:** under the pointer a row lifts (`--hubble-lane-hover`) only the cells that can be
  changed, as the Button Matrix's does: read-only, status, disabled and unavailable cells stay on
  the lane, and so do headings, row headers and empty placeholders of your own. A crosspoint,
  `readOnly` only to keep the editor off it, lifts unless it is disabled, since a press changes
  it. The selected row is `--hubble-lane-selected-row`, and the other cells of a selected range
  `--hubble-lane-range`, read-only cells too. A range's tint runs across the gaps it spans. A
  range of crosspoints also gets one `--hubble-selection` outline round it, as on the Button
  Matrix; Hubble draws it.

## Buttons

Buttons are pills in four kinds. Use one kind per job.

Hubble's stylesheet draws them (`module-buttons-v1`, and in the page kit). Name the kind on the
element and write no button CSS:

```html
<button
  data-hubble-button="main"
  data-hubble-key="send"
  data-hubble-count="2"
  data-busy-verb="Sending"
>
  Send all
</button>
<button data-hubble-button="other" data-hubble-key="refresh">
  Refresh all
</button>
<button data-hubble-button="quiet" data-hubble-key="columns">Columns</button>
<button data-hubble-button="danger" data-hubble-key="delete">
  Delete device
</button>
<button
  data-hubble-button="other"
  data-hubble-key="send-one"
  data-busy-verb="Sending"
  aria-busy="true"
>
  Send
</button>
```

- Hover, pressed, keyboard focus, disabled and busy come with it. Set `aria-busy="true"` while
  your command is in flight: Hubble keeps the button's look at full strength and draws a
  spinner and the verb you gave in `data-busy-verb`. Do not change the label yourself and put
  no spinner in the button.
- A count is `data-hubble-count="2"` on the button. Hubble draws it quieter after the words.
  A `span` marked `data-hubble-count` inside the button is still drawn, but only the attribute
  is said with the verb while the button is busy.
- Held on, open, a picker, a badge and the rest are in
  [fields and button states](page-kit-controls.md).
- The element can be a `button` or a link. An icon alone takes `data-icon-only="true"` and an
  `aria-label`.
- Hubble's look wins over any rule of yours for the same button, so write none. Your
  stylesheet places a button (a margin, a width); it does not draw one.
  [The page kit](page-kit.md) says which properties are yours.

| Kind         | Use it for                                            | At most             |
| ------------ | ----------------------------------------------------- | ------------------- |
| Main action  | The one thing the strip is for: **Send all**          | One per strip       |
| Other action | Commands that matter: **Refresh all**, **Add device** | A few               |
| Quiet        | Everything else: **Columns**, **Expand all**          | As many as needed   |
| Destructive  | **Delete device**, **Clear history**                  | Alone, at the right |

- **The main action** is a light fill. A page that sends settings to a device may make **Send
  all** its main action. A button that fires a show action, such as a test press, is never the
  main action.
- **A destructive button** is quiet and red on the page. It is solid
  (`--hubble-button-danger-solid` with `--hubble-button-danger-solid-ink`) only inside the
  question that confirms it, which is Hubble's `confirm`.
- **Busy** keeps the button's look and adds a spinner and a verb (`Sending`). Hubble draws both
  from `aria-busy="true"` and `data-busy-verb`. Do not grey a busy button out.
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
| Not sent            | The new value, the whole cell in the **Not sent** yellow             | `notSent` on the cell                     |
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
- **A cell's words and a note under them** (where a copy comes from, say) are two lines to 13px
  text. From 14px the cell shows its words only and the note is in the cell's hint under the
  resting pointer, after the cell's reason and your own hint, in one hint
  ([two lines](page-kit-sheet.md#words-in-a-cell-besides-its-value)). Put what an operator must
  see without pointing in the words, not the note.

## Status and wording

- **A status** is a dot with words beside it: `3 of 4 online · 2 alerts`. Mark the words
  `data-hubble-status` with a tone and Hubble draws the dot; write no dot of your own. A tag is
  `data-hubble-tag`. Both are in [page strips](page-kit-strips.md).
- **Meaning** is `--hubble-healthy`, `--hubble-warning`, `--hubble-failure` and
  `--hubble-simulated`. Use them the same way everywhere on the page. Colours a device owns, such
  as a tally lamp or a key's colour, are the device's and stay as they are.
- **A change that has not reached its device is "Not sent"**; it is heard as "Pending" when the
  device is the reason, and what is said of it names the device: "Waiting for" plus its name. Not
  Queued, Changed or Waits. The button that lists them is **Not sent**, and the footer says
  `2 changes not sent`.
- [Names and wording](naming.md) has the rest.

## Undo and asking first

- A row deleted, a list cleared, a lane switched off: do it, then `showToast` with `undo` where
  Hubble offers it (`module-page-toast-undo-v1`, checked with `toastUndoSupported()`).
- A device removed, a capture deleted, anything that cannot be put back: `confirm` first. Its
  title says what will happen and its button repeats the verb.

## Motion

- Everything Hubble draws moves by the motion names ([the page kit](page-kit.md#motion-names)).
  Do not pick a duration of your own.
- A busy button keeps its look and says a verb. A busy region that is not a button shows a
  moving line along its bottom edge. The controls Hubble mounts and the buttons it draws
  (`aria-busy="true"`) do this themselves.
- Nothing animates between a key press and the changed cell, and nothing moves under the
  pointer between a press and its result: a status that comes and goes takes no room. A
  pressed, held, chosen or lit fill is whole in the frame of the press; only the change under
  the pointer, and letting go, take the 120 ms.
- A healthy status is still: all is well, so nothing moves. A lane's header dot is still in
  every tone, and on a module's lane amber says a unit needs attention, not that Hubble is still
  trying. A status breathes at 1.8 s only while the page says it is still trying (`data-busy`),
  in any tone. Hubble draws all of these; do not animate a dot of your own, and do not make a
  healthy or good state (open, installed, following, online) breathe or pulse.
- Everything stops under `prefers-reduced-motion`. Hubble stops what it draws; stop your own.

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
