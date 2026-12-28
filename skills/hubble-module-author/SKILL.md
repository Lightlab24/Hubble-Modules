---
name: hubble-module-author
description: Build, edit, validate, test, and package native Hubble modules with the matching developer kit. Use for Hubble integration authoring, not for Companion plugin development.
---

# Hubble module author

A Hubble module connects one kind of device or tool to Hubble. It declares settings,
actions and feedback, and can add its own Button Matrix columns and pages. Hubble owns
the application, the shared controls and the platform services. The module owns its
declarations, its device decisions and any page of its own.

## Start here

1. **Read the kit's `README.md` and `kit.json`.** They say what the kit holds and which
   SDK and tools it carries. SDK and tool versions are independent of module versions
   and of module API 1, so an SDK update is not an app requirement.
2. **Find out which Hubble you are building for.** Run
   `node <kit>/service-client.mjs --url <operator-designated-origin> describe`. It
   returns that Hubble's version, the host features it advertises, the active workspace,
   storage paths and the exact module versions selected. Choose the target explicitly.
   Never default to Hubble2, and never assume a running production app is yours to
   activate code on or to test devices with.
3. **Create the starter.** `node <kit>/module-tool.mjs create <folder> <module-id>`
   makes a multi-file TypeScript project. Keep source in the user's chosen folder; the
   suggested default is `~/Documents/Hubble Modules/<module-id>/`.
4. **Choose the simplest surface that does the job**, from the list below. Read its
   reference before writing its descriptor.
5. **Build, test and validate** with the kit's tool after each change. `validate`
   returns `warnings` as well as errors. Fix each warning or say in your handoff why it
   stays.
6. **Try it in Hubble** only on a target the user designated:
   `node <kit>/module-tool.mjs load <folder> --url <origin>` builds the module, puts it
   in that Hubble and reloads it there on every later run. A device module is added
   once by the user from Module Connections, because its settings are theirs to give.
   [Local tools and handoff](references/workflows.md) has the details.
7. **Report** the output path, the module and version, the tests run, and whether the
   code was packaged, installed or actually activated.
8. **Send it in** when the user asks: `node <kit>/module-tool.mjs submit <folder> --open`
   checks and packs it and opens the GitHub submission form filled in. The user presses
   Submit. Never submit for them.

When the kit's connector is set up, its tools (`read_guide`, `check_module`,
`load_module`, `module_logs`, `prepare_submission` and the rest) do these same steps.
Use them instead of running the commands by hand.

## Choose the surface

Add only what the operator needs, in this order. Each step down is more code to own.

1. **Settings, actions and feedback.** Every module. Read
   [the contract](references/contract.md).
2. **Its own Button Matrix columns**, for typed cells, choices from the device and live
   feedback. Read [the Matrix API](references/matrix.md).
3. **A page Hubble draws**: a settings form, an editable table, live status, command
   buttons. No frontend code. Read [pages Hubble draws](references/declared-pages.md),
   and [native workbooks](references/native-workbooks.md) for every table.
