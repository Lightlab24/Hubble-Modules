# Ross Ultrix OGP

Official module `hubble-ross-ultrix-ogp`, version **1.10.0**, using stable Hubble module API **1** (requires Hubble `2.4.0-beta.14` or newer with `module-page-kit-v1`).

Hubble controls Ross Ultrix routers through the Ultrix OGP JSON protocol over TCP for low-latency routing, live route subscriptions, and source/destination/level catalogs, and reads/renames sources and destinations on the router through the Ultrix database web interface on HTTP port `8080`. Inside Hubble, open the **Router** page and press **Setup tour** in the header for an interactive step-by-step walkthrough of every tab, setting, and Button Matrix action.

> **Legacy Ross SW-P-08:** Existing and imported workspaces with legacy Ross SW-P-08 connections remain readable, but new SW-P-08 connections cannot be added. Use **Ross Ultrix OGP** for all new Ross router setups.

---

## Setup guide

### Prerequisites

- **OGP control (TCP port `5254`):** The Mac running Hubble must reach the Ultrix frame over TCP port `5254` (or your configured OGP port) on a trusted, segmented production LAN. Allow macOS **Local Network** permission for Hubble when prompted.
- **Database web interface for renaming (HTTP port `8080`, `1.6.0+`):** Editing source and destination names on the **Names** tab requires HTTP reachability to TCP port `8080` on the same host and requires the Ultrix database to be in **Auto Save** mode. If port `8080` is unreachable or the database is protected or open in DashBoard's Cancel/Apply edit mode, routing over OGP continues normally and the **Names** tab explains why renaming is unavailable.
- **Network security:** Both OGP (`5254`) and the Ultrix database web interface (`8080`) are unencrypted and unauthenticated (matching DashBoard). Use them only on a trusted production LAN.

### Connection setup

Each workspace owns its own Ross Ultrix OGP connections, settings, routing groups, salvos, and level names.

1. Switch to the target workspace in HubDash.
2. Open **Module Connections → Add module** and select **Ross Ultrix OGP**.
3. Give the connection a clear workspace name (`1–128` characters, unique case-insensitively within the workspace) and configure its fields:

| Field                    | Default | Range / Behavior                                                                                                                                                        |
| ------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Simulated**            | Off     | Runs an in-memory stand-in Ultrix inside Hubble with no network traffic. Defaults to `152 × 152` when sizes are `Max` (`Video` + `Audio 1–16` for 17 levels).           |
| **Host or IP address**   | —       | Required unless **Simulated** is on (`1–253` characters, hostname or IP, no spaces or URL path).                                                                        |
| **Port**                 | `5254`  | `1–65535`. Ross Ultrix OGP JSON port.                                                                                                                                   |
| **Sources to load**      | `Max`   | `1–65536`, or blank (`Max`, stored as `65536`) to load every source the router reports, virtual sources included. Saved connections from before `1.4.0` keep `152` until cleared. |
| **Destinations to load** | `Max`   | `1–65536`, or blank (`Max`, stored as `65536`) to load every destination the router reports, virtual destinations included. Saved connections from before `1.4.0` keep `152`.     |
| **Levels**               | `17`    | `1–256`. Active level count on the router.                                                                                                                              |
| **Request timeout (ms)** | `1000`  | `100–10000`. Timeout for OGP value and route requests.                                                                                                                  |
| **Reconnect delay (ms)** | `2000`  | `100–60000`. Delay before reconnecting after a dropped connection.                                                                                                      |

4. Choose **Save and connect**. The module connects, completes the OGP handshake, subscribes to live status, loads its catalogs, and reports **Connected**.

To reuse a configured Ross connection in another workspace, open that workspace's **Module Connections** and choose **Copy from workspace** (the copy is independent). On the Router page's **Settings** tab, connection edits are staged behind **Save and reconnect** (with Undo while the page stays open), and the Router page stays open across the reconnect.

#### How source and destination bounds work

The module reads `params.basicsources` and `params.basicdests` whole (one request each) so it knows how many endpoints the router has—virtual ones included—and never loads more than the router reports:

