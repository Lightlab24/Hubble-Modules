# TSL Tally

Official module `hubble-tsl`, version **1.11.2**, using stable Hubble module API **1**.
It receives TSL UMD 3.1 and 5.0 tally over UDP or TCP, shows what a switcher sends, routes a
router on tally (what TALLY Switch did, merged in at 1.4.0), feeds Button Matrix tally
feedback, and can set a Ross Carbonite switcher to send its tally to this computer.

From 1.10.0 the TSL lane in Hubble's Button Matrix says when a tally sender has gone (on a Hubble that has host features `module-matrix-summary-v1` and `module-matrix-cell-states-v1`; on an older Hubble the module installs and behaves as it did before). When an
address a Tally Feedback row was hearing stops being fresh (its TCP sender closed, or the stale
time passed), the lane's dot turns amber with "1 tally source lost", the footer says "No tally from
10.0.0.9", and that row's Tally Address is dimmed. An address that was never heard is unknown, not
lost. No row is tagged Not sent: a tally row only shows what it hears.

From 1.11.0 the page is drawn to Hubble's design. From 1.11.1 it is built from Hubble's page kit
(`module-page-kit-v1`, Hubble 2.4.0 beta 14; an older Hubble refuses this version and keeps the
one before), every part below is required of Hubble (with `module-theme-design-v1`,
`module-spreadsheet-history-v1` and `module-page-toast-undo-v1`), and the page has no look of its
own for a Hubble without them:

- **Lanes** (`module-spreadsheet-lanes-v1`), on the Routing tab: the sheet is one lane of four
  joined groups with a divider between them, **Camera** (Camera, Enabled, Address, Tally),
  **Route when on air** (Router, Output, Source, Level), **Lamp** (Screen, On-air lamp) and
  **Result** (Routing status, Router shows). Each group has its name over its column names, and a
  strip under the cameras counts them and says how many are disabled ("4 cameras · 1 disabled").
  A row keeps the lane's colour, so the camera on air wears the tally red as an **ON AIR** mark in
  its Tally cell where the whole row was red.
