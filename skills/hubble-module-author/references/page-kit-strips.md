# Page strips: header, tabs, toolbar, footer, status, tag, spinner, region states, notice

These are the parts of [the page kit](page-kit.md) that sit around a page's work area and say
how things stand. Each is plain markup with a mark on it. Hubble draws it: its look, its states
and its motion. The page writes where it sits and what it says.

Write no CSS for how any of these look. No colour, text size, height, padding, corner, edge,
transition or animation on an element that carries one of these marks. Hubble's look wins over
such a rule anyway, and the validator fails it. What a page may write for a marked element is
placement: margin, position, width, order, and where it sits in a grid or a flex row. Write no
fallback copy for an older Hubble either.

The order of the strips, and what goes in each, is in [the module page layout](page-layout.md).
Labels and wording are in [names and wording](naming.md).

## Header

48 px tall. One per page.

```html
<header data-hubble-page-header>
  <span data-hubble-page-header-icon
    ><svg viewBox="0 0 24 24" aria-hidden="true">…</svg></span
  >
  <div data-hubble-page-header-words>
    <h1 data-hubble-page-header-title>Device list</h1>
    <span data-hubble-page-header-version>v1.2.0</span>
    <span data-hubble-page-header-note>Network devices</span>
  </div>
  <span data-hubble-spacer></span>
  <span data-hubble-page-header-status>
    <span data-hubble-status data-tone="attention">3 of 4 online</span>
  </span>
  <span data-hubble-page-header-actions>
    <button type="button" data-hubble-button="quiet" data-hubble-key="tour">
      Setup tour
    </button>
  </span>
</header>
```

- The title is the page's one `h1`. No other element on the page is an `h1`.
- The version sits beside the title and the note under it, both quieter. Leave either out.
- The icon is the module's own picture, drawn in the current text colour, at most 20 px.
- A long title is cut with an ellipsis. The header never grows.
- Status goes at the right, then buttons for things about the whole page. A search field, when
  the page has one, goes after the spacer and before the status.

## View tabs

A 36 px row under the header, only when the page has more than one view. Hubble draws the tabs
as one pill group, the same control as `mountSegmented` and the app's own: a 26 px track that
starts 10 px in, in line with the toolbar under it, with the open view's pill lit.

```html
<nav data-hubble-tabs role="tablist" aria-label="Device list views">
  <button
    role="tab"
    type="button"
    aria-selected="true"
    aria-controls="view-settings"
    data-hubble-key="tab-settings"
  >
    Settings
  </button>
  <button
    role="tab"
    type="button"
    aria-selected="false"
    aria-controls="view-presets"
    data-hubble-count="12"
    aria-label="Presets, 12"
    tabindex="-1"
    data-hubble-key="tab-presets"
  >
    Presets
  </button>
</nav>
<div role="tabpanel" id="view-settings" aria-labelledby="…">…</div>
<div role="tabpanel" id="view-presets" hidden>…</div>
```

- Each tab is a `button` with `role="tab"`, directly inside the marked row.
- The page says which view is open: `aria-selected="true"` on that tab, `tabindex="-1"` on the
  others, and `hidden` on the panels that are not open. Hubble lights the open tab's pill.
- `data-hubble-count` draws a quieter number after the words. Give that tab an `aria-label`
  that reads the words and the number, such as "Presets, 12". The validator asks for it.
- A view that cannot be opened now takes `aria-disabled="true"` and says why in a tip. Hubble
  dims it in place. Do not remove the tab: a tab that comes and goes moves the others.
- Left, Right, Home and End move between tabs, and the row is one Tab stop. Hubble does that
  once the page has called `attachPage`; write no key handler for it.
- Give each tab a `data-hubble-key`, so focus stays on it when the page draws the row again.

### One choice about the whole page, beside the tabs

When one choice applies to the whole page, such as how a router shows its views (Destinations
or Matrix), put it in the tabs' row, right after the tabs, as a second pill group. It has no
label of its own: its `aria-label` says what it chooses. Put the tabs and the choice in a row
marked `data-hubble-tabs-row`; the tablist keeps `data-hubble-tabs` and its tabs as above.

