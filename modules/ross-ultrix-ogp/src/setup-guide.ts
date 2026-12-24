import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import type {
  RouterSetupGuide,
  RouterSetupGuideStep,
  RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the Ross Ultrix OGP in-module Setup tour. */
export const ROSS_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
  {
    id: "connection",
    title: "Connection & prerequisites",
    done: (connection) => connection.status === "connected",
  },
  { id: "groups", title: "Routing groups & key text" },
  { id: "routes", title: "Routes tab (Matrix & Destinations)" },
  { id: "salvos", title: "Salvos tab" },
  { id: "names", title: "Names & Levels tab" },
  { id: "matrix-actions", title: "Button Matrix actions & feedback" },
  { id: "troubleshooting", title: "Troubleshooting" },
];

/** Summarizes live connection state for the Setup tour's status line. */
export function formatRossConnectionStatus(connection: ConnectionView): string {
  const mode = connection.simulated
    ? "Simulated Ultrix (in-memory, no network traffic)"
    : `${connection.host || "No host set"}:${String(connection.port)}`;
  const levels = "levels" in connection ? `${String(connection.levels)} levels` : "1 level";
  const detectedSources =
    "detectedSourceCount" in connection && connection.detectedSourceCount != null
      ? ` (${String(connection.detectedSourceCount)} reported)`
      : "";
  const detectedDests =
    "detectedDestinationCount" in connection && connection.detectedDestinationCount != null
      ? ` (${String(connection.detectedDestinationCount)} reported)`
      : "";
  return `${connection.name} · ${mode} · ${String(connection.sourceLimit)} sources${detectedSources}, ${String(connection.destinationLimit)} destinations${detectedDests}, ${levels} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatPageAutomaticTakeStatus(automaticTake: boolean): string {
  return automaticTake
    ? "Router page Automatic Take is On: picks on the Routes tab route immediately."
    : "Router page Automatic Take is Off: picks stage in amber until you press Take.";
}

const BUTTON_MATRIX_COLLAPSED_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 140 },
  { id: "action", label: "Action", width: 170 },
  { id: "enabled", label: "Enabled", width: 76 },
] as const;

const BUTTON_MATRIX_DIRECT_COLUMNS = [
  { id: "action", label: "Action", width: 150 },
  { id: "direct-src", label: "Direct SRC", width: 120 },
  { id: "direct-dst", label: "Direct DST", width: 120 },
  { id: "levels", label: "Levels", width: 92 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 120 },
  { id: "action", label: "Action", width: 165 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 136 },
] as const;

/** All stops of the Ross Ultrix OGP Setup tour, in setup order. */
export const ROSS_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: [".router-settings-connect", ".router-settings-connection"],
    title: "Prerequisites & Simulated mode",
    tag: "Connect to",
    summary: (connection) =>
      "Hubble controls Ross Ultrix routers over plain TCP OGP JSON (default port 5254) on a trusted production LAN—allow macOS Local Network permission when prompted. Renaming sources and destinations from the Names tab uses the Ultrix database web interface on HTTP port 8080 and requires the router's database to be in Auto Save mode." +
      (connection.simulated
        ? " This connection is currently in Simulated mode (152 × 152, 17 levels, no network traffic)."
        : " Switch to Simulator at any time to test routing, salvos, and renaming offline with a 152 × 152, 17-level stand-in."),
    items: [
      ["OGP control (TCP 5254)", "Required for live routing, route subscriptions, and source/destination/level catalogs. Unencrypted and unauthenticated like DashBoard—use on a trusted LAN."],
      ["Database API (HTTP 8080)", "Required only for renaming on the Names tab. Ultrix database must be in Auto Save mode (not protected or in DashBoard Cancel/Apply mode)."],
      ["Simulated mode", "Stand-in 152 × 152 Ultrix inside Hubble (Video + Audio 1–16) with zero network traffic."],
    ],
    status: (connection) => formatRossConnectionStatus(connection),
    todo: "Choose Router for a physical Ultrix frame, or Simulator to practice offline.",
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
    title: "Address, Max sizing, levels & timing",
    tag: "Connection settings",
    summary:
      "Set the Ultrix host/IP and port (default 5254), sizing, levels, and timeouts. Leave Sources to load and Destinations to load blank (Max, stored as 65536) to load every endpoint the router reports, virtual endpoints included—Hubble reads basicsources and basicdests whole in one request each and never times out on a larger bound.",
    items: [
      ["Host or IP & Port", "Hostname or IP (1–253 chars, required unless Simulated) and TCP port 1–65535 (default 5254)."],
      ["Sources / Destinations to load", "Blank (Max) loads the whole router; a smaller number (1–65536) caps from 1 through that number. Connections saved before 1.4.0 keep 152 until cleared."],
      ["Levels", "1–256 active levels on the router (default 17: Video + Audio 1–16). Click Name levels to label them locally."],
      ["Request timeout / Reconnect delay", "Request timeout 100–10000 ms (default 1000 ms); Reconnect delay 100–60000 ms (default 2000 ms). Edits wait for Save and reconnect (with Undo while the page stays open)."],
    ],
    status: (connection) => formatRossConnectionStatus(connection),
    todo: "Check your host, port 5254, blank Max bounds, and levels, then press Save and reconnect if changed.",
  },
  {
    id: "routing-groups-and-auto-take",
    stepId: "groups",
    tab: "settings",
    selectors: [".router-settings-routing"],
    title: "Routing groups & Automatic Take",
    tag: "Routing and keys",
    summary:
      "Routing groups are independent Button Matrix lanes (up to 64 per module, such as Program, Preview, and Aux). Each group keeps its own selected destination, staged source, levels, local On/Off state, and its own Button Matrix Automatic Take switch—separate from the Router page's Automatic Take switch, which starts Off.",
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
      "In the Button Matrix, point a button's Text Line 1 or Text Line 2 at that row's own SRC / DST cell with a simple formula (for example, =K5). The key displays the live router name for that source or destination—or the currently selected destination on a switch—and updates automatically whenever it is renamed.",
    items: [
      ["Number with the name on keys", "Turn on to prepend the numeric address (for example, 6 DIT 1). The cell continues to store the numeric address."],
      ["Offline fallback", "While the router is offline, the key falls back to the formula's calculated text. Hubble uses live cell text instead of Companion custom variables."],
    ],
    todo: "Toggle Number with the name on keys if you want addresses shown ahead of router labels.",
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
      "The Routes tab opens in Matrix or Destinations view (right-click Router in the sidebar to open Matrix, Destinations, Salvos, or Names in its own standalone window). In Matrix, destinations run down and sources run across; press or drag across crosspoints to route (with page Automatic Take on) or stage (with it off) on the levels ticked in Levels to change.",
    items: [
      ["Drag & Shift-drag", "Drag across crosspoints to route or stage each cell crossed; hold Shift while dragging to select a range. Pressing a row already staged from another source replaces it; Clear staged or a second press withdraws it."],
      ["Concurrent writes & limits", "One Take handles up to 256 routes and 4,096 crosspoints, issuing up to 32 destination writes in flight at once while keeping writes to the same destination strictly ordered."],
      ["Readback & dead-link detection", "Routes confirm only on router readback (never ACK alone). Silent links drop after ~7–8 s without replaying interrupted commands on reconnect."],
    ],
    status: (_connection, automaticTake) => formatPageAutomaticTakeStatus(automaticTake),
    todo: "Choose Levels to change, then click or drag crosspoints (and press Take when Automatic Take is Off).",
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
      "Destinations lists each output with its current source per level in a Hubble sheet. Type source numbers or names, copy/paste, Delete, and drag fill handles just like the Button Matrix.",
    items: [
      ["Fill handles", "Drag + to count up through source numbers (1, 2, 3…), − to count down, and C to copy."],
      ["Levels & zoom", "Fold the Sources lane to keep only the levels you watch, and pan/zoom each sheet independently with Hubble's zoom control."],
    ],
    status: (_connection, automaticTake) => formatPageAutomaticTakeStatus(automaticTake),
    todo: "Click any level cell to stage or route a source, then press Take to send staged routes.",
  },
  {
    id: "salvos-tab",
    stepId: "salvos",
    tab: "salvos",
    selectors: [".router-salvo-workspace", '[data-hubble-key="salvo-recall"]'],
    title: "Salvos tab",
    tag: "Salvos",
    summary:
      "Salvos are Hubble-saved sets of routes stored in the workspace's router-salvos document so they travel with workspace exports and imports. Edit salvos in either Destinations or Matrix view without touching the live router.",
    items: [
      ["On router indicator", "The salvo list shows On router when every route in the salvo matches live router state, or shows how many destinations currently match."],
      ["Safe Recall", "Recall sends every route together (automatically chunked past 256 routes / 4,096 crosspoints). Each route checks the expected source it replaces and re-reads/retries once if changed externally."],
      ["Trigger from keys", "Recall any saved salvo from a deck key using the grouped Recall Salvo action in the Button Matrix."],
    ],
    todo: "Create a salvo with + New salvo, populate its routes, and press Recall when ready.",
  },
  {
    id: "names-and-levels",
    stepId: "names",
    tab: "names",
    selectors: [".router-names-workspace", '[data-hubble-key="names-send"]'],
    title: "Names & Levels tab",
    tag: "Names & Levels",
    summary:
      "Sources and Destinations appear side by side (Number, Name, Description) alongside a workspace-local Levels sheet (Name and Short name, stored in router-level-names). Renaming sources or destinations writes directly to the Ultrix database over HTTP port 8080 so hardware panels, multiviewers, and switchers follow.",
    items: [
      ["Staged edits & conflict guard", "Typed edits stay staged in amber (showing was <current name>) until you press Rename on router; names cannot be blank, descriptions can. Before saving, Hubble re-reads each changed row and refuses the batch if another controller renamed it meanwhile."],
      ["Immediate visibility & external renames", "Hubble shows your new names across Routes, Matrix, and keys immediately while OGP lists catch up (~10 s). Press Refresh names in the header to pull renames made externally in DashBoard."],
      ["Database requirement", "Port 8080 must be reachable and the Ultrix database must be in Auto Save mode; otherwise routing over OGP continues normally and this tab explains why renaming is unavailable."],
    ],
    todo: "Type new source/destination names and press Rename on router, or label levels on the Levels sheet.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: {
      target: "add-action",
      rows: [["CAM 1"], ["PGM MON"], ["TAKE"]],
    },
    title: "Add a Ross Ultrix OGP action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your Ross Ultrix OGP module. New router columns start collapsed to SRC / DST, Action, and Enabled (in that order); expand the column to edit Levels, Direct SRC, Direct DST, Feedback, and Feedback Color. Multiple columns on one button run concurrently.",
    todo: "In Button Matrix, press + Action and select your Ross Ultrix OGP module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Ross Ultrix OGP — Program",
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
      "Grouped actions operate inside one routing group. Addresses are one-based (1–65536 within the loaded range) and pickers display number — label.",
    items: [
      ["Select SRC", "Picks one source (optional Levels). Routes immediately if the group's Automatic Take is On and a destination is selected; otherwise stages for Take."],
      ["Select DST", "Picks one destination, or an ordered cycle of 2–5 unique destinations (for example, 1,2,3). Press wraps; Rotate Left/Right stop at ends; Rotate Wrap wraps. Cycling never Auto Takes."],
      ["Take & Group On/Off", "Take commits the group's staged source/destination or held salvo. Group On/Off toggles local group state without sending a router command (works even while the module is disabled; Off clears staged picks)."],
      ["Recall Salvo", "Recalls a Hubble salvo by name from the Salvos tab: immediate with Automatic Take On, or held in amber until the group's Take runs."],
    ],
    todo: "Assign Select SRC, Select DST, Take, Group On/Off, or Recall Salvo rows in your routing group.",
  },
  {
    id: "matrix-direct-and-levels",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Ross Ultrix OGP — Module",
      target: "levels",
      columns: BUTTON_MATRIX_DIRECT_COLUMNS,
      rows: [
        ["BARS → MON 1", "Direct Route", "10", "1", ""],
        ["VID ONLY", "Direct Route", "2", "4", "1"],
        ["AUD 1–4", "Direct Route", "2", "4", "2-5"],
        ["REFRESH", "Refresh Router Names", "", "", ""],
      ],
    },
    title: "Direct Route, Refresh Names & Levels syntax",
    tag: "Levels",
    summary:
      "Module-wide actions do not depend on a routing group. Direct Route sends an immediate crosspoint, bypassing routing groups, Group On/Off, and Automatic Take. Refresh Router Names reloads OGP labels and Names tab lists without changing any route.",
    items: [
      ["Levels syntax", "Leave Levels blank to route every configured level on the module, or enter comma-separated numbers and inclusive ranges such as 1,2 or 1-4 (one-based, 1–256 within configured levels)."],
      ["Direct SRC / Direct DST", "Expand the router column to set Direct SRC and Direct DST on Direct Route rows."],
    ],
    todo: "Expand the column whenever you need Levels, Direct SRC, or Direct DST.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    stage: {
      laneHeader: "Ross Ultrix OGP — Feedback",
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
      "Feedback starts On (green #37A65B) and can be toggled per action in the Feedback column—unticking keeps the action working without lighting the key. Active tally lights only on confirmed router readback across all applicable levels.",
    items: [
      ["Confirmed vs staged", "Select SRC, Take, Direct Route, and Recall Salvo light in Feedback Color when confirmed router readback matches; staged picks and held salvos light amber until confirmed."],
      ["Select DST cycle palette", "Assigns one color per destination in a cycle (default #FF0000, #0000FF, #FFFF00, #00FF00, #FF7600)."],
      ["Group On/Off colors", "Accepts a single On color (Off uses base appearance) or an explicit Off | On pair such as #334155 | #37A65B."],
      ["Peer exchange", "Publishes router v1 and routes v1 so peer modules such as TSL Tally can confirm routes automatically without an approval prompt."],
    ],
    todo: "Adjust Feedback and Feedback Color per key in the expanded Button Matrix column.",
  },
  {
    id: "troubleshooting",
    stepId: "troubleshooting",
    title: "Troubleshooting checklist",
    summary:
      "Quick checks when connecting, renaming, or triggering routes from the Button Matrix:",
    items: [
      ["Stuck Connecting / Reconnecting", "Verify the Ultrix IP address, TCP port 5254, macOS Local Network permission for Hubble, and LAN firewall rules."],
      ["OGP value request timed out", "Leave Sources to load and Destinations to load blank (Max) so Hubble never requests past the frame's actual size. On slow links, increase Request timeout (ms)."],
      ["Names tab unavailable or blocked", "Confirm HTTP TCP port 8080 is reachable from this Mac and that the Ultrix database is in Auto Save mode (not protected or open in DashBoard Cancel/Apply mode)."],
      ["Rename refused (changed elsewhere)", "Another controller renamed that row after Hubble loaded the list. Review the name shown and retry if you want to overwrite it, or press Refresh names."],
      ["Button does not change the route", "Check Status and Last Result in Button Matrix and Status Log: confirm Connected, group On, addresses within loaded range, and Take pressed when Automatic Take is Off."],
    ],
    todo: "Press Done to close this tour—reopen Setup tour from the header whenever you need a refresher.",
  },
];

/** Complete in-module Setup tour configuration for Ross Ultrix OGP. */
export const ROSS_ULTRIX_SETUP_GUIDE: RouterSetupGuide = {
  buttonLabel: "Setup tour",
  buttonTip: "Walk through setting up Ross Ultrix OGP, one part of the page at a time",
  steps: ROSS_SETUP_STEPS,
  stops: ROSS_SETUP_STOPS,
};
