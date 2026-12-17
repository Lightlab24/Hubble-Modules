# Developer kit history

What each developer kit added, newest first. For how to build a module today, read the
[developer guide](developer-kit.md). For what a host feature means and which Hubble has
it, read the [host features reference](../skills/hubble-module-author/references/host-features.md).

## Next kit

- Pair in Module Connections (`module-save-secret-v1`, Hubble 2.5.0-beta.3). A connection
  can declare `pairing.setting` and return a device-issued key from its `pair` hook.
  See [the pairing contract](../skills/hubble-module-author/references/contract.md#save-a-device-issued-pairing-key).

- The page kit: `module-page-kit-v1` (Hubble 2.4.0-beta.14). Hubble draws every general
  piece of a module page (buttons, fields, check circles, status, tags, strips, dialogs,
  menus, panels, sheets, the failure card, lists, tables, swatches, progress) from marks
  (`data-hubble-<piece>`) and mounts, and its look wins over the page's own CSS unless one
  element carries `data-hubble-own="<reason>"`. `@hubble/module-sdk/page-kit` has
  `attachPage`, `mountDialog`, `promptForm`, `mountSidePanel`, `mountPopover`, `mountMenu`,
  their option types and `PAGE_KIT_MARKS`. Call `await attachPage({ root })` once when the
  page starts; the mounts are plain calls after that. A page that uses the kit requires the
  feature, and there is no fallback for an older Hubble. See the page kit skill reference.
- `validate`, `pack` and `submit` run the page kit's checks. On a module that requires the
  kit, CSS that sets a look property on a kit piece, or on `td`, `th` or `tr` under
  `[data-hubble-table]`, without `data-hubble-own` is an error
  (`kit-undeclared-override`), and so are the errors of each group's checks. A module that
  does not require the kit is only warned of look it writes for a piece Hubble already
  draws, and fails only if it uses a kit mark or mount without requiring the kit.
- `showToast` takes `kind: "neutral"` and, for a failure, `actions`; `confirm` takes
  `details`. A control's and a slider's state take `disabledReason`
  (`module-controls-disabled-reason-v1`). A custom page hears when Hubble stops taking
  changes with `page.onLock` (`module-frontend-locked-v1`). Sheet cells take `sending`,
  `mixed`, `inherited` and `disabledReason`, and the `segmented`, `switch` and `button`
  kinds; `mountSpreadsheetControls` takes `cellEditor` and `onCellAction`.
- A dataset read may name 10,000 rows, and a module may follow 65,536 feedback rows, as
  Hubble 2.4.0-beta.14 does.
- Button presses: `module-button-press-v1` (Hubble 2.4.0-beta.14) adds the `buttons` host
  service. A module presses a button that holds one of its own Matrix cells, as a press on a
  Companion key does, with `context.services.request("buttons", 1, { method: "press",
  actionId })`, where `actionId` comes from the cell's feedback subscription. Hubble answers
  `{ pressed, message }` once the press starts. Require the feature and
  `host-service-registry-v1` and declare `host.buttons`; the SDK refuses a manifest with one
  and not the others. Hubble refuses a press of another module's cell, one while the module
  is starting or answering a read, and more than ten presses a second. TSL Tally 1.8.0 uses it
  for Button Tally. See "Pressing a cell's button" in the Matrix skill reference.
- Choice checklists: `module-matrix-choice-checklist-v1` (Hubble 2.4.0-beta.14) adds the
  `ordered-checklist` choice parameter: items the operator ticks and drags into order, drawn
  by Hubble with its own checkboxes and drag handles. The value is the ticked ids in order,
  saved as `steps=a|c|b`; `minChecked` (1 when absent) keeps that many ticked. The SDK
  refuses a manifest that uses it without the feature. TSL Tally 1.9.0 uses it for Button
  Tally's positions. See the choice editor section of the Matrix skill reference.

## Kit 1.8.1-dev.8

- `node ./module-tool.mjs help` lists every command, and each command says in plain
  words what went wrong and what to run next. Results are still JSON on standard output.
- `node ./module-tool.mjs report` prints the facts a problem report needs.
- `load` builds a project and runs it in a named Hubble, and reloads it on every later
  run. `submit` checks and packs it and opens the GitHub submission form filled in.
- `mcp-server.mjs` is a connector for AI coding tools, with the kit's commands, the
  running Hubble and the module rules as tools. `connect claude` and `connect codex` set
  it up, with the skill, in one line.
- `validate` returns `warnings`, including a page that draws a control Hubble supplies
  and a required feature name the SDK does not know.
- The skill gains the module page layout, pages Hubble draws, dialogs and alerts, and
  the host features reference, generated from `MODULE_HOST_FEATURE_CATALOG` in the SDK.
- `examples/module-page` is a working page in Hubble's layout, with Hubble's look by
  name and its shared controls.

## Earlier kits

The next developer kit adds `module-page-windows-v1`, for the Hubble release that shows a
module's page in a HubDash window of its own. The operator can then have the same page on
screen twice, and every copy is live and usable. Declare `windows: true` on the custom
section once every copy of the page follows what the others save; until then two copies
editing the same thing at once can lose a change. Such a page can also open parts of itself in windows it names with
`openWindow(view, title)`, read `view` to know which part to draw, and rename its window
with `setWindowTitle`. Hubble builds without the feature refuse a package that requires
it, so check the actual host's `describe` response and keep it out of releases meant for
older hosts. See "Open in several windows" in the custom pages skill reference.

Developer kit **1.8.1-dev.7** brings the SDK and the module-author skill up to Hubble
2.3.1. Each addition is optional and named by a host feature, so check for it in the
actual host's `describe` response and keep it out of releases meant for older hosts.

- Pages: `module-frontend-settings-v1` lets a custom page save its module's own
  settings with `saveSettings`; `module-frontend-restart-v1` keeps a page with
  `restart: 'keep-open'` open while its module restarts, with `onRestart`.
  `module-page-badges-v1` shows a count on a page's sidebar tab, and
  `module-page-wide-icons-v1` a wide logo beside its label.
- Controls: `module-controls-inline-v1` puts a switch or segmented choice on one line
  in a toolbar.
- Dialogs: `module-prompt-v1` asks the operator for values in a HubDash dialog, and
  `module-prompt-update-v1` refreshes the open dialog in place.
- Matrix feedback: `module-feedback-key-parts-v1` and `module-feedback-key-effects-v1`
  light a key's outline or bar and make it blink or fade; `module-feedback-triggers-v1`,
  `module-feedback-trigger-conditions-v1`, `module-feedback-trigger-groups-v1` and
  `module-feedback-triggers-64-v1` declare named feedback triggers, the rows they belong
  to, groups and up to 64 of them; `module-matrix-feedback-colors-v1` starts a column
  without live cell colours.
- Matrix holds: `module-matrix-hold-v1` lets press rows answer a hold too, and
  `module-matrix-hold-color-v1` colours the disc that fills while the key is held.

The skill also gains the naming guide and Hubble's look by name. Page settings, staying
open, page badges and inline controls need Hubble 2.3.1. See the custom pages, controls,
matrix and theme skill references.

Developer kit **1.8.1-dev.6** adds `module-page-icons-v1`: a sidebar page can name its
own icon with `pages[].icon`, an SVG, PNG, JPEG or WebP file under `ui/` that is listed
in `files` and is at most 256 KB. Hubble shows it in full colour in the sidebar and in
Module Connections; the operator can still pick another icon and a colour on their own
Mac. Hubble builds without the feature refuse a package that requires it, so check the
actual host's `describe` response and keep the icon out of releases meant for older
hosts. Prefer an SVG, or a PNG of at least 128 pixels, so it stays sharp when HubDash
is zoomed.

The next developer kit also adds `module-controls-v1`: Hubble's shared switch,
segmented choice, stepper, timecode field, buttons, lamps, meters, XY pad, standalone
choice and colour pickers, toasts and confirmations. Declare the field and status
options or mount them with `@hubble/module-sdk/controls`. Check for the feature in the
actual host's `describe` response. See the controls skill reference and
`examples/custom-controls`. There is no rotary knob.

The next developer kit adds `module-sliders-v1`: Hubble's shared slider, either as a
`slider` option on a number field or mounted in a custom page with
`@hubble/module-sdk/slider-controls`. Check for the feature in the actual host's
`describe` response. See the sliders skill reference and `examples/custom-slider`.

The next developer kit also adds `module-spreadsheet-history-v1`: a grid mounted with
`mountSpreadsheetControls({ history: true })` has Hubble keep its undo and redo, so a
module with no history of its own gets Command+Z, HubDash's Edit menu and the toolbar's
Undo and Redo buttons without writing any. Adding or removing a unit, a row or a sheet
joins the same history through `controls.history.recordChange`. Check for the feature in the actual host's
`describe` response; on a host without it the mount throws. See "Undo kept by Hubble" in
the spreadsheet controls skill reference.

Developer kit **1.8.1-dev.4** adds optional spreadsheet controls requiring these
capabilities from the actual host's `describe` response:

- `module-spreadsheet-column-visibility-v1`: empty collapsed fields and independently
  hideable groups. The shared Columns menu searches section and field labels.
- `module-spreadsheet-column-paint-v1`: `onVisibilityChanges(changes)` previews a
  checkbox drag and commits one batch on release; Escape cancels it.
- `module-spreadsheet-text-size-v1`: `mountSpreadsheetToolbar({ root, textSize })`
  mounts the Matrix text-size control without other toolbar sections.

The kit retains SDK 1.8.0, tools 1.6.0, API 1 and the existing full-page frontend
contract. Require Hubble 2.0.18 or newer plus the individual feature names;
installing the kit alone does not upgrade an older host runtime. Module layouts,
optimistic saves, history and device behavior remain package-owned. Whole-sheet
pinch/Ctrl-wheel zoom continues to use the existing viewport API independently.
See the spreadsheet-controls skill reference for integration and save semantics.

This kit builds independent module releases. SDK/tool versions, module versions,
module API versions and settings schema versions are separate. Node 22 or newer is
required. No Hubble application checkout or application rebuild is needed.

Developer kit **1.8.0** contains SDK **1.8.0**, module tools **1.6.0**,
and module API **1**. Full-page package frontends use `pages[].layout: "full-page"`
with one custom section and require `module-custom-pages-full-page-v1` / Hubble
2.0.18+. No fixed pixel height is needed; the package owns its header, tabs, footer
and internal scroll area. See `examples/full-page` and the custom-pages skill
reference. Existing fixed-height sections and mixed/native pages retain their
layout unless opted in.

The kit retains `module-matrix-fill-rules-v1` (Hubble 2.0.15):
modules declare copy/increment per field and may override that policy by action
through `rules[].set.fill`. See the Matrix skill reference and the exported
`matrix-feedback` example. Each editable Matrix/page-table field owns its policy;
observed and computed tables remain read-only.

It also adds `module-table-live-v1`: document tables may show module-owned live
values in declared editable columns while ordered saves are pending. The shared
host protects active edits and keeps transient observations out of persisted
documents. Require the feature explicitly; this needs compatible host support,
not just an updated SDK. See the native-workbooks skill reference.

The kit adds `module-matrix-field-presentation-v1`: a Matrix field or its row
rules can declare an offline `textColor`. This covers numeric values and formulas;
choice-specific colors take precedence. It requires an explicitly compatible host.
The kit also retains the row highlights/computed dependencies and quiet incomplete
draft declarations introduced in 1.7.0-dev.5. See the Matrix and native-workbook
skill references for their required features.

The kit also retains `module-matrix-input-source-v1` (Hubble 2.0.12):
modules can supply an editable input separately from the resolved display of a
legacy reference. This keeps clipboard and fill on user-facing values. See the
Matrix skill reference and `examples/matrix-feedback`. Numeric reference
resolution, friendly labels and series/copy declarations belong in packages;
the shared host supplies editing, rendering, fill dispatch and persistence.

Candidate kit 1.5.0-dev.5 adds package-owned browser frontends through the public
`@hubble/module-sdk/frontend` entry and the `examples/custom-canvas` project.
See [custom pages](../skills/hubble-module-author/references/custom-pages.md) for
the compatibility declaration, build options, bridge and current limits.

Candidate kit 1.5.0-dev.7 also includes portable documents and shared datasets:
see [documents](../skills/hubble-module-author/references/documents.md) and
[datasets](../skills/hubble-module-author/references/datasets.md). The canvas example
links a shared cell by stable identity and uses the same saved data from its Matrix
action. These contracts require the declared candidate host features; the kit does
not install them in an older Hubble app.

Candidate kit 1.5.0-dev.8 adds [package-owned helpers](../skills/hubble-module-author/references/helpers.md):
declared Node/native processes, verified assets and lifecycle managed by the host.
The canvas example's preview renderer is now a separately bundled Node helper.

Candidate kit 1.5.0-dev.9 adds [workspace instances](../skills/hubble-module-author/references/workspace-instances.md).
The canvas example now declares workspace scope. Compatible packages can register
one instance per module ID per workspace without a device connection or host enum.

Candidate kit 1.5.0-dev.11 adds scoped logical contexts, disabled-connection local
state, shared ordered-number/palette editors, atomic multi-field choices and
optional nullable numeric fields. See `examples/matrix-collections` and the
contexts/local-state and Matrix skill references. These remain additive API 1
contracts with explicit host feature requirements.

Candidate kit 1.5.0-dev.12 completes the disabled-state declaration with
`matrix.availableWhenDisabled`. It keeps declared local actions available in
Matrix and Advanced actions while leaving device commands disabled. The local
cue example tests both lifecycle modes.

Candidate kit 1.5.0-dev.14 adds generic native-control grants, workspace Matrix
discovery and paired shortcut editors. See `examples/native-controls` and
[native controls](../skills/hubble-module-author/references/native-controls.md).
It also preserves optional workspace connection contexts and validates native
feedback in the example. The unpublished dev.13 artifact is superseded because
its example used an invalid timestamp for inactive feedback.
Its test supplies an inert provider; it does not automate the operator's Mac.
Application profiles and native focus guarantees remain a separate capability.

Candidate kit 1.5.0-dev.10 added package-owned document preparation and pure version
migrations, atomic with package selection, plus declarative duplicate defaults.
See [documents](../skills/hubble-module-author/references/documents.md) and
`examples/prepared-document`. Hubble supplies persistence and shared controls;
the package supplies validation, normalization, migrations and workflow decisions.

Run the published 1.0.0 kit from its canonical directory as shown above. Its direct
entry guard can silently skip an absolute path containing a macOS directory alias
such as `/var` instead of `/private/var`.
Version 1.2.0 resolves the CLI entry through symlinks, and kit qualification checks
each command's result so a skipped invocation cannot count as a passing test.

For the required custom frontend, shared-data/document, Matrix-composition and
helper model, read [the extension model](../skills/hubble-module-author/references/extension-model.md).
It distinguishes required platform work from supported APIs. Current declared
settings/table/status/controls pages remain supported. The 1.5.0-dev.8 candidate
adds [custom frontend sections](../skills/hubble-module-author/references/custom-pages.md)
and [portable documents](../skills/hubble-module-author/references/documents.md) for
the intended Hubble 2.0.11 host, together with shared dataset links and helper
lifecycle. Check capabilities and platform limits; installed 2.0.10 cannot run
these new contracts. Large portable binary-asset storage remains separate work.

`examples/matrix-feedback` targets the existing Hubble 2.0.10 Matrix API.
`examples/matrix-row-fields` demonstrates the candidate 2.0.11 row-dependent
editors and native source migrations. The latter requires features unavailable
in 2.0.10; building it is not permission to activate it on an incompatible host.

### Sidebar screens

SDK/tools/kit 1.1.0 adds [declarative sidebar pages](sidebar-pages.md) for Hubble
2.0.2 (`module-pages-v1`). The kit includes `examples/sidebar-page`, a local simulator
with settings, a typed spreadsheet and live status. Module-only changes can add pages,
sections and columns on a compatible host.

### Matrix API in kit 1.4.0

API 1 adds package-owned Matrix descriptors and feedback subscriptions on Hubble 2.0.10. Read [the Matrix contract](../skills/hubble-module-author/references/matrix.md) and use `examples/matrix-feedback`. Device-specific editors, controls and appearance rules belong in the external package. A module-only update must be demonstrated against unchanged host bytes.

Candidate kit **1.5.0-dev.17** adds `native-menus@1`, exact executable and root
selection, process preconditions, focus evidence, and the independent
`examples/native-menu` package. LiveGrade 1.1.0 declares its profiles, slot rules,
settings and Matrix fields through these public APIs. API major remains **1**;
the feature requires candidate Hubble **2.0.11**. This candidate does not replace
installed Hubble 2.0.10 or publish/overwrite the pinned developer kit.

#### Page and peer actions

SDK 1.6.0 adds `actionUi: false` for modules whose actions belong to peer calls or
existing saved documents rather than new Matrix/Advanced action pickers. This
requires Hubble 2.0.13 and `module-action-authoring-v1`; API 1 remains unchanged.
The sidebar-page example demonstrates this policy. Module Tools 1.5.0 rejects
Mock package creation and distribution. Mock is only a test fixture, not a module
users can install or choose.

### SDK 1.2.0 candidate

The isolated 1.2.0 kit includes [the independence API](independence-api.md) and an
`examples/independent-api` project. It demonstrates richer forms, contextual choices,
service descriptions and pure action/feedback migration using local simulator state.
The SDK and tooling versions remain independent of a module's version. These candidate
artifacts have not been published; use the locally generated kit for offline checks.

### Module exchange examples

The kit includes `examples/exchange-provider` and `examples/exchange-consumer`.
They use an inert counter to demonstrate [routed data and approved actions](module-exchange.md),
including module-owned automatic reactions and subscription cleanup. These examples
are not production catalog modules. A module that always works with a kind of peer should
[declare it](module-exchange.md#declared-peers) in `exchange.peers`, so it connects with
no operator step.

### Custom module spreadsheets

- Use the [spreadsheet controls API](../skills/hubble-module-author/references/spreadsheet-controls.md)
  to mount supported Hubble controls in a custom layout. Your module supplies
  cells and handles edit batches. Declare the host features for the controls
  you mount.
- Use the [styling and implementation guide](../skills/hubble-module-author/references/spreadsheet-styling.md)
  to build your own controls with the same visual and interaction conventions.
  Use both paths in the same view when you want a mix of shared and custom UI.

Patch Sheet in `examples/custom-spreadsheet` pairs a module-owned layout and
shared controls with a native workbook over the same portable document.
