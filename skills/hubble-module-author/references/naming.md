# Names, wording and where messages go

Operators move between modules all day, so the same thing should be called the same
thing everywhere. These rules cover labels a module declares and text it draws. A label
is presentation and an ID is the contract: change a label freely, never an ID.

## Connection settings

| Setting             | Label                  |
| ------------------- | ---------------------- |
| Address of a device | `Host or IP address`   |
| Its port            | `Port`                 |
| How long to wait    | `Request timeout (ms)` |
| Wait between tries  | `Reconnect delay (ms)` |

Use `IP address` only where a host name does not work. Qualify `Port` only when a module
has two different ports. Fields in a settings form or the Advanced editor use a capital
on the first word only.

## Button Matrix columns

Column headings take a capital on each main word, as Hubble's own do (`Button Text`,
`Text Color`). Use these names for the shared columns:

| Column                         | Heading          |
| ------------------------------ | ---------------- |
| Whether the row runs           | `Enabled`        |
| What the row does              | `Action`         |
| Whether the button shows state | `Feedback`       |
| The colours it shows           | `Feedback Color` |

Name a module's own columns after the thing they hold: `Camera Number`,
`Cyanview Controller`, `FS-HDR Target`.

## Action choices

Start with the verb and use a capital on the first word only: `Select camera`,
`Lock grid`, `Set HDR transform`. An empty required cell prompts with `Choose action`.
`No action` is a real choice that does nothing; do not use it as a prompt.

Before renaming a choice in an older module, search Hubble for the old text. Built-in
adapters still carry some choice labels for saved rows, for example Light Encode's
`Record / Stop All`. Renaming those in the module alone leaves saved buttons unmatched.

## Status words

For a device: `Online`, `Offline`, `Connecting` and `Not checked`. A value Hubble has
not confirmed is `Unknown`, never `Offline`. `Ready` is Hubble's word for a module that
is running; a module can be Ready while its device is Offline. A module that waits for
traffic says `Listening on` a port, or `Listening to` a broker or topic.

## Errors never move the page

An error must not push the page down or move a column. Show it in a place that is
always there and keeps its size:

- the status mark in the page's top corner,
- a bottom line of fixed height,
- the cell the error belongs to,
- Hubble's fading toast (`showToast`), or
- a list that floats over the page and opens only when asked for.

Do not insert a strip above a sheet, a line above a button, or a panel that narrows the
sheet. Counts, busy labels and field errors follow the same rule: keep a count visible
at zero, keep a button's label while it works, and reserve the line under a field.
Check it by measuring positions before and after each state, not by eye.

## Delete leaves a cell blank

Delete, Backspace and Cut send an empty value to every selected cell that can be edited.
Take it: a blank is the operator leaving something unconfigured, not a wrong value. Save
it like any other edit. Do not refuse it, do not keep the old value behind a refused
draft, do not fail the save, and do not hold a Send or a Save for the other rows.

- **A blank that changes nothing**, such as a name, is plain blank
  ([spreadsheet controls](spreadsheet-controls.md#a-blank-cell)).
- **A blank the row cannot work without**, such as a route's output or a camera's address,
  is still saved. Return `invalid` on the blank cell with what the blank costs ("Output is
  not set, so this camera is not routed"): Hubble draws the failure outline and says the
  reason under the pointer or the keys. Say the same on the status line for the cell just
  left blank, and in the row's own status ("Not set up · no Output"). The row leaves that
  part undone until the cell is filled in, and the rest of the sheet works as before.
- **Never read a blank as a number.** Keep it apart in what you save (`null`, not `0` and
  not the default), and have the backend skip what needs it. A blank output is no output.
- A name may be blank even where it tells things apart: call a nameless thing by its
  place, such as `Preset 3`, wherever it is named. A field that truly cannot be blank is
  rare. Leave such a cell as it is on Delete, and raise nothing.

Raise no failure toast for any of it.

## A refused cell is said once

A value typed wrong (letters in a number, a choice that does not exist) is still refused,
and said in two places, both where the operator is looking, and nowhere else:

- the cell itself: return `invalid` with the reason, and Hubble draws the failure outline
  and says the reason under the pointer or the keys;
- the page's status line, in the same words.

Raise no failure toast for it. A toast is for something that failed after the edit was
taken: a save the workspace refused, a command the device turned down. Never say a save
failed (`The plan could not be saved`) when nothing was sent to be saved.

The reason names the field and what to enter: `Output is a whole number from 1 to
65536`, `On-air lamp is one of Default, Tally 1 or Text`. Never start it with the typed
text alone: when the text is empty the operator reads a sentence with no subject.

## Dropdowns

Only Hubble's dropdown, never the system's. A plain `<select>` on a page that links
Hubble's stylesheet already opens Hubble's list ([Hubble's look](theme.md)); in a sheet
cell, declare `choices`. Every list follows the same rules:

- the chosen row carries a tick at the right;
- rows are 30 px tall;
- a list of more than ten choices shows a search box, and a shorter one narrows as you
  type;
- groups carry a small label above them.

Rows where several can be on at once are tick boxes, with the tick at the left.

## Buttons that work for a while

A button keeps its label and its width while it works. Do not swap `Save changes` for
`Saving…`: the shorter label makes the button narrower and moves its neighbours. Mark it
busy, give assistive technology the working text, and show progress in a place that is
already there. On a page that uses [the page kit](page-kit.md), busy on a button is Hubble's
spinner and a verb (`aria-busy="true"` with `data-busy-verb="Sending"`), at a width Hubble
holds; the line along a bottom edge is for a region that is not a button.

Buttons, menu items and dialog titles take a capital on the first word only: `Save
changes`, `Add action column`. Names of things keep theirs: `Button Matrix`, `Status Log`.

## Empty lists

`No <things> yet` when nothing exists, and `No <things> match your search` when a search
finds nothing. No full stop on a one-line message.

## Sizes and hints

Controls come in three heights and one corner; take them from [Hubble's look](theme.md)
and add no fourth. A hint on hover is Hubble's own, not the system's: in Hubble a plain
`title` becomes one. A module page is a separate document, so keep a hint short enough to
read at a glance and never put something the operator needs only in a hint.

## A page a module draws itself

Keep the toolbar in this order, leaving out what the page does not have:

1. `Add <thing>`, then a count box named after the thing (`Cameras`, `FS-HDRs`).
2. `Refresh all`, `Send all` and `Pending sends`.
3. View options: layout, text size, expand and collapse, columns.
4. Details.

`Remove` takes something out of Hubble and leaves the device alone. `Delete` changes
the device. `Clear` empties values or hides something from view. Say which in the
confirmation.
