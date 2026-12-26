# Blackmagic Videohub

Official module `hubble-blackmagic-videohub`, version **1.6.0**, using stable Hubble module API **1** (requires Hubble `2.4.0-beta.14` or newer with `module-page-kit-v1`).

Hubble controls Blackmagic Videohub routers over plain TCP using the Videohub Ethernet protocol (default port `9990`) with confirmed crosspoint readback, input/output label editing, output lock awareness, and Hubble workspace salvos. Inside Hubble, open the **Router** page and press **Setup tour** in the header for an interactive walkthrough of every tab, setting, and Button Matrix action.

---

## Setup guide

### Prerequisites

- **Videohub Ethernet (TCP port `9990`):** Plain TCP without TLS or authentication. Connect only across a trusted production LAN or management network, and allow macOS **Local Network** permission for Hubble when prompted.
- **Plane scope:** Controls ordinary video inputs routed to ordinary video outputs (one implicit **Video** plane, no Levels control). Monitoring, RS-422, and frame-buffer/processing planes are outside scope.

### Connection setup

1. Switch to the target workspace in HubDash and open **Module Connections → Add module → Blackmagic Videohub**.
2. Name the connection and configure its fields:

| Field                    | Default | Range / Behavior                                                                                                                      |
| ------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Simulated**            | Off     | Runs an in-memory stand-in Videohub inside Hubble with no network traffic.                                                            |
| **Host or IP address**   | —       | Required unless **Simulated** is on (`1–253` characters).                                                                             |
| **Port**                 | `9990`  | `1–65535`. Videohub Ethernet TCP port.                                                                                                |
| **Sources to load**      | `Max`   | Blank (`Max`) uses every hardware-reported input; optional local cap `1–65536`. Effective range is `min(detected, cap)`.              |
| **Destinations to load** | `Max`   | Blank (`Max`) uses every hardware-reported output; optional local cap `1–65536`. Effective range is `min(detected, cap)`.             |
| **Request timeout (ms)** | `1000`  | `100–10000`. Timeout for Videohub commands.                                                                                           |
| **Reconnect delay (ms)** | `2000`  | `100–60000`. Delay before reconnecting after a dropped connection.                                                                    |

3. Save and connect. Hardware-reported dimensions are authoritative; if a cap exceeds the router's actual size, Hubble uses the detected dimensions and displays a non-blocking warning. Connection edits on the Router page's **Settings** tab are staged behind **Save and reconnect** (with Undo while the page stays open).

### Routing groups, Automatic Take, and live key text

Configure routing groups and Button Matrix behavior in **Module Connections → Settings** or on the Router page's **Settings** tab (both edit the same workspace document and save immediately):

