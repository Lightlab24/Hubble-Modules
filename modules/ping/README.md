# Ping

Module ID `network-ping`, version 0.7.1. Pings network devices, keeps a timeline of each one, and
alerts when a device stops answering or answers slowly. It is a workspace module: add it once, and
its **Ping** page lists every device. It needs a Hubble with module windows and the page kit
(`module-page-windows-v1` and `module-page-kit-v1`, Hubble 2.4.0 beta 14 or later); 0.1.8 is the
last version for a Hubble without module windows. 0.7.1 also needs `module-page-custom-badges-v1`
(Hubble 2.5.0-beta.7 or later) for its purple sidebar count; 0.7.0 is the last for an older Hubble.

## The Ping page

One row per device, on one of Hubble's sheets (`module-page-kit-v1`): Hubble draws the cells, the
column names, the row numbers, the lane, the selection and the editor, with its shared spreadsheet
controls (selection, fill, copy and paste, undo, checkboxes, menus, Edit cell, resize, row moves
and the Columns list). The strip in each row is Ping's own picture.

Each list pans and zooms as the Button Matrix does (owner decision 17): a pinch or Control-scroll
zooms about the pointer, and Hubble's zoom control (−, the percentage, +) sits at the end of the
pane's line under the list, or in the toolbar of a sheet's own window. The percentage puts the
list back to 100%. Each sheet has its own zoom, which Hubble keeps on this Mac (never in the
workspace), so a pane switched to another tab shows that sheet at its zoom. A pan stops at the
list's end. Hubble's toasts stand above the timeline and the panes' lines, so a failure never
covers the newest bars.

| Column | |
| --- | --- |
| Device | The name buttons use. Two devices may share one, but a button then follows only one of them. |
| Enabled | Untick to stop pinging that device. |
| IP Address | An IPv4 address. Fills down as a series. |
| Alert Over | An answer time in ms. Empty follows the global setting; `off` never alerts. |
| Alert Lost For | A time in seconds without an answer. Empty follows the global setting; `off` never alerts. |
| Status | Online, Offline, Paused, No IP address or Not checked. A device that answers is Online, however slowly (0.7.0). |
| Now | The last answer time, in the colour of its bar on the timeline. |
| Average, Best, Worst, Jitter, Lost | Over the time chosen in Show last. Best and Jitter start hidden. |
| Last 10 Min | A small history strip; its heading follows Show last. |

From 0.5.1 the page is built from Hubble's pieces (`module-page-kit-v1`, Hubble 2.4.0 beta 14 or
later), and requires them and these features, with no look of its own for a Hubble without them:

- **A lane** (`module-spreadsheet-lanes-v1`): the list is one plane called **Devices** on bare
  sheet, with no grid lines, the row numbers beside it and the column names in small grey type. A
  strip under it counts the sheet's devices and says what Ping sends ("5 devices · 56 bytes every
  1 s", or Paused), with the devices that are slow in amber ("1 slow"). From 0.7.0 no dot is drawn
  before a lane's name, green, amber or grey, so the name and the lane's switch never move as devices
  answer, slow down or are paused. Devices that do not answer are counted after the lane's switch
  and at the end of its strip, in Ping's No answer purple ("1 offline"). Every sheet and every
  pane is the same one lane. Its name and its strip stay in the window while the list scrolls
  sideways. An empty sheet keeps the lane's header over its own words.
- **Cell states** (`module-spreadsheet-cell-states-v1`): Status is a dot and a word (Online
  in Hubble's healthy green and bold; Paused, Not checked and No IP address grey; Offline in Ping's
  No answer purple), the
  measured columns are read-only with a thin grey outline when selected, an empty measurement is
  Hubble's dash, an alert cell left empty shows the setting it follows from Alerts for every device
  in quieter italics, a device switched off is dimmed, and a value Ping refuses keeps what was typed
  inside a failure-colour outline, with the reason when the pointer rests on it; Enter, Enter sends
  it again. Ping sends nothing to a device, so no cell ever says Not sent. The header says what is
  wrong ("3 of 5 online · 1 offline · 1 slow"): its dot and words are green while every device
  answers, amber when the worst is a slow one, and purple while one does not answer.
