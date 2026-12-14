import { showToast } from "@hubble/module-sdk/controls";
import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import { attachPage } from "@hubble/module-sdk/page-kit";
import { mountSpreadsheetToolbar, prepareSpreadsheetRuntime } from "@hubble/module-sdk/spreadsheet-controls";
import type { Statuses } from "./backend.js";
import { textSizeChange } from "./changes.js";
import type { SaveReceipt } from "./draft-store.js";
import { insertRows, MAX_MONITORS, newMonitor, removeRows, valueOf } from "./model.js";
import { openMonitorList } from "./page-store.js";
import { createMonitorGrid } from "./ui-grid.js";
import "./frontend.css";
import modulePackage from "../package.json" with { type: "json" };

// Hubble's sheet runtime starts loading now, so each sheet is drawn at its kept zoom from its first frame.
prepareSpreadsheetRuntime();

type StatusReply = { statuses?: Statuses; sequence?: number; message?: string; revision?: unknown };

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
// The header shows this build's version beside the module's name.
el("app-version").textContent = `v${modulePackage.version}`;
let statuses: Statuses = {};
// Hubble delivers state on its own cycle, so an older copy can arrive after a newer reply.
let newest = 0;
let lastSaveError = "";
/**
 * Whether the store's newest refusal is only a value a cell would not take. The cell, red with the reason under it,
 * and the status line say that, and no toast does: nothing failed. A device or monitor another window removed
 * first is told, since what the operator sees changed under them.
 */
const cellRefusal = (store: { errorFrom: string; error: string }) => store.errorFrom === "cell" && !/ before /u.test(store.error);

function adopt(next: StatusReply) {
  if (!next.statuses) return;
  if (typeof next.sequence === "number") {
    if (next.sequence < newest) return;
    newest = next.sequence;
  }
  statuses = next.statuses;
}

