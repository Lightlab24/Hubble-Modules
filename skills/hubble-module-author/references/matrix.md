# Module-owned Matrix columns (API 1)

Require Hubble 2.0.10 and `module-matrix-v1` plus
`module-feedback-observers-v1`. These are additive API 1 features. A host upgrade
is needed once to supply these generic capabilities. Subsequent changes to a
module's choices, fields, rules, labels or presentation ship in that module.

Declare `manifest.matrix`; do not add a module-specific React component, device
name check, receiver or feedback rule to Hubble. See the kit's
`examples/matrix-feedback` for an independent, non-device example.

## Columns and editing

The descriptor names an `actionId`, `feedbackId`, `primaryField` and `fields`.
Declare the action and feedback IDs in the manifest as well. New custom field IDs
use `module.<name>`; `enabled` and `actionType` are shared reserved names. Preserve
field identities across updates: they identify saved sources, formulas and layout.
The SDK validates this namespace and the existing legacy field IDs. Host-generated
Connection, Status and Last Result columns cannot be redeclared as editable fields.
The verified descriptor travels with the package binding for offline editing and
workspace transfer. A descriptor is limited to 64 KiB and the complete binding to
270,336 characters, including settings.

Up to 32 module fields are supported. The host supplies its shared Enabled control when omitted; a declared `enabled` field must be boolean.

A collapsed column shows only its primary field until the operator picks more. With
`module-matrix-collapsed-fields-v1` (Hubble 2.4.0 beta 13) a matrix can name up to
eight shown fields as `collapsedFields`, such as a router's
`["actionValue", "actionType", "enabled"]`. A new column keeps those on screen while
collapsed, in that order, and starts with them when expanded. Operators can still
change both per column, and columns already in a workspace keep their own layout.

Fields declare type, default, validation, `formula`, `fill: 'copy' | 'series'`,
visibility and `enabledWhen`. Disabled fields retain their draft source but are
passed to execution as null. `variants` overlay field constraints from connection
settings. `inactiveWhen` leaves a row unconfigured; `observerWhen` publishes its
feedback without adding a button-press command. `choice: true` conditions match
the base choice independently of its parameters.

Declare `fill` explicitly for every editable Matrix field. Use `copy` for IDs,
choices, colours and shared settings; use `series` for sequential addresses,
camera/feed/slot numbers and numbered labels. Numeric type alone is not a policy:
a timeout or duration often needs copying. The compatible default remains `copy`.

SDK 1.7.0 and Hubble 2.0.15 add `module-matrix-fill-rules-v1`. A field whose
meaning changes by action can override `fill` in its existing `rules[].set`:

```ts
{ id: 'module.value', label: 'Value', type: 'number', default: 1, fill: 'copy',
  rules: [{ when: [{ field: 'actionType', values: ['select-slot'] }],
    set: { fill: 'series' } }] }
```

Require `module-matrix-row-fields-v1` and `module-matrix-fill-rules-v1` for this
declaration. The host resolves the rule from current row inputs, including pending
edits. A fill lane spanning different copy/increment rules is rejected without
changing cells; independent columns may have different policies. Formula sources
still translate relative references under either policy. Keep ordered selections
and opaque references on `copy`; do not accidentally increment part of a list.
Test changed actions, held saves, incompatible rows and subsequent edits. These
decisions remain in the package; no integration-name branch belongs in Hubble.

Keep fields required when execution needs them. In Hubble 2.0.11's shared
compiler, a blank or whitespace-only literal in an enabled required field is an
incomplete-configuration warning: its source remains editable and no action is
published, including an older valid action. Nonblank invalid values and formula
errors retain their validation errors. Do not make a required execution input
optional merely to hide a red cell. Use `inactiveWhen` when the module's workflow
intentionally treats an empty selection as an unconfigured row. Test blank,
invalid, disabled and valid rows independently, including a second edit after a
failure. Module validation or execution failure must not lock the workbook;
report any host editing lock separately from a device or field warning.

With `module-matrix-choice-presentation-v1`, static `fields[].choices` can supply
fallback labels and optional `textColor: '#RRGGBB'`, including text fields that
also use `choiceProvider`. Hubble renders these labels and exact text colors
without waiting for feedback or a device connection. A current observation may
supply a richer label; it does not erase the declared text color. Labels and
colors are presentation only: they never rewrite a saved source or report
execution feedback. A choice's `value` is saved only when someone picks it.
Require the feature explicitly. Older hosts do not support choice text colors.

