# VENICE Camera Control

Hubble workspace module `venice-camera-control`. A full-page spreadsheet for Sony VENICE 2
cameras: one row per camera, 265 settings in 11 expandable groups (lens controls are
excluded), built on Hubble's shared spreadsheet controls. Camera names, addresses, logins,
staged values and the layout of every tab are saved in the scoped `camera-plan` document.

Requires Hubble 2.4.0-beta.14 or later with the spreadsheet, custom page, control, document and
alert host features listed in `src/manifest.ts`. From 0.2.0 that includes module windows
(`module-page-windows-v1`): Camera Control is live in every HubDash window at once, and every
window shows the same tab and layout, which are saved with the plan. Cameras and Presets also
open alone, each in a window of its own, from HubDash's sidebar (Open in its own window ›).
Such a window has no tabs and never changes which tab or camera sheet the page opens on; the
Cameras window shows the camera sheet the page has open. From 0.3.0 the header's search is

**Clear all…** in Columns asks first, then hides every setting on the tab. Undo in the toast that follows, or ⌘Z while it shows, puts them back; ⌘Z in the sheet still does afterwards. This is Hubble's own Clear all (host feature `module-spreadsheet-column-clear-v1`); on an earlier Hubble the Columns list keeps its Clear all columns row, which now asks first too.
Hubble's search field, with Find, Rows and Columns, on a Hubble that has it
(`module-spreadsheet-search-v1`).

From 0.4.0 the page is drawn to Hubble's design where Hubble can draw it, and as before where
it cannot. Each part is checked when the page opens, and none is required:

- **Lanes** (`module-spreadsheet-lanes-v1`). On Cameras, with cameras in rows, each row is one
  camera, so the sheet is one table: the columns that name each camera (Camera, Host / IP,
  Recording, Connection), the logins and the settings sections are joined by dividers, with no
  gap. The Camera header says how many cameras there are and how many are offline, and the
  strip under the settings counts what is not sent ("2 changes not sent", "1 waiting for
  CAM 3"). With cameras in columns, the setting names are a lane and each camera is a lane of
  its own, with a gap before it: its header says its name and, when it does not answer, why
  ("Offline", "No address", "Not read"), and its strip says what it has not been sent.
  Presets is a lane of setting names, then a lane for each preset (Base, then each role), then
  the camera chosen in the Send box standing apart, with its name, address and connection in
  its header and what the chosen preset would change in the strip under it. A preset's strip
  says what it holds and any value to pick again.
- **Cell states** (`module-spreadsheet-cell-states-v1`). A change a camera does not have yet
  says **Not sent**. A change staged for a camera that is not connected now shows in its
  cell, dimmed, and says **Pending**; before, that cell was blank and the change showed only
  in the list. Connection is a dot and a word. Recording keeps the tally's own red. A value
  that was refused keeps what was typed, with the reason. On Presets, each setting the
  chosen preset would change on the camera says **Not sent**, and a value a setting does not
  allow is marked with the reason.
- **Buttons** (`module-buttons-v1`). **Send all** is the Cameras toolbar's main action and
  **Send** is the Presets toolbar's; **Add camera** and **New preset** are outlined; the rest
  are quiet.

The list of what waits is now called **Not sent** on every Hubble, and so is its toolbar
button; the footer says "2 changes not sent · 1 waiting for CAM 3". In that list a change
for a camera that is offline says "Waiting for CAM 3", and one in line behind another says
"Next to send".

From 0.4.1 the page follows the rest of Hubble's design rules:

- Removing cameras, from the camera count or a row's menu, happens at once and Hubble's toast
  offers **Undo** (`module-page-toast-undo-v1`).
- Send mode, Cameras in rows or columns, Live and the three alert choices are Hubble's own
  segmented controls and switches (`module-controls-v1`).
- Colours come from Hubble's names with the old values as fallbacks, so the page follows a
  change to Hubble's look. What is left as a plain colour has no name in Hubble: the camera's
  REC red, the tints for a chosen preset and a refused value, and shadows.
- The page command that stops a send is called Stop sending camera settings.

Also in 0.5.1, a group of columns minimized to nothing on the Cameras sheet is as wide as
Hubble's header for it, and never wider than the group open. Until then it was a blank column of
the page's own width, 180px or more, whatever the group held. The page asks Hubble for the
header's width and tells it how wide the group's + would make it (`emptyWidth(openWidth)`,
`module-spreadsheet-empty-lanes-v1` and `module-spreadsheet-empty-lane-open-width-v1`); a Hubble
without the second ignores that width, so a group of one narrow column can be wider minimized
there. A group whose kept columns are all hidden by hand is drawn as such a header too.

From 0.5.1 Delete and Backspace never raise an error on the Cameras and Presets sheets:

- A camera's name may be blank, as its address may. Clearing it is an edit like any other: it
  saves, undoes, and holds neither the plan's save nor Send. The name is the operator's label and
  is never sent to the camera; in a message, and in the Presets tab's Send box and Capture menu,
  a camera with no name is called by its address, or "A camera" when it has neither. Until then a cleared name was refused with "Enter a camera
  name.", a toast said "The plan could not be saved", and Send waited for the draft.
- A preset's name may be blank too (Base keeps its name, as before). A preset with no name is
  called by its place on the sheet, "Preset 3", in its lane's header, the preset picker, menus and
  messages. Two presets may both be nameless; two with a name still may not share it.
- A value a cell cannot hold (an address that is no hostname, a name another preset has) is said
  by the cell and on the status line, and by no toast: nothing failed. "The plan could not be
  saved" and "Presets could not be saved" are said only when the workspace refused a save. A
  reason names its setting ("Shutter mode takes a value from its list").
- Delete lets go of a refused value on every cell, also one the plan holds empty.

From 0.5.0 the page is built from Hubble's page kit (`module-page-kit-v1`) and has no copies of
its own for an older Hubble: a Hubble before 2.4.0-beta.14 refuses this version and keeps the one
before. The manifest requires the features its look comes from (buttons, controls, lanes, cell
states, search, the Columns menu's sections and Clear all, the Undo toast), the text size and
zoom are Hubble's tools (with version 2 of the saved documents, below), and the page:

- is drawn once: the header's and toolbar's Hubble controls are in place before the toolbars
  show, and a section's collapse box is a lane's box from its first draw, in rows, in columns
  and on Presets;
- marks only the pressed button busy (**Sending**, **Refreshing**, **Capturing**), at the
  width it had, and gives every disabled button its reason as a tooltip;
- says a failed send in words wherever a count shows ("1 failed · 2 not sent"), and draws the
  cell's value in the failure colour beside Not sent;
- says failures and results in Hubble's toast, and has no floating notice of its own;
- shows "Camera Control could not reach the workspace" with **Try again** when it cannot
  start, and **Try again** when Presets cannot load;
- offers **Undo** after removing a preset, as after removing a camera;
- moves the keyboard into Alerts and Not sent when they open, back to their button when they
  close, and closes them on Escape;
- writes a cell only when what it shows changes, redraws once per frame for news from the
  cameras, and redraws once for a committed edit.

## Build and test

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/modules.mjs build venice-camera-control
node scripts/modules.mjs test venice-camera-control
```

`pnpm --filter @hubble-module/venice-camera-control typecheck` checks types. The tests run
the real backend against fake cameras on loopback and never contact real equipment.
`fakeCamera({ port })` in `test/fake-camera.ts` answers on a loopback port you choose, for
looking at the page against stand-in cameras; left out, the system picks a free one.

`tools/preview.ts` runs the real page and worker against fake cameras, and `tools/status-check.mjs`
checks the header's connection status there: Hubble draws it, with no exception of the page's own,
and its green dot is still at rest and breathes only while Refresh reads the cameras again (owner
decision 31). `tools/fill-check.mjs` drags the fill pill's −, C and + there with real mouse input: a
fill that lands on a refused value replaces it, also when it puts back what the plan or the preset
already holds, so + dragged from "Camera 1" onto a name cleared to nothing gives "Camera 2". Their
headers have the commands.

## Camera operations

Refresh and Send are explicit operator commands. Opening the page, editing, expanding
groups, resizing and changing columns send no device commands. Each connection uses fresh
HTTP Digest and WebSocket authentication. There is no captured-traffic replay and no
automatic write retry.

Before writing, the module refuses only a setting the camera reports as `Locked`. It sends
a fresh property request and waits for readback, which is the proof that a write took.
Writes stay staged on failure.

## Logins

Username and Password are sheet columns in the Login section of Columns, and drag-fill as a
copy. **They are saved in the workspace document, so they are plain text in workspace
exports and support logs.** There is no login dialog or Connect step. If a camera has no
login, Refresh selects its Username cell and says so. A camera that refused a login shows
Read failed and waits for a pressed Refresh, so a wrong password is never retried on its
own.

## Cameras, tabs and columns

The **Cameras** box sets how many rows the plan has, up to 24. Drag-fill continues an IP
series down Host / IP. Lowering the count asks first if a row being removed has been filled
in, and Undo restores it.

Each tab along the bottom is a saved view: which settings it shows, their sizes and order,
and whether cameras are rows or columns. Camera values are the same on every tab. Columns
can hide whole sections, paint a range of fields on or off in one drag, and clear every
optional column; right-clicking a column or setting row hides it. The toolbar's text size
is Hubble's tool for the sheet: Hubble draws the cells and headings at the size, from 9 to 24,
with rows 38px at every size as in the Button Matrix, and a plan with no size of its own is at
Hubble's (12). Cameras and Presets each keep their own. Beside it is Hubble's **zoom control**:
− and + step the sheet's zoom, the percentage puts it back to 100%, and a pinch or Control-scroll
over the sheet zooms about the pointer. Hubble keeps the zoom of each camera tab and of Presets on
this Mac, as it keeps a Button Matrix sheet's, and opens each at it again; it is not part of the
plan and never goes into an export. It replaces the zoom figure the footer showed, which was never
saved. A pan stops at the sheet's edge. **Edit cell** in a row's menu opens the
cell as F2 does. A value the workspace refused stays in its cell with the reason: Enter and
Enter again sends it again, as **Try saving again** in the cell's menu does.

Version 2 of `camera-plan` and `camera-presets` (this package) gives the text size to Hubble,
which draws the cells at it, and at Hubble's own 12px when a sheet has none. Version 1, the module
before the page kit, drew a saved size `s` as `s` pixel text, and 13px when none was saved.
Choosing this package moves both documents once (`module-document-migrations-v1`,
`migrateDocument` in `src/index.ts`), every tab open or not, so they draw as they did: a saved size
stays, kept from 9 to 24, and a sheet with none takes 13. Saved column widths, camera widths,
setting-name widths, row heights and setting heights mean the same in both versions and stay as
they are, inside the sizes a layout accepts. A row saved under Hubble's 38px row draws at 38px.
Documents exported from version 1 are moved the same way when they are imported.

The search in the header (⌘F) has three choices, on Cameras and on Presets, and keeps the
words when you switch. **Columns**, where it starts, shows only the settings whose names have
every word you type: a section's name keeps all its settings, collapsed ones included, and
hidden settings stay hidden. **Find** marks the cells that match and steps through them with
Return, selecting each; Shift-Return goes back. **Rows** shows only the cameras with a
matching cell, each keeping its number; with cameras in columns it hides camera columns
instead, and on Presets it shows only the settings with a matching value. While Rows is on,
a camera you add shows, as does a hidden one that Undo changes or that Return steps onto.
Escape clears the search. Nothing about a search is saved. On a Hubble without this field the
header has the earlier column search, which only filters by setting name.

## Refresh, offline cameras and Live

While the page is open, each camera with an address gets a 4-byte ping about every 3
seconds, with no login. A camera that stops answering shows Offline and blank, and can't be
edited; a change already staged for it stays in its cell, marked Pending, where Hubble draws
cell states. When it answers again it is read once and goes back to Ready. Nothing staged is
sent when a camera returns.

**Refresh all** reads every camera with an address and login at the same time, and only the
settings the open tab shows, including those inside collapsed sections. A setting that
newly appears on the tab is read straight away. A read never replaces a cell being typed
in or a value entered but not yet sent.

**Live** holds one connection open to each online camera and subscribes to its changes, so
they reach the sheet as they happen. It starts off each time the page opens and drops
within seconds of the page closing. A Live camera gets a keep-alive every 3 seconds instead
of the ping. If the keep-alive fails, one ping decides whether Live reconnects or the camera
shows Offline.

## Sending

The header switches between **Manual** and **Auto send**. The page always opens in Manual.
In Manual, editing stages a change, and Send or Send all writes it. In Auto send, a
committed edit (Enter, Tab, leaving a cell, a dropdown pick, a checkbox, paste or fill)
goes to that camera once its save has landed. Typing and Undo never send.

A changed cell says **Not sent** until the camera confirms the value (on a Hubble that does
not draw cell states it carries an amber mark in its corner, as before).
**Not sent** lists every staged change by camera, with what the camera last reported
and what will be sent. Cancel removes a staged change as one Undo step. Sends to one camera
run in order; different cameras run at the same time.

## Presets

Camera Control has two tabs at the top: **Cameras** (the camera sheets, with their own tab bar
along the bottom) and **Presets**, which holds camera roles with its own toolbar and sheet. Which
of the two is open is saved with the camera plan. Presets are saved in the scoped
`camera-presets` document, so they travel with workspace exports.

- **Base** holds a whole camera. **Capture from camera** reads every setting a preset can hold
  from one camera (everything but the reel number) into Base or into a new preset, together with
  the values the camera allows for each setting. Undo puts both back.
- Every setting a preset can hold has a row, cameras on or off. Folded, the sections show what a
  camera role usually sets (Camera ID, Base ISO, EI, ND, shutter angle, frame rate, imager mode,
  recording format, shooting FPS, white balance, look); Expand all, a section's + or Columns shows
  the rest. Every setting with a known list is a dropdown:
  the values the camera allowed when it was captured, else the module's own list (On/Off, Sony's
  lists, ND densities, the base ISO pairs), else what a camera reports now. A value outside the
  list is refused, and one saved before the list existed is marked until it is picked again.
- Every other preset (**New preset** makes A Cam, B Cam… with that Camera ID) holds only its
  own values. Grey cells come from Base; typing or picking gives the role its own value, and
  Delete or **Use Base** puts it back. Sections show their usual settings plus anything a role changes.
- **Send [preset] to [camera]** compares the preset with what the camera reports now. The
  right-hand column shows each change as *now → preset*, a value the camera doesn't offer, or a
  setting it doesn't report. **Send** writes only the differences, one at a time, each confirmed
  by readback, in an order the camera accepts: frame rate and imager mode before shooting speed,
  base ISO before EI, shutter mode before angle or speed, look category before the look. After a
  setting that changes what the camera offers, the rest is read and planned again. Only the
  shutter angle or speed that the preset's mode uses is sent.
- The send runs in the camera worker, so switching tabs or leaving the page doesn't stop it. **Stop** lets the
  setting being written finish and sends nothing after it. A camera that is rolling is refused,
  and the Cameras tab's own Send waits until a preset send to that camera has finished.
- Staged values on the Cameras tab for the settings a preset holds are cleared when it is sent,
  so Send all there can't put an older value back.

## Settings with special handling

- **Recording** is a read-only column beside Connection showing REC, STBY or Starting.
- **Shutter mode** is sent through `P.System.Menu.ShutterMode` (0 Speed, 1 Angle) and
  confirmed by the mode the camera then reports.
- **ND** reads and writes as density (Clear, 0.3 to 2.4).
- **Base ISO** offers the pair that matches the value the camera reports, 500 / 2500 or
  800 / 3200, because the camera reports no list.

## Alerts

With the page closed, the backend keeps pinging every 3 seconds. A camera that has
answered since Hubble started and then misses two passes in a row can raise a notification,
and its return raises one more. The Alerts panel chooses which, and all are off by default.

## Status

Camera ID, reel number, SDI 3/4 Info, Live, Recording and reads have been used on real
VENICE 2 cameras. Other settings have been tested against the loopback simulator only and
need checking on a camera with the matching sensor, licences, firmware and recording mode.
