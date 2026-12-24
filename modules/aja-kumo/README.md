# AJA KUMO

Official module `hubble-aja-kumo`, version **1.6.0**, using stable Hubble module API **1** (requires Hubble `2.4.0-beta.14` or newer with `module-page-kit-v1`).

Hubble controls AJA KUMO routers over HTTP (`action=...` REST calls, optional login cookies, and event polling) with confirmed crosspoint readback, two-line label editing, workspace salvos, and recall of KUMO's 8 built-in salvos. Inside Hubble, open the **Router** page and press **Setup tour** in the header for an interactive walkthrough of every tab, setting, and Button Matrix action.

---

## Setup guide

### Prerequisites

- **HTTP reachability (TCP port `80`):** The Mac running Hubble must reach the AJA KUMO **router's own IP address** over HTTP on a trusted production LAN. Allow macOS **Local Network** permission for Hubble when prompted.
- **Router IP, not a control panel:** Do not point Hubble at a KUMO remote control panel such as a **KUMO CP2**—control panels hold no routes, and Hubble reports them explicitly rather than connecting.
- **Optional authentication:** If the KUMO has a login password enabled, enter it in **Module Connections** (passwords are stored as secrets in Module Connections and are never sent to the Router page; session cookies remain in memory).

### Connection setup

1. Switch to the target workspace in HubDash and open **Module Connections → Add module → AJA KUMO**.
2. Name the connection and configure its fields:

