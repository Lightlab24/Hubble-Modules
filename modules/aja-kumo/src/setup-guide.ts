import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  formatLiveRouterSize,
  hydrateStageNames,
  pluralize,
  type RouterSetupGuide,
  type RouterSetupGuideStep,
  type RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the AJA KUMO in-module Setup tour. */
export const KUMO_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
  {
    id: "connection",
    title: "Connection & prerequisites",
    done: (ctx) => ctx.facts.connected,
  },
  {
    id: "groups",
    title: "Button Matrix groups & key text",
    done: (ctx) => ctx.facts.groupCount > 0,
  },
  {
    id: "routes",
    title: "Routes tab (Matrix & Destinations)",
    done: (ctx) => ctx.facts.connected,
  },
  {
    id: "salvos",
    title: "Salvos tab (Hubble & AJA 1–8)",
    done: (ctx) => ctx.facts.salvoCount > 0,
  },
  { id: "names", title: "Names tab (Line 1 & Line 2)" },
  {
    id: "matrix-actions",
    title: "Button Matrix actions & feedback",
    done: (ctx) => ctx.facts.matrixKeys > 0,
  },
  { id: "troubleshooting", title: "Troubleshooting" },
  {
    id: "press",
    title: "Press a key",
    done: (ctx) => ctx.facts.keyPressed,
  },
];

