# The page kit

Every general piece on a module page is Hubble's: buttons, dropdowns, strips, fields, menus,
dialogs, lists, the sheet, the toast. You say which piece you want and where it goes, and give
it its words. Hubble draws how it looks, every state it has and how it moves, the same on
every module's page and the same as the Button Matrix.

A module draws only what pictures its own device's data, and even there the buttons, tags and
rows inside are kit pieces.

## The one requirement

The whole kit is one host feature, `module-page-kit-v1`. A page that uses any of it requires it:

```ts
host: {
  minimumVersion: "2.4.0-beta.14",
  requiredFeatures: ["module-custom-pages-v1", "module-page-kit-v1"],
},
```

There is no fallback for an older Hubble. Do not write one: no second copy of a button's CSS,
no `var(--hubble-name, #123456)`, no check for whether Hubble draws a piece. A Hubble without
the kit refuses the package.

Link Hubble's stylesheet first, before any stylesheet of your own:

```html
<link rel="stylesheet" href="/api/module-controls/theme-v1.css" />
<link rel="stylesheet" href="./app.css" />
```

## Marks and mounts

You ask for a piece in one of two ways.

- **A mark** is an attribute on your own element: `data-hubble-button="main"`. The element, its
  words and its place in the page are yours. Hubble's stylesheet draws it. A part of a piece is
  marked `data-hubble-<piece>-<part>`. A state is said the way assistive technology hears it:
  `disabled`, `aria-busy`, `aria-selected`, `aria-pressed`, `aria-expanded`, `aria-invalid`,
  `aria-current`, and `data-tone`, `data-changed` and `data-busy` where a piece says so.
- **A mount** is a function from `@hubble/module-sdk/page-kit`, for a piece that has behaviour
  of its own (a dialog, a menu, a side panel). You give it options and it returns
  `{ update(), dispose() }`. Hubble creates the elements.