- **Blank (`Max`, stored as `65536`):** Loads the whole router. New connections start this way.
- **A smaller number:** Caps the loaded catalog from `1` through that number; the Router page shows the router's total beside the range (for example, `Sources 1–152 of 2998`).
- **A number larger than the router has:** Still connects and loads the whole router rather than timing out.

Button Matrix actions can only address sources and destinations within the loaded range.

### Routing groups, Automatic Take, and live key text

Configure routing groups and Button Matrix behavior in **Module Connections → Settings** or on the Router page's **Settings** tab (both edit the same workspace document and save immediately):

- **Routing groups:** Create up to **64** named lanes (for example, `Program`, `Preview`, `Aux`; `1–64` characters, unique case-insensitively per module). Each group keeps its own selected destination, staged source, levels, and local On/Off state.
  - With zero named groups, actions use plain **Select SRC**, **Select DST**, and **Take**. Adding the first group migrates existing ungrouped rows to it atomically without sending a router command.
  - Renaming a group preserves its internal identity and updates action labels automatically.
  - Deleting a group sends no router command, offers Undo on the Router page, and invalidates Button Matrix rows referencing it until reassigned.
- **Per-group Automatic Take on keys:** Defaults **On** for new connections. Each routing group has its own **Automatic Take** switch (with one switch for the module when no groups exist).
  - **On:** Picking a source routes immediately when the group already has a selected destination (and picking a single destination routes immediately if a source is already staged).
  - **Off:** Selections stage locally until that group's **Take** action runs.
  - Independent of the Router page's own **Automatic Take** switch, which starts **Off**.
- **Live key text (`1.7.0+`):** When a button's **Text Line 1** or **Text Line 2** is a simple formula referencing that row's own **SRC / DST** cell (for example, `=K5`), the key displays the live router name for that source or destination—and updates automatically when renamed. On a destination switch, it displays the currently selected destination. Turn **Number with the name on keys** on to prepend the address (for example, `6 DIT 1`). The cell continues to store the numeric address and falls back to the formula's calculated text while the router is offline.

### Button Matrix actions, addressing, and feedback

Add a Ross Ultrix OGP **Connection Action** column in **Button Matrix → + Action**. New router columns start collapsed to **SRC / DST**, **Action**, and **Enabled** (in that order); expand the column to edit **Levels**, **Direct SRC**, **Direct DST**, **Feedback**, and **Feedback Color**. Multiple columns for the same Ross module on one button start concurrently.

Addresses and levels are one-based (`1..65536` within the loaded range; levels `1..256` within the configured level count). Pickers display `number — label`.

| Action                     | Scope  | Fields used                                | Behavior                                                                                                                                                           |
| -------------------------- | ------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Select SRC — _group_**   | Group  | **SRC / DST**, optional **Levels**         | Selects one source. Routes immediately when the group's Automatic Take is on and a destination is selected; otherwise stages for **Take**.                         |
| **Select DST — _group_**   | Group  | **SRC / DST**                              | Selects one destination (stages or Auto Takes), or an ordered cycle of **2–5** unique destinations. Cycling advances the selected destination without Auto Taking. |
| **Take — _group_**         | Group  | Optional **Levels**                        | Routes the group's staged source and destination (or held salvo) on the specified levels. Requires the group to be On and both selections present.                 |
| **Group On/Off — _group_** | Group  | None                                       | Toggles the group's persisted local On/Off state without sending a router command. Works even while the module is disabled. Off clears staged selections.          |
| **Recall Salvo — _group_** | Group  | **SRC / DST** (salvo name)                 | Recalls a Hubble salvo saved on the Router page's **Salvos** tab. Auto Take recalls at once; manual Take holds the salvo until the group's **Take** runs.          |
| **Direct Route**           | Module | **Direct SRC**, **Direct DST**, **Levels** | Sends an immediate route, bypassing routing groups, Group On/Off, and Automatic Take.                                                                              |
| **Refresh Router Names**   | Module | None                                       | Reloads source and destination labels over OGP and reloads the **Names** tab lists without changing any route.                                                     |

#### Destination cycles and rotary controls

When **Select DST** holds 2–5 comma-separated destinations:

