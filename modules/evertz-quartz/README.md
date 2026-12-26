# Evertz Quartz

Official module `hubble-evertz-quartz`, version **1.6.0**, using stable Hubble module API **1** (requires Hubble `2.4.0-beta.14` or newer with `module-page-kit-v1`).

Hubble controls Evertz routers over plain TCP using the Evertz **AN65 Quartz** protocol (CR-framed, serialized reply matching, 1-second `.#01`/`.A` keep-alives, confirmed `.UV`/`.AV` + interrogation readback) on an EQX/EQT controller or a Quartz interface configured on **MAGNUM** (not MAGNUM's separate JSON-RPC API). Inside Hubble, open the **Router** page and press **Setup tour** in the header for an interactive walkthrough of every tab, setting, and Button Matrix action.

---

## Setup guide

### Prerequisites

- **TCP Quartz interface:** Connect over a trusted production LAN to your controller's or MAGNUM's configured Quartz TCP port (allow macOS **Local Network** permission for Hubble when prompted).
- **Port selection:** Hubble defaults to legacy port `23`, which is not universal—EQX controllers frequently use ports `4000–4003`, and MAGNUM uses the port configured on its Quartz interface.
- **Interface profile:** On MAGNUM, create or select a Quartz interface under **Interfaces**; addresses follow that interface's order, which can differ from physical frame crosspoints.

### Connection setup

1. Switch to the target workspace in HubDash and open **Module Connections → Add module → Evertz Quartz**.
2. Name the connection and configure its fields:

| Field                         | Default    | Range / Behavior                                                                                                                      |
| ----------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Simulated**                 | Off        | Runs an in-memory stand-in Quartz router inside Hubble with no network traffic.                                                       |
| **Host or IP address**        | —          | Required unless **Simulated** is on (`1–253` characters).                                                                             |
| **Port**                      | `23`       | `1–65535`. Match your controller or MAGNUM Quartz interface port (e.g. `23`, `4000–4003`).                                            |
| **Sources to load**           | `32`       | `1–65536`. Quartz does not report its own dimensions; set explicitly to your interface range.                                         |
| **Destinations to load**      | `32`       | `1–65536`. Set explicitly to your interface destination range.                                                                        |
| **Quartz level system**       | `16-level` | `8-level` (`V`, `A–G`), `16-level` (`V`, `A–O`), or `magnum` (`V`, `A–U`, `W–Z`).                                                     |
| **Levels**                    | `1`        | `1–26`. Active level count numbered from 1 (`1=V`, `2=A`, `3=B`, …).                                                                  |
| **Request timeout (ms)**      | `2000`     | `100–10000`. Command timeout (keep-alive loss uses `max(5000, requestTimeoutMs)`).                                                    |
| **Reconnect delay (ms)**      | `5000`     | `100–60000`. Delay before reconnecting after a dropped connection.                                                                    |
| **Refresh interval (seconds)**| `60`       | `0–3600`. Periodic route reconciliation (`0` disables timer while keeping live updates & 1 s keep-alives; otherwise at least `10` s). |

3. Save and connect. Hubble sends `.#01\r` every second until `.A\r` acknowledges a live Quartz endpoint, then interrogates all configured destinations and levels. Connection edits on the Router page's **Settings** tab are staged behind **Save and reconnect** (with Undo while the page stays open).

### Routing groups, Automatic Take, and live key text

Configure routing groups and Button Matrix behavior in **Module Connections → Settings** or on the Router page's **Settings** tab (both edit the same workspace document and save immediately):

- **Routing groups:** Up to **64** named lanes (e.g. `Program`, `Preview`, `Aux`), each with its own selected destination, staged source, levels, local On/Off state, and **per-group Automatic Take** switch (defaults **On** for new connections; independent from the Router page's own Automatic Take switch, which starts **Off**).
- **Live key text:** Set a button's **Text Line 1** or **Text Line 2** to `=` its row's **SRC / DST** cell (for example, `=K5`) to display the router label once loaded (or selected destination on a switch). Turn **Number with the name on keys** on to prepend the address (e.g. `6 CAM 1`).

### Button Matrix actions, levels, and feedback

Add an Evertz Quartz column in **Button Matrix → + Action**. New columns start collapsed to **SRC / DST**, **Action**, and **Enabled**; expand to edit **Levels**, **Direct SRC**, **Direct DST**, **Feedback**, and **Feedback Color**. Leave **Levels** blank to route all configured levels, or enter comma-separated numbers and inclusive ranges such as `1,2` or `1-4` (`1=V`, `2=A`, `3=B`, …).

| Action                     | Scope  | Fields used                                | Behavior                                                                                                                         |
| -------------------------- | ------ | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Select SRC — _group_**   | Group  | **SRC / DST**, optional **Levels**         | Selects one source. Routes immediately when the group's Automatic Take is on and a destination is selected; otherwise stages.    |
| **Select DST — _group_**   | Group  | **SRC / DST**                              | Selects one destination or an ordered cycle of **2–5** unique destinations (Press wraps; Rotate Left/Right stop; Wrap wraps).    |
| **Take — _group_**         | Group  | Optional **Levels**                        | Routes the group's staged source/destination or held Hubble salvo on the specified levels.                                       |
| **Group On/Off — _group_** | Group  | None                                       | Toggles persisted local On/Off state without sending a router command (works while disabled; Off clears staged selections).      |
| **Recall Salvo — _group_** | Group  | **SRC / DST** (salvo name)                 | Recalls a Hubble salvo saved on the **Salvos** tab (immediate with Automatic Take On; held in amber until Take when Off).        |
| **Direct Route**           | Module | **Direct SRC**, **Direct DST**, **Levels** | Sends an immediate route bypassing groups, Group On/Off, and Automatic Take.                                                     |
| **Lock Destination**       | Module | **SRC / DST** (destination number)         | Locks the destination across levels (`.BL`).                                                                                     |
| **Unlock Destination**     | Module | **SRC / DST** (destination number)         | Unlocks the destination across levels (`.BU`).                                                                                   |
| **Recall Router Salvo**    | Module | **SRC / DST** (slot `1–32`)                | Recalls an AN65 system salvo (`1–32`) on the controller; Hubble refreshes routes after acknowledgement.                          |
| **Refresh Router Names**   | Module | None                                       | Explicitly fetches source and destination labels (`.RS`/`.RD`); unsupported controllers keep numeric names.                      |

- **Feedback & tally states:** Starts **On** (`#37A65B` green) per action; active tally lights only on confirmed `.UV`/`.AV` + interrogation readback across all applicable levels. Staged picks and held Hubble salvos light amber. **Select DST** cycles use `#FF0000`, `#0000FF`, `#FFFF00`, `#00FF00`, `#FF7600`. **Group On/Off** accepts a single On color or an `Off | On` pair (`#334155 | #37A65B`).
- **Disconnects & peer exchange:** Disconnects clear confirmed state and never replay interrupted commands. Publishes `router` v1 and `routes` v1 so peer modules such as **TSL Tally** confirm routes automatically.

### Router page tabs

- **Routes (`Destinations` and `Matrix`):** Patch crosspoints on ticked **Levels to change** in **Matrix** (plain drag, **Option (`⌥`)-drag** diagonal 1:1 routing with 4-way X arrows, **Shift-click** range press, **Shift-drag** select, **Fed only** with source arming, **Clear staged**, **Take**, **More ⋯ → Refresh selected destinations**; destination lock status appears as `Locked` or `Owned` with panel address—`Owned` does not necessarily mean Hubble). In the docked **Levels to change** panel, tick **All levels**, drag-paint across levels, **Shift-click** to solo/invert, and use **View routes** (`Levels to change`, `All levels`, or one level) alongside the crosspoint mark legend (`●`/`◐`/amber/hollow ring). In **Destinations**, edit **All** or per-level cells, fold the **Sources** lane with **Columns** (`Show when folded`), drag `+`/`−`/`C` fill handles, zoom per sheet, or open views standalone from the sidebar.
- **Salvos:** Press **New salvo** to build workspace salvos (`router-salvos` document) in **Destinations** (`All | In salvo`, `Destinations − N +`) or **Matrix** (including **Option-drag** diagonal), capture live routes with **Set from on air**, **Duplicate**/**Delete** (with Undo), recall **Quartz salvos 1–32**, and optionally store a Hubble salvo in Quartz's own salvo memory (`1–32`, AN65 §3.11) on demand using **Also on router** in the footer.
- **Names & Levels:** Displays controller source/destination names **read-only** (Quartz names start numeric until **Refresh names**, and router-side renaming stays disabled until verified on hardware) alongside an editable workspace-local **Levels** sheet (`router-level-names` document, **Name** and **Short**, saved immediately as you type).
- **Settings:** Stages connection settings (**Quartz level system**, **Levels**, **Refresh interval**, host/port/sizing/timeouts) behind **Save and reconnect** / **Discard changes** (with Undo) and edits **Automatic Take on this page**, **Number with the name on keys**, **Button Matrix groups** (**Add group**), and per-group **Automatic Take** immediately.

### Troubleshooting

- **Stuck Connecting / no `.A` reply:** Verify the Quartz interface IP and TCP port (`23` is legacy; EQX frequently uses `4000–4003`, MAGNUM uses its configured Quartz interface port) and macOS **Local Network** permission.
- **Only numeric names shown:** Labels are fetched on demand; press **Refresh names** in the header (minimal controllers without `.RS`/`.RD` stay numeric).
- **Level mismatch or `.E` command error:** Verify **Quartz level system** (`8-level`, `16-level`, or `magnum`) and **Levels** count match your controller/MAGNUM profile.
- **Names tab says renaming is unavailable:** Quartz router-side renaming is read-only by design until verified on hardware; workspace-local **Levels** names remain editable.
- **Route blocked by lock:** Check lock tags in Matrix (`Locked` / `Owned` with panel address) or run **Unlock Destination** where permitted.

---

## Version history

- **1.6.0:** Added the Cyanview-style in-module **Setup tour** (header button launch) with live milestone checkmarks, live workspace name hydration in the inert Button Matrix stage, auto-unfolding of the docked **Levels to change** panel, and full walkthrough coverage of AN65 Quartz TCP (`23` / EQX `4000–4003` / MAGNUM), `.#01`/`.A` keep-alives, explicit sizing, **Quartz level system** (`8-level`/`16-level`/`magnum`) & **Refresh interval**, **Button Matrix groups** & per-group Automatic Take, live key text, Matrix gestures (**Option (`⌥`)-drag** diagonal 1:1, **Shift-click** range press, **Fed only**) + lock tags, Hubble salvos (**New salvo**, **Set from on air**, **All | In salvo**, **Destinations − N +**) + **Quartz salvos 1–32** + **Also on router**, read-only `Names` + editable `Levels`, all 10 Button Matrix actions & feedback, troubleshooting, and a live **Press a key** verification stop.
- **1.5.0:** Redesigned page-kit Router page (`module-page-kit-v1`, Hubble `2.4.0-beta.14+`) with **Routes | Salvos | Names | Settings**, **Destinations** and **Matrix** views, lock tags, Hubble workspace salvos (**Recall Salvo**) alongside **Quartz salvos 1–32** (**Recall Router Salvo**) and **Also on router**, read-only **Names** + editable workspace **Levels**, **Settings** staged behind **Save and reconnect** with Undo, per-group Automatic Take, and per-sheet zoom.
- **1.4.0:** New router columns start collapsed to **SRC / DST**, **Action**, and **Enabled** (`module-matrix-collapsed-fields-v1`).
- **1.3.0:** Live key text (`=K5`) and **Number with the name on keys** (`module-matrix-cell-text-v1`).
- **1.2.0 – 1.2.3:** Multi-window live Router page (`1.2.0`), `+`/`−`/`C` series fill (`1.2.1`), `routes` v1 peer exchange (`1.2.2`), full-height page layout (`1.2.3`).

## Source ownership

- `src/index.ts` is the module entry; `src/module.ts` composes instance lifecycle and host capabilities.
- `src/manifest.ts` declares the supported actions, feedback, settings and required host features. Package identity and version live in `package.json`.
- `src/actions.ts` owns the action-ID/validator registry. `src/schema/` contains only this module's saved action and connection validators; no Hubble application schema is imported.
- `src/setup-guide.ts` owns the Evertz Quartz in-module Setup tour steps, stops, Button Matrix examples, and troubleshooting checklist (rendered by `packages/router-runtime/src/frontend/RouterSetupTour.tsx`).
- Device clients own connection lifecycle and observed device state. `test/` covers actions, protocol, locks, salvos, simulator, and setup guide.

## Develop

From this repository, run `pnpm --filter @hubble-module/evertz-quartz build` and `pnpm --filter @hubble-module/evertz-quartz test`.
`pnpm --filter @hubble-module/evertz-quartz package` creates the versioned `.hubble-module` artifact.
Generated `dist/module.mjs` is a distribution bundle; edit the focused TypeScript source instead.