4. **A page the module draws**, only for what the first three cannot show. Read
   [the module page layout](references/page-layout.md),
   [custom pages](references/custom-pages.md) and [Hubble's look](references/theme.md)
   before writing a line of it.

| You need                                                       | Read                                                                                                                 |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Settings, actions, feedback, lifecycle, compatibility          | [contract](references/contract.md)                                                                                   |
| What a host feature means and which Hubble has it              | [host features](references/host-features.md)                                                                         |
| Tool commands, linking, reloading, reporting a problem         | [local tools and handoff](references/workflows.md)                                                                   |
| Source layout, descriptors, release qualification              | [authoring](references/authoring.md)                                                                                 |
| What to call things, and where an error may appear             | [names and wording](references/naming.md)                                                                            |
| Matrix columns, choices, feedback colours, triggers, holds     | [the Matrix API](references/matrix.md)                                                                               |
| A settings, table, status or controls page; tab icon and badge | [pages Hubble draws](references/declared-pages.md)                                                                   |
| A spreadsheet Hubble draws                                     | [native workbooks](references/native-workbooks.md)                                                                   |
| A page of your own: bridge, full page, settings, windows       | [custom pages](references/custom-pages.md)                                                                           |
| How that page is laid out, and what Hubble supplies for it     | [the module page layout](references/page-layout.md)                                                                  |
| Colours, sizes and dropdowns by name                           | [Hubble's look](references/theme.md)                                                                                 |
| Buttons, lanes, cell states and wording on a page              | [the design of a module page](references/design.md)                                                                  |
| Hubble's pieces on a page, what is yours to write, attachPage  | [the page kit](references/page-kit.md)                                                                               |
| Header, tabs, toolbar, footer, status, tag, spinner, states    | [the page kit: strips](references/page-kit-strips.md)                                                                |
| Fields, search, check boxes, radios, button states, busy, sort | [the page kit: fields and buttons](references/page-kit-controls.md)                                                  |
| Dialogs, side panels, popovers, menus and tooltips             | [the page kit: dialogs, panels, popovers, menus and tooltips](references/page-kit-overlays.md)                       |
| Lists, tables, progress bars, identity swatches, page zoom     | [the page kit: lists, tables, progress and zoom](references/page-kit-lists.md)                                       |
| Failure toasts, Undo, and asking before a destructive command  | [toasts and confirmations](references/page-kit-toast.md)                                                             |
| A grid of your own drawn as a sheet: editor, states, text size | [the page kit: a sheet](references/page-kit-sheet.md)                                                                |
| Switches, steppers, timecode, buttons, lamps, meters, pickers  | [controls](references/controls.md)                                                                                   |
| Sliders                                                        | [sliders](references/sliders.md)                                                                                     |
| The Button Matrix's grid controls inside your page             | [spreadsheet controls](references/spreadsheet-controls.md), [spreadsheet styling](references/spreadsheet-styling.md) |
| A dialog that asks the operator for a number, or an alert      | [dialogs and alerts](references/prompts-and-alerts.md)                                                               |
| Saved canvas, workbook or backend data                         | [portable documents](references/documents.md)                                                                        |
| Shared tables between Hubble and modules                       | [datasets](references/datasets.md)                                                                                   |
| Node or native processes the module owns                       | [helpers](references/helpers.md)                                                                                     |
| A workspace-wide tool with no device connection                | [workspace instances](references/workspace-instances.md)                                                             |
| Connection aliases, editing while the device is switched off   | [contexts and local state](references/contexts-and-local-state.md)                                                   |
| Keyboard shortcuts and application menus                       | [native controls](references/native-controls.md)                                                                     |
| A module that works with other modules                         | [working with other modules](references/peers.md)                                                                    |
| Extracting an integration, claiming independent updates        | [ownership](references/ownership.md), [the extension model](references/extension-model.md)                           |

## Rules that always hold

- **Use what Hubble supplies.** Declare a section before you draw one. On a page of your
  own, mount Hubble's switch, segmented choice, stepper, slider, pickers, toast,
  confirmation and spreadsheet controls, and take every colour and size from Hubble by
  name. Do not draw your own versions of these. There is no rotary knob. When Hubble
  has no shared piece for something, follow [the page layout](references/page-layout.md)
  and open an API request rather than inventing a look.
- **Keep saved IDs.** Preserve module, action, feedback, field and choice IDs and their
  meaning. Document intentional migrations instead of silently changing saved actions.
- **Keep device behaviour.** Keep device-specific features and completion semantics; a
  generic interface must not flatten protocol differences.
- **An error never pushes the page down or moves a column.** Read
  [names and wording](references/naming.md).
- **Edits show at once.** Draw the change, then save it, and put it back with a failure
  toast if the save fails.
- **A refused or cleared value raises no toast.** Return `invalid` with the reason from
  `getCell`, say the same on the page's status line, and stop there. The failure toast is
  only for something the operator asked for that did not happen and cannot otherwise be
  seen. Read [when a failure toast is right](references/page-kit-toast.md#when-a-failure-toast-is-right).
- **Setup tours show mock data when unconfigured.** Every in-module **Setup tour** must
  display realistic, read-only sample data across its views whenever live data is empty
  or disconnected, clearly labeled as sample data, without mutating workspace or device
  state, restoring real state on exit while keeping setup completion checkmarks tied to
  real user state. Read [a setup walkthrough](references/page-layout.md#a-setup-walkthrough).
- **Name what you need from Hubble.** Choose a supported API, the minimum full Hubble
  version and the required host features. [Host features](references/host-features.md)
  lists every name. A declared feature proves the descriptor is accepted, not that the
  UI was accepted in use.
- **Only what the user authorized.** Import and validation, activation and reload, and
  device-action testing are three different things. A source build or a package import
  does not activate code; apply and reload are explicit. Carry the user's authorization
  through the requested workflow without repeated approval prompts, but a request to
  edit or install does not authorize commands to live devices. Use simulation or an
  explicitly designated test device and workspace.
- **Never install by hand.** Installed packages belong to the service computer's
  product-specific storage. Do not edit app bundles, registry files or SQLite to install
  one. Hubble module projects do not belong in Companion's module directories.
- **Report straight.** Do not equate a device being offline with invalid code. Building
  a package does not submit or publish it.

## Pages

A [page Hubble draws](references/declared-pages.md) needs no frontend. The same
reference covers a page's own sidebar icon (`module-page-icons-v1`), wide logo
(`module-page-wide-icons-v1`) and count on its tab (`module-page-badges-v1`).

For a frontend of the module's own, read [custom pages](references/custom-pages.md):

- A screen that fills the app area opts in with `pages[].layout: "full-page"`, exactly
  one custom section, Hubble 2.0.18+ and `module-custom-pages-full-page-v1`. The package
  owns its header, tabs, footer and scrolling, laid out as
  [the module page layout](references/page-layout.md) says; keep mixed and native pages
  in section mode. Do not compensate with a fixed iframe height or a host-specific
  screen. See the kit's `module-page` and `full-page` examples.
- A page that shows and saves the module's own settings lists them on the custom section
  as `settings: [...]`, calls `saveSettings` and requires `module-frontend-settings-v1`
  (Hubble 2.3.1). A saved setting restarts the module, and Hubble reloads the page for
  each restart unless the section declares `restart: 'keep-open'`
  (`module-frontend-restart-v1`) and listens with `onRestart`. A page that is a second
  way in keeps the settings in Module Connections with `settingsInConnections: true`,
  reads them with `readSettings` and requires `module-frontend-connection-settings-v1`.
- HubDash can show a module's page in a window of its own, so the same page can be on
  screen twice, and every copy is live and usable. Declare `windows: true` on the custom
  section, and require `module-page-windows-v1`, once every copy follows what the others
  save; until then two copies editing the same thing at once can lose a change. Such a
  page can also open parts of itself in windows it names with `openWindow`, and list
  those parts with `parts` so the sidebar's **Open in its own window ›** offers them.
- A Matrix module's page can show and change the feedback defaults Hubble keeps for its
  keys (named looks per action that keys use as `=Name`) through
  `page.feedbackDefaults()` and its siblings, and open Hubble's feedback editor on one;
  check `page.hostFeatures` for `module-feedback-defaults-v1` first.
- Bespoke frontends, shared datasets and documents, host Matrix composition and
  module-owned helpers go beyond the declared page API. Read
  [the extension model](references/extension-model.md), which separates required
  capabilities from what is implemented. Keep custom frontend and helper code in the
  module project; do not move it into Hubble or claim that a settings or table page
  supplies a custom frontend.

Controls on a page:

- For a slider, read [sliders](references/sliders.md): add a `slider` option to a number
  field, or use `mountSlider` in a custom page. Both require `module-sliders-v1`. Use
  `mountSlider` for live device control, because a slider on a setting saves like any
  setting and restarts the instance on each release.
- For switches, segmented choices, steppers, timecode, buttons, lamps, meters, an XY pad,
  standalone choice and colour pickers, toasts or confirmations, read
  [controls](references/controls.md). Declare the option on a field or status field, or
  mount the control in a custom page. All require `module-controls-v1`.
- For Button Matrix controls inside a custom layout, read
  [the spreadsheet controls API](references/spreadsheet-controls.md) and build the
  `custom-spreadsheet` example from the kit. For controls the module implements itself,
  use the [spreadsheet styling and implementation guide](references/spreadsheet-styling.md).
  A grid with no undo of its own can have Hubble keep it
  (`module-spreadsheet-history-v1`). Patch Sheet is the reference for package-owned cell
  editing beside a native workbook over one document. Use the public browser bridge and
  packaged assets; keep the actual Matrix surface in declared host-rendered workbook
  sections alongside the custom view.

## Matrix action columns

For module-owned Matrix choices, per-row feedback colours and glow, discovery, column
settings and controls, read [the Matrix API](references/matrix.md). Use the package's
`matrix` descriptor and `subscribeFeedback` hook. Tally is an implementation of these
public APIs, not a host-owned editor. Prove a module-only UI change against unchanged
Hubble bytes before claiming independent updates.

For keyboard shortcuts, application and menu discovery and generic signed OS access,
read [native controls](references/native-controls.md), including the generic
`native-menus@1` API for exact executable and menu-root selection and focus monitoring.
Keep target application profiles and action interpretation in the package.

A page-oriented module with peer-only actions declares `actionUi: false` and requires
`module-action-authoring-v1` (Hubble 2.0.13+). Its actions remain callable by authorized
peers and existing saved documents; it is absent from new Matrix and Advanced action
pickers. Do not delete peer actions to hide a picker entry. See the `sidebar-page`
example. Omission preserves older packages' behavior.

Mock is an inert test fixture, never an official module, installable project or user
action. Keep failure simulation under test fixtures and verify final release bytes
contain no Mock executor, module, activation bypass or picker entry.

## Native spreadsheet UI

For every module table, read [native workbooks](references/native-workbooks.md) before
writing its descriptor. Use `workbook` and a unique `stateKey` by default for editable
spreadsheets. Declare supported column editors, formulas, series and computed output;
Hubble owns the shared Button Matrix presentation and interaction controls. Never
recreate its grid, dropdowns, color picker, clipboard, fill, sheets or save queue in
module code. Require the documented host features and verify them with `describe`.
Qualify non-default layout and formula data through workspace and full-workbook transfer.

## Saved data and processes

- For saved canvas, workbook or backend data, read
  [portable documents](references/documents.md). Use the scoped document client and
  declared table sources; keep active drafts local and use revision checks when
  reconciling multiple editors.
- For package-owned validation or schema upgrades, declare document preparation and pure
  migrations. Keep their feature requirements explicit; test atomic selection, rollback
  after failure, invalid drafts and normalized undo with the public `prepared-document`
  example. Domain validation must not move into a host screen.
- For shared Hubble and module table discovery, reads, subscriptions and portable source
  links, read [datasets](references/datasets.md). Use stable IDs and explicit read
  grants; keep saved links in module documents and handle stale and unavailable results.
- For package-owned Node or native processes, read [helpers](references/helpers.md).
  Declare platforms, methods and limits; keep dependencies and device logic in the
  package and test cancellation, crashes and generation cleanup.
- For workspace-wide tools without device connections, read
  [workspace instances](references/workspace-instances.md). Declare workspace scope and
  keep the module ID stable; no new host enum or sidebar branch is required.
- For logical connection aliases or editing while device I/O is disabled, read
  [contexts and local state](references/contexts-and-local-state.md). Keep per-alias
  workflow data in module documents and honor `context.connectionEnabled` before
  creating a protocol client.
- For a module that works with other modules, read
  [working with other modules](references/peers.md).

## Where code lives

For integration extraction or independent module updates, read
[Hubble and module ownership](references/ownership.md). An external worker is not proof
that the integration's UI and logic are external.

For source organization, descriptor composition and release qualification, read
[the authoring guide](references/authoring.md). Official modules and reusable protocol
libraries live in the public Hubble-Modules repository. Build and test a module there
without a private Hubble checkout. A generated `module.mjs` may be large; never move
maintainable source back into it or hide a god file in a shared package.

Built-in protocols run in external workers while retaining their existing clients and
saved IDs. CCC and system actions use explicit workspace host scopes; other
integrations use physical-connection scopes.

## UI acceptance

Preserve each module's approved settings, actions, navigation, status and device
semantics when externalizing it. All spreadsheets use the host's shared Matrix surface
and active-editor command routing. Do not create a module-specific host screen or branch
on a module ID to restore a former UI. Identify a missing shared capability explicitly
and implement it generically through the appropriate host change. Normal descriptor
changes must work without rebuilding Hubble.

Record the host artifact digest, module archive digest, SDK and kit version and skill
revision. An app version number alone does not identify the tested implementation. Run
the same real-grid scenarios for Matrix and the module inside the application renderer:
selection, formulas, choices, fill, clipboard, menus, history, navigation, feedback
during typing, held saves, a second edit, rejection and unrelated-work preservation.
Include non-default workspace and workbook transfer. Mocked-grid tests and isolated
screenshots are supporting evidence, not UI-parity acceptance.

Keep every migrated module in the acceptance inventory until its applicable checks pass.
Identify whether it owns tables or uses Matrix's existing action columns; test both
legacy adapters and new generic actions where supported. Do not invent a module page
just to populate the checklist. State unavailable hardware and packaged or native checks
separately.

Carry the user's live-use constraints into every build, test and handoff; never infer
activation, restart or installation permission from a report or prepared installer. Run
offline fixtures in the existing checkout when live operation is protected. A
source-only handoff must say it has not been installed.

## When something in the kit is wrong

Run `node <kit>/module-tool.mjs report <project> [--url <origin>]` and give the user what
it prints, with the exact command that failed and its output. They can paste it into a
**Developer kit or API problem** issue at
https://github.com/Lightlab24/Hubble-Modules/issues/new/choose. When the API has no way
to do what the module needs, say so plainly and suggest an **API request** there,
instead of working around it with a hand-drawn control or a private Hubble file. Do not
open an issue yourself unless the user asks.
