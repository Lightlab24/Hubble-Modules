# AJA FS-HDR

Module ID `aja-fshdr`, version 2.6.0. Controls AJA FS-HDR frame synchronizers and HDR converters over their REST interface, from one page built on Hubble's shared spreadsheet controls. It needs Hubble 2.4.0-beta.14 or later: Hubble draws the page's buttons, lanes and cell states and supplies its segmented choices, confirm and toast (host features `module-buttons-v1`, `module-spreadsheet-lanes-v1`, `module-spreadsheet-cell-states-v1`, `module-controls-v1`, `module-controls-inline-v1`, `module-page-toast-undo-v1`), and the page has no look of its own for an older Hubble. With module windows (host feature `module-page-windows-v1`) the page is live in every HubDash window at once, and every window shows the same tab and layout, which are saved with the plan. Each tab, the ones you add too, also opens alone in a window of its own from HubDash's sidebar (Open in its own window ›): that window keeps to its tab whichever tab the page has open, never changes which one that is, takes the tab's new name when it is renamed, and says so when the tab is removed.

## The page

One **FS-HDR** page. **Setup** and **Master** are its two views, pills in the row under the header with how many units and channels each holds. The settings sheets are worksheet tabs along the bottom, with **+** to add one. While Setup or Master is open the bottom bar keeps every settings sheet, with none chosen, because it is the way to them; while a settings sheet is open neither pill is chosen. The plan keeps which one is open, so a workspace opens on it again, one saved before this layout too. A settings sheet can't be named Setup or Master: Hubble's sheet name dialog says so under the name, in any case, and keeps what was typed. The settings sheets are optional beside the two views, so the last one can be removed too; the bar then holds only **+**.

| View or sheet | What it is |
| --- | --- |
| **Setup** | One row per FS-HDR: its name, address, a Simulated tick, connection, operating mode, an Allow sends tick and four input labels. The Units box sets how many rows there are, and addresses fill down as a series. Unit-wide settings such as genlock source and output frame rate can be added from Columns. An FS-HDR's name and an input label can be left blank (below). |
| **Master** | Tick the channels you are editing. A change in the top Master row is staged on every ticked channel at once. A Master cell reads Mixed where the ticked channels differ. |
| Settings sheets | One row per channel, named by FS-HDR and input label. Each sheet keeps its own columns, chosen from Columns. Add as many as you like; a new sheet starts as a copy of the one that is open. A sheet can be turned so channels run across the top. |

The search in the header has three choices, and keeps the words when you switch. **Columns**, where it starts, shows only the settings whose names have every word you type: a section's name keeps all its settings, collapsed ones included, and settings that are switched off stay off. **Find** marks the cells that match and steps through them with Return. **Rows** shows only the channels with a matching cell, keeping their numbers, and the Master row stays. Escape clears it. On a Hubble without this field (host feature `module-spreadsheet-search-v1`) the header has the earlier column search, which only filters columns.

**Clear all…** in Columns asks first, then hides every setting on the tab. Undo in the toast that follows, or ⌘Z while it shows, puts them back; ⌘Z in the sheet still does afterwards. This is Hubble's own Clear all (host feature `module-spreadsheet-column-clear-v1`); on an earlier Hubble the Columns list keeps its Clear all columns row, which now asks first too.

The toolbar's **text size** is Hubble's tool for the open tab's sheet: Hubble draws the cells and headings at the size, from 9 to 24, with rows 38px at every size as in the Button Matrix, and a tab with no size of its own is at Hubble's (12). The size is saved with the tab's layout. Beside it is Hubble's **zoom control** for the open tab's sheet: − and + step the zoom, the percentage puts it back to 100%, and a pinch or Control-scroll over the sheet zooms about the pointer. Hubble keeps each tab's zoom on this Mac, as it keeps a Button Matrix sheet's, and opens the tab at it again; it is not part of the plan and never goes into an export. It replaces the zoom figure the footer showed, which was never saved. A pan stops at the sheet's edge. **Edit cell** in a row's menu opens the cell as F2 does. A value the workspace refused stays in its cell with the reason: Enter and Enter again sends it again, as **Try saving again** in the cell's menu does.

