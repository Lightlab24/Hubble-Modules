# Flanders

Module ID `flanders-monitor`, version 0.4.0. Presses keys on Flanders Scientific (FSI) monitors from
Hubble buttons, the same keys FSI's "Flanders Controls" Stream Deck scripts press. It is a workspace
module: add it once, and its **Flanders** page lists every monitor. It needs a Hubble with module
windows (`module-page-windows-v1`); 0.2.1 is the last version for Hubble before that.

## The Flanders page

One row per monitor, on Hubble's shared spreadsheet controls (selection, fill, copy and paste, undo,
the Matrix choice editor, checkboxes, menus, resize, row moves and zoom), the same as Camera Control
and FS-HDR.

| Column | |
| --- | --- |
| Monitor | The name buttons use. Each monitor needs its own. |
| Enabled | Untick to stop keys reaching that monitor. |
| IP address | From the monitor's System menu. A host name works too. Fills down as a series. |
| Port | 18181 unless the monitor says otherwise. |
| When another app is connected | **Don't send the key** (the default) or **Send anyway**. |
| Status | The last thing that happened: *Sent F1*, *F1 held back · Livegrade connected*, *F1 not sent · couldn't connect*, with the time. |

**Add monitor** adds a row; right-click a row to add one above or below or remove it. **Check for
other apps** looks at this Mac's connections for each monitor and shows who is connected, without
contacting any monitor. Monitors are saved in the workspace's `monitor-plan` module document, so they
travel with workspace export and import.

From 0.4.0 Hubble draws every general piece of the page, from the page kit (`module-page-kit-v1`),
and the page keeps no copy of its own for an older Hubble: a Hubble before 2.4.0-beta.14 refuses
this version and keeps the one before. The page's stylesheet places the pieces and draws none of
them:

- **Header, toolbar and footer**: Hubble's strips. The header's status is Hubble's dot and words.
- **Buttons**: **Add monitor** is the main action and **Check for other apps** an outlined one.
  While it checks, the button is busy: Hubble's spinner and **Checking**, at the same width.
- **The sheet**: the monitor list is the page's own table, marked as a sheet. Hubble draws its
  cells, headings, selection, check circles and the text editor, as in the Button Matrix. **Edit
  cell** in a row's menu opens that cell as F2 does: Hubble's editor for Monitor, IP address and
  Port, its choice list for When another app is connected.
- **Text size**: Hubble's tool at the end of the toolbar, for the sheet. Hubble draws the cells and
  headings at the size, from 9 to 24, with rows 38px at every size as in the Button Matrix; a list
  with no size of its own is at Hubble's (12). It is saved with the page, so every window shows the
  same one. ⌘+ and ⌘− zoom the page.
- **Zoom**: Hubble's zoom control beside the text size, for the sheet: − and + step its zoom, the
  percentage puts it back to 100%, and a pinch or Control-scroll over the sheet zooms about the
  pointer. Hubble keeps the zoom on this Mac and opens the list at it again; it is not part of the
  list and never goes into an export. A pan stops at the sheet's edge.
- **Cell states** (`module-spreadsheet-cell-states-v1`): Status is a dot and a word, and a value
  that was not saved is edged in the failure colour with its reason.
- **States**: connecting, no monitors yet, and a list that could not be opened are Hubble's
  loading, empty and failed states.
- **The toast** (`module-controls-v1`, `module-page-toast-undo-v1`): **Remove monitor** takes the
  row off at once and offers **Undo**, which puts back that monitor whatever was edited since.
  Failures and notes from another window use the same toast.

A value whose save failed stays in its cell. The bar under the list says **Not saved** with the
reason and offers **Try again**; Enter and Enter again in the cell sends it again, the cell's menu
has **Try saving again** and **Discard unsaved value**, and ⌘Z takes the value back. If the list cannot be opened at all, the page says so and
offers **Try again**. Tab reaches the grid on its first cell.

## In several windows

