# Hubble module developer kit

Everything needed to build a Hubble module is in this folder: the tools, the SDK,
working examples, and a skill that teaches Claude or Codex Hubble's module rules. You
need Node.js 22 or newer and a Mac with Hubble. You do not need Hubble's source code.

## Let Claude or Codex build it

Run one of these from this folder, with the address HubDash shows for your Hubble:

```sh
node ./module-tool.mjs connect claude --url http://127.0.0.1:42838
node ./module-tool.mjs connect codex --url http://127.0.0.1:42838
```

That gives Claude Code, or the Codex app, CLI and IDE extension, the kit's connector and
the module-author skill. Start a new session there and say what you want: "Build a
Hubble module for my ACME switcher. Here is its control protocol." The agent reads the
rules, writes the module, checks it, loads it into your Hubble, loads it again after
each change, and fills in the form that sends it to the Hubble team when you say so.

`node ./module-tool.mjs connect` with no name prints the one line to add in Claude
Desktop, Cursor or any other tool that takes an MCP server.

## Or do it yourself

New to Hubble modules? Read [Build a Hubble module: start here](getting-started.md).
The short version, run from this folder:

```sh
node ./module-tool.mjs create ../my-device my-device
node ./module-tool.mjs build ../my-device
node ./module-tool.mjs test ../my-device
node ./module-tool.mjs validate ../my-device
node ./module-tool.mjs load ../my-device --url http://127.0.0.1:42838
node ./module-tool.mjs submit ../my-device --open
```

- `load` builds the module and runs it in that Hubble. Run it again after each change.
  A module with no device connection is added to the open workspace by itself. A device
  module is put in Hubble's list, and you add it once from **Module Connections** >
  **Add module** to give it its settings; after that `load` reloads it.
- `submit` checks and packs the module, opens the GitHub submission form already
  filled in, and shows the file to drag into it. Nothing is posted until you press
  Submit.
- `pack` writes a `.hubble-module` file to hand to someone, who imports it from
  **Add module** > **Import a module file**. `inspect <file>` reads one without running
  any of its code.
- `node ./module-tool.mjs help` lists every command.

## What is in the kit

| Path                           | What it is                                                              |
| ------------------------------ | ----------------------------------------------------------------------- |
| `module-tool.mjs`              | Create, build, test, validate, load, submit, connect, pack and report   |
| `mcp-server.mjs`               | The connector Claude, Codex and other AI tools start                    |
| `service-client.mjs`           | Talk to a running Hubble: describe it, import, link and reload a build  |
| `kit.json`                     | The kit, SDK and tools versions                                         |
| `sdk/`                         | The SDK's source and types, to read and to point an editor at           |
| `templates/`                   | The starter that `create` copies                                        |
| `examples/`                    | Working modules, one per feature. Copy from them freely                 |
| `skills/hubble-module-author/` | The author skill: the full rules, one reference per subject             |
| `docs/`                        | These guides                                                            |

## Choose the simplest thing that works

A module needs no page at all. Add only what the operator needs, in this order:

1. **Settings, actions and feedback.** Every module has these. The starter is one.
   Operators add it in Module Connections and put its actions on buttons.
2. **Its own Button Matrix columns**, when its actions need typed cells, choices from
   the device and live feedback colours.
3. **A page Hubble draws**, for a settings form, an editable table, live status or
   command buttons. No HTML or browser code.
4. **A page the module draws**, only for what the first three cannot show. It uses
   Hubble's layout, look and shared controls, so it still feels like part of the app.

| You want                                         | Read, under `skills/hubble-module-author/references/` | Copy from `examples/`                  |
| ------------------------------------------------ | ------------------------------------------------------ | -------------------------------------- |
| Settings, actions, feedback and lifecycle        | `contract.md`                                          | the starter from `create`              |
| Button Matrix columns and feedback               | `matrix.md`                                            | `matrix-feedback`, `matrix-row-fields` |
| A settings form, table, status or command page   | `declared-pages.md`                                    | `sidebar-page`                         |
| A full spreadsheet Hubble draws                  | `native-workbooks.md`                                  | `native-workbook`                      |
| A page of your own in Hubble's layout            | `page-layout.md`, `custom-pages.md`, `theme.md`        | `module-page`, `full-page`             |
| The pieces of a page Hubble draws: the page kit  | `page-kit.md` and the `page-kit-*.md` beside it        |                                        |
| Switches, steppers, pickers, toasts and confirms | `controls.md`, `sliders.md`                            | `custom-controls`, `custom-slider`     |
| The Button Matrix's grid controls in your page   | `spreadsheet-controls.md`                              | `custom-spreadsheet`                   |
| A dialog that asks for a number, or an alert     | `prompts-and-alerts.md`                                |                                        |
| Saved data that travels with the workspace       | `documents.md`, `datasets.md`                          | `prepared-document`, `custom-canvas`   |
| A module with no device, one per workspace       | `workspace-instances.md`                               | `full-page`                            |
| A Node or native helper process                  | `helpers.md`                                           | `custom-canvas`                        |
| Keyboard shortcuts and application menus         | `native-controls.md`                                   | `native-controls`, `native-menu`       |
| Working with another module                      | `peers.md`                                             | `exchange-provider`, `exchange-consumer` |
| What a feature name means and which Hubble has it | `host-features.md`                                    |                                        |

## Rules that always hold