While the package is not running, or its `choiceProvider` otherwise cannot answer,
the Matrix dropdown offers the field's static `choices` and hides the provider's
error when it has any to offer. Entries with the same label are one choice and
the first spelling is the one saved, so list canonical values before aliases.
Companion `choiceFields` are saved blank; keeping a row's current choice saves
nothing, which leaves them and any older spelling alone. Choices matching
`matrix.availableWhenDisabled` are left out; the running package can still offer
them. The running package's answer replaces this list as soon as it arrives, even
when it is empty. A field with no static `choices` still lists nothing and shows
the provider's error, and older hosts do so for every field.

With `module-matrix-field-presentation-v1`, a field can declare
`textColor: '#RRGGBB'` directly or through `rules[].set.textColor`. This colors
numeric, manual and formula-derived values even while the device is offline or a
save is pending. The host resolves the rule from current row inputs. A declared
choice's `textColor` takes precedence over the field color. Observation labels
and background feedback remain independent; no live observation is required.
Require this feature explicitly, including when a color is supplied by a variant.
This affects presentation only and never changes saved values or device state.

`choiceEditor` supplies choices and optional boolean/colour-pair parameters.
Parameterized choices stay open until Apply; ordinary choices commit and close.
Parameters may have `enabledWhen` rules. Use `decodeModuleChoice` and
`encodeModuleChoice` rather than inventing a second source codec. `explicit`
distinguishes untouched plain sources from edited preferences. Aliases and
`preserveParameters` support old saved values without rewriting them.

A parameter can also be an `ordered-checklist`, with `module-matrix-choice-checklist-v1`:
items the operator ticks and drags into order, such as the positions a switch steps
through. Hubble draws each row with its own checkbox, a drag handle, an optional colour
swatch and the item's step number; Alt+Up and Alt+Down move a row from the keyboard. The
value is the ticked ids in order, saved as `steps=press|tally`, so copy, paste and fill
carry it like any cell. `minChecked` (1 when absent) keeps that many ticked; `default` is
the list a new cell starts with. Say in the choice's `description` what the order means.

```ts
{
  id: "steps",
  label: "Switches between",
  type: "ordered-checklist",
  options: [
    { id: "press", label: "Tally + Button", color: "#B91C1C" },
    { id: "tally", label: "Tally", color: "#B45309" },
    { id: "off", label: "Off" },
  ],
  default: ["press", "tally"],
}
```

### Editable input and resolved presentation (SDK 1.5.0)

Keep the user's literal or formula as the saved source. Resolve a camera number,
address or other reference inside the module; do not replace it with a UUID merely
because discovery found a matching device. With `module-choice-bindings-v1`, return
the editable value in a choice's `values[fieldId]`; its `id` may still identify the
discovered record. Declare `fill: 'series'` for incrementing addresses or numbered
names and `fill: 'copy'` for shared settings. Missing fill declarations default to
copy. A display label is never a fill seed.

Hubble 2.0.12 adds `module-matrix-input-source-v1`. Require that feature before
publishing `appearance.cells[fieldId].inputSource` (a string, at most 4096 characters).
This supplies the editable/clipboard/fill input for a legacy stored reference,
while `label` supplies its resolved display. For example, a saved record key can
produce `{ color: null, label: 'Camera 16 · Studio', inputSource: '16' }`.
The host applies this projection only to a matching, current observation and never
rewrites the saved source or replaces a formula. It is transient feedback, excluded
from workspace and full-document transfer; those preserve original stored sources.
New numeric edits remain numeric. Missing or ambiguous references must remain
correctable, and may not silently select a different device. Publish local reference
presentation even when button colouring is disabled. Do not store live feedback in
settings or duplicate the host's spreadsheet editor in the package.

### Live key text from a cell (`module-matrix-cell-text-v1`)

A cell can say what a key should show for it now: publish `appearance.cells[fieldId].text` (at
most 160 characters) beside `label`. `label` is what the cell shows in the grid; `text` is the
short form for a key, such as a router's name for a saved number, or the destination a switch
is on. When a key's Button Text is a formula that only points at one of the key's own module
cells (`=K5`), Hubble shows that cell's `text` on the key and updates it whenever the module
publishes a new one, with no republish. The compiled text stays as what the key shows while
the module is away or says nothing. Require the feature before publishing `text`: an older
Hubble refuses an appearance that contains it.

