# Toasts and confirmations

Part of [the page kit](page-kit.md). Hubble draws every toast and every confirmation on a module
page. You call a function and write the words; you write no markup and no CSS for them.

```ts
import { confirm, showToast } from "@hubble/module-sdk/controls";
```

| The operator needs to know                     | Call                                                      | Hubble draws                                 |
| ---------------------------------------------- | --------------------------------------------------------- | -------------------------------------------- |
| Something was done                             | `showToast({ title })`                                    | A plain pill                                 |
| Something was done and it worked on the device | `showToast({ kind: "success", title })`                   | The pill with a tick                         |
| Something was done and can be put back         | `showToast({ title, undo })`                              | The pill with **Undo**                       |
| Something asked for did not happen             | `showToast({ kind: "failure", title, message, actions })` | The failure card                             |
| A destructive command is about to run          | `await confirm({ title, details, danger: true })`         | A dialog with Cancel and the confirming verb |

A toast is for something that just happened. A condition that lasts (a device that is offline,
a page that could not load) belongs on the page, as a status or a notice from
[the page kit](page-kit.md), not in a toast that fades.

## When a failure toast is right

`showToast({ kind: "failure" })` is only for something the operator asked for that did not
happen and that they could not otherwise see: a save that failed, a device that refused a
command, a file that could not be read.

A value you refuse and a cell or field the operator cleared are not failures. Raise no toast for
them, neither the failure card nor a plain pill:

| What happened                                                                      | Show it                                                                                                               |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A value typed, pasted or filled that you refuse                                    | `invalid: "<reason>"` from `getCell`: the cell red with its reason under it. The same words in the page's status line |
| A value that works but should be looked at                                         | `attention: "<reason>"` from `getCell`: the cell yellow. The same words in the status line                            |
| A cell cleared with Delete, Backspace or Cut                                       | Save the blank. It is unconfigured, not broken. Mark it `invalid` only when its row cannot work without it            |
| A setting or a field refused as not valid                                          | `aria-invalid="true"` and the reason at the field ([controls](page-kit-controls.md))                                  |
| A control that cannot work yet                                                     | Switch it off (`disabled`, or `disabledReason` on a cell) and say why beside it. Do not answer the press with a toast |
| A save that failed, a device that refused a command, a file that could not be read | The failure card                                                                                                      |

- A page with no status line shows a refusal at the cell or field alone.
- The title says what failed. Say "could not be saved" only when a save was tried and failed,
  never over a value that was not sent to be saved.
