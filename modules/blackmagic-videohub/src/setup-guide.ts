import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  formatLiveRouterSize,
  hydrateStageNames,
  pluralize,
  type RouterSetupGuide,
  type RouterSetupGuideStep,
  type RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the Blackmagic Videohub in-module Setup tour. */
export const VIDEOHUB_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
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
    title: "Salvos tab",
    done: (ctx) => ctx.facts.salvoCount > 0,
  },
  { id: "names", title: "Names tab" },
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

/** Summarizes live Blackmagic Videohub connection state for the Setup tour status line. */
export function formatVideohubConnectionStatus(connection: ConnectionView): string {
  const model = connection.modelName ? `${connection.modelName} · ` : "";
  if (connection.simulated) {
    return `${connection.name} · ${model}Simulated Videohub (${formatLiveRouterSize(connection)}, no network traffic) · ${connection.status}.`;
  }
  const address = `${connection.host || "No host set"}:${String(connection.port)}`;
  return `${connection.name} · ${model}${address} · ${formatLiveRouterSize(connection)} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatVideohubAutomaticTakeStatus(automaticTake: boolean): string {
  return automaticTake
    ? "Automatic Take on this page is On: picks on the Routes tab route at once."
    : "Automatic Take on this page is Off: picks stage in amber until you press Take.";
}

const BUTTON_MATRIX_COLLAPSED_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 120 },
  { id: "action", label: "Action", width: 224 },
  { id: "enabled", label: "Enabled", width: 76 },
] as const;

const BUTTON_MATRIX_DIRECT_COLUMNS = [
  { id: "action", label: "Action", width: 185 },
  { id: "direct-src", label: "Direct SRC", width: 120 },
  { id: "direct-dst", label: "Direct DST", width: 120 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 112 },
  { id: "action", label: "Action", width: 190 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 146 },
] as const;

/** All stops of the Blackmagic Videohub Setup tour, in setup order. */
export const VIDEOHUB_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: ['[data-tour-target="connect-mode"]', ".router-settings-connect"],
    prefer: "below",
    title: "Prerequisites & Connect to mode",
    tag: "Connect to",
    summary: (ctx) =>
      "Hubble controls Blackmagic Videohub routers over plain TCP using the Videohub Ethernet protocol (default port 9990) on a trusted LAN—allow macOS Local Network permission when prompted. Addresses in Hubble are one-based (input/output 1 maps to protocol index 0)." +
      (ctx.connection.simulated
        ? ` Running in Simulator right now (${formatLiveRouterSize(ctx.connection)}, zero network traffic).`
        : " Switch to Simulator anytime to test routing, salvos, and label editing offline."),
    items: [
      [
        "Videohub Ethernet (TCP 9990)",
        "Plain TCP without TLS or authentication. Connect only across a trusted LAN or management network.",
      ],
      [
        "Single video plane",
        "Controls ordinary video inputs to ordinary video outputs (no Levels field). Monitoring, RS-422, and processing planes are out of scope.",
      ],
      [
        "Hardware-detected sizing",
        "Videohub reports its actual input/output count on connect; Hubble treats hardware dimensions as authoritative.",
      ],
    ],
    status: (ctx) => formatVideohubConnectionStatus(ctx.connection),
    todo: "Pick Router for a physical Videohub, or Simulator to test offline.",
  },
  {
    id: "connection-settings",
    stepId: "connection",
    tab: "settings",
    targets: [
      '.router-settings-connection .router-settings-fields[data-group="address"]',
      '.router-settings-connection .router-settings-fields[data-group="size"]',
      '.router-settings-connection .router-settings-fields[data-group="timing"]',
    ],
    selectors: [".router-settings-connection"],
    prefer: "right",
    title: "Address, Max sizing & timing",
    tag: "Connection settings",
    summary:
      "Set Host or IP and Port (default 9990). Leave Sources to load and Destinations to load blank (Max) to use every input and output reported by the Videohub; entering a smaller number (1–65536) applies a local cap.",
    items: [
      [
        "Host or IP & Port",
        "Hostname or IP (1–253 chars) and TCP port 1–65535 (default 9990).",
      ],
      [
        "Sources / Destinations to load",
        "Blank (Max) uses all hardware-reported ports. If a cap exceeds detected dimensions, Hubble uses the detected range and warns without blocking.",
      ],
      [
        "Save and reconnect / Discard changes",
        "Request timeout 100–10000 ms (default 1000); Reconnect delay 100–60000 ms (default 2000). Edits wait as Not sent until Save and reconnect (with Undo while the page stays open).",
      ],
    ],
    status: (ctx) => formatVideohubConnectionStatus(ctx.connection),
    todo: "Check host, port 9990, and blank Max sizing, then press Save and reconnect if changed.",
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
      "In the Button Matrix, point Text Line 1 or Text Line 2 at that row's own SRC / DST cell with a simple formula (for example, =K5). The key displays the live Videohub input or output label—or the currently selected destination on a switch—and follows renames automatically.",
    items: [
      [
        "Number with the name on keys",
        "Turn on to prepend the one-based port number (for example, 6 CAM 1). The cell continues to store the numeric address.",
      ],
      [
        "Offline fallback",
        "While the Videohub is offline, keys fall back to the formula's calculated text.",
      ],
    ],
    todo: "Toggle Number with the name on keys if you want port numbers ahead of labels.",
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
        "Plain drag routes or stages each crosspoint crossed. Shift-click presses the same input across every selected output row; Shift-drag selects a range.",
      ],
      [
        "Fed only & source arming",
        "Pressing a crosspoint lights its input column; turn Fed only on to show only outputs fed by that lit input.",
      ],
      [
        "Readback, locks & More ⋯",
        "Routes confirm only on Videohub readback; outputs locked by another client reject writes. Use Clear staged, Take, and More ⋯ → Refresh selected destinations.",
      ],
    ],
    status: (ctx) => formatVideohubAutomaticTakeStatus(ctx.automaticTake),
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
      "Destinations lists each Videohub output with its current input in a Hubble sheet. Type input numbers or labels, copy/paste, Delete, and drag fill handles (+ counts up, − counts down, C copies) just like the Button Matrix.",
    items: [
      [
        "Zoom & failed-routes tray",
        "Zoom each sheet independently with Hubble's toolbar zoom control. Any refused route (such as a locked output) appears above Take so you can retry or dismiss it.",
      ],
    ],
    status: (ctx) => formatVideohubAutomaticTakeStatus(ctx.automaticTake),
    todo: "Edit any destination cell to stage or route an input, then press Take.",
  },
  {
    id: "salvos-tab",
    stepId: "salvos",
    tab: "salvos",
    selectors: [".router-salvo-pane", ".router-salvo-workspace"],
    prefer: "right",
    title: "Salvos tab — workspace salvos",
    tag: "Salvos",
    summary:
      "Videohub hardware has no built-in salvos, so Hubble stores workspace salvos in the router-salvos document so they travel with workspace exports and imports. Edit salvos in Destinations or Matrix without touching the live router.",
    items: [
      [
        "New salvo & Set from on air",
        "Press New salvo to add one (up to 256). Use Set from on air in the footer to capture live inputs for every output already in the salvo.",
      ],
      [
        "All | In salvo, Destinations − N + & Matrix",
        "Filter with All | In salvo, step rows with Destinations − N +, or switch to Matrix to drag or Option-drag diagonal routes. Duplicate and Delete (with Undo) sit on the toolbar.",
      ],
      [
        "On router & safe Recall",
        "Shows On router when every route matches live state. Recall skips outputs locked by another client and triggers from decks via Recall Salvo.",
      ],
    ],
    status: (ctx) =>
      ctx.facts.salvoCount > 0
        ? `${pluralize(ctx.facts.salvoCount, "salvo")} saved in this workspace.`
        : "No salvos saved yet.",
    todo: "Press New salvo, populate routes (or Set from on air), and press Recall when ready.",
  },
  {
    id: "names-tab",
    stepId: "names",
    tab: "names",
    selectors: ['[data-names-pane="source"]', ".router-names-workspace"],
    prefer: "right",
    title: "Names tab — input & output labels",
    tag: "Names",
    summary:
      "Sources and Destinations appear side by side with their Videohub input and output labels (up to 128 characters). Renaming writes directly to the Videohub over Ethernet so hardware panels and other controllers update immediately.",
    items: [
      [
        "Clear changes & Rename on router",
        "Typed edits stay staged in amber until you press Rename on router; Clear changes discards staged edits.",
      ],
      [
        "Refresh names",
        "Labels changed from Blackmagic Videohub Setup appear live and can also be reloaded anytime with Refresh names in the header.",
      ],
    ],
    todo: "Type updated input or output labels and press Rename on router.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Blackmagic Videohub");
      return {
        target: "add-action",
        rows: [[n.src1Label], [n.dst1Label], ["TAKE"]],
      };
    },
    title: "Add a Blackmagic Videohub action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your Blackmagic Videohub module. New columns start collapsed to SRC / DST, Action, and Enabled; expand for Direct SRC, Direct DST, Feedback, and Feedback Color.",
    status: (ctx) =>
      ctx.facts.matrixKeys > 0
        ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} currently uses this router.`
        : "",
    todo: "In Button Matrix, press + Action and select your Blackmagic Videohub module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Blackmagic Videohub");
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
            items: ["Direct Route", "Refresh Router Names"],
          },
        ],
      };
    },
    title: "Grouped actions & destination cycles",
    tag: "Action",
    summary:
      "Grouped actions run inside one routing group using one-based Videohub addresses (within detected/capped dimensions).",
    items: [
      [
        "Select SRC / Select DST",
        "Select SRC picks one input (Auto Takes or stages). Select DST picks one output or an ordered 2–5 cycle (Press wraps; Rotate Left/Right stop; Rotate Wrap wraps; cycling never Auto Takes).",
      ],
      [
        "Take & Group On/Off",
        "Take commits the group's staged input/output or held salvo. Group On/Off toggles local group state without sending a command (works while disabled; Off clears staged picks).",
      ],
      [
        "Recall Salvo",
        "Recalls a Hubble salvo by name from the Salvos tab (immediate with Automatic Take On, or held in amber until Take).",
      ],
    ],
    todo: "Pick grouped routing and salvo actions on your Button Matrix rows.",
  },
  {
    id: "matrix-direct-actions",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Blackmagic Videohub");
      return {
        laneHeader: `${n.connectionName} — Module`,
        target: ["action", "direct-src", "direct-dst"],
        columns: BUTTON_MATRIX_DIRECT_COLUMNS,
        rows: [
          [`${n.src1Label} → ${n.dst1Label}`, "Direct Route", n.src1Address, n.dst1Address],
          ["REFRESH", "Refresh Router Names", "", ""],
        ],
      };
    },
    title: "Direct Route & Refresh Router Names",
    tag: "Module actions",
    summary: "Module-wide actions bypass routing groups and execute immediately.",
    items: [
      [
        "Direct Route",
        "Routes Direct SRC to Direct DST immediately, bypassing routing groups, Group On/Off, and Automatic Take.",
      ],
      [
        "Refresh Router Names",
        "Reloads input and output labels from the Videohub without changing dimensions or staged state.",
      ],
    ],
    todo: "Expand the router column whenever you need Direct SRC or Direct DST.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    prefer: "left",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Blackmagic Videohub");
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
      "Feedback starts On (green #37A65B) and can be toggled per action. Tally reflects authoritative Videohub readback, including external changes.",
    items: [
      [
        "Confirmed vs staged",
        "Select SRC, Take, Direct Route, and Recall Salvo light in Feedback Color on confirmed readback; staged picks and held salvos light amber until confirmed.",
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
    todo: "Adjust Feedback and Feedback Color per key in the expanded Button Matrix column.",
  },
  {
    id: "troubleshooting",
    stepId: "troubleshooting",
    title: "Troubleshooting checklist",
    summary: "Quick checks when connecting, routing, or renaming on a Blackmagic Videohub:",
    items: [
      [
        "Stuck Connecting / Reconnecting",
        "Verify the Videohub IP, TCP port 9990, macOS Local Network permission for Hubble, and LAN firewall rules.",
      ],
      [
        "Route refused on locked output",
        "Hubble reads Videohub output locks and blocks writes to outputs locked by another client. Unlock from Videohub Control or the holding panel.",
      ],
      [
        "Out-of-range warning after swapping frames",
        "Hubble validates against hardware-detected dimensions. Update button addresses if a smaller Videohub replaces a larger one.",
      ],
      [
        "Button does not change the route",
        "Check Status and Last Result in Button Matrix and Status Log: verify Connected, group On, address within detected range, and Take pressed when Automatic Take is Off.",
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
      `Press a Blackmagic Videohub key on your deck. The ${ctx.connection.simulated ? "simulated " : ""}Videohub routes on confirmed readback, active tally lights green (or amber when staged for Take), and live key text updates automatically.`,
    status: (ctx) =>
      ctx.facts.keyPressed
        ? "A Blackmagic Videohub Button Matrix key has been pressed."
        : ctx.facts.matrixKeys > 0
          ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} ready—press one on your deck to verify live control.`
          : "Add a Blackmagic Videohub action in Button Matrix and press a key on your deck to complete live verification.",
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
