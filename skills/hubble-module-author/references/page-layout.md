# The module page layout

Every page a module draws itself uses one layout, so an operator who knows one module's
page knows them all. Ping, Camera Control, FS-HDR, Flanders and TSL Tally are built this
way. Follow it for a new page, and move an older page to it when you change that page.

Draw the layout with Hubble's names from [Hubble's look](theme.md) and fill it with
Hubble's shared controls. The only parts a module writes by hand are the strips
themselves and its own content. `examples/module-page` in the kit is this page, working,
and is the place to copy from.

If a declared page can show what you need, use one instead: read
[pages Hubble draws](declared-pages.md) first.

## The parts, top to bottom

The page is a full-page custom section (`layout: "full-page"`, see
[custom pages](custom-pages.md)) laid out as one column that fills the window. Only the
work area scrolls.

1. **Header.** The module's icon, its name as the page's one `h1` with the module's
   version beside it, and a line under it saying what the page holds. At the right, a status: a small dot and a few words, such
   as `3 of 4 answering`. A header button is for something about the whole page, such as
   **Setup tour**. Hubble's search field goes between the title and the status.
2. **Tabs**, only when the page has more than one view. A view is a tab on this page,
   never another sidebar page. Leave the tab row out of a window that shows one part of
   the page.
3. **Toolbar.** Commands for the view, in this order: add and count, then commands that
   act on the device, then a gap, then how the sheet looks. [Names and wording](naming.md)
   gives the labels.
4. **Work area.** The sheet, list or form. It is the only part that scrolls. It also
   shows the three states below.
5. **Sheet tabs**, when the sheet has several sheets, from `mountSpreadsheetSheets`.
6. **Footer.** What was saved, at the left. A quiet note, such as zoom or data use, at
   the right.

Errors and results are toasts that float over the page. Nothing in this list grows,
shrinks or moves when one appears.

```html
<link rel="stylesheet" href="/api/module-controls/theme-v1.css" />
<link rel="stylesheet" href="./app.css" />
…
<div class="module-app">
  <header class="app-header">
    <div class="app-title">
      <svg viewBox="0 0 24 24" aria-hidden="true">…</svg>
      <div>
        <h1>Device list <span class="app-version" id="app-version"></span></h1>
        <p>Network devices</p>
      </div>
    </div>
    <div class="header-status" data-tone="idle">
      <span class="status-dot"></span
      ><span id="status">Loading workspace…</span>
    </div>
  </header>
  <div class="toolbar" role="toolbar" aria-label="Device list controls">
    <div class="toolbar-group">
      <button id="add" class="primary">
        <span aria-hidden="true">+</span> Add device
      </button>
    </div>
    <span class="toolbar-divider"></span>
    <div class="toolbar-group"><div id="polling"></div></div>
    <div class="toolbar-group toolbar-end"><div id="columns"></div></div>
  </div>
  <main class="work-area">
    <div class="sheet-scroll">…</div>
    <div class="loading" role="status">Connecting to workspace…</div>
    <div class="empty" hidden>
      <h2>No devices yet</h2>
      <p>One row per device: a name for it and its IP address.</p>
      <button class="primary">Add device</button>
    </div>
  </main>
  <footer class="app-footer">
    <output id="save-status" aria-live="polite">Loading…</output>
  </footer>
</div>
```

**The version** tells an operator which build of the module is running. It comes from
the module's own `package.json`, which the build bundles into the page, so it is always the
version being run and needs nothing from Hubble. Fill it before anything waits:

```ts
import modulePackage from "../package.json" with { type: "json" };

document.getElementById("app-version")!.textContent =
  `v${modulePackage.version}`;
```

The project's `tsconfig.json` needs `"resolveJsonModule": true`, as the starter's has. A
page whose header is drawn by shared code, such as the routers' page, passes the version
in when it starts.

## Sizes and names