### Fields the module supplies (`module-matrix-read-only-fields-v1`)

Add `readOnly: true` to a field whose value comes from the module, such as a reading a
device reports. Hubble draws it as a read-only cell: no caret, no fill handle, a thin
outline when selected, and typing, paste, fill and clear pass over it. The saved value
stays the field's `default`; show the live one by publishing `cells[fieldId].label`. This
one is a declaration, not something published at run time: an older Hubble rejects a
manifest that contains `readOnly`, so a module that uses it must require the feature and
cannot fall back to checking.

The kit's `examples/matrix-feedback` demonstrates separate editable values and
resolved labels without a device-specific host adapter. Test old stored references,
typed input, choice selection, copy/paste, fill, formulas, stale feedback and held
saves independently. A host lacking this feature needs one generic host update;
subsequent resolver, label and fill-rule changes ship in the module package.

`choiceProvider` uses contextual `discoverChoices`: the module receives the draft
values, query, pagination and cancellation signal. Require `module-choices-v2` for a
list that searches or pages against the row being edited. Device filtering belongs in
the module. `onChoose` sets declared companion fields in the same undoable edit.
Manual values use the field's validation; clearing retains an invalid draft for
correction. `mapping` exposes the same fields for mapping a discovered item to a
stable Matrix row and column.

`columnSettings` uses the public settings fields. Settings belong to the column,
are copied with it, and participate in undo, workspace transfer and full-workbook
clipboard transfer. `columnControls` names commands handled by
`call('matrix-control', { controlId, actionColumnId }, execution)` in the module.
The host checks the current workspace, worker generation and column ownership.

`legacy` is a compatibility mapping for an existing saved adapter and settings
key, not permission to add another host-specific implementation. Untouched
legacy sources and column IDs remain intact.

Rows of a matrix kept on such an adapter keep that adapter's saved row fields. On a
Hubble with `module-feedback-legacy-rows-v1` they may also carry the key feedback
fields (`feedbackColor` as the trigger cell, `feedbackTriggers`, and the Light up
part and effect), so a legacy-adapter matrix can declare `triggers` and its rows
appear in the key's Feedback column. TSL Tally's Red tally, Green tally and
Following use it. Without that feature such rows refuse those fields, so require it.

## Candidate additive contracts for Hubble 2.0.11

These features are under source qualification. Hubble 2.0.10 does not advertise
them; require the feature explicitly and verify the running host with `describe`.
Do not infer availability from the developer-kit version.

- `module-matrix-context-v1`: opt in to normalizing an old adapter with
  `legacy: { adapter, normalize: true }`. A physical connection can additionally
  declare its old `connectionType` to leave the host's legacy settings enum.
  Existing identities, sources and layout remain. `variants.when` may read
  `column.commandId` to supply defaults for old command-specific columns.
  Internal migration markers belong to Hubble; never author or alter them.
- `module-matrix-row-fields-v1`: use field `rules: [{ when, set }]` for row-dependent
  type, bounds, requiredness, choices and colour mode. Conditions reference other
  declared fields. Use `resolveModuleMatrixField` before module-side validation.
  `colorMode: 'pair'` uses the shared inactive/active colour control and stores
  `#112233 | #445566`. Preserve this order. Invalid drafts remain editable and
  must not dispatch commands or stop feedback for other rows.
- `module-matrix-migrations-v1`: a versioned `migrateSavedActions` callback receives
  native sources in `item.matrix: { id, fields: { fieldId: { mode, source } } }`.
  Increment `savedActionVersion` when migrating these sources. Preserve every
  item identity, ordering, source key and native/generic document kind. Add a
  field or explicitly transform its value; never silently drop an unknown saved
  field. The host does not expose cached evaluations or the connection-owner
  field. Selecting a package that cannot read an existing native document must
  fail without changing data. Removing a selection retains its saved document.

Generic action/JSON columns from older packages remain readable; declaring a
native Matrix must not silently reinterpret their JSON as cell values. Qualify
both forms, Advanced actions, formulas, selection rollback and database restart.
The kit's `examples/matrix-row-fields` demonstrates dependent limits, inactive/active
colours and a source migration that retains formulas and unknown fields. It uses
only local state and requires these candidate host features.