- **Cell states** (`module-spreadsheet-cell-states-v1`), on the Routing tab: Tally, Routing status
  and Router shows are read-only values the module reports. Router shows is a dot and its words
  where it is a state: green "Routed · source N", amber "Waiting for the router" and "On output 2
  · not on air", red "Not routed · shows source N" (the dot stands in for the tick and the cross).
  A routing status of "Route failed" is a red dot and its words. A camera with no router, or one
  whose router has left the workspace, is marked as needing attention, with the reason when the
  pointer rests on it, and keeps its amber words. A value the sheet refuses (a letter in Source,
  a router that is not there) now stays in the cell as typed, outlined as not valid with the
  reason, and the camera keeps the value it had; a value it can take, Delete or Escape lets it
  go. From 1.11.2 the reason names the field and what it takes ("Output is a whole number from 1
  to 65536", "On-air lamp is one of Default, Tally 1, … or Right"), and it is said by the cell and
  on the page's status line, with no failure toast: nothing failed. Nothing is marked Not sent: the tab saves a change at once and sends routes only on tally.
- **Buttons** (`module-buttons-v1`): **Add camera**, **Read switcher** and **Add device** are
  outlined, **Match switcher** and **Send to switcher** are each the main action of their own
  section, **Undo changes** is quiet and **Delete** is red. Add camera now sits beside Follow.

The Tally tab's list and the Setup tab's device list are the page's own tables, not Hubble's
shared sheet, so they are drawn as before.

From 1.11.2 Delete and Backspace on the Routing sheet leave a cell blank, and a blank is saved
like any other edit: nothing is refused, nothing fails and no toast is raised. An editor emptied
and entered, a Cut and a pasted blank leave the same, and Undo puts back what was there. Until
then Delete did nothing to a number, and on the lamp it raised "isn't an on-air lamp" three times
over (the cell, a toast and the status line). What a blank means:

| Cell left blank                 | What the camera does                                              | How the cell shows                                                            |
| ------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Camera (the name)               | Nothing changes                                                   | Plain blank                                                                   |
| Router                          | Not routed, as before                                             | "Choose a router", needing attention, as before                               |
| Address, Screen or On-air lamp  | Never goes on air, so it is never routed. Its Tally reads Unknown | Not valid, with "… is not set, so this camera never goes on air"              |
| Output, Source or Level         | Not routed. Its Tally reads Unknown                               | Not valid, with "… is not set, so this camera is not routed"                  |
| Enabled                         | Off, as before                                                    | The box unticked                                                              |

A camera with one of those cells blank is not set up: its Routing status says which ("Not set up ·
no Output or Source"), it takes no part in routing, and it never holds the other cameras on its
output, which a camera whose tally is unknown does. A blank is never read as a number: a blank
Output is no output, not output 0 or 1. The reason is also on the status line for the cell just
left blank, until it is filled in. A camera added after one with a blank number starts at 1.

The saved routing document is now version 2 (`module-document-migrations-v1`, which the module now
requires): a number or the lamp may be `null`. A version 1 document is read as it stands, and
nothing in it changes. An older TSL Tally cannot read a version 2 document, and Hubble does not let
it write over one.

Also from 1.11.1: Tab into the Routing sheet picks its first cell, so the arrow
keys work without a click; the row number and the camera's name stay in place when the sheet is
scrolled sideways; deleting a camera shows a toast with **Undo**; a button that is working says
so (**Reading…**, **Sending…**, **Deleting…**) and keeps the keyboard's place; a control that is
off says why when the pointer rests on it; and if the page cannot open, the reason stays on screen
with **Try again**.

The Routing sheet pans and zooms as the Button Matrix does (owner decision 17): a pinch or
Control-scroll zooms about the pointer, and Hubble's zoom control (−, the percentage, +) sits at
the end of the toolbar on the Routing tab. The percentage puts the sheet back to 100%. Hubble keeps
the zoom on this Mac and opens the sheet at it again; it is never saved with the workspace. A pan
stops at the sheet's end, and at the end of the Tally list and of Setup. Hubble decides where a pan
stops (owner decision 36): scrolling up or down over Setup's device list moves the Setup form when
the list has nothing more to show that way, where before it did nothing.

## The page

`TSL Tally` fills the app area (`layout: "full-page"`) with three tabs. It takes Hubble's own
Tally Switch place in the sidebar (`navigation.replaces: "tally-switch"`), which TALLY Switch
held before the merge, so Hubble's older Tally Switch page stays hidden.

- **Tally** lists every address received, with its name and tally colours, as it changes.
- **Routing** is TALLY Switch, merged in: one row per camera (name, enabled, TSL address and
  screen, on-air lamp, router, output, source, level) with its live tally and routing
  status, and **Follow tally** in the toolbar. Each output follows the one camera on air.
  The rules are TALLY Switch's, carried over unchanged in `src/routing-engine.ts`: startup and
  a router coming back hold the route they find, only a fresh tally change routes, a route
  whose result was uncertain is never retried, two cameras on air or a missing router hold.
  Following on, chosen by the operator, catches up to the camera on air now. Cameras are the
  `routing` module document, saved with the workspace; Follow is kept on this computer
  (`routing-following.json`), never in the workspace, and starts off on a new computer.
  Routes go to router modules through module exchange (`exchange.peers`: `router` data,
  `route` action only), as TALLY Switch sent them. The sheet uses Hubble's spreadsheet
  controls: type, F2 or double-click to edit, Enter moves down, copy, paste, fill, Space for
  Enabled, the router list, Add camera and the row menu to add or delete. Edits show at once
  and save in order; a save the workspace refuses puts back only that edit. Command+Z and
  Shift+Command+Z (and HubDash's Edit menu) undo and redo edits and added or deleted cameras,
  one gesture at a time; a deleted camera comes back whole, in its place. Hubble keeps that
  history for the grid (`module-spreadsheet-history-v1`, from 1.6.0), which the module now
  requires. A step is what the tab took, as it shows it (from 1.6.1): a
  value it refused, a cell Delete found already at its default or text that changed nothing is
  no step. Undo selects what it put back and saves it like
  any other edit. There are no Undo or Redo buttons. Button Matrix "TALLY Switch follow"
  actions now drive this module's own Follow.
  **Router shows** (from 1.7.0) says whether the router really made the route, not only that the
  router module took it: it reads what each router reports on the outputs the cameras use (router
  `routes` v1: a change signal, then a query for just those outputs; Ross 1.4.2, Videohub 1.2.3,
  KUMO 1.2.3, Quartz 1.2.2 and later). The camera on air reads "✓ Routed · source N" once the
  router shows its source, "Waiting for the router" for up to 3 seconds after its route was sent,
  then "✗ Not routed · shows source N", and red at once if the router later shows another source.
  Other cameras say what their output has ("Output 2 has Camera 8", or "On output 2 · not on air"
  with a bar beside the name of the camera the output really has). An older router module reads
  "Router doesn't report routes". The toolbar names the worst problem and the line under the sheet
  the newest route and what the router made of it. It only reads: nothing is ever sent again.
- **Setup** holds every setting of the link in one place:
  - **This computer** is the receiver. These are the module's own settings; the page saves
    them through Hubble (`settings` on the custom section, `module-frontend-settings-v1`),
    which restarts the listener. A Hubble that leaves page-owned settings to the page shows
    none of them in Module Connections, only a way to this page; from 1.6.3 the module has
    no other settings (the dead "TALLY Switch module" choice is gone). The page stays open meanwhile (`restart: "keep-open"`,
    `module-frontend-restart-v1`): it then reads everything again and redraws in place,
    leaving the box in use alone. A change made during the restart is saved next. The open
    tab and the last switcher reading are kept in the runtime directory, so they are still
    there after Hubble itself restarts.
  - **TSL devices on the switcher** lists every TSL UMD device the switcher has (from 1.7.0):
    slot, name, TSL version, transport, port, Send to, enabled, and what is waiting to be sent.
    Read switcher reads each device's form one after another, so each can be changed in place.
    **Send to** takes any IPv4 address the operator types, and offers where the device sends now
    and this computer's addresses (the page's own list, under the box, over the page). A device
    pointed at an address that isn't this computer is sent there as it is: the line under the
    settings says its tally won't reach Hubble. **Add device** starts a new one named HUBBLE (or
    HUBBLE2 and on), sending what this computer listens for to this computer; it is added when
    sent, and refused if the switcher already has a device by that name.
  - **Device settings** shows the picked device's other settings (address offset, brightness,
    screen and the switches; the TSL 5.0 ones off for TSL 3.1). Each window picks its own device.
  - What is changed and not sent is kept per device in the `switcher` document's `edits`, by the
    name the device has on the switcher (or a new device's own key), with the workspace: every
    window shows it, and Read switcher shows it against what the switcher has now. A value put
    back to the switcher's own is no change. A setting not sent turns its box amber, and the
    device's line says Not sent, New · not sent, or Feeds Hubble for one sending here.
    **Send N devices to switcher** sends each changed device in turn (`send-device`), one
    request each, so a device the switcher refuses stays unsent with its reason and the others
    still go. **Undo changes** drops every change not sent at once, and its toast's **Undo** puts
    them back. **Delete** deletes the picked device from the switcher (`delete-device`), after
    asking, or drops a new one never sent, which the toast's **Undo** also brings back as typed. A setup saved before 1.7.0 has no `edits` and loads as it was; its single-device fields
    (`device`, `name`, `sendTo` and the rest) are kept, and `device` still names the device that
    feeds Hubble when none sends to this computer.
  - **Match switcher** sets this computer's TSL version, transport and port (and Listen on,
    when that is another address) to what the device sends, as last read from the switcher.
    It is offered only for a device that sends to this computer: one that sends elsewhere is
    pointed here first (Send to, then Send to switcher). Hubble can't take on an address this
    computer doesn't have, so when the address is all that differs the page says so, names this
    computer's address on the switcher's network, and gives both fixes: point the device here,
    or give this computer the address the device sends to. A save never runs beside a switcher
    request, because the restart would cut the request short.
  - Changes to the devices from two windows both land: they are saved as changes to single
    settings of single devices (`src/changes.ts`), never as the whole list.

