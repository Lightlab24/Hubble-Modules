# Page kit: dialogs, panels, popovers, menus and tooltips

Everything that opens over a module page comes from [the page kit](page-kit.md). Hubble draws
it, moves focus into it and back to the button that opened it, handles the keys, and names it
for assistive technology. The page supplies the words, its own body element and what a press
does. A page writes no CSS for any of these, and no `role="dialog"`, `role="menu"` or
`role="tooltip"` of its own: the validator fails those.

```ts
import {
  mountDialog,
  mountMenu,
  mountPopover,
  mountSidePanel,
  promptForm,
} from "@hubble/module-sdk/page-kit";
```

## Which one

| The operator needs to                                         | Use                                                           |
| ------------------------------------------------------------- | ------------------------------------------------------------- |
| Say yes or no to one sentence                                 | `confirm` (see [toasts and confirmations](page-kit-toast.md)) |
| Type a few values, then run one command                       | `promptForm`                                                  |
| Do something in the page's own element before going on        | `mountDialog`                                                 |
| Keep a list or detail open beside the work, such as Not sent  | `mountSidePanel`                                              |
| Read a short note or press one or two buttons about a control | `mountPopover`                                                |
| Pick one command from several, or tick what is shown          | `mountMenu`                                                   |
| Learn what a control does, or why it cannot be pressed        | `data-hubble-tip`                                             |

A dialog stops the page until it is answered. Use it only when the operator must answer before
anything else can happen. A side panel, a popover and a menu never hold focus in.

## A form in a dialog

```ts
const values = await promptForm({
  title: "Add device",
  submitLabel: "Add device",
  busyVerb: "Adding",
  fields: [
    { id: "name", label: "Name", required: true },
    {
      id: "address",
      label: "Address",
      hint: "Four numbers with dots between them",
      validate: (value) =>
        isAddress(String(value)) ? null : "Enter all four parts of the address",
    },
    {
      id: "port",
      label: "Port",
      type: "number",
      min: 1,
      max: 65535,
      value: 9000,
    },
    { id: "password", label: "Password", type: "password" },
    {
      id: "mode",
      label: "Mode",
      type: "select",
      value: "follow",
      choices: [
        { value: "lead", label: "Lead" },
        { value: "follow", label: "Follow" },
      ],
    },
  ],
  onSubmit: async (given) => {
    const taken = await addDevice(given);
    return taken
      ? { name: `${String(given.name)} is already on this page` }
      : undefined;
  },
});
if (values === null) return; // The operator cancelled.
```

- `fields` take `type: "text" | "number" | "password" | "select"` (default `text`), `value`,
  `placeholder`, `hint`, `required`, `min`, `max`, `step` for a number, `choices` for a select,
  and `validate(value)`, which returns the reason a value cannot be used or `null`.
- The result holds each value by field id. A number field gives a number.
- A value that cannot be used stays typed. Its box is marked, the reason sits under it, and
  focus goes to the first such box. The reason leaves as soon as the value is changed.
- `onSubmit` runs with valid values before the dialog closes. While its promise is pending the
  submit button shows a spinner and `busyVerb`, keeps its look and its width, and nothing else
  in the dialog moves. Return an object of reasons by field id to keep the dialog open with
  those boxes marked. Throw to keep it open with the error's message shown in the dialog, so
  write that message for the operator: what failed and what to do.

## A dialog around the page's own element

```ts
const dialog = mountDialog({
  title: "Choose a project",
  body: projectList, // the page's own element
  actions: () => [
    {
      id: "open",
      label: "Open project",
      busyVerb: "Opening",
      disabledReason: chosen ? undefined : "Choose a project first",
      onPress: () => openProject(chosen),
    },
  ],
  onClose: (result) => {
    // "open", or null for Cancel and Escape
  },
});
// After the page changes what an action needs:
dialog.update();
```