Additional shared controls in kit 1.5.0-dev.11 use explicit feature declarations:

- `module-matrix-collections-v1`: a text field may declare `orderedNumbers` with
  `min`, `max`, `minItems`, `maxItems` (up to 64) and `itemLabel`. The shared editor
  preserves order and rejects duplicates. Use `parseModuleOrderedNumbers` in the
  module. A colour field may declare `colorMode: 'palette'` and
  `colorPalette: { defaults, itemsField, itemLabel }` for up to 16 positions.
  Use `parseModuleColorPalette`/`formatModuleColorPalette`; dormant colours and
  the single-item colour remain saved when the active item count changes.
- `module-choice-bindings-v1`: contextual choices may return `values` for the
  primary field and companion fields listed in that field's `choiceFields`.
  Hubble validates the allowlist and applies the selection as one edit with one
  undo step. Put device/group interpretation in the provider; no host ID checks.
- `module-optional-numbers-v1`: optional numeric settings/table fields may use
  `default: null`. An empty value remains null, never zero. Required fields still
  reject empty drafts. In Matrix, requiredness may vary by row while inactive
  numeric fields retain their original sources.
- `module-contexts-v1`: `matrix.context: true` supplies the owning logical
  context ID to discovery, execution and feedback. See
  [contexts and local state](contexts-and-local-state.md).

The `examples/matrix-collections` project demonstrates ordered values, retained
palette colours and one-edit choices without any integration-specific host code.

`module-resource-limits-v1` supplies `context.services.request('resources', 1, ...)`
with `host.resources` and `host-service-registry-v1`. Acquire bounded claims with
`{ method: 'acquire', claims: [{ key, limit }], ttlMs }`; a granted response contains
`leaseId`. Release it in `finally` with `{ method: 'release', leaseId }`. Claims are
atomic and shared only within the workspace/module identity; leases also end with
their operation or generation. The module chooses device/origin keys and limits.
Hubble enforces generic capacity, ownership and cancellation. Acquiring requires
an explicit command, never startup or feedback observation.

For paired shortcut editing and workspace-scoped choice providers, see
[native controls](native-controls.md). They use generic declared capabilities;
workspace tools do not need a synthetic physical connection.

## Observations and execution

Implement `subscribeFeedback(subscriptions, { signal })`. Each Matrix subscription
has the declared feedback ID and fields:

```ts
const fields = {
  actionId: "row-action-id",
  actionColumnId: "stable-column-uuid",
  values: { "module.level": 75 },
  settings: { threshold: 50 },
};
```

`values` are validated/evaluated row values; `settings` are the effective column
settings. A disabled synthetic column subscription can exist before any row is
valid, so column controls can still work. Replace the previous subscription set,
publish its current state immediately, and update it when observations change.
The host reapplies subscriptions after worker replacement. This callback is
observational: it must not execute device commands or request mutating host services.
Button execution receives the same fields in the declared action. Keep commands
in `execute`/explicit controls and check cancellation.

Publish `{ id, fields, state, observedAt, appearance }` using the exact subscription
identity. `appearance` can contain `backgroundColor`, `glow: { color, cycleMs }`,
and `cells: { [fieldId]: { label?, color, inputSource? } }`. The optional
`inputSource` requires the feature described above. Colours are six-digit RGB hex;
glow cycles are 500–10,000 ms. Emit null appearance values for stale, disconnected
or disabled observations. The module decides protocol truth and appearance; the
host paints cells without replacing grid data and animates the fastest active
button glow. A presentation receipt must not repaint newer edited values.

Operators can turn a column's live cell colours off, or back on, with **Show
Feedback Colors** in the column's right-click menu. It changes only the Button
Matrix: keys light the same either way, and labels and `inputSource` still show.
With `module-matrix-feedback-colors-v1` a matrix can start its columns with them
off by declaring `"showFeedbackColors": false`; leave it out to show them. A
column the operator hasn't changed follows the declaration, so a later version
that changes it reaches that column. The column's own choice is saved with it
and travels with copies and workspace exports.