## Button Tally (from 1.8.0)

Button Tally is a switch with three positions for the TSL column it sits in, separate from
**Follow tally** on the page:

- **Off**: the column's camera keys show no tally, and nothing is pressed.
- **Tally**: the camera keys light with tally. Where a column starts.
- **Tally + Button**: they light, and when a camera goes on air its key is pressed, as if on
  Companion, so everything on that key follows tally.

From 1.9.0 it is one action, **Button Tally**, whose dropdown has a checklist of the three
positions. Tick the ones a key switches between and drag them into order. Each press goes to the
next ticked position; from one that isn't ticked, to the first. One ticked position makes a key
that sets it. A new key starts with Tally + Button, then Tally. Hubble draws the checklist with
its own checkboxes and drag handles (`module-matrix-choice-checklist-v1`), and the cell saves
it as `button-tally;steps=press|tally`.

Keys saved with the older choices keep working and open showing the checklist each acts like:
Toggle (Toggle all three) as Off, Tally, Tally + Button; Toggle Tally ⇄ Tally + Button as
Tally + Button, Tally; Toggle Off ⇄ Tally + Button as Tally + Button, Off; and Tally,
Tally + Button (once Follow) and Off (once Unfollow) as that one position. A Button Tally key
lights **Tally only** at Tally and **Following** at Tally + Button, each set in the key's
Feedback column.