```html
<div data-hubble-tabs-row>
  <nav data-hubble-tabs role="tablist" aria-label="Router views">
    <button
      role="tab"
      type="button"
      aria-selected="true"
      data-hubble-key="tab-routes"
    >
      Routes
    </button>
    <button
      role="tab"
      type="button"
      aria-selected="false"
      tabindex="-1"
      data-hubble-key="tab-names"
    >
      Names
    </button>
  </nav>
  <div data-hubble-tabs-choice role="radiogroup" aria-label="Show as">
    <button
      type="button"
      role="radio"
      aria-checked="true"
      data-hubble-key="show-destinations"
    >
      Destinations
    </button>
    <button
      type="button"
      role="radio"
      aria-checked="false"
      tabindex="-1"
      data-hubble-key="show-matrix"
    >
      Matrix
    </button>
  </div>
</div>
```

- One choice per row, two to five options. Hubble draws it 16 px after the tabs (8 px on a
  page 760 px wide or less), as the tabs are drawn. It is not a label and a control: no words
  before it, and no `mountSegmented`.
- The page says which option is chosen with `aria-checked`. The choice is its own Tab stop,
  after the tabs'. Left, Right, Home and End move and choose, as in the tabs: your `click`
  handler runs.
- Where the choice does not apply to the open view, keep it in place: set
  `aria-disabled="true"` on each of its buttons (not `disabled`) and say why in
  `data-hubble-tip` on the group ("Show as applies to Routes and Salvos"). Hubble dims it and
  nothing moves. Tab still reaches it, Hubble's hint gives the reason under the pointer and on
  keyboard focus, and Hubble tells each button the reason for a screen reader
  (`aria-description`). The arrows move along it and choose nothing; a press must choose
  nothing too, so your `click` handler returns on a button with `aria-disabled="true"`. With
  `disabled` it still dims, but Tab passes it and the reason is never heard.
- The validator asks for its `aria-label` (`kit-tabs-choice-name`) and its
  `role="radiogroup"` (`kit-tabs-choice-role`).

### A narrow page

The row stays on one line at every width, down to a page 420 px wide. Mark the views that can
leave the row with `data-hubble-tab-fold`. Hubble takes them out of the row while it has no
room for every tab, at any width, and always on a page 480 px wide or less
(`TABS_FOLD_QUERY`), and writes `data-hubble-tabs-folded` on the element the page attached
meanwhile. Read that attribute, not the width: list each such view in the header's More menu
(`mountMenu`) while it is there, and open it with the tab's own click:

```ts
import { mountMenu } from "@hubble/module-sdk/page-kit";

// The element the page passed to attachPage.
const folded = () => pageRoot.hasAttribute("data-hubble-tabs-folded");
mountMenu({
  anchor: moreButton,
  align: "end",
  items: () => [
    ...(folded()
      ? [
          {
            id: "settings",
            label: "Settings",
            group: "views",
            note: open === "settings" ? "Open" : undefined,
            onSelect: () => settingsTab.click(),
          },
        ]
      : []),
    ...commands,
  ],
});
```

- Mark as few as make the row fit at 420 px, and on a page with many views every view that can
  live in More. The marked tabs fold together. With a router's words both groups need 429 px,
  and 362 px with Settings folded, so a router marks Settings. Cyanview marks the views its parts
  add: its seven views fold to three below about 715 px, and below about 795 px with Projects.
- A More that shows only while views are folded watches the attribute (a `MutationObserver` on
  the attached element, `attributeFilter: ["data-hubble-tabs-folded"]`).
- The room is the row's own width: keep the row as wide as its place (a block, not
  `width: max-content`), or it never runs out of room.
- A folded view that is open stays open: no pill in the row is lit, and More says it is open.
  The arrow keys and Tab pass a folded tab. A tab with the keyboard on it that folds hands the
  keyboard to the first tab left in the row.
- Folding needs `attachPage`. Nothing else in the row changes, and the row is 36 px at every
  width.

## Strips: toolbar, actions, footer