- **Use what Hubble supplies.** A page takes its colours and sizes from Hubble by name
  and mounts Hubble's controls. It never draws its own switch, dropdown, toast or
  confirmation. `validate` warns when it does.
- **Keep saved IDs.** Operators' buttons refer to action, feedback, setting, field and
  choice IDs. Keep them and their meaning from one version to the next, or migrate them.
- **Send nothing by yourself.** A module talks to its device when an operator runs an
  action, never because it started or reconnected.
- **Say what really happened.** An action reports what the device confirmed, times out,
  and is never sent a second time when the result is unknown.
- **An error never moves the page.** Show it as a toast or on the cell that is wrong.
- **Test on a simulator.** No test needs real equipment, a login or the network.
- **Name the Hubble you need.** List the host features the module uses and the minimum
  Hubble version. `host-features.md` in the skill has every name.

## Your project

The portable CLI includes its compiler runtime. For editor types and extra project
dependencies, install the project's declared packages. Keep editable code in `src/`;
generated `dist/` contains the runtime manifest and bundled entry. Build executes
author source; validate, pack and inspect do not. Legacy root-manifest JavaScript
projects remain supported without a compile step. A large generated bundle is normal;
do not edit it or duplicate source declarations in it.

`package.json` owns ID, display name and independent version. `src/manifest.ts`
composes settings, actions and feedback descriptors. `src/index.ts` assembles the
lifecycle implemented in `instance.ts`; add focused protocol, transport and state
files as needed. Use `createActionRegistry` to reject missing/extra handlers and
incorrect completion evidence. Shared protocol libraries may depend on public
contracts, never private app files or another module's internals.

Declare the minimum full Hubble version and required host features. API 1 remains
supported by newer compatible hosts; new modules need not work on older apps.
Unknown future module APIs remain visible but unavailable. Stable saved action,
feedback, field and choice IDs are contracts: retain handlers and meaning across
releases. `migrateConfig` changes settings only, with no hardware or host-service
calls. It does not migrate workbook action fields or feedback rules.

Test with the public harness and module-owned simulators: independent instances,
startup/reconnect without control writes, cancellation reaching transport, no
uncertain-command replay, partial-start and repeated-dispose cleanup, unavailable
stale feedback, accurate completion evidence and secret-free diagnostics/errors.
Keep non-default previous-version fixtures and test settings migration/rollback.
Package only declared runtime files, preserving dependency license notices.

For an installed toolchain, run `pnpm install` in the generated project: its SDK
and tools dependencies use immutable GitHub release tarball URLs. The standalone
kit commands above require no npm installation. Optional typed shared host-service
data contracts are published as `@hubble/module-contracts` at the
`contracts-v1.0.0/hubble-module-contracts-1.0.0.tgz` GitHub release asset. Import only
the public contract your module uses and declare its corresponding host feature
and permission; do not depend on the host compatibility aggregate package.

To edit one official module outside the monorepo, run
`node scripts/export-module-project.mjs <module-directory> <new-project-directory>`
from a qualified public checkout. It exports source/tests with exact public GitHub
dependency URLs and its own compiler/test configuration. Run `pnpm install`, then
`pnpm build`, `pnpm test`, and `pnpm typecheck` in that project. Choose your own
module ID/version before publishing a separate fork. Shared package tarballs expose
compiled JavaScript and declarations; no workspace paths remain in their dependencies.

## A running Hubble

Use `node ./service-client.mjs --url http://127.0.0.1:42838 describe` for Hubble's
default browser/service API, or use the saved browser port. An isolated Hubble2
development service normally uses port 42841. The client requires `--url`; it never selects either product implicitly. Import/download never selects a version. Link a built source
project and explicitly reload to test it; automatic updates, when enabled, apply
only at the next service startup. Device commands require an authorized test target.
Workers provide failure isolation, not an operating-system sandbox.

`load` does the linking and reloading for you. By hand, a module's **Advanced** tab in
Module Connections links a project folder, and **Reload module** loads its current
build.

The author skill in `skills/hubble-module-author/` documents the complete workflow.
Publishing is a separate reviewed release operation, never a side effect of build.

Read [Hubble and module ownership](../skills/hubble-module-author/references/ownership.md)
before extracting an integration or claiming independent updates. Shared controls
and platform services belong to Hubble; integration declarations and behavior belong
to the package. An external worker alone does not establish UI independence.

## Getting help and reporting a problem

Run this from the kit folder and paste what it prints into the report:

```sh
node ./module-tool.mjs report ./my-device --url http://127.0.0.1:42838
```

It lists the kit, SDK and tools versions, Node, the operating system, your module's ID,
version, required features and warnings, and whether the Hubble at that address has
every feature the module requires. It holds no settings, addresses or workspace data.
Leave `--url` off when no Hubble is running.

Then [open an issue](https://github.com/Lightlab24/Hubble-Modules/issues/new/choose)
and pick the form that fits:

- **Developer kit or API problem**: a kit command fails or misleads, the SDK rejects
  something the guide allows, or Hubble runs a valid module wrongly.
- **API request**: your module needs something the API has no way to do yet.
- **Guide, example or skill problem**: something here is wrong, missing or unclear.
- **Module problem**: a module that is already in Hubble does the wrong thing.
- **Module submission**: send your module in for testing and review.

## Versions

Developer kit, SDK, tools, module API and each module have their own version numbers.
A newer kit does not change what an installed Hubble can do: a module names the host
features it needs, and each Hubble advertises the ones it has. [Kit history](kit-history.md)
lists what each kit added.
