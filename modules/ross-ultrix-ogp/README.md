# Ross Ultrix OGP

Official module `hubble-ross-ultrix-ogp`, version **1.4.2**, using stable Hubble module API **1**.
Ross Ultrix OGP JSON subscriptions and confirmed crosspoints.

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