```html
<div data-hubble-strip="toolbar" role="toolbar" aria-label="Device list tools">
  <div data-hubble-group>
    <button type="button" data-hubble-button="other" data-hubble-key="add">
      Add device
    </button>
  </div>
  <span data-hubble-divider></span>
  <div data-hubble-group>
    <span data-hubble-label>Send</span>
    <button type="button" data-hubble-button="main" data-hubble-key="send">
      Send all
    </button>
  </div>
  <span data-hubble-spacer></span>
  <div data-hubble-group>
    <button type="button" data-hubble-button="quiet" data-hubble-key="columns">
      Columns
    </button>
  </div>
</div>

<div data-hubble-strip="actions">
  <span data-hubble-strip-text>1 change not sent: Device 2, Gain</span>
  <span data-hubble-spacer></span>
  <div data-hubble-group>…</div>
</div>

<footer data-hubble-strip="footer">
  <span data-hubble-strip-text>Workspace saved</span>
  <span data-hubble-strip-text data-tone="attention">2 changes not sent</span>
  <span data-hubble-spacer></span>
  <span data-hubble-strip-text>12 devices</span>
</footer>
```

| Strip     | Height | Where                  | Holds                                                 |
| --------- | ------ | ---------------------- | ----------------------------------------------------- |
| `toolbar` | 48 px  | Above the work area    | Commands for the view                                 |
| `actions` | 48 px  | Below a list or a pane | What is waiting, and the buttons that act on it       |
| `footer`  | 28 px  | The page's last line   | What was saved at the left, a quiet note at the right |

- Put controls that belong together in a `data-hubble-group`. A toolbar that runs out of width
  wraps by group and grows by one whole row. Never hide a command to make it fit.
- `data-hubble-spacer` takes the room that is left. The group after it stays at the right, also
  on the row it wraps to.
- `data-hubble-divider` is a short line between groups. Use it between kinds of command, not
  between every button.
- `data-hubble-label` is a quiet word before a control. `data-hubble-strip-title` names a pane
  or a list in its own strip. `data-hubble-strip-text` is a sentence.
- Footer text takes `data-tone="attention"` for something waiting on the operator and
  `data-tone="failure"` for something that failed. Without a tone it is quiet.
- A toolbar is `role="toolbar"` with an `aria-label`. Hubble moves between its controls with
  Left and Right once the page has called `attachPage`.
- Nothing in a strip changes its height when an error appears. A failure is a toast or a notice,
  and a refused value is marked on its own cell or field.
