# Ross Ultrix OGP

Official module `hubble-ross-ultrix-ogp`, version **1.9.0**, using stable Hubble module API **1**.
Ross Ultrix OGP JSON subscriptions and confirmed crosspoints.

From version **1.9.0** the Router page is redesigned and built from Hubble's page kit, as in Videohub, KUMO and Quartz
1.5.0. Its tabs are **Routes | Salvos | Names | Settings**, and Routes and Salvos show as **Destinations** or
**Matrix**. The Matrix, where the Patch lists were, puts destinations down and sources across: a press stages a
crosspoint on the levels ticked in **Levels to change**, a selected range of crosspoints has one blue outline round it,
and a salvo is built the same way. Names has a Levels sheet where each level gets a name and a short name of Hubble's
own, saved in the workspace. Typing on a long selection whose row has scrolled out of view opens that cell. **Settings**
holds the connection, staged behind **Save and reconnect** with Undo after, while the page stays open, and the Button
Matrix's Automatic Take, now one switch for each group. Each sheet pans and zooms with Hubble's zoom control, kept per
sheet on this Mac; the Router zoom an earlier version saved sets each sheet once and is then removed. A failed or
unconfirmed route can be staged again, and a deleted routing group comes back with Undo. That needs Hubble 2.4.0 beta 14
with host feature `module-page-kit-v1`; a Hubble without it refuses this version and keeps the one before.

Also from **1.9.0**, routes reach the router together. A salvo, a Take or a run of Automatic Take picks sends each
destination's levels as one write and every destination before waiting for the router, where each crosspoint used to
wait for the one before: on an Ultrix, 20 destinations on 17 levels went from 12.6 s to 0.6 s. Up to 32 writes wait on
the router at once, two routes to one destination stay in order, and a destination that fails no longer stops the rest.
A drag across the Matrix routes each crosspoint it crosses (stages it without Automatic Take, adds it to a salvo on
Salvos); Shift and a drag selects a range. A press or a drag on a row staged from another source replaces that
route without asking; Clear staged, or a second press on the mark, takes it back. A rename on the Names tab shows in Routes,
the Matrix and on keys at once, where the router's own lists took about 10 seconds to follow. A router whose link goes
away without closing (a cable pulled, a switch losing power) reads disconnected within about 8 seconds, where it
read Ready until the operating system gave up, hours later; Hubble then reconnects as after any drop. The drag needs a Hubble whose sheets take `crosspointDrag`; on one without
it a drag selects, as before.

From version **1.8.0** a new router action column starts collapsed to **SRC / DST**, **Action** and **Enabled**, in
that order, and starts with them when expanded. Columns already in a workspace keep their own layout. That needs a
Hubble with host feature `module-matrix-collapsed-fields-v1` (2.4.0 beta 13); a Hubble without it refuses this version
and keeps the one before.

From version **1.7.0** a key whose Button Text is `=` its SRC / DST cell shows the router's name for that source or
destination, and follows it when the name changes. A destination switch shows the destination it is on. The cell still
saves the number. **Number with the name on keys**, in the module's Button Matrix settings and in the same section on
the Router page, puts the number first (`6 DIT 1`). That needs a Hubble with host feature
`module-matrix-cell-text-v1` (2.4.0 beta 11); a Hubble without it refuses this version and keeps the one before.

## Names

From version **1.6.0** the Router page has a third choice beside Routes and Salvos: **Names**. It lists the router's own
sources and destinations side by side, each with its number, Name and Description, and renames them on the router
itself, so every panel, multiviewer label and switcher mnemonic follows.

- Type on a selected cell to replace it, or press F2 or double-click to edit what is there. Enter keeps the value and
  moves down, Tab moves across, Escape drops it. Paste, fill and Delete work as on the Spreadsheet. A name can't be
  empty; a description can.
- A typed value is held, shown amber with what the router has (`was CAM 3`), and nothing reaches the router until
  **Rename N on router**. **Clear changes** drops everything typed. Typing the router's own value back is no change.
- Rename sends every typed change as one request. Each row says the name it had on screen: if any of them was renamed
  elsewhere meanwhile, nothing is sent, the page says which one (`Source 5 is now called JIB on the router`) and what
  was typed stays to send again.