Hubble draws a key with up to three coloured parts: the background, an outline and
a bar along the bottom. `backgroundColor` stays the row's feedback colour; Hubble
puts it on the part the operator chose with Light up in the Tally Color popup, which
is the background unless they chose Outline or Bar. With `module-feedback-key-parts-v1`
the appearance can also contain `outlineColor`, which always lights the outline, and
`barColor`, which always lights the bar. A lit part shows even when the button has no
colour of its own for it. Emit null for a part that should stop being lit. When
several feedbacks light the same part, the usual feedback order decides, part by
part. Companion keys show the outline and bar through the image layer Hubble sends
under Companion's text. Require the feature before emitting either field, because
older hosts reject an appearance that contains them.

With `module-feedback-key-effects-v1`, `outlineEffect` and `barEffect` make a lit
outline or bar move: `{ kind: 'blink' | 'fade', cycleMs }`, where `cycleMs` is one
full cycle from 200 to 10,000 ms. A blink is on for the first half of the cycle; a
fade starts bright, dims and comes back. All keys follow one clock, so parts with the
same timing move together, on Stream Deck and Companion keys alike. An effect applies
only while its part is lit, and emitting null makes it steady again. Operators set
the same effects for their own rows in the Tally Color popup.

### The lane's own state (`module-matrix-summary-v1`)

On the Button Matrix each action column is a lane. Hubble knows whether the module is
running and counts the lane's saved rows. Only the module knows that one of its units is
offline, or which camera is active. Say it on the column's own subscription, the one
whose `actionId` is `column-<actionColumnId>` (`moduleMatrixColumnActionId` builds the
name):

```ts
subscribeFeedback(subscriptions) {
  // An older Hubble refuses `lane`, and this module does not require the feature.
  if (!hostSupports(context, "module-matrix-summary-v1")) return;
  for (const subscription of subscriptions) {
    const { actionId, actionColumnId } = subscription.fields;
    if (actionId !== moduleMatrixColumnActionId(actionColumnId)) continue;
    context.publishFeedback({
      ...subscription,
      state: "inactive",
      observedAt: new Date().toISOString(),
      appearance: {
        lane: {
          summary: "Active camera: CAM 2",
          warning: "FS-HDR 2 offline",
          attention: "1 unit offline",
        },
      },
    });
  }
}
```

- `summary` (at most 80 characters) goes in the lane's footer after Hubble's own counts.
- `warning` (at most 80) goes in the footer in the warning colour. Name the device.
- `attention` (at most 40) goes beside the lane's name, and the lane's dot turns amber
  while it is set. Say how many and what: "1 unit offline".

Publish `lane: null`, or an appearance without `lane`, when there is nothing to say.
Hubble's own states come first: a lane that is switched off, not running or reconnecting
shows Hubble's words, not the module's. Hubble ignores `lane` on a row's feedback, stores
none of it, and shows nothing once the module stops. An older Hubble refuses an
appearance that contains `lane`, so publish it only when
`hostSupports(context, "module-matrix-summary-v1")` says yes. That check is better than
requiring the feature: the module still installs on an older Hubble and behaves there as
it did before. See [requiring a feature, or checking for it](contract.md).

### Stale and not sent cells (`module-matrix-cell-states-v1`)

A cell of a row can carry two marks beside its `color` and `label`:

```ts
appearance: {
  cells: {
    "module.transform": {
      color: null,
      stale: { reason: "FS-HDR 2 is offline" },
      notSent: { waitingFor: "FS-HDR 2" },
    },
  },
}
```

- `stale` says the value belongs to a device that cannot be reached now. Hubble draws
  the value dimmed. `true` is enough; `{ reason }` (at most 80 characters) adds the
  reason the resting pointer is told, in the Button Matrix and its Condensed view. The
  keys are not shown it, as on a module's own sheet.
- `notSent` says the value has not reached its device. Hubble draws the whole cell in the
  Not sent yellow. `{ waitingFor }` names the device when a device is the reason: the cell is
  then heard as "Pending", as on a module's own sheet, and Hubble tells a screen reader "Not
  sent. Waiting for FS-HDR 2" (in the Button Matrix, while the
  pointer is on the cell; in its Condensed view, always). A not-sent cell shows no bubble
  to the pointer or the keys, in the Button Matrix or its Condensed view, as on a module's
  own sheet, so the yellow is all the eye is shown.