- **Routing groups:** Up to **64** named lanes (e.g. `Program`, `Preview`, `Aux`), each with its own selected destination, staged source, local On/Off state, and **per-group Automatic Take** switch (defaults **On** for new connections; independent from the Router page's own Automatic Take switch, which starts **Off**).
- **Live key text:** Set a button's **Text Line 1** or **Text Line 2** to `=` its row's **SRC / DST** cell (for example, `=K5`) to display the live Videohub input/output label (or selected destination on a switch). Turn **Number with the name on keys** on to prepend the one-based port number (e.g. `6 CAM 1`).

### Button Matrix actions and feedback

Add a Blackmagic Videohub column in **Button Matrix → + Action**. New columns start collapsed to **SRC / DST**, **Action**, and **Enabled**; expand to edit **Direct SRC**, **Direct DST**, **Feedback**, and **Feedback Color**. Addresses are one-based (`1` maps to Videohub protocol index `0`).

| Action                     | Scope  | Fields used                    | Behavior                                                                                                                         |
| -------------------------- | ------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **Select SRC — _group_**   | Group  | **SRC / DST**                  | Selects one input. Routes immediately when the group's Automatic Take is on and a destination is selected; otherwise stages.     |
| **Select DST — _group_**   | Group  | **SRC / DST**                  | Selects one output or an ordered cycle of **2–5** unique outputs (Press wraps; Rotate Left/Right stop; Wrap wraps).              |
| **Take — _group_**         | Group  | None                           | Routes the group's staged input/output or held salvo.                                                                            |
| **Group On/Off — _group_** | Group  | None                           | Toggles persisted local On/Off state without sending a router command (works while disabled; Off clears staged selections).      |
| **Recall Salvo — _group_** | Group  | **SRC / DST** (salvo name)     | Recalls a Hubble salvo saved on the **Salvos** tab (immediate with Automatic Take On; held in amber until Take when Off).        |
| **Direct Route**           | Module | **Direct SRC**, **Direct DST** | Sends an immediate route bypassing groups, Group On/Off, and Automatic Take.                                                     |
| **Refresh Router Names**   | Module | None                           | Reloads input and output labels from the Videohub without changing dimensions or staged state.                                   |

- **Feedback & tally states:** Starts **On** (`#37A65B` green) per action; active tally lights only on confirmed Videohub readback (including external changes). Staged picks and held salvos light amber. **Select DST** cycles use `#FF0000`, `#0000FF`, `#FFFF00`, `#00FF00`, `#FF7600`. **Group On/Off** accepts a single On color or an `Off | On` pair (`#334155 | #37A65B`).
- **Locks & disconnects:** Hubble reads `VIDEO OUTPUT LOCKS` and blocks writes to outputs locked by another client (lock mutation is not supported). Disconnects clear confirmed route/tally state, fail queued/in-flight writes, and never replay interrupted commands.
- **Peer exchange:** Publishes `router` v1 and `routes` v1 so peer modules such as **TSL Tally** confirm routes automatically.

### Router page tabs

- **Routes (`Destinations` and `Matrix`):** Patch crosspoints in **Matrix** (plain drag, **Option (`⌥`)-drag** diagonal 1:1 routing with 4-way X arrows, **Shift-click** range press, **Shift-drag** select, **Fed only** with source arming, **Clear staged**, **Take**, **More ⋯ → Refresh selected destinations**) or edit outputs in **Destinations** (`+`/`−`/`C` fill handles, per-sheet Hubble zoom, failed-routes tray, right-click **Router** in the sidebar to open views standalone).
- **Salvos:** Press **New salvo** to build workspace salvos (`router-salvos` document) in **Destinations** (`All | In salvo`, `Destinations − N +`) or **Matrix** (including **Option-drag** diagonal) without touching the live router, use **Set from on air** in the footer, or **Duplicate**/**Delete** (with Undo). Locked outputs are skipped on **Recall**.
- **Names:** Displays input and output **Name** labels side by side (up to **128 characters**). Typed edits stay amber until **Rename on router** (**Clear changes** discards them; **Refresh names** reloads labels).
- **Settings:** Stages connection settings behind **Save and reconnect** / **Discard changes** (with Undo) and edits **Automatic Take on this page**, **Number with the name on keys**, **Button Matrix groups** (**Add group**), and per-group **Automatic Take** immediately.

### Troubleshooting

- **Stuck in Connecting / Reconnecting:** Verify the Videohub IP address, TCP port `9990`, macOS **Local Network** permission for Hubble, and LAN firewall rules.
- **Route blocked by output lock:** Unlock the destination in Blackmagic Videohub Control or on the hardware panel holding the lock.
- **Out-of-range selections after router swap:** Hubble validates against detected hardware dimensions; update button addresses if a smaller Videohub replaces a larger one.
- **Button does not route:** Verify **Connected** status, group **On**, address within detected/capped range, and **Take** pressed when Automatic Take is Off.

---

## Version history

- **1.6.0:** Added the Cyanview-style in-module **Setup tour** (header button launch) with live milestone checkmarks, live workspace name hydration in the inert Button Matrix stage, and full walkthrough coverage of Videohub Ethernet TCP `9990`, one-based addressing, single Video plane, hardware-detected `Max` sizing, output locks, **Button Matrix groups** & per-group Automatic Take, live key text, Matrix gestures (**Option (`⌥`)-drag** diagonal 1:1, **Shift-click** range press, **Fed only**), Hubble salvos (**New salvo**, **Set from on air**, **All | In salvo**, **Destinations − N +**), 128-character `Names` editing, all 7 Button Matrix actions & feedback, troubleshooting, and a live **Press a key** verification stop.
- **1.5.0:** Redesigned page-kit Router page (`module-page-kit-v1`, Hubble `2.4.0-beta.14+`) with **Routes | Salvos | Names | Settings**, **Destinations** and **Matrix** views, Hubble workspace salvos (**Recall Salvo**), Videohub input/output **Names** editing, **Settings** staged behind **Save and reconnect** with Undo, per-group Automatic Take, and per-sheet zoom.
- **1.4.0:** New router columns start collapsed to **SRC / DST**, **Action**, and **Enabled** (`module-matrix-collapsed-fields-v1`).
- **1.3.0:** Live key text (`=K5`) and **Number with the name on keys** (`module-matrix-cell-text-v1`).
- **1.2.0 – 1.2.4:** Multi-window live Router page (`1.2.0`), blank `Max` sizing (`1.2.1`), `+`/`−`/`C` series fill (`1.2.2`), `routes` v1 peer exchange (`1.2.3`), full-height page layout (`1.2.4`).

## Source ownership

- `src/index.ts` is the module entry; `src/module.ts` composes instance lifecycle and host capabilities.
- `src/manifest.ts` declares the supported actions, feedback, settings and required host features. Package identity and version live in `package.json`.
- `src/actions.ts` owns the action-ID/validator registry. `src/schema/` contains only this module's saved action and connection validators; no Hubble application schema is imported.
- `src/setup-guide.ts` owns the Blackmagic Videohub in-module Setup tour steps, stops, Button Matrix examples, and troubleshooting checklist (rendered by `packages/router-runtime/src/frontend/RouterSetupTour.tsx`).
- Device clients own connection lifecycle and observed device state. Reusable protocols live in public `packages/`.

## Develop

From this repository, run `pnpm --filter @hubble-module/blackmagic-videohub build` and `pnpm --filter @hubble-module/blackmagic-videohub test`.
`pnpm --filter @hubble-module/blackmagic-videohub package` creates the versioned `.hubble-module` artifact.
Generated `dist/module.mjs` is a distribution bundle; edit the focused TypeScript source instead.
