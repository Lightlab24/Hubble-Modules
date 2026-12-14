# Controls

Hubble supplies shared controls for module settings, status sections and custom pages.
Require `module-controls-v1` for any of them, and check the actual host's `describe`
feature list: an older build can report the same version without the feature. Set
`host.minimumVersion` to at least `"2.0.22"`. Sliders have their own feature; see
[sliders](sliders.md). There is no rotary knob. Use a slider, a stepper or the
`rotate-left` and `rotate-right` gestures instead.

| You want                                | Declare                         | Mount in a [custom page](custom-pages.md) |
| --------------------------------------- | ------------------------------- | ----------------------------------------- |
| An On/Off switch                        | `switch` on a `boolean` field   | `mountSwitch`                             |
| 2 to 8 options as buttons               | `segmented` on a `choice` field | `mountSegmented`                          |
| − and + around a number                 | `stepper` on a `number` field   | `mountStepper`                            |
| HH:MM:SS:FF timecode                    | `timecode` on a `text` field    | `mountTimecode`                           |
| A tally lamp                            | `display: { type: "lamp" }`     | `mountLamp`                               |
| A level or progress bar                 | `display: { type: "meter" }`    | `mountMeter`                              |
| A trigger, momentary or latching button |                                 | `mountButton`                             |
| Pan and tilt, or any two axes           |                                 | `mountXYPad`                              |
| The Matrix choice editor outside a grid |                                 | `mountChoicePicker`                       |
| The Matrix colour editor outside a grid |                                 | `mountColorPicker`                        |
| A fading toast                          |                                 | `showToast`                               |
| A question before a destructive command |                                 | `confirm`                                 |

The switch is the module page's existing On/Off switch. Declared options work in
settings, `controls` page sections, Matrix column settings and nested `object` and
`array` fields. They are rejected in table columns, native workbooks and action and
feedback fields, because those edit as Matrix cells and keep their cell editors. A
boolean column keeps the Matrix checkbox.

## Declare a control

```ts
settings: [
  { id: "tallyOutput", label: "Tally output", type: "boolean", required: true,
    default: true, switch: { onLabel: "On", offLabel: "Off" } },
  { id: "bus", label: "Bus", type: "choice", required: true, default: "pgm",
    segmented: {},
    choices: [{ id: "pgm", label: "Program" }, { id: "pvw", label: "Preview" }] },
  { id: "preset", label: "Preset", type: "number", required: true, default: 1,
    min: 1, max: 99, integer: true, stepper: { step: 1 } },
  { id: "cue", label: "Cue", type: "text", required: true, default: "01:00:00:00",
    timecode: { frameRate: "25" } },
],
```

- `switch` labels are optional, at most 16 characters each.
- `segmented` needs 2 to 8 static choices and no `choiceProvider`.
- `stepper` needs `min`, `max` and a numeric `default` that is whole steps from `min`.
  A field cannot be both a slider and a stepper. `integer` also needs `module-fields-v2`.
- `timecode` rates are `23.976`, `24`, `25`, `29.97`, `29.97df`, `30`, `50`, `59.94`,
  `59.94df` and `60`. Drop-frame values use a semicolon, as in `01:00:00;00`, and skip
  the first frames of each minute except every tenth. An optional field may be empty.
  The same check is exported as `moduleTimecodeIssue` from `@hubble/module-sdk/timecode`.

## An empty number box that means something

A `number` field can say what its empty box reads with `blank`. Hubble shows the label in grey
while the box is empty. Use it for a limit, so the operator sees `Max` and not a number such
as 65536.

```ts
settings: [
  // A required number: the empty box is how Hubble draws 65536, and emptying it saves 65536.
  { id: "sourceLimit", label: "Sources to load", type: "number", required: true,
    default: 65536, min: 1, max: 65536, integer: true,
    blank: { value: 65536, label: "Max" },
    description: "Blank uses every source the router has" },
  // An optional number: emptying it saves no value, and the label names what that does.
  { id: "outputLimit", label: "Outputs to load", type: "number", required: false,
    default: null, min: 1, max: 64, blank: { label: "Max" } },
],
```

- Requires `module-number-blank-v1`. A Hubble without it refuses the package, so keep
  the field a plain number in a version meant for older Hubbles.
- A field with a numeric `default` needs `value`, a number the field allows. A field whose
  `default` is `null` takes no `value`. `label` is at most 40 characters.
- Hubble never refuses a number typed into such a box. One above `max` is used as `max`,
  and one below `min` as `min`; the box shows what is used once the operator leaves it.
- For forms: settings, column settings and a page's controls. Not for action or feedback
  fields or table columns, which are grid cells, and not with `slider` or `stepper`.