/** Hubble's toast, over the page, so a message never moves anything. A note is not a failure. */
function report(title: string, tone: "error" | "note" = "error", message?: string) {
  void showToast({ ...(tone === "error" ? { kind: "failure" as const } : {}), title, ...(message ? { message } : {}) }).catch(() => undefined);
}
/** Writes text only when it changes, so a status update neither redraws nor reads out what already says so. */
function say(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A status's tone and whether it is still trying, written only when they change. */
function tone(element: HTMLElement, value: string, busy = false) {
  if (element.dataset.tone !== value) element.dataset.tone = value;
  if (element.hasAttribute("data-busy") !== busy) element.toggleAttribute("data-busy", busy);
}

try {
  // Hubble's page behaviour first: focus through a redraw, the toolbar's arrow keys, status read out.
  const page = await attachPage({ root: el("app") });
  const client = await connectModuleFrontend(window);
  // Every open copy of this page, in any HubDash window, follows what the others save.
  const list = await openMonitorList(client, (reply) => adopt(reply as SaveReceipt & StatusReply));
  const { store, follow } = list;
  adopt(list.initial as SaveReceipt & StatusReply);
  store.onClash((clashes) => {
    const unique = [...new Set(clashes)];
    report(`${unique.length === 1 ? `${unique[0]} was` : `${unique.slice(0, 4).join(", ")}${unique.length > 4 ? " and more" : ""} were`} also changed in another window`, "note", "What you entered here is kept.");
  });

  function insert(beforeId: string | null) {
    if (store.document.monitors.length >= MAX_MONITORS) {
      report(`Use up to ${MAX_MONITORS} monitors.`);
      return;
    }
    const row = newMonitor(store.document, crypto.randomUUID());
    if (store.submit(insertRows(store.document, [row], beforeId))) grid.select({ rowId: row.id, columnId: "host" });
  }

  /** Takes a monitor off at once, and says so with an Undo that puts back that monitor whatever was done since. */
  function remove(rowId: string) {
    const row = store.document.monitors.find((monitor) => monitor.id === rowId);
    if (!row || !store.submit(removeRows(store.document, [rowId]))) return;
    const entry = store.lastUndo;
    void showToast({
      title: `${valueOf(row, "name") || "Monitor"} removed`,
      message: "Buttons that press its keys do nothing until a monitor has that name again.",
      undo: () => void (entry && store.revert(entry)),
    }).catch(() => undefined);
  }

  const grid = await createMonitorGrid({
    table: el<HTMLTableElement>("monitor-grid"),
    viewport: el("viewport"),
    zoomControl: el("sheet-zoom"),
    store,
    statuses: () => statuses,
    onInsert: insert,
    onRemove: remove,
    onError: report,
  });

  // Hubble's text size tool, for the sheet: Hubble draws a press at once, then the size is saved with the
  // list, so every window shows the same one. A list with no size of its own is at Hubble's.
  const textSize = await mountSpreadsheetToolbar({
    root: el("text-size"),
    sheet: el("monitor-grid"),
    textSize: {
      get: () => store.document.view.textSize ?? grid.metrics().baseTextSize,
      onChange: (size) => store.submit(textSizeChange(store.document, size)),
    },
  });

  const addButton = el<HTMLButtonElement>("add-monitor");
  const retryButton = el<HTMLButtonElement>("retry-save");
  function update() {
    textSize.refresh();
    const refused = store.refused;
    if (store.error !== lastSaveError) {
      lastSaveError = store.error;
      // A save that failed keeps its value in the cell; the bar below offers Try again until it is settled.
      if (lastSaveError && refused.some((draft) => draft.message === lastSaveError)) report("Not saved", "error", `${lastSaveError} The value is kept in its cell: choose Try again below, or press ⌘Z to take it back.`);
      else if (lastSaveError && !cellRefusal(store)) report(lastSaveError);
    }
    const monitors = store.document.monitors;
    const count = monitors.length;
    const held = monitors.filter((row) => statuses[row.id]?.tone === "held").length;
    say(el("fleet-status"), [plural(count, "monitor"), held ? `${held} in use by another app` : ""].filter(Boolean).join(" · "));
    // The header keeps the look the installed module has (owner decision 15): green once there is a list, grey before.
    // Hubble draws the dot, still while healthy (owner decision 31), so the page needs no look of its own for it.
    // A monitor in use or not reached is said in its Status cell, in that state's colour.
    tone(el("fleet-status"), count ? "healthy" : "off");
    const saveStatus = el("save-status");
    say(
      saveStatus,
      refused.length
        ? `${refused.length === 1 ? "Not" : `${refused.length} values not`} saved: ${refused[0]!.message}`
        : store.error || (store.pending.length ? "Saving" : store.invalid.size ? `Correct the highlighted cell${store.invalid.size === 1 ? "" : "s"}` : "Workspace saved"),
    );
    const saveTone = refused.length || store.error ? "failure" : store.invalid.size ? "attention" : "";
    if (!saveTone) saveStatus.removeAttribute("data-tone");
    else if (saveStatus.dataset.tone !== saveTone) saveStatus.dataset.tone = saveTone;
    retryButton.hidden = !refused.length;
    el("empty").hidden = count > 0;
    addButton.disabled = count >= MAX_MONITORS;
    // Hubble's tip says why the button cannot be pressed.
    if (count >= MAX_MONITORS) addButton.setAttribute("data-hubble-tip", `The list holds up to ${MAX_MONITORS} monitors. Remove one to add another.`);
    else addButton.removeAttribute("data-hubble-tip");
  }
  store.subscribe(update);

  addButton.addEventListener("click", () => insert(null));
  retryButton.addEventListener("click", () => {
    // The button goes once the save is on its way, so the keyboard moves to the cell it was for.
    const first = store.refused[0]?.edit;
    if (first) grid.select({ rowId: first.rowId, columnId: first.columnId });
    store.retry();
  });
  el("empty-add").addEventListener("click", () => insert(null));

  const checkButton = el<HTMLButtonElement>("check-apps");
  // What the check found, beside its button: a status, made when there is something to say.
  const checkResult = document.createElement("span");
  checkResult.id = "check-result";
  checkResult.className = "hubble-copyable";
  checkResult.setAttribute("data-hubble-status", "");
  checkButton.addEventListener("click", async () => {
    // Hubble draws busy from aria-busy: its spinner and the verb, at the width the button already has.
    if (checkButton.getAttribute("aria-busy") === "true") return;
    checkButton.setAttribute("aria-busy", "true");
    try {
      const reply = (await client.call("check")) as unknown as StatusReply;
      adopt(reply);
      follow.saw(reply.revision);
      say(checkResult, reply.message ?? "");
      if (reply.message) checkButton.after(checkResult);
      else checkResult.remove();
      tone(checkResult, reply.message?.startsWith("Another") ? "attention" : "off");
      grid.refresh();
      update();
    } catch (error) {
      report(error instanceof Error ? error.message : String(error));
    } finally {
      checkButton.removeAttribute("aria-busy");
    }
  });

  // Follows key results while the page is on screen. The worker answers as soon as a status changes.
  let run = 0;
  async function followStatus() {
    const mine = ++run;
    while (mine === run && document.visibilityState === "visible") {
      try {
        const reply = (await client.call("changes", { after: newest })) as unknown as StatusReply;
        adopt(reply);
        follow.saw(reply.revision);
        if (mine !== run) return;
        grid.refresh();
        update();
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void followStatus();
    else run++;
  });

  el("loading").hidden = true;
  update();
  void followStatus();
  window.addEventListener(
    "pagehide",
    () => {
      run++;
      list.close();
      textSize.dispose();
      page.dispose();
    },
    { once: true },
  );
} catch (error) {
  // Nothing on the page works without the list. The failed state says what happened and offers the way back;
  // the header and the footer say the same in their own words.
  el("loading").hidden = true;
  el("work-area").append(el<HTMLTemplateElement>("failed-state").content.cloneNode(true));
  el("failed-text").textContent = `${error instanceof Error ? error.message : String(error)} Nothing was changed.`;
  el("fleet-status").textContent = "Not connected";
  tone(el("fleet-status"), "failure");
  el("save-status").textContent = "Not connected";
  el<HTMLButtonElement>("loading-retry").addEventListener("click", () => location.reload());
  // The one thing that can help: a keyboard or a screen reader starts there, not on the disabled toolbar.
  el<HTMLButtonElement>("loading-retry").focus();
  // Nothing in the toolbar can work without the list: each button stays where it is and says why.
  for (const id of ["add-monitor", "check-apps"]) {
    el<HTMLButtonElement>(id).disabled = true;
    el(id).setAttribute("data-hubble-tip", "The monitor list is not open. Choose Try again below.");
  }
}