Buttons and dropdowns are in [the design of a module page](design.md) and
[Hubble's look](theme.md). The header, tabs, toolbar and footer, with status, tag, spinner
and the states of a region, are in [page strips](page-kit-strips.md); fields, search, check
boxes and the states of a button are in [fields and button states](page-kit-controls.md); a
grid drawn as a sheet is in [a sheet](page-kit-sheet.md); dialogs, side panels, popovers, menus
and tooltips are in [what opens over the page](page-kit-overlays.md); lists, tables, progress
bars and the identity swatch are in [lists, tables, progress and zoom](page-kit-lists.md);
failure toasts and confirmations are in [toasts](page-kit-toast.md).

## Write no CSS for look

Your stylesheet places pieces. It does not draw them.

| Yours: placement                                                                        | Hubble's: look                                                                |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `margin`, `position`, `inset`, `top`, `right`, `bottom`, `left`, `z-index`              | `display`, `height`, `padding`, `gap`                                         |
| `order`, `flex`, `flex-grow`, `flex-shrink`, `flex-basis`, `align-self`, `justify-self` | Colours, backgrounds, borders, corners, shadows                               |
| `grid-area`, `grid-column`, `grid-row`, `width`, `min-width`, `max-width`, `visibility` | Font, size, weight, `opacity`, `outline`, `cursor`, `transition`, `animation` |

One mark takes more of yours: on the box a sheet scrolls in (`data-hubble-sheet-scroll`) its
`overflow` and heights are yours too, since you give each sheet one scroller
([the box the sheet scrolls in](page-kit-sheet.md#the-box-the-sheet-scrolls-in)).

Hubble's look wins over anything your stylesheet says about a kit piece: a heavier selector,
`!important` and a `style` attribute all lose. A rule of yours that sets a look property on a
kit mark does nothing, and `validate` fails on it, so delete it. A placement property on the
same element works as written:

```css
/* Yours: where the button sits and how wide it is. */
#send {
  margin-left: auto;
  min-width: 120px;
}
```

A size you are meant to choose is either a placement property or a property the piece reads,
named `--hubble-<piece>-<what>`. Set it plainly, on the piece.

To hide a piece, use the `hidden` attribute. It stays hidden whatever its mark draws. `display`
is look, so a rule of yours with `display: none` on a piece does nothing.

Three more things about what is yours:

- **Read Hubble's names, never set one.** `var(--hubble-text)` in what you draw yourself is
  right. A rule that sets `--hubble-text`, on `:root` or anywhere else, changes no kit piece
  (Hubble's rules hold the values themselves) and `validate` fails on it. The only names you
  set are the ones a piece says are yours: `--hubble-swatch`, `--hubble-tag-swatch`,
  `--hubble-frozen-left` and `--hubble-sheet-pinned-top`.
- **Move a piece with `translate`, not `transform`.** A transform, a filter, a clip, a mask, a
  gradient, capitals, letter spacing, italics and a text shadow on a kit piece are Hubble's
  too, even where Hubble draws none: a leftover `button:hover { transform: … }` does nothing.
- **What Hubble creates, Hubble places.** A dialog, a menu, a tooltip, a toast and their parts
  are not yours to place, and a reset in your stylesheet (`* { margin: 0 }`) does not move
  them. A popover's width is the one thing of these you set.

## A declared exception: `data-hubble-own`

When one element must depart from Hubble's look, say so on that element, with the reason in
words:

```html
<button
  data-hubble-button="quiet"
  data-hubble-own="A still: the picture is the button"
>
  …
</button>
```

- That element gets none of Hubble's look, and your CSS for it applies. You now owe it every
  state yourself: hover, pressed, keyboard focus, disabled, busy.
- The exception is for that element alone. Kit pieces inside it are still Hubble's.
- The reason is not empty. `validate` lists every exception with its file, line and reason, so
  a reviewer sees each departure.
- Use it for what pictures your device's data. A piece a second module could use unchanged is
  not an exception; ask for it to be added to the kit.

## `attachPage`

Call it once, when the page starts, with the element the page draws in:

```ts
import { attachPage } from "@hubble/module-sdk/page-kit";

const page = await attachPage({ root: document.querySelector("main") });
// When the page is taken down: page.dispose()
```

Calling it twice on one element throws. It does five things, so no module writes them again.

**Focus survives a redraw.** When the element that has the focus leaves the page, Hubble
focuses the new element with the same `data-hubble-key`, before the next paint. In a text
field the caret, the selection and the sideways scroll come back with it. So a page may redraw
a whole region from its state while the operator is typing in it.

**One Tab stop, then arrow keys.** Hubble finds these by role and mark:

| Container                            | Items                                   | Keys                                                             |
| ------------------------------------ | --------------------------------------- | ---------------------------------------------------------------- |
| `role="tablist"`                     | `role="tab"`                            | Left, Right, Home, End. Goes round. The choice follows the focus |
| `role="toolbar"`                     | Buttons, links, fields                  | Left, Right, Home, End. Goes round. Passes a `disabled` item     |
| `role="listbox"`, `data-hubble-list` | `role="option"`, `data-hubble-list-row` | Up, Down, Home, End. Stops at the ends. Space chooses            |

- Moving to a tab presses it: your `click` handler runs, and you set `aria-selected`. The
  choice beside the view tabs (`data-hubble-tabs-choice`) is its own Tab stop after the tabs'
  and works the same, with `aria-checked`.
- Space on a list row runs your `click` handler. Moving alone chooses nothing.
- A list inside a list (the rows under a row that opens) is part of the outer list: a tree is one
  Tab stop, and Up and Down pass through the rows of every open group.
- In a list with `role="list"`, which only shows its rows, the keys reach the rows that are a
  `button` or a link and no others. A list of words alone is no Tab stop.
- In a toolbar, the arrow keys inside a text field move its caret until the caret is at an
  end. A number field (`type="number"`) is a spin button: Up and Down change it, and Left,
  Right, Home and End go on along the toolbar.
- In a toolbar, Hubble's segmented control (`mountSegmented`) is part of it: the arrows pass
  through its segments to what comes after, and Space or Enter chooses one.
- Hubble sets `tabindex` on the items. Do not set it yourself. Tab lands on the chosen tab, on
  the row in use (`aria-selected` or `aria-current`), or where the operator last was.
- A list that keeps the keyboard on itself and names the row the keys are on with
  `aria-activedescendant` is left alone: its rows are no Tab stops and its keys are its own.
  Hubble's own multi-choice list in a sheet cell is one.
- With `aria-orientation="vertical"` a row of tabs or a toolbar takes Up and Down.
- The arrow keys and Tab pass a view tab marked `data-hubble-tab-fold` while Hubble has it
  out of the row: where the row has no room for it, and on a page 480 px wide or less
  ([a narrow page](page-kit-strips.md#a-narrow-page)).
- A choice beside the view tabs dimmed with `aria-disabled="true"` keeps its Tab stop; its
  arrows move and choose nothing.

**Status is read out.** One polite live region says the new words of a `data-hubble-status`
and of a footer strip when they change. Write no `aria-live` region of your own for them.
Words drawn again unchanged are not said again.

**Where a pan stops is Hubble's.** HubDash tells the page where it sits, and Hubble writes it on
the document's root element (`data-hubble-page-layout`). A full-page page (`layout: "full-page"`)
fills HubDash's content area with nothing round it that scrolls, so its root holds every pan: a
pan past the end of anything on it goes nowhere. A page of sections sits in a HubDash page that
scrolls, so its root hands on a pan it cannot take, and the operator's scroll moves HubDash's page
once yours ends. While a kit modal is open (a dialog, a confirmation, a form, a failure list
opened larger, or a modal of your own on `queueModal`) the root holds every pan on any page, and
Hubble cancels a wheel or a scroll key that nothing under the modal takes, so nothing behind the
modal scrolls, your page's own document included, from a wheel on its veil or a key on one of its
buttons. A box under the modal that scrolls (a dialog's body, a list) still takes its own, and a
key your own piece has already taken (`preventDefault`) is left alone. Each kit
list and region (`data-hubble-list`, `data-hubble-region`,
`data-hubble-region-content`), the side panel's body and a dialog's veil holds a pan only in the
ways it scrolls in now, as a sheet does: Hubble reads those ways as the box grows, shrinks or
changes and writes them on it (`data-hubble-scrolls`). Give a box that scrolls one of those marks
where it is one. A box of your own that scrolls, such as a list in a form that scrolls, is a
region of the page: mark it `data-hubble-region` and Hubble holds it the same way. Write no
`overscroll-behavior` for your page's root, for any of them or for a box of your own: Hubble's
wins over the first two, and on a box of your own `contain` holds a pan both ways, even where the
box has nothing to scroll, so it holds still the form round it.

**Every other page behaviour** the kit has (tooltips, search fields, sort headings) starts
with the same call.

## `data-hubble-key`: a stable identity

Put `data-hubble-key="<stable id>"` on anything focusable that a redraw may replace: a field, a
button in a row, a tab.

```html
<input data-hubble-field data-hubble-key="unit-3:name" />
```

- The key is the same for the same thing across redraws, and no two elements on the page
  share one. A row's ID with the column's name is a good key.
- Without a key Hubble cannot know which new element is the old one, and focus is lost on a
  redraw. `validate` warns about a focusable kit element with no key.
- Focus the operator moved elsewhere is never taken back.

## Keyboard focus

Every piece shows keyboard focus as the same ring. It comes with the kit. Never remove an
outline, and do not draw a focus ring of your own.

## Motion names

Everything Hubble draws on your page moves by these names, and stops under reduced motion.
What you draw yourself, under a declared exception, uses the same names and never a duration
of its own:

| Name                      | What takes that long                          |
| ------------------------- | --------------------------------------------- |
| `--hubble-motion-control` | A control changing colour                     |
| `--hubble-motion-menu`    | A menu, popover or dialog arriving            |
| `--hubble-motion-lane`    | A lane opening or closing                     |
| `--hubble-motion-breathe` | One breath of a status dot still trying       |
| `--hubble-motion-spin`    | One turn of a spinner                         |
| `--hubble-motion-quick`   | A row or a collapse box answering the pointer |
| `--hubble-motion-switch`  | A switch's track and knob                     |
| `--hubble-ease-out`       | Easing: fast to start, soft to land           |
| `--hubble-ease-menu`      | Easing of the menu entrance                   |

```css
[data-hubble-own] .needle {
  transition: transform var(--hubble-motion-control) var(--hubble-ease-out);
}
```

Under `prefers-reduced-motion` every `--hubble-motion-*` is `0s`, so a transition written with
a name stops by itself. An animation that loops must also be stopped by you:
`animation: none` under the same media query. Nothing animates between a key press and the
changed value.

On Hubble's pieces only the pointer's arrival eases. What a press or a key sets, and what it
takes away, is drawn in the frame of the input: a row or a tab chosen and the one before it, a
check circle, a button pressed, held on or open, a sort, a menu row the arrows reach, a field's
edge, a refused value, a segment in a cell. Say the new state in the same press (set
`aria-selected`, `aria-pressed`, `aria-checked` in the handler, not after a save or a timer)
and Hubble draws it in that frame. Do the same for what you draw under a declared exception:
ease what the pointer's arrival changes, never what the press does.

## What `validate` checks

`validate`, `pack` and `submit` fail on an error. A warning is printed and does not fail.

| Code                        | Level   | It means                                                                           |
| --------------------------- | ------- | ---------------------------------------------------------------------------------- |
| `kit-not-required`          | error   | The page uses a kit mark or mount and the manifest does not require the kit        |
| `kit-undeclared-override`   | error   | Your CSS sets a look property on a kit mark, with no `data-hubble-own` on it       |
| `kit-own-reason`            | error   | `data-hubble-own` with no reason                                                   |
| `kit-own-list`              | info    | Every `data-hubble-own`, with file, line and reason                                |
| `kit-important`             | error   | `!important` in your CSS, in a `style` attribute or through `setProperty`          |
| `kit-layer`                 | error   | `@layer` in your CSS                                                               |
| `kit-motion`                | error   | `transition`, `animation` or `@keyframes` outside a rule for a declared exception  |
| `kit-theme-first`           | error   | The page does not link Hubble's stylesheet before its own                          |
| `kit-fallback`              | warning | A fallback in `var(--hubble-…, …)`, or a check for whether Hubble draws a piece    |
| `kit-focus-key`             | warning | A focusable kit element with no `data-hubble-key`                                  |
| `kit-no-attach`             | warning | A page with kit marks that never calls `attachPage`                                |
| `kit-sets-hubble-name`      | error   | Your CSS, markup or code sets a `--hubble-…` name other than the four above        |
| `kit-registers-hubble-name` | error   | Your page registers (`@property`, `registerProperty`) or eases a `--hubble-…` name |
| `kit-hubble-class`          | error   | Your CSS or code names a class of Hubble's own (`.hubble-…`, `[class^="hubble-"]`) |

Each group adds its own checks, listed on its page. Among them: a status or a tag with no words
(`kit-status-no-words`, `kit-tag-no-words`) and a busy button with no `data-busy-verb`
(`kit-busy-no-verb`).

**Not in the developer kit yet.** `@hubble/module-sdk/page-kit` and these checks ship with the
developer kit release that follows this Hubble. Until `hubble-module validate` reports a
`kit-` code on your module, your kit does not have them: nothing checks an override, and the
functions are reached only from the served bundle (`/api/module-controls/controls-v1.js`).

## Do not write

- CSS for the look of a kit piece, or a copy of it for an older Hubble.
- `!important`, `@layer`, or a `style` attribute that draws a piece.
- A transition, an animation or `@keyframes` of your own, outside a declared exception.
- Your own focus handling after a redraw, your own arrow-key handling in tabs, toolbars and
  lists, or your own live region for status.
- `tabindex` on a tab, a toolbar item or a list row.
- `overscroll-behavior` on your page's root, a kit list or region, a sheet's box or a box of your
  own that scrolls: Hubble holds each pan where it stops. Mark a box of your own a region.
- A rule or a lookup by one of Hubble's own classes (`.hubble-…`). Only `hubble-copyable` is
  yours to use; ask for a mark or an SDK call when you need to reach something of Hubble's.
- A check box, a radio, a dialog, a menu or a tooltip drawn by hand: each is a kit piece.