The key pressed is the one whose Tally Feedback cell in the same column has the camera's screen
and address. The rules are the Routing tab's: a key is pressed once, when its camera has just
gone on air; two cameras on air press nothing; and the tally first seen after starting,
reconnecting or editing the workbook is where it starts from, so a restart never presses a key.
Turning Tally + Button on presses the key of the camera on air then. A camera on two keys of one
column presses neither, and the Status Log says so once. The column's own **Toggle indication**
turned off turns presses off too. The position is kept on this computer
(`matrix-following.json`), never in the workspace. It needs a Hubble with
`module-button-press-v1`.

## Open in several windows

HubDash can show the page in several windows at once (`windows: true` on the section, which
requires `module-page-windows-v1`, so from 1.5.0 it loads only on a Hubble with module windows). Each
window is its own copy of the page over the one running module:

- A copy never saves its whole switcher setup or camera list. It sends only what it changed
  (`src/changes.ts`): the setup's changed fields, and the cameras deleted, added (after which
  camera) and the fields changed. The backend puts that onto a fresh read and, if another
  window saved in between, onto what that window saved, so a copy that is behind never undoes
  anything and no save is refused for being behind. A save of what is already saved writes
  nothing. Where two windows change the same field, the newer change stands.
- Changes the page makes by itself (the device's settings taken in after Read switcher, the
  device's name after Send to switcher) land only where the setup still holds what the page
  started from: another window's change to that field stays.
- Each window has its own Undo, for what was done in it (from 1.6.1, as Ping and Flanders).
  An Undo is saved like any other change, so every window shows it at once, but it puts a
  cell back only while the cell still holds what this window last put there, and takes a
  camera away only as this window last left it. What another window has changed since is
  left as it is, with "Camera 2's Source was changed in another window since, so it was left
  as it is". The page checks what it has read; the backend checks again with what the page
  last read (`expected` in the change, answered by `kept`), for a change another window saved
  a moment before. A Hubble whose grid undo checks cells itself, step by step, leaves such a
  cell before the page sees it and names it through `onHistoryLeft`, which the page answers in
  the same words; there, too, an older step stays off a cell this window typed over another
  window's value and then undid. With an earlier Hubble's grid undo that one case gets past the
  page's check. A camera added or deleted is the page's own step, so the page checks it.
- Every copy follows the others without a reload. Each `live` answer carries the saved setup's
  and the cameras' revisions, a stamp for the switcher's last reading and whether a switcher
  request is under way. A copy holding something older reads `saved` and redraws in place; its
  own changes on their way win, and the box or cell being typed in is never redrawn, moved or
  taken away. A camera deleted in another window while it is typed in stays under the typing
  and goes when it ends, with a note that it was deleted elsewhere. The backend also reads the
  setup (once a page has opened) and the cameras every 2 seconds for changes made outside it,
  such as an import.
- Receiver settings are saved by Hubble with only the values changed. Every copy hears of the
  restart (`onRestart`, and a new run in the next `live` answer) and reads everything again;
  a copy whose save was followed by another window's waits for the module to come back and
  shows the newest values. A settings save waits for another window's switcher request to end,
  since the restart would cut it short.
- Switcher requests from different windows wait their turn for the switcher's single Devices
  form, and each reads the setup when its turn comes.
- The open tab, Find and scroll are each window's own. The tab last chosen in any window is
  remembered on this computer, for where the page opens next time.
- One view in a window of its own: right-click TSL Tally in the sidebar, and **Open in its own
  window ›** offers **Whole module**, then **Tally**, **Routing** and **Setup** (`parts` on the
  section, from `src/views.ts`). That window, titled "Hubble - <sidebar name> - Routing", shows
  only that view with its own tools: no View control, and Setup, which has no tools, no
  toolbar. It never sends `view`, so the whole page still opens where it was left. A view the
  page does not have says "This part of the page is no longer here."

`e2e/windows.spec.ts` runs two and three copies of the built page against the preview and
checks all of the above with real clicks and key presses; `e2e/routing-undo-windows.spec.ts`
does the same for Undo. The preview opens a copy as one part's window at `/?view=tally`,
`/?view=routing` or `/?view=setup`.

## Talking to the switcher

`src/switcher/` speaks binary OGP (TCP 5253), the protocol DashBoard uses, to the switcher's
Ethernet Devices form. It is our own code, written from the protocol as observed on a
Carbonite Ultra 2ME (software 9.2.1); see the comments in `carbonite-devices.ts` for what was
seen on the real switcher. Adding, changing, turning on and off, cancelling and deleting this
module's own device ran there on Nov 19, 2026. Picking a device the module did not add, and
renaming one, have run only against the pretend switcher in `test/fixtures`.

- It writes only the fields of that form (`SWITCHER_WRITABLE_OIDS`), and only for the device
  the page edits, found by its name on the switcher. A rename may not take another device's
  name. Every other device must read back unchanged.
- It does nothing while someone has the form open in DashBoard.
- Every field is read back before Save; a mismatch cancels the edit.
- The page reaches the switcher only when the operator presses Read switcher, Send or
  Delete. Opening the page never does.

## Source ownership

- `src/module.ts` composes the instance: the receiver, Matrix feedback, the published tally
  data and the page. Hubble's own older TSL code still reads the reports the managed helper
  publishes, so the receiver stays wrapped in it.
- `src/receiver.ts` and `src/protocol.ts` are the TSL listener and packet parsing.
- `src/page.ts` is the page's backend; `src/frontend.ts` and `ui/` are the page. `src/setup.ts`
  holds the rules both share: the saved switcher setup and whether the two ends match.
- `src/matrix.ts` and `src/matrix-feedback.ts` own the Button Matrix column.
- `src/manifest.ts` declares actions, feedback, settings, the document and host features.

Existing saved IDs are preserved: settings, actions, feedback, `tally` and `matrix-columns`
data. Saved Button feedback mappings keep working; the page no longer edits them.

## Develop

Run the repository's `pnpm build` once, then `pnpm --filter @hubble-module/tsl build` and
`pnpm --filter @hubble-module/tsl test`.
`pnpm --filter @hubble-module/tsl preview` serves the built page on http://127.0.0.1:43197
against the real backend and a pretend switcher on this computer, with Hubble's shared
control files read from an installed Hubble. Each browser tab opened on it is another copy of
the page, as each HubDash window is, and each hears of a restart by itself. `/__simulate` holds
or fails saves, changes what is saved as an import would and makes the pretend switcher
misbehave; `/__inspect` shows what was saved, every write and conflict it received and the
commands the pages asked; `/__reset` puts everything back as it started.
`pnpm --filter @hubble-module/tsl test:ui` builds nothing: after a build it runs the `e2e`
specs in Playwright's Chromium against its own preview (port 43198, listener port 45728;
`TSL_UI_PORT` and `TSL_UI_LISTEN_PORT` move them). The undo specs need shared controls from a
Hubble with `module-spreadsheet-history-v1`: point `TSL_RENDERER_ASSETS` at such a build's
`renderer/main_window/assets` (or a folder of its `module-*-v1` files). `routing-lanes.spec.ts`
needs the same for the lane, the cell states and the pill buttons. With an earlier Hubble's files
these specs fail: the module requires those features and has no look of its own without them.
`pnpm --filter @hubble-module/tsl package` creates the versioned `.hubble-module` artifact.
