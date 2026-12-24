import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type {
  RouterSetupGuide,
  RouterSetupGuideStep,
  RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the Blackmagic Videohub in-module Setup tour. */
export const VIDEOHUB_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
  {
    id: "connection",
    title: "Connection & prerequisites",
    done: (connection) => connection.status === "connected",
  },
  { id: "groups", title: "Routing groups & key text" },
  { id: "routes", title: "Routes tab (Matrix & Destinations)" },
  { id: "salvos", title: "Salvos tab" },
  { id: "names", title: "Names tab" },
  { id: "matrix-actions", title: "Button Matrix actions & feedback" },
  { id: "troubleshooting", title: "Troubleshooting" },
];

/** Summarizes live Blackmagic Videohub connection state for the Setup tour status line. */
export function formatVideohubConnectionStatus(connection: ConnectionView): string {
  const mode = connection.simulated
    ? "Simulated Videohub (in-memory, no network traffic)"
    : `${connection.host || "No host set"}:${String(connection.port)}`;
  const sources =
    connection.effectiveSourceCount ?? connection.detectedSourceCount ?? connection.sourceLimit;
  const dests =
    connection.effectiveDestinationCount ??
    connection.detectedDestinationCount ??
    connection.destinationLimit;
  const size =
    sources != null && dests != null
      ? `${String(sources)} inputs, ${String(dests)} outputs`
      : "Auto-detected dimensions";
  const model = connection.modelName ? `${connection.modelName} · ` : "";
  return `${connection.name} · ${model}${mode} · ${size} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatVideohubAutomaticTakeStatus(automaticTake: boolean): string {
  return automaticTake
    ? "Router page Automatic Take is On: picks on the Routes tab route immediately."
    : "Router page Automatic Take is Off: picks stage in amber until you press Take.";
}

const BUTTON_MATRIX_COLLAPSED_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 140 },
  { id: "action", label: "Action", width: 175 },
  { id: "enabled", label: "Enabled", width: 76 },
] as const;

const BUTTON_MATRIX_DIRECT_COLUMNS = [
  { id: "action", label: "Action", width: 165 },
  { id: "direct-src", label: "Direct SRC", width: 120 },
  { id: "direct-dst", label: "Direct DST", width: 120 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 120 },
  { id: "action", label: "Action", width: 170 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 136 },
] as const;

/** All stops of the Blackmagic Videohub Setup tour, in setup order. */
export const VIDEOHUB_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: [".router-settings-connect", ".router-settings-connection"],
    title: "Prerequisites & Simulated mode",
    tag: "Connect to",
    summary: (connection) =>
      "Hubble controls Blackmagic Videohub routers over plain TCP using the Videohub Ethernet protocol (default port 9990) on a trusted production LAN—allow macOS Local Network permission when prompted. Addresses in Hubble are one-based (input/output 1 maps to Videohub protocol index 0)." +
      (connection.simulated
        ? " This connection is currently in Simulated mode (stand-in Videohub inside Hubble, zero network traffic)."
        : " Switch to Simulator at any time to test routing, salvos, and label editing offline."),
    items: [
      ["Videohub Ethernet (TCP 9990)", "Plain TCP without TLS or authentication. Connect only across a trusted LAN or management network."],
      ["Single video plane", "Covers ordinary video inputs routed to ordinary video outputs (one implicit Video plane, no Levels field). Monitoring, RS-422, and processing planes are not controlled."],
      ["Hardware-detected sizing", "Videohub reports its actual input/output dimensions on connect; Hubble treats hardware dimensions as authoritative."],
    ],
    status: (connection) => formatVideohubConnectionStatus(connection),
    todo: "Choose Router for a physical Videohub, or Simulator to test offline.",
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
    title: "Address, Max sizing & timing",
    tag: "Connection settings",
    summary:
      "Set the Videohub hostname/IP and port (default 9990). Leave Sources to load and Destinations to load blank (Max) to use every input and output reported by the router; entering a smaller number (1–65536) applies a local cap (`min(detected, cap)`).",
    items: [
      ["Host or IP & Port", "Hostname or IP (1–253 chars) and TCP port 1–65535 (default 9990)."],
      ["Sources / Destinations to load", "Blank (Max) uses all hardware-reported ports. If a local cap exceeds the router's detected count, Hubble uses the detected range and warns without blocking."],
      ["Request timeout / Reconnect delay", "Request timeout 100–10000 ms (default 1000 ms); Reconnect delay 100–60000 ms (default 2000 ms). Edits wait for Save and reconnect (with Undo while the page stays open)."],
    ],
    status: (connection) => formatVideohubConnectionStatus(connection),
    todo: "Check your host, port 9990, and blank Max sizing, then press Save and reconnect if changed.",
  },
  {
    id: "routing-groups-and-auto-take",
    stepId: "groups",
    tab: "settings",
    selectors: [".router-settings-routing"],
    title: "Routing groups & Automatic Take",
    tag: "Routing and keys",
    summary:
      "Create up to 64 named routing groups (for example, Program, Preview, Aux). Each group keeps its own selected destination, staged source, local On/Off state, and its own Button Matrix Automatic Take switch—independent from the Router page's Automatic Take switch, which starts Off.",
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
      "In the Button Matrix, point a button's Text Line 1 or Text Line 2 at that row's own SRC / DST cell with a simple formula (for example, =K5). The key displays the live Videohub input or output label—or the currently selected destination on a switch—and updates automatically when renamed.",
    items: [
      ["Number with the name on keys", "Turn on to prepend the one-based port number (for example, 6 CAM 1). The cell continues to store the numeric address."],
      ["Offline fallback", "While the Videohub is offline, keys fall back to the formula's calculated text."],
    ],
    todo: "Toggle Number with the name on keys if you want port numbers shown before labels.",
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
      "The Routes tab offers Matrix and Destinations views (right-click Router in the sidebar to open Matrix, Destinations, Salvos, or Names in its own standalone window). In Matrix, outputs run down and inputs run across; press or drag across crosspoints to route (with page Automatic Take on) or stage (with it off).",
    items: [
      ["Authoritative readback & locks", "Routes succeed only on confirmed Videohub readback—never ACK alone. Hubble reads output locks and blocks writes to destinations locked by another client (Hubble does not change locks)."],
      ["Disconnect safety", "On disconnect, Hubble clears confirmed route and tally state, fails queued/in-flight writes, and never replays interrupted commands after reconnection."],
    ],
    status: (_connection, automaticTake) => formatVideohubAutomaticTakeStatus(automaticTake),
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
      "Destinations lists each Videohub output with its current input in a Hubble sheet. Type input numbers or labels, copy/paste, Delete, and drag fill handles (+ counts up, − counts down, C copies) just like the Button Matrix.",
    status: (_connection, automaticTake) => formatVideohubAutomaticTakeStatus(automaticTake),
    todo: "Edit any destination cell to stage or route an input, then press Take to commit staged routes.",
  },
  {
    id: "salvos-tab",
    stepId: "salvos",
    tab: "salvos",
    selectors: [".router-salvo-workspace", '[data-hubble-key="salvo-recall"]'],
    title: "Salvos tab",
    tag: "Salvos",
    summary:
      "Blackmagic Videohub hardware has no built-in salvos, so Hubble stores workspace salvos in the router-salvos document so they travel with workspace exports and imports. Edit salvos in Destinations or Matrix without touching the live router.",
    items: [
      ["On router indicator", "Shows On router when every route in the salvo matches current Videohub state, or reports how many outputs match."],
      ["Safe Recall & locks", "Recall skips outputs locked by another client, sends routes with expected-source checks, and reports any per-destination outcome cleanly."],
      ["Trigger from keys", "Recall any saved salvo from a deck key using the grouped Recall Salvo action in the Button Matrix."],
    ],
    todo: "Create a salvo with + New salvo, add its routes, and press Recall when ready.",
  },
  {
    id: "names-tab",
    stepId: "names",
    tab: "names",
    selectors: [".router-names-workspace", '[data-hubble-key="names-send"]'],
    title: "Names tab — input & output labels",
    tag: "Names",
    summary:
      "Sources and Destinations appear side by side with their Videohub input and output labels (up to 128 characters). Renaming writes directly to the Videohub over its Ethernet control protocol so hardware panels and other controllers see the updated names immediately.",
    items: [
      ["Staged edits", "Typed edits stay highlighted in amber until you press Rename on router; Clear changes discards staged edits."],
      ["External renames", "Labels changed from Blackmagic Videohub Setup or another controller appear live and can also be reloaded anytime with Refresh names in the header."],
    ],
    todo: "Type updated input or output labels and press Rename on router.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: {
      target: "add-action",
      rows: [["CAM 1"], ["PGM MON"], ["TAKE"]],
    },
    title: "Add a Blackmagic Videohub action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your Blackmagic Videohub module. New columns start collapsed to SRC / DST, Action, and Enabled; expand the column for Direct SRC, Direct DST, Feedback, and Feedback Color.",
    todo: "In Button Matrix, press + Action and select your Blackmagic Videohub module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Blackmagic Videohub — Program",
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
          items: ["Direct Route", "Refresh Router Names"],
        },
      ],
    },
    title: "Grouped actions & destination cycles",
    tag: "Action",
    summary:
      "Grouped actions run inside one routing group using one-based Videohub addresses (within detected/capped dimensions).",
    items: [
      ["Select SRC / Select DST", "Select SRC picks one input (Auto Takes or stages). Select DST picks one output or an ordered cycle of 2–5 outputs (Press wraps; Rotate Left/Right stop at ends; Rotate Wrap wraps; cycling never Auto Takes)."],
      ["Take & Group On/Off", "Take commits the group's staged source/destination or held salvo. Group On/Off toggles local group state without sending a command (works while disabled; Off clears staged picks)."],
      ["Recall Salvo", "Recalls a Hubble salvo by name from the Salvos tab (immediate with Automatic Take On, or held in amber until Take)."],
    ],
    todo: "Assign Select SRC, Select DST, Take, Group On/Off, or Recall Salvo rows in your routing group.",
  },
  {
    id: "matrix-direct-actions",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Blackmagic Videohub — Module",
      target: "action",
      columns: BUTTON_MATRIX_DIRECT_COLUMNS,
      rows: [
        ["BARS → MON 1", "Direct Route", "12", "1"],
        ["REFRESH", "Refresh Router Names", "", ""],
      ],
    },
    title: "Direct Route & Refresh Router Names",
    tag: "Module actions",
    summary:
      "Module-wide actions bypass routing groups and execute immediately.",
    items: [
      ["Direct Route", "Routes Direct SRC to Direct DST immediately, bypassing routing groups, Group On/Off, and Automatic Take."],
      ["Refresh Router Names", "Reloads input and output labels from the Videohub without changing dimensions or staged routing state."],
    ],
    todo: "Expand the router column whenever you need Direct SRC or Direct DST.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Blackmagic Videohub — Feedback",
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
      "Feedback starts On (green #37A65B) and can be toggled per action in the Feedback column. Tally reflects authoritative Videohub readback, including external route changes.",
    items: [
      ["Confirmed vs staged", "Select SRC, Take, Direct Route, and Recall Salvo light in Feedback Color when confirmed readback matches; staged picks and held salvos light amber until confirmed."],
      ["Select DST & Group On/Off", "Select DST uses a 5-color cycle palette (#FF0000, #0000FF, #FFFF00, #00FF00, #FF7600). Group On/Off accepts one On color or an Off | On pair (#334155 | #37A65B)."],
      ["Peer exchange", "Publishes router v1 and routes v1 so peer modules such as TSL Tally confirm routes automatically."],
    ],
    todo: "Customize Feedback and Feedback Color per key in the expanded Button Matrix column.",
  },
  {
    id: "troubleshooting",
    stepId: "troubleshooting",
    title: "Troubleshooting checklist",
    summary: "Quick checks when connecting, routing, or renaming on a Blackmagic Videohub:",
    items: [
      ["Stuck Connecting / Reconnecting", "Verify the Videohub IP address, TCP port 9990, macOS Local Network permission for Hubble, and LAN firewall rules."],
      ["Route refused on locked output", "Hubble reads Videohub output locks and blocks writes to outputs locked by another client. Unlock the output from Videohub Control or the panel holding the lock."],
      ["Out-of-range warning after swapping frames", "Hubble validates against hardware-detected dimensions. If a smaller Videohub replaces a larger one, clear or adjust out-of-range button addresses."],
      ["Button does not change the route", "Check Status and Last Result in Button Matrix and Status Log: verify Connected, group On, address within detected range, and Take pressed when Automatic Take is Off."],
    ],
    todo: "Press Done to close this tour—reopen Setup tour from the header anytime.",
  },
];

/** Complete in-module Setup tour configuration for Blackmagic Videohub. */
export const VIDEOHUB_SETUP_GUIDE: RouterSetupGuide = {
  buttonLabel: "Setup tour",
  buttonTip: "Walk through setting up Blackmagic Videohub, one part of the page at a time",
  steps: VIDEOHUB_SETUP_STEPS,
  stops: VIDEOHUB_SETUP_STOPS,
};