- With `value`, the saved value stays a number, so the module reads it as it always did
  and nothing needs migrating.

The stored value is the field's plain type, so adding an option to an existing field
needs no data migration. Hubble shows each change at once and calls the owning form
once per flip, press or valid entry. A control on a setting saves like any other
setting, so **each change restarts the module instance** unless the package declares
`settingsUpdate: "live"`. For a value an operator changes while a device is running,
mount the control and send a page command instead.

## Declare lamps and meters

```ts
{
  type: "status", id: "tally", label: "Tally",
  fields: [
    { id: "cam1", label: "CAM 1", display: { type: "lamp", states: {
      program: { tone: "red", label: "Program" },
      preview: { tone: "green", label: "Preview" },
      off: { tone: "off" },
    } } },
    { id: "audioL", label: "Audio L", display: { type: "meter", min: -60, max: 0,
      unit: " dB", zones: [{ from: -20, tone: "warning" }, { from: -6, tone: "failure" }] } },
  ],
}
```

The field ID is the key in the instance's published `values`. A lamp maps 1 to 16
state keys to `red`, `green`, `amber`, `blue` or `off`; booleans and numbers match their
text, as in `"true"`. A missing, stale or unmapped value shows as **Unknown**, hatched
and dashed, never as off. Publish nothing for a disconnected device rather than `off`.
A meter needs `min` below `max`; up to 4 ascending zones start inside the range and
run to the next zone or `max`. A non-number shows as unknown.

## Mount a control in a custom page

```ts
import { mountSwitch } from "@hubble/module-sdk/controls";

const record = await mountSwitch({
  root: element, // An empty element you own.
  label: "Record",
  getState: () => ({
    checked: local,
    confirmedValue: fromDevice, // Optional: shown apart from the value.
    pending: queue.pending, // Optional.
    error, // Optional: validation or unconfirmed feedback.
  }),
  onCheckedChange(checked) {
    local = checked; // Apply it now, or it snaps back.
    queue.push(checked);
  },
});
```

Every mount takes `root`, `label`, `getState`, an optional `className` and an optional
`onError`, and returns `{ refresh(), dispose() }`. Input controls also accept
`confirmedValue`, `pending`, `error`, `disabled` and `disabledReason` in their state.

Hubble draws every state of a control, so do not draw one of your own beside it:

- **Sending.** While `pending` is true the control keeps its look, a line runs along its bottom
  edge and "Sending…" shows after its label. The words take no line of their own: nothing
  below the control moves between a press and its result. The line runs only for `pending`; a
  `confirmedValue` that differs shows "Device: …" without it.
- **An error** stays until you clear it, on a line of its own under a stacked control.
- **Disabled.** Give `disabledReason` whenever you set `disabled`: a few words that say why
  ("Camera offline", "Locked by the director"). It is the control's tooltip and is read to a
  screen reader (`module-controls-disabled-reason-v1`; an older Hubble ignores it and still
  disables the control). A stepper's − and + say "Lowest value is …" and "Highest value is …" by
  themselves at the ends of the range.
- **Hover, pressed, keyboard focus** and the 120 ms colour change are Hubble's, and all motion
  stops when the person has asked the system for less.

| Mount               | State                                                         | Callbacks                                      |
| ------------------- | ------------------------------------------------------------- | ---------------------------------------------- |
| `mountSwitch`       | `checked`, `onLabel?`, `offLabel?`                            | `onCheckedChange(checked)`                     |
| `mountSegmented`    | `value`, `options: [{ value, label }]` (2 to 8)               | `onValueChange(value)`                         |
| `mountStepper`      | `value`, `min`, `max`, `step`, `unit?`                        | `onValueChange(value)`                         |
| `mountTimecode`     | `value`, `frameRate`, `required?`                             | `onValueChange(value)`, only when valid        |
| `mountButton`       | `pressed?`, `confirmedPressed?`, `detail?`, `tone?`           | `onPress(pressed)`, `onRelease()`              |
| `mountLamp`         | `value` (key or `null`), `states`                             | none                                           |
| `mountMeter`        | `value` (or `null`), `min`, `max`, `unit?`, `peak?`, `zones?` | none; `orientation` in the options             |
| `mountXYPad`        | `value: { x, y }`, `x` and `y` ranges with labels, `unit?`    | `onValueChange(point)`, `onValueCommit(point)` |
| `mountChoicePicker` | `value`, `valueLabel?`; `choices` in the options              | `onValueChange(value)`                         |
| `mountColorPicker`  | `value` (`#RRGGBB`); `favorites` in the options               | `onValueChange(value)`                         |