- A dialog is 380px wide. `size: "wide"` makes it 760px, for a review the operator reads
  before pressing, such as a table of what will change; `promptForm` and `confirm` take the same
  `size`. There is no other width: never set one. Either is never wider than the window.
- Hubble draws Cancel itself, first. `actions` are the page's commands, with the primary one
  last. `kind` is `main`, `other`, `quiet` or `danger`; the last action is `main` unless it
  says otherwise.
- `onPress` may return a promise. While it is pending the button is busy: Hubble's spinner
  and the action's `busyVerb`, at the width the button already had. Give every action that
  returns a promise a `busyVerb`; without one the spinner stands beside the label. Returning or
  resolving `false` keeps the dialog open; anything else closes it. A rejection keeps it open
  and goes to `onError`.
- `disabledReason` makes the action unavailable and shows the reason as its hint, under the
  pointer and on keyboard focus: the action stays a Tab stop so the reason can be reached.
- `danger: true` is for a dialog whose command destroys something. Focus starts on Cancel, so
  Enter alone destroys nothing, and the last action is drawn in the danger ink.
- `dialog.closed` is a promise of the pressed action's id, or `null`. `dialog.close()` cancels.
  `dialog.dispose()` takes the dialog away without calling `onClose`.
- Hubble puts `body` in the dialog. Write `data-hubble-dialog-text` on a paragraph of plain
  explanation inside it; lay the rest out with the kit's fields.

What the operator gets: focus starts on the first box (or on Cancel when `danger`), Tab stays
inside, Enter in a box presses the last action, Escape cancels, a press on the veil does
nothing, and focus returns to the button that opened the dialog. Two dialogs asked for
together show one after the other, and so do a dialog and a `confirm`: the page shows one
modal at a time, in the order they were asked for.

## Side panel

```ts
const panel = mountSidePanel({
  root: workArea, // the region the panel lies over
  title: () => `Not sent (${pending.length})`,
  body: pendingList,
  footer: pendingButtons,
  opener: notSentButton,
  onClose: () => {},
});
```

- The panel lies over the right edge of `root` and never resizes it, so nothing under the
  pointer moves when it opens. Give `root` room for it; do not shrink the sheet beside it.
- `opener` is the button that opens and closes it. Hubble listens for its press and writes
  `aria-expanded` and `aria-controls` on it. Do not toggle the panel from the page's own click
  handler as well.
- `title` may be a function; `panel.update()` reads it again. `body` scrolls; `footer` is the
  strip at the bottom, usually the panel's buttons, primary last.
- It closes by Escape (with focus in the panel or on the opener), by its close button and by
  the opener, and focus returns to the opener. A press outside leaves it open, because the
  operator works beside it; pass `closeOnOutsidePress: true` for a panel that is only glanced
  at.
- `panel.open()`, `panel.close()`, `panel.toggle()` and `panel.isOpen()` are there for the
  page's own reasons to show it, such as the first change that has not been sent.

### A docked side panel

A panel the operator works with beside the sheet, such as a router's "Levels to change" beside
its Matrix, docks instead of lying over it:

```ts
const levels = mountSidePanel({
  root: work, // the region it docks in; its other children are the content it pushes
  dock: true,
  width: 220, // CSS pixels; Hubble's 320 when left out
  open: view.levelsOpen, // the page's saved state; folded when false
  title: "Levels to change",
  body: levelTicks,
  footer: legend,
  opener: levelsButton, // the toolbar's "Levels: Video, Audio 1" button
  onOpenChange(open) {
    view.levelsOpen = open; // save it
  },
});
```

- Hubble lays `root` out as a row while the panel is mounted, folded or not: the panel at the
  right, the region's height, and the content (the region's other children, usually the box the
  sheet scrolls in) takes the room it leaves. Write no `display` for `root`; give the content
  only its own placement. The content stays yours: a sheet's frame with `position: relative`
  and its scroller at `inset: 0` can stand straight in `root`, and so can the box the sheet
  scrolls in, with Hubble's pinch on it. No wrapper round it is needed.
