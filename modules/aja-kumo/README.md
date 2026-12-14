# AJA KUMO

Official module `hubble-aja-kumo`, version **1.5.0**, using stable Hubble module API **1**.
AJA KUMO HTTP, cookies, event polling and confirmed crosspoints.

From version **1.5.0** the Router page is redesigned and built from Hubble's page kit, as in Ross Ultrix OGP 1.9.0 and
Videohub and Quartz 1.5.0. Its tabs are **Routes | Salvos | Names | Settings**, and Routes and Salvos show as
**Destinations** or **Matrix**. The Matrix, where the Patch lists were, puts destinations down and sources across: a
press stages a crosspoint, and a selected range of crosspoints has one blue outline round it. **Salvos** come to the
KUMO: Hubble's salvos travel with the workspace, are built in either view, and a **Recall Salvo** key recalls one, as
on Ultrix; the router's own salvos 1 to 8 are listed by their names to recall, and their key is now called **Recall
Router Salvo**. **Names** shows Line 1 and Line 2 of each source and destination and writes changed lines to the
router. Typing on a long selection whose row has scrolled out of view opens that cell. **Settings** holds the
connection, staged behind **Save and reconnect** with Undo after, while the page stays open (the password stays in
Module Connections), and the Button Matrix's Automatic Take, now one switch for each group. Each sheet pans and zooms
with Hubble's zoom control, kept per sheet on this Mac; the Router zoom an earlier version saved sets each sheet once
and is then removed. A failed or unconfirmed route can be staged again, and a deleted routing group comes back with
Undo. That needs Hubble 2.4.0 beta 14 with host feature `module-page-kit-v1`; a Hubble without it refuses this version
and keeps the one before.

From version **1.4.5** an address that answers as a KUMO control panel, such as a KUMO CP2, is reported as one
(`192.0.2.10 is a KUMO Remote Control Panel (CP2), not a router. Enter the router's own address.`) instead of failing
on its first crosspoint read with HTTP 406. A panel holds no routes, so Hubble needs the router's own address. Reads go
four at a time again and a refused request isn't retried, as before 1.4.3: one at a time with retries slowed connecting
and never helped, because a KUMO answers 406 for a setting it doesn't have. Same Hubble needs as 1.4.0.

From version **1.4.4** a source, destination or salvo name the router refuses (HTTP 404 or 406) shows as its number,
and the router still connects and routes. Each of a name's two lines stands on its own. Same Hubble needs as 1.4.0.

From version **1.4.2** each request to the router is shaped like the ones the KUMO's own web page and the Companion
KUMO module send: `action` first in the query, an Accept that takes any reply type, and a User-Agent. A KUMO CP2
control panel's web server replies as `text/json` and answered HTTP 406 to a request that accepted only
`application/json`. An HTTP error names the step the router refused, such as
`AJA KUMO rejected the connect request (HTTP 406)`. Same Hubble needs as 1.4.0.

From version **1.4.0** a new router action column starts collapsed to **SRC / DST**, **Action** and **Enabled**, in
that order, and starts with them when expanded. Columns already in a workspace keep their own layout. That needs a
Hubble with host feature `module-matrix-collapsed-fields-v1` (2.4.0 beta 13); a Hubble without it refuses this version
and keeps the one before.

From version **1.3.0** a key whose Button Text is `=` its SRC / DST cell shows the router's name for that source or
destination, and follows it when the name changes. A destination switch shows the destination it is on. The cell still
saves the number. **Number with the name on keys**, in the module's Button Matrix settings and in the same section on
the Router page, puts the number first (`6 DIT 1`). That needs a Hubble with host feature
`module-matrix-cell-text-v1` (2.4.0 beta 11); a Hubble without it refuses this version and keeps the one before.

From version **1.2.4** the Router page fills the HubDash window, however tall it is, instead of
stopping at a fixed height. It also takes the shared Router page of Ross 1.5.0: the Routes sheet is called
**Spreadsheet**, beside **Patch** in one switch.

From version **1.2.3** the module tells other modules what is on its outputs, so one that asked
for a route can check it was made (TSL Tally's Routing tab does). Whenever a crosspoint changes it
publishes `routes` v1 as `{ ready, revision }`, a small signal and never the table, and it answers a
`routes` query for just the outputs and levels asked (at most 512) with the source the router
itself reports on each, or none. Peers that declare `routes` v1 read it with no approval step.

From version **1.2.2** dragging the **+** fill handle down the Routes sheet counts up through the source numbers (1, 2, 3…)
and **−** counts down; **C** still copies. A count past the router's first or last source leaves that cell as it was.
That needs a Hubble with host feature `module-spreadsheet-choice-series-v1` (2.4.0 beta 8); an older Hubble copies under
every handle, as before.

From version **1.2.1** an empty Sources to load or Destinations to load box reads `Max`, and a number typed above the
most the box takes is used as that most. Blank still loads every input or output the router reports. That needs a
Hubble with host feature `module-number-blank-v1` (2.4.0 beta 7); a Hubble without it refuses this version and keeps
1.2.0.

From version **1.2.0** the Router page is live in every HubDash window at once. That needs a Hubble with module windows
(host feature `module-page-windows-v1`); a Hubble without it refuses this version. Its Patch and Routes views also open
alone, each in a window of its own, from HubDash's sidebar (Open in its own window ›). Such a window has no Patch and
Routes tabs and saves neither the open view nor the zoom, so the whole page opens where it was left.

## Source ownership

- `src/index.ts` is the module entry; `src/module.ts` composes instance lifecycle and host capabilities.
- `src/manifest.ts` declares the supported actions, feedback, settings and required host features. Package identity and version live in `package.json`.
- `src/actions.ts` owns the action-ID/validator registry. `src/schema/` contains only this module's saved action and connection validators; no Hubble application schema is imported.
- Device clients own connection lifecycle and observed device state. Transport, command queues and confirmation helpers are separate where those responsibilities exist. Reusable protocols live in public `packages/`.
- `test/` covers action behavior and/or a local device simulator. The manifest/registry test prevents advertising actions without a local validator.

Existing saved IDs and completion evidence are preserved. Legacy descriptors keep Hubble's existing editors during migration; new actions can declare their own fields and handlers through the public SDK without editing host enums. Host persistence and native application access are requested through named capabilities.

## Develop

From this repository, run `pnpm --filter @hubble-module/aja-kumo build` and `pnpm --filter @hubble-module/aja-kumo test`.
`pnpm --filter @hubble-module/aja-kumo package` creates the versioned `.hubble-module` artifact.
Generated `dist/module.mjs` is a distribution bundle; edit the focused TypeScript source instead.