The Flanders page can be open in several HubDash windows at once, and on other computers connected
to the same Hubble. Every copy shows what the others save straight away, without a reload.

- A change goes onto the list as it is saved now, so a window that hasn't caught up yet is never
  refused for that, and never undoes another window's work. A new monitor whose name is taken by
  then gets the next free number.
- The same cell changed in two windows keeps the later value, and the window that typed it says so.
- Undo and Redo put back only that window's own changes. One that would undo another window's
  change since is left alone, with a message.
- While a cell is being typed in, or a choice list is open on one, other windows' saves change only
  the other cells' text. New rows and widths wait until it is finished, so that cell
  never moves or clears.
- Column widths, row heights and the text size are saved with the page, so every window shows the same ones.

## Saved list versions

Version 2 of the monitor list (this package) gives the text size to Hubble, which draws the cells
at it, and at Hubble's own 12px when a list has none. Version 1, the module before the page kit,
drew a saved size `s` as `s` pixel text, and 13px when none was saved. Choosing this package moves
a saved list once (`module-document-migrations-v1`, `migrateMonitorDocument` in `src/model.ts`), so
it draws as it did: a saved size stays, kept from 9 to 24, and a list with none takes 13. Saved
column widths and row heights mean the same in both versions and stay as they are, inside the sizes
a list accepts. A row saved under Hubble's 38px row draws at 38px. A list exported from version 1
is moved the same way when it is imported.

## Buttons

In the Button Matrix, add a Flanders action column. Each row picks a **Monitor** (offered from the
page) and a **Key**. The column opens collapsed to Key; **+** shows Monitor beside it. Elsewhere, use
the **Press key** action with a monitor and key. The monitor reports nothing back, so a key has no
feedback colour.

Keys: SDI 1 to SDI 4, F1 to F5, Menu, Up, Down, Enter, Volume up, Volume down and Mute. FSI
publishes these for XMP series monitors. Each key is one 12-byte packet to the monitor's control
port. The packet's checksum is CRC-16/X-25, so the module builds every packet itself and they match
FSI's scripts byte for byte.

## Not interrupting other apps

LiveGrade and FSI's IP Remote Utility keep a connection open to the same port, and FSI warns that a
second connection may interrupt them. Two things keep Hubble out of their way:

- **Nothing stays connected.** Hubble opens a connection only to send a key, then closes it and
  waits for the socket to go. It never connects at start-up and never polls. Keys to one monitor
  go one at a time.
- **It checks first.** Before each key Hubble reads this Mac's own connection list. If another app
  on this Mac is connected to that monitor and port, the key isn't sent and the result names the
  app. A monitor set to **Send anyway** skips the check.

Hubble can only see apps on its own Mac. An app on another computer connected to the same monitor
isn't detected. How a monitor treats a second connection isn't documented: if it drops the first
one, Send anyway, or an app on another computer, will interrupt that app.

## Testing without a monitor

`tools/fake-monitor.ts` is a stand-in monitor on loopback that prints each key it receives:

```sh
node_modules/.bin/tsx modules/flanders-monitor/tools/fake-monitor.ts 18181
```

Point a monitor row at `127.0.0.1`. The tests use the same fake, a real `netstat`, a separate process
holding the port to stand in for LiveGrade, and a document store that holds saves to check edits
show at once, a second edit while the first save waits, and recovery when a save fails.

`test/windows.test.ts` runs two and three copies of the page's own code against one worker.
`tools/preview.ts` serves the built page with the real worker at http://127.0.0.1:43192, with two
monitors on 127.0.0.1 and no key pressed. `tools/qa-windows.mjs` drives two copies of it, each in a
browser page of its own as in two HubDash windows: following, the cell being typed in and Hubble's
choice list while the other copy saves, and the same cell typed in both. `tools/status-check.mjs`
checks the header's connection status there: Hubble draws it, with no exception of the page's own,
and its green dot is still (owner decision 31).
