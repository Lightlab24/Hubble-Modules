# CyanView Studio

Official module `hubble-cyanview-studio`, version **1.2.1**, using stable Hubble module API **1**.
Controls CyanView Studio over its HTTP API: opens a feed, applies a Power Grade or an FX preset,
turns a node on or off, selects a node, sets the LUT fade and locks the control panels.

## Actions

Every action is a choice in the Action cell of the module's Button Matrix lane.

| Action                | Cells it uses                         | Studio request                             |
| --------------------- | ------------------------------------- | ------------------------------------------ |
| Select feed number    | Feed number                           | `POST /api/control/feed`                   |
| Select feed ID        | Feed ID                               | `POST /api/control/feed`                   |
| Select camera ID      | Camera ID                             | `POST /api/control/feed`                   |
| Apply Power Grade     | Feed, Power Grade                     | `PUT /api/v1/feeds/{feed}/power-grade`     |
| Apply FX preset       | Feed, FX Preset                       | `PUT /api/v1/feeds/{feed}/fx-preset`       |
| Turn node on or off   | Feed, Node, State                     | `PUT /api/v1/feeds/{feed}/nodes/{node}`    |
| Select node           | Feed, Node                            | `PUT /api/v1/feeds/{feed}/selected-node`   |
| Set LUT fade          | State, Fade Duration (ms), Fade Steps | `PUT /api/v1/fade`                         |
| Lock or unlock panels | State                                 | `PUT /api/v1/panel-lock`, or its `/toggle` |

- **Feed** is the feed's number in Studio's list, `id:` and a feed id (`id:42`), or `camera:`
  and a camera ID (`camera:cam1`). Leave it empty for the feed open in Studio when the key is
  pressed: the module reads which one that is (`GET /api/v1/state`) and sends the command to it
  by its id, about 3 ms more per press. The Node list then shows that feed's nodes. **Power Grade**, **FX Preset** and **Node** take a name or a
  number, and a node also takes `id:` and its id. Studio decides what a text names. Use node
  names on buttons: a Power Grade replaces the nodes and their ids.
- The Feed, Power Grade, FX Preset and Node cells list what the open Studio project holds. The
  module reads Studio each time a list opens. Studio answers in a few milliseconds, inside the
  time Hubble takes to draw the list, so it is drawn once and current. Typing reuses a read from
  the last 250 ms. If Studio takes longer than 50 ms, or stops answering, the list opens with the
  last one read and the read goes on; Hubble asks an open list again every few seconds and
  redraws it only if it changed. The module also reads every list when Studio comes online and
  half a second after a Power Grade. None of this sends a command.
- **State** is On, Off or Toggle. Studio has no toggle for a node or the fade, so Toggle reads the
  current state and sends the opposite. For the fade, Don't change leaves it on or off and sends
  only the duration and steps that are filled in.
- Studio answers a feed command once it has passed it to the studio window. It does not confirm
  the result, so a successful press means Studio took the command.
- A Studio whose API description does not list a command gets no request for it; the press fails
  and says to update Studio.

## Key feedback

Keys light from what Studio holds now. Each look is a trigger the operator can change per key
in its Feedback column.

| Action                | Lights                                                         |
| --------------------- | -------------------------------------------------------------- |
| Turn node on or off   | Node on (green) or Node off (red); Node selected (blue outline) |
| Select node           | Selected (green) while the node is selected                    |
| Apply Power Grade     | Applied (green) while it is the feed's last Power Grade         |
| Set LUT fade          | Fade on (green)                                                |
| Lock or unlock panels | Locked (amber)                                                 |
| Select feed …         | Open (green) while that feed is open                           |
| Apply FX preset       | Nothing: Studio does not report it                             |

A key whose node, feed or grade Studio can't find, or a Studio that isn't answering, lights
nothing. Studio's API can't say when something changes, so while any key shows it the module
reads Studio twice a second (every 2 seconds while it isn't answering): its state, the fade when
a key shows it, and the nodes of each feed a key shows a node of. It reads again 150 ms after
each of its own commands, and sends a key only when its look changes. The lane's footer says
which feed is open and when the panels are locked. Requires Hubble 2.4.0 beta 9 or later.

`test/fake-studio.ts` is a stand-in for Studio's API for tests and for trying the module with no
Studio running: `npx tsx modules/cyanview-studio/test/fake-studio.ts 4181`.

## Source ownership

- `src/index.ts` is the module entry; `src/module.ts` composes instance lifecycle and host capabilities.
- `src/manifest.ts` declares the supported actions, feedback, settings and required host features. Package identity and version live in `package.json`.
- `src/actions.ts` owns the action-ID/validator registry. `src/schema/` contains only this module's saved action and connection validators; no Hubble application schema is imported.
- Device clients own connection lifecycle and observed device state. Transport, command queues and confirmation helpers are separate where those responsibilities exist. Reusable protocols live in public `packages/`.
- `test/` covers action behavior and/or a local device simulator. The manifest/registry test prevents advertising actions without a local validator.

Existing saved IDs and completion evidence are preserved. Legacy descriptors keep Hubble's existing editors during migration; new actions can declare their own fields and handlers through the public SDK without editing host enums. Host persistence and native application access are requested through named capabilities.

## Develop

From this repository, run `pnpm --filter @hubble-module/cyanview-studio build` and `pnpm --filter @hubble-module/cyanview-studio test`.
`pnpm --filter @hubble-module/cyanview-studio package` creates the versioned `.hubble-module` artifact.
Generated `dist/module.mjs` is a distribution bundle; edit the focused TypeScript source instead.