A unit in HD/SD mode has four channels and a unit in 4K/UHD mode has one. The FS-HDR name is the unit's own System Name and the input labels are its Channel Names, so they show on the unit as well.

**Blank names.** Delete or Backspace on an FS-HDR name or an input label, or an edit emptied and committed with Enter, leaves it blank, and it stays blank: saved blank, shown blank on Setup, in every sheet's Input label column (or row), and in the FS-HDR column with channels in rows, and never filled again from the unit, by a reload, Refresh all or a send. The unit itself can't have a blank name (it takes 1 to 20 characters for its System Name and 1 to 9 for a Channel Name), so a blank is not sent and the unit keeps its own; Setting details shows what the unit has. Where a unit or channel has to be named, a blank one goes by its place: the line over a unit's rows, the FS-HDR row with channels in columns (which has no such line), Not sent, messages, the Button Matrix lane and the FS-HDR Target menu say "FS-HDR 2", and a channel "Video 3" (or 4K/UHD); a screen reader hears a channel's row or column heading as "FS-HDR 2 · Video 3". These stand-ins are never saved. A blank cell shows nothing, not the quiet dash of an empty cell, and a screen reader hears it as empty (Hubble's `blank` cell option, which needs a Hubble that has it; on an older one the cell shows nothing too, as the page draws no dash in it). A blank name follows the unit when the unit is renamed outside this page, on its front panel or by any other route: the plan keeps, beside each blank, the name the unit had when it was cleared, and once the unit reports a different one the blank gives way to it and the kept name goes. While the unit keeps its name the blank stays, through reloads, Refresh all, restarts and imports. A name this page is sending to the unit is not a rename: nothing follows while one is on its way, and a name cleared then keeps the one the unit reports once it has landed. A blank with no kept name (cleared while its unit was not live, or saved by an earlier version) keeps the first name the unit reports. A new address or the Simulated tick puts another unit on the row, whose own name is not a rename: the kept names go and the blanks stay. Undo brings the unit's own name back, and Redo the blank with the same kept name; once a blank has given way to a rename, Undo no longer goes back to it. Typing a name stages it to send as before.

## Staging and sending

An edit is staged: the cell turns amber and nothing reaches a unit. **Send all** writes every staged setting to the units that are live, and **Not sent** lists them with a Send and a Discard for each row and each setting. Discard clears the change from the plan; Hubble's toast offers Undo, and ⌘Z brings it back. With **Auto send** on, an edit is sent as it is committed; one Master edit sends to every ticked channel. Auto send is saved with the workspace and never sends anything by itself when the page opens. Sends go out a few at a time, a unit at a time in turn, because Hubble lets a page have only 32 requests waiting; Send all to 40 channels goes in one press.

Every write is checked against the unit's own limits, sent, and confirmed by reading the value back. A setting the unit refuses or does not confirm stays staged with the reason. Writes to one unit go one at a time; different units are written side by side. A unit whose Allow sends tick is off, or whose Remote Control setting is Local Only, is never written to.

The worker keeps one event connection to each unit whether or not the page is open, so cells follow changes made at the unit or by another controller. **Refresh all** drops those connections and reads every unit again from scratch.

## Presets before a unit is connected

A unit that isn't live (no address yet, Offline, Connecting or switched off) still has its sheet rows, one per channel of the operating mode chosen for it in Setup's **Mode** column. Its cells can be set: input labels in Setup and any setting on the sheets, with Master and the Framing sliders too. The choices and ranges come from the FS-HDR firmware 4.3.2.5 list built into the module, and a "—" means the unit's own value isn't known until it connects. A preset shows in amber like any staged change, and Pending sends lists it as "Sends after … connects". Send all only counts units that are live.

When the unit connects, its own mode replaces the planned one, presets it already matches drop away, and the rest stay amber until **Send** or **Send all** is pressed, even with Auto send on. Each is checked against the unit's own limits before it goes. Within one Send a setting that others depend on goes first, so Custom Size/Pos is on before Custom Size arrives, and a setting whose prerequisite is still off is tried again after the rest of its row. A preset for a channel the unit doesn't have in its mode stays listed so it can be cancelled.

## Simulated units

Ticking **Simulated** on a Setup row puts a simulated FS-HDR in its place: it runs inside Hubble from the same firmware 4.3.2.5 list and bench values, with no address and nothing on the network. Connection reads Simulated in blue, the Mode column chooses its operating mode (a change restarts it in that mode), and every tab, Master, Send, Auto send and slider work on it as on a real unit. What is written to it is saved in the workspace, so it keeps its settings over a restart.

Unticking Simulated keeps every setting written to the simulated unit as a preset for the real one, so a setup built on simulated units can be pointed at hardware and sent with Send all. The address in Host / IP is kept while a row is simulated.

Buttons never control a simulated unit: All configured units leaves it out, a button aimed at its address fails and says it is simulated, and it doesn't count towards All FS-HDRs online. A press during a show can't look confirmed by a unit that isn't there.

Framing settings the unit gives in percent (Custom Size, Custom H and V Pos, the four Custom crops and the four ROI edges) show as a slider with the number beside it. The range and step are the unit's own. **−** and **+** either side step it by the unit's own step (0.1 %); Shift steps ten, and held they keep going, faster the longer they are held. With Auto send on, a drag or a held − / + sends as it moves: one value at a time, the newest each time the unit answers, so the picture follows without a queue building up. On a Master row it goes to every ticked channel. Letting go then stages the final value and sends it through each row's Send queue, after anything still queued from an earlier step, so the units always end on it. A slider and its − and + only respond once their cell is the active one: the first press on another cell just selects it. With Auto send off, a drag or a press stages one value, the same as typing it, and nothing reaches the unit until Send. Double-click the number, or select the cell and type, to enter an exact value. A Master cell that reads Mixed stays text until a value is typed.

A setting can be locked on a unit, with the reason as its tooltip: the unit reports it but does not let it be set, it belongs to the other operating mode, or its prerequisite is off (ROI edges need Region Of Interest on). Custom Size, Position and Crop stay editable while Custom Size/Pos is off: the unit's own page greys them out, but the unit takes them, so they can be set before it is switched on. Settings that are stored once per frame-rate family or per transform are followed to the copy in use.

## Buttons

The Button Matrix action **Set HDR transform** takes a unit or All configured units, a processor and a transform. Its feedback is on when every chosen processor reports that transform, including changes made outside Hubble. **All FS-HDRs online** is on when every real unit in Setup is live. Simulated units are left out of both. Their IDs are unchanged from 1.x.

From 2.5.0 the module's lane in the Button Matrix says which units are offline (on a Hubble that has host features `module-matrix-summary-v1` and `module-matrix-cell-states-v1`; on an older Hubble the module installs and behaves as it did before). While at least one unit is live and another is offline, the lane's dot is amber with "1 unit offline" beside its name, the lane's footer names the unit ("FS-HDR 2 offline"), and the rows aimed at that unit are dimmed, with the reason under the pointer. With no unit live the lane shows Hubble's own state instead. No row carries a Not sent tag: a row's values go to a unit only when its key is pressed, so nothing in the lane waits to be sent.

From 2.6.0 the page is drawn to Hubble's design where Hubble can draw it, and as before where it cannot. Each part is checked when the page opens, and none is required:

- **Lanes** (`module-spreadsheet-lanes-v1`), with channels in rows: the columns that name each row are one lane, the settings sections are another, a line over each unit's rows gives its name, address and state ("FS-HDR 2 · 10.9.9.9 · Offline · changes send when it connects"), and a strip under the lanes counts the channels and what is not sent. With channels in columns the sheet keeps its sections down the side.
- **Cell states** (`module-spreadsheet-cell-states-v1`): a change a unit does not have yet says **Not sent**, or **Waiting** while its unit is not connected; a unit that is offline, connecting or switched off shows its values dimmed; a refused number keeps what was typed with the reason; and Input signal and Connection are a dot and a word.
- **Buttons** (`module-buttons-v1`): **Send all** is the page's main action, and the rest are quiet. The toolbar now starts with **Send all**, **Not sent** and **Refresh all**, and the list of what waits is called **Not sent**.

## Saved data

A search is never saved: it only changes what the page shows. Everything else is in one workspace document, `fshdr-plan`: the units, staged settings, tabs and their columns, the Master selection and the Auto send choice. It travels with workspace export and import. A blank FS-HDR name is the plan's own name left empty, and a blank input label is that label held with no words; beside each, the name the unit had when it was cleared is kept in the unit's `cleared`, by `unit-name` or `ChannelName1` to `ChannelName4`, beside its values rather than in them. All of them travel with the plan, and its version is unchanged: a plan without kept names is read as it is, and an earlier version, which checks only the unit's values, reads one with them, though it shows the unit's own name there and takes the FS-HDR name back from the unit. Units set up in 1.x are brought across once, the first time 2.0 starts with an empty plan, keeping whether each could be controlled. They are read straight away, and saved into the plan by the first page command or button press, because Hubble lets a module save its documents only during a command. Removing them later doesn't bring them back.

Version 2 of `fshdr-plan` (this package) gives each tab's text size to Hubble, which draws the cells at it, and at Hubble's own 12px when a tab has none. Version 1, the module before the page kit, drew a saved size `s` as `s` pixel text, and 13px when none was saved. Choosing this package moves a saved plan once (`module-document-migrations-v1`, `migratePlan` in `src/model.ts`), every tab open or not, so it draws as it did: a saved size stays, kept from 9 to 24, and a tab with none takes 13. Saved column widths, channel widths, setting-name widths, row heights and setting heights mean the same in both versions and stay as they are, inside the sizes a layout accepts. A row saved under Hubble's 38px row draws at 38px. A plan exported from version 1 is moved the same way when it is imported.

A second document, `fshdr-sim`, holds what has been written to each simulated unit, by the unit's own setting IDs. It is saved by the page command that sends to a simulated unit, and the entry goes when the row stops being simulated. Planned modes and presets are in `fshdr-plan` with everything else staged.

## Not covered

The unit's own preset memories, LUT file uploads, network settings, operating-mode changes, reboot and the audio matrix are not on the sheets. Use the unit's own page for those. The 1.x Parameters tab, which browsed every definition on a unit, is gone.

## Build and test

```sh
node scripts/modules.mjs build aja-fshdr
node scripts/modules.mjs test aja-fshdr
```

The tests use a small stand-in unit in `test/fake-unit.ts` and send nothing to real equipment.

`tools/preview.ts` runs the real page and the real worker code in a browser:

```sh
FSHDR_SIMULATOR_DIR=<FSHDR-Control-Hub checkout>/simulator FSHDR_SIMULATORS=four,four,single,four PREVIEW_UNITS=3 node --import tsx tools/preview.ts
PLAYWRIGHT=<path to @playwright/test/index.mjs> CHROME=<path to a Chromium> node tools/qa-smoke.mjs
```

The first command starts four simulator processes, puts the first three in Setup and serves the page on port 43971; the fourth stands in for a unit that is connected later. It uses the shared controls from the installed Hubble. The second drives it with real clicks and typing and reads each result back from the simulators. [The simulator notes](../../docs/fs-hdr-simulator.md) say where the simulator lives. The preview is not the installed app.

`tools/status-check.mjs` checks the header's connection status against a preview with `PREVIEW_SIMULATED=2`: Hubble draws it, with no exception of the page's own, and its green dot is still at rest and breathes only while Refresh all reads the units again (owner decision 31). Its header has the commands.

`tools/qa-views.mjs` checks the Setup and Master pills, the settings sheets' worksheet tabs and blank names with real clicks and keys, on two simulated units and no simulator (`PREVIEW_SIMULATED=2`; its header has the commands).

`tools/qa-live.mjs` checks Send all to 40 channels, sending while dragging and the − and + buttons, against ten simulators. Its header has the commands. The preview refuses a page's 33rd waiting request, as Hubble does.

`src/fields.json` lists the settings a sheet can show, and `src/catalog.json` holds what the worker needs for presets and simulated units: those settings' descriptors, the settings they map onto or depend on, and the bench values. `scripts/build-fields.mjs` regenerates both from a firmware capture; the bundled list is from firmware 4.3.2.5. Playwright's own Chromium works for the browser checks; Google Chrome 157 drops some of Playwright's clicks into the sandboxed page.