- A strip at the page's bottom keeps Hubble's toasts above it: the column sits 12px over the
  strip's top, measured as the strip is drawn and wherever it moves, so a toast never covers a
  button at its right end. Nothing to write for it ([where toasts sit](page-kit-toast.md#where-they-sit)).

## Status

A dot and words. Hubble draws the dot, so the page writes only the words and the tone.

```html
<span data-hubble-status data-tone="attention">Device 2 offline</span>
<span data-hubble-status data-tone="attention" data-busy>Reconnecting</span>
```

| `data-tone` | Means                                     | Example words                |
| ----------- | ----------------------------------------- | ---------------------------- |
| `healthy`   | Connected and answering. The dot is still | "Connected", "4 of 4 online" |
| `attention` | Works, but something needs the operator   | "3 of 4 online"              |
| `off`       | Switched off or not in use, on purpose    | "Off for this sheet"         |
| `failure`   | Failed or stopped                         | "Stopped answering at 14:02" |
| `simulated` | The module is running a simulated device  | "Simulated device"           |
| none        | Not known yet                             | "Not checked yet"            |

- Add `data-busy` while the module is still trying: the dot breathes in any tone. Take it off
  when the trying ends. A healthy dot is still: all is well, so nothing moves. Do not set
  `data-busy` to make a healthy or good state (open, installed, following) move, and do not
  animate a dot of your own for one.
- A status always has words. Only a healthy one may be empty, and then it has an `aria-label`.
  The validator fails a status with neither.
- Say the thing that is wrong, with its name. On a lane or a row for one device write
  "Offline", not "1 unit offline". In a header that counts several write "3 of 4 online".
  Say what a connection does, not a bare number: "Feeds 3 destinations", not "Routed to 3".
- Colour never carries the meaning alone: the words do. A status is not a button and cannot be
  focused.
- Hubble reads a changed status aloud once the page has called `attachPage`. Do not add a live
  region for it.

## Tag

A small label on a thing: a row, a button, a heading. Not a button itself.

```html
<span data-hubble-tag data-tone="not-sent">Not sent</span>
<button type="button" data-hubble-button="quiet">
  Alerts <span data-hubble-tag data-tone="failure">1</span>
</button>
<span data-hubble-tag data-tone="device" style="--hubble-tag-swatch: red"
  >REC</span
>
```

| `data-tone`      | Use it for                                                                        |
| ---------------- | --------------------------------------------------------------------------------- |
| `not-sent`       | A change that has not reached its device. The words stay "Not sent"               |
| `healthy`        | Live, on, recommended                                                             |
| `attention`      | Waiting on something, with its name                                               |
| `failure`        | Failed, with a count or a word                                                    |
| `simulated`      | Simulated                                                                         |
| `off`, `neutral` | Locked, a count of hidden things, anything with no state. Also a tag with no tone |
| `device`         | A colour that is the device's own data, such as a tally colour                    |

- A `device` tag shows the colour only as a small dot before the words; set it with
  `--hubble-tag-swatch` on the tag itself. The words keep the tag's own colour, so red can mean
  "recording" without meaning "failed". Never colour a tag's text or fill yourself.
- A router's source, destination and salvo colours are not a `device` tag. They show only as
  the 3 px swatch on a row's edge and on its pane or column heading, never in a tag.
- A tag that must be pressed is a button with a tag inside it. The validator fails a tag mark on
  a `button` or an `a`.
- A tag put straight in a cell of a sheet, as the cell's words, is centred in the row at every
  text size (see [words in a cell](page-kit-sheet.md#words-in-a-cell-besides-its-value)).

## Spinner

```html
<span role="status"
  ><span data-hubble-spinner></span> Connecting to workspace</span
>
```

- Never alone. Words beside it say what is happening, with a verb: "Connecting to workspace",
  "Reading presets". Never "Loading".
- Under reduced motion the ring stands still and the words carry it. Write no motion of your
  own for either case.
- For a button that is busy, do not place a spinner by hand: see the button states in the page
  kit.

## Region states

A region is one box of the work area: a sheet, a list, a pane. Mark the box and what it holds,
and add a state element when there is something to say. The content stays in the document in
every state.

```html
<div data-hubble-region>
  <div data-hubble-region-content>… rows …</div>
  <!-- one of the states below, or none -->
</div>
```

Size the region yourself, as a grid or a flex column, so a state can fill it. Where the region or
its content box scrolls, Hubble holds a pan at its end in the ways it scrolls in now and hands any
other way on; write no `overscroll-behavior` for either ([where a pan stops](page-kit.md#attachpage)).
A box of your own that scrolls inside another that scrolls, such as a list in a form, is a region
too, with or without a state: mark it so Hubble holds it the same way.

**Loading.** Draw the lanes and row shapes first, then lay the state over them. It removes
nothing, and nothing jumps when the values arrive.

```html
<div data-hubble-state="loading" role="status">
  <span data-hubble-spinner></span>Connecting to workspace
</div>
```

**Empty.** Why it is empty and the first step. In place of the content, not over it.

```html
<div data-hubble-state="empty">
  <h2 data-hubble-state-title>No devices yet</h2>
  <p data-hubble-state-body>One row per device: a name and its IP address.</p>
  <div data-hubble-state-actions>
    <button
      type="button"
      data-hubble-button="main"
      aria-label="Add your first device"
      data-hubble-key="add-first"
    >
      Add device
    </button>
  </div>
</div>
```

The toolbar's "Add device" is on screen at the same time, so this one's accessible name says
more. Two controls that look alike never share a name. After a search that finds nothing, say
what was searched and offer the way back: "No devices match 'cam'", with a quiet "Clear search".

**Failed.** Add it after the content, straight in the region. Hubble puts it under what is
already drawn and dims that to the stale strength. Clear nothing: the last values stay readable.
If your content is placed over the whole region (a list that fills its pane and scrolls there),
the state lies over it, on top, so its words are read and its buttons take a press; place it
yourself with a plain rule if you want it elsewhere.
While the state is in the region, Hubble writes `data-hubble-region-failed` on the region and dims
the content from it; never write or style that mark yourself, and do not ask the region about its
state with `:has()` (see below).

```html
<div data-hubble-state="failed" role="alert">
  <div data-hubble-notice data-tone="failure">
    <strong data-hubble-notice-title
      >Device 1 stopped answering at 14:02</strong
    >
    <p data-hubble-notice-body>
      Its last values are still shown. Changes wait until it answers.
    </p>
    <div data-hubble-notice-actions>
      <button type="button" data-hubble-button="other" data-hubble-key="again">
        Try again
      </button>
      <button type="button" data-hubble-button="quiet" data-hubble-key="log">
        Open Status Log
      </button>
    </div>
  </div>
</div>
```

Say what happened, where and when, then what the operator can do. The first action is always
"Try again".

**Not running.** The module's worker is stopped. A veil over the region, a card, one button.
Put `inert` on the content so nothing under the veil takes a press or the keyboard.

```html
<div data-hubble-region-content inert>… rows …</div>
<div data-hubble-state="not-running">
  <div data-hubble-state-card>
    <strong data-hubble-state-title>Device list is not running</strong>
    <span data-hubble-state-body>Nothing is lost. Its settings are kept.</span>
    <div data-hubble-state-actions>
      <button
        type="button"
        data-hubble-button="other"
        data-hubble-key="connections"
      >
        Open Module Connections
      </button>
    </div>
  </div>
</div>
```

Rules for all four:

- A state arriving never moves focus. Do not call `focus()` when you add or remove one.
- Only one state at a time in a region.
- A page that has not told Hubble it is ready is not the page's to draw: Hubble shows its own
  loading or failed state over the whole frame until then.
- No `:has()` of your own on a region, its content, a sheet, the box it scrolls in, or anything
  else that holds a sheet or a long list. Chromium marks every element a `:has()` looks through
  and keeps the marks while the page is open; after that a change inside the sheet can restyle all
  of it, on every press and every move of the pointer. Write a class or attribute on the element
  where you change what it holds, and style that.

## Notice

Something the operator should know that is not the result of their last press: an import that
skipped rows, a firmware that is too old. A result of a press is a toast.

```html
<div data-hubble-notice data-tone="attention" role="status">
  <strong data-hubble-notice-title>2 presets were not imported</strong>
  <p data-hubble-notice-body>They were saved by a newer firmware.</p>
  <ul data-hubble-notice-list>
    <li>Studio wide</li>
    <li>Studio close</li>
  </ul>
  <div data-hubble-notice-actions>
    <button type="button" data-hubble-button="quiet" data-hubble-key="show">
      Show the 2 presets
    </button>
  </div>
</div>
```

- The tone is one of `healthy`, `attention`, `failure`, `simulated`, or none. Hubble draws its
  dot before the title.
- The title says what happened in one line. The body and the list are optional.
- At most one action, two when the notice is a failure ("Try again" first).
- Place it in the work area, above what it is about. It is not a strip and never changes a
  strip's height.

## What not to write

- CSS for the look of anything above, or a class that restyles it.
- A `div` for a status dot, a tag's dot or a tab row's pill track. Hubble draws them.
- `transition`, `animation` or `@keyframes` for a dot, a spinner, a tab or the choice beside
  the tabs.
- A second `h1`, a status with no words, a spinner with no words, a tag that is a button.
- A key handler for arrows in tabs or a toolbar, or a live region for status changes.
- An error line that pushes a strip taller. Use the cell's or field's own mark, a notice, the
  failed state or, for a real failure, a toast.

If a piece truly cannot serve, say so on the element with the page kit's declared exception,
and expect the validator to list it for the reviewer.
