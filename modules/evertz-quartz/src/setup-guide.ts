import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  formatLiveRouterSize,
  hydrateStageNames,
  pluralize,
  type RouterSetupGuide,
  type RouterSetupGuideStep,
  type RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the Evertz Quartz in-module Setup tour. */
export const QUARTZ_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
  {
    id: "connection",
    title: "Connection & level system",
    done: (ctx) => ctx.facts.connected,
  },
  {
    id: "groups",
    title: "Button Matrix groups & key text",
    done: (ctx) => ctx.facts.groupCount > 0,
  },
  {
    id: "routes",
    title: "Routes tab (Matrix, Levels & Destinations)",
    done: (ctx) => ctx.facts.connected,
  },
  {
    id: "salvos",
    title: "Salvos tab (Hubble, Quartz 1–32 & Also on router)",
    done: (ctx) => ctx.facts.salvoCount > 0,
  },
  {
    id: "names",
    title: "Names & Levels tab",
    done: (ctx) => ctx.facts.levelNamesCount > 0,
  },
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

/** Summarizes live Evertz Quartz connection state for the Setup tour status line. */
export function formatQuartzConnectionStatus(connection: ConnectionView): string {
  const system =
    "levelSystem" in connection && connection.levelSystem
      ? ` (${connection.levelSystem})`
      : "";
  if (connection.simulated) {
    return `${connection.name} · Simulated Evertz Quartz (${formatLiveRouterSize(connection)}${system}, no network traffic) · ${connection.status}.`;
  }
  const address = `${connection.host || "No host set"}:${String(connection.port)}`;
  return `${connection.name} · ${address} · ${formatLiveRouterSize(connection)}${system} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatQuartzAutomaticTakeStatus(automaticTake: boolean): string {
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
  { id: "src-dst", label: "SRC / DST", width: 92 },
  { id: "action", label: "Action", width: 175 },
  { id: "direct-src", label: "Direct SRC", width: 98 },
  { id: "direct-dst", label: "Direct DST", width: 98 },
  { id: "levels", label: "Levels", width: 82 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 112 },
  { id: "action", label: "Action", width: 190 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 146 },
] as const;

/** All stops of the Evertz Quartz Setup tour, in setup order. */
export const QUARTZ_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: ['[data-tour-target="connect-mode"]', ".router-settings-connect"],
    prefer: "below",
    title: "Prerequisites & Connect to mode",
    tag: "Connect to",
    summary: (ctx) =>
      "Hubble connects over plain TCP to an Evertz Quartz protocol interface (AN65 rev 1.4, CR-framed) on an EQX/EQT controller or a Quartz interface configured on MAGNUM—not MAGNUM's separate JSON-RPC API. Allow macOS Local Network permission when prompted, and use a trusted LAN." +
      (ctx.connection.simulated
        ? ` Running in Simulator right now (${formatLiveRouterSize(ctx.connection)}, zero network traffic).`
        : " Switch to Simulator anytime to test routing, locks, levels, and salvos offline."),
    items: [
      [
        "TCP port (23 / 4000–4003 / MAGNUM)",
        "Default is legacy port 23, which is not universal—EQX controllers often use 4000–4003, and MAGNUM uses the port configured on its Quartz interface.",
      ],
      [
        "Handshake & keep-alives",
        "Sends .#01 every second until .A acknowledges a live Quartz endpoint, interrogates configured destinations/levels, and maintains 1-second keep-alives.",
      ],
      [
        "Serialized readback",
        "One request is outstanding at a time. Routes confirm only on matching .UV/.AV feedback plus interrogation readback—never bare ACK alone.",
      ],
    ],
    status: (ctx) => formatQuartzConnectionStatus(ctx.connection),
    todo: "Pick Router for a physical Quartz/MAGNUM endpoint, or Simulator to test offline.",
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
    title: "Dimensions, Quartz level system & Refresh interval",
    tag: "Connection settings",
    summary:
      "Quartz does not report its own dimensions, so set Sources to load and Destinations to load explicitly to match your controller or MAGNUM Quartz interface profile (default 32, range 1–65536). Pick the matching Quartz level system, Levels count (1–26), and Refresh interval.",
    items: [
      [
        "Quartz level system & Levels",
        "8-level (V, A–G), 16-level (V, A–O, default), or MAGNUM (V, A–U, W–Z). Hubble numbers levels from 1: V=1, A=2, B=3… Click Name levels to label them locally.",
      ],
      [
        "Refresh interval (seconds)",
        "Optional periodic route reconciliation (default 60 s, range 0–3600; 0 disables the timer while keeping live updates and 1 s keep-alives; otherwise at least 10 s).",
      ],
      [
        "Save and reconnect / Discard changes",
        "Request timeout 100–10000 ms (default 2000); Reconnect delay 100–60000 ms (default 5000). Edits stay staged as Not sent until Save and reconnect (with Undo while the page stays open).",
      ],
    ],
    status: (ctx) => formatQuartzConnectionStatus(ctx.connection),
    todo: "Match Port, Sources/Destinations, Quartz level system, Levels, and Refresh interval, then press Save and reconnect.",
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
      "Create up to 64 named routing groups (e.g. Program, Preview, Aux). Each group keeps its own selected destination, staged source, levels, local On/Off state, and its own Automatic Take switch—separate from Automatic Take on this page above, which starts Off.",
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
      "In the Button Matrix, point Text Line 1 or Text Line 2 at that row's own SRC / DST cell with a simple formula (for example, =K5). The key shows the router label once loaded—or the currently selected destination on a switch.",
    items: [
      [
        "Number with the name on keys",
        "Turn on to prepend the one-based address (for example, 6 CAM 1). Quartz starts with numeric names until you press Refresh names.",
      ],
      [
        "Offline fallback",
        "While the router is offline, keys fall back to the formula's calculated text.",
      ],
    ],
    todo: "Toggle Number with the name on keys if you want addresses ahead of router labels.",
  },
  {
    id: "routes-matrix",
    stepId: "routes",
    tab: "routes",
    view: "patch",
    selectors: [".router-matrix-toolbar", ".router-matrix"],
    prefer: "below",
    title: "Routes — Matrix, gestures & lock tags",
    tag: "Matrix tools",
    summary:
      "In Matrix view, destinations run down (with Locked or Owned panel tags when reported) and sources run across. Press or drag crosspoints on the ticked levels. Right-click Router in the sidebar to open Matrix, Destinations, Salvos, or Names in its own standalone window.",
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
        "Pressing a crosspoint lights its source column; turn Fed only on to filter to destinations currently fed by that lit source.",
      ],
      [
        "Lock tags, Clear staged, Take & More ⋯",
        "Owned reports the owning panel address (not necessarily Hubble). Multi-level takes skip already-confirmed crosspoints; use Clear staged, Take, and More ⋯ → Refresh selected destinations.",
      ],
    ],
    status: (ctx) => formatQuartzAutomaticTakeStatus(ctx.automaticTake),
    todo: "Try clicking, dragging, or Option-dragging crosspoints, then press Take when Automatic Take is Off.",
  },
  {
    id: "routes-levels-panel",
    stepId: "routes",
    tab: "routes",
    view: "patch",
    onEnter: (ctx) => ctx.ensureLevelsOpen(),
    selectors: [
      '[data-tour-target="levels-panel"]',
      '[data-hubble-key="routes-matrix-levels"]',
    ],
    prefer: "left",
    title: "Levels to change & crosspoint marks",
    tag: "Levels to change",
    summary:
      "When your Quartz connection has 2 or more levels, the docked Levels to change panel chooses which levels each crosspoint press modifies—fold or reopen it anytime from the Levels toolbar button. View routes audits marks independently.",
    items: [
      [
        "All levels & drag-paint",
        "Tick All levels or individual levels. Press and drag down across level rows to paint a contiguous range on or off in one swipe.",
      ],
      [
        "Shift-click solo / invert",
        "Shift-click a level to solo only that level; Shift-click the sole ticked level to invert and tick every other level.",
      ],
      [
        "View routes",
        "Follows Levels to change by default, or switch to All levels or one level to audit marks without changing what a press routes.",
      ],
      [
        "Crosspoint mark legend",
        "● solid dot = on air on every ticked level; ◐ half dot = on air on some ticked levels; amber dot = Staged; hollow ring = Leaving on Take.",
      ],
    ],
    todo: "Tick or drag-paint levels (or Shift-click to solo one), and pick View routes when auditing a single plane.",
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
      "Destinations shows each output with its All summary column and per-level columns inside a Hubble sheet. Type source numbers or labels, copy/paste, Delete, and drag fill handles (+ counts up, − counts down, C copies) just like the Button Matrix.",
    items: [
      [
        "All column & Sources lane fold",
        "Edit All to set every level on an output at once. Fold the Sources lane and use Columns (Show when folded) to watch only key levels.",
      ],
      [
        "Zoom & failed-routes tray",
        "Zoom each sheet independently from the toolbar. Refused or locked routes appear above Take so you can retry or dismiss them.",
      ],
    ],
    status: (ctx) => formatQuartzAutomaticTakeStatus(ctx.automaticTake),
    todo: "Edit any All or level cell to stage or route a source, then press Take.",
  },
  {
    id: "salvos-tab",
    stepId: "salvos",
    tab: "salvos",
    selectors: [".router-salvo-pane", ".router-salvo-workspace"],
    prefer: "right",
    title: "Salvos tab — Hubble salvos & Quartz 1–32",
    tag: "Salvos",
    summary:
      "The Salvos tab lists Hubble workspace salvos (router-salvos document) alongside Quartz salvos 1–32 (AN65 system salvos). Edit workspace salvos in Destinations or Matrix without touching the live router.",
    items: [
      [
        "New salvo & Set from on air",
        "Press New salvo to add a workspace salvo; use Set from on air in the footer to snapshot live routes into every level the salvo holds.",
      ],
      [
        "All | In salvo, Destinations − N + & Matrix",
        "Filter with All | In salvo, step rows with Destinations − N +, or switch to Matrix to drag or Option-drag diagonal routes. Duplicate and Delete (with Undo) sit on the toolbar.",
      ],
      [
        "Quartz salvos 1–32",
        "Recall AN65 system salvos 1–32 from this list or via Recall Router Salvo; Hubble refreshes live routes after acknowledgement.",
      ],
    ],
    status: (ctx) =>
      ctx.facts.salvoCount > 0
        ? `${pluralize(ctx.facts.salvoCount, "Hubble salvo")} saved in this workspace.`
        : "No Hubble salvos saved yet; Quartz salvos 1–32 remain available below.",
    todo: "Press New salvo for a workspace salvo, or pick a Quartz salvo 1–32 and press Recall.",
  },
  {
    id: "salvos-also-on-router",
    stepId: "salvos",
    tab: "salvos",
    selectors: [
      '[data-tour-target="also-on-router"]',
      '[data-hubble-key="salvo-recall"]',
      ".router-salvo-workspace",
    ],
    prefer: "above",
    title: "Also on router — store into Quartz 1–32",
    tag: "Also on router",
    summary:
      "Unique to Evertz Quartz: when a Hubble workspace salvo is selected, Also on router in the footer lets you store a copy into one of Quartz's 1–32 built-in salvo slots (AN65 §3.11) so hardware panels can trigger it too.",
    items: [
      [
        "Explicit store only",
        "Editing a Hubble salvo never writes to the router automatically. Picking a slot asks before overwriting, and marks older copies until you choose Store again.",
      ],
      [
        "Not kept",
        "Stops Hubble tracking that slot without deleting what is already stored on the Quartz controller.",
      ],
    ],
    todo: "Select a Hubble salvo with routes and pick a Quartz slot 1–32 under Also on router if needed.",
  },
  {
    id: "names-tab",
    stepId: "names",
    tab: "names",
    selectors: ['[data-names-pane="source"]', ".router-names-workspace"],
    prefer: "right",
    title: "Names tab — read-only controller labels",
    tag: "Sources & Destinations",
    summary:
      "Sources and Destinations appear read-only on Quartz (router-side renaming stays disabled until verified on hardware). Quartz connections start with numeric labels and do not poll names during startup.",
    items: [
      [
        "Refresh names",
        "Press Refresh names in the header (or run Refresh Router Names from Button Matrix) to fetch .RS/.RD labels from the controller. Minimal controllers without .RS/.RD stay numeric.",
      ],
    ],
    todo: "Press Refresh names in the header to load source and destination labels from the controller.",
  },
  {
    id: "names-levels-sheet",
    stepId: "names",
    tab: "names",
    selectors: ['[data-names-pane="levels"]', ".router-names-workspace"],
    prefer: "left",
    title: "Levels sheet — workspace level names",
    tag: "Levels",
    summary:
      "Even though Quartz source/destination names are read-only, the Levels sheet is fully editable. Give each level (1–26) a Name and Short name saved immediately in this workspace (router-level-names) for Matrix, Destinations, and Salvos.",
    status: (ctx) =>
      ctx.facts.levelNamesCount > 0
        ? `${pluralize(ctx.facts.levelNamesCount, "level")} named in this workspace.`
        : "No custom level names yet—levels display as 1, 2, 3… until named.",
    todo: "Optional. Type a Name and Short name for your Quartz levels.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Evertz Quartz");
      return {
        target: "add-action",
        rows: [[n.src1Label], [n.dst1Label], ["LOCK 1"]],
      };
    },
    title: "Add an Evertz Quartz action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your Evertz Quartz module. New columns start collapsed to SRC / DST, Action, and Enabled; expand for Levels, Direct SRC, Direct DST, Feedback, and Feedback Color.",
    status: (ctx) =>
      ctx.facts.matrixKeys > 0
        ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} currently uses this router.`
        : "",
    todo: "In Button Matrix, press + Action and select your Evertz Quartz module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Evertz Quartz");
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
            items: [
              "Direct Route",
              "Lock Destination",
              "Unlock Destination",
              "Recall Router Salvo",
              "Refresh Router Names",
            ],
          },
        ],
      };
    },
    title: "Grouped actions & destination cycles",
    tag: "Action",
    summary:
      "Grouped actions run inside one routing group using one-based Quartz interface addresses within your configured range.",
    items: [
      [
        "Select SRC / Select DST",
        "Select SRC picks one source (optional Levels). Select DST picks one destination or a 2–5 cycle (Press wraps; Rotate Left/Right stop; Rotate Wrap wraps; cycling never Auto Takes).",
      ],
      [
        "Take & Group On/Off",
        "Take commits the group's staged route or held Hubble salvo on the specified Levels. Group On/Off toggles local group state without sending a command (works while disabled).",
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
      const n = hydrateStageNames(ctx, "Evertz Quartz");
      return {
        laneHeader: `${n.connectionName} — Module`,
        target: ["action", "direct-src", "direct-dst", "levels"],
        columns: BUTTON_MATRIX_MODULE_COLUMNS,
        rows: [
          [`${n.src1Label} → ${n.dst1Label}`, "", "Direct Route", n.src1Address, n.dst1Address, "1-4"],
          ["LOCK 1", n.dst1Address, "Lock Destination", "", "", ""],
          ["UNLOCK 1", n.dst1Address, "Unlock Destination", "", "", ""],
          ["QZ SALVO 1", "1", "Recall Router Salvo", "", "", ""],
          ["REFRESH", "", "Refresh Router Names", "", "", ""],
        ],
      };
    },
    title: "Direct Route, Locks, Router Salvos & Levels",
    tag: "Module & Levels",
    summary:
      "Quartz adds destination locking and AN65 system salvo recall alongside Direct Route and Refresh Router Names.",
    items: [
      [
        "Levels syntax",
        "Leave Levels blank to route every configured level, or enter comma-separated numbers and inclusive ranges such as 1,2 or 1-4 (1=V, 2=A, 3=B…).",
      ],
      [
        "Lock Destination / Unlock Destination",
        "Enter the destination number in SRC / DST. Applies to the whole destination without a level letter (.BL/.BU).",
      ],
      [
        "Recall Router Salvo",
        "Recalls AN65 system salvo slot 1–32 (enter 1–32 in SRC / DST); Hubble refreshes routes after acknowledgement.",
      ],
      [
        "Direct Route & Refresh Router Names",
        "Direct Route bypasses groups/Automatic Take. Refresh Router Names fetches .RS/.RD labels from the controller.",
      ],
    ],
    todo: "Expand the router column to set Levels, Direct SRC, or Direct DST.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    prefer: "left",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Evertz Quartz");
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
      "Feedback starts On (green #37A65B) and can be toggled per action. Tally lights only on confirmed .UV/.AV + interrogation readback across all applicable levels.",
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
    todo: "Adjust Feedback and Feedback Color per key in the expanded Button Matrix column.",
  },
  {
    id: "troubleshooting",
    stepId: "troubleshooting",
    title: "Troubleshooting checklist",
    summary: "Quick checks when connecting or routing on an Evertz Quartz / MAGNUM interface:",
    items: [
      [
        "Stuck Connecting / no .A reply",
        "Check the Quartz TCP port—port 23 is legacy; EQX often uses 4000–4003 and MAGNUM uses its configured Quartz interface port. Confirm macOS Local Network permission.",
      ],
      [
        "Only numeric labels appear",
        "Quartz connections start numeric by design. Press Refresh names in the header (or run Refresh Router Names); minimal controllers without .RS/.RD stay numeric.",
      ],
      [
        "Wrong levels route or reject (.E)",
        "Verify Quartz level system (8-level, 16-level, or MAGNUM) and Levels count match your controller/MAGNUM profile (1=V, 2=A, 3=B…).",
      ],
      [
        "Names tab says renaming is unavailable",
        "Quartz source/destination names are read-only until hardware verification is complete. Workspace-local Levels remain editable.",
      ],
      [
        "Route refused or destination shows Locked/Owned",
        "Check lock tags in Matrix or run Unlock Destination (note Owned reports the owning panel address, which may not be Hubble).",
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
      `Press an Evertz Quartz key on your deck. The ${ctx.connection.simulated ? "simulated " : ""}Quartz routes on confirmed .UV/.AV readback, active tally lights green (or amber when staged for Take), and live key text updates automatically.`,
    status: (ctx) =>
      ctx.facts.keyPressed
        ? "An Evertz Quartz Button Matrix key has been pressed."
        : ctx.facts.matrixKeys > 0
          ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} ready—press one on your deck to verify live control.`
          : "Add an Evertz Quartz action in Button Matrix and press a key on your deck to complete live verification.",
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