- After a rename from this page the module refreshes its names over OGP as well, so Patch, the Spreadsheet and key
  choices show the new names without pressing Refresh router names.
- A rename made somewhere else, in DashBoard or another Hubble, shows after **Refresh router names**, which now reads
  the Names lists again as well as the OGP names. Until then Hubble can't overwrite it unseen: Rename checks each row
  first and refuses.

Names are not part of OGP. The module changes them through the Ultrix database's web interface on **port 8080**, the
one DashBoard's Database screen uses: `GET /source/agdata` and `/destination/agdata` list the rows,
`POST /logicalEnd/getByIds` reads a few, and `POST /source/update` and `/destination/update` save whole rows. No login
is sent, as DashBoard sends none. The module holds no connection open to that port; each read or rename is a request
of its own. The Mac running Hubble
must reach that port; when it can't, the Names tab says so and routing carries on over OGP as before.

The router's database must be in **Auto Save**. While it is protected, or being edited in DashBoard's Cancel/Apply
mode, the page still lists the names, says why beside the Rename button and sends nothing.

A whole source list takes seconds on a large router (4.5 s for 1,345 sources on December 3, 2026), so the module reads
the lists once, in the background when it starts, and holds them. It reads them again only on Refresh router names,
also in the background: the page keeps what it shows until the new lists arrive. A rename reads just the rows it
changes, about 40 ms each on that router.

A simulated Ultrix renames too, in memory, with the same refusals.

Checked on December 3, 2026 against an Ultrix (1,345 sources, 213 destinations): the lists, the database mode and
single rows were read; the save request is the one recorded from DashBoard renaming a destination.
Hubble itself had not renamed anything on a real router when this was written.

From version **1.5.1** the Router page fills the HubDash window, however tall it is, instead of
stopping at a fixed height.