- Its heading's button folds it ("Fold Levels to change", a chevron), and the content takes the
  room back in the same frame. `opener` unfolds and folds it. Unfolding leaves the keyboard where
  it was; folding with the keyboard in the panel puts it on the opener. Escape and a press
  outside are the page's while it is docked.
- `onOpenChange(open)` is told after every open and fold, by the operator or by your own
  `open()`, `close()` or `toggle()`: save it, and pass it back as `open` when the page opens.
- **In a window 760px wide or narrower** it lies over the region's right edge as a panel that is
  not docked does: its close button, Escape and the keyboard moved into it. It changes form where
  it is, open or folded, as the window crosses that width; nothing of the page changes.
- No shadow: it is part of the page. Hubble slides it in and out when the operator unfolds or
  folds it (not when the page opens with it open, and not under reduced motion). Do not shrink or move the content yourself.

## Popover

```ts
mountPopover({ anchor: alertsButton, body: alertsNote, label: "Alerts" });
```

```html
<div id="alerts-note">
  <strong data-hubble-popover-title>Device 2 is not answering</strong>
  <span data-hubble-popover-text
    >It stopped answering at 14:02. Its changes wait until it answers.</span
  >
  <button type="button" data-hubble-button="other">
    Open Module Connections
  </button>
</div>
```

A press on `anchor` opens it under the button, with focus on its first control. Escape, the
button again, a press outside, or Tab out of it closes it. Escape closes it also when the
keyboard is on nothing, as after your page redrew the control that had focus in it: then the
popover or menu opened last closes. With the keyboard on its button, Escape closes it there,
and Tab or Shift+Tab closes it and goes on to the next or the one before, as Hubble's own
popovers do. `align: "end"` lines it up with the button's trailing edge,
exactly, also while it arrives: it grows from its corner at the button.

It is 260px wide. A body that needs more asks for it in the mount, in CSS pixels, and Hubble
writes it on the popover; never wider than the window less 8px each side:

```ts
mountPopover({
  anchor: savedButton,
  body: savedList,
  label: "Saved devices",
  width: 640,
});
// Or as wide as its body asks, between two widths:
mountPopover({ anchor, body, label, minWidth: 200, maxWidth: 420 });
```

Write no rule that names `data-hubble-popover`, and do not set the width on the mounted
`element`'s style: the width is the mount's option, as the validator says
(`kit-drawn-overlay-mark`).

## Action menu

```ts
mountMenu({
  anchor: columnsButton,
  groupLabels: { show: "Show in each lane" },
  items: () => [
    {
      id: "value",
      label: "Value",
      group: "show",
      checked: shown.has("value"),
      onSelect: toggleValue,
    },
    {
      id: "reported",
      label: "Reported",
      group: "show",
      checked: shown.has("reported"),
      note: "Read-only",
      onSelect: toggleReported,
    },
    {
      id: "open",
      label: "Open every lane",
      group: "lanes",
      onSelect: openEveryLane,
    },
    {
      id: "fit",
      label: "Fit to window",
      group: "lanes",
      disabledReason: fits ? "Already fits" : undefined,
    },
    {
      id: "reset",
      label: "Reset column widths",
      group: "reset",
      danger: true,
      onSelect: resetWidths,
    },
  ],
});
```

- `group` keeps items together, with a line between one group and the next. A group has a
  heading only when `groupLabels` names one.