- `mountButton` takes `mode`: `"trigger"` reports one `onPress(true)` on release inside
  the button; `"momentary"` reports `onPress(true)` on press and exactly one
  `onRelease()`, including when the pointer leaves or focus moves; `"latching"` reports
  `onPress(next)` with the new held state. `tone` is `neutral`, `program`, `preview`
  or `healthy`.
- `mountXYPad` holds the operator's point through readback during a drag and commits
  once per gesture. Arrow keys move and commit; Shift moves in finer steps. Up is the
  top of the y range.
- `mountChoicePicker` takes a list or a provider `(query, signal) => choices`, the same
  as a spreadsheet choice cell. Typing on the button opens it with that text. Keep the
  provider's identity stable during unrelated feedback.
- `mountColorPicker` saves favourites through `favorites: { get, set }` in module-owned
  preferences, or for the page's lifetime without it. The picker shows them under
  Saved, beside recent colours, a palette and custom values. With
  `module-color-picker-v2` it also takes `allowNone` (shows None and reports `''`, which
  the state may then hold), `namedColors: [{ label, color }]` (at most 24 named chips,
  labels up to 32 characters) and `suggestions` (at most 32 colours under Suggested,
  most useful first). Invalid lists reject the mount.
- `showToast({ kind?, title, message?, undo?, actions? })` shows Hubble's toast inside the
  page and resolves to a handle whose `dismiss()` takes it away. With no `kind` (or
  `"neutral"`) it is a plain pill, `"success"` adds a tick, and `"failure"` is the failure
  card: a title, a line under it, and `actions` (the first outlined, the rest quiet). A
  failure with an action stays until dismissed; one with none fades after six seconds.
  `"failure"` is only for something the operator asked for that did not happen and cannot
  otherwise be seen; a refused or cleared value raises no toast
  ([when a failure toast is right](page-kit-toast.md#when-a-failure-toast-is-right)).
  Several failures at once are one card with a count and a list that opens inside it. With
  `undo` (`module-page-toast-undo-v1`, check `toastUndoSupported()`), the toast shows
  **Undo** and stays five seconds; while it shows, ⌘Z on the page outside typed text runs
  `undo` once, ahead of a grid's own undo. The pointer or focus holds a toast, and at most
  four pills show.
- `confirm({ title, message?, details?, confirmLabel?, cancelLabel?, danger? })` resolves
  `true` only from the confirm button. Cancel has focus first and Escape cancels. `details`
  lists what the action touches, one short line each. One dialog shows at a time, in the
  order asked for. The title says what will happen and `confirmLabel` repeats its verb
  ("Delete camera"). Always give one for a `danger` confirmation. Without it Hubble takes
  the word the title opens with ("Delete Camera 3?" gives "Delete"), and falls back to
  "Confirm" only when the title has no verb to take.
- Both are Hubble's own and a module cannot restyle them.
  [Toasts and confirmations](page-kit-toast.md) has every state, the wording of a failure
  and what not to write.

A mount rejects outside a custom page, on a host without the feature, and when the first
state is invalid. Each element takes one control. A later invalid state, or an
exception from your callbacks, goes to `onError` and the control keeps its last good
state. `getState` is read again after every callback. The runtime comes from the host at
`/api/module-controls/controls-v1.js`, adds nothing to your package and needs no extra
frame permissions.

## One line in a toolbar

A switch or a segmented control normally stacks: the label sits above a row of buttons,
and On or Off sits under the switch's track. In a toolbar that makes one control taller
than its neighbours. Pass `layout: "inline"` to `mountSwitch` or `mountSegmented` to put
the label, the control and its value on one line:

```ts
await mountSegmented({
  root: element,
  label: "Show last",
  layout: "inline",
  getState: () => ({ value, options }),
  onValueChange: (next) => {
    value = next;
  },
});
```

- The switch keeps room for the longer of its two labels, so flipping it moves nothing
  beside it.
- Status and error text floats under the control instead of adding a line, so an error
  never changes the toolbar's height.
- `layout: "stacked"` is the default and is what every existing page gets.
- In a `role="toolbar"`, a segmented control's segments are the toolbar's items, as the
  Button Matrix's view switch is one of its toolbar's: the toolbar's one Tab stop and its arrow
  keys reach every item before and after the segments, moving chooses nothing, and Space or
  Enter chooses. On its own the control is one Tab stop and its arrows choose. Nothing to write
  for either: the page calls `attachPage` ([the page kit](page-kit.md)).

This needs `module-controls-inline-v1` (Hubble 2.3.1). A Hubble without it ignores the
option and draws the control stacked, so a page that only looks better with it need not
require the feature. Require it when the page's layout depends on the single line.

## Who owns what

Each control owns presentation and interaction. It shows a change at once without
waiting for you. The module owns validation, serializing commands and readback:

- Apply a change in its callback straight away and call nothing else first.
- Keep one command in flight per value and collapse unsent values to the newest.
  `examples/custom-controls` has a tested queue to copy.
- Keep the device's value in `confirmedValue`, apart from the local value. An older
  readback must never overwrite a newer local edit.
- Read the device with `page.state()` before mounting, so a reopened page never shows a
  stale value first.
- When a command fails, keep the latest local value and set `error`. Report a failure
  only for the newest value.
- Keep controls editable during background sync. Set `disabled` only for a real access,
  availability, dependency or firmware restriction.
- Ask with `confirm` before anything destructive, and send nothing on Cancel.

## Test it

Run the page in the full renderer with a backend slow enough to hold a reply. These are
the cases that fail in practice:

- Two flips, steps or choices while a command is held. Both show at once, and the device
  ends on the newest value.
- A readback arriving during an XY drag. The thumb stays under the pointer.
- A rejected command. The value stays, the error shows, and the next edit clears it.
- A momentary button released outside itself, by key, and on blur. Exactly one release.
- A lamp whose value is missing. It shows Unknown, not Off.
- Cancel on a confirmation. Nothing is sent.
- Leaving the page and coming back. The first value shown is the device's.
- A declared control on a setting. Each change starts a new worker generation, so check
  that the restart is acceptable.

## Style it

Set tokens on a control or any ancestor. Colors can be hex, RGB, HSL, CSS variables or
`light-dark()` values. Do not style internal class names; only these tokens and
`color-scheme` are API.

| Token                                                                                                                                | Controls                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `--control-label-color`, `--control-muted-color`, `--control-strong-color`                                                           | Text                                                      |
| `--control-surface-color`, `--control-hover-color`, `--control-selected-color`                                                       | Backgrounds                                               |
| `--control-line-color`, `--control-line-strong-color`                                                                                | Borders                                                   |
| `--control-focus-color`                                                                                                              | Keyboard focus ring                                       |
| `--control-error-color`, `--control-pending-color`                                                                                   | Error and sending feedback                                |
| `--control-busy-color`                                                                                                               | The line that runs while a command is on its way          |
| `--control-hit-size`                                                                                                                 | Interactive height, `28px`, at least `44px` for touch     |
| `--switch-on-color`, `--switch-off-color`, `--switch-thumb-color`, `--switch-thumb-off-color`                                        | Switch                                                    |
| `--segmented-selected-color`                                                                                                         | Selected segment                                          |
| `--button-width`, `--button-height`, `--button-program-color`, `--button-preview-color`, `--button-healthy-color`                    | Buttons                                                   |
| `--button-lit-ink-color`                                                                                                             | Text on a lit button; set it with a dark fill of your own |
| `--lamp-red-color`, `--lamp-green-color`, `--lamp-amber-color`, `--lamp-blue-color`, `--lamp-off-color`                              | Lamps                                                     |
| `--meter-fill-color`, `--meter-warning-color`, `--meter-failure-color`, `--meter-track-color`, `--meter-thickness`, `--meter-length` | Meters                                                    |
| `--xy-width`, `--xy-aspect`, `--xy-thumb-color`                                                                                      | XY pad                                                    |
| `--picker-width`                                                                                                                     | Choice picker button                                      |

Every default is Hubble's own look. From `module-theme-design-v1` on, a control on a page
that links [Hubble's stylesheet](theme.md) reads that look by name, so it matches the same
control in Hubble and follows a later change to Hubble's look with no change to the module:

- An off switch shows a ring (`--hubble-switch-off-ring`), so its state does not rest on the
  knob alone.
- A segmented control is the app's own: a 26 px pill track with 2 px of room and an inset ring,
  22 px segments with 10 px at each side, the chosen one lit, the same as the view tabs. It is
  as tall as the buttons and fields beside it in a toolbar; it was 30 px until December 12, 2026.
  Under a coarse pointer (a touch screen) it keeps the 44 px track and 40 px segments it always
  had there.
- `mountButton`, a toast's **Undo** and "Try again", and the buttons of `confirm` are pills.
  The confirming button is Hubble's main action, and the one that confirms a delete is solid
  red.
- Boxes that hold a value (stepper, timecode, pickers) match Hubble's dropdown.

Link the stylesheet and set none of these tokens unless the page has a reason of its own. A
token you set still wins. A page that does not link the stylesheet, and any page on an older
Hubble, gets the values the controls had before. Tally red and green and a lamp's colours
are the device's, not Hubble's, and never change with Hubble's look.

Hubble's look is dark. On a light page, set `color-scheme: light` on the control: it keeps
its own light values. Keyboard support is built in, and a busy control keeps its look.