Use these names so every page is the same height in the same places. Each takes a
fallback, as [Hubble's look](theme.md) explains.

- **Page.** `--hubble-sheet` behind everything, `--hubble-text` at `--hubble-text-size`
  in `--hubble-font`. `html` and `body` are 100% high with no scrolling of their own.
- **Header.** At least 72 px high, 14 px by 20 px of padding, on `--hubble-bar` with a
  `--hubble-line` rule under it. The icon is 27 px, drawn as a 1.4 px line in
  `--hubble-text-secondary`. The `h1` is 16 px, weight 600, `--hubble-text-strong`. The
  version in it, the line under it and the status are `--hubble-text-size-small` in
  `--hubble-text-secondary`; the version is weight 400, after a space and 3 px more, so it reads as `Ping v0.3.2`. The dot is
  6 px.
- **Tabs.** Text with a 2 px line under the open one, 18 px apart.
- **Toolbar.** At least 51 px high, 9 px by 16 px of padding, on `--hubble-bar` with a
  `--hubble-line` rule under it, 8 px between controls. It wraps a whole group onto the
  next line in a narrow window, and the group on the right stays on the right. A
  divider is 1 px by 20 px of `--hubble-line-strong`.
- **Buttons** are pills in four kinds: one main action per strip, other actions, quiet
  actions and destructive ones. [The design of a module page](design.md) has the rules and
  the styles. On a Hubble without the design names the fallbacks draw the earlier look: a
  main button of `--hubble-text` behind `--hubble-sheet` text, and other buttons on
  `--hubble-raised` with a `--hubble-line-strong` border.
- **Footer.** At least 34 px high, 8 px by 16 px of padding, on `--hubble-bar` with a
  `--hubble-line` rule above it, `--hubble-control-text-size` text in
  `--hubble-text-secondary`.
- **Status colours** are Hubble's by name, as [the design](design.md) lists them, used the
  same way everywhere on the page. A status is a dot and words, never a dot alone.

## What Hubble supplies

Mount these. Do not draw your own.

| For                                         | Use                                            |
| ------------------------------------------- | ---------------------------------------------- |
| On and off                                  | `mountSwitch`, `layout: "inline"` in a toolbar |
| One of a few choices, including view tabs   | `mountSegmented`                               |
| A number with − and +                       | `mountStepper`                                 |
| A level a person drags                      | `mountSlider`                                  |
| One of many choices                         | a `<select>`, which opens Hubble's list        |
| A choice with groups and search             | `mountChoicePicker`                            |
| A colour                                    | `mountColorPicker`                             |
| An error, or a result worth a line          | `showToast`                                    |
| "Are you sure?" before something is removed | `confirm`                                      |
| A number the operator types on a key press  | a [dialog](prompts-and-alerts.md)              |
| The sheet's cells, selection, copy and fill | `mountSpreadsheetControls`                     |
| Columns, text size, search, sheet tabs      | the matching `mountSpreadsheet…` call          |

[Controls](controls.md), [sliders](sliders.md) and
[spreadsheet controls](spreadsheet-controls.md) describe each one. `validate` warns when
a page draws one of these by hand.

Hubble has no shared piece yet for the header, the tab row, the toolbar strip, plain
toolbar buttons, the footer, or the loading and empty states. Write those as above. If
you find yourself drawing anything else twice, open an **API request** on GitHub instead.

## States

- **Loading.** The work area shows `Connecting to workspace…` over the sheet colour
  until the first data arrives. The header status reads `Loading workspace…`.
- **Empty.** A card in the work area: a heading `No <things> yet`, one sentence on what a
  row is, and the main button that adds one. After a search, `No <things> match your
search`.
- **No longer here.** A window on a part of the page that has since been removed says
  so, and shows the part again if it comes back.
- **Saving.** The footer reads `Saving…`, then `Workspace saved`. When a cell is wrong it
  reads `Correct the highlighted cell`, and the cell shows its own message.
- **Errors.** `showToast({ kind: "failure", title, message })`. The toast fades, and
  hovering holds it. An error about one cell also marks that cell.

Edits show at once. Draw the change, then save it, and put it back with a failure toast
if the save is refused. Keep every control usable while a save is on its way.

## A setup walkthrough

A page that needs explaining offers a **Setup tour** from a header button. It is a tour,
not a side panel or a checklist: Next, Back and Exit tour sit in a panel fixed at the
bottom, in the same place on every stop. Each stop rings one part of the page and says
what it is for and what to do there. Next works without doing it, and the page stays
usable under the tour. Keep to a few stops, in the order a person sets the module up.

## Check it

- Narrow the window to 700 px. Nothing is cut off, and the toolbar wraps by group.
- Cause an error. Measure the sheet's position before and after: it has not moved.
- Change one value in a local copy of the theme stylesheet. Every strip follows it.
- Put the page beside Ping's. Header, toolbar and footer line up.
- The header shows the version in `package.json` beside the name, as `v1.2.3`.
