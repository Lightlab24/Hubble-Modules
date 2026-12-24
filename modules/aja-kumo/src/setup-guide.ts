import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type {
  RouterSetupGuide,
  RouterSetupGuideStep,
  RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the AJA KUMO in-module Setup tour. */
export const KUMO_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
  {
    id: "connection",
    title: "Connection & prerequisites",
    done: (connection) => connection.status === "connected",
  },
  { id: "groups", title: "Routing groups & key text" },
  { id: "routes", title: "Routes tab (Matrix & Destinations)" },
  { id: "salvos", title: "Salvos tab (Hubble & AJA 1–8)" },
  { id: "names", title: "Names tab (Line 1 & Line 2)" },
  { id: "matrix-actions", title: "Button Matrix actions & feedback" },
  { id: "troubleshooting", title: "Troubleshooting" },
];

/** Summarizes live AJA KUMO connection state for the Setup tour status line. */
export function formatKumoConnectionStatus(connection: ConnectionView): string {
  const mode = connection.simulated
    ? "Simulated AJA KUMO (in-memory, no network traffic)"
    : `${connection.host || "No host set"}:${String(connection.port)}`;
  const sources =
    connection.effectiveSourceCount ?? connection.detectedSourceCount ?? connection.sourceLimit;
  const dests =
    connection.effectiveDestinationCount ??
    connection.detectedDestinationCount ??
    connection.destinationLimit;
  const size =
    sources != null && dests != null
      ? `${String(sources)} sources, ${String(dests)} destinations`
      : "Auto-detected dimensions";
  const model = connection.modelName ? `${connection.modelName} · ` : "";
  return `${connection.name} · ${model}${mode} · ${size} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatKumoAutomaticTakeStatus(automaticTake: boolean): string {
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
  { id: "src-dst", label: "SRC / DST", width: 110 },
  { id: "action", label: "Action", width: 175 },
  { id: "direct-src", label: "Direct SRC", width: 110 },
  { id: "direct-dst", label: "Direct DST", width: 110 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 120 },
  { id: "action", label: "Action", width: 170 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 136 },
] as const;

/** All stops of the AJA KUMO Setup tour, in setup order. */
export const KUMO_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: [".router-settings-connect", ".router-settings-connection"],
    title: "Prerequisites & Simulated mode",
    tag: "Connect to",
    summary: (connection) =>
      "Hubble controls AJA KUMO routers over HTTP (default port 80) with event polling and optional login cookies on a trusted production LAN—allow macOS Local Network permission when prompted. Always enter the router's own IP address, not a KUMO remote control panel such as a CP2." +
      (connection.simulated
        ? " This connection is currently in Simulated mode (stand-in KUMO inside Hubble, zero network traffic)."
        : " Switch to Simulator at any time to test routing, salvos, and two-line naming offline."),
    items: [
      ["HTTP control (TCP 80)", "Plain HTTP REST + event polling on a trusted LAN. Optional password authenticates via /authenticator/login with session cookies kept in memory."],
      ["Router address only", "Point Hubble at the KUMO router itself. A KUMO control panel (such as CP2) holds no routes and is reported as a panel rather than a router."],
      ["Single-level router", "AJA KUMO routes one SDI video plane, so there is no Levels field or Levels sheet."],
    ],
    status: (connection) => formatKumoConnectionStatus(connection),
    todo: "Choose Router for a physical AJA KUMO, or Simulator to test offline.",
  },
  {
    id: "connection-settings",
    stepId: "connection",
    tab: "settings",
    selectors: [
      '.router-settings-connection .router-settings-fields[data-group="address"]',
      ".router-settings-password",
      ".router-settings-connection",
    ],
    title: "Address, password, Max sizing & timing",
    tag: "Connection settings",
    summary:
      "Configure the KUMO host/IP, HTTP port (default 80), optional caps, and timeouts. Leave Sources to load and Destinations to load blank (Max) to use the router's automatically detected dimensions (1–64). If the KUMO requires a password, set it in Module Connections—secrets never leave the host to a page.",
    items: [
      ["Host or IP & Port", "Router hostname or IP (1–253 chars) and HTTP port 1–65535 (default 80)."],
      ["Password (Module Connections)", "Optional secret kept in Module Connections. Use Open Module Connections on this tab whenever you need to set or change it."],
      ["Sources / Destinations to load", "Blank (Max) uses every detected input or output (up to 64). A smaller number (1–64) caps the loaded catalog from 1 through that number."],
      ["Request timeout / Reconnect delay", "Request timeout 100–10000 ms (default 3000 ms); Reconnect delay 100–60000 ms (default 5000 ms). Edits wait for Save and reconnect (with Undo while the page stays open)."],
    ],
    status: (connection) => formatKumoConnectionStatus(connection),
    todo: "Verify the router IP, port 80, blank Max bounds, and Module Connections password if authentication is enabled.",
  },
  {
    id: "routing-groups-and-auto-take",
    stepId: "groups",
    tab: "settings",
    selectors: [".router-settings-routing"],
    title: "Routing groups & Automatic Take",
    tag: "Routing and keys",
    summary:
      "Create up to 64 named routing groups (for example, Program, Preview, Aux). Each group keeps its own selected destination, staged source, local On/Off state, and its own Button Matrix Automatic Take switch—separate from the Router page's Automatic Take switch, which starts Off.",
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
      "In the Button Matrix, set a button's Text Line 1 or Text Line 2 to a simple formula referencing that row's own SRC / DST cell (for example, =K5). The key displays the KUMO's combined two-line label—or the currently selected destination on a switch—and updates automatically when renamed.",
    items: [
      ["Number with the name on keys", "Turn on to prepend the numeric address (for example, 6 CAM 1). The cell continues to store the numeric address."],
      ["Offline fallback", "While the KUMO is offline, keys fall back to the formula's calculated text."],
    ],
    todo: "Toggle Number with the name on keys if you want input/output numbers ahead of labels.",
  },
  {
    id: "routes-matrix",
    stepId: "routes",
    tab: "routes",
    view: "patch",
    selectors: [".router-matrix", ".router-tab-row"],
    title: "Routes tab — Matrix view",
    tag: "Matrix",
    summary:
      "The Routes tab offers Matrix and Destinations views (right-click Router in the sidebar to open Matrix, Destinations, Salvos, or Names in its own standalone window). In Matrix, destinations run down and sources run across; press or drag across crosspoints to route (with page Automatic Take on) or stage (with it off).",
    items: [
      ["Authoritative readback & locks", "Routes confirm only on router readback, never acknowledgement alone. Output locks are read during sync, every 30 s, and before routing—locked destinations reject writes (Hubble does not change KUMO locks)."],
      ["Disconnect safety", "On disconnect, Hubble clears live route feedback, fails queued/in-flight routes, and never replays interrupted commands after reconnection."],
    ],
    status: (_connection, automaticTake) => formatKumoAutomaticTakeStatus(automaticTake),
    todo: "Click or drag crosspoints in Matrix (and press Take when page Automatic Take is Off).",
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
      "Destinations lists each KUMO output with its current source in a Hubble sheet. Type source numbers or names, copy/paste, Delete, and drag fill handles (+ counts up, − counts down, C copies) just like the Button Matrix.",
    status: (_connection, automaticTake) => formatKumoAutomaticTakeStatus(automaticTake),
    todo: "Edit any destination cell to stage or route a source, then press Take to commit staged routes.",
  },
  {
    id: "salvos-tab",
    stepId: "salvos",
    tab: "salvos",
    selectors: [".router-salvo-workspace", '[data-hubble-key="salvo-recall"]'],
    title: "Salvos tab — Hubble salvos & AJA salvos 1–8",
    tag: "Salvos",
    summary:
      "The Salvos tab shows two sections: Hubble's own salvos (stored in the router-salvos workspace document so they travel with workspace exports) and AJA salvos 1–8 stored inside the KUMO itself.",
    items: [
      ["Hubble salvos", "Build and edit in Destinations or Matrix without touching the live router. Shows On router when every route matches, skips locked outputs on Recall, and recalls via the grouped Recall Salvo key."],
      ["AJA salvos 1–8 (recall only)", "Lists the router's 8 built-in presets by their KUMO names (unnamed slots show Salvo 1–8). Recalling an AJA salvo executes on the router (including outputs outside Hubble's caps) and Hubble then reads back live routes."],
    ],
    todo: "Create workspace salvos with + New salvo, or pick an AJA salvo 1–8 and press Recall.",
  },
  {
    id: "names-tab",
    stepId: "names",
    tab: "names",
    selectors: [".router-names-workspace", '[data-hubble-key="names-send"]'],
    title: "Names tab — Line 1 & Line 2 editing",
    tag: "Names",
    summary:
      "Sources and Destinations appear side by side with Line 1, Line 2, and a read-only On keys and lists column previewing the combined label. Each line is limited to 8 characters (matching AJA KUMO firmware limits).",
    items: [
      ["Staged edits", "Typed Line 1 / Line 2 edits stay highlighted in amber until you press Rename on router, which writes the changed lines directly to the KUMO over HTTP."],
      ["External renames & missing names", "Press Refresh names in the header to reload labels changed elsewhere. If firmware refuses a label read (HTTP 404/406), that entry falls back to its number without interrupting routing."],
    ],
    todo: "Edit Line 1 or Line 2 (up to 8 characters each) and press Rename on router.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: {
      target: "add-action",
      rows: [["CAM 1"], ["MON 1"], ["SALVO 1"]],
    },
    title: "Add an AJA KUMO action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your AJA KUMO module. New columns start collapsed to SRC / DST, Action, and Enabled; expand the column for Direct SRC, Direct DST, Feedback, and Feedback Color.",
    todo: "In Button Matrix, press + Action and select your AJA KUMO module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "AJA KUMO — Program",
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
          items: ["Direct Route", "Recall Router Salvo", "Refresh Router Names"],
        },
      ],
    },
    title: "Grouped actions & destination cycles",
    tag: "Action",
    summary:
      "Grouped actions run inside one routing group using one-based KUMO addresses (1–64 within detected/capped dimensions).",
    items: [
      ["Select SRC / Select DST", "Select SRC picks one input (Auto Takes or stages). Select DST picks one output or an ordered cycle of 2–5 outputs (Press wraps; Rotate Left/Right stop at ends; Rotate Wrap wraps; cycling never Auto Takes)."],
      ["Take & Group On/Off", "Take routes the group's staged source/destination or held Hubble salvo. Group On/Off toggles local group state without sending a command (works while disabled; Off clears staged picks)."],
      ["Recall Salvo", "Recalls a Hubble salvo by name from the Salvos tab (immediate with Automatic Take On, or held in amber until Take)."],
    ],
    todo: "Assign grouped routing and Hubble salvo actions on your Button Matrix rows.",
  },
  {
    id: "matrix-module-actions",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "AJA KUMO — Module",
      target: "action",
      columns: BUTTON_MATRIX_MODULE_COLUMNS,
      rows: [
        ["BARS → MON", "", "Direct Route", "16", "1"],
        ["KUMO S1", "1", "Recall Router Salvo", "", ""],
        ["REFRESH", "", "Refresh Router Names", "", ""],
      ],
    },
    title: "Direct Route, Recall Router Salvo & Refresh Names",
    tag: "Module actions",
    summary:
      "Module-wide actions do not use a routing group and execute immediately.",
    items: [
      ["Direct Route", "Routes Direct SRC to Direct DST immediately, bypassing routing groups, Group On/Off, and Automatic Take."],
      ["Recall Router Salvo", "Recalls one of the KUMO's own 8 saved presets (enter slot 1–8 in SRC / DST). Affects outputs beyond Hubble caps; ordinary route feedback updates after readback (no separate active-salvo tally)."],
      ["Refresh Router Names", "Reloads Line 1 / Line 2 labels and router salvo names without changing any route."],
    ],
    todo: "Use Recall Router Salvo for built-in KUMO presets 1–8 and Recall Salvo for Hubble workspace salvos.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "AJA KUMO — Feedback",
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
      "Feedback starts On (green #37A65B) and can be toggled per action in the Feedback column. Tally lights only on confirmed KUMO readback, including routes changed from front panels or web UI.",
    items: [
      ["Confirmed vs staged", "Select SRC, Take, Direct Route, and Recall Salvo light in Feedback Color when confirmed readback matches; staged picks and held Hubble salvos light amber until confirmed."],
      ["Select DST & Group On/Off", "Select DST uses a 5-color cycle palette (#FF0000, #0000FF, #FFFF00, #00FF00, #FF7600). Group On/Off accepts one On color or an Off | On pair (#334155 | #37A65B)."],
      ["Peer exchange", "Publishes router v1 and routes v1 so peer modules such as TSL Tally confirm routes automatically."],
    ],
    todo: "Customize Feedback and Feedback Color in the expanded Button Matrix column.",
  },
  {
    id: "troubleshooting",
    stepId: "troubleshooting",
    title: "Troubleshooting checklist",
    summary: "Quick checks when connecting, routing, or renaming on an AJA KUMO:",
    items: [
      ["Reported as KUMO Remote Control Panel (CP2)", "You entered a control panel's IP instead of the router's IP. Control panels hold no routes—enter the KUMO router's own address."],
      ["Authentication / HTTP 401 or 406", "If the KUMO has a password set, enter it in Module Connections (not on the Router page). Verify TCP port 80 and macOS Local Network permission."],
      ["Route refused on locked destination", "Hubble reads KUMO output locks and blocks writes to locked destinations. Unlock the output from the KUMO web UI or front panel."],
      ["Rename refused (> 8 characters)", "AJA KUMO button labels allow at most 8 characters per line (Line 1 and Line 2 independently)."],
      ["Button does not change the route", "Check Status and Last Result in Button Matrix and Status Log: verify Connected, group On, address within detected/capped range, and Take pressed when Automatic Take is Off."],
    ],
    todo: "Press Done to close this tour—reopen Setup tour from the header anytime.",
  },
];

/** Complete in-module Setup tour configuration for AJA KUMO. */
export const KUMO_SETUP_GUIDE: RouterSetupGuide = {
  buttonLabel: "Setup tour",
  buttonTip: "Walk through setting up AJA KUMO, one part of the page at a time",
  steps: KUMO_SETUP_STEPS,
  stops: KUMO_SETUP_STOPS,
};