Use `notSent` only for a value the module itself sends to a device outside a key press,
and only while that send is waiting. A saved value that a key press will send later is
not "not sent"; a module with nothing of that kind shows no tag. Call it "Not sent"
everywhere; the one other word is Hubble's own tag, "Pending", when a device is named as
the reason. Never another, such as "Queued" or "Changed". Leave a mark out, or publish
`false`, to clear it. Hubble repaints only the rows whose marks change. An older Hubble
refuses an appearance that contains either mark, so publish them only when
`hostSupports(context, "module-matrix-cell-states-v1")` says yes, in preference to
requiring the feature.

### Feedback triggers

With `module-feedback-triggers-v1` a matrix can name the states it reports and let
operators decide how each one looks, row by row. Declare them on the matrix,
highest priority first, each with the part it lights by default:

```json
"triggers": [
  { "id": "recording", "label": "Recording", "part": "bar", "color": "#E3242B",
    "effect": { "kind": "blink", "cycleMs": 800 } },
  { "id": "selected", "label": "Selected", "part": "background", "color": "#1FA34A" },
  { "id": "online", "label": "Online", "part": "outline", "color": "#2563EB" },
  { "id": "offline", "label": "Offline", "part": "outline", "color": "#8A8F98" }
]
```

`part` is `background`, `outline` or `bar`; `effect` is optional and steady when
absent. Up to 64 triggers, with unique IDs. A matrix with more than 16 needs
`module-feedback-triggers-64-v1` in `host.requiredFeatures`, since older hosts refuse it.

When different rows mean different things, give a trigger `when`, the same conditions
fields use for `enabledWhen`, so it belongs only to those rows. With
`module-feedback-trigger-conditions-v1`, a row lists, edits and lights only its own
triggers:

```json
{
  "id": "all-enabled",
  "label": "All enabled",
  "part": "background",
  "color": "#37A65B",
  "when": [{ "field": "actionType", "values": ["enable-all-cameras"] }]
}
```

Give each action its own IDs when the defaults differ; two triggers can share a label.
A row's saved changes for a trigger that no longer belongs to it are ignored. Then report which are on in the
appearance: `{ triggers: ['online', 'selected'] }`. Several triggers can be on at
once and each lights its part, so one key can show recording on the bar, selection
on the background and connection on the outline. When two want the same part, the
one higher in the list wins, which is how `offline` only shows when `online` is not
on. An empty list, or null when the observation is stale, lights nothing.

When `triggers` is present Hubble draws the key from the triggers alone and ignores
`backgroundColor`, `outlineColor`, `barColor` and their effects, so a module can
still send those for older hosts. `backgroundEffect` (same shape as the other
effects, same feature) makes a lit background blink or fade; it works with or
without triggers.

Operators edit the looks from the matrix's trigger colour cell: `triggerField`, or
the first colour field when it is absent. A matrix with triggers needs one. That
cell shows the row's triggers as coloured segments and opens a list where each
trigger can be ignored, moved to another part, given another colour, made to blink
or fade, or put back to the module's look. The row saves only what differs from
your declaration, so a later version that changes a default still reaches every
row that kept it. The changes travel with workspace exports. Hubble keeps the
trigger cell's own value but no longer draws it; don't rely on it for anything a
new host shows.

When several triggers are one setting to an operator, such as the states of a
connection that are on one at a time, give them the same `group`. With
`module-feedback-trigger-groups-v1` Hubble lists them together in one box, lights them
on one part ("Connection lights · all three"), and after their looks change on one key
offers to put the same looks on every key of the module that has the group, in one save
and one Undo. Members sit next to each other in the list and share their default part
and the group's label. `marks` (up to four, each a short label and `on`, `off` or
`unknown`) say what a state means, and show in place of the part summary:

```json
{ "id": "online", "label": "Online", "part": "bar", "color": "#2563EB",
  "group": { "id": "connection", "label": "Connection" },
  "marks": [{ "label": "RIO", "state": "on" }, { "label": "Camera", "state": "on" }] },
{ "id": "rio-offline", "label": "RIO offline", "part": "bar", "color": "#F97316",
  "group": { "id": "connection", "label": "Connection" },
  "marks": [{ "label": "RIO", "state": "off" }, { "label": "Camera", "state": "unknown" }] }
```

A host without the feature refuses a matrix that uses `group` or `marks`, so require
it. Grouping changes nothing a row saves: each key still keeps its own looks.

### Hold to confirm

