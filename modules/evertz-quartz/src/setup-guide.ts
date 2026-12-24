import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type {
  RouterSetupGuide,
  RouterSetupGuideStep,
  RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the Evertz Quartz in-module Setup tour. */
export const QUARTZ_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
  {
    id: "connection",
    title: "Connection & level system",
    done: (connection) => connection.status === "connected",
  },
  { id: "groups", title: "Routing groups & key text" },
  { id: "routes", title: "Routes tab (Matrix & Destinations)" },
  { id: "salvos", title: "Salvos tab (Hubble & Quartz 1–32)" },
  { id: "names", title: "Names & Levels tab" },
  { id: "matrix-actions", title: "Button Matrix actions & feedback" },
  { id: "troubleshooting", title: "Troubleshooting" },
];

/** Summarizes live Evertz Quartz connection state for the Setup tour status line. */
export function formatQuartzConnectionStatus(connection: ConnectionView): string {
  const mode = connection.simulated
    ? "Simulated Evertz Quartz (in-memory, no network traffic)"
    : `${connection.host || "No host set"}:${String(connection.port)}`;
  const levels = "levels" in connection ? `${String(connection.levels)} levels` : "1 level";
  const system =
    "levelSystem" in connection && connection.levelSystem
      ? ` (${connection.levelSystem})`
      : "";
  return `${connection.name} · ${mode} · ${String(connection.sourceLimit)} sources, ${String(connection.destinationLimit)} destinations, ${levels}${system} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatQuartzAutomaticTakeStatus(automaticTake: boolean): string {
  return automaticTake
    ? "Router page Automatic Take is On: picks on the Routes tab route immediately."
    : "Router page Automatic Take is Off: picks stage in amber until you press Take.";
}

const BUTTON_MATRIX_COLLAPSED_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 140 },
  { id: "action", label: "Action", width: 180 },
  { id: "enabled", label: "Enabled", width: 76 },
] as const;

const BUTTON_MATRIX_MODULE_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 96 },
  { id: "action", label: "Action", width: 170 },
  { id: "direct-src", label: "Direct SRC", width: 98 },
  { id: "direct-dst", label: "Direct DST", width: 98 },
  { id: "levels", label: "Levels", width: 82 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 120 },
  { id: "action", label: "Action", width: 170 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 136 },
] as const;

/** All stops of the Evertz Quartz Setup tour, in setup order. */
export const QUARTZ_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: [".router-settings-connect", ".router-settings-connection"],
    title: "Prerequisites & Simulated mode",
    tag: "Connect to",
    summary: (connection) =>
      "Hubble connects over plain TCP to an Evertz Quartz protocol interface (AN65 rev 1.4, CR-framed) on an EQX/EQT controller or a Quartz interface configured on MAGNUM—not MAGNUM's separate JSON-RPC API. Allow macOS Local Network permission when prompted, and use a trusted LAN." +
      (connection.simulated
        ? " This connection is currently in Simulated mode (stand-in Quartz inside Hubble, zero network traffic)."
        : " Switch to Simulator at any time to test routing, locks, levels, and salvos offline."),
    items: [
      ["TCP port (23 / 4000–4003 / MAGNUM)", "Default is legacy port 23, which is not universal—EQX controllers often use 4000–4003, and MAGNUM uses the port configured on its Quartz interface."],
      ["Handshake & keep-alives", "After TCP connect, Hubble sends .#01 every second until .A acknowledges a live Quartz endpoint, then interrogates configured destinations/levels and maintains 1-second ping keep-alives."],
      ["Serialized protocol", "One request is outstanding at a time. A changed route confirms only on matching .UV/.AV feedback plus interrogation readback—never bare ACK alone."],
    ],
    status: (connection) => formatQuartzConnectionStatus(connection),
    todo: "Choose Router for a physical Quartz/MAGNUM endpoint, or Simulator to test offline.",
  },
  {
    id: "connection-settings",
    stepId: "connection",
    tab: "settings",
    selectors: [
      '.router-settings-connection .router-settings-fields[data-group="address"]',
      '.router-settings-connection .router-settings-fields[data-group="size"]',
      ".router-settings-connection",
    ],
    title: "Dimensions, level system & timing",
    tag: "Connection settings",
    summary:
      "Quartz does not report its own router dimensions, so set Sources to load and Destinations to load explicitly to match your controller or MAGNUM Quartz interface profile (default 32, range 1–65536). Pick the matching Quartz level system and active level count (1–26).",
    items: [
      ["Quartz level system & Levels", "8-level (V, A–G), 16-level (V, A–O, default), or MAGNUM (V, A–U, W–Z). Hubble numbers levels from 1: V=1, A=2, B=3… Click Name levels to label them locally."],
      ["Request timeout / Reconnect delay", "Request timeout 100–10000 ms (default 2000 ms); Reconnect delay 100–60000 ms (default 5000 ms). Ping loss over 5 s (or Request timeout if longer) triggers reconnect."],
      ["Refresh interval (seconds)", "Optional periodic route reconciliation (default 60 s, range 0–3600; 0 disables the timer while keeping live updates and 1 s keep-alives; otherwise at least 10 s). Edits wait for Save and reconnect."],
    ],
    status: (connection) => formatQuartzConnectionStatus(connection),
    todo: "Match Port, Sources/Destinations, Quartz level system, and Levels to your Quartz interface, then Save and reconnect.",
  },
  {
    id: "routing-groups-and-auto-take",
    stepId: "groups",
    tab: "settings",
    selectors: [".router-settings-routing"],
    title: "Routing groups & Automatic Take",
    tag: "Routing and keys",
    summary:
      "Create up to 64 named routing groups (for example, Program, Preview, Aux). Each group keeps its own selected destination, staged source, levels, local On/Off state, and its own Button Matrix Automatic Take switch—independent from the Router page's Automatic Take switch, which starts Off.",
    items: [
      ["Per-group Automatic Take", "Defaults On for new connections: picking a source routes immediately when a destination is selected. Turn Off to stage locally until that group's Take key runs."],
      ["Zero vs named groups", "With no groups, keys use plain Select SRC, Select DST, and Take. Adding your first group migrates existing ungrouped rows atomically without sending a router command."],
      ["Rename & delete safety", "Renaming keeps group identity and updates action labels automatically. Deleting sends no router command and offers Undo."],
    ],
    todo: "Add any routing groups you need and set each group's Automatic Take switch.",
  },
  {
    id: "live-key-text",
    stepId: "groups",
    tab: "settings",
    selectors: ['.button-matrix-context[aria-label="Key text"]', ".router-settings-routing"],
    title: "Live key text on buttons",
    tag: "Key text",
    summary:
      "In the Button Matrix, point a button's Text Line 1 or Text Line 2 at that row's own SRC / DST cell with a simple formula (for example, =K5). The key shows the router label once loaded (or the currently selected destination on a switch).",
    items: [
      ["Number with the name on keys", "Turn on to prepend the one-based address (for example, 6 CAM 1). Remember Quartz starts with numeric labels until you press Refresh names."],
      ["Offline fallback", "While the router is offline, keys fall back to the formula's calculated text."],
    ],
    todo: "Toggle Number with the name on keys if you want addresses shown ahead of router labels.",
  },
  {
    id: "routes-matrix",
    stepId: "routes",
    tab: "routes",
    view: "patch",
    selectors: [".router-matrix", ".router-tab-row"],
    title: "Routes tab — Matrix view & destination locks",
    tag: "Matrix",
    summary:
      "The Routes tab offers Matrix and Destinations views (right-click Router in the sidebar to open Matrix, Destinations, Salvos, or Names in its own standalone window). In Matrix, destinations run down (showing lock tags when Locked or Owned) and sources run across; press or drag crosspoints on the levels ticked in Levels to change.",
    items: [
      ["Destination lock status", "Reports Unlocked, Locked, or Owned with the reporting panel address (Owned does not necessarily mean owned by Hubble). Unsupported lock interrogation leaves lock status unknown."],
      ["Multi-level & disconnect safety", "Multi-level takes wait only for levels that need changing; already-confirmed crosspoints skip redundant writes. Disconnects clear confirmed state and never replay interrupted commands."],
    ],
    status: (_connection, automaticTake) => formatQuartzAutomaticTakeStatus(automaticTake),
    todo: "Tick Levels to change, click or drag crosspoints, and press Take when Automatic Take is Off.",
  },
  {
    id: "routes-destinations",
    stepId: "routes",
    tab: "routes",
    view: "routes",
    selectors: [".router-destinations-pane", '[data-hubble-key="take"]'],
    title: "Routes tab — Destinations view",
    tag: "Destinations",
    summary:
      "Destinations lists each output with its current source per level in a Hubble sheet. Type source numbers or labels, copy/paste, Delete, and drag fill handles (+ counts up, − counts down, C copies) just like the Button Matrix.",
    status: (_connection, automaticTake) => formatQuartzAutomaticTakeStatus(automaticTake),
    todo: "Edit any destination level cell to stage or route a source, then press Take to commit.",
  },
  {
    id: "salvos-tab",
    stepId: "salvos",
    tab: "salvos",
    selectors: [".router-salvo-workspace", '[data-hubble-key="salvo-recall"]'],
    title: "Salvos tab — Hubble salvos, Quartz 1–32 & Also on router",
    tag: "Salvos",
    summary:
      "The Salvos tab shows Hubble's own workspace salvos (router-salvos document) alongside Quartz salvos 1–32 (AN65 system salvos). Unique to Quartz, Also on router can store a Hubble salvo into Quartz salvo memory 1–32 (AN65 §3.11) on demand.",
    items: [
      ["Hubble salvos", "Build in Destinations or Matrix without touching the live router. Shows On router when every route matches, skips locked destinations on Recall, and recalls via Recall Salvo."],
      ["Quartz salvos 1–32", "Recalls AN65 system salvos 1–32 from this tab or via Recall Router Salvo. Acknowledgement confirms acceptance, then Hubble refreshes live routes."],
      ["Also on router", "Explicitly stores a Hubble salvo into one of Quartz's 1–32 salvo slots when you choose it—never automatically on edit."],
    ],
    todo: "Create workspace salvos, optionally store one with Also on router, or recall Quartz salvos 1–32.",
  },
  {
    id: "names-and-levels",
    stepId: "names",
    tab: "names",
    selectors: [".router-names-workspace", '[data-hubble-key="refresh-names"]'],
    title: "Names & Levels tab",
    tag: "Names & Levels",
    summary:
      "Sources and Destinations appear read-only on the Names tab (renaming on a Quartz frame is disabled until verified on hardware), alongside an editable workspace-local Levels sheet (Name and Short name, stored in router-level-names).",
    items: [
      ["Explicit label loading", "Quartz connections start with numeric labels and do not poll labels during startup. Press Refresh names in the header (or run Refresh Router Names) to fetch .RS/.RD labels from the controller."],
      ["Workspace-local Levels", "Give each numbered level (1–26) a human name and short name saved in your workspace for Matrix, Destinations, and Salvos."],
    ],
    todo: "Press Refresh names in the header to load controller labels, and name your levels on the Levels sheet.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: {
      target: "add-action",
      rows: [["CAM 1"], ["MON 1"], ["LOCK 1"]],
    },
    title: "Add an Evertz Quartz action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your Evertz Quartz module. New columns start collapsed to SRC / DST, Action, and Enabled; expand for Levels, Direct SRC, Direct DST, Feedback, and Feedback Color.",
    todo: "In Button Matrix, press + Action and select your Evertz Quartz module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Evertz Quartz — Program",
      target: "action",
      columns: BUTTON_MATRIX_COLLAPSED_COLUMNS,
      rows: [
        ["=K1", "1", "Select SRC — Program", "✓"],
        ["=K2", "1,2,3", "Select DST — Program", "✓"],
        ["TAKE", "", "Take — Program", "✓"],
        ["GRP ON", "", "Group On/Off — Program", "✓"],
        ["SHOW OPEN", "Show Open", "Recall Salvo — Program", "✓"],
      ],
      actionList: [
        {
          heading: "Program (group)",
          items: [
            "Select SRC — Program",
            "Select DST — Program",
            "Take — Program",
            "Group On/Off — Program",
            "Recall Salvo — Program",
          ],
          selected: "Select SRC — Program",
        },
        {
          heading: "Module",
          items: [
            "Direct Route",
            "Lock Destination",
            "Unlock Destination",
            "Recall Router Salvo",
            "Refresh Router Names",
          ],
        },
      ],
    },
    title: "Grouped actions & destination cycles",
    tag: "Action",
    summary:
      "Grouped actions operate inside one routing group using one-based Quartz interface addresses (within your configured source/destination range).",
    items: [
      ["Select SRC / Select DST", "Select SRC picks one source (optional Levels). Select DST picks one destination or a 2–5 destination cycle (Press wraps; Rotate Left/Right stop; Rotate Wrap wraps; cycling never Auto Takes)."],
      ["Take & Group On/Off", "Take routes the group's staged source/destination or held Hubble salvo on the specified Levels. Group On/Off toggles local group state without sending a command (works while disabled)."],
      ["Recall Salvo", "Recalls a Hubble salvo by name from the Salvos tab (immediate with Automatic Take On, or held in amber until Take)."],
    ],
    todo: "Assign grouped routing and Hubble salvo actions on your Button Matrix rows.",
  },
  {
    id: "matrix-module-actions",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Evertz Quartz — Module",
      target: "action",
      columns: BUTTON_MATRIX_MODULE_COLUMNS,
      rows: [
        ["BARS → MON", "", "Direct Route", "10", "1", "1-4"],
        ["LOCK 1", "1", "Lock Destination", "", "", ""],
        ["UNLOCK 1", "1", "Unlock Destination", "", "", ""],
        ["QZ SALVO 1", "1", "Recall Router Salvo", "", "", ""],
        ["REFRESH", "", "Refresh Router Names", "", "", ""],
      ],
    },
    title: "Direct Route, Locks, Router Salvos & Levels syntax",
    tag: "Module actions",
    summary:
      "Quartz adds destination locking and built-in system salvo recall alongside Direct Route and Refresh Router Names.",
    items: [
      ["Levels syntax", "Leave Levels blank to route every configured level, or enter comma-separated numbers and inclusive ranges such as 1,2 or 1-4 (1=V, 2=A, 3=B…)."],
      ["Lock Destination / Unlock Destination", "Enter the destination number in SRC / DST. Applies to the whole destination without a level letter."],
      ["Recall Router Salvo", "Recalls AN65 system salvo slot 1–32 (enter 1–32 in SRC / DST); Hubble refreshes routes after controller acknowledgement."],
      ["Direct Route & Refresh Names", "Direct Route bypasses groups/Automatic Take. Refresh Router Names explicitly fetches controller labels (.RS/.RD)."],
    ],
    todo: "Expand the router column to set Levels, Direct SRC, or Direct DST.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Evertz Quartz — Feedback",
      target: "color",
      columns: BUTTON_MATRIX_FEEDBACK_COLUMNS,
      rows: [
        ["1", "Select SRC — Program", "✓", "#37A65B"],
        ["1,2,3", "Select DST — Program", "✓", "#FF0000 · #0000FF · #FFFF00"],
        ["GRP ON", "Group On/Off — Program", "✓", "#334155 | #37A65B"],
        ["Show Open", "Recall Salvo — Program", "✓", "#37A65B"],
      ],
    },
    title: "Feedback & tally colors",
    tag: "Feedback Color",
    summary:
      "Feedback starts On (green #37A65B) and can be toggled per action in the Feedback column. Tally lights only on confirmed Quartz readback across all applicable levels.",
    items: [
      ["Confirmed vs staged", "Select SRC, Take, Direct Route, and Recall Salvo light in Feedback Color when confirmed readback matches; staged picks and held Hubble salvos light amber until confirmed."],
      ["Select DST & Group On/Off", "Select DST uses a 5-color cycle palette (#FF0000, #0000FF, #FFFF00, #00FF00, #FF7600). Group On/Off accepts one On color or an Off | On pair (#334155 | #37A65B)."],
      ["Peer exchange", "Publishes router v1 and routes v1 so peer modules such as TSL Tally confirm routes automatically."],
    ],
    todo: "Adjust Feedback and Feedback Color per key in the expanded Button Matrix column.",
  },
  {
    id: "troubleshooting",
    stepId: "troubleshooting",
    title: "Troubleshooting checklist",
    summary: "Quick checks when connecting or routing on an Evertz Quartz / MAGNUM interface:",
    items: [
      ["Stuck Connecting / no .A reply", "Check the Quartz TCP port—port 23 is a legacy default; EQX often uses 4000–4003 and MAGNUM uses its configured Quartz interface port. Confirm macOS Local Network permission."],
      ["Only numeric labels appear", "Quartz connections start with numeric names by design. Press Refresh names in the header (or run Refresh Router Names); minimal controllers without .RS/.RD stay numeric."],
      ["Wrong levels route or reject (.E)", "Confirm Quartz level system (8-level, 16-level, or MAGNUM) and Levels count match your controller/MAGNUM profile (1=V, 2=A, 3=B…)."],
      ["Names tab says renaming is unavailable", "Quartz source/destination names are read-only from Hubble until hardware rename verification is complete. Workspace-local Levels remain editable."],
      ["Route refused or destination shows Locked/Owned", "Check lock tags in Matrix or unlock the destination (note Owned reports the owning panel address, which may not be Hubble)."],
    ],
    todo: "Press Done to close this tour—reopen Setup tour from the header anytime.",
  },
];

/** Complete in-module Setup tour configuration for Evertz Quartz. */
export const QUARTZ_SETUP_GUIDE: RouterSetupGuide = {
  buttonLabel: "Setup tour",
  buttonTip: "Walk through setting up Evertz Quartz, one part of the page at a time",
  steps: QUARTZ_SETUP_STEPS,
  stops: QUARTZ_SETUP_STOPS,
};