- `checked` makes the item a tick box, for a menu where several can be picked. Choosing it
  leaves the menu open and reads `items` again, so return the new state from the function. Any
  other item closes the menu. A menu of `checked` items is how a page picks several of a list
  outside a sheet; in a sheet's cell, use
  [a multi-choice cell](page-kit-sheet.md#several-choices-in-one-cell). Hubble draws every tick
  box with the check box's circle, the one Button Tally's checklist and a multi-choice cell's
  list have: an empty ring until it is ticked, then green with a white tick, so each row shows
  it can be picked. Every row of a menu with a tick box keeps the circle's slot, so the words
  line up. The page draws nothing for it.
- A menu where one thing is picked has no tick boxes: say which is chosen in the item's `note`
  (`"Chosen"`), and let choosing an item close the menu as a command does. The circle always
  means "pick any".
- `closeAfterPick: true` (on the menu's options) closes the menu when a tick box is ticked, as
  on a command, with focus back on the button; taking a tick off leaves it open. Use it for a
  list where several may be picked but one usually is, so the common pick is one press and a
  swap is two in one visit.
- `note` is quiet text at the trailing edge: a shortcut or a value.
- `status` says how what an item names is doing, such as a device that is online:
  `{ tone: 'failure', text: 'Offline' }`. It needs `module-choice-status-v1`. Hubble draws the status dot before the
  label, and the text at the trailing edge unless the tone is `healthy`. Always give the text: a
  screen reader says it for a healthy dot too. An older Hubble ignores it.
- `disabledReason` keeps the item in the menu, reachable by keyboard, with the reason written
  on it. Do not leave a command out because it cannot run now.
- `danger` is for a command that destroys something. Put it last, in its own group.
- For a row's own menu, mount it on the row's button and call `menu.open({ x, y })` from the
  secondary press.

What the operator gets: a press, Down, Enter or Space on the button opens it; Up, Down, Home
and End move; typing the start of a name goes to it; Enter or Space chooses; Escape (also with
the keyboard on nothing), the button again, a press outside or Tab closes it; focus returns to
the button.

### A menu of many items: `search`

A menu the operator picks one of many from (a router's saved salvos: up to 256 of Hubble's and
32 of its own) gets Hubble's search field as its first row. Write no field of your own beside the
button and no filtering of your own: give the menu every item and `search`.

```ts
mountMenu({
  anchor: salvoButton,
  label: "Salvo",
  groupLabels: { hubble: "In Hubble", router: "On the router" },
  search: { label: "Search salvos" },
  items: () => [
    ...salvos.map((salvo) => ({
      id: salvo.id,
      label: salvo.name,
      group: "hubble",
    })),
    ...routerSalvos.map((salvo) => ({
      id: `r${salvo.number}`,
      label: salvo.name,
      group: "router",
      note: String(salvo.number),
      searchText: String(salvo.number), // found by its number too
    })),
    {
      id: "new",
      label: "New salvo",
      group: "actions",
      alwaysShown: true,
      onSelect: addSalvo,
    },
    {
      id: "rename",
      label: "Rename",
      group: "actions",
      alwaysShown: true,
      onSelect: rename,
    },
  ],
});
```

- `search: { label, placeholder?, match? }`. `label` names the field for assistive technology;
  `placeholder` is the field's quiet words (default: the label).
- What is typed narrows the menu to the items whose `label` or `searchText` holds it,
  NFKC-normalised in any case, with spaces round it not counted. `match(item, text)` replaces
  that test, for a page whose own list matches another way.
- `alwaysShown: true` keeps an item whatever is typed: a command such as New salvo or Rename.
  Such items stand at the menu's end, in their order, typed in or not.
- A group's heading shows only while the group has an item drawn. With no match, the menu says
  "No matches for '…'", quietly, with the `alwaysShown` items under it.
- The menu keeps the width it opened at while it narrows, and the field stays at the top while
  a long menu scrolls. A menu that did not fit whole under its button keeps its height too, so
  the field never moves while it is typed in.

What the operator gets: the keyboard is in the field when the menu opens, by a press or a key.
Typing goes to the field, also with the keyboard on a row (the resting pointer puts it there):
characters, Option ones too, Backspace and Delete, and a space while something is typed on the
row the resting pointer lit. Enter on a row chooses it, and so does Space on a row the arrow keys
reached, or with nothing typed; on a tick box Space ticks it. Down goes to the first row and Up
from it back to the field. Enter in the field chooses the first match that can be chosen, while
something is typed, and that row is lit. Escape with text clears it; Escape in the empty field
closes the menu with focus back on the button.

## Columns menu

A sheet's toolbar button that chooses which columns a folded column group keeps:

```ts
mountColumnsMenu({
  anchor: columnsButton,
  columns: () => [
    { id: "l1", label: "Video" },
    { id: "l2", label: "Audio 1" },
  ],
  kept: () => group.collapsedColumnIds,
  onChange(kept) {
    group = { ...group, collapsedColumnIds: kept };
    draw();
  },
});
```

- It is Hubble's menu ([action menu](#action-menu)) named "Columns", headed "Show when folded",
  with a tick box per column `columns` offers, ticked when `kept()` holds it. `heading` and
  `label` change the words.
- A tick leaves the menu open for the next and calls `onChange` at once with the whole new list:
  the IDs `columns` does not offer (a column always kept, such as "All") first as they were, then
  the ticked ones in the menu's order. Show it at once and save it, as for any edit; the menu reads
  `kept()` again for its ticks.
- `disabledReason` and `note` on a column work as on a menu item.
- The group's own header still has its "Shown when collapsed" menu on a secondary press; both
  change the same `collapsedColumnIds`. See
  [column groups](spreadsheet-controls.md#optional-expandable-column-groups).

## Tooltip

```html
<button
  type="button"
  data-hubble-button="quiet"
  data-hubble-tip="Reads every device again"
>
  Refresh all
</button>
<button
  type="button"
  data-hubble-button="main"
  disabled
  data-hubble-tip="Nothing to send"
>
  Send all
</button>
```

The words show after the pointer rests on the element, and at once when it takes keyboard focus.
Inside a sheet (`data-hubble-sheet`) they show only under the resting pointer, and a cell's
reason that a key brings up there puts them away; an element there that takes the keyboard is
described by them instead
([hints in a sheet](page-kit-sheet.md#hints-in-a-sheet)). Use it for what a control does when its
label cannot say it, and for why a control is disabled. Do not use the `title` attribute: the
system's hint waits a second and is not Hubble's. Do not put anything in a tooltip the operator
must read to work; it is not shown on touch.

## The button that opens something

Give every opener `data-hubble-key`, as for anything a redraw may replace:

```html
<button type="button" data-hubble-button="quiet" data-hubble-key="columns">
  Columns
</button>
```

When the page draws its toolbar again, the menu, popover or panel still belongs to the button
that carries the same key, and focus returns to that one. Mount once, not on every redraw.
Hubble writes `aria-haspopup`, `aria-expanded` and `aria-controls` on the opener; the page
writes none of them.

## Wording

- A title says what will happen, as a verb and its object: "Add device", "Remove Device 2?".
  Not "Confirm" and not "Are you sure?".
- The command repeats the title's verb: "Add device", "Remove device". Never "OK" or "Yes".
  Cancel is "Cancel", and Hubble draws it first.
- A busy verb is the command's own verb in progress: "Adding", "Sending". Never "Loading".
- A reason says what to do: "Enter all four parts of the address", "Choose a project first".
- Menu items are commands or things to show, in sentence case, with no trailing dots unless
  the item opens a dialog that asks for more.

## What not to write

- CSS for the look, size, colour or motion of any of these. Place the region a panel lies over
  and nothing else; a popover's width is `mountPopover`'s `width`, `minWidth` and `maxWidth`,
  and a dialog's is its `size`.
- The marks Hubble writes on what it draws: `data-hubble-dialog`, `data-hubble-veil`,
  `data-hubble-side-panel`, `data-hubble-popover`, `data-hubble-menu` and their parts. A page
  writes only `data-hubble-tip`, `data-hubble-popover-title`, `data-hubble-popover-text` and
  `data-hubble-dialog-text`.
- A backdrop and a card of the page's own, a `<dialog>` element, `alert()` or `prompt()`.
- A focus trap, an Escape handler or an outside-press handler for these pieces.
- A copy for a Hubble without the kit. A page that uses the kit requires it.
