import { connectModuleFrontend, ModuleFrontendValueSchema } from "@hubble/module-sdk/frontend";
import { confirm, mountSegmented, mountStepper, mountSwitch, showToast, type ToastHandle } from "@hubble/module-sdk/controls";
import { attachPage, promptForm } from "@hubble/module-sdk/page-kit";
import { createSpreadsheetContextMenu, type SpreadsheetMenuItem, mountSpreadsheetColumnEditor, spreadsheetColumnActionsSupported, mountSpreadsheetSheets, mountSpreadsheetToolbar, prepareSpreadsheetRuntime } from "@hubble/module-sdk/spreadsheet-controls";
import type { LiveReply, LiveRequest } from "./backend.js";
import { bandsChange, columnMoveChange, columnVisibilityChange, settingsChange, viewChange } from "./changes.js";
import { createColorsEditor } from "./colors-editor.js";
import { mountGraphGrip } from "./graph-grip.js";
import type { GraphFit } from "./graph-fit.js";
import { openDeviceList, openPlace } from "./page-store.js";
import { MOST_PANES } from "./place.js";
import { sheetWindow, type WindowPage } from "./sheet-window.js";
import {
  bytesPerSecond,
  columnOf,
  formatInterval,
  formatMs,
  formatRate,
  insertRows,
  normalizeValue,
  validateValue,
  INTERVALS_MS,
  MAX_DEVICES,
  rulesOf,
  colorsOf,
  lostWordsReadable,
  roundScale,
  stepScale,
  SCALE_MAX_MS,
  type Bands,
  type Colors,
  ALERT_LOST_MS,
  ALERT_OVER_MS,
  formatDuration,
  removeRows,
  addSheet,
  addLane,
  allLanes,
  keptOf,
  moveLaneBefore,
  foldLanes,
  hiddenOf,
  setLanesHidden,
  setLaneKept,
  setLanePaused,
  pausedLanes,
  pingAllLanes,
  rowPaused,
  laneRows,
  lanesMatch,
  lanesOf,
  matchLanes,
  moveLane,
  removeLane,
  renameLane,
  MAX_LANES,
  type Lane,
  moveRowsToSheet,
  moveSheet,
  removeSheet,
  renameSheet,
  sheetRows,
  sheetsOf,
  deviceHasData,
  SIZES_BYTES,
  SPANS,
  spanOf,
  valueOf,
  type DeviceRow,
  type Mutation,
  type Settings,
  type SpanId,
  type View,
} from "./model.js";
import { createTimeline } from "./timeline.js";
import { createDeviceGrid } from "./ui-grid.js";
import "./frontend.css";
import modulePackage from "../package.json" with { type: "json" };

// Hubble's sheet runtime starts loading now, so each sheet is drawn at its kept zoom from its first frame.
prepareSpreadsheetRuntime();

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
// The header shows this build's version beside the module's name.
el("app-version").textContent = `v${modulePackage.version}`;
// Hubble draws every general piece of this page (module-page-kit-v1): its strips, status, buttons,
// fields, popover, toasts, lane and cells' states. The page places them and draws its timeline.
/**
 * Writes text only where it differs from what is drawn. Writing the same text again still
 * replaces it, which drops a highlight on it, and the page is drawn again on every ping.
 */
