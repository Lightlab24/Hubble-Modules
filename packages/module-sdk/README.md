# Hubble module SDK

Public author contracts and reusable authoring/conformance helpers. This package
does not contain Hubble's runtime supervisor, catalog watcher, inventory or app UI.
Use `@hubble/module-sdk/authoring` for manifest composition and action registry;
use `@hubble/module-sdk/testing` with module-owned fake transports. SDK package
versions are independent of API 1 and independently released module versions.

See the developer kit guide and `skills/hubble-module-author` in Hubble-Modules.

Version 1.1.0 adds `ModulePageSchema`, `ModulePageTableSchema`,
`ModuleTableRowsSchema` and `validateModuleSettings`. See `docs/sidebar-pages.md`
and `examples/sidebar-page` in Hubble-Modules. Hosts advertise `module-pages-v1`;
API version remains 1.

The 1.2.0 candidate adds rich field descriptors, contextual paged choices, pure
saved-action migrations, and typed host-service clients. Require
`module-fields-v2`, `module-choices-v2`, `module-saved-actions-v1`, and
`host-service-registry-v1` for the contracts your module uses. The older
`host-services-v1` feature only promises the frozen requestHost aliases.
See `docs/independence-api.md` and `examples/independent-api` for the bounded
contracts and an inert example. These candidate artifacts are not published yet.

`@hubble/module-sdk/page-kit` is the page kit (`module-page-kit-v1`, Hubble
2.4.0-beta.14): `attachPage`, the overlay mounts, their option types and
`PAGE_KIT_MARKS`. Its marks, mounts and contract files are copied from Hubble's
kit manifests by `scripts/sync-page-kit.mjs`; do not edit `src/page-kit-marks.ts`
or `src/page-kit-contracts/` by hand. See `skills/hubble-module-author/references/page-kit.md`.
The spreadsheet types in `src/spreadsheet-controls.ts` extend those contracts (the sheet's text
size, `editCell` and `editing`, `onEditStart` and `onEditEnd`, the toolbar's `sheet`, a
multi-choice cell's `closeAfterPick`); the sync script and `test/page-kit-sheet-contract.test.ts`
fail when they stop doing so. Members that are not in a contract, such as the viewport's `sheet`,
`zoomControl`, `zoomTo`, `zoomBy` and `reset`, are copied by hand from Hubble's
`module-spreadsheet/contract.ts`: compare that file whenever the sync runs.