| Field                    | Default | Range / Behavior                                                                                                                 |
| ------------------------ | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Simulated**            | Off     | Runs an in-memory stand-in AJA KUMO inside Hubble with no network traffic.                                                       |
| **Host or IP address**   | —       | Required unless **Simulated** is on (`1–253` characters). Must be the KUMO router, not a CP2 panel.                              |
| **Port**                 | `80`    | `1–65535`. AJA KUMO HTTP port.                                                                                                   |
| **Sources to load**      | `Max`   | Blank (`Max`) uses every detected input; optional cap `1–64`.                                                                    |
| **Destinations to load** | `Max`   | Blank (`Max`) uses every detected output; optional cap `1–64`.                                                                   |
| **Password**             | Blank   | Optional KUMO password (set in **Module Connections** only; use **Open Module Connections** from the Router page's Settings tab). |
| **Request timeout (ms)** | `3000`  | `100–10000`. HTTP request timeout.                                                                                               |
| **Reconnect delay (ms)** | `5000`  | `100–60000`. Delay before reconnecting after a drop.                                                                             |

3. Save and connect. AJA KUMO is single-level (one SDI video plane), so no Levels field is shown. Connection edits on the Router page's **Settings** tab are staged behind **Save and reconnect** (with Undo while the page stays open).

### Routing groups, Automatic Take, and live key text

Configure routing groups and Button Matrix behavior in **Module Connections → Settings** or on the Router page's **Settings** tab (both edit the same workspace document and save immediately):

- **Routing groups:** Up to **64** named lanes (e.g. `Program`, `Preview`, `Aux`), each with its own selected destination, staged source, local On/Off state, and **per-group Automatic Take** switch (defaults **On** for new connections; independent from the Router page's own Automatic Take switch, which starts **Off**).
- **Live key text:** Set a button's **Text Line 1** or **Text Line 2** to `=` its row's **SRC / DST** cell (for example, `=K5`) to display the live combined two-line KUMO label (or the selected destination on a switch). Turn **Number with the name on keys** on to prepend the address (e.g. `6 CAM 1`).

### Button Matrix actions and feedback

Add an AJA KUMO column in **Button Matrix → + Action**. New columns start collapsed to **SRC / DST**, **Action**, and **Enabled**; expand to edit **Direct SRC**, **Direct DST**, **Feedback**, and **Feedback Color**. Addresses are one-based (`1–64` within detected/capped dimensions).

| Action                     | Scope  | Fields used                      | Behavior                                                                                                                         |
| -------------------------- | ------ | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Select SRC — _group_**   | Group  | **SRC / DST**                    | Selects one source. Routes immediately when the group's Automatic Take is on and a destination is selected; otherwise stages.    |
| **Select DST — _group_**   | Group  | **SRC / DST**                    | Selects one destination or an ordered cycle of **2–5** unique destinations (Press wraps; Rotate Left/Right stop; Wrap wraps).    |
| **Take — _group_**         | Group  | None                             | Routes the group's staged source/destination or held Hubble salvo.                                                               |
| **Group On/Off — _group_** | Group  | None                             | Toggles persisted local On/Off state without sending a router command (works while disabled; Off clears staged selections).      |
| **Recall Salvo — _group_** | Group  | **SRC / DST** (salvo name)       | Recalls a Hubble salvo saved on the **Salvos** tab (immediate with Automatic Take On; held in amber until Take when Off).        |
| **Direct Route**           | Module | **Direct SRC**, **Direct DST**   | Sends an immediate route bypassing groups, Group On/Off, and Automatic Take.                                                     |
| **Recall Router Salvo**    | Module | **SRC / DST** (slot `1–8`)       | Recalls one of the KUMO's own 8 saved presets (may affect outputs beyond Hubble caps; route feedback updates after readback).    |
| **Refresh Router Names**   | Module | None                             | Reloads source, destination, and router salvo names without changing any route.                                                  |

- **Feedback & tally states:** Starts **On** (`#37A65B` green) per action; active tally lights only on confirmed KUMO readback (including external panel/web changes). Staged picks and held Hubble salvos light amber. **Select DST** cycles use `#FF0000`, `#0000FF`, `#FFFF00`, `#00FF00`, `#FF7600`. **Group On/Off** accepts a single On color or an `Off | On` pair (`#334155 | #37A65B`). **Recall Router Salvo** has no separate active-salvo tally.
- **Locks & disconnects:** Output locks are read during sync, every 30 s, and before routing; locked destinations reject routing (Hubble does not change KUMO locks). Disconnects clear live tally and never replay interrupted commands.
- **Peer exchange:** Publishes `router` v1 and `routes` v1 so peer modules such as **TSL Tally** confirm routes automatically.

### Router page tabs

- **Routes (`Destinations` and `Matrix`):** Patch crosspoints in **Matrix** (plain drag, **Option (`⌥`)-drag** diagonal 1:1 routing with 4-way X arrows, **Shift-click** range press, **Shift-drag** select, **Fed only** with source arming, **Clear staged**, **Take**, **More ⋯ → Refresh selected destinations**) or edit outputs in **Destinations** (`+`/`−`/`C` fill handles, per-sheet Hubble zoom, failed-routes tray, right-click **Router** in the sidebar to open views standalone).
- **Salvos:** Press **New salvo** to build workspace salvos (`router-salvos` document) in **Destinations** (`All | In salvo`, `Destinations − N +`) or **Matrix** (including **Option-drag** diagonal) without touching the live router, use **Set from on air** in the footer, **Duplicate**/**Delete** (with Undo), or recall **AJA salvos 1–8** stored on the KUMO itself.
- **Names:** Displays **Line 1**, **Line 2** (up to **8 characters** per line per AJA KUMO firmware limits), and read-only **On keys and lists** preview. Typed edits stay amber until **Rename on router** (**Clear changes** discards them; **Refresh names** reloads from the router).
- **Settings:** Stages connection settings behind **Save and reconnect** / **Discard changes** (with Undo; **Open Module Connections** manages Password) and edits **Automatic Take on this page**, **Number with the name on keys**, **Button Matrix groups** (**Add group**), and per-group **Automatic Take** immediately.

### Troubleshooting

- **`<ip> is a KUMO Remote Control Panel (CP2), not a router`:** Enter the KUMO router's own IP address rather than a control panel's address.
- **HTTP 401 / 406 or connection failure:** Check the KUMO router IP, TCP port `80`, macOS Local Network permission, and set the KUMO **Password** in **Module Connections** if authentication is enabled.
- **Locked destination refused:** Output locks are enforced by the KUMO; unlock the output on the KUMO web UI or front panel.
- **Label refused or truncated:** Each line (**Line 1** and **Line 2**) allows at most **8 characters**. Missing firmware names (HTTP 404/406) fall back cleanly to numbers without blocking routing.
- **Button does not route:** Verify **Connected** status, group **On**, address within detected/capped range, and **Take** pressed when Automatic Take is Off.

---

## Version history

- **1.6.0:** Added the Cyanview-style in-module **Setup tour** (header button launch) with live milestone checkmarks, live workspace name hydration in the inert Button Matrix stage, and full walkthrough coverage of HTTP port `80`, CP2 control panel detection, **Open Module Connections** password, single-level `Max` sizing, **Button Matrix groups** & per-group Automatic Take, live key text, Matrix gestures (**Option (`⌥`)-drag** diagonal 1:1, **Shift-click** range press, **Fed only**), Hubble salvos (**New salvo**, **Set from on air**, **All | In salvo**, **Destinations − N +**) + **AJA salvos 1–8**, two-line `Names` editing (**On keys and lists**, 8-char limit), all 8 Button Matrix actions & feedback, troubleshooting, and a live **Press a key** verification stop.
- **1.5.0:** Redesigned page-kit Router page (`module-page-kit-v1`, Hubble `2.4.0-beta.14+`) with **Routes | Salvos | Names | Settings**, **Destinations** and **Matrix** views, Hubble workspace salvos (**Recall Salvo**) alongside **AJA salvos 1–8** (**Recall Router Salvo**), two-line **Names** editing, **Settings** staged behind **Save and reconnect** with Undo, per-group Automatic Take, and per-sheet zoom.
- **1.4.5:** Reports KUMO control panels (e.g. CP2) explicitly instead of failing with HTTP 406; restores 4-way reads without retrying refused parameters.
- **1.4.4:** Missing source, destination, or salvo names (HTTP 404/406) fall back to numbers.
- **1.4.2:** Matches KUMO web/Companion query parameter ordering and Accept header; names failing HTTP steps clearly.
- **1.4.0:** New router columns start collapsed to **SRC / DST**, **Action**, and **Enabled** (`module-matrix-collapsed-fields-v1`).
- **1.3.0:** Live key text (`=K5`) and **Number with the name on keys** (`module-matrix-cell-text-v1`).
- **1.2.0 – 1.2.4:** Multi-window live Router page (`1.2.0`), blank `Max` sizing (`1.2.1`), `+`/`−`/`C` series fill (`1.2.2`), `routes` v1 peer exchange (`1.2.3`), full-height page layout (`1.2.4`).

## Source ownership

- `src/index.ts` is the module entry; `src/module.ts` composes instance lifecycle and host capabilities.
- `src/manifest.ts` declares the supported actions, feedback, settings and required host features. Package identity and version live in `package.json`.
- `src/actions.ts` owns the action-ID/validator registry. `src/schema/` contains only this module's saved action and connection validators; no Hubble application schema is imported.
- `src/setup-guide.ts` owns the AJA KUMO in-module Setup tour steps, stops, Button Matrix examples, and troubleshooting checklist (rendered by `packages/router-runtime/src/frontend/RouterSetupTour.tsx`).
- Device clients own connection lifecycle and observed device state. `test/` covers actions, client behavior, names, simulator, and setup guide.

## Develop

From this repository, run `pnpm --filter @hubble-module/aja-kumo build` and `pnpm --filter @hubble-module/aja-kumo test`.
`pnpm --filter @hubble-module/aja-kumo package` creates the versioned `.hubble-module` artifact.
Generated `dist/module.mjs` is a distribution bundle; edit the focused TypeScript source instead.
