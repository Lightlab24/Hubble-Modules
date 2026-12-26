import type { ConnectionView } from "../../../packages/router-runtime/src/frontend/connection-view.js";
import {
  formatLiveRouterSize,
  hydrateStageNames,
  pluralize,
  type RouterSetupGuide,
  type RouterSetupGuideStep,
  type RouterSetupGuideStop,
} from "../../../packages/router-runtime/src/frontend/RouterSetupTour.js";

/** Ordered setup steps for the Ross Ultrix OGP in-module Setup tour. */
export const ROSS_SETUP_STEPS: readonly RouterSetupGuideStep[] = [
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
    title: "Routes tab (Matrix, Levels & Destinations)",
    done: (ctx) => ctx.facts.connected,
  },
  {
    id: "salvos",
    title: "Salvos tab",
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

/** Summarizes live Ross Ultrix OGP connection state for the Setup tour's status line. */
export function formatRossConnectionStatus(connection: ConnectionView): string {
  if (connection.simulated) {
    return `${connection.name} · Simulated Ultrix (${formatLiveRouterSize(connection)}, no network traffic) · ${connection.status}.`;
  }
  const levels =
    "levels" in connection ? pluralize(connection.levels, "level") : "1 level";
  const detectedSources =
    connection.detectedSourceCount != null
      ? ` (${String(connection.detectedSourceCount)} reported)`
      : "";
  const detectedDests =
    connection.detectedDestinationCount != null
      ? ` (${String(connection.detectedDestinationCount)} reported)`
      : "";
  const address = `${connection.host || "No host set"}:${String(connection.port)}`;
  return `${connection.name} · ${address} · ${String(connection.sourceLimit)} sources${detectedSources}, ${String(connection.destinationLimit)} destinations${detectedDests}, ${levels} · ${connection.status}.`;
}

/** Summarizes the Router page's Automatic Take state. */
export function formatPageAutomaticTakeStatus(automaticTake: boolean): string {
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
  { id: "action", label: "Action", width: 170 },
  { id: "direct-src", label: "Direct SRC", width: 112 },
  { id: "direct-dst", label: "Direct DST", width: 112 },
  { id: "levels", label: "Levels", width: 92 },
] as const;

const BUTTON_MATRIX_FEEDBACK_COLUMNS = [
  { id: "src-dst", label: "SRC / DST", width: 112 },
  { id: "action", label: "Action", width: 190 },
  { id: "feedback", label: "Feedback", width: 82 },
  { id: "color", label: "Feedback Color", width: 146 },
] as const;

/** All stops of the Ross Ultrix OGP Setup tour, in setup order. */
export const ROSS_SETUP_STOPS: readonly RouterSetupGuideStop[] = [
  {
    id: "prerequisites-and-mode",
    stepId: "connection",
    tab: "settings",
    selectors: ['[data-tour-target="connect-mode"]', ".router-settings-connect"],
    prefer: "below",
    title: "Prerequisites & Connect to mode",
    tag: "Connect to",
    summary: (ctx) =>
      "Hubble controls Ross Ultrix over plain TCP OGP JSON (default port 5254) on a trusted production LAN—allow macOS Local Network permission when prompted. Renaming on the Names tab uses the Ultrix database HTTP interface on port 8080 and requires Auto Save mode." +
      (ctx.connection.simulated
        ? ` Running in Simulator right now (${formatLiveRouterSize(ctx.connection)}, zero network traffic).`
        : " Switch to Simulator anytime to test routing, salvos, and renaming offline with zero network traffic."),
    items: [
      [
        "OGP control (TCP 5254)",
        "Live routing, route subscriptions, and source/destination/level catalogs. Unencrypted like DashBoard—use on a trusted LAN.",
      ],
      [
        "Database API (HTTP 8080)",
        "Needed only to rename sources and destinations on the Names tab. Ultrix database must be in Auto Save mode (not protected or in DashBoard Cancel/Apply mode).",
      ],
      [
        "Simulator",
        "In-memory stand-in Ultrix inside Hubble (defaults to 152 × 152 when bounds are Max, or matches your configured Sources/Destinations to load).",
      ],
    ],
    status: (ctx) => formatRossConnectionStatus(ctx.connection),
    todo: "Pick Router for a physical Ultrix frame, or Simulator to practice offline.",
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
    title: "Address, Max sizing, levels & timing",
    tag: "Connection settings",
    summary:
      "Set Host or IP, Port (5254), sizing, Levels, and timeouts. Leave Sources to load and Destinations to load blank (Max, stored as 65536) to load every endpoint the Ultrix reports, virtual endpoints included—Hubble reads basicsources and basicdests whole in one request each.",
    items: [
      [
        "Host or IP & Port",
        "Hostname or IP (1–253 chars, required unless Simulator) and TCP port 1–65535 (default 5254).",
      ],
      [
        "Sources / Destinations to load",
        "Blank (Max) loads the whole frame; a smaller number (1–65536) caps from 1 through that number. Connections saved before 1.4.0 keep 152 until cleared.",
      ],
      [
        "Levels & Name levels",
        "1–256 active levels (default 17: Video + Audio 1–16). Click Name levels to jump to the Levels sheet on Names.",
      ],
      [
        "Save and reconnect / Discard changes",
        "Request timeout 100–10000 ms (default 1000); Reconnect delay 100–60000 ms (default 2000). Edits stay staged as Not sent until Save and reconnect (with Undo while the page stays open).",
      ],
    ],
    status: (ctx) => formatRossConnectionStatus(ctx.connection),
    todo: "Verify host, port 5254, blank Max bounds, and levels, then press Save and reconnect if changed.",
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
      "Routing groups are independent Button Matrix lanes (up to 64 per module, such as Program, Preview, and Aux). Each group keeps its own selected destination, staged source, levels, local On/Off state, and its own Automatic Take switch—separate from Automatic Take on this page above, which starts Off.",
    items: [
      [
        "Add group & per-group Automatic Take",
        "Press Add group to create lanes. Per-group Automatic Take defaults On (Select SRC routes immediately when a destination is selected); turn Off to hold selections until that group's Take key runs.",
      ],
      [
        "Zero vs named groups",
        "With no groups, keys use plain Select SRC, Select DST, and Take. Adding the first group migrates existing ungrouped rows atomically without sending a router command.",
      ],
      [
        "Rename & delete safety",
        "Renaming keeps group identity and updates action labels. Delete group sends no router command and offers Undo.",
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
      "In HubDash's Button Matrix, point a button's Text Line 1 or Text Line 2 at that row's own SRC / DST cell with a simple formula (for example, =K5). The key displays the live Ultrix label for that source or destination—or the currently selected destination on a switch—and follows renames automatically.",
    items: [
      [
        "Number with the name on keys",
        "Turn on to prepend the numeric address (for example, 6 DIT 1). The cell continues to store the numeric address.",
      ],
      [
        "Offline fallback",
        "While the router is offline, the key falls back to the formula's calculated text.",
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
    title: "Routes — Matrix & crosspoint gestures",
    tag: "Matrix tools",
    summary:
      "In Matrix view, destinations run down and sources run across. Press or drag across crosspoints to route (with Automatic Take on) or stage (with it off) on the ticked levels. Right-click Router in the sidebar to open Matrix, Destinations, Salvos, or Names in its own standalone window.",
    items: [
      [
        "Option (⌥)-drag diagonal 1:1",
        "Hold Option (⌥) to show the 4-way X arrows on a crosspoint, then drag diagonally to patch 1:1—one crosspoint per row and column—in any direction.",
      ],
      [
        "Plain drag, Shift-click & Shift-drag",
        "Plain drag routes or stages each crosspoint crossed. Shift-click presses the same source across every selected destination row; Shift-drag selects a range without routing.",
      ],
      [
        "Fed only & source arming",
        "Pressing a crosspoint lights its source column; turn Fed only on to filter the Matrix to destinations currently fed by that lit source.",
      ],
      [
        "Take, Clear staged & More ⋯",
        "One Take sends up to 256 routes / 4,096 crosspoints (up to 32 destination writes in flight). Clear staged withdraws staged picks; More ⋯ → Refresh selected destinations re-interrogates highlighted outputs.",
      ],
    ],
    status: (ctx) => formatPageAutomaticTakeStatus(ctx.automaticTake),
    todo: "Try clicking, dragging, or Option-dragging a diagonal, then press Take when Automatic Take is Off.",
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
      "The docked Levels to change panel chooses which Ultrix levels each crosspoint press modifies—fold or reopen it anytime from the Levels toolbar button. View routes lets you inspect marks on a different level without changing which levels you route.",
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
        "Follows Levels to change by default, or switch to All levels or any single level to audit routes independently.",
      ],
      [
        "Crosspoint mark legend",
        "● solid dot = on air on every ticked level; ◐ half dot = on air on some ticked levels; amber dot = Staged; hollow ring = Leaving on Take.",
      ],
    ],
    todo: "Tick or drag-paint levels (or Shift-click to solo one), and pick View routes if auditing one plane.",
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
      "Destinations shows each output with its All summary column and per-level columns inside a Hubble sheet. Type source numbers or names, copy/paste, Delete, and drag fill handles just like the Button Matrix; levels with no reported source show Unassigned.",
    items: [
      [
        "All column & Sources lane fold",
        "Edit All to set every level on an output at once. Fold the Sources lane and use Columns (Show when folded) to watch only key levels.",
      ],
      [
        "Fill handles & zoom",
        "Drag + to count up through source numbers (1, 2, 3…), − to count down, and C to copy. Zoom each sheet independently with Hubble's zoom control.",
      ],
      [
        "Failed routes tray",
        "Any refused crosspoint appears in a tray above Take so you can inspect, retry, or dismiss it without losing other edits.",
      ],
    ],
    status: (ctx) => formatPageAutomaticTakeStatus(ctx.automaticTake),
    todo: "Click any All or level cell to stage or route a source, then press Take.",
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
      "Salvos are Hubble-saved route sets stored in the workspace's router-salvos document so they travel with workspace exports and imports. Edit salvos in Destinations or Matrix without touching the live Ultrix until you press Recall.",
    items: [
      [
        "New salvo & Set from on air",
        "Press New salvo to add one (up to 256). Use Set from on air in the footer to snapshot live routes into every level the salvo already holds.",
      ],
      [
        "All | In salvo, Destinations − N + & Matrix",
        "Toggle All | In salvo to filter to rows in the salvo, step row counts with Destinations − N +, or switch to Matrix to drag or Option-drag diagonal routes into the salvo.",
      ],
      [
        "Duplicate, Delete (Undo) & Recall",
        "Duplicate or Delete from the toolbar (Delete offers Undo). The list shows On router when live state matches; Recall chunks large salvos and re-reads/retries once if changed externally.",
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
    title: "Names tab — sources & destinations",
    tag: "Sources & Destinations",
    summary:
      "Sources and Destinations appear side by side with Number, Name, and Description. Renaming writes directly to the Ultrix database over HTTP port 8080 so hardware panels, multiviewers, and switchers follow.",
    items: [
      [
        "Clear changes & Rename on router",
        "Typed edits stay staged in amber (showing was <current name>) until you press Rename on router; Clear changes discards them. Names cannot be blank, descriptions can.",
      ],
      [
        "Conflict guard & Refresh names",
        "Before saving, Hubble re-reads each changed row and refuses the batch if another controller renamed it meanwhile. New names show locally right away while OGP catches up (~10 s); press Refresh names in the header to pull external DashBoard edits.",
      ],
    ],
    todo: "Type new source or destination names, then press Rename on router (or Clear changes).",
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
      "Give each numbered Ultrix level (1–256) a full Name and Short name. Level names belong to this workspace (router-level-names document), save immediately as you type, and appear in Matrix Levels to change, Destinations headings, and Salvos.",
    status: (ctx) =>
      ctx.facts.levelNamesCount > 0
        ? `${pluralize(ctx.facts.levelNamesCount, "level")} named in this workspace.`
        : "No custom level names yet—levels display as 1, 2, 3… until named.",
    todo: "Optional. Type a Name and Short name for your active Ultrix levels.",
  },
  {
    id: "matrix-add-column",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Ross Ultrix OGP");
      return {
        target: "add-action",
        rows: [[n.src1Label], [n.dst1Label], ["TAKE"]],
      };
    },
    title: "Add a Ross Ultrix OGP action column",
    tag: "+ Action",
    summary:
      "In HubDash's Button Matrix, press + Action and add a Connection Action column for your Ross Ultrix OGP module. New columns start collapsed to SRC / DST, Action, and Enabled; expand the column for Levels, Direct SRC, Direct DST, Feedback, and Feedback Color. Multiple columns on one button run concurrently.",
    status: (ctx) =>
      ctx.facts.matrixKeys > 0
        ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} currently uses this router.`
        : "",
    todo: "In Button Matrix, press + Action and select your Ross Ultrix OGP module.",
  },
  {
    id: "matrix-grouped-actions",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Ross Ultrix OGP");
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
      "Grouped actions run inside one routing group using one-based addresses (1–65536 within loaded range). Pickers show number — label.",
    items: [
      [
        "Select SRC",
        "Picks one source (optional Levels). Routes immediately if the group's Automatic Take is On and a destination is selected; otherwise stages for Take.",
      ],
      [
        "Select DST",
        "Picks one destination, or an ordered cycle of 2–5 destinations (e.g. 1,2,3). Press wraps; Rotate Left/Right stop at ends; Rotate Wrap wraps. Cycling never Auto Takes.",
      ],
      [
        "Take & Group On/Off",
        "Take sends the group's staged route or held salvo. Group On/Off toggles local group state without sending a router command (works even while disabled; Off clears staged picks).",
      ],
      [
        "Recall Salvo",
        "Recalls a Hubble salvo by name from the Salvos tab: immediate with Automatic Take On, or held in amber until Take.",
      ],
    ],
    todo: "Pick Select SRC, Select DST, Take, Group On/Off, or Recall Salvo on each Button Matrix row.",
  },
  {
    id: "matrix-direct-and-levels",
    stepId: "matrix-actions",
    prefer: "right",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Ross Ultrix OGP");
      return {
        laneHeader: `${n.connectionName} — Module`,
        target: ["direct-src", "direct-dst", "levels"],
        columns: BUTTON_MATRIX_DIRECT_COLUMNS,
        rows: [
          [`${n.src1Label} → ${n.dst1Label}`, "Direct Route", n.src1Address, n.dst1Address, ""],
          ["VID ONLY", "Direct Route", n.src2Address, n.dst1Address, "1"],
          ["AUD 1–4", "Direct Route", n.src2Address, n.dst1Address, "2-5"],
          ["REFRESH", "Refresh Router Names", "", "", ""],
        ],
      };
    },
    title: "Direct Route, Refresh Names & Levels",
    tag: "Direct & Levels",
    summary:
      "Module-wide actions bypass routing groups, Group On/Off, and Automatic Take. Expand the router column to edit Direct SRC, Direct DST, and Levels.",
    items: [
      [
        "Levels syntax",
        "Leave Levels blank to route every configured level, or enter comma-separated numbers and inclusive ranges like 1,2 or 1-4 (one-based, 1–256 within configured levels).",
      ],
      [
        "Direct Route & Refresh Router Names",
        "Direct Route sends an immediate crosspoint. Refresh Router Names reloads OGP labels and Names tab lists without changing any route.",
      ],
    ],
    todo: "Expand the router column whenever you need Direct SRC, Direct DST, or Levels.",
  },
  {
    id: "matrix-feedback-states",
    stepId: "matrix-actions",
    prefer: "left",
    stage: (ctx) => {
      const n = hydrateStageNames(ctx, "Ross Ultrix OGP");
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
      "Feedback starts On (green #37A65B) and can be toggled per action—unticking keeps the key active without lighting it. Tally lights only on confirmed router readback across all applicable levels.",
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
    summary: "Quick checks when connecting, renaming, or triggering routes from the Button Matrix:",
    items: [
      [
        "Stuck Connecting / Reconnecting",
        "Verify the Ultrix IP, TCP port 5254, macOS Local Network permission for Hubble, and LAN firewall rules.",
      ],
      [
        "OGP value request timed out",
        "Leave Sources to load and Destinations to load blank (Max) so Hubble never requests past the frame's size. Increase Request timeout (ms) on slow links.",
      ],
      [
        "Names tab unavailable or blocked",
        "Confirm HTTP TCP port 8080 is reachable and the Ultrix database is in Auto Save mode (not protected or in DashBoard Cancel/Apply mode).",
      ],
      [
        "Rename refused (changed elsewhere)",
        "Another controller renamed that row after Hubble loaded the list. Review the shown name and retry, or press Refresh names.",
      ],
      [
        "Button does not change the route",
        "Check Status and Last Result in Button Matrix and Status Log: verify Connected, group On, addresses within loaded range, and Take pressed when Automatic Take is Off.",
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
      `Press a Ross Ultrix key on your deck. The ${ctx.connection.simulated ? "simulated " : ""}Ultrix routes on confirmed readback, active tally lights green (or amber when staged for Take), and live key text updates automatically.`,
    status: (ctx) =>
      ctx.facts.keyPressed
        ? "A Ross Ultrix OGP Button Matrix key has been pressed."
        : ctx.facts.matrixKeys > 0
          ? `${pluralize(ctx.facts.matrixKeys, "Button Matrix key")} ready—press one on your deck to verify live control.`
          : "Add a Ross Ultrix OGP action in Button Matrix and press a key on your deck to complete live verification.",
    todo: "Press Done to close this tour—reopen Setup tour from the header whenever you need it.",
  },
];

/** Complete in-module Setup tour configuration for Ross Ultrix OGP. */
export const ROSS_ULTRIX_SETUP_GUIDE: RouterSetupGuide = {
  buttonLabel: "Setup tour",
  buttonTip: "Walk through setting up Ross Ultrix OGP, one part of the page at a time",
  steps: ROSS_SETUP_STEPS,
  stops: ROSS_SETUP_STOPS,
};