A matrix can ask for some press rows to answer a hold too, such as a record button
that starts on a tap but only stops on a hold. Declare `hold` with `ms` of 1000, 2000
or 3000 and optional `when` conditions, and require `module-matrix-hold-v1`:

```json
"hold": { "ms": 2000, "when": [{ "field": "actionType", "values": ["record-camera"] }] }
```

Hubble gives those keys a hold lane, on Companion and on Stream Deck, without the
operator adding a Long Press row. The press then runs when the key is let go before
the hold, and the hold runs once it is reached, never both. The same action runs
either way; read `context.gesture` (`press` or `long-press-2s`, for example) to decide
what each does. Rows already timed to a hold, by their own lane or their column, are
left as they are. A key with other actions on its Press row also fires them on
release from then on, which is the cost of telling a tap from a hold.

While a held key counts down, Hubble fills a disc on its face in 16 steps, full when
the hold runs; it is white, and from half full the key's text turns black or white,
whichever reads on the disc. To use your own colour, add `color` as `#RRGGBB` and
require `module-matrix-hold-color-v1` too:

```json
"hold": { "ms": 2000, "when": [{ "field": "actionType", "values": ["record-camera"] }], "color": "#E3242B" }
```

Use `runtimeDirectory` for local runtime state that must survive module versions.
Document any data excluded from workspace export. Tally's follow-state file is
local runtime state; row colour/glow choices and column defaults are portable.
Cross-module actions use `context.modules` and declared peers or explicit workspace
permissions, never a Tally-specific host service. See
[working with other modules](peers.md). Observation subscriptions do not grant action
permission. Ambiguous peer selection must fail clearly.

### Pressing a cell's button

A module can press a button that holds one of its own Matrix cells, as a press on a
Companion key does: every press action on that button runs, and HubDash and the Status
Log show it like any other press. TSL Tally does this when a camera goes on air. Require
`module-button-press-v1` and `host-service-registry-v1`, declare `host.buttons`, and
call it with the cell's `actionId` from its feedback subscription:

```ts
const { pressed, message } = await context.services.request("buttons", 1, {
  method: "press",
  actionId,
});
```

Hubble answers once the press starts, not when the button's actions finish. `pressed` is
false, with a reason, for a cell that is not on a published, enabled button, a cell of
another module, or past ten presses in one second. A press is refused while the module
is starting and from inside `subscribeFeedback`, a query or a choice lookup: press in
answer to the device or to an operator command, and only on a change, so a reconnect or
a restart never presses again by itself.

## Acceptance

Test the same generic renderer with Tally and an unrelated module. Include plain
and parameterized choices, discovery/manual/formula values, atomic companion
edits, copy versus series fill, clipboard, column copying, independent histories,
feedback during typing, held saves, second edits and rejection. Exercise
non-default transfer and real-worker restart. Verify stale feedback clearing and
that observing never executes a device action. Demonstrate a module-only update
with unchanged installed Hubble bytes; source tests alone do not prove that claim.

## Action authoring ownership

`manifest.actionUi: false` (SDK 1.6.0, API 1) opts the whole package out of new
Matrix and Advanced action authoring. Require `module-action-authoring-v1` and
Hubble 2.0.13 or newer. Pages, peer calls, feedback and existing saved actions
remain supported. The verified selection stores the policy and carries it through
workspace transfer. Omission means the existing authoring behavior, not a rewrite
of saved settings. Use this for tools such as TALLY Switch, whose follow control
already belongs in the TSL action and its own sidebar page.

A declared Matrix with a legacy adapter is offered once for that connection; the
host must not add a duplicate generic Module actions entry for the same surface.
Older packages without a Matrix may still expose distinct generic actions. Test
addition and Advanced pickers against the real catalog, not a hand-filtered fixture.
See `examples/sidebar-page` for a package with a callable peer action and no new
button authoring entry. Mock is not an authorable package and is never a release
dependency; test fixtures must remain outside `modules/` and shipped runtime exports.

## Quiet incomplete drafts

A required Matrix field may declare `showIncompleteWarning: false` when the host
advertises `module-matrix-quiet-incomplete-v1`. Require that feature. This hides the
editing hint for a blank literal while preserving required-field validation:
incomplete actions remain unpublished and cannot execute a previous action.
Invalid values and formulas still show their errors. Omission keeps existing hints.