- [The sheet](page-kit-sheet.md#states-a-cell-can-say) has every cell state.

Hubble's owner set this rule on December 14, 2026: something misconfigured makes its cell red or
yellow, and not everything needs a toast. Until then one refusal was said in up to four places.

## A failure

```ts
showToast({
  kind: "failure",
  title: "Couldn't send Gain to Device 2",
  message: "No answer after 3 s. The change is still marked Not sent.",
  actions: [
    { label: "Try again", onPress: () => send(change) },
    { label: "Open Status Log", onPress: openLog, keepOpen: true },
  ],
});
```

Hubble draws a card on the Undo pill's surface: a failure edge beside the title and the line
under it, then the actions, with a round close at the top right. It is the same card HubDash
shows when one of its own edits fails.

- **`title`** says what failed and where. **`message`** says why, and what happened to the
  change or what to do next. Both wrap; neither is cut off.
- **`actions`** are what the operator can do about it. The first is the outlined button, the
  rest are quiet words. Pressing one takes the card away as it runs; give `keepOpen: true` to
  an action that only opens something, so the failure is still there to act on.
- **With an action the card stays** until the operator presses an action or the close.
  **With none it fades after six seconds**, and a quiet line under the words runs out over that
  time. The time waits while the pointer moves on the card or focus is in it; a card that moves
  under a pointer at rest (beside a side panel the page opens) is not held.
- **Several failures showing at once are one card**: a count ("3 problems"), the newest failure
  named under it, and **Show 3**, which opens the list inside the card, six rows high at most.
  Each row is one failure's title with its message beside it. When every failure offers the same
  first action, the card offers it once for all of them ("Try all again"). The close takes all of
  them away.
- **The list opens larger** from the button beside the count ("Expand the list"): the whole list
  over the page, as a dialog at its wide size, never larger than the window, with the count, the
  close and "Try all again" kept in view while the rows scroll, and the newest failure named
  beside the count. There each message shows whole, under its title when the two do not fit on
  one line. In a short window, where the card
  can show only a row or two, this is how the operator reads them all. Escape or "Shrink the
  list" goes back. Failures you report or `dismiss()` while it is open join or leave it; with one
  left it goes back to the card. A toast's Undo under it waits until the operator goes back. You
  write nothing for it.
- `undo` on a failure is its first action and expires after five seconds, as every Undo does.

### Writing a failure

Say what, where, and what to do, in the operator's words.

| Write                                                                                          | Not                                    |
| ---------------------------------------------------------------------------------------------- | -------------------------------------- |
| "Couldn't send Gain to Device 2" / "No answer after 3 s. The change is still marked Not sent." | "Error" / "Request failed (ETIMEDOUT)" |
| "Couldn't save Name on Device 1" / "Change put back. Enter the name again to retry."           | "Something went wrong"                 |
| Action: "Try again"                                                                            | "OK", "Retry?", "Click here"           |

- The title is a sentence without a full stop. The message is one or two short sentences.
- Name the thing the operator sees (the field's label, the device's name), not an internal ID.
- Say what happened to the edit: put back, still marked Not sent, or kept.
- An action's label is a verb and its object. Use the same words every time ("Try again"), so
  several failures can share one button.
- Report each failure once, in the toast. Write no banner and no extra line of your own for it.
  What the thing itself shows stays: a cell the device refused keeps `invalid`, a change that
  did not go keeps Not sent.

When a save fails, put back only that change, leave every other edit as it is, and show
the failure. The page stays usable the whole time: do not block it while a save is waiting.

## A pill

```ts
const toast = await showToast({
  title: "Removed Device 3",
  undo: () => restore(device),
});
// Later, if it no longer applies:
toast.dismiss();
```

- No `kind`, or `kind: "neutral"`, is a plain pill. `kind: "success"` adds a tick.
- A pill fades after six seconds, five with `undo`. The pointer or focus holds it.
- With `undo` the pill shows **Undo**, and ⌘Z anywhere on the page outside typed text runs it
  once, ahead of a grid's own undo. After the pill has gone, your own undo applies.
- At most four pills show; the oldest leaves first. `actions` are for failures only.

## Where they sit

Hubble puts toasts in one column at the bottom right of the page: the failure card on top, the
pills under it, newest lowest. The card never covers a pill and a pill never moves when the
card's list opens.

The column stays 12px above the strip at your page's bottom: a `data-hubble-strip` (toolbar,
actions or footer, see [strips](page-kit-strips.md)) that is under the column and that the
column would otherwise overlap, on the window's bottom edge or a few pixels over it, and any
strip stacked above that one. Hubble measures it where it is drawn and follows it as it appears,
goes, wraps to a second row, moves (a bar of yours under it shown or hidden) or the window
changes, in the frame of the change, so a failed save or an Undo never covers the buttons at the
strip's right end (a router's Take).
A bar at the bottom that is not one of the kit's strips gets the same with
`data-hubble-toast-above` on it; that mark works wherever the element is, so put it only on what
sits at the bottom. With neither, the column is 12px above the window's corner: leave that
corner free of anything the operator must reach while a toast shows. You never place the
column: a rule for it changes nothing.