From version **1.4.2** the module tells other modules what is on its outputs, so one that asked
for a route can check it was made (TSL Tally's Routing tab does). Whenever a crosspoint changes it
publishes `routes` v1 as `{ ready, revision }`, a small signal and never the table, and it answers a
`routes` query for just the outputs and levels asked (at most 512) with the source the router
itself reports on each, or none. Peers that declare `routes` v1 read it with no approval step.

From version **1.4.1** dragging the **+** fill handle down the Routes sheet counts up through the source numbers (1, 2, 3…)
and **−** counts down; **C** still copies. A count past the router's first or last source leaves that cell as it was.
That needs a Hubble with host feature `module-spreadsheet-choice-series-v1` (2.4.0 beta 8); an older Hubble copies under
every handle, as before.

From version **1.3.0** the Router page is live in every HubDash window at once. That needs a Hubble with module windows
(host feature `module-page-windows-v1`); a Hubble without it refuses this version. Its Patch and Routes views also open
alone, each in a window of its own, from HubDash's sidebar (Open in its own window ›). Such a window has no Patch and
Routes tabs and saves neither the open view nor the zoom, so the whole page opens where it was left.

## Salvos

From version **1.5.0** the Router page has two switches side by side: **Routes | Salvos** and
**Patch | Spreadsheet**. The sheet that was called Routes is now Spreadsheet; it works as before.

A salvo is a saved set of routes for this router: destinations, each with a source per level. Salvos are kept in the
module document `router-salvos`, so they travel with workspace export and import.

- **Salvos › Patch** shows the salvo list beside the usual Sources and Destinations lists. Pick a salvo, pick one or
  more destinations (⌘-click adds one, Shift-click a run) and a source; the source goes on those destinations at the
  levels chosen in **Add: All levels**. Nothing is sent to the router. The strip below lists the salvo's routes with a
  bin on each.
- **Salvos › Spreadsheet** is the Routes sheet for a salvo. **All** shows every destination: the salvo's cells are
  filled and an empty cell means the salvo leaves that level alone. **In salvo** shows only the salvo's own rows; set
  how many with the **Destinations − N +** box (type a number or use − and +), type each row's destination, then its
  sources. Typing, paste, fill and Delete work as on the Spreadsheet: dragging **+** counts up through the numbers
  and **−** counts down, for destinations as well as sources, and **C** copies (the same Hubble feature as 1.4.1).
  Taking rows away, and deleting a salvo, offer Undo for six seconds.
- **Recall** sends every route of the salvo at once, as one Take (or a few, past one Take's 256 routes or 4,096
  crosspoints). Each route says which source it replaces, so a route that changed meanwhile is read again and sent
  once more rather than overwritten blind.
- The list shows **On router** while the router has every route of a salvo, or how many of its destinations match.

On the Button Matrix, **Recall Salvo** is a grouped action like Select SRC: pick it per routing group, and pick the
salvo by name in SRC / DST (a typed name works too). With the Button Matrix's Automatic Take on, the key recalls at
once. With it off, the key holds the salvo in its group and that group's Take recalls it; picking a source or
destination in the group drops the held salvo, and Group On/Off stops salvo keys like the others. The key lights in
its Feedback Color while the router has every route of the salvo, and shows the held amber while waiting for Take.

The page and the Router page's sidebar windows (Open in its own window › Patch, Spreadsheet, Salvos) follow salvos
changed in any other window at once. Only Ross keeps salvos; AJA KUMO and Evertz Quartz recall the salvos stored in
the router itself.

## Sources and destinations to load

The module reads the router's source and destination lists whole, one request each, so it knows how many the router
has, virtual ones included, and never loads more than that. Each connection sizes itself from its own router.

- **Blank, shown as `Max`,** loads the whole router. A new connection starts this way. From version **1.4.0** the
  settings draw the largest size, 65536, as an empty box reading Max, which needs a Hubble with host feature
  `module-number-blank-v1` (2.4.0 beta 7); a Hubble without it refuses 1.4.0 and keeps 1.3.1, where the same size shows
  as the number 65536.
- **A smaller number** loads only that many, counted from 1. The Router page then shows the router's total beside the
  range, such as `Sources 1–152 of 2998`.
- **A number above what the router has** loads the whole router.

Versions before **1.3.1** asked for each entry on its own, and an Ultrix never answers a request for an entry past its
last one, so a size above the router's stopped the connection with `Ultrix OGP value request timed out`. A large
router at its exact size stopped the same way, because thousands of single requests took longer than the request
timeout.

A connection saved by an earlier version keeps the number it was saved with, 152 unless it was changed. Clear both
fields to load the whole router. A simulated Ultrix set to Max has 152 sources and 152 destinations.

Checked read-only on December 2, 2026 against an Ultrix reporting 2998 sources, 487 destinations and 17 levels: no
size, 152, 2998, 3000, 5000 and 65536 all connected, and all but 152 loaded 2998 sources and 487 destinations. Version
1.3.0 connected at 152 and failed at 2998, 3000 and 5000. No route was sent.

## Action grouping

Action descriptors provide API `group` labels for Select Source, Select Destination,
Take, Group On/Off, Route, and Refresh Names. The labels are presentation metadata;
saved action IDs, field values, settings, and protocol behavior are unchanged.
Version 1.0.1 requires the `module-presentation-v1` host feature (Hubble 2.0.1).
The workbook and Advanced routing dropdowns read these labels from the selected
package. Later regrouping changes only this module; it needs no Hubble rebuild.

## Source ownership

- `src/index.ts` is the module entry; `src/module.ts` composes instance lifecycle and host capabilities.
- `src/manifest.ts` declares the supported actions, feedback, settings and required host features. Package identity and version live in `package.json`.
- `src/actions.ts` owns the action-ID/validator registry. `src/schema/` contains only this module's saved action and connection validators; no Hubble application schema is imported.
- Device clients own connection lifecycle and observed device state. Transport, command queues and confirmation helpers are separate where those responsibilities exist. Reusable protocols live in public `packages/`.
- `test/` covers action behavior and/or a local device simulator. The manifest/registry test prevents advertising actions without a local validator.

Existing saved IDs and completion evidence are preserved. Legacy descriptors keep Hubble's existing editors during migration; new actions can declare their own fields and handlers through the public SDK without editing host enums. Host persistence and native application access are requested through named capabilities.

## Develop

From this repository, run `pnpm --filter @hubble-module/ross-ultrix-ogp build` and `pnpm --filter @hubble-module/ross-ultrix-ogp test`.
`pnpm --filter @hubble-module/ross-ultrix-ogp package` creates the versioned `.hubble-module` artifact.
Generated `dist/module.mjs` is a distribution bundle; edit the focused TypeScript source instead.