- **Text size**: the Text size tool sets the lists' size, 9 to 24 px (Hubble's 12 px for a new
  list), and Hubble draws it in the frame of the press, in its 38 px rows at every size (Ping's own
  rows were 36 px). A row made taller keeps its height; one saved under 38 px is drawn at 38.
- **Buttons** (`module-buttons-v1`): Hubble's pills. **Add device** is an outlined action, **Clear
  history** is the quiet red of something that cannot be undone, and Colors, Back to now, Auto,
  Add pane, the pane's × and the graph's chevron are quiet.

The colours of the history strip and of the timeline's bars are Ping's own and are unchanged,
purple for no answer included.

**Online and the answer time** (0.7.0): a device that answers reads **Online** in Hubble's healthy
green (`--hubble-healthy`), bold, and never Slow, however long it took: how long is in the **Now**
column, written in the colour its bar has on the timeline and the strip (the Colors editor's green,
yellow, orange and red, or green and amber either side of the alert limit until those are set).
Every one of those colours reads at 5:1 or more on a lane and a selected row; the green at 4.68:1 on
a selected row. Slow is still a state for alerts, the header's and lanes' counts and keys: an answer
over a device's limit still alerts, says "1 slow" in amber beside the lane's name, and shows Slow on
its keys.

**Lanes** (0.6.0) split a sheet into named lists side by side, such as Cameras, Network and RIO on
one sheet. Each lane is one of Hubble's lanes with every column and its own devices under it: row 3
of the sheet holds the third device of every lane, and a lane with fewer devices is bare under its
last. A list from before lanes opens as one lane called Devices, and nothing is saved for lanes
until one is added. It needs `module-spreadsheet-column-groups-v1`.

- **A lane is only as tall as its devices.** Under its last device is a free row, then its strip
  (its count of devices, what is slow or offline, and **+ Device**), and bare sheet under that.
- **The free row** takes a new device as a row of the Button Matrix does: type a name or an
  address in it and the device is added at the lane's end; Enter goes on to the next free row. An
  address alone names the device "Device N". **+ Device** in the strip adds one too.