const setText = (node: Element, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
let lastSaveError = "";
/**
 * Whether the store's newest refusal is only a value a cell would not take. The cell, red with the reason under it,
 * and the status line say that, and no toast does: nothing failed. A device or monitor another window removed
 * first is told, since what the operator sees changed under them.
 */
const cellRefusal = (store: { errorFrom: string; error: string }) => store.errorFrom === "cell" && !/ before /u.test(store.error);

function report(message: string) {
  // Hubble's own fading toast, so an error never moves the page.
  void showToast({ kind: "failure", title: message }).catch(() => undefined);
}

/** Says when something saved here had also been changed in another window, and that this one's value is kept. */
function reportClashes(clashes: string[]) {
  const unique = [...new Set(clashes)];
  const title = unique.length === 1 ? `${unique[0]} was also changed in another window` : `${unique.length} things were also changed in another window`;
  const listed = unique.length === 1 ? "" : `${unique.slice(0, 4).join(", ")}${unique.length > 4 ? " and more" : ""}. `;
  void showToast({ title, message: `${listed}What you entered here is kept.` }).catch(() => undefined);
}

/**
 * A toolbar too wide for its window wraps onto another line. A divider means nothing at either end
 * of a line, so it is hidden there; it keeps its room, so hiding it never moves anything.
 */
function tidyToolbars() {
  const middle = (element: Element | null) => {
    if (!element) return Number.NaN;
    const box = element.getBoundingClientRect();
    return box.top + box.height / 2;
  };
  const tidy = () => {
    for (const divider of document.querySelectorAll<HTMLElement>("[data-hubble-divider]")) {
      const at = middle(divider);
      const inLine = Math.abs(middle(divider.previousElementSibling) - at) < 4 && Math.abs(middle(divider.nextElementSibling) - at) < 4;
      divider.style.visibility = inLine ? "" : "hidden";
    }
  };
  const watch = new ResizeObserver(tidy);
  for (const toolbar of document.querySelectorAll('[data-hubble-strip="toolbar"]')) for (const part of [toolbar, ...toolbar.children]) watch.observe(part);
}

type Grid = Awaited<ReturnType<typeof createDeviceGrid>>;
/**
 * One pane of sheets: the sheet it shows, its list of devices, which scrolls on its own, and its
 * sheet tabs under it. A sheet's own window has one pane and no tabs; the whole page has one to
 * MOST_PANES side by side, and which sheet each shows is the window's own (place.ts).
 */
interface Pane {
  readonly section: HTMLElement;
  readonly shown: ReturnType<typeof sheetWindow>;
  readonly parts: {
    readonly table: HTMLTableElement;
    readonly viewport: HTMLElement;
    readonly empty: HTMLElement;
    readonly emptyTitle: HTMLElement;
    readonly emptyAdd: HTMLButtonElement;
    readonly bar: HTMLElement;
    readonly tabs: HTMLElement;
    readonly zoom: HTMLElement;
    readonly addPane: HTMLButtonElement;
    readonly close: HTMLButtonElement;
  };
  grid: Grid;
  tabs?: { refresh(): void; dispose(): void };
  dispose(): void;
}
/** The first pane's parts keep the ids the page's checks (tools/*.mjs) and older notes look for. */
const FIRST_PANE_IDS = [
  ["table", "device-grid"],
  ["viewport", "viewport"],
  ["empty", "empty"],
  ["emptyTitle", "empty-title"],
  ["emptyAdd", "empty-add"],
  ["tabs", "sheet-tabs"],
] as const;
/** What each pane of the whole page shows a sheet for: the whole page has no title of its own to set. */
const PANE_PAGE: WindowPage = { view: null, setWindowTitle: async () => undefined };
/** The narrowest the panes and timeline can be for the timeline to sit on their right; narrower keeps it under. */
const DOCK_MIN_WIDTH = 600;
/**
 * The narrowest pane line where Add pane keeps its words: with them, Hubble's zoom control and ×
 * beside it, the sheet tabs still have about 150 px. A narrower pane's Add pane is its icon alone.
 */
const ADD_PANE_WORDS_MIN = 400;
const setAttribute = (node: Element, name: string, value: string) => {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
};

/**
 * A short window keeps its room for the devices: below 520 px the row of shared alerts tucks away
 * (each device's own Alert cells stay in the list), and below 400 px the footer does too (errors
 * show as Hubble's toast). Each comes back when the window is taller again.
 */
const SHORT = [
  ["alerts", window.matchMedia("(max-height: 520px)")],
  ["footer", window.matchMedia("(max-height: 400px)")],
] as const;
/** What a sheet's window whose sheet was removed hides: everything but the header and the words saying so. */
const GONE_HIDES = ["alerts", "footer", "work"] as const;
let goneShown = false;
function applyHidden() {
  for (const id of GONE_HIDES) el(id).hidden = goneShown || SHORT.some(([short, query]) => short === id && query.matches);
  for (const toolbar of document.querySelectorAll<HTMLElement>('.toolbar:not(#alerts)')) toolbar.hidden = goneShown;
  el("fleet").hidden = goneShown;
  el("gone").hidden = !goneShown;
}
for (const [, query] of SHORT) query.addEventListener("change", applyHidden);
applyHidden();

try {
  // Focus kept through a redraw, arrow keys in the toolbars, status read out: Hubble's, once.
  await attachPage({ root: el("app") });
  const client = await connectModuleFrontend(window);
  // Every open copy of this page, in any HubDash window, follows what the others save.
  const list = await openDeviceList(client);
  const { store, follow } = list;
  store.onClash(reportClashes);
  // What this window is looking at: its panes and their sheets, Show last, scale and where the
  // timeline is. Another window never moves it.
  const place = await openPlace(client, store.document);
  // In a sheet's own window, from the sidebar's Open in its own window ›, the page shows only that
  // sheet. The whole page shows the panes open in this window, each with the sheet open there.
  const own = client.view !== null;
  const panes: Pane[] = [];
  /** The pane Add device and the Devices box work on: the one last clicked or typed in. */
  let active = 0;
  const activePane = (): Pane | undefined => panes[Math.min(active, panes.length - 1)];
  /** Every device a pane shows, each once, in pane order. */
  function paneRows(): DeviceRow[] {
    const seen = new Set<string>();
    const rows: DeviceRow[] = [];
    for (const pane of panes) for (const row of pane.shown.rows()) if (!seen.has(row.id)) rows.push((seen.add(row.id), row));
    return rows;
  }
  /** The device the timeline shows: the one picked in this window while a pane shows it, or else the active pane's first. */
  function timelineRow(): DeviceRow | undefined {
    const rows = paneRows();
    return rows.find((row) => row.id === selectedId) ?? activePane()?.shown.rows()[0] ?? rows[0];
  }
  const refreshGrids = () => panes.forEach((pane) => pane.grid.refresh());
  const refreshLive = () => panes.forEach((pane) => pane.grid.refreshLive());
  /** Lets each pane's sheet tabs offer "Move selected rows…" as soon as rows are selected there. */
  const refreshTabs = () => panes.forEach((pane) => pane.tabs?.refresh());
  let live: LiveReply = { sequence: 0, now: Date.now(), problem: "", devices: {}, timeline: null };
  let selectedId: string | undefined;
  let fetching = false;
  /** Counts every change to what the timeline should show: its stretch of time, or its device. */
  let windowVersion = 0;
  /** Whether the timeline results held were asked for by the newest window. */
  let timelineFresh = false;
  let fetchAgain = false;

  const settings = () => store.document.settings;
  const view = () => store.document.view;
  const setSettings = (change: Partial<Settings>) => store.submit(settingsChange(store.document, change));
  const setView = (change: Partial<View>) => store.submit(viewChange(store.document, change));
  /** The Text size tool, mounted once the first list is drawn (below). */
  let textSize: Awaited<ReturnType<typeof mountSpreadsheetToolbar>> | undefined;
  /** Sets this window's timeline scale; null is Auto. */
  function setScale(ms: number | null) {
    if (ms === (place.now.scaleMs ?? null)) return;
    place.setScale(ms);
    update();
  }
  /** Saves the times for the bar colours; null goes back to the colours that follow the alert limit. */
  const setBands = (bands: Bands | null) => store.submit(bandsChange(store.document, bands));
  /** The scale a drag or pinch on the ms numbers is showing before it is saved. */
  let gestureScale: number | null | undefined;

  // The two dropdowns are plain <select>s: Hubble's stylesheet gives them its own list.
  const every = el<HTMLSelectElement>("every");
  for (const ms of INTERVALS_MS) every.add(new Option(formatInterval(ms), String(ms)));
  every.addEventListener("change", () => setSettings({ intervalMs: Number(every.value) }));
  const size = el<HTMLSelectElement>("size");
  for (const bytes of SIZES_BYTES) size.add(new Option(`${bytes} bytes`, String(bytes)));
  size.addEventListener("change", () => setSettings({ sizeBytes: Number(size.value) }));

  // The alerts every device shares. "Off" is the empty value.
  const alertOver = el<HTMLSelectElement>("alert-over");
  alertOver.add(new Option("Off", ""));
  for (const ms of ALERT_OVER_MS) alertOver.add(new Option(`${ms} ms`, String(ms)));
  alertOver.addEventListener("change", () => setSettings({ alertOverMs: alertOver.value ? Number(alertOver.value) : null }));
  const alertLost = el<HTMLSelectElement>("alert-lost");
  alertLost.add(new Option("Off", ""));
  for (const ms of ALERT_LOST_MS) alertLost.add(new Option(formatDuration(ms), String(ms)));
  alertLost.addEventListener("change", () => setSettings({ alertLostMs: alertLost.value ? Number(alertLost.value) : null }));


  const pinging = await mountSwitch({
    root: el("pinging"),
    label: "Pinging",
    layout: "inline",
    getState: () => ({ checked: settings().pinging, onLabel: "On", offLabel: "Paused" }),
    onCheckedChange: (checked) => {
      setSettings({ pinging: checked });
    },
  });
  const notify = await mountSwitch({
    root: el("notify"),
    label: "Notifications",
    layout: "inline",
    getState: () => ({ checked: settings().notify, onLabel: "On", offLabel: "Off" }),
    onCheckedChange: (checked) => {
      setSettings({ notify: checked });
    },
  });
  /** Whether the timeline follows the present; when it doesn't, Back to now shows. */
  let following = true;
  /** How the timeline is drawn in this window (graph-fit.ts). */
  let graphFit: GraphFit | undefined;
  /** Whether the timeline was pinched away from the Show last choice, as the control last drew it. */
  let spanZoomed = false;
  let spanReady = false;
  function refreshSpan() {
    if (!spanReady || timeline.zoomed() === spanZoomed) return;
    spanZoomed = timeline.zoomed();
    span.refresh();
  }
  /** Without its row of controls a small graph shows its own Back to now over the bars. */
  const showBackToNow = () => {
    el("tl-now").hidden = following || !graphFit || graphFit.folded || graphFit.controls;
  };
  const timeline = createTimeline({
    canvas: el<HTMLCanvasElement>("chart"),
    onWindow: () => {
      windowVersion++;
      void fetchNow();
      // A pinch leaves no Show last choice selected; choosing one selects it again.
      refreshSpan();
    },
    onHover: (text) => {
      el("tl-hint").textContent = text ?? "Pinch to zoom · two fingers to move through time";
    },
    onFollow: (now) => {
      following = now;
      // It keeps its room while hidden, so its coming and going never moves the controls beside it.
      el("tl-live").dataset.shown = String(!following);
      showBackToNow();
    },
    onScale: (ms, done) => {
      gestureScale = done ? undefined : ms;
      if (done) setScale(ms);
      refreshScale();
    },
    // On Auto the box shows the scale Auto chose, so − and + start from what is on screen.
    onTop: () => {
      if ((place.now.scaleMs ?? null) === null) refreshScale();
    },
  });

  // The timeline's height: Auto fits the tallest bar on show; any number from the box, − and +,
  // or a drag on the ms numbers holds the top there.
  const shownScale = () => (gestureScale !== undefined ? gestureScale : (place.now.scaleMs ?? null));
  /** The stepper rounds a typed number to its step, so this is as fine as a typed scale gets. */
  const TYPED_STEP = 0.1;
  /** Set as − or + (or an arrow key) is pressed, so the change it makes is taken as a round step. */
  let stepping: 1 | -1 | 0 = 0;
  el("scale").addEventListener(
    "pointerdown",
    (event) => {
      const label = (event.target as Element).closest("button")?.getAttribute("aria-label") ?? "";
      stepping = label.startsWith("Increase") ? 1 : label.startsWith("Decrease") ? -1 : 0;
    },
    { capture: true },
  );
  el("scale").addEventListener("keydown", (event) => (stepping = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0), { capture: true });
  const scaleAuto = el<HTMLButtonElement>("scale-auto");
  scaleAuto.addEventListener("click", () => setScale(shownScale() === null ? roundScale(timeline.top()) : null));
  const scaleBox = await mountStepper({
    root: el("scale"),
    label: "Scale",
    getState: () => {
      const value = shownScale() ?? timeline.top();
      // min is 0 because the stepper counts its steps from min.
      return { value, min: 0, max: SCALE_MAX_MS, step: TYPED_STEP, unit: "ms" };
    },
    onValueChange: (value) => {
      // − and + (and the arrow keys) go to the next round scale, about a tenth away; a typed number is kept.
      const direction = stepping;
      stepping = 0;
      setScale(direction ? stepScale(shownScale() ?? timeline.top(), direction) : roundScale(value));
    },
  });
  function refreshScale() {
    scaleBox.refresh();
    const auto = shownScale() === null;
    scaleAuto.setAttribute("aria-pressed", String(auto));
    el("scale").dataset.auto = String(auto);
  }

  /** The bar colours for the device on show: from the user's times, or following its alert limit. */
  function shownColors(): Colors {
    const row = timelineRow();
    return colorsOf(view().bands, row ? rulesOf(row, settings()).overMs : settings().alertOverMs);
  }
  el("colors-panel").hidden = false;
  const colorsEditor = createColorsEditor({
    button: el<HTMLButtonElement>("colors"),
    panel: el("colors-panel"),
    get: () => view().bands,
    set: setBands,
    // A time a colour cannot take is no failure: its box is red with the reason as its tip, and the status line says it.
    onError: (reason) => sayAside(reason),
  });
  /**
   * Ping's No answer colour (the Colors editor's, colors.lost), which a device that does not answer
   * is drawn in across the page (--ping-lost: its Status cell, the header status, the lanes' offline
   * count; frontend.css). Where it reads under 4.5:1 on a ground it sits on (the lane, a selected
   * row, the sheet, the header's bar), the words take the text colour round them and the dot
   * alone carries the colour.
   */
  let lostDrawn = "";
  function paintLost(color: string) {
    if (color === lostDrawn) return;
    lostDrawn = color;
    const root = document.documentElement;
    root.style.setProperty("--ping-lost", color);
    // Hubble's grounds as the browser has worked them out, whatever form its theme gives them in.
    const probe = document.createElement("i");
    probe.hidden = true;
    document.body.append(probe);
    const grounds = ["--hubble-lane", "--hubble-lane-selected-row", "--hubble-sheet", "--hubble-bar"].map((name) => {
      probe.style.color = `var(${name})`;
      return getComputedStyle(probe).color;
    });
    probe.remove();
    if (lostWordsReadable(color, grounds)) delete root.dataset.lostWords;
    else root.dataset.lostWords = "plain";
  }
  /** The legend: one chip per band, then over the last band and no answer. */
  let legendKey = "";
  function renderLegend() {
    const colors = shownColors();
    paintLost(colors.lost);
    const key = JSON.stringify(colors);
    if (key === legendKey) return;
    legendKey = key;
    const ms = (value: number) => `${Number(value.toPrecision(4))} ms`;
    const chips: [string, string][] = [];
    let from = 0;
    for (const band of colors.bands) {
      chips.push([band.color, from ? `${ms(from).replace(" ms", "")}–${ms(band.upToMs)}` : `Up to ${ms(band.upToMs)}`]);
      from = band.upToMs;
    }
    chips.push([colors.over, colors.bands.length ? `Over ${ms(from)}` : "Answered"]);
    chips.push([colors.lost, "No answer"]);
    el("legend-chips").replaceChildren(
      ...chips.map(([color, text]) => {
        const chip = document.createElement("span");
        const dot = document.createElement("i");
        dot.style.background = color;
        chip.append(dot, text);
        return chip;
      }),
    );
    refreshLive();
  }
  timeline.setPingTime(settings().intervalMs);
  timeline.showLast(spanOf(place.now.span).ms, true);
  el("tl-live").addEventListener("click", () => timeline.backToNow());
  el("tl-now").addEventListener("click", () => timeline.backToNow());
  el("clear-history").addEventListener("click", async () => {
    const sure = await confirm({
      title: "Clear the ping history?",
      message: "This forgets every device's past pings, so the timeline, the strips and the Average, Best, Worst and Lost numbers start again. Devices and alert settings stay. This can't be undone.",
      confirmLabel: "Clear history",
      danger: true,
    });
    if (!sure) return;
    try {
      await client.call("clear-history");
      // What is on screen is the history that was just forgotten.
      live = { ...live, devices: {}, timeline: null };
      refreshLive();
      update();
      void fetchNow();
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    }
  });
  const span = await mountSegmented({
    root: el("span"),
    label: "Show last",
    layout: "inline",
    // After a pinch the timeline shows a stretch that is none of these, so none is selected.
    getState: () => ({ value: timeline.zoomed() ? "" : place.now.span, options: SPANS.map((item) => ({ value: item.id, label: item.label })) }),
    onValueChange: (value) => setSpan(value as SpanId),
  });
  spanReady = true;
  /** Shows a stretch of time in this window: the timeline, the strips and the numbers beside them. */
  function setSpan(value: SpanId) {
    const same = value === place.now.span;
    // Choosing the stretch the list already shows still puts a pinched timeline back on it.
    if (same && !timeline.zoomed()) return;
    place.setSpan(value);
    // Asks for the new stretch's numbers at once; an answer for the old one is dropped (adopt).
    timeline.showLast(spanOf(value).ms);
    if (!same) refreshGrids();
    update();
  }

  /** A new device in a lane of a pane's sheet (the lane last worked in, unless one is named), before `beforeId` or at the lane's end, with its IP Address cell selected. */
  function insert(pane: Pane | undefined, laneId: string | undefined, beforeId: string | null) {
    if (!pane) return;
    if (store.document.devices.length >= MAX_DEVICES) {
      report(`Use up to ${MAX_DEVICES} devices.`);
      return;
    }
    const lane = laneId ?? pane.grid.activeLane();
    const row = pane.shown.newDevice(crypto.randomUUID(), lane);
    if (row && store.submit(insertRows(store.document, [row], beforeId))) {
      if (lane) pane.grid.setActiveLane(lane);
      pane.grid.select(row.id, "host");
      refreshTarget();
    }
  }

  /**
   * A device typed into the free row under a lane's last device, as a row is typed into the Button
   * Matrix: it goes at the lane's end with what was typed. Typing an address alone names it "Device N".
   */
  function create(pane: Pane, laneId: string, typed: Record<string, string>) {
    if (store.document.devices.length >= MAX_DEVICES) {
      report(`Use up to ${MAX_DEVICES} devices.`);
      return;
    }
    const row = pane.shown.newDevice(crypto.randomUUID(), laneId);
    if (!row) return;
    const values = { ...row.values };
    for (const [columnId, text] of Object.entries(typed)) {
      const value = normalizeValue(columnId, text);
      const problem = validateValue(columnId, value);
      // What was typed can't be a device's value: nothing is added, and the reason is said.
      if (problem) {
        report(problem);
        return;
      }
      values[columnId] = value;
    }
    if (store.submit(insertRows(store.document, [{ ...row, values }], null))) {
      pane.grid.setActiveLane(laneId);
      refreshTarget();
    }
  }

  // Lanes: each sheet's devices in named lanes side by side, each with its own list. Hubble's lane
  // header folds a lane and chooses the columns it keeps; these are the lane's other commands.
  /** Asks for a lane's name in Hubble's dialog; null when cancelled. */
  async function askLaneName(title: string, submitLabel: string, value: string): Promise<string | null> {
    const answer = await promptForm({
      title,
      submitLabel,
      fields: [{ id: "name", label: "Name", value, required: true, validate: (typed) => (String(typed).trim().length > 64 ? "Use a name of up to 64 characters." : null) }],
    });
    return answer ? String(answer.name ?? "").trim() : null;
  }
  /** Add lane: a new, empty lane after the sheet's others, named first. It keeps the columns the others keep when collapsed. */
  async function addLaneTo(pane: Pane | undefined) {
    const sheet = pane?.shown.sheet();
    if (!pane || !sheet) return;
    const lanes = lanesOf(store.document, sheet.id);
    if (lanes.length >= MAX_LANES) {
      sayAside(`Use up to ${MAX_LANES} lanes on a sheet.`);
      return;
    }
    let number = lanes.length + 1;
    while (lanes.some((lane) => lane.name.trim().toLowerCase() === `lane ${number}`)) number++;
    const name = await askLaneName("Add lane", "Add lane", `Lane ${number}`);
    if (name === null) return;
    const id = crypto.randomUUID();
    if (tryChange(() => addLane(store.document, id, sheet.id, name))) {
      pane.grid.setActiveLane(id);
      refreshTarget();
    }
  }
  async function renameLaneIn(lane: Lane) {
    const name = await askLaneName("Rename lane", "Rename", lane.name);
    if (name !== null) tryChange(() => renameLane(store.document, lane.id, name));
  }
  /** Remove lane: an empty lane, or one with only counted rows, goes at once. Filled-in devices are named first. */
  async function removeLaneFrom(lane: Lane) {
    const operation = removeLane(store.document, lane.id);
    if (!operation) return;
    const filled = operation.removed.filter(deviceHasData);
    if (filled.length) {
      const names = filled.slice(0, 8).map((row) => valueOf(row, "name")).join(", ");
      const sure = await confirm({
        title: `Remove the ${lane.name} lane?`,
        message: `This takes the lane and its ${operation.removed.length} device${operation.removed.length === 1 ? "" : "s"} off, with their addresses and alert settings, and stops pinging them. Filled in: ${names}${filled.length > 8 ? ` and ${filled.length - 8} more` : ""}. Undo brings them back.`,
        confirmLabel: "Remove lane",
        danger: true,
      });
      if (!sure) return;
    }
    // The lanes may have changed while the question was open, so work it out again.
    const removing = tryChange(() => {
      const again = removeLane(store.document, lane.id);
      if (!again) return null;
      const { removed: _gone, ...change } = again;
      return change;
    });
    if (removing && !filled.length) offerUndo(`${lane.name} lane removed`);
  }
  /** A lane's own menu, from the button at the end of its name. */
  function laneItems(pane: Pane, lane: Lane): SpreadsheetMenuItem[] {
    const peers = lanesOf(store.document, lane.sheetId);
    const index = peers.findIndex((item) => item.id === lane.id);
    return [
      { id: "add-device", label: "Add device", icon: "add", disabled: store.document.devices.length >= MAX_DEVICES, run: () => insert(pane, lane.id, null) },
      { id: "add-lane", label: "Add lane", icon: "add", disabled: peers.length >= MAX_LANES, run: () => void addLaneTo(pane) },
      { separator: true },
      { id: "rename", label: "Rename lane…", run: () => void renameLaneIn(lane) },
      { id: "left", label: "Move lane left", disabled: index <= 0, run: () => tryChange(() => moveLane(store.document, lane.id, -1)) },
      { id: "right", label: "Move lane right", disabled: index < 0 || index >= peers.length - 1, run: () => tryChange(() => moveLane(store.document, lane.id, 1)) },
      { separator: true },
      // The columns this lane keeps beside Device while it is collapsed: here for every lane, one that has
      // nothing to fold just now included, since Hubble's own list is only on a lane with a collapse box.
      {
        id: "kept",
        label: "When collapsed, keep",
        items: view()
          .order.filter((id) => id !== "name" && !hiddenOf(store.document, lane).includes(id))
          .map((id) => {
            const kept = keptOf(lane).includes(id);
            return {
              id: `kept:${id}`,
              label: `${kept ? "✓" : "\u2003"} ${id === "strip" ? spanOf(place.now.span).heading : columnOf(id)!.label}`,
              run: () => void tryChange(() => setLaneKept(store.document, lane.id, kept ? keptOf(lane).filter((item) => item !== id) : [...keptOf(lane), id])),
            };
          }),
      },
      // Every lane, on every sheet, then shows the columns this one shows, open and collapsed.
      { id: "match", label: "Match all lanes", disabled: lanesMatch(store.document), run: () => tryChange(() => matchLanes(store.document, lane.id)) },
      { separator: true },
      { id: "remove", label: "Remove lane", icon: "delete", danger: true, disabled: peers.length < 2, run: () => void removeLaneFrom(lane) },
    ];
  }

  /** Removes devices as one undo step. One row goes at once; several are named first when any is filled in. */
  async function removeDevices(rowIds: readonly string[]) {
    const going = store.document.devices.filter((row) => rowIds.includes(row.id));
    if (!going.length) return;
    const filled = going.filter(deviceHasData);
    if (going.length > 1 && filled.length) {
      const names = filled.slice(0, 8).map((row) => valueOf(row, "name")).join(", ");
      const sure = await confirm({
        title: `Remove ${going.length} devices?`,
        message: `This takes ${going.length} devices off the list, with their addresses and alert settings. Filled in: ${names}${filled.length > 8 ? ` and ${filled.length - 8} more` : ""}. Undo brings them back.`,
        confirmLabel: "Remove devices",
        danger: true,
      });
      if (!sure) return;
    }
    // The list may have changed while the question was open.
    const still = going.map((row) => row.id).filter((id) => store.document.devices.some((row) => row.id === id));
    if (!still.length || !store.submit(removeRows(store.document, still))) return;
    // Asked first, the removal has had its warning. One that went at once says so and offers Undo.
    if (going.length > 1 && filled.length) return;
    const name = (still.length === 1 && valueOf(going.find((row) => row.id === still[0])!, "name")) || "";
    offerUndo(still.length === 1 ? (name ? `${name} removed` : "Device removed") : `${still.length} devices removed`);
  }

  /** The toast for the change just made, with Undo while that change is still the last one made here. */
  let undoOffer: { entry: Mutation; toast?: ToastHandle } | undefined;
  function offerUndo(title: string) {
    undoOffer?.toast?.dismiss();
    const entry = store.undo.at(-1);
    if (!entry) return;
    const offer: NonNullable<typeof undoOffer> = { entry };
    undoOffer = offer;
    void showToast({
      title,
      undo: () => {
        if (undoOffer === offer && store.undo.at(-1) === entry) store.history(false);
        undoOffer = undefined;
      },
    })
      .then((toast) => {
        if (undoOffer === offer) offer.toast = toast;
        else toast.dismiss();
      })
      .catch(() => undefined);
  }
  /** Another change, here or by Undo, is now the last one: the toast's Undo would put back the wrong thing. */
  function settleUndoOffer() {
    if (!undoOffer || store.undo.at(-1) === undoOffer.entry) return;
    undoOffer.toast?.dismiss();
    undoOffer = undefined;
  }

  // Sheets: Hubble's tabs, under each pane's list. Each sheet holds its own devices; all are pinged.
  /**
   * What the status line says of something asked for that the page did not do and that is no failure: a count out of
   * range, a tab name that cannot be used, a colour's time out of order. No toast says it. It goes with the next
   * change to the list.
   */
  let aside = "";
  let asideOver: unknown;
  const sayAside = (words: string) => {
    aside = words;
    asideOver = store.document;
    update();
  };
  const tryChange = (make: () => Mutation | null): boolean => {
    try {
      const operation = make();
      return !!operation && store.submit(operation);
    } catch (error) {
      // A tab name that cannot be used, or one tab too many, is no failure: the status line says why.
      sayAside(error instanceof Error ? error.message : String(error));
      return false;
    }
  };
  /** Keeps the sheet each pane shows, for the next time the page opens here. */
  const savePanes = () => {
    if (!own && panes.length) place.setPanes(panes.map((pane) => pane.shown.openId()));
  };
  /** Opens a sheet in a pane. It is no change to the list, and no undo step. */
  function openSheet(pane: Pane, id: string) {
    setActive(pane);
    if (!pane.shown.open(id)) return;
    savePanes();
    pane.grid.refresh();
    update();
  }
  /** Remove sheet, from its tab's menu in any pane. */
  async function removeSheetFrom(id: string) {
    const operation = removeSheet(store.document, id);
    if (!operation) return;
    const { removed } = operation;
    const name = sheetsOf(store.document).find((sheet) => sheet.id === id)?.name ?? "this sheet";
    // An empty sheet, or one with only counted rows, goes at once. Filled-in devices are named first.
    const filled = removed.filter(deviceHasData);
    if (filled.length) {
      const names = filled.slice(0, 8).map((row) => valueOf(row, "name")).join(", ");
      const sure = await confirm({
        title: `Remove the ${name} sheet?`,
        message: `This takes the sheet and its ${removed.length} device${removed.length === 1 ? "" : "s"} off, with their addresses and alert settings, and stops pinging them. Filled in: ${names}${filled.length > 8 ? ` and ${filled.length - 8} more` : ""}. Undo brings them back.`,
        confirmLabel: "Remove sheet",
        danger: true,
      });
      if (!sure) return;
    }
    // The sheets may have changed while the question was open, so work it out again.
    let leaving: Pane[] = [];
    const removing = tryChange(() => {
      const again = removeSheet(store.document, id);
      if (!again) return null;
      // The sheet beside it opens in each pane that showed it; an Undo opens this one there again.
      leaving = panes.filter((pane) => pane.shown.openId() === id);
      for (const pane of leaving) pane.shown.leave(id);
      const { removed: _gone, ...change } = again;
      return change;
    });
    if (!removing) for (const pane of leaving) pane.shown.open(id);
    savePanes();
  }

  /** Makes a pane the one Add device and the Devices box work on. */
  function setActive(pane: Pane) {
    const index = panes.indexOf(pane);
    if (index < 0 || index === active) return;
    active = index;
    markPanes();
    refreshTarget();
  }
  /** With several panes, the active one is marked by a line over its headers. */
  function markPanes() {
    panes.forEach((pane, index) => (pane.section.dataset.active = String(panes.length > 1 && index === active)));
  }
  /** The lane Add device and the Devices box work on in a pane, when its sheet has several: the one last worked in. */
  function targetLane(pane: Pane): Lane | undefined {
    const lanes = pane.shown.lanes();
    if (lanes.length < 2) return undefined;
    const id = pane.grid?.activeLane();
    return lanes.find((lane) => lane.id === id) ?? lanes[0];
  }
  /** The Devices box counts the active pane's sheet, or the lane worked in when it has several, and says which that is. */
  function refreshTarget() {
    const pane = activePane();
    const several = panes.length > 1;
    const name = pane?.shown.sheet()?.name ?? "";
    // With several lanes on the sheet, they work on one lane: the one last worked in.
    const lane = pane ? targetLane(pane) : undefined;
    const target = el("pane-target");
    target.hidden = !several && !lane;
    const where = [lane ? `in ${lane.name}` : "", several ? `on ${name}` : ""].filter(Boolean).join(" ");
    setText(target, where);
    setAttribute(
      target,
      "data-hubble-tip",
      lane
        ? `Add device and the Devices box work on the ${lane.name} lane${several ? ` of the ${name} pane` : ""}, the one last clicked in`
        : several
          ? `Add device and the Devices box work on the ${name} pane, the one last clicked in`
          : "",
    );
    // Never overwrite the number while it is being typed.
    const counter = el<HTMLInputElement>("device-count");
    const onSheet = String(lane ? laneRows(store.document, lane.id).length : (pane?.shown.rows().length ?? 0));
    if (document.activeElement !== counter && counter.value !== onSheet) counter.value = onSheet;
  }

  const template = el<HTMLTemplateElement>("pane-template");
  let panesOpened = 0;
  /** Opens a pane at `index` showing `sheetId`, or the first sheet if that one is gone. */
  async function openPane(sheetId: string | undefined, index: number): Promise<Pane> {
    const section = template.content.firstElementChild!.cloneNode(true) as HTMLElement;
    const find = <T extends HTMLElement = HTMLElement>(selector: string) => section.querySelector<T>(selector)!;
    const parts = {
      table: find<HTMLTableElement>(".device-grid"),
      viewport: find(".sheet-scroll"),
      empty: find(".empty"),
      emptyTitle: find(".empty-title"),
      emptyAdd: find<HTMLButtonElement>(".empty-add"),
      bar: find(".pane-bar"),
      tabs: find(".sheet-tabs"),
      zoom: find(".pane-zoom"),
      addPane: find<HTMLButtonElement>(".add-pane"),
      close: find<HTMLButtonElement>(".pane-close"),
    };
    // A sheet's window shows its own sheet; every pane of the whole page shows the sheet open in it.
    const shown = sheetWindow(own ? client : PANE_PAGE, store, sheetId);
    // Each pane's buttons keep their focus through a redraw by a key of that pane's own.
    const paneKey = `pane-${++panesOpened}`;
    parts.emptyAdd.dataset.hubbleKey = `${paneKey}:add-first`;
    parts.addPane.dataset.hubbleKey = `${paneKey}:add-pane`;
    parts.close.dataset.hubbleKey = `${paneKey}:close`;
    const container = el("panes");
    container.insertBefore(section, container.children[index] ?? null);
    const stops: (() => void)[] = [];
    const pane: Pane = {
      section,
      shown,
      parts,
      grid: undefined as unknown as Grid,
      dispose() {
        for (const stop of stops) stop();
        pane.tabs?.dispose();
        pane.grid.dispose();
        shown.dispose();
        section.remove();
      },
    };
    pane.grid = await createDeviceGrid({
      table: parts.table,
      viewport: parts.viewport,
      store,
      live: () => live.devices,
      rows: () => shown.rows(),
      lanes: () => shown.lanes(),
      laneItems: (lane) => laneItems(pane, lane),
      onRenameLane: (laneId, name) => tryChange(() => renameLane(store.document, laneId, name)),
      // A lane's switch raises no toast: pressing it again is its undo (the owner's choice). Edit › Undo still has it.
      onPauseLane: (laneId, paused) => void tryChange(() => setLanePaused(store.document, laneId, paused)),
      span: () => place.now.span,
      sheet: () => shown.openId(),
      // A sheet's own window has no pane bar: its one list's zoom sits in the toolbar.
      zoomSlot: own ? el("own-zoom") : parts.zoom,
      onInsert: (laneId, beforeId) => insert(pane, laneId, beforeId),
      onCreate: (laneId, values) => create(pane, laneId, values),
      onAddLane: () => void addLaneTo(pane),
      onRemove: (rowIds) => void removeDevices(rowIds),
      onSelect(rowId) {
        setActive(pane);
        refreshTabs();
        refreshTarget();
        if (rowId === selectedId) return;
        selectedId = rowId;
        windowVersion++;
        updateTimeline();
        void fetchNow();
      },
      onError: report,
    });
    // A sheet's own window has no sheet tabs and no more panes: it shows its one sheet and never opens another.
    if (own) {
      parts.bar.hidden = true;
      el("own-zoom").hidden = false;
    }
    else
      pane.tabs = await mountSpreadsheetSheets({
        root: parts.tabs,
        getState: () => ({
          sheets: sheetsOf(store.document).map(({ id, name }) => ({ id, name })),
          activeSheetId: shown.openId(),
          counts: new Map(sheetsOf(store.document).map((sheet) => [sheet.id, sheetRows(store.document, sheet.id).length])),
          canMoveSelection: pane.grid.selectedRows().length > 0,
        }),
        onSelect: (id) => openSheet(pane, id),
        onCreate(name) {
          // The new sheet opens in this pane, and only here.
          const id = crypto.randomUUID();
          if (tryChange(() => addSheet(store.document, id, name))) openSheet(pane, id);
        },
        onRename: (id, name) => tryChange(() => renameSheet(store.document, id, name)),
        onReorder: (id, beforeId) => tryChange(() => moveSheet(store.document, id, beforeId)),
        onMoveSelection: (id) => tryChange(() => moveRowsToSheet(store.document, pane.grid.selectedRows(), id)),
        onRemove: (id) => void removeSheetFrom(id),
      });
    // Clicking or typing anywhere in a pane makes it the one Add device and the Devices box work on.
    for (const type of ["pointerdown", "focusin"]) section.addEventListener(type, () => setActive(pane), true);
    // A selection made by dragging or with the keyboard changes no device, so look again after each.
    for (const type of ["pointerup", "keyup"]) parts.table.addEventListener(type, () => refreshTabs());
    parts.emptyAdd.addEventListener("click", () => insert(pane, undefined, null));
    parts.addPane.addEventListener("click", () => void addPane());
    // In a narrow pane Add pane is its icon alone, so the sheet tabs keep room beside Hubble's zoom control.
    const roomy = new ResizeObserver(() =>
      setAttribute(parts.addPane, "data-icon-only", String(parts.bar.clientWidth > 0 && parts.bar.clientWidth < ADD_PANE_WORDS_MIN)),
    );
    roomy.observe(parts.bar);
    stops.push(() => roomy.disconnect());
    parts.close.addEventListener("click", () => closePane(pane));
    // The timeline keeps the panes' headers and two rows on show, so it fits again as a list changes size.
    stops.push(grip.observe(parts.table), grip.observe(parts.empty), grip.observe(parts.bar));
    return pane;
  }

  let opening = false;
  /** Add pane: another pane on the right, on the first sheet no pane shows, or else the active pane's. */
  async function addPane() {
    if (own || opening || panes.length >= MOST_PANES) return;
    opening = true;
    try {
      const showing = panes.map((pane) => pane.shown.openId());
      const sheetId = sheetsOf(store.document).find((sheet) => !showing.includes(sheet.id))?.id ?? activePane()?.shown.openId();
      const pane = await openPane(sheetId, panes.length);
      panes.push(pane);
      active = panes.length - 1;
      layoutPanes();
      savePanes();
      update();
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    } finally {
      opening = false;
    }
  }
  /** Closes a pane. Its sheet and devices stay; only this window stops showing it. */
  function closePane(pane: Pane) {
    const index = panes.indexOf(pane);
    if (index < 0 || panes.length < 2) return;
    panes.splice(index, 1);
    pane.dispose();
    if (active > index) active--;
    active = Math.min(active, panes.length - 1);
    layoutPanes();
    savePanes();
    update();
    // The button that was pressed is gone, so the keyboard goes on from the active pane's list.
    activePane()?.parts.table.focus({ preventScroll: true });
  }
  /** After a pane opens or closes: the first pane's ids, Add pane on the last, × on each when there are several. */
  function layoutPanes() {
    panes.forEach((pane, index) => {
      for (const [part, id] of FIRST_PANE_IDS) {
        if (index === 0) pane.parts[part].id = id;
        else pane.parts[part].removeAttribute("id");
      }
      pane.parts.addPane.hidden = index !== panes.length - 1;
      pane.parts.addPane.disabled = panes.length >= MOST_PANES;
      setAttribute(pane.parts.addPane, "data-hubble-tip", panes.length >= MOST_PANES ? `Up to ${MOST_PANES} panes side by side` : "Show another sheet in a pane beside this one");
      pane.parts.close.hidden = panes.length < 2;
    });
    el("work").style.setProperty("--pane-count", String(panes.length));
    markPanes();
    refreshTarget();
    grip.refresh();
  }

  /**
   * The Columns list: one section for each lane of the sheet worked in, as on the Button Matrix.
   * Show and When collapsed are each lane's own: the columns it shows, and the ones it keeps beside
   * Device while it is collapsed. A section's Expanded or Collapsed word folds its lane. Match lanes,
   * beside the list's button, gives every lane the columns of the lane worked in. Device is left
   * out: a device has to stay recognisable, so it can't be hidden or moved.
   */
  const COLUMN_OF_LANE = "|";
  const laneColumnId = (laneId: string, columnId: string) => `${laneId}${COLUMN_OF_LANE}${columnId}`;
  const columnOfItem = (id: string) => id.slice(id.lastIndexOf(COLUMN_OF_LANE) + 1);
  const laneOfItem = (id: string) => id.slice(0, id.lastIndexOf(COLUMN_OF_LANE));
  const isLaneItem = (id: string) => !id.includes(COLUMN_OF_LANE);
  const laneById = (id: string) => allLanes(store.document).find((lane) => lane.id === id);
  /** Show ticks, for one lane or several, as one step. */
  function showColumns(changes: readonly { id: string; visible: boolean }[]) {
    const hidden = new Map<string, Set<string>>();
    for (const change of changes) {
      const lane = laneById(laneOfItem(change.id));
      if (!lane) continue;
      const columnId = columnOfItem(change.id);
      const set = hidden.get(lane.id) ?? new Set(hiddenOf(store.document, lane));
      if (change.visible) set.delete(columnId);
      else {
        set.add(columnId);
        for (const pane of panes) pane.grid.leaveColumn(columnId, lane.id);
      }
      hidden.set(lane.id, set);
    }
    tryChange(() => setLanesHidden(store.document, new Map([...hidden].map(([laneId, set]) => [laneId, [...set]]))));
  }
  /** The lane Match lanes makes the others follow: the one last worked in, on the sheet worked in. */
  const followedLane = () => {
    const lanes = activePane()?.shown.lanes() ?? [];
    return lanes.find((lane) => lane.id === activePane()?.grid?.activeLane()) ?? lanes[0];
  };
  /** Match lanes: every lane, on every sheet, shows the columns the lane worked in shows, open and collapsed. */
  const matchFromActive = () => {
    const lane = followedLane();
    if (lane) tryChange(() => matchLanes(store.document, lane.id));
  };
  // A Hubble whose Columns menu takes a page's own commands (module-spreadsheet-column-actions-v1) has
  // Match lanes in the menu itself; an older one keeps it as a button beside the menu's own.
  const matchInMenu = await spreadsheetColumnActionsSupported().catch(() => false);
  el("match-lanes").hidden = matchInMenu;
  const columnEditor = await mountSpreadsheetColumnEditor({
    root: el("columns"),
    getActions: () => {
      const lane = followedLane();
      const same = lanesMatch(store.document);
      return [
        {
          id: "match-lanes",
          label: "Match lanes",
          disabled: same || !lane,
          title: same ? "Every lane already shows the same columns" : `Gives every lane the columns ${lane?.name ?? "this lane"} shows, open and collapsed`,
        },
      ];
    },
    onAction(id) {
      if (id === "match-lanes") matchFromActive();
    },
    getItems: () =>
      (activePane()?.shown.lanes() ?? []).map((lane) => ({
        id: lane.id,
        label: lane.name,
        expanded: !lane.collapsed,
        fields: view()
          .order.filter((id) => id !== "name")
          .map((id) => ({
            id: laneColumnId(lane.id, id),
            label: id === "strip" ? spanOf(place.now.span).heading : columnOf(id)!.label,
            visible: !hiddenOf(store.document, lane).includes(id),
            shownWhenCollapsed: keptOf(lane).includes(id),
          })),
      })),
    onVisibilityChange: (id, visible) => showColumns([{ id, visible }]),
    // A section's tick-all, or a drag down the Show ticks: one step.
    onVisibilityChanges: showColumns,
    onMove(id, beforeId) {
      // A section is a lane, moved among the sheet's lanes; a column moves in every lane.
      if (isLaneItem(id)) tryChange(() => moveLaneBefore(store.document, id, beforeId));
      else store.submit(columnMoveChange(store.document, columnOfItem(id), beforeId === null ? null : columnOfItem(beforeId)));
    },
    onExpandedChange: (laneId, expanded) => void tryChange(() => foldLanes(store.document, [laneId], !expanded)),
    onShownWhenCollapsedChanges(changes) {
      // The ticks of one lane's section: the columns that lane keeps while collapsed, as one step.
      const lane = changes[0] ? laneById(laneOfItem(changes[0].id)) : undefined;
      if (!lane) return;
      const kept = new Set(keptOf(lane));
      for (const change of changes) {
        if (laneOfItem(change.id) !== lane.id) continue;
        if (change.shownWhenCollapsed) kept.add(columnOfItem(change.id));
        else kept.delete(columnOfItem(change.id));
      }
      tryChange(() => setLaneKept(store.document, lane.id, [...kept]));
    },
  });
  // Match lanes: every lane, on every sheet, shows the columns the lane worked in shows, open and collapsed.
  el("match-lanes").addEventListener("click", matchFromActive);

  // The timeline's size in this window: its grip drags it and a click hides the graph. A short
  // window shows a smaller graph and keeps rows of the device list (graph-fit.ts).
  const grip = mountGraphGrip({
    get: () => ({ height: place.now.graphHeight, hidden: place.now.graphHidden === true }),
    set: (hidden, height) => place.setGraph(hidden, height),
    onFit: (fit) => {
      // Bars that come back are fetched for the room they have now, not the room they had hidden.
      const reopened = graphFit?.folded === true && !fit.folded;
      graphFit = fit;
      if (reopened) {
        windowVersion++;
        void fetchNow();
      }
      if (!fit.controls) colorsEditor.close();
      showBackToNow();
    },
    listMin: () => Math.max(0, ...panes.map(paneMin)),
    docked: () => el("app").dataset.dock === "right",
  });
  /** The least of a pane kept on show: its sheet tabs, its header and two rows, or its empty box. */
  function paneMin(pane: Pane) {
    const { table, empty, bar } = pane.parts;
    // As a lane the list starts a little below the toolbar, and that room counts too.
    let list = table.offsetTop + (table.tHead?.offsetHeight ?? 0);
    const rows = table.tBodies[0]?.rows;
    for (let index = 0; index < Math.min(2, rows?.length ?? 0); index++) list += rows![index]!.offsetHeight;
    if (!empty.hidden) list = Math.max(list, empty.offsetTop + empty.offsetHeight + 12);
    return list + (bar.hidden ? 0 : bar.offsetHeight);
  }

  // Where the timeline is: under the panes, or, from its right-click menu, a pane of its own on
  // their right. A window too narrow for that keeps it under them until it is wider again.
  function applyDock() {
    const dock = place.now.dock === "right" && el("work").clientWidth >= DOCK_MIN_WIDTH ? "right" : "bottom";
    if (el("app").dataset.dock === dock) return;
    el("app").dataset.dock = dock;
    grip.refresh();
    // The bars are fetched again for the room they have now.
    windowVersion++;
    void fetchNow();
  }
  function setDock(dock: "bottom" | "right") {
    place.setDock(dock);
    applyDock();
    if (dock === "right" && el("app").dataset.dock !== "right")
      void showToast({ title: "The window is too narrow for the timeline on the right", message: "It moves there once the window is wider." }).catch(() => undefined);
  }
  new ResizeObserver(applyDock).observe(el("work"));
  const timelineMenu = await createSpreadsheetContextMenu({ root: el("chart"), onError: (error) => report(error.message) });
  el("timeline").addEventListener("contextmenu", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    // A box being typed in and the Colors panel keep their own menus, and so does text picked to copy.
    if (target?.closest("input, select, textarea, .colors-panel")) return;
    const picked = document.getSelection();
    if (picked && !picked.isCollapsed && picked.anchorNode && el("timeline").contains(picked.anchorNode)) return;
    event.preventDefault();
    const right = place.now.dock === "right";
    let { clientX: x, clientY: y } = event;
    // From the keyboard (the menu key, or Shift-F10) there is no pointer: the menu opens by what has focus.
    if (!x && !y && target) {
      const box = target.getBoundingClientRect();
      x = box.left + 16;
      y = box.top + 16;
    }
    timelineMenu.open({
      x,
      y,
      label: "Timeline",
      items: [{ id: "dock", label: right ? "Move back under the sheets" : "Move to a pane on the right", run: () => setDock(right ? "bottom" : "right") }],
    });
  });

  // The panes this window was left with: a sheet's window shows its one sheet.
  for (const sheetId of own ? [undefined] : [place.now.sheetId, ...(place.now.panes ?? [])]) panes.push(await openPane(sheetId, panes.length));
  layoutPanes();
  applyDock();
  /**
   * Text size: the lists' own saved setting, which Hubble draws in every pane's list, in its rows.
   * A press saves the size, and the store's change draws it in each list in the same frame
   * (ui-grid.ts, setTextSize): panes come and go, so the tool is not given a fixed list of sheets.
   * Without a saved size the lists are at Hubble's own, read from a list. It is mounted once the
   * first list is there; update() before then (a press during start-up) has no tool to refresh.
   */
  textSize = await mountSpreadsheetToolbar({
    root: el("text-size"),
    textSize: { get: () => view().textSize ?? panes[0]!.grid.metrics().baseTextSize, onChange: (value) => void setView({ textSize: value }) },
  });


  function updateTimeline() {
    // The timeline shows a device a pane shows: the one picked in this window, or else the active pane's first.
    const row = timelineRow();
    if (row?.id !== selectedId) windowVersion++;
    selectedId = row?.id;
    const summary = row ? live.devices[row.id] : undefined;
    const rules = row ? rulesOf(row, settings()) : { overMs: null, lostMs: null };
    const limit = rules.overMs;
    setText(el("tl-name"), row ? valueOf(row, "name") : "No device selected");
    const when = [limit !== null ? `over ${limit} ms` : "", rules.lostMs !== null ? `no answer for ${formatDuration(rules.lostMs)}` : ""].filter(Boolean);
    setText(el("tl-sub"), row ? [valueOf(row, "host") || "No IP address", when.length ? `alert ${when.join(" or ")}` : "no alerts"].join(" · ") : "");
    const stat = (label: string, value: number | null | undefined, percent = false): [string, string] =>
      [label, value === null || value === undefined ? "—" : percent ? `${value.toFixed(1)}%` : formatMs(value)];
    const stats = summary && summary.state !== "not-checked"
      ? [stat("Now", summary.now), stat("Average", summary.average), stat("Best", summary.best), stat("Worst", summary.worst), stat("Lost", summary.lostPct, true)]
      : [];
    // Each number is its own element and only one that changed is written, so a highlight on
    // the others stays while Now changes with every ping.
    const statLine = el("tl-stats");
    if (statLine.childElementCount !== stats.length)
      statLine.replaceChildren(
        ...stats.map(([label]) => {
          const item = document.createElement("span");
          item.append(`${label} `, document.createElement("b"));
          return item;
        }),
      );
    stats.forEach(([, value], index) => setText(statLine.children[index]!.lastElementChild!, value));
    timeline.setDevice(row?.id);
    timeline.setBands(view().bands);
    renderLegend();
    colorsEditor.refresh();
    timeline.setData(row && live.timeline?.deviceId === row.id ? live.timeline : undefined, limit, timelineFresh);
    timelineFresh = false;
  }

  function update() {
    settleUndoOffer();
    // A sheet's window says when its sheet has been removed, and shows it again if it is put back.
    const first = panes[0];
    const gone = !!first?.shown.gone();
    if (gone !== goneShown) {
      goneShown = gone;
      applyHidden();
    }
    const sheet = first?.shown.sheet();
    if (own && sheet && el("app-sub").textContent !== sheet.name) el("app-sub").textContent = sheet.name;
    textSize?.refresh();
    timeline.setPingTime(settings().intervalMs);
    pinging.refresh();
    notify.refresh();
    spanZoomed = timeline.zoomed();
    span.refresh();
    columnEditor.refresh();
    if (every.value !== String(settings().intervalMs)) every.value = String(settings().intervalMs);
    if (size.value !== String(settings().sizeBytes)) size.value = String(settings().sizeBytes);
    const over = settings().alertOverMs === null ? "" : String(settings().alertOverMs);
    if (alertOver.value !== over) alertOver.value = over;
    const lost = settings().alertLostMs === null ? "" : String(settings().alertLostMs);
    if (alertLost.value !== lost) alertLost.value = lost;
    timeline.setScale(place.now.scaleMs ?? null);
    refreshScale();
    if (store.error !== lastSaveError) {
      lastSaveError = store.error;
      if (lastSaveError && !cellRefusal(store)) report(lastSaveError);
    }
    if (aside && store.document !== asideOver) aside = "";
    const devices = store.document.devices;
    const wanted = (rows: typeof devices) => rows.filter((row) => valueOf(row, "enabled") === "TRUE" && valueOf(row, "host"));
    // A device in a lane whose own switch is off is not pinged, and is counted apart.
    const pinged = (rows: typeof devices) => wanted(rows).filter((row) => !rowPaused(store.document, row));
    const pingedRows = pinged(devices);
    // The status counts the devices on show: all of them in the whole page, the sheet's in its own window.
    const listed = own ? (first?.shown.rows() ?? []) : devices;
    const states = pinged(listed).map((row) => (settings().pinging ? (live.devices[row.id]?.state ?? "not-checked") : "not-checked"));
    const pausedHere = wanted(listed).length - pinged(listed).length;
    // Every device on show is in a paused lane: the page says Paused, as it does for its own switch.
    const allPaused = !settings().pinging || (pausedHere > 0 && !states.length);
    const checked = states.filter((state) => state !== "not-checked").length;
    const online = states.filter((state) => state === "online" || state === "slow").length;
    const offline = states.filter((state) => state === "offline").length;
    const slow = states.filter((state) => state === "slow").length;
    const fleet = el("fleet-status");
    // What is wrong, in words: "3 of 5 online · 1 offline · 1 slow".
    setText(
      el("fleet-status"),
      !listed.length
        ? own
          ? "No devices on this sheet"
          : "No devices yet"
        : allPaused
          ? "Paused"
          : [`${online} of ${checked} online`, offline ? `${offline} offline` : "", slow ? `${slow} slow` : "", pausedHere ? `${pausedHere} paused` : ""].filter(Boolean).join(" · "),
    );
    // Hubble's dot and words: healthy while every device pinged answers, attention while the worst is
    // one that is slow, off while pinging is paused, and no tone before any device has been checked.
    // While one is offline the dot and words are Ping's own purple instead (frontend.css).
    const purple = !allPaused && offline > 0;
    if (purple) setAttribute(fleet, "data-hubble-own", "While a device is offline the status is Ping's own purple, its dot and its words (owner decision 15): no Hubble tone is that purple");
    else fleet.removeAttribute("data-hubble-own");
    const tone = allPaused ? "off" : purple || !checked ? "" : slow ? "attention" : "healthy";
    if (tone) setAttribute(fleet, "data-tone", tone);
    else fleet.removeAttribute("data-tone");
    fleet.removeAttribute("data-busy");
    const saveStatus = el("save-status");
    const problem = store.error || live.problem || aside;
    setText(saveStatus, problem || (store.pending.length ? "Saving…" : store.invalid.size ? "Correct the highlighted cell" : "All changes saved"));
    // The failure tone only on words that say something is wrong: "Saving…" stays plain while another cell waits to be corrected.
    if (problem || (!store.pending.length && store.invalid.size > 0)) setAttribute(saveStatus, "data-tone", "failure");
    else saveStatus.removeAttribute("data-tone");
    const count = pingedRows.length;
    const pausedCount = wanted(devices).length - count;
    setText(
      el("data-use"),
      settings().pinging && (count > 0 || !pausedCount)
        ? `${count} device${count === 1 ? "" : "s"}${pausedCount ? ` (${pausedCount} paused)` : ""} · ${settings().sizeBytes} bytes every ${formatInterval(settings().intervalMs)} · about ${formatRate(bytesPerSecond(count, settings()))} in total · Alerts go to the Status Log${settings().notify ? ", a notification" : ""} and any key that shows the device`
        : "Paused · nothing is being sent",
    );
    refreshPingingBar();
    refreshTarget();
    for (const pane of panes) {
      // A sheet with several lanes always shows them, each with its own Add device; one empty lane shows the sheet's words.
      pane.parts.empty.hidden = pane.shown.rows().length > 0 || pane.shown.lanes().length > 1;
      setText(pane.parts.emptyTitle, devices.length ? "No devices on this sheet" : "No devices yet");
      const name = pane.shown.sheet()?.name ?? "Ping";
      setAttribute(pane.section, "aria-label", `${name} pane`);
      setAttribute(pane.parts.table, "aria-label", panes.length > 1 ? `${name} devices` : "Ping devices");
    }
    el<HTMLButtonElement>("add-device").disabled = devices.length >= MAX_DEVICES;
    // One button for both: Collapse all while any lane is open, Expand all once every lane is collapsed.
    const foldButton = el<HTMLButtonElement>("fold-lanes");
    const allFolded = everyLaneFolded();
    setText(foldButton, allFolded ? "Expand all" : "Collapse all");
    setAttribute(foldButton, "data-hubble-tip", allFolded ? "Open every lane on this sheet" : "Collapse every lane on this sheet to the columns it keeps");
    // Match lanes names the lane the others will follow, and is dimmed while they already match.
    const matchButton = el<HTMLButtonElement>("match-lanes");
    const follow = followedLane();
    matchButton.disabled = lanesMatch(store.document);
    setAttribute(matchButton, "data-hubble-tip", follow ? `Give every lane the columns ${follow.name} shows, open and collapsed` : "");
    refreshTabs();
    updateTimeline();
  }
  store.subscribe(update);

  /**
   * The Pinging row, the page's first under its header: the page's own switch, Ping all lanes, which
   * switches the page and every lane back on, Ping every and Size. It says nothing of what is paused:
   * the switches and the lanes' strips do (the owner's choice, December 2026).
   */
  function refreshPingingBar() {
    const off = pausedLanes(store.document).length;
    const on = settings().pinging;
    const button = el<HTMLButtonElement>("ping-all-lanes");
    button.disabled = on && !off;
    const paused = off === 1 ? "the paused lane" : `the ${off} paused lanes`;
    const where = sheetsOf(store.document).length > 1 ? ", on every sheet" : "";
    setAttribute(
      button,
      "data-hubble-tip",
      !on ? (off ? `Turns Pinging on, and ${paused}${where}` : "Turns Pinging on") : off ? `Turns on ${paused}${where}` : "Every lane is pinging",
    );
  }
  // The page's own switch first, as it can be off with every lane on, then every lane, each its own step.
  el("ping-all-lanes").addEventListener("click", () => {
    if (!settings().pinging) setSettings({ pinging: true });
    tryChange(() => pingAllLanes(store.document));
  });

  el("add-device").addEventListener("click", () => insert(activePane(), undefined, null));
  el("add-lane").addEventListener("click", () => void addLaneTo(activePane()));
  // Collapse all and Expand all: every lane of the sheet worked in, as one step.
  function everyLaneFolded() {
    const lanes = activePane()?.shown.lanes() ?? [];
    return lanes.length > 0 && lanes.every((lane) => lane.collapsed === true);
  }
  const foldAll = (collapsed: boolean) => tryChange(() => foldLanes(store.document, (activePane()?.shown.lanes() ?? []).map((lane) => lane.id), collapsed));
  el("fold-lanes").addEventListener("click", () => foldAll(!everyLaneFolded()));

  // The Devices box sets how many rows there are: new blank ones at the end, or the last ones taken off.
  const countInput = el<HTMLInputElement>("device-count");
  let counting = false;
  async function applyCount() {
    if (counting) return;
    counting = true;
    try {
      const pane = activePane();
      const operation = pane?.shown.count(countInput.value.trim() === "" ? NaN : Number(countInput.value), () => crypto.randomUUID(), targetLane(pane)?.id);
      if (!operation) return;
      const { removed, ...mutation } = operation;
      const filled = removed.filter(deviceHasData);
      // Rows that were only counted go without asking. Filled-in ones are named first; Undo brings them back.
      if (filled.length) {
        const names = filled.map((row) => valueOf(row, "name")).join(", ");
        const sure = await confirm({
          title: `Remove ${removed.length} device${removed.length === 1 ? "" : "s"}?`,
          message: `This takes the last ${removed.length === 1 ? "device" : `${removed.length} devices`} off the list, with their addresses and alert settings. Filled in: ${names}. Undo brings them back.`,
          confirmLabel: removed.length === 1 ? "Remove device" : "Remove devices",
          danger: true,
        });
        if (!sure) return;
      }
      store.submit(mutation);
    } catch (error) {
      // A count the list cannot hold is no failure: the box goes back to what it had and the status line says the range.
      sayAside(error instanceof Error ? error.message : String(error));
    } finally {
      counting = false;
      refreshTarget();
    }
  }
  countInput.addEventListener("change", () => void applyCount());
  countInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      countInput.blur();
    } else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.altKey && !event.metaKey) {
      // A text box, so the toolbar's Left and Right reach past it; Up and Down still step the count.
      event.preventDefault();
      const now = Number(countInput.value.trim() || "0");
      if (!Number.isInteger(now)) return;
      countInput.value = String(Math.min(MAX_DEVICES, Math.max(0, now + (event.key === "ArrowUp" ? 1 : -1))));
      void applyCount();
    }
  });

  /** A request, with what it was asked for, so its answer can be told from a later one's. */
  function request(after: number) {
    const wanted = timeline.window();
    const body: LiveRequest = { after, span: place.now.span, ...(selectedId ? { timeline: { deviceId: selectedId, ...wanted } } : {}) };
    return { body, span: place.now.span, version: windowVersion };
  }
  /**
   * Takes an answer. The worker holds a request open until there is a new ping, so an answer can
   * arrive after the time frame, the zoom or the device has changed. Such an answer is for a view
   * that is gone: its table numbers are dropped if the time frame changed, and its timeline is
   * always dropped, or the bars would jump back to the old view and forward again.
   */
  function adopt(reply: LiveReply, asked: { span: string; version: number }) {
    follow.saw(reply.revision);
    if (reply.sequence < live.sequence || asked.span !== place.now.span) return;
    const current = asked.version === windowVersion && (!selectedId || reply.timeline?.deviceId === selectedId);
    live = current ? reply : { ...reply, timeline: live.timeline };
    if (current) timelineFresh = true;
    refreshLive();
    update();
  }

  /** An answer right away, for a new selection or a moved timeline. */
  async function fetchNow() {
    if (fetching) {
      fetchAgain = true;
      return;
    }
    fetching = true;
    try {
      do {
        fetchAgain = false;
        const asked = request(0);
        adopt((await client.call("live", ModuleFrontendValueSchema.parse(asked.body))) as unknown as LiveReply, asked);
      } while (fetchAgain);
    } catch {
      /* The follow loop reports a lost connection. */
    } finally {
      fetching = false;
    }
  }

  // Follows ping results while the page is on screen. The worker answers as soon as there is a new one.
  let run = 0;
  async function followLive() {
    const mine = ++run;
    while (mine === run && document.visibilityState === "visible") {
      try {
        const asked = request(live.sequence);
        const reply = (await client.call("live", ModuleFrontendValueSchema.parse(asked.body))) as unknown as LiveReply;
        if (mine !== run) return;
        adopt(reply, asked);
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void followLive();
    else run++;
  });
  setInterval(() => timeline.tick(), 250);

  tidyToolbars();
  el("loading").hidden = true;
  update();
  void followLive();
  window.addEventListener(
    "pagehide",
    () => {
      run++;
      for (const pane of panes) pane.shown.dispose();
      list.close();
    },
    { once: true },
  );
} catch (error) {
  // The page could not start: Hubble's failed state over the work area, with the reason and Try again.
  const failed = document.createElement("div");
  failed.setAttribute("data-hubble-state", "failed");
  failed.setAttribute("role", "alert");
  const notice = document.createElement("div");
  notice.setAttribute("data-hubble-notice", "");
  notice.dataset.tone = "failure";
  const title = document.createElement("strong");
  title.setAttribute("data-hubble-notice-title", "");
  title.textContent = "Couldn't open Ping's device list";
  const body = document.createElement("p");
  body.setAttribute("data-hubble-notice-body", "");
  body.textContent = error instanceof Error ? error.message : String(error);
  const actions = document.createElement("div");
  actions.setAttribute("data-hubble-notice-actions", "");
  const again = document.createElement("button");
  again.type = "button";
  again.setAttribute("data-hubble-button", "other");
  again.dataset.hubbleKey = "try-again";
  again.textContent = "Try again";
  again.addEventListener("click", () => location.reload());
  actions.append(again);
  notice.append(title, body, actions);
  failed.append(notice);
  el("loading").replaceWith(failed);
  const status = el("fleet-status");
  status.removeAttribute("data-busy");
  status.dataset.tone = "failure";
  status.textContent = "Not connected";
  setText(el("save-status"), "Not connected to the workspace");
  el("save-status").dataset.tone = "failure";
}