- **Press** advances through the list in entered order and wraps to the start.
- **Rotate Left** and **Rotate Right** step backward or forward and stop at the endpoints; **Rotate Left Wrap** and **Rotate Right Wrap** wrap across the ends.
- Advancing a destination cycle reads the route for the newly selected destination and never triggers Automatic Take on its own.

#### Levels syntax

Leave **Levels** blank to route every configured level on the module, or enter comma-separated numbers and inclusive ranges such as `1,2` or `1-4`. Duplicates are normalized and sorted.

#### Feedback and tally states

Feedback starts **On** with green (`#37A65B`) as the active color and can be enabled or disabled per action in the **Feedback** column (unticking keeps the action active without lighting the key):

- **Select SRC**, **Take**, **Direct Route:** Lights in the active Feedback Color only when confirmed router readback matches the target route on all applicable levels.
- **Staged / held state:** When Automatic Take is Off and a staged source/destination or held salvo differs from confirmed router state, matching **Select SRC**, **Select DST**, **Recall Salvo**, and **Take** keys light amber until confirmed.
- **Select DST:** Assigns one color per destination in a cycle (default palette `#FF0000`, `#0000FF`, `#FFFF00`, `#00FF00`, `#FF7600`).
- **Group On/Off:** Accepts a single On color (Off uses base appearance) or an explicit `Off | On` pair (for example, `#334155 | #37A65B`).
- **Recall Salvo:** Lights in its Feedback Color while the router matches every route in the salvo, and amber while held for manual Take.

Hubble does not expose Companion-style custom variables for Ross routers; use workbook formulas (`=cell`) and live key text to mirror source or destination names onto button text lines.

### Router page tabs

The module provides the **Router** sidebar page (replacing the retired built-in Router screen), live in every HubDash window at once. Right-click **Router** in the sidebar → **Open in its own window** to open **Matrix**, **Destinations**, **Salvos**, or **Names** standalone. Press **Setup tour** in the header to step through the page interactively.

- **Routes (`Destinations` and `Matrix`):**
  - **Destinations** lists outputs with an **All** summary column and per-level columns inside a Hubble sheet (`Unassigned` marks levels with no reported source). Fold the **Sources** lane and use **Columns** (`Show when folded`) to keep only key levels visible. Typing, copy/paste, Delete, and fill handles work like the Button Matrix (`+` counts up through source numbers, `−` counts down, `C` copies); failed routes appear in a tray above **Take**.
  - **Matrix** places destinations down and sources across. Press or drag across crosspoints to route (with **Automatic Take** on) or stage (with it off) on the levels ticked in **Levels to change**. Hold **Option (`⌥`)** to show the 4-way X arrows and drag diagonally to patch 1:1 (one crosspoint per row and column); **Shift-click** presses the same source across every selected destination row; **Shift-drag** selects a range without routing. Pressing a crosspoint lights its source column so **Fed only** can filter to destinations currently fed by that source.
  - **Levels to change panel:** Docked beside the Matrix (fold/reopen from the **Levels** toolbar button). Tick **All levels** or individual levels, press-and-drag down across rows to paint a range, **Shift-click** to solo one level (or Shift-click the sole ticked level to invert), and use **View routes** (`Levels to change`, `All levels`, or one level) to audit marks independently (`●` all ticked levels on air, `◐` some ticked levels, amber Staged, hollow ring Leaving).
  - A single **Take** supports up to **256 routes** and **4,096 crosspoints**; **Clear staged** withdraws staged picks, and **More ⋯ → Refresh selected destinations** re-interrogates highlighted outputs.
