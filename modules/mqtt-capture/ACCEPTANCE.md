# MQTT Capture 1.1.0 acceptance — 1 November 2026

Module-only change: no host source, SDK, shared control, executable or renderer
was changed by this task. Uses API 1 and existing `module-custom-pages-v1`
support, minimum Hubble 2.4.0-beta.14. The read-only preview is a package-owned text log,
with no spreadsheet declaration or recreation of Matrix editing controls.

## Exact artifacts

- Module archive SHA-256: `4907e67b85bebded67307b4b0342e5f4e72daa44033723016d7c82ad15dd496f`.
- Public exported kit: 1.7.0-dev.4; SDK 1.7.0; module tools 1.5.0; API 1.
- Canonical author skill SHA-256: `00ae148dabc29894ea14bd3d9c259ce5fc23c42ad9caa6944e3c977292c7910a`.
- Hubble 2.0.15 at hot-load SHA-256: `58e7cb662cec769528de6ad9f02559c60e10c177d68d3b0760561ab14b8e3c09`.
- HubDash at hot-load SHA-256: `2d53c76eecfa38702ddde7797731d100e556b9cf9a46ee609689233eea49f2b2`.

Host digests cover sorted relative paths and file content hashes plus symlink
paths/targets. Complete app bundles matched before/after the module hot load.
Host/agent PIDs and all unrelated module generations and selections stayed
unchanged during the update. No Hubble2 operation was performed.

## Acceptance inventory

| Area                           | Evidence                                                                                                                                                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Protocol/export/lifecycle      | Four existing loopback tests pass: retained/live/binary traffic, markers, exact chunked export, interrupted/refused connections, limits, cancellation and stopped restoration                                                    |
| Clear                          | Two new loopback tests pass: reject during capture; clear counters, timestamps, marker/export cache and preview; stay empty after restart; preserve older files; start again; retain evidence and allow retry on storage failure |
| Declaration                    | New contract test passes: package frontend, no table section, clear command gated by `canClear`                                                                                                                                  |
| Build                          | Focused typecheck passes; public exported kit build, validation, pack and inspection pass                                                                                                                                        |
| Built frontend                 | Sandboxed Chromium check passes: public MessageChannel, empty/populated/cleared states, newest-first fields, literal HTML payloads, no toolbar buttons, unchanged DOM on identical feedback, reload                              |
| Main-app UI                    | Clear transcript enabled and actual package log populated after hot load; spreadsheet toolbar/workbook controls absent                                                                                                           |
| Independent update             | Only MQTT Capture 1.0.0 → 1.1.0 selected through the public service API; host bytes unchanged at this checkpoint                                                                                                                 |
| Persistence/transfer           | No new workspace fields or persistent layout; diagnostic transcript remains explicitly local, with Copy/Export transfer                                                                                                          |
| Grid editing/fill/native menus | Not applicable to this read-only log; no editable table feature changed                                                                                                                                                          |
| Device acceptance              | Not exercised; test brokers use loopback only; agent issued no live capture or device command                                                                                                                                    |

Seven focused Vitest tests passed using Node 22.22.2. The kit test wrapper's pnpm
dependency verification aborted on the shared dependency link without a TTY, so
the same focused suite was run directly. No dependency installation or host build
was performed. Browser qualification script and screenshot are in this checkout's
`artifacts/`, alongside the immutable archive.

The selected 1.0.0 package, selection and capture files were backed up under
`~/Library/Application Support/Hubble App Backups/2026-11-01_mqtt-capture-before-1.1.0`
before activation. The existing 1,571-message transcript restored in the new UI.
The agent did not invoke Clear on the live instance. A later service read observed
Ready/zero messages and an empty current file; older capture files still matched
the backup. The preceding UI and service state plus the new clear implementation
are consistent with an external Clear action; its caller was not established.

## Concurrent external host replacement

After successful module hot-load and byte comparison, a later check observed the
host/agent PIDs change and installed app digests change. This task did not install,
restart or modify either host app. The user was informed. A subsequent main-service
read verified MQTT Capture 1.1.0 remained selected and running without error after
that external restart, with the cleared transcript still empty. The later host
artifact is a separate qualification boundary from the unchanged-byte hot-load
proof above.
