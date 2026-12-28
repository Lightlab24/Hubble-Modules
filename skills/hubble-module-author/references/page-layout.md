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
6. **Footer.** What was saved, at the left. A quiet note, such as data use, at the right.
   A sheet's zoom is Hubble's control, in a slot you give in the toolbar with your other
   controls, never in the footer, and never a zoom figure of your own
   ([pan and zoom](page-kit-sheet.md#pan-and-zoom)).

Failures and results are toasts that float over the page, and a refused value is marked on
its own cell or field. Nothing in this list grows, shrinks or moves when one appears.

Every strip is a piece of [the page kit](page-kit.md): mark your own element and Hubble draws
it. [Page strips](page-kit-strips.md) has the markup of each one and what it may hold.

```html
<link rel="stylesheet" href="/api/module-controls/theme-v1.css" />
<link rel="stylesheet" href="./app.css" />
…
<div class="module-app">
  <header data-hubble-page-header>
    <span data-hubble-page-header-icon
      ><svg viewBox="0 0 24 24" aria-hidden="true">…</svg></span
    >
    <div data-hubble-page-header-words>
      <h1 data-hubble-page-header-title>Device list</h1>
      <span data-hubble-page-header-version id="app-version"></span>
      <span data-hubble-page-header-note>Network devices</span>
    </div>
    <span data-hubble-spacer></span>
    <span data-hubble-page-header-status>
      <span data-hubble-status id="status">Loading workspace</span>
    </span>
  </header>
  <div
    data-hubble-strip="toolbar"
    role="toolbar"
    aria-label="Device list tools"
  >
    <div data-hubble-group>
      <button type="button" data-hubble-button="main" id="add">
        Add device
      </button>
    </div>
    <span data-hubble-divider></span>
    <div data-hubble-group><div id="polling"></div></div>
    <span data-hubble-spacer></span>
    <div data-hubble-group><div id="columns"></div></div>
  </div>
  <main class="work-area" data-hubble-region>
    <div data-hubble-region-content class="sheet-scroll">…</div>
    <div data-hubble-state="loading" role="status">
      <span data-hubble-spinner></span>Connecting to workspace
    </div>
  </main>
  <footer data-hubble-strip="footer">
    <output data-hubble-strip-text id="save-status" aria-live="polite"></output>
  </footer>
</div>
```

The page's own stylesheet lays these out as one column (`.module-app`, `.work-area`) and gives
none of them a colour, a height or a text size.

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

Use these names so every page is the same height in the same places. Write each without a
fallback, as [Hubble's look](theme.md) explains.

- **Page.** `--hubble-sheet` behind everything, `--hubble-text` at `--hubble-text-size`
  in `--hubble-font`. `html` and `body` are 100% high with no scrolling of their own.
- **Header, tabs, toolbar and footer** are Hubble's: 48 px, 36 px, 48 px and 28 px, the Button
  Matrix's own bars and a row of pill tabs. Write none of them. A toolbar too narrow for its groups wraps a whole
  group onto the next line, and the group after the spacer stays on the right. To place
  something beside a strip, read `--hubble-strip-header-height`,
  `--hubble-strip-toolbar-height`, `--hubble-strip-footer-height` and `--hubble-tabs-height`.
- **Buttons** are pills in four kinds: one main action per strip, other actions, quiet
  actions and destructive ones. [The design of a module page](design.md) has the rules;
  Hubble draws them, and a page writes no button CSS.
- **A status** is a dot and words, never a dot alone: `data-hubble-status` with a tone. Hubble
  draws the dot and its colour; the tones and when each is used are in
  [page strips](page-kit-strips.md#status).

## What Hubble supplies

Mount these. Do not draw your own.

| For                                         | Use                                                              |
| ------------------------------------------- | ---------------------------------------------------------------- |
| On and off                                  | `mountSwitch`, `layout: "inline"` in a toolbar                   |
| One of a few choices                        | `mountSegmented`                                                 |
| Views, and one choice about the whole page  | `data-hubble-tabs` ([page strips](page-kit-strips.md#view-tabs)) |
| A number with − and +                       | `mountStepper`                                                   |
| A level a person drags                      | `mountSlider`                                                    |
| One of many choices                         | a `<select>`, which opens Hubble's list                          |
| A choice with groups and search             | `mountChoicePicker`                                              |
| A colour                                    | `mountColorPicker`                                               |
| A failure, or a result worth a line         | `showToast`                                                      |
| "Are you sure?" before something is removed | `confirm`                                                        |
| A number the operator types on a key press  | a [dialog](prompts-and-alerts.md)                                |
| The sheet's cells, selection, copy and fill | `mountSpreadsheetControls`                                       |
| Columns, text size, search, sheet tabs      | the matching `mountSpreadsheet…` call                            |

[Controls](controls.md), [sliders](sliders.md) and
[spreadsheet controls](spreadsheet-controls.md) describe each one. `validate` warns when
a page draws one of these by hand.

The header, the tab row, the strips, a status, a tag, a spinner and the loading, empty, failed
and not-running states are Hubble's too, by mark: see [page strips](page-kit-strips.md). If you
find yourself drawing anything else twice, open an **API request** on GitHub instead.

## States

- **Loading, empty, failed, not running.** Each is a `data-hubble-state` inside the work area's
  `data-hubble-region`, drawn by Hubble: [region states](page-kit-strips.md#region-states) has
  the markup, the rules and the wording. Loading lies over rows that are already drawn; failed
  clears nothing. While the first data loads, the header status reads `Loading workspace`.
- **No longer here.** A window on a part of the page that has since been removed says
  so, and shows the part again if it comes back.
- **Saving.** The footer reads `Saving…`, then `Workspace saved`. When a cell is wrong it
  reads `Correct the highlighted cell`, and the cell shows its own message.
- **A refused value.** The cell is `invalid` with the reason, or the field is
  `aria-invalid` with its error text, and the footer says the same. No toast.
- **Failures.** `showToast({ kind: "failure", title, message })`, only for something the
  operator asked for that did not happen and that the page does not otherwise show: a save
  that failed, a device that refused a command, a file that could not be read. The toast
  fades, and hovering holds it.
  [When a failure toast is right](page-kit-toast.md#when-a-failure-toast-is-right).

Edits show at once. Draw the change, then save it, and put it back with a failure toast
if the save fails. Keep every control usable while a save is on its way.

## A setup walkthrough

A page that needs explaining offers a **Setup tour** from a header button. It is a tour,
not a side panel or a checklist: Next, Back and Exit tour sit in a panel fixed at the
bottom, in the same place on every stop. Each stop rings one part of the page and says
what it is for and what to do there. Next works without doing it, and the page stays
usable under the tour. Keep to a few stops, in the order a person sets the module up.

### Standing rule: show mock data during the Setup tour

Every in-module **Setup tour** MUST display realistic, read-only mock/sample data across
every view and panel it visits whenever the user's live data is empty, disconnected, or
unconfigured. A person taking the Setup tour has typically not connected hardware or
configured groups, salvos, cameras, or controllers yet; showing empty placeholders
(`No salvo yet`, `No controllers yet`, `No cameras yet`, blank `-` tables, or offline
empty screens) breaks the walkthrough and leaves the spotlight with nothing concrete to
show.

Follow these requirements whenever tour sample data is active:

- **Populate every visited surface when empty.** Supply realistic, domain-authentic sample
  entries (for example broadcast router sources/destinations, live-looking routes plus a
  staged pick, sample routing groups, populated salvos, sample names/levels, or sample
  controllers and cameras) on any tab, list, or sheet where live state is missing or
  empty. Keep the user's real data wherever it is already populated.
- **Strictly read-only and non-destructive.** Tour sample data belongs to transient UI
  view state only. It must never write to workspace documents, settings, or undo history,
  and must never send commands to any physical or simulated device.
- **Label it clearly as sample data.** Show a clear, quiet indicator (such as Hubble's
  `data-hubble-tag` with `data-tone="simulated"` reading `Sample data` in the header
  and/or tour card) so operators never mistake tour previews for live on-air state.
- **Restore real state cleanly on exit.** Closing the tour (`Exit tour`, `Done`, `Escape`,
  or toggling the header button) must immediately discard all tour sample state and
  restore the real underlying workspace and device view with zero side effects.
- **Keep live checkmarks truthful.** Setup step completion checkmarks, milestone badges,
  and live status counts must always read **real** workspace and connection facts. Tour
  mock data must never fake-complete a setup step.

## Check it

- Narrow the window to 700 px. Nothing is cut off, and the toolbar wraps by group.
- Cause an error. Measure the sheet's position before and after: it has not moved.
- Change one value in a local copy of the theme stylesheet. Every strip follows it.
- Put the page beside Ping's. Header, toolbar and footer line up.
- The header shows the version in `package.json` beside the name, as `v1.2.3`.