- **+ Lane**, after the last lane (and **Add lane** in the toolbar and a lane's own menu), asks for a
  name and adds an empty lane after the sheet's others, up to 12 on a sheet.
- **The box before a lane's name** (−, or + while collapsed) folds the lane to Device and the
  columns it keeps, Status to begin with. The fold and the kept columns are saved with the lane,
  and each is an undo step.
- **The Columns list** has a section for each lane of the sheet worked in, with **Show** and **When
  collapsed**, each lane's own: the columns it shows, and the ones it keeps beside Device while
  collapsed. A section's Expanded or Collapsed word folds its lane. Hide column, on a column's
  name, hides it in that lane. It needs `module-spreadsheet-column-sections-v1`.
- **Match lanes**, in the Columns list's top row, gives every lane on every sheet the columns the
  lane worked in shows, open and collapsed; it is dimmed while they already match. On a Hubble
  without `module-spreadsheet-column-actions-v1` it is a button beside the Columns button. **Match all lanes**
  in a lane's menu does the same from that lane.
- **One lane's own kept columns** are also in its menu, under **When collapsed, keep**, on every
  lane, one with nothing to fold just now included.
- **Collapse all**, one button in the toolbar that reads **Expand all** once every lane is collapsed, folds and opens every lane of the sheet as one
  undo step.
- **Drag a lane by its name** to another place among the sheet's lanes: hold it, then move it
  sideways, as a column group moves on the Button Matrix.
- **Double-click a lane's name** to type a new one in place: Enter keeps it, Escape leaves it.
- **A lane's own Pinging switch** (0.7.0), at the right of its name, pauses that lane while the
  others go on: its devices are left out of what fping is sent, read **Paused** (never Offline),
  raise no alert, and show as unknown on their keys. The switch is off and the lane's strip says
  "N devices · Paused"; nothing is added before the lane's name, so the name and the switch never
  move when it is switched off or on. The header counts them ("4 of 4 online · 2 paused"). It raises
  no toast: pressing the switch again puts it back. Switched on again, a device's lost time counts from then, not from its last
  answer before the pause. The switch is saved with the lane (`paused`), so a restart and every
  window follow it; a list from before 0.7.0 has none, and every lane is pinged. The page's own
  **Pinging** switch still pauses every lane at once, and **Ping all lanes** (0.7.1) turns every
  lane's switch back on.
- **A lane's own menu** (the button at the end of its name): Add device, Add lane, Rename lane…,
  Move lane left and right, **Match all lanes**, which gives every lane on every sheet the columns
  this one keeps while collapsed, and Remove lane, which takes the lane's devices with it after
  naming any filled-in ones (Undo brings them back). A sheet's last lane stays.
- **Drag a device by the grip at the left edge of its name** (it shows under the pointer) to
  another place in its lane: hold it, then move it up or down.
- **A device's menu** has Move up and Move down within its lane and **Move to** another lane of the
  sheet, for one device or for every device with a selected cell.
- With several lanes, **Add device** and the **Devices** box work on the lane last clicked in, and
  "in Cameras" beside the box says which.
- The columns' order and widths are the same in every lane; which ones show is each lane's own.

With lanes, a row of the sheet is no longer one device, so the list has no row numbers, and three
things from 0.5.1 are gone: picking whole rows by their numbers, dragging a row number to move a
device (drag its grip instead), and making a row taller. `tools/lanes-check.mjs` checks lanes with real input. `tools/pause-check.mjs` checks a lane's Pinging switch, Online and the Now colour the same way, against a preview started with `PING_PREVIEW_FAKE=1`; the preview's `/__inspect` says which addresses and size its stand-in fping was given. `tools/bar-check.mjs` checks the Pinging row, Ping all lanes and 8 bytes the same way.

**Add device** adds one row. The **Devices** box beside it sets how many rows there are: type a
number to add blank rows at the end or take the last ones off. Blank rows go without asking; a row
with anything filled in is named first, and Undo brings it back.

To remove several devices at once, select them and right-click: **Remove 3 devices**. Select by
dragging or Shift-clicking cells, or by the row numbers: click one, Shift-click for a range,
Command-click to add or drop one. Right-clicking outside the selection removes only that row. One
Undo brings them all back.

**The Pinging row** (0.7.1) is the page's first row under its header, across the whole page, so
whether Ping is sending is the first thing seen. It holds:

- **Pinging**, On or Paused: every lane at once. Each lane also has its own switch.
- **Ping all lanes**: turns Pinging on, and every lane's own switch, on every sheet, after lanes
  were switched off one by one. It is dimmed, with "Every lane is pinging" as its tip, while
  nothing is off. The page's switch and the lanes are each one Undo step (⌘Z in the list), and it
  raises no toast, as the switches raise none.
- **Ping every** (0.2 s to 60 s) and **Size** (8 to 1400 bytes). 8 bytes (0.7.1) is the lightest ping,
  for a busy network; fping reports it as 16 bytes, its data and the ICMP header. A list saved with 8 bytes is refused by Ping 0.7.0 and earlier.

The row says nothing of what is paused: the switches, the lanes' strips and the header do. The
toolbar under it adds devices and lanes and sets how the sheet looks. The **Alerts** row under that
sets the global **Answer over** and **No answer for**, and whether an alert also raises a macOS
**notification**.

**Sheets** sit under the device list, on Hubble's own sheet tabs, so different things can be
tracked apart: Cameras, Network, RIO. Each device is on one sheet, and every sheet's devices are
pinged and alert whichever sheet is open; the header counts them all. **+** asks for a name; a tab's
menu has Rename sheet…, Move sheet to end and Remove sheet, and tabs drag to reorder. Select rows to
get **Move selected rows…** on the tabs line. Add device and the Devices box work on the open sheet.
Removing a sheet removes its devices, naming any filled-in ones first; Undo brings them back.
Two devices may share a name, on one sheet or across sheets, without a message. A key that names a
shared name follows only one of them, so give a device its own name when a key should follow it. A
list from before sheets opens as one sheet called Devices. Which sheet is open is each window's own (see below).

**Panes** show sheets side by side. **Add pane**, at the end of the last pane's tabs line, opens
another pane on its right, on the first sheet no pane shows (or the same sheet, if every sheet is
on show), up to four. Each pane has its own sheet tabs, its own list that scrolls on its own (the
column headers stay at the top, and the row numbers and Device stay at the left), and an **×** to
close it; closing a pane only stops showing its sheet here. Panes share the columns, their widths
and the text size. With several panes, Add device and the Devices box work on the pane last clicked
or typed in: a light line marks its column headers, and "on Cameras" beside the Devices box says
which sheet that is. The timeline shows the device last clicked in any pane. Which panes are open,
and their sheets, are each window's own, like the open sheet.

Click a row to see its **timeline**. It sits under the panes; right-click it and choose **Move to a
pane on the right** to make it a pane of its own beside them, as wide as one pane and as tall as
the window allows, with no grip (**Move back under the sheets** puts it back). A window too narrow
for both (under 600 px) keeps it under the panes until it is wider; where it is, is each window's
own. The menu also opens from the keyboard (the menu key, or Shift-F10) on the bars. Pinch (or Ctrl and the wheel) zooms around the pointer, two
fingers or a drag move through time, and **Back to now** returns to the present. Bars are about two
pixels apart, one per ping where the history allows, and zooming in stops where one ping would be
wider than that. A bar with any lost ping is purple from top to bottom. **Clear history** under the
timeline forgets every device's past pings after asking; devices and alert settings stay.

**The timeline's size.** The grip above the timeline works as the one on HubDash's Variables
panel: drag it up or down to make the timeline taller or shorter, or click it (or press Enter on it)
to hide the graph, which leaves the grip and the line about the device with its numbers. Dragging
it all the way down hides the graph too, and so does the chevron at the end of that line. The arrow
keys move the grip 24 px, Home makes the graph its smallest and End its tallest. A small graph keeps
its bars and leaves out the row of controls under them; while it isn't following the present,
**Back to now** shows over the bars' top right corner.

A shorter window keeps the device list's header and two rows on show: the graph gives way first,
down to its smallest, and in a window too short even for that it folds to its line until the window
is taller again. The window never changes the size the grip was dragged to. A short window also
puts the header on one line (under 640 px tall), tucks the row of shared alerts away (under 520 px;
each device's own Alert cells stay in the list), and under 400 px tucks away the line about data
use and keeps the toolbar to one line that scrolls sideways. Each comes back with a taller window.

**Scale** sets the answer time at the top of the timeline, to any value from 0.1 ms to 10000 ms,
so a fast device stays readable when a few large pings come in. Drag the ms numbers on the left of
the timeline (the number you grab stays under the pointer), pinch over them, type a value in the
Scale box, or use its − and +. **Auto** puts the top at the round number at or above four times
the average answer on show, so a usual answer sits about a fifth of the way up or lower: a device
answering in 0.6 ms shows low bars under a 4 ms top, and a spike stops at the top rather than
squashing everything else. Nothing answered is 1 ms. The alert limit no longer raises Auto; its
line shows when it is in range. While Auto is on, the box shows its value, dimmed. A bar taller
than the scale stops at the top with a white tip, and hovering it still gives its real time.
Double-clicking the ms numbers returns to Auto. The strips in the list follow the same rule over
their own stretch of time, with the same tip on a bar past their top. (Until 0.3.0 Auto fitted the
tallest bar on show, at least 1 ms, so a fast device filled most of the graph.)

**Colors** under the timeline colours bars by answer time: type the time green goes up to, then
yellow, then orange; anything over the last time is red. Leave a time empty to skip that colour.
Each time has to be above the one before it. No answer is always purple, as a full-height bar, so a
lost ping never looks like a slow answer in red (until 0.3.1 both were red). On the page, a device
that does not answer is that purple too: its Offline status, the header while one does not answer,
and the lanes' offline count, just after Hubble's words in the lane's name and its strip (where the
purple would read under 4.5:1 on what it sits on, the words
take the text colour and the dot alone is purple). Ping's lane note in the Button Matrix and its
keys keep their colours. The legend lists the ranges,
and the colours apply to the timeline and the strips in the sheet; keys keep their Online, Slow and
Offline colours. Until a time is typed, and after **Follow alert limit**,
bars are green under the Answer over alert and amber over it. The colour times are one setting for
every device, saved with the page, and Undo covers them. The scale, like Show last, is the window's
own view and not an undo step.

## In several windows

The Ping page can be open in several HubDash windows at once, and on other computers connected to
the same Hubble. Every copy shows what the others save straight away, without a reload: devices,
cells, settings, sheets, bar colours, columns and text size. What a window is looking at is its own,
so two windows can watch different things side by side.

- A change goes onto the list as it is saved now, so a window that hasn't caught up yet is never
  refused for that, and never undoes another window's work. A new device or sheet whose name is
  taken by then gets the next free number.
- The same cell changed in two windows keeps the later value, and the window that typed it says so.
- Undo and Redo put back only that window's own changes. One that would undo another window's
  change since is left alone, with a message.
- While a cell is being typed in, other windows' saves change only the other cells' text. New rows,
  hidden columns, widths and text size wait until the typing is finished, so that cell never moves
  or clears.
- The open sheet, the panes and their sheets, where the timeline is, Show last, Scale, the
  timeline's size and whether its graph is hidden, the device whose timeline is shown, and the
  timeline's zoom and place in time are each window's own. Changing one in a window never moves another window.
  They are not saved with the workspace: Hubble remembers on this Mac where the page was last left,
  and a page opens there. A sheet added in a window opens in that window only. If the sheet a window
  shows is removed in another window, it goes back to the sheet it had open before, and reopens it if
  an Undo puts it back. A list saved by 0.2.0 or older opens on the sheet, Show last and Scale that
  version saved, until the page has been left somewhere.

### A sheet in its own window

Right-click Ping in the sidebar and point to **Open in its own window**: it offers **Whole module**
and each sheet, such as *Cameras*. A sheet opens in a window titled "Hubble - Ping - Cameras" that
shows only that sheet: its devices, a timeline of its own and the toolbars, with no sheet tabs and
no more panes. Its timeline can move to its right the same way; the first time, it opens with the
timeline where the whole page has it.

- It keeps to its sheet whichever sheet the whole page has open, and never changes which sheet that
  is. Its Show last, Scale and timeline size are its own, and it opens with the ones it was last
  left on (or the whole page's, the first time). Devices added there go onto its sheet, and the Devices box and the
  status count that sheet.
- Rename the sheet in any window and the window's title follows. If the sheet is removed, the window
  says it is no longer here, and shows it again if the sheet is put back.
- The sidebar lists up to 24 sheets. Every window, a sheet's or the whole page's, follows what the
  others save, as above.

## Alerts

A device goes **Offline** once it hasn't answered for its lost time and **Slow** as soon as an
answer is over its limit. It is Online again on the next answer, or after three answers in a row
under the limit. The first state a device settles into raises no alert, so a restart or a newly
added device never announces one that was already down; every change after that does. Each change:

- writes a line to the Status Log, such as *RIO Truck B (10.192.4.31) stopped answering: no answer for 3 s*;
- raises a macOS notification when Notifications is on (no Dock bounce);
- changes any key that shows the device.

The count on the Ping tab in the sidebar is the devices that are **Offline** right now, in Ping's
No answer purple (0.7.1; it was red, and counted Slow ones too). A Slow device still answers, so it
is not counted there. It is Ping's own mark (`module-page-custom-badges-v1`, Hubble 2.5.0-beta.7 or
later), published as `sidebar`; `offline` and `alerts` (Slow ones too) are still published.

## Buttons

In the Button Matrix, add a Ping action column and pick a **Ping Device** on each row. The key
shows Online (green), Slow (amber) or Offline (red, blinking); the looks can be changed per row in
Feedback Color. Pressing a Ping key does nothing: it only shows status.

From 0.4.0 the Ping lane itself says when one of its devices is down (on a Hubble that has host feature `module-matrix-summary-v1`; on an older Hubble the module installs and behaves as it did before): the lane's dot turns amber with "1 device offline" beside its
name, and the lane's footer names the device ("RIO Truck B offline"). Only devices that a row of
that lane names count. With pinging switched off the footer says "Pinging is paused". No row is
dimmed or tagged Not sent: an offline device's key already shows offline, and Ping only reads.

## How it pings

The worker runs the system's `fping` in loop mode (`-l -D -p <ms> -i 1 -b <bytes>`), one process
for every device, and reads one line per answer or timeout. `fping` must be installed; if it isn't,
the page says so on its bottom line and nothing is pinged. Nothing else is sent to a device.

History is kept in memory only and starts again when the module restarts: 0.2-second buckets for
15 minutes, one-second buckets for 2 hours and ten-second buckets for 24 hours. The device list,
settings and layout are saved in the workspace's `ping-plan` module document.

## Working on it

```sh
pnpm build
pnpm test
PING_PREVIEW_DEVICES="This Mac=127.0.0.1,Nobody=192.0.2.1" pnpm preview
```

`PING_PREVIEW_FAKE=1` answers with a stand-in for fping instead of real pings: about 0.8 ms with a
spike now and then, the last five minutes filled in at the start, and no answer from 192.0.2.x. It
sends nothing on the network.

`pnpm preview` serves the built page at http://127.0.0.1:43191 with the real backend and real
pings, in the same kind of sandboxed frame Hubble uses. `PING_RENDERER_ASSETS` points it at a
folder of Hubble's control bundles; it defaults to the installed Hubble. `/__inspect` shows the
saved document, log lines, alerts and feedback, and `/__simulate` holds, releases or fails saves.

`tools/panes-check.mjs` drives panes, the timeline's right-click menu and Auto with real input
against a preview started with `PING_PREVIEW_FAKE=1` and `PING_PREVIEW_DEVICES="$(node
tools/panes-check.mjs --devices)"` (Cameras, RIOs and Network sheets; a name in that list may start
with its sheet, `Cameras/Camera 1=address`): Add pane and ×, each pane's own sheet and scrolling, the
active pane, a held and a failed save in a second pane, the timeline on the right and back, a
window too narrow for it, a reload, and press-to-pixels time for Add pane and Add device.

`tools/sheets-check.mjs` drives the sheets with real input against a preview started with the six
devices it names, including a held and a failed save, Undo, and that the timeline never moves.

`tools/scale-check.mjs` drives the timeline's Scale and Colors with real input against a preview started with
`PING_PREVIEW_FAKE=1`, including a held and a failed save, and checks that nothing on the right of
the row under the timeline moves.

`tools/graph-check.mjs` drives the timeline's grip with real input against a preview started with
`PING_PREVIEW_FAKE=1` and eight devices: dragging (the grip stays under the pointer and the size is
kept once the drag ends), hiding and showing by drag, click, Enter and the chevron, the keys, Back
to now on a small graph, windows from 900 down to 300 px tall (the list keeps two rows, the graph
folds and comes back) and that the page never scrolls out of its window.

`tools/flash-check.mjs` watches the timeline frame by frame across each Show last switch, against a
running preview, and reports any earlier picture that comes back.

`tools/kit-check.mjs` checks the list as Hubble's sheet with real input, against a preview of the
four devices it names: the text size drawn in the frame of the press in 38 px rows at 9 to 24 px,
Edit cell, a refused value sent again by Enter, Enter, no answer in purple with its contrast
measured on screen, amber for slow, no grid lines, the focus ring, nothing easing
between a press and what it sets, the healthy header dot still, and every animation stopping
under reduced motion. A check of a piece Hubble draws and Ping only mounts (Show last) is reported
as Hubble's, not counted.

`tools/zoom-check.mjs` checks the lists' pan and zoom with real input, against a preview started
with `PING_PREVIEW_DEVICES="$(node tools/zoom-check.mjs --devices)"` (Network and Cameras sheets):
Hubble's zoom control under the list, its steps and the percentage, Control-scroll about the
pointer, text and rows at Hubble's sizes when zoomed, a pan stopping at each end, each sheet's zoom
kept across a tab switch and a reload (the check's top page answers for HubDash), the control in a
sheet's own window's toolbar, the offline count after Hubble's lane words, a failure card above the
timeline and the pane's line, and nothing easing under reduced motion.

`test/windows.test.ts` runs two and three copies of the page's own code against one worker.
`tools/qa-windows.mjs` drives two copies of the built page, each in a browser page of its own as in
two HubDash windows, against a preview started with `PING_PREVIEW_FAKE=1`: following, the cell
being typed in while the other copy saves, the same cell typed in both, and shared sheets.
`PREVIEW_COPIES=2` shows copies side by side in one page instead, to look at.

## Not checked yet

Running inside HubDash or a real Hubble agent, including in several real HubDash windows; a real
notification, Status Log line or key; and workspace export and import of `ping-plan`.