/** Summarizes live AJA KUMO connection state for the Setup tour status line. */
export function formatKumoConnectionStatus(connection: ConnectionView): string {
  const model = connection.modelName ? `${connection.modelName} · ` : "";
  if (connection.simulated) {
    return `${connection.name} · ${model}Simulated AJA KUMO (${formatLiveRouterSize(connection)}, no network traffic) · ${connection.status}.`;
  }
  const address = `${connection.host || "No host set"}:${String(connection.port)}`;
  return `${connection.name} · ${model}${address} · ${formatLiveRouterSize(connection)} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatKumoAutomaticTakeStatus(automaticTake: boolean): string {
  return automaticTake
    ? "Automatic Take on this page is On: picks on the Routes tab route at once."
    : "Automatic Take on this page is Off: picks stage in amber until you press Take.";
}

const BUTTON_MATRIX_COLLAPSED_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 120 },
  { id: "action", label: "Action", width: 224 },
  { id: "enabled", label: "Enabled", width: 76 },
] as const;

const BUTTON_MATRIX_MODULE_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 106 },
  { id: "action", label: "Action", width: 185 },
  { id: "direct-src", label: "Direct SRC", width: 112 },
  { id: "direct-dst", label: "Direct DST", width: 112 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 112 },
  { id: "action", label: "Action", width: 190 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 146 },
] as const;

/** All stops of the AJA KUMO Setup tour, in setup order. */
export const KUMO_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: ['[data-tour-target="connect-mode"]', ".router-settings-connect"],
    prefer: "below",
    title: "Prerequisites & Connect to mode",
    tag: "Connect to",
    summary: (ctx) =>
      "Hubble controls AJA KUMO routers over HTTP (default port 80) with event polling and optional login cookies on a trusted LAN—allow macOS Local Network permission when prompted. Always enter the router's own IP address, not a KUMO remote control panel such as a CP2." +
      (ctx.connection.simulated
        ? ` Running in Simulator right now (${formatLiveRouterSize(ctx.connection)}, zero network traffic).`
        : " Switch to Simulator anytime to test routing, salvos, and two-line naming offline."),
    items: [
      [
        "HTTP control (TCP 80)",
        "Plain HTTP REST + event polling on a trusted LAN. Optional password authenticates via /authenticator/login with session cookies kept in memory.",
      ],
      [
        "Router IP, not CP2 panel",
        "Point Hubble at the KUMO router itself. A KUMO control panel (CP2) holds no routes and is reported explicitly as a panel rather than a router.",
      ],
      [
        "Single-level SDI router",
        "AJA KUMO routes one SDI video plane, so there is no Levels field or Levels sheet.",
      ],
    ],
    status: (ctx) => formatKumoConnectionStatus(ctx.connection),
    todo: "Pick Router for a physical AJA KUMO, or Simulator to test offline.",
  },
  {
    id: "connection-settings",
    stepId: "connection",
    tab: "settings",
    targets: [
      '.router-settings-connection .router-settings-fields[data-group="address"]',
      ".router-settings-password",
      '.router-settings-connection .router-settings-fields[data-group="size"]',
      '.router-settings-connection .router-settings-fields[data-group="timing"]',
    ],
    selectors: [".router-settings-connection"],
    prefer: "right",
    title: "Address, password, Max sizing & timing",
    tag: "Connection settings",
    summary:
      "Set Host or IP, HTTP Port (default 80), optional sizing caps, and timeouts. Leave Sources to load and Destinations to load blank (Max) to use the router's automatically detected dimensions (1–64). If authentication is enabled, click Open Module Connections to set the Password secret.",
    items: [
      [
        "Host or IP & Port",
        "Router hostname or IP (1–253 chars) and HTTP port 1–65535 (default 80).",
      ],
      [
        "Password (Open Module Connections)",
        "Secrets stay in Module Connections and never cross to the Router page. Use Open Module Connections on this tab whenever you need to set or change it.",
      ],
      [
        "Sources / Destinations to load",
        "Blank (Max) loads every detected input or output (up to 64). A smaller number (1–64) caps from 1 through that number.",
      ],
      [
        "Save and reconnect / Discard changes",
        "Request timeout 100–10000 ms (default 3000); Reconnect delay 100–60000 ms (default 5000). Edits wait as Not sent until Save and reconnect (with Undo while the page stays open).",
      ],
    ],
    status: (ctx) => formatKumoConnectionStatus(ctx.connection),
    todo: "Check IP, port 80, blank Max sizing, and Open Module Connections if a password is required.",
  },
  {
    id: "routing-groups-and-auto-take",
    stepId: "groups",
    tab: "settings",
    selectors: ['[data-tour-target="groups-list"]', ".router-settings-routing"],
    prefer: "left",
    title: "Button Matrix groups & Automatic Take",
    tag: "Button Matrix groups",
    summary:
      "Create up to 64 named routing groups (e.g. Program, Preview, Aux). Each group keeps its own selected destination, staged source, local On/Off state, and its own Automatic Take switch—separate from Automatic Take on this page above, which starts Off.",
    items: [
      [
        "Add group & per-group Automatic Take",
        "Press Add group to add lanes. Per-group Automatic Take defaults On (Select SRC routes immediately when a destination is selected); turn Off to wait for that group's Take key.",
      ],
      [
        "Zero vs named groups",
        "With no groups, keys use plain Select SRC, Select DST, and Take. Adding your first group migrates existing ungrouped rows atomically without sending a router command.",
      ],
      [
        "Rename & delete safety",
        "Renaming keeps group identity and updates action labels. Delete group sends no command and offers Undo.",
      ],
    ],
    status: (ctx) =>
      ctx.facts.groupCount > 0
        ? `${pluralize(ctx.facts.groupCount, "Button Matrix group")} configured (${ctx.facts.groupNames.slice(0, 4).join(", ")}${ctx.facts.groupCount > 4 ? "…" : ""}).`
        : "No Button Matrix groups yet—keys use plain Select SRC, Select DST, and Take.",
    todo: "Press Add group for each independent routing lane and set each group's Automatic Take switch.",
  },
  {
    id: "live-key-text",
    stepId: "groups",
    tab: "settings",
    selectors: ['[data-tour-target="key-text"]', ".router-settings-routing"],
    prefer: "left",
    title: "Live key text on buttons",
    tag: "Key text",
    summary:
      "In the Button Matrix, point Text Line 1 or Text Line 2 at that row's own SRC / DST cell with a simple formula (for example, =K5). The key displays the KUMO's combined two-line label—or the currently selected destination on a switch—and updates automatically when renamed.",
    items: [
      [
        "Number with the name on keys",
        "Turn on to prepend the numeric address (for example, 6 CAM 1). The cell continues to store the numeric address.",
      ],
      [
        "Offline fallback",
        "While the KUMO is offline, keys fall back to the formula's calculated text.",
      ],
    ],
    todo: "Toggle Number with the name on keys if you want input/output numbers ahead of labels.",
  },
  {
    id: "routes-matrix",
    stepId: "routes",
    tab: "routes",
    view: "patch",
    selectors: [".router-matrix-toolbar", ".router-matrix"],
    prefer: "below",
    title: "Routes — Matrix & crosspoint gestures",
    tag: "Matrix tools",
    summary:
      "In Matrix view, outputs run down and inputs run across. Press or drag crosspoints to route (with Automatic Take on) or stage (with it off). Right-click Router in the sidebar to open Matrix, Destinations, Salvos, or Names in its own standalone window.",
    items: [
      [
        "Option (⌥)-drag diagonal 1:1",
        "Hold Option (⌥) to show the 4-way X arrows on a crosspoint, then drag diagonally to patch 1:1—one crosspoint per row and column—in any direction.",
      ],
      [
        "Plain drag, Shift-click & Shift-drag",
        "Plain drag routes or stages each crosspoint crossed. Shift-click presses the same source across every selected destination row; Shift-drag selects a range.",
      ],
      [
        "Fed only & source arming",
        "Pressing a crosspoint lights its source column; turn Fed only on to show only destinations fed by that lit source.",
      ],
      [
        "Readback, output locks & More ⋯",
        "Routes confirm only on KUMO readback. Output locks are polled every 30 s and before routing (locked outputs refuse writes). Use Clear staged, Take, and More ⋯ → Refresh selected destinations.",
      ],
    ],
    status: (ctx) => formatKumoAutomaticTakeStatus(ctx.automaticTake),
    todo: "Click, drag, or Option-drag crosspoints, then press Take when Automatic Take is Off.",
  },
  {
    id: "routes-destinations",
    stepId: "routes",
    tab: "routes",
    view: "routes",
    selectors: [
      '.router-destinations-pane [data-hubble-strip="toolbar"]',
      ".router-destinations-pane",
    ],
    prefer: "below",
    title: "Routes — Destinations sheet",
    tag: "Destinations",
    summary:
      "Destinations lists each KUMO output with its current input in a Hubble sheet. Type source numbers or names, copy/paste, Delete, and drag fill handles (+ counts up, − counts down, C copies) just like the Button Matrix.",
    items: [
      [
        "Zoom & failed-routes tray",
        "Zoom each sheet independently with Hubble's toolbar zoom control. Any refused route (such as a locked output) appears in the tray above Take so you can retry or dismiss it.",
      ],
    ],
    status: (ctx) => formatKumoAutomaticTakeStatus(ctx.automaticTake),
    todo: "Edit any destination cell to stage or route an input, then press Take.",
  },
  {
    id: "salvos-tab",
    stepId: "salvos",
    tab: "salvos",
    selectors: [".router-salvo-pane", ".router-salvo-workspace"],
    prefer: "right",
    title: "Salvos tab — Hubble salvos & AJA salvos 1–8",
    tag: "Salvos",
    summary:
      "The Salvos tab lists two groups: Hubble workspace salvos (stored in router-salvos so they travel with workspace exports) and AJA salvos 1–8 stored inside the KUMO itself.",
    items: [
      [
        "New salvo & Set from on air",
        "Press New salvo to add a workspace salvo; use Set from on air in the footer to capture live routes for every destination already in the salvo.",
      ],
      [
        "All | In salvo, Destinations − N + & Matrix",
        "Filter with All | In salvo, adjust row count with Destinations − N +, or switch to Matrix to drag or Option-drag diagonal routes. Duplicate and Delete (with Undo) sit on the toolbar.",
      ],
      [
        "AJA salvos 1–8 (recall only)",
        "Lists the KUMO's 8 built-in presets by router name (or Salvo 1–8 if unnamed). Recall executes on the KUMO (including outputs outside Hubble caps) and reads back live routes; Hubble salvos skip locked outputs.",
      ],
    ],
    status: (ctx) =>
      ctx.facts.salvoCount > 0
        ? `${pluralize(ctx.facts.salvoCount, "Hubble salvo")} saved in this workspace.`
        : "No Hubble salvos saved yet; AJA salvos 1–8 remain available below.",
    todo: "Press New salvo for workspace salvos, or pick an AJA salvo 1–8 and press Recall.",
  },
  {
    id: "names-tab",
    stepId: "names",
    tab: "names",
    selectors: ['[data-names-pane="source"]', ".router-names-workspace"],
    prefer: "right",
    title: "Names tab — Line 1, Line 2 & On keys and lists",
    tag: "Names",
    summary:
      "Sources and Destinations appear side by side with Line 1, Line 2, and a read-only On keys and lists column showing the joined label. Each line allows at most 8 characters per AJA KUMO firmware limits.",
    items: [
      [
        "Clear changes & Rename on router",
        "Typed Line 1 / Line 2 edits stay amber until you press Rename on router, writing only changed lines over HTTP; Clear changes discards staged edits.",
      ],
      [
        "Refresh names & missing firmware labels",
        "Press Refresh names in the header to reload external edits. If firmware refuses a label read (HTTP 404/406), that entry falls back to its number without blocking routing.",
      ],
    ],
    todo: "Edit Line 1 or Line 2 (up to 8 characters each) and press Rename on router.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "AJA KUMO");
      return {
        target: "add-action",
        rows: [[n.src1Label], [n.dst1Label], ["SALVO 1"]],
      };
    },
    title: "Add an AJA KUMO action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your AJA KUMO module. New columns start collapsed to SRC / DST, Action, and Enabled; expand for Direct SRC, Direct DST, Feedback, and Feedback Color.",
    status: (ctx) =>
      ctx.facts.matrixKeys > 0
        ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} currently uses this router.`
        : "",
    todo: "In Button Matrix, press + Action and select your AJA KUMO module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "AJA KUMO");
      return {
        laneHeader: `${n.connectionName} — ${n.groupName}`,
        target: ["action", "list"],
        columns: BUTTON_MATRIX_COLLAPSED_COLUMNS,
        rows: [
          ["=K1", n.src1Address, "", "✓"],
          ["=K2", n.dstCycle, "", "✓"],
          ["TAKE", "", "", "✓"],
          [n.salvoName, n.salvoName, "", "✓"],
        ],
        actionList: [
          {
            heading: `${n.groupName} (group)`,
            items: [
              n.groupAction("Select SRC"),
              n.groupAction("Select DST"),
              n.groupAction("Take"),
              n.groupAction("Group On/Off"),
              n.groupAction("Recall Salvo"),
            ],
            selected: n.groupAction("Select SRC"),
          },
          {
            heading: "Module",
            items: ["Direct Route", "Recall Router Salvo", "Refresh Router Names"],
          },
        ],
      };
    },
    title: "Grouped actions & destination cycles",
    tag: "Action",
    summary:
      "Grouped actions run inside one routing group using one-based KUMO addresses (1–64 within detected/capped range).",
    items: [
      [
        "Select SRC / Select DST",
        "Select SRC picks one input (Auto Takes or stages). Select DST picks one output or an ordered 2–5 cycle (Press wraps; Rotate Left/Right stop; Rotate Wrap wraps; cycling never Auto Takes).",
      ],
      [
        "Take & Group On/Off",
        "Take commits the group's staged route or held Hubble salvo. Group On/Off toggles local group state without sending a command (works while disabled; Off clears staged picks).",
      ],
      [
        "Recall Salvo",
        "Recalls a Hubble salvo by name from the Salvos tab (immediate with Automatic Take On, or held in amber until Take).",
      ],
    ],
    todo: "Pick grouped routing and Hubble salvo actions on your Button Matrix rows.",
  },
  {
    id: "matrix-module-actions",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "AJA KUMO");
      return {
        laneHeader: `${n.connectionName} — Module`,
        target: ["action", "direct-src", "direct-dst"],
        columns: BUTTON_MATRIX_MODULE_COLUMNS,
        rows: [
          [`${n.src1Label} → ${n.dst1Label}`, "", "Direct Route", n.src1Address, n.dst1Address],
          ["KUMO S1", "1", "Recall Router Salvo", "", ""],
          ["REFRESH", "", "Refresh Router Names", "", ""],
        ],
      };
    },
    title: "Direct Route, Recall Router Salvo & Refresh Names",
    tag: "Module actions",
    summary: "Module-wide actions bypass routing groups and execute immediately.",
    items: [
      [
        "Direct Route",
        "Routes Direct SRC to Direct DST immediately, bypassing routing groups, Group On/Off, and Automatic Take.",
      ],
      [
        "Recall Router Salvo",
        "Recalls one of the KUMO's 8 built-in presets (enter 1–8 in SRC / DST). Affects outputs beyond Hubble caps; route feedback updates after readback (no separate active-salvo tally).",
      ],
      [
        "Refresh Router Names",
        "Reloads Line 1 / Line 2 labels and router salvo names without changing any route.",
      ],
    ],
    todo: "Use Recall Router Salvo for built-in KUMO presets 1–8 and Recall Salvo for Hubble salvos.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    prefer: "left",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "AJA KUMO");
      return {
        laneHeader: `${n.connectionName} — Feedback`,
        target: ["feedback", "color"],
        columns: BUTTON_MATRIX_FEEDBACK_COLUMNS,
        rows: [
          [n.src1Label, n.src1Address, n.groupAction("Select SRC"), "✓", "#37A65B"],
          [n.dst1Label, n.dstCycle, n.groupAction("Select DST"), "✓", "#FF0000 · #0000FF · #FFFF00"],
          ["GRP ON", "", n.groupAction("Group On/Off"), "✓", "#334155 | #37A65B"],
          [n.salvoName, n.salvoName, n.groupAction("Recall Salvo"), "✓", "#37A65B"],
        ],
      };
    },
    title: "Feedback & tally colors",
    tag: "Feedback & Color",
    summary:
      "Feedback starts On (green #37A65B) and can be toggled per action. Tally lights only on confirmed KUMO readback, including routes changed from front panels or web UI.",
    items: [
      [
        "Confirmed vs staged",
        "Select SRC, Take, Direct Route, and Recall Salvo light in Feedback Color on confirmed readback; staged picks and held Hubble salvos light amber until confirmed.",
      ],
      [
        "Select DST & Group On/Off",
        "Select DST cycles use #FF0000, #0000FF, #FFFF00, #00FF00, #FF7600. Group On/Off takes one On color or an Off | On pair (#334155 | #37A65B).",
      ],
      [
        "Peer exchange",
        "Publishes router v1 and routes v1 so peer modules such as TSL Tally confirm routes automatically.",
      ],
    ],
    todo: "Adjust Feedback and Feedback Color in the expanded Button Matrix column.",
  },
  {
    id: "troubleshooting",
    stepId: "troubleshooting",
    title: "Troubleshooting checklist",
    summary: "Quick checks when connecting, routing, or renaming on an AJA KUMO:",
    items: [
      [
        "Reported as KUMO Remote Control Panel (CP2)",
        "You entered a control panel's IP instead of the router's IP. Enter the KUMO router's own address.",
      ],
      [
        "HTTP 401 / 406 or connection failure",
        "Set the KUMO password via Open Module Connections if enabled, and verify TCP port 80 and macOS Local Network permission.",
      ],
      [
        "Route refused on locked output",
        "Hubble reads KUMO output locks and blocks writes to locked outputs. Unlock the output from the KUMO web UI or front panel.",
      ],
      [
        "Rename refused (> 8 characters)",
        "AJA KUMO firmware limits Line 1 and Line 2 to 8 characters each.",
      ],
      [
        "Button does not change the route",
        "Check Status and Last Result in Button Matrix and Status Log: verify Connected, group On, address within range, and Take pressed when Automatic Take is Off.",
      ],
    ],
    todo: "Continue to the final check to test a live key press.",
  },
  {
    id: "press-a-key",
    stepId: "press",
    showMilestones: true,
    title: "Press a key",
    summary: (ctx) =>
      `Press an AJA KUMO key on your deck. The ${ctx.connection.simulated ? "simulated " : ""}KUMO routes on confirmed readback, active tally lights green (or amber when staged for Take), and live two-line key text updates automatically.`,
    status: (ctx) =>
      ctx.facts.keyPressed
        ? "An AJA KUMO Button Matrix key has been pressed."
        : ctx.facts.matrixKeys > 0
          ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} ready—press one on your deck to verify live control.`
          : "Add an AJA KUMO action in Button Matrix and press a key on your deck to complete live verification.",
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