While a side panel (`mountSidePanel`, see [overlays](page-kit-overlays.md)) is open where the
column sits, the column stands 12px to the left of the panel, so the panel's body and its footer,
with the panel's main button at its right end ("Send all"), stay clear. A window too narrow to
hold the column beside the panel keeps it at the right and lifts it 12px above the panel's
footer instead. Hubble follows the panel as it opens, closes and as the window changes, in the
frame of the change. Keep the panel's commands in its `footer`; you need write nothing else.

## States and the keyboard

| State                | What the operator sees                                                           |
| -------------------- | -------------------------------------------------------------------------------- |
| Rest, hover, pressed | Each button has its own fill for the three; nothing in the toast changes size    |
| Focus                | Hubble's focus ring on the button                                                |
| Waiting              | The pointer or focus is on the toast: the time, and the card's line, stand still |
| Leaving              | A short fade                                                                     |
| Reduced motion       | The toast is there at once and gone at once; the line is not drawn               |

- The toasts are the last stop in the page's Tab order. Enter or Space presses a button.
- The list opened larger takes the keyboard (the arrows and End scroll it) and keeps it until
  the operator goes back; then the keyboard is on the button that opened it.
- When a toast leaves while focus is inside it, focus goes back to where it came from: the
  field or cell the operator was in.
- A failure is announced as an alert, a pill as a status. Each toast is announced once.
- A toast has no disabled, busy, selected or invalid state. If a retry is running, the card
  has already gone; show the next failure as a new toast if the retry fails too.

## Confirm

```ts
const sure = await confirm({
  title: "Delete 3 presets?",
  message: "They are removed from Device 1.",
  details: ["Preset 1", "Preset 2", "Preset 3"],
  confirmLabel: "Delete presets",
  danger: true,
});
if (!sure) return; // Send nothing.
```

- **`details`** lists what the action touches, one short line each. Six rows show and a longer
  list scrolls inside the dialog, where the keyboard can reach it.
- **`size: "wide"`** makes it 760px, a dialog's wide size, for a list the operator reads before
  pressing; the default is `"normal"` (380px). Any other size is refused, as `mountDialog`
  refuses it. Neither is wider than the window less 24px each side.
- The title says what will happen and `confirmLabel` repeats its verb. Always give one for a
  `danger` confirmation. Without it Hubble takes the word the title opens with.
- Cancel has focus first, so Enter alone never confirms. Escape cancels. Tab stays inside the
  dialog, and focus returns to what opened it.
- One dialog shows at a time on a page, in the order they were asked for. A failure list the
  operator opened larger counts as one: a confirmation or a dialog you ask for while it is open
  shows when the operator goes back, and ⌘Z runs no Undo while it is open.

## What not to write

- No element with `role="alert"`, no `alert()`, and no banner or red text of your own. A
  failure is `showToast({ kind: "failure" })`, a refused value is the cell's `invalid` or the
  field's `aria-invalid`, and something that lasts is a notice.
- No toast, card or pill, for a value you refused or a cell the operator cleared
  ([when a failure toast is right](#when-a-failure-toast-is-right)).
- No `data-hubble-toast…` attribute and no CSS that names one. Hubble draws these, and the
  declared exception does not apply to them: there is no element of yours to put it on. The one
  mark of this family that is yours is `data-hubble-toast-above`, on a bar of your own.
- No rule for Hubble's toast column (`.hubble-toasts`, `[data-hubble-controls-layer]`) to keep
  it off your bottom bar. Use a strip, or mark the bar.
- No timer of your own to remove a toast. Keep the handle and call `dismiss()` only when the
  toast no longer applies.
- No copy of the toast for a Hubble without the page kit. A page that uses the kit requires it.
- No `title` that is a code or a stack trace, and no toast for something that did not change
  ("Nothing to send").

The validator reports a hand-written `data-hubble-toast` mark as an error (`kit-own-toast`), a
rule for the toast column as an error (`kit-toast-placement`) and a hand-written `role="alert"`
as a warning (`kit-own-alert`).
