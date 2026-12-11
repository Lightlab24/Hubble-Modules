import { showToast } from "@hubble/module-sdk/controls";
import { connectModuleFrontend } from "@hubble/module-sdk/frontend";
import { mountSpreadsheetToolbar } from "@hubble/module-sdk/spreadsheet-controls";
import type { Statuses } from "./backend.js";
import { textSizeChange } from "./changes.js";
import type { SaveReceipt } from "./draft-store.js";
import { insertRows, MAX_MONITORS, newMonitor, removeRows, valueOf } from "./model.js";
import { openMonitorList } from "./page-store.js";
import { createMonitorGrid } from "./ui-grid.js";
import "./frontend.css";
import modulePackage from "../package.json" with { type: "json" };

type StatusReply = { statuses?: Statuses; sequence?: number; message?: string; revision?: unknown };

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
// The header shows this build's version beside the module's name.
el("app-version").textContent = `v${modulePackage.version}`;
let statuses: Statuses = {};
// Hubble delivers state on its own cycle, so an older copy can arrive after a newer reply.
let newest = 0;
let lastSaveError = "";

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

try {
  const client = await connectModuleFrontend(window);
  // Every open copy of this page, in any HubDash window, follows what the others save.
  const list = await openMonitorList(client, (reply) => adopt(reply as SaveReceipt & StatusReply));
  const { store, follow } = list;
  adopt(list.initial as SaveReceipt & StatusReply);
  store.onClash((clashes) => {
    const unique = [...new Set(clashes)];
    report(`${unique.length === 1 ? `${unique[0]} was` : `${unique.slice(0, 4).join(", ")}${unique.length > 4 ? " and more" : ""} were`} also changed in another window`, "note", "What you entered here is kept.");
  });

  const textSize = await mountSpreadsheetToolbar({
    root: el("text-size"),
    textSize: {
      get: () => store.document.view.textSize ?? 13,
      onChange: (size) => store.submit(textSizeChange(store.document, size)),
    },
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
    store,
    statuses: () => statuses,
    onInsert: insert,
    onRemove: remove,
    onError: report,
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
      else if (lastSaveError) report(lastSaveError);
    }
    const monitors = store.document.monitors;
    const count = monitors.length;
    const toned = (tone: string) => monitors.filter((row) => statuses[row.id]?.tone === tone).length;
    const held = toned("held");
    const failed = toned("failed");
    say(el("fleet-status"), [plural(count, "monitor"), held ? `${held} in use by another app` : "", failed ? `${failed} not reached` : ""].filter(Boolean).join(" · "));
    // The dot repeats what the words say: amber while a monitor needs a look, green once there is a list.
    el("fleet-status").parentElement!.dataset.tone = held || failed ? "attention" : count ? "healthy" : "off";
    const saveStatus = el<HTMLOutputElement>("save-status");
    say(
      saveStatus,
      refused.length
        ? `${refused.length === 1 ? "Not" : `${refused.length} values not`} saved: ${refused[0]!.message}`
        : store.error || (store.pending.length ? "Saving…" : store.invalid.size ? `Correct the highlighted cell${store.invalid.size === 1 ? "" : "s"}` : "Workspace saved"),
    );
    saveStatus.dataset.error = String(!!store.error || store.invalid.size > 0);
    retryButton.hidden = !refused.length;
    el("empty").hidden = count > 0;
    addButton.disabled = count >= MAX_MONITORS;
    addButton.title = count >= MAX_MONITORS ? `The list holds up to ${MAX_MONITORS} monitors. Remove one to add another.` : "";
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
  const checkResult = el<HTMLOutputElement>("check-result");
  checkButton.addEventListener("click", async () => {
    // Busy, not disabled: the button keeps its look, its width and the keyboard, and shows Hubble's busy line.
    if (checkButton.getAttribute("aria-busy") === "true") return;
    checkButton.setAttribute("aria-busy", "true");
    try {
      const reply = (await client.call("check")) as unknown as StatusReply;
      adopt(reply);
      follow.saw(reply.revision);
      checkResult.textContent = reply.message ?? "";
      checkResult.dataset.tone = reply.message?.startsWith("Another") ? "held" : "ok";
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
    },
    { once: true },
  );
} catch (error) {
  // Nothing on the page works without the list, so say what happened everywhere it said Loading, and offer the way back.
  const loading = el("loading");
  loading.hidden = false;
  loading.setAttribute("role", "alert");
  loading.dataset.failed = "true";
  el("loading-text").textContent = `The monitor list could not be opened: ${error instanceof Error ? error.message : String(error)}`;
  el("fleet-status").textContent = "Not connected";
  el("save-status").textContent = "Not connected";
  const retry = el<HTMLButtonElement>("loading-retry");
  retry.hidden = false;
  retry.addEventListener("click", () => location.reload());
  retry.focus();
}