- **Salvos:**
  - Saved in the workspace `router-salvos` document so salvos travel with workspace exports and imports.
  - Press **New salvo** to create a salvo, edit in **Destinations** (`All | In salvo`, `Destinations − N +`) or **Matrix** (including **Option-drag** diagonal) without touching the live router, or press **Set from on air** in the footer to snapshot live routes into every level the salvo already holds. **Duplicate** and **Delete** (with Undo) sit on the toolbar. The list shows **On router** when every route matches live state, or how many destinations match.
  - **Recall** sends all routes together (auto-chunked past one Take's 256-route / 4,096-crosspoint limit), checking the expected source each route replaces and re-reading/retrying once if changed externally.
- **Names & Levels:**
  - Lists **Sources** and **Destinations** side by side (Number, Name, Description) plus a workspace-local **Levels** sheet (`router-level-names` document, **Name** and **Short**, saved immediately as you type).
  - Source/destination renames write directly to the Ultrix database over HTTP port `8080` (`GET /source/agdata`, `GET /destination/agdata`, `POST /logicalEnd/getByIds`, `POST /source/update`, `POST /destination/update`).
  - Edits stay staged in amber (`was <current name>`) until **Rename on router** (**Clear changes** discards them; names cannot be blank, descriptions can). Hubble re-reads each changed row before saving and refuses the batch if another controller renamed a row meanwhile.
  - Hubble updates Routes, Matrix, and keys immediately (holding new names over OGP lag of ~10 s); external DashBoard renames appear after **Refresh names**.
- **Settings:**
  - Edits connection settings (staged as **Not sent** behind **Save and reconnect** / **Discard changes**, with Undo while the page stays open) and **Routing and keys** (**Automatic Take on this page**, **Number with the name on keys**, **Button Matrix groups** via **Add group**, and per-group **Automatic Take**).

### Protocol, readback, and peer data

- **Transport & handshake:** Plain TCP netstring-framed OGP JSON (default port `5254`, controller/panel ID `1999`). Subscribes to `params.statusByDestination`, `params.controlready`, and `params.takeError`, and reads `params.basicsources`, `params.basicdests`, and `params.levels`.
- **Authoritative readback:** A route succeeds only after confirmed readback from the router—never on acknowledgement alone. An already-confirmed route succeeds without writing again.
- **Concurrent route writes:** Sends each destination's levels as one write and issues up to **32** destination writes in flight at once while keeping writes to the same destination strictly ordered.
- **Dead-link detection & no replay:** After `3 s` with no inbound OGP traffic, Hubble probes liveness and drops the link if unanswered within `4 s` (~`7–8 s` total). Disconnects clear confirmed route/tally state, fail queued/in-flight routes, and never replay interrupted commands after reconnection.
- **Inter-module exchange:** Publishes `router` v1 (readiness) and `routes` v1 (`{ ready, revision }` signal plus on-demand crosspoint queries up to 512 outputs/levels) so peers such as **TSL Tally**'s **Routing** tab confirm routes automatically without an approval step.

### Troubleshooting

- **Stuck in Connecting / Reconnecting:** Verify the Ultrix IP address, TCP port `5254`, macOS **Local Network** permission for Hubble, and LAN firewall rules.
- **`Ultrix OGP value request timed out`:** On versions before `1.3.1`, a configured source/destination count above the router's actual size timed out; update to `1.4.0+` and leave **Sources to load** and **Destinations to load** blank (`Max`). On slow links, increase **Request timeout (ms)**.
- **Names tab says renaming is unavailable or blocked:** Confirm HTTP TCP port `8080` on the Ultrix is reachable from this Mac, and confirm the Ultrix database is in **Auto Save** mode (not protected or open in DashBoard's Cancel/Apply edit mode).
- **Rename refused (`Source N is now called ... on the router`):** Another controller renamed that row after Hubble loaded the list. Review the current name shown on screen and choose **Rename** again to overwrite, or press **Refresh names** to reload the full lists.
- **Button does not change the route:** Check **Status** and **Last Result** in Button Matrix and inspect **Status Log**. Confirm the module is **Connected**, the routing group is **On**, addresses are within the loaded range, and—if Automatic Take is Off—that a **Take** action is pressed after staging.
- **Missing `Recall Salvo`, `Names`, `Settings`, or `Setup tour`:** Update **Ross Ultrix OGP** in **Module Connections → Updates** (version `1.10.0` requires Hubble `2.4.0-beta.14` or newer).

---

## Version history

### 1.10.0

- **In-module Setup tour & header icon:** Added the Cyanview-style **Setup tour** button in the Router page header (`Setup tour`, button-only launch, hidden in standalone sidebar part windows) and wired the Ross `ui/logo.svg` header icon (`data-hubble-page-header-icon`). The tour features live workspace milestone checkmarks, live workspace name hydration in the inert Button Matrix stage, auto-unfolding of the docked **Levels to change** panel, coverage of Matrix **Option (`⌥`)-drag** diagonal 1:1 routing, **Shift-click** range press, **Fed only**, Destinations, Salvos (**New salvo**, **Set from on air**, **All | In salvo**, **Destinations − N +**), Names & Levels, troubleshooting, and a live **Press a key** verification stop.

### 1.9.0

- **Redesigned page-kit Router page:** Built from Hubble's page kit (`module-page-kit-v1`, Hubble `2.4.0-beta.14+`) with **Routes | Salvos | Names | Settings** tabs, **Destinations** and **Matrix** views, workspace-local **Levels** naming, **Settings** staged behind **Save and reconnect** with Undo, per-group Automatic Take, per-sheet Hubble zoom, re-staging failed routes, and Undo for deleted routing groups.
- **Concurrent route writes & responsiveness:** A salvo, Take, or Automatic Take run sends each destination's levels as one write with up to 32 destination writes in flight (20 destinations on 17 levels dropped from 12.6 s to 0.6 s on an Ultrix). Dragging across the Matrix routes/stages each crosspoint crossed (`crosspointDrag`), Shift-drag selects a range, re-staging replaces without prompting, renames show immediately across Routes/Matrix/keys, and silent link loss reads disconnected within ~8 s.

### 1.8.0

- New router action columns start collapsed to **SRC / DST**, **Action**, and **Enabled** (`module-matrix-collapsed-fields-v1`, Hubble `2.4.0-beta.13+`).

### 1.7.0

- Live key text: Button Text `=` a row's SRC / DST cell displays the live router name and follows renames, with **Number with the name on keys** (`module-matrix-cell-text-v1`, Hubble `2.4.0-beta.11+`).

### 1.6.0

- Added the **Names** tab using the Ultrix database web interface on port `8080` (`GET /source/agdata`, `/destination/agdata`, `POST /logicalEnd/getByIds`, `POST /source/update`, `/destination/update`), with amber staged edits, conflict refusal, and simulated-router renaming. Verified read-only on December 3, 2026 against an Ultrix (1,345 sources, 213 destinations; 4.5 s full read, ~40 ms per changed row).

### 1.5.0 – 1.5.1

- Added Hubble-saved **Salvos** (`router-salvos` document), **Recall Salvo** Button Matrix action, and full-height Router page layout (`1.5.1`).

### 1.4.0 – 1.4.2

- Blank `Max` (`65536`) source/destination sizing (`module-number-blank-v1`, `1.4.0`; verified read-only December 2, 2026 against a 2,998-source / 487-destination Ultrix), `+`/`−`/`C` series fill handles (`module-spreadsheet-choice-series-v1`, `1.4.1`), and `routes` v1 inter-module data exchange (`1.4.2`).

### 1.3.0 – 1.3.1

- Multi-window live Router page and standalone sidebar windows (`module-page-windows-v1`, `1.3.0`); whole-list `basicsources`/`basicdests` reads (`1.3.1`).

### 1.0.1

- Action grouping presentation metadata (`module-presentation-v1`, Hubble `2.0.1+`).

## Source ownership

- `src/index.ts` is the module entry; `src/module.ts` composes instance lifecycle and host capabilities.
- `src/manifest.ts` declares the supported actions, feedback, settings and required host features. Package identity and version live in `package.json`.
- `src/actions.ts` owns the action-ID/validator registry. `src/schema/` contains only this module's saved action and connection validators; no Hubble application schema is imported.
- `src/setup-guide.ts` owns the Ross Ultrix OGP in-module Setup tour steps, stops, Button Matrix examples, and troubleshooting checklist (rendered by `packages/router-runtime/src/frontend/RouterSetupTour.tsx`).
- Device clients own connection lifecycle and observed device state. Reusable protocols live in public `packages/`.
- `test/` covers action behavior, connection management, feedback, simulator behavior, and the in-module setup guide.

## Develop

From this repository, run `pnpm --filter @hubble-module/ross-ultrix-ogp build` and `pnpm --filter @hubble-module/ross-ultrix-ogp test`.
`pnpm --filter @hubble-module/ross-ultrix-ogp package` creates the versioned `.hubble-module` artifact.
Generated `dist/module.mjs` is a distribution bundle; edit the focused TypeScript source instead.
