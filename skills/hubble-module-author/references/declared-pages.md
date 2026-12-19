# Pages Hubble draws from a declaration

Start here before writing any frontend. A module can have a sidebar page with a settings
form, an editable table, live status and command buttons by declaring them. Hubble draws
them with its own controls, so they match the rest of the app and need no HTML, CSS or
browser code. Write a [custom page](custom-pages.md) only for what these sections cannot
show, and even then keep the declared sections for everything they can.

Require `module-pages-v1`:

```ts
host: { minimumVersion: "2.0.2", requiredFeatures: ["module-pages-v1"] },
pages: [{
  id: "setup", label: "Camera setup",
  sections: [
    { type: "settings", id: "settings", label: "Settings", fields: ["title"] },
    { type: "table", id: "cameras", label: "Cameras", source: "settings", maxRows: 128,
      columns: [
        { id: "name", label: "Name", type: "text", required: true, default: "Camera" },
        { id: "enabled", label: "Enabled", type: "boolean", required: true, default: false },
      ] },
    { type: "status", id: "status", label: "Status",
      fields: [{ id: "connected", label: "Connected cameras" }] },
  ],
}],
```

A connection gets a sidebar entry for each page, labelled with the connection's name.
A workspace module gets one too. Selecting another version of the module refreshes its
pages without restarting Hubble.

## The four sections

- **`settings`** lists IDs from `manifest.settings`. Hubble draws each with its standard
  editor: text, secret text, number, checkbox, choice, and the switch, segmented choice,
  stepper, timecode and slider options described in [controls](controls.md) and
  [sliders](sliders.md).
- **`table`** declares its own columns. `source: "settings"` saves rows in the module's
  settings under the table's ID; `source: "document"` saves them in a
  [portable document](documents.md); `source: "state"` is read-only and shows rows the
  module publishes. Add `workbook` for formulas, fill, sheets and saved layout: read
  [native workbooks](native-workbooks.md) before writing any table.
- **`status`** shows values from the module's published state, by field ID. A field can
  be a tally lamp or a meter with `display`, described in [controls](controls.md).
- **`controls`** holds fields that are not saved and buttons that run a command, copy
  text or download a file. See below.

There can be 16 pages, 16 sections on a page, 32 columns in a table and 512 rows in a
table. Each table declares `maxRows`. A module's settings, tables included, are at most
262,144 characters of JSON. Labels and descriptions are plain text.

## Rows saved in settings

```json
{
  "title": "Studio A",
  "cameras": [
    { "id": "camera-b", "values": { "name": "B", "enabled": true } },
    { "id": "camera-a", "values": { "name": "A", "enabled": false } }
  ]
}
```

Read them from `context.settings.cameras`. `validateModuleSettings(manifest, settings)`
checks column types, required fields, limits and duplicate IDs. A table missing from an
older workspace is an empty table. Row IDs stay the same through edits and reordering, so
use the ID, never the row's position, to tell rows apart. A saved setting restarts the
module unless it declares `settingsUpdate: "live"`.

Give every editable column a valid default, so **Add row** makes a complete row at once.
Table columns cannot hold secrets.

For a read-only table, publish the rows:

```ts
context.publishState({
  phase: "ready",
  message: null,
  observedAt,
  values: { cameras: rows, connected: rows.length },
});
```

## Controls and commands

A `controls` section is for work that is not a setting: start a capture, read a device,
export a transcript. Require `module-page-controls-v1` and declare the page's service in
`capabilities`:

```ts
host: { minimumVersion: "2.0.15",
  requiredFeatures: ["module-pages-v1", "module-page-controls-v1"] },
capabilities: ["service.page.capture"],
pages: [{ id: "capture", label: "Capture", sections: [{
  type: "controls", id: "captureControls", label: "Capture",
  fields: [
    { id: "host", label: "IP address", type: "text", required: true, default: "" },
  ],
  commands: [
    { id: "start", label: "Start capture", kind: "command",
      inputFields: ["host"], enabledWhen: "canStart" },
    { id: "export", label: "Export transcript", kind: "download",
      inputFields: [], enabledWhen: "canExport" },
  ],
}] }],
```

- `kind` is `command` (run it), `copy` (put the returned text on the clipboard) or
  `download` (save the returned text as a file).
- `inputFields` names the fields sent with the command. They are not saved anywhere.
- `enabledWhen` names a published state value. The button is usable while it is true.

Hubble calls the module's `call` hook with the method `page.<pageId>`:

```ts
async call(method, value, execution) {
  execution.signal.throwIfAborted();
  if (method !== "page.capture") throw new Error("Unknown page command");
  const { sectionId, commandId, fields, cursor } = value;
  if (commandId === "start") return capture.begin(fields.host);
  if (commandId === "export") return capture.text(cursor);
  throw new Error("Unknown page command");
}
```

Return `{ message }` to show a line of text. Return `{ text, fileName, nextCursor }` for
copy and download: at most 65,536 characters at a time, with `nextCursor` set while more
is left, and Hubble calls again with it as `cursor`. A command is never a button action:
it runs only from the page.

`examples/sidebar-page` has settings, a table and live status. The MQTT Capture module
in Hubble-Modules is a full controls page.

## The sidebar tab

- **Icon.** Set `pages[].icon` to an SVG, PNG, JPEG or WebP file under `ui/` that is
  listed in `files` and is at most 256 KB, and require `module-page-icons-v1`. Hubble
  fits it into the 16-pixel icon slot in full colour, so use an SVG or a PNG of at least
  128 pixels to stay sharp when HubDash is zoomed. The operator can still choose another
  icon for the tab.
- **Wide logo.** `pages[].wideIcon` takes a wordmark with the same file rules and
  requires `module-page-wide-icons-v1`. Hubble shows it beside the label in the expanded
  sidebar, fitted into 44 by 16 pixels, and shows `icon` when the sidebar is collapsed.
- **Count.** Set `pages[].badge` to `{ value: "<name>" }` and require
  `module-page-badges-v1`. Hubble shows the published state value with that name while
  it is a whole number above zero. Zero, a missing value or a stopped module shows
  nothing. `tone` is `alert` (red, the default) or `info`. Publish state when the count
  changes.
- **Your own marks.** With `module-page-custom-badges-v1` the value may also be a mark of
  your own, `{ text, color, label }`, or a list of up to four, shown in order
  (`ModulePageBadgeValue` in the SDK). `text` is words or a number, up to 24 characters;
  `color` is any `#RRGGBB`, and Hubble writes the words in black or white, whichever reads
  on it; `label` is what a screen reader hears, such as "3 offline". The marks sit after
  the tab's name and never cover it: the name shortens first, then a long mark shortens
  its words. With the sidebar collapsed only the first shows, on the icon's corner.
  Publish an empty list to show none.

## Keeping saved data

Keep page, table and column IDs the same from one version to the next. Renaming a column
changes its label only. Changing what a column means, its type or its ID needs a higher
`configVersion` and a pure `migrateConfig`. Table rows travel with the module's settings
through workspace export and import, and the sidebar's order does not.
