import { connectModuleFrontend, MODULE_RESTARTING_MESSAGE } from "@hubble/module-sdk/frontend";
import {
  confirm,
  mountSegmented,
  mountStepper,
  mountSwitch,
  showToast,
  type MountedControl,
} from "@hubble/module-sdk/controls";
import type { LiveReply, PageSnapshot, SetupSaved, SharedReply, TallyRow } from "./page.js";
import {
  applyDeviceEditOps,
  DeviceNameSchema,
  deviceIdentity,
  deviceLines,
  feedingDevice,
  linkStatus,
  listenerProblem,
  newDeviceName,
  sameFormat,
  OFFSETS,
  type DeviceEditOp,
  type DeviceField,
  type DeviceLine,
  type ListedDevice,
  type ReceiverSettings,
  type SwitcherDocument,
  type Tone,
} from "./setup.js";
import type { SwitcherReading } from "./switcher/index.js";
import { mountRoutingView } from "./routing-view.js";
import { isPageView, PAGE_VIEWS, type PageView } from "./views.js";
import "./frontend.css";
import modulePackage from "../package.json" with { type: "json" };

// Hubble draws this page's buttons, toast and the Routing sheet's lanes and cell states. The
// manifest requires each of them, so the page keeps no copies of its own.

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
// The header shows this build's version beside the module's name.
el("app-version").textContent = `v${modulePackage.version}`;
const COLOURS = ["off", "red", "green", "amber"] as const;
const WORDS = ["Off", "Red", "Green", "Amber"] as const;
/** 3.1 lamps are only on or off. Tally 2 is program on a Ross switcher, tally 1 preview. */
const TALLY_31 = ["green", "red", "amber", "amber"] as const;
const SETTINGS_SAVE_DELAY_MS = 600;
/** How long the module may take to come back after a save before the page says it did not. */
const RESTART_WAIT_MS = 10_000;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/u;
const clock = (time: number) => new Date(time).toLocaleTimeString([], { hour12: false });
const format = (link: { protocol: string; transport: string }) => `TSL ${link.protocol} over ${link.transport.toUpperCase()}`;
type Contact = { reading: SwitcherReading | null; readAt: number | null; readError: string | null; stamp?: string };
const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/**
 * A change to the switcher setup this copy has not saved yet. One the page made by itself, such
 * as taking in the device after Read switcher, carries the value it started from: it lands only
 * where the setup still has that value, so it never undoes another window's change.
 */
type Staged = { value: unknown; auto: boolean; expected?: unknown };

function toast(kind: "failure" | "success", title: string, undo?: () => void) {
  // Hubble's own fading toast, so a message never moves the page. With `undo` it shows Undo.
  void showToast({ kind, title, ...(undo ? { undo } : {}) }).catch(() => undefined);
}
const text = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);
/**
 * Writes text only where it differs from what is drawn. Writing the same text again still
 * replaces it, which drops a highlight on it, and tally redraws the page every second.
 */
const setText = (node: HTMLElement, value: string) => {
  if (node.textContent !== value) node.textContent = value;
};
/** A line that is cut when it doesn't fit: its words are also its tooltip, so they can be read whole. */
const setLine = (node: HTMLElement, value: string) => {
  setText(node, value);
  const whole = value.trim();
  if (node.title !== whole) node.title = whole;
};
/** Why a control is off, as its tooltip. */
const setWhy = (node: HTMLElement, why: string) => {
  if (node.title !== why) node.title = why;
};
const cell = (value: string, className = "") => {
  const td = document.createElement("td");
  td.textContent = value;
  if (className) td.className = className;
  return td;
};
const head = (labels: readonly (readonly [string, string, number?])[]) => {
  const thead = document.createElement("thead");
  const row = thead.insertRow();
  for (const [label, className, width] of labels) {
    const th = document.createElement("th");
    th.textContent = label;
    if (className) th.className = className;
    if (width) th.style.width = `${width}px`;
    row.append(th);
  }
  return thead;
};

/** This window was opened for a part of the page TSL Tally does not have. */
class PartGone extends Error {}

try {
  const client = await connectModuleFrontend(window);
  /**
   * In a window the sidebar opened for one part (Tally, Routing or Setup): that view, and only
   * it, with no View control. Null in the whole page. Such a window never saves which view is
   * open, so the whole page still opens where the operator left it.
   */
  const part = client.view;
  if (part !== null && !isPageView(part)) throw new PartGone();
  if (part) {
    // Only what belongs to that view. Setup has no tools of its own, so it has no toolbar.
    el("tabs").hidden = true;
    for (const divider of document.querySelectorAll<HTMLElement>(".toolbar-divider")) divider.remove();
    if (part === "setup") el("app").classList.add("no-toolbar");
  }
  const snapshot = (await client.call("snapshot")) as unknown as PageSnapshot;
  /** What the page shows for This computer: what the module runs with, plus changes on their way. */
  const receiver: ReceiverSettings = structuredClone(snapshot.receiver);
  /** What the module runs with. */
  let saved: ReceiverSettings = structuredClone(snapshot.receiver);
  /** The switcher setup as saved, as far as this copy knows. */
  let base: SwitcherDocument = structuredClone(snapshot.switcher.value);
  let revision = snapshot.switcher.revision;
  /** The setup as shown: what is saved, with this copy's changes on their way on top. */
  let switcher: SwitcherDocument = structuredClone(base);
  /** Which reading of the switcher this copy shows, from any window. */
  let stamp = snapshot.stamp;
  /** What the switcher was last read to have, with every TSL device's settings. */
  let reading: SwitcherReading | null = snapshot.reading;
  let readAt = snapshot.readAt;
  let readError = snapshot.readError;
  let routeAddress = snapshot.routeAddress;
  let tab: PageView = part ?? snapshot.tab;
  let live: LiveReply = snapshot.live;
  /** The Routing tab, once mounted. */
  let routingView: Awaited<ReturnType<typeof mountRoutingView>> | undefined;
  let note = "";
  let noteIsError = false;
  let disposed = false;
  let busy = false;
  /** The button whose request is under way: it alone says what it is doing. */
  let busyButton: "read" | "send" | "delete" | null = null;
  const BUSY_WORDS = { read: "Reading…", send: "Sending…", delete: "Deleting…" } as const;
  const rows = new Map<string, TallyRow>(snapshot.live.rows.map((row) => [row.key, row]));
  const controls: MountedControl[] = [];
  const localAddresses = snapshot.addresses.map((item) => item.id);

  el("instance-name").textContent = snapshot.name || " ";

  // ----- Header and footer: the listener -----
  const drawStatus = () => {
    const listener = live.listener;
    const fresh = [...rows.values()].some((row) => row.fresh);
    const where = `${receiver.transport.toUpperCase()} ${receiver.port} · TSL ${receiver.protocol}`;
    el("listener").dataset.tone = listener.phase === "error" ? "bad" : listener.phase === "listening" && fresh ? "ok" : "idle";
    setText(
      el("listener-text"),
      listener.phase === "error"
        ? `Not listening · ${listenerProblem({ error: listener.error, bindAddress: saved.bindAddress, port: saved.port, localAddresses })}`
        : listener.phase !== "listening"
          ? "Not listening"
          : `${fresh ? "Receiving" : "Listening"} · ${where}`,
    );
    const tally = listener.lastPacketAt
      ? `Last tally ${clock(listener.lastPacketAt)} from ${listener.lastSender ?? "the switcher"}`
      : "No tally received yet";
    setLine(el("status-line"), note ? `${note} · ${tally}` : tally);
    el("status-line").dataset.error = String(noteIsError);
    setText(el("packets"), `Invalid packets ${listener.invalidPackets}`);
  };
  const say = (message: string, error = false) => {
    note = message;
    noteIsError = error;
    drawStatus();
  };

  // ----- Tally: every address the switcher has sent -----
  const grid = el<HTMLTableElement>("tally-grid");
  const body = document.createElement("tbody");
  const drawn = new Map<string, HTMLTableRowElement>();
  let drawnOrder: string | undefined;
  // The sheet shows what the listener receives, so its columns follow the version it runs with.
  let five = saved.protocol === "5.0";
  let lampCount = five ? 3 : 4;
  const paint = (row: HTMLTableRowElement, item: TallyRow, index: number) => {
    row.dataset.stale = String(!item.fresh);
    const cells = row.cells;
    setText(cells[0]!, String(index + 1));
    setText(cells[1]!, String(item.address));
    setText(cells[2]!, item.label || "Unnamed");
    for (let lamp = 0; lamp < lampCount; lamp++) {
      const value = item.lamps[lamp] ?? 0;
      const target = cells[3 + lamp]!;
      // A stale address is unknown, never Off.
      setText(target, !item.fresh ? "Unknown" : five ? (WORDS[value] ?? "Off") : value ? "On" : "Off");
      target.dataset.tally = !item.fresh ? "unknown" : five ? (COLOURS[value] ?? "off") : value ? TALLY_31[lamp]! : "off";
    }
    setText(cells[3 + lampCount]!, item.sender);
  };
  const drawTally = () => {
    const query = el<HTMLInputElement>("find").value.trim().toLocaleLowerCase();
    const sorted = [...rows.values()].sort((a, b) => a.screen - b.screen || a.address - b.address);
    const shown = sorted.filter((row) => !query || `${row.address} ${row.label}`.toLocaleLowerCase().includes(query));
    const order = shown.map((row) => row.key).join("|");
    if (order !== drawnOrder) {
      // The set of rows changed. A row already drawn stays where it is, so a highlight in it
      // stays too: rows that left are removed, and new ones go in at their place.
      drawnOrder = order;
      const keep = new Set(shown.map((item) => item.key));
      for (const [key, row] of drawn) {
        if (keep.has(key)) continue;
        row.remove();
        drawn.delete(key);
      }
      let next = body.firstElementChild;
      for (const item of shown) {
        let row = drawn.get(item.key);
        if (!row) {
          row = document.createElement("tr");
          row.append(cell("", "row-number"), cell("", "num"), cell(""));
          for (let lamp = 0; lamp < lampCount; lamp++) row.append(cell("", "lamp"));
          row.append(cell("", "quiet"));
          drawn.set(item.key, row);
        }
        if (row === next) next = next.nextElementSibling;
        else body.insertBefore(row, next);
      }
    }
    // Only the cells that changed are touched.
    shown.forEach((item, index) => paint(drawn.get(item.key)!, item, index));
    const lit = sorted.filter((row) => row.fresh && row.lamps.some(Boolean)).length;
    setText(el("count"), query ? `${shown.length} of ${sorted.length} addresses` : `${sorted.length} addresses · ${lit} lit`);
    el("tally-empty").hidden = sorted.length > 0;
    el("tally-none").hidden = sorted.length === 0 || shown.length > 0;
  };
  const headTally = () => {
    five = saved.protocol === "5.0";
    lampCount = five ? 3 : 4;
    const lampHeads = five ? ["Left", "Text", "Right"] : ["Tally 1", "Tally 2", "Tally 3", "Tally 4"];
    // Other columns: every row is made again.
    drawnOrder = undefined;
    drawn.clear();
    body.replaceChildren();
    grid.replaceChildren(
      head([["", "row-number", 44], ["Address", "num", 92], ["Name", "", 300], ...lampHeads.map((label) => [label, "", 96] as const), ["Sender", "", 170]]),
      body,
    );
  };
  headTally();
  el("find").addEventListener("input", drawTally);

  // ----- Setup: whether the two ends agree -----
  /** The switcher's TSL devices as last read, each with its settings where its form was read. */
  const listed = (): ListedDevice[] => {
    if (!reading) return [];
    if (reading.details) return reading.details;
    // A reading kept from before 1.7.0 has the form of one device only.
    const mine = reading.mine;
    return reading.devices
      .filter((row) => row.type === "TSL UMD")
      .map((row) => ({ ...row, settings: mine?.slot === row.slot ? mine.settings : null }));
  };
  let match: ReturnType<typeof linkStatus>["match"] = null;
  const drawLink = () => {
    // The device that sends here, whichever row is picked below.
    const feeding = feedingDevice(listed(), localAddresses, deviceIdentity(switcher));
    const status = linkStatus({
      receiver,
      reading: reading ? { ...reading, mine: feeding } : null,
      readError,
      localAddresses,
      listening: live.listener.phase === "listening",
      hereAddress: routeAddress,
    });
    match = status.match;
    el("link").dataset.tone = status.tone;
    setText(el("link-title"), status.title);
    setLine(el("link-text"), status.text);
    el<HTMLButtonElement>("match").disabled = !status.match;
    const who = feeding?.name ?? "the switcher";
    setLine(
      el("match-hint"),
      status.match
        ? `Listen for what ${who} sends: ${format(status.match)}, port ${status.match.port}${status.match.bindAddress !== receiver.bindAddress ? `, on ${status.match.bindAddress}` : ""}`
        : feeding?.settings && !localAddresses.includes(feeding.settings.ip)
          ? sameFormat(receiver, feeding.settings)
            ? `TSL ${receiver.protocol}, ${receiver.transport.toUpperCase()} and port ${receiver.port} already match`
            : `${feeding.name} doesn't send to this computer yet`
          : `Listens for exactly what ${who} sends`,
    );
  };
  /** The device table, the picked device's settings and the buttons under them. Drawn from what the page holds now. */
  const drawSwitcher = (): void => drawDevices();

  let frame = 0;
  const scheduleTally = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      drawTally();
      drawStatus();
      drawLink();
    });
  };
  const follow = async () => {
    while (!disposed) {
      try {
        const reply = (await client.call("live", { after: live.version, run: live.run })) as unknown as LiveReply;
        if (disposed) return;
        // Another run: the module restarted, perhaps for a setting another window saved.
        const restarted = reply.run !== live.run;
        if (reply.full) rows.clear();
        for (const key of reply.removed) rows.delete(key);
        for (const row of reply.rows) rows.set(row.key, row);
        live = reply;
        routingView?.live(reply.routing);
        followSetup();
        if (restarted) readAgain();
        scheduleTally();
      } catch {
        if (disposed) return;
        await pause(restarting ? 100 : 1000);
      }
    }
  };

  // ----- Setup: this computer. Hubble saves these settings, then restarts the listener. -----
  // The page stays open through that restart (`restart: "keep-open"`): nothing is reloaded, a
  // box in use is left alone, and a change made meanwhile is saved next. A save never runs
  // beside a switcher request, because the restart would cut the request short.
  let waiting: Partial<ReceiverSettings> = {};
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  /** Hubble has a save and the module is on its way back. */
  let restarting = false;
  let held = 0;
  /** Asks the backend, and asks again while the module is between two runs. */
  const ask = async (command: string, value?: unknown): Promise<unknown> => {
    const deadline = Date.now() + RESTART_WAIT_MS;
    for (;;) {
      try {
        return await client.call(command, value as never);
      } catch (error) {
        if (disposed || text(error, "") !== MODULE_RESTARTING_MESSAGE || Date.now() > deadline) throw error;
        await pause(100);
      }
    }
  };
  /** The backend as it stands now, taken into the page without touching what is being edited. */
  const take = (fresh: PageSnapshot) => {
    const versionChanged = fresh.receiver.protocol !== saved.protocol;
    saved = structuredClone(fresh.receiver);
    Object.assign(receiver, fresh.receiver, waiting);
    // A change of this copy's own on its way brings back what is saved anyway, with it on top.
    if (!unsaved()) {
      base = structuredClone(fresh.switcher.value);
      revision = fresh.switcher.revision;
      restack();
    }
    // A reading belongs to the address it came from.
    const here = fresh.switcher.value.host === switcher.host;
    reading = here ? fresh.reading : null;
    readAt = here ? fresh.readAt : null;
    readError = here ? fresh.readError : null;
    stamp = fresh.stamp;
    if (here) routeAddress = fresh.routeAddress;
    rows.clear();
    for (const row of fresh.live.rows) rows.set(row.key, row);
    live = fresh.live;
    routingView?.take(fresh.routing, fresh.live.routing);
    if (versionChanged) headTally();
    redraw();
  };
  /** Waits for the module to answer again with these settings, then takes what it says. */
  const back = async (values: Partial<ReceiverSettings>, before: string) => {
    const deadline = Date.now() + RESTART_WAIT_MS;
    let latest: PageSnapshot | null = null;
    for (;;) {
      const fresh = (await client.call("snapshot").catch((error: unknown) => {
        if (disposed) throw error;
        return null;
      })) as unknown as PageSnapshot | null;
      if (fresh) latest = fresh;
      if (fresh && Object.entries(values).every(([id, value]) => fresh.receiver[id as keyof ReceiverSettings] === value)) return take(fresh);
      if (Date.now() > deadline) {
        // Another window saved one of these again after this one, and the module came back with
        // that: the newest change stands, and this copy shows it.
        if (latest && latest.live.run !== before) return take(latest);
        throw new Error("The listener did not come back with these settings");
      }
      await pause(100);
    }
  };
  /** How long a settings save has waited for a switcher request another window has under way. */
  let waitedForSwitcher = 0;
  const flushSettings = () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (held || restarting || disposed) return;
    // The restart would cut short a switcher request from another window: it goes first, unless
    // it takes far longer than any request should.
    if (live.setup?.busy && waitedForSwitcher < 150 && Object.keys(waiting).length) {
      waitedForSwitcher += 1;
      saveTimer = setTimeout(flushSettings, 200);
      return;
    }
    waitedForSwitcher = 0;
    // A change put back before it was saved is nothing to save, and Hubble would not restart for it.
    const values = Object.fromEntries(
      Object.entries(waiting).filter(([id, value]) => saved[id as keyof ReceiverSettings] !== value),
    ) as Partial<ReceiverSettings>;
    waiting = {};
    if (!Object.keys(values).length) return;
    restarting = true;
    say("Saving, then restarting the listener…");
    drawSwitcher();
    const before = live.run;
    void (async () => {
      try {
        await client.saveSettings(values);
        await back(values, before);
        say("");
      } catch (error) {
        if (disposed) return;
        // What Hubble refused goes back to what the listener runs with, unless changed again since.
        for (const id of Object.keys(values) as (keyof ReceiverSettings)[])
          if (!(id in waiting)) Object.assign(receiver, { [id]: saved[id] });
        say(text(error, "These settings could not be saved"), true);
        toast("failure", text(error, "These settings could not be saved"));
      } finally {
        restarting = false;
        if (!disposed) {
          redraw();
          // Changes made while the listener restarted are next.
          flushSettings();
        }
      }
    })();
  };
  /** Keeps a save back until the switcher request (and any question before it) is over. */
  const hold = async (work: () => Promise<void>) => {
    held += 1;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    try {
      await work();
    } finally {
      held -= 1;
      if (!held) flushSettings();
    }
  };
  const setReceiver = (change: Partial<ReceiverSettings>, now = false) => {
    Object.assign(receiver, change);
    Object.assign(waiting, change);
    drawStatus();
    drawSwitcher();
    for (const control of controls) control.refresh();
    clearTimeout(saveTimer);
    if (now) flushSettings();
    else saveTimer = setTimeout(flushSettings, SETTINGS_SAVE_DELAY_MS);
  };
  // The module restarted for a reason of its own, such as a save made in Module Connections or in
  // another window. Hubble says so, and the next live answer comes from another run.
  let readingAgain = false;
  const readAgain = () => {
    if (restarting || disposed || readingAgain) return;
    readingAgain = true;
    void ask("snapshot")
      .then(
        (fresh) => {
          if (!disposed && !restarting) take(fresh as PageSnapshot);
        },
        () => undefined,
      )
      .finally(() => {
        readingAgain = false;
      });
  };
  client.onRestart(readAgain);
  /** A box keeps what was typed and turns red when it can't be used; nothing is saved until it can. */
  const shown: (() => void)[] = [];
  /** Shows a value in its box or list again, unless that is where the person is working. */
  const show = (input: HTMLInputElement | HTMLSelectElement, value: () => string) => {
    const write = () => {
      // Never the box in use, and never one still holding an entry that could not be used.
      if (document.activeElement === input || input.getAttribute("aria-invalid") === "true") return;
      input.value = value();
    };
    shown.push(write);
    // Left without a change: it shows what is saved now, which another window may have changed meanwhile.
    input.addEventListener("blur", () => setTimeout(write));
    write();
  };
  /** The Setup tab drawn again from what the page holds now, leaving the box in use alone. */
  const redrawSetup = () => {
    fillChoices();
    drawSwitcher();
    for (const control of controls) control.refresh();
    for (const write of shown) write();
  };
  /** Everything drawn again from what the page holds now. */
  const redraw = () => {
    drawStatus();
    drawTally();
    redrawSetup();
  };
  const box = <T>(id: string, read: (raw: string) => T | undefined, write: (value: T) => void) => {
    const input = el<HTMLInputElement>(id);
    input.addEventListener("change", () => {
      const value = read(input.value.trim());
      input.setAttribute("aria-invalid", String(value === undefined));
      if (value !== undefined) write(value);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") input.blur();
    });
  };
  const whole = (min: number, max: number) => (raw: string) => (/^\d+$/u.test(raw) && +raw >= min && +raw <= max ? +raw : undefined);
  const fill = (select: HTMLSelectElement, choices: readonly { id: string; label: string }[], value: string) => {
    select.replaceChildren(...choices.map((choice) => new Option(choice.label, choice.id)));
    select.value = value;
  };
  controls.push(
    await mountSegmented({
      root: el("protocol"),
      label: "TSL version",
      getState: () => ({ value: receiver.protocol, options: [{ value: "3.1", label: "3.1" }, { value: "5.0", label: "5.0" }] }),
      onValueChange: (value) => setReceiver({ protocol: value as "3.1" | "5.0" }),
    }),
    await mountSegmented({
      root: el("transport"),
      label: "Transport",
      getState: () => ({ value: receiver.transport, options: [{ value: "udp", label: "UDP" }, { value: "tcp", label: "TCP" }] }),
      onValueChange: (value) => setReceiver({ transport: value as "udp" | "tcp" }),
    }),
  );
  const port = el<HTMLInputElement>("port");
  show(port, () => String(receiver.port));
  box("port", whole(1, 65535), (value) => setReceiver({ port: value }));
  const bind = el<HTMLSelectElement>("bind");
  fill(
    bind,
    [
      { id: "0.0.0.0", label: "All network addresses" },
      ...snapshot.addresses,
      // A saved address this computer no longer has stays visible, so it can be seen and changed.
      ...(receiver.bindAddress !== "0.0.0.0" && !localAddresses.includes(receiver.bindAddress)
        ? [{ id: receiver.bindAddress, label: `${receiver.bindAddress} · not on this computer` }]
        : []),
    ],
    receiver.bindAddress,
  );
  show(bind, () => receiver.bindAddress);
  bind.addEventListener("change", () => setReceiver({ bindAddress: bind.value }));
  show(el<HTMLInputElement>("sender"), () => receiver.sourceAddress);
  box("sender", (raw) => (raw === "" || IPV4.test(raw) ? raw : undefined), (value) => setReceiver({ sourceAddress: value }));
  show(el<HTMLInputElement>("stale"), () => String(receiver.staleAfterMs));
  box("stale", (raw) => (raw === "0" ? 0 : whole(1000, 3_600_000)(raw)), (value) => setReceiver({ staleAfterMs: value }));
  el("match").addEventListener("click", () => {
    if (!match) return;
    port.value = String(match.port);
    port.setAttribute("aria-invalid", "false");
    if (document.activeElement !== bind) bind.value = match.bindAddress;
    setReceiver(match, true);
  });

  // ----- Setup: the switcher's TSL devices. Changes are saved with the workspace; sent only on Send. -----
  // The page can be open in several windows. Each copy saves only what it changed, which the
  // backend puts onto the setup as saved now, and each follows what the others save.
  let saving: Promise<void> | undefined;
  /** This copy's changes not saved yet, and the ones on their way. */
  let pending = new Map<keyof SwitcherDocument, Staged>();
  let sending = new Map<keyof SwitcherDocument, Staged>();
  /** Changes to the devices, in the order made: this copy's not saved yet, and the ones on their way. */
  let pendingOps: DeviceEditOp[] = [];
  let sendingOps: DeviceEditOp[] = [];
  /** Counts this copy's own changes, so a read that crossed one is not taken in over it. */
  let edited = 0;
  const unsaved = () => !!saving || pending.size > 0 || pendingOps.length > 0;
  /** The setup as shown again: what is saved, with this copy's changes on top. */
  const restack = () => {
    const next: Record<string, unknown> = { ...base };
    for (const [key, entry] of [...sending, ...pending])
      if (entry.value === undefined || entry.value === null) delete next[key];
      else next[key] = entry.value;
    next.edits = applyDeviceEditOps(base.edits ?? {}, [...sendingOps, ...pendingOps]);
    switcher = next as SwitcherDocument;
  };
  const saveSwitcher = (): Promise<void> => {
    saving ??= (async () => {
      try {
        while ((pending.size || pendingOps.length) && !disposed) {
          sending = pending;
          pending = new Map();
          sendingOps = pendingOps;
          pendingOps = [];
          const change: Record<string, unknown> = {};
          const expected: Record<string, unknown> = {};
          for (const [key, entry] of sending) {
            change[key] = entry.value ?? null;
            if (entry.auto) expected[key] = entry.expected ?? null;
          }
          if (sendingOps.length) change.edits = sendingOps;
          try {
            const reply = (await ask("save-switcher", { change, expected })) as SetupSaved;
            base = reply.value;
            revision = reply.revision;
          } catch (error) {
            if (disposed) return;
            // Refused: only this change is put back, and the copy takes what is saved now, so its
            // next change is not refused for the same reason.
            const fresh = (await ask("saved").catch(() => null)) as SharedReply | null;
            if (fresh) {
              base = fresh.switcher.value;
              revision = fresh.switcher.revision;
            }
            say(text(error, "The switcher setup could not be saved"), true);
            toast("failure", text(error, "The switcher setup could not be saved"));
          }
          sending = new Map();
          sendingOps = [];
          restack();
          redrawSetup();
        }
      } finally {
        saving = undefined;
      }
      followSetup();
    })();
    return saving;
  };
  /**
   * Puts a whole new setup on what this copy shows, as changes to the fields that differ, and
   * saves them. `auto` is a change the page makes by itself: see `Staged`.
   */
  const stage = (next: SwitcherDocument, auto: boolean) => {
    for (const key of new Set([...Object.keys(switcher), ...Object.keys(next)]) as Set<keyof SwitcherDocument>) {
      if (key === "edits" || sameValue(switcher[key], next[key])) continue;
      const was = pending.get(key) ?? sending.get(key);
      pending.set(
        key,
        auto && (!was || was.auto)
          ? { value: next[key], auto: true, expected: was ? was.expected : switcher[key] }
          : { value: next[key], auto: false },
      );
    }
    edited += 1;
    restack();
    void saveSwitcher();
  };
  /** Changes to the devices: shown at once, then saved in order with the workspace. */
  const editDevices = (ops: DeviceEditOp[]) => {
    if (!ops.length) return;
    pendingOps.push(...ops);
    edited += 1;
    restack();
    drawSwitcher();
    void saveSwitcher();
  };
  /** Reads in what another window saved or read from the switcher. Changes of this copy's own win. */
  let followingSetup = false;
  const followSetup = () => {
    const shared = live.setup;
    if (!shared || disposed || followingSetup || restarting) return;
    const setupBehind = shared.revision !== revision && !unsaved();
    const readingBehind = shared.reading !== stamp && !busy;
    if (!setupBehind && !readingBehind) return;
    followingSetup = true;
    const at = edited;
    void (ask("saved") as Promise<SharedReply>)
      .then((fresh) => {
        if (disposed) return;
        if (!unsaved() && edited === at) {
          base = fresh.switcher.value;
          revision = fresh.switcher.revision;
          restack();
        }
        if (!busy) {
          stamp = fresh.stamp;
          // A reading belongs to the address it came from: not one this copy is changing.
          if (fresh.switcher.value.host === switcher.host) {
            reading = fresh.reading;
            readAt = fresh.readAt;
            readError = fresh.readError;
            routeAddress = fresh.routeAddress;
          }
        }
        redrawSetup();
        // Something newer may have been announced while this was read.
        setTimeout(followSetup, 50);
      })
      .catch(() => undefined)
      .finally(() => {
        followingSetup = false;
      });
  };
  const setSwitcher = (change: Partial<SwitcherDocument>) => {
    if (change.host !== undefined && change.host !== switcher.host) {
      // A reading belongs to the address it came from.
      reading = null;
      readAt = null;
      readError = null;
      routeAddress = null;
    }
    stage({ ...switcher, ...change }, false);
    drawSwitcher();
  };
  const host = el<HTMLInputElement>("host");
  show(host, () => switcher.host);
  box("host", (raw) => (raw.length <= 253 && !/\s/u.test(raw) ? raw : undefined), (value) => setSwitcher({ host: value }));

  // ----- The device table: every TSL device on the switcher, changed in place -----
  /** The device picked in this window, by its key. Each window picks its own. */
  let selected: string | null = null;
  /** What a Send did to each device, in this window, until it is changed again. */
  const progress = new Map<string, { text: string; tone: Tone }>();
  const lines = (): DeviceLine[] => deviceLines({ devices: listed(), edits: switcher.edits ?? {}, localAddresses });
  const lineOf = (key: string | null) => (key === null ? null : (lines().find((line) => line.key === key) ?? null));
  const idle = () => !busy && !restarting;
  /** A change the operator made to one setting of one device. A value back to the switcher's own drops that change. */
  const setDevice = (key: string, field: DeviceField, value: unknown) => {
    const line = lineOf(key);
    if (!line?.shown) return;
    progress.delete(key);
    const back = !line.added && line.switcher !== null && line.switcher[field] === value;
    editDevices([{ key, set: { [field]: back ? null : value } }]);
  };
  /** The Send to box's words as they are typed, for the note under the settings before it is entered. */
  let typing: { key: string; ip: string } | null = null;
  // Send to's pick list. Any IPv4 address can be typed; the list offers what was typed, where the
  // device sends now and this computer's addresses. It opens over the page under the box in use.
  const suggest = el("send-to-suggest");
  /** The Send to box the list is open for, and the choice the arrow keys are on. */
  let suggesting: { key: string; node: HTMLInputElement; active: number } | null = null;
  const choicesFor = (key: string, typed: string) => {
    const line = lineOf(key);
    const now = line?.switcher?.ip ?? "";
    const where = (ip: string) => (localAddresses.includes(ip) ? "this computer" : "not this computer");
    const choices: { ip: string; note: string }[] = [];
    // Only an address that is new here counts as typed: the box opens holding where it sends now.
    if (IPV4.test(typed) && typed !== "0.0.0.0" && typed !== now && !localAddresses.includes(typed))
      choices.push({ ip: typed, note: `typed \u00b7 ${where(typed)}` });
    if (IPV4.test(now)) choices.push({ ip: now, note: `sends there now \u00b7 ${where(now)}` });
    for (const item of snapshot.addresses) {
      // The network it is on, where the system names one.
      const network = item.label.split(" \u00b7 ")[1];
      choices.push({ ip: item.id, note: network && network !== "this computer" ? `this computer \u00b7 ${network}` : "this computer" });
    }
    return choices.filter((choice, index) => choices.findIndex((other) => other.ip === choice.ip) === index);
  };
  /** The list put away: every Send to box says it is closed and points at no choice. */
  const closeSuggest = () => {
    suggest.hidden = true;
    suggesting = null;
    for (const nodes of rowNodes.values()) {
      nodes.ip.setAttribute("aria-expanded", "false");
      nodes.ip.removeAttribute("aria-activedescendant");
    }
  };
  const drawSuggest = () => {
    if (!suggesting || document.activeElement !== suggesting.node) {
      closeSuggest();
      return;
    }
    const choices = choicesFor(suggesting.key, suggesting.node.value.trim());
    suggesting.active = Math.min(suggesting.active, choices.length - 1);
    const label = document.createElement("div");
    label.className = "label";
    label.textContent = "Type any IPv4 address, or pick";
    suggest.replaceChildren(
      label,
      ...choices.map((choice, index) => {
        const option = document.createElement("div");
        option.setAttribute("role", "option");
        option.id = `send-to-option-${index}`;
        option.setAttribute("aria-selected", String(index === suggesting!.active));
        option.dataset.ip = choice.ip;
        const ip = document.createElement("span");
        ip.textContent = choice.ip;
        const note = document.createElement("span");
        note.textContent = choice.note;
        option.append(ip, note);
        return option;
      }),
    );
    const box = suggesting.node.getBoundingClientRect();
    suggest.style.left = `${Math.round(box.left)}px`;
    suggest.style.top = `${Math.round(box.bottom + 4)}px`;
    suggest.style.minWidth = `${Math.round(Math.max(box.width, 260))}px`;
    suggest.hidden = false;
    // The box keeps the focus, so it names the list as open and the choice the arrow keys are on.
    suggesting.node.setAttribute("aria-expanded", "true");
    if (suggesting.active >= 0) suggesting.node.setAttribute("aria-activedescendant", `send-to-option-${suggesting.active}`);
    else suggesting.node.removeAttribute("aria-activedescendant");
  };
  const openSuggest = (key: string, node: HTMLInputElement) => {
    suggesting = { key, node, active: -1 };
    drawSuggest();
  };
  /** Takes an address from the list as if it were typed and entered. */
  const pickSuggest = (ip: string) => {
    if (!suggesting) return;
    const { node } = suggesting;
    node.value = ip;
    node.dispatchEvent(new Event("change"));
    node.blur();
  };
  // A press on the list keeps the box focused until the choice is taken.
  suggest.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const option = (event.target as Element).closest<HTMLElement>("[role=option]");
    if (option?.dataset.ip) pickSuggest(option.dataset.ip);
  });
  const fillChoices = () => drawSuggest();
  type RowNodes = {
    tr: HTMLTableRowElement;
    slot: HTMLTableCellElement;
    name: HTMLInputElement;
    protocol: HTMLSelectElement;
    transport: HTMLSelectElement;
    port: HTMLInputElement;
    ip: HTMLInputElement;
    where: HTMLSpanElement;
    enabled: HTMLSelectElement;
    state: HTMLTableCellElement;
  };
  const rowNodes = new Map<string, RowNodes>();
  /** The picked device's controls below the table, once mounted. */
  let deviceControls: MountedControl[] = [];
  const deviceBody = el<HTMLTableElement>("device-grid").tBodies[0]!;
  const boxIn = <T extends HTMLElement>(node: T, className = "") => {
    node.className = `cell-box${className ? ` ${className}` : ""}`;
    const td = document.createElement("td");
    td.append(node);
    return { td, node };
  };
  const pickOf = (pairs: readonly (readonly [string, string])[], label: string) => {
    const select = document.createElement("select");
    select.setAttribute("aria-label", label);
    for (const [value, words] of pairs) select.append(new Option(words, value));
    return select;
  };
  const textIn = (label: string, numeric = false) => {
    const input = document.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.setAttribute("aria-label", label);
    if (numeric) input.inputMode = "numeric";
    return input;
  };
  /** Shows a value in a box, unless it is the box in use or one holding an entry that couldn't be used. */
  const put = (node: HTMLInputElement | HTMLSelectElement, value: string) => {
    if (document.activeElement === node || node.getAttribute("aria-invalid") === "true") return;
    if (node.value !== value) node.value = value;
  };
  /** A box checks what was typed when it is left or Enter is pressed; one that can't be used turns red and saves nothing. */
  const entered = (key: string, node: HTMLInputElement, read: (raw: string) => unknown, field: DeviceField) => {
    const commit = () => {
      const line = lineOf(key);
      if (!line?.shown) return;
      const value = read(node.value.trim());
      node.setAttribute("aria-invalid", String(value === undefined));
      if (value === undefined) {
        drawSwitcher();
        return;
      }
      if (line.shown[field] !== value) setDevice(key, field, value);
    };
    node.addEventListener("change", commit);
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter") node.blur();
      if (event.key === "Escape") {
        // Back to what is shown, as if nothing was typed.
        node.setAttribute("aria-invalid", "false");
        node.value = String(lineOf(key)?.shown?.[field] ?? "");
        node.blur();
      }
    });
    node.addEventListener("blur", () => setTimeout(drawSwitcher));
  };
  const makeRow = (key: string): RowNodes => {
    const tr = document.createElement("tr");
    tr.dataset.key = key;
    const slot = cell("", "num");
    const name = boxIn(textIn("Name"));
    name.node.maxLength = 8;
    const protocol = boxIn(pickOf([["3.1", "3.1"], ["5.0", "5.0"]], "TSL version"));
    const transport = boxIn(pickOf([["udp", "UDP"], ["tcp", "TCP"]], "Transport"));
    const port = boxIn(textIn("Port", true), "num");
    const ip = boxIn(textIn("Send to"));
    ip.node.setAttribute("role", "combobox");
    ip.node.setAttribute("aria-expanded", "false");
    ip.node.setAttribute("aria-autocomplete", "list");
    ip.node.setAttribute("aria-controls", "send-to-suggest");
    ip.td.className = "send-to";
    const where = document.createElement("span");
    where.className = "where";
    ip.td.append(where);
    const enabled = boxIn(pickOf([["true", "On"], ["false", "Off"]], "Enabled"));
    const state = cell("", "state");
    tr.append(slot, name.td, protocol.td, transport.td, port.td, ip.td, enabled.td, state);
    const nodes: RowNodes = {
      tr,
      slot,
      name: name.node,
      protocol: protocol.node,
      transport: transport.node,
      port: port.node,
      ip: ip.node,
      where,
      enabled: enabled.node,
      state,
    };
    // Using any of its boxes picks the device, so its other settings show below.
    tr.addEventListener("focusin", () => choose(key));
    tr.addEventListener("pointerdown", () => choose(key));
    entered(
      key,
      nodes.name,
      (raw) => {
        if (!DeviceNameSchema.safeParse(raw).success) return undefined;
        // Two devices can't share a name on the switcher.
        return lines().some((other) => other.key !== key && other.shown?.name === raw) ? undefined : raw;
      },
      "name",
    );
    entered(key, nodes.port, (raw) => (/^\d+$/u.test(raw) && +raw >= 1 && +raw <= 65535 ? +raw : undefined), "port");
    entered(key, nodes.ip, (raw) => (IPV4.test(raw) && raw !== "0.0.0.0" ? raw : undefined), "ip");
    nodes.ip.addEventListener("input", () => {
      typing = { key, ip: nodes.ip.value.trim() };
      if (suggesting) suggesting.active = -1;
      drawNote();
      drawSuggest();
    });
    nodes.ip.addEventListener("focus", () => openSuggest(key, nodes.ip));
    nodes.ip.addEventListener("blur", () => {
      typing = null;
      closeSuggest();
    });
    // Arrow keys move through the list; Enter takes the one picked, or what was typed.
    nodes.ip.addEventListener(
      "keydown",
      (event) => {
        if (!suggesting || suggesting.node !== nodes.ip) return;
        const count = suggest.querySelectorAll("[role=option]").length;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          // From the box (-1) down through the choices and back to the box.
          const step = event.key === "ArrowDown" ? 1 : -1;
          const next = suggesting.active + step;
          suggesting.active = next >= count ? -1 : next < -1 ? count - 1 : next;
          drawSuggest();
        } else if (event.key === "Enter" && suggesting.active >= 0) {
          const ip = suggest.querySelectorAll<HTMLElement>("[role=option]")[suggesting.active]?.dataset.ip;
          if (ip) {
            event.preventDefault();
            event.stopImmediatePropagation();
            pickSuggest(ip);
          }
        }
      },
      { capture: true },
    );
    nodes.protocol.addEventListener("change", () => setDevice(key, "protocol", nodes.protocol.value));
    nodes.transport.addEventListener("change", () => setDevice(key, "transport", nodes.transport.value));
    nodes.enabled.addEventListener("change", () => setDevice(key, "enabled", nodes.enabled.value === "true"));
    return nodes;
  };
  const choose = (key: string) => {
    if (selected === key) return;
    selected = key;
    drawSwitcher();
  };
  /** The line under the picked device's settings. Always one line high, so nothing moves. */
  const drawNote = () => {
    const line = lineOf(selected);
    const shown = line?.shown;
    const note = el("link-note");
    const typed = typing && typing.key === line?.key && IPV4.test(typing.ip) ? typing.ip : null;
    const ip = typed ?? shown?.ip ?? "";
    const name = shown?.name ?? line?.key ?? "";
    let words = " ";
    let tone: Tone = "idle";
    if (shown && ip && !localAddresses.includes(ip)) {
      const changing = typed !== null ? typed !== line?.switcher?.ip : line?.added || line?.unsent.includes("ip");
      words = changing
        ? `${name} will send to ${ip}, which isn't this computer: its tally won't reach Hubble`
        : `${name} sends to ${ip}, which isn't this computer`;
      tone = changing ? "warn" : "idle";
    } else if (shown?.protocol === "3.1") words = "TSL 3.1 has no Screen, Address offset, Brightness or TSL header";
    else if (line && !shown) words = `Read the switcher to change ${line.key}: its settings couldn't be read`;
    setLine(note, words);
    note.dataset.tone = tone;
  };
  /** The device table, the picked device's settings and the buttons under them. */
  function drawDevices(): void {
    const readingNow = busyButton === "read";
    el("found").dataset.tone = readingNow ? "idle" : readError ? "bad" : reading ? "ok" : "idle";
    setLine(
      el("found-text"),
      readingNow
        ? "Reading the switcher…"
        : readError
        ? `Offline · ${readError}`
        : reading
          ? `Online · ${reading.product} · software ${reading.software}${readAt ? ` · read ${clock(readAt)}` : ""}`
          : "Not checked",
    );
    const all = lines();
    if (!all.some((line) => line.key === selected)) {
      const feeding = all.find((line) => line.here && line.slot !== null);
      selected = feeding?.key ?? all[0]?.key ?? null;
    }
    // Rows stay as they are while the list keeps its devices: a box in use is never replaced.
    for (const [key, nodes] of rowNodes)
      if (!all.some((line) => line.key === key)) {
        nodes.tr.remove();
        rowNodes.delete(key);
      }
    let next = deviceBody.firstElementChild;
    const away = !idle();
    // Why everything that talks to the switcher is off for a moment, as each control's tooltip.
    const wait = restarting ? "Wait for the listener to restart" : busy ? "Wait for the switcher to answer" : "";
    for (const line of all) {
      let nodes = rowNodes.get(line.key);
      if (!nodes) {
        nodes = makeRow(line.key);
        rowNodes.set(line.key, nodes);
      }
      if (nodes.tr === next) next = next.nextElementSibling;
      else deviceBody.insertBefore(nodes.tr, next);
      const shown = line.shown;
      nodes.tr.dataset.selected = String(line.key === selected);
      nodes.tr.dataset.added = String(line.added);
      setText(nodes.slot, line.slot === null ? "—" : String(line.slot));
      put(nodes.name, shown?.name ?? line.key);
      put(nodes.protocol, shown?.protocol ?? "3.1");
      put(nodes.transport, shown?.transport ?? "udp");
      put(nodes.port, String(shown?.port ?? ""));
      put(nodes.ip, shown?.ip ?? "");
      put(nodes.enabled, String(shown?.enabled ?? false));
      for (const node of [nodes.name, nodes.protocol, nodes.transport, nodes.port, nodes.ip, nodes.enabled]) {
        node.disabled = !shown || away;
        setWhy(node, !shown ? "Read the switcher to change this device" : wait);
      }
      // Without its form read, a device shows what the switcher's list says, and can't be changed yet.
      if (!shown) {
        const row = listed().find((device) => device.name === line.key);
        nodes.port.value = String(row?.port ?? "");
        nodes.ip.value = row?.ip ?? "";
      }
      const changed = new Set<string>(line.added ? [] : line.unsent);
      for (const [field, node] of [["name", nodes.name], ["protocol", nodes.protocol], ["transport", nodes.transport], ["port", nodes.port], ["ip", nodes.ip], ["enabled", nodes.enabled]] as const)
        node.parentElement!.dataset.changed = String(changed.has(field));
      const ip = shown?.ip ?? "";
      setText(nodes.where, !ip ? "" : localAddresses.includes(ip) ? "this computer" : "not here");
      nodes.where.dataset.here = String(localAddresses.includes(ip));
      const state = progress.get(line.key) ?? { text: line.status, tone: line.tone };
      setText(nodes.state, state.text);
      nodes.state.title = state.text;
      nodes.state.dataset.tone = state.tone;
    }
    el("devices-empty").hidden = all.length > 0;
    setText(el("devices-empty"), reading ? "No TSL devices yet · Add device makes one" : "Read the switcher to list its devices");
    setText(el("devices-sub"), all.length ? "Change any device here, then send" : " ");
    // The picked row, brought into the six rows once, leaving the person's own scrolling alone.
    const picked = selected === null ? null : rowNodes.get(selected)?.tr;
    if (picked && deviceBody.dataset.shown !== selected) picked.scrollIntoView({ block: "nearest" });
    deviceBody.dataset.shown = selected ?? "";

    // The picked device's other settings.
    const line = lineOf(selected);
    const shown = line?.shown ?? null;
    const sub = el("switcher-sub");
    const [subName, subRest] = !line
      ? ["", reading ? "Add a device, or pick one above" : "Read the switcher to see what it has"]
      : line.slot === null
        ? [shown?.name ?? line.key, " · new, not on the switcher yet"]
        : [shown?.name ?? line.key, ` · slot ${line.slot} · the rest of its settings`];
    const subLine = JSON.stringify([subName, subRest]);
    if (sub.dataset.line !== subLine) {
      sub.dataset.line = subLine;
      if (subName) {
        const strong = document.createElement("strong");
        strong.textContent = subName;
        sub.replaceChildren(strong, subRest);
      } else sub.textContent = subRest;
    }
    const offset = el<HTMLSelectElement>("offset");
    put(offset, String(shown?.offset ?? 0));
    offset.disabled = !shown || shown.protocol === "3.1" || away;
    setWhy(offset, !shown ? "Pick a device first" : shown.protocol === "3.1" ? "TSL 3.1 has no address offset" : wait);
    const marks = new Set<string>(line && !line.added ? line.unsent : []);
    for (const [field, id] of [["offset", "offset"], ["brightness", "brightness"], ["screen", "screen"], ["center", "center"], ["fsfc", "fsfc"], ["busName", "bus-name"], ["umdId", "umd-id"], ["oneSecond", "one-second"], ["header", "header"]] as const) {
      const node = el(id);
      (node.closest<HTMLElement>(".box") ?? node).dataset.changed = String(marks.has(field));
    }
    drawNote();

    // The buttons name what they do; nothing is sent until Send.
    const unsent = all.filter((item) => item.unsent.length);
    const count = unsent.length;
    // The one that is working says so in its own words, and keeps its width.
    const words = (id: "read" | "send" | "delete", resting: string) => setText(el(id), busyButton === id ? BUSY_WORDS[id] : resting);
    const noHost = "Enter the switcher's address first";
    // Off with the reason as its tooltip. The working button needs none: its label says it.
    // The working button is not switched off: that would take the keyboard's place away from it. A
    // second press does nothing while it works.
    const off = (id: string, reason: string) => {
      el<HTMLButtonElement>(id).disabled = busyButton !== id && (away || !!reason);
      setWhy(el(id), busyButton === id ? "" : reason || wait);
    };
    words("send", count > 1 ? `Send ${count} devices to switcher` : count === 1 ? "Send 1 device to switcher" : "Send to switcher");
    off("send", !switcher.host ? noHost : !count ? "No changes to send" : "");
    off("undo", !count ? "No changes to undo" : "");
    words("delete", line ? `Delete ${shown?.name ?? line.key}` : "Delete");
    off("delete", !line ? "Pick a device first" : "");
    words("read", "Read switcher");
    off("read", !switcher.host ? noHost : "");
    off("new-device", !switcher.host ? noHost : "");
    el("device-state").dataset.tone = count ? "warn" : reading ? "ok" : "idle";
    setText(
      el("device-state-text"),
      count
        ? `${count === 1 ? "1 device has" : `${count} devices have`} changes not sent`
        : reading
          ? "The switcher has every change"
          : "Not checked",
    );
    for (const control of deviceControls) control.refresh();
    drawLink();
  }
  fillChoices();
  const offsetSelect = el<HTMLSelectElement>("offset");
  fill(offsetSelect, OFFSETS.map((value) => ({ id: String(value), label: String(value) })), "0");
  offsetSelect.addEventListener("change", () => {
    if (selected) setDevice(selected, "offset", Number(offsetSelect.value));
  });
  /** The picked device's setting, for its controls below the table. */
  const picked = () => lineOf(selected)?.shown ?? null;
  const fiveOnlyOff = () => picked()?.protocol !== "5.0";
  const lockedOut = () => !idle() || !picked();
  const toggle = (id: string, label: string, key: "center" | "fsfc" | "busName" | "umdId" | "oneSecond" | "header") =>
    mountSwitch({
      root: el(id),
      label,
      getState: () => ({ checked: picked()?.[key] ?? false, disabled: lockedOut() || (key === "header" && fiveOnlyOff()) }),
      onCheckedChange: (checked) => {
        if (selected) setDevice(selected, key, checked);
      },
    });
  deviceControls = [
    await mountSegmented({
      root: el("brightness"),
      label: "Brightness",
      getState: () => ({
        value: String(picked()?.brightness ?? 1),
        disabled: lockedOut() || fiveOnlyOff(),
        options: [{ value: "0", label: "Off" }, { value: "1", label: "Low" }, { value: "2", label: "Medium" }, { value: "3", label: "High" }],
      }),
      onValueChange: (value) => {
        if (selected) setDevice(selected, "brightness", Number(value));
      },
    }),
    await mountStepper({
      root: el("screen"),
      label: "Screen",
      getState: () => ({ value: picked()?.screen ?? 0, min: 0, max: 65534, step: 1, disabled: lockedOut() || fiveOnlyOff() }),
      onValueChange: (value) => {
        if (selected) setDevice(selected, "screen", value);
      },
    }),
    await toggle("center", "Center labels", "center"),
    await toggle("fsfc", "FSFC label", "fsfc"),
    await toggle("bus-name", "Show bus name", "busName"),
    await toggle("umd-id", "Show UMD ID", "umdId"),
    await toggle("one-second", "1 second update", "oneSecond"),
    await toggle("header", "TSL header", "header"),
  ];
  controls.push(...deviceControls);

  // ----- Setup: talking to the switcher. One request at a time; the button says what it is doing while it works. -----
  const took = (reply: Contact) => {
    readAt = reply.readAt;
    readError = reply.readError;
    if (reply.stamp) stamp = reply.stamp;
    reading = reply.reading;
  };
  const working = (button: "read" | "send" | "delete", on: boolean) => {
    busy = on;
    busyButton = on ? button : null;
    if (on) {
      el(button).dataset.busy = "true";
      el(button).setAttribute("aria-busy", "true");
    } else {
      delete el(button).dataset.busy;
      el(button).removeAttribute("aria-busy");
    }
  };
  const contact = async (button: "read" | "send" | "delete", workingWords: string, done: (at: number) => string, command: string, value: unknown = {}) => {
    if (!idle()) return false;
    working(button, true);
    say(workingWords);
    drawSwitcher();
    try {
      await saving;
      const reply = (await client.call(command, value as never)) as unknown as Contact;
      took(reply);
      say(done(reply.readAt ?? Date.now()));
      return true;
    } catch (error) {
      const message = text(error, "The switcher could not be reached");
      // A failed read means the last reading no longer stands; a failed send or delete leaves it.
      if (command === "read-switcher") {
        reading = null;
        readError = message;
      }
      say(message, true);
      toast("failure", message);
      return false;
    } finally {
      working(button, false);
      if (!routeAddress && switcher.host) {
        // Which of this computer's addresses reaches the switcher: worked out by the backend.
        const fresh = (await client.call("saved").catch(() => null)) as unknown as SharedReply | null;
        routeAddress = fresh?.routeAddress ?? null;
      }
      fillChoices();
      redraw();
    }
  };
  el("read").addEventListener("click", () => {
    if (!idle()) return;
    // Changes not sent stay: they are kept by device, and show against what the switcher has now.
    progress.clear();
    void hold(() =>
      contact("read", "Reading the switcher…", (at) => `Read the switcher ${clock(at)}`, "read-switcher").then(() => undefined),
    );
  });
  el("new-device").addEventListener("click", () => {
    if (!idle()) return;
    const all = lines();
    // A name the switcher doesn't have yet, so sending adds a device rather than changing one.
    const name = newDeviceName([...all.map((line) => line.key), ...all.map((line) => line.shown?.name ?? "")]);
    const here = routeAddress && localAddresses.includes(routeAddress) ? routeAddress : (localAddresses[0] ?? "127.0.0.1");
    editDevices([
      {
        key: name,
        set: {
          added: true,
          name,
          ip: here,
          port: receiver.port,
          protocol: receiver.protocol,
          transport: receiver.transport,
          enabled: true,
          screen: 0,
          offset: 0,
          brightness: 1,
          center: false,
          fsfc: false,
          busName: false,
          umdId: false,
          oneSecond: false,
          header: false,
        },
      },
    ]);
    selected = name;
    drawSwitcher();
    say(`New device ${name} · Send adds it to the switcher`);
  });
  el("send").addEventListener("click", () => {
    if (!idle()) return;
    void hold(async () => {
      const todo = lines().filter((line) => line.shown && line.unsent.length);
      if (!todo.length) return;
      working("send", true);
      drawSwitcher();
      let sent = 0;
      const failed: string[] = [];
      try {
        await saving;
        for (const [index, line] of todo.entries()) {
          if (disposed) return;
          const settings = line.shown!;
          progress.set(line.key, { text: "Sending…", tone: "idle" });
          say(`Sending ${settings.name} to the switcher (${index + 1} of ${todo.length})…`);
          drawSwitcher();
          try {
            const reply = (await client.call("send-device", { device: line.key, added: line.added, settings } as never)) as unknown as Contact;
            took(reply);
            // Sent: the switcher has it, so there is nothing left to send for it. Its key is now
            // the name it has on the switcher.
            progress.delete(line.key);
            progress.set(settings.name, { text: "Sent", tone: "ok" });
            editDevices([{ key: line.key, clear: true }]);
            if (selected === line.key) selected = settings.name;
            sent += 1;
          } catch (error) {
            // Only this device stays unsent; the others still go.
            const message = text(error, "The switcher didn't take it");
            progress.set(line.key, { text: `Failed · ${message}`, tone: "bad" });
            failed.push(`${settings.name}: ${message}`);
          }
        }
      } finally {
        working("send", false);
        fillChoices();
        if (failed.length) {
          say(`Sent ${sent} of ${todo.length} · ${failed.join(" · ")}`, true);
          toast("failure", failed.length === 1 ? `${failed[0]}` : `${failed.length} devices were not sent`);
        } else say(`Sent ${sent === 1 ? "1 device" : `${sent} devices`} to the switcher ${clock(readAt ?? Date.now())}`);
        redraw();
        // "Sent" stays a moment, then the line says what it is again.
        setTimeout(() => {
          for (const [key, state] of progress) if (state.text === "Sent") progress.delete(key);
          if (!disposed) drawSwitcher();
        }, 4000);
      }
    });
  });
  /**
   * Drops the changes not sent for these devices, and offers them back: nothing reached the
   * switcher, so the toast's Undo puts every one of them on the page again as it was.
   */
  const dropUnsent = (dropped: readonly DeviceLine[], title: string) => {
    const edits = switcher.edits ?? {};
    const kept = dropped.flatMap((line) => (edits[line.key] ? [{ key: line.key, set: structuredClone(edits[line.key]!) }] : []));
    const picked = selected;
    for (const line of dropped) progress.delete(line.key);
    editDevices(dropped.map((line) => ({ key: line.key, clear: true as const })));
    toast("success", title, () => {
      if (disposed || !kept.length) return;
      editDevices(kept);
      if (picked && lineOf(picked)) selected = picked;
      drawSwitcher();
      say(kept.length === 1 ? "The changes are back · not sent yet" : `The changes to ${kept.length} devices are back · not sent yet`);
    });
  };
  el("undo").addEventListener("click", () => {
    if (!idle()) return;
    const unsent = lines().filter((line) => line.unsent.length);
    if (!unsent.length) return;
    dropUnsent(
      unsent,
      unsent.length === 1 ? `Undid the changes to ${unsent[0]!.shown?.name ?? unsent[0]!.key}` : `Undid the changes to ${unsent.length} devices`,
    );
    say("Changes not sent are undone");
  });
  el("delete").addEventListener("click", () => {
    if (!idle()) return;
    const line = lineOf(selected);
    if (!line) return;
    const name = line.shown?.name ?? line.key;
    void hold(async () => {
      if (line.slot === null) {
        // Not on the switcher: only the page has it, and the toast's Undo brings it back as it was typed.
        dropUnsent([line], `Deleted ${name}`);
        say(`${name} removed · it was never on the switcher`);
        return;
      }
      const ip = line.switcher?.ip ?? "";
      const yes = await confirm({
        title: `Delete ${name} from the switcher?`,
        message:
          ip && !localAddresses.includes(ip)
            ? `${name} sends tally to ${ip}, which isn't this computer. Deleting it stops that. The switcher's other devices aren't changed.`
            : `${name} stops sending tally to this computer. The switcher's other devices aren't changed.`,
        confirmLabel: "Delete from switcher",
        danger: true,
      });
      if (!yes) return;
      const done = await contact("delete", `Deleting ${name} from the switcher…`, (at) => `Deleted ${name} from the switcher ${clock(at)}`, "delete-device", { device: line.key });
      if (done) {
        progress.delete(line.key);
        editDevices([{ key: line.key, clear: true }]);
      }
    });
  });

  // ----- Routing: each output follows the one camera on air (merged in from TALLY Switch) -----
  routingView = await mountRoutingView({
    snapshot: snapshot.routing,
    live: snapshot.live.routing,
    ask,
    failed: (message) => {
      say(message, true);
      toast("failure", message);
    },
    isDisposed: () => disposed,
  });

  // ----- Tabs -----
  const showTab = () => {
    el("tally-view").hidden = tab !== "tally";
    el("routing-view").hidden = tab !== "routing";
    el("setup-view").hidden = tab !== "setup";
    for (const item of document.querySelectorAll<HTMLElement>("[data-for]")) item.hidden = item.dataset.for !== tab;
  };
  // A part's window shows one view: it has no View control, so it never says which view is open.
  if (!part)
    controls.push(
      await mountSegmented({
        root: el("tabs"),
        label: "View",
        // One line in the toolbar (module-controls-inline-v1).
        ...({ layout: "inline" } as object),
        getState: () => ({
          value: tab,
          options: PAGE_VIEWS.map((item) => ({ value: item.view, label: item.title })),
        }),
        onValueChange: (value) => {
          if (!isPageView(value)) return;
          tab = value;
          showTab();
          // Remembered on this computer, so the page comes back to the same tab after a restart.
          void ask("view", { tab }).catch(() => undefined);
        },
      }),
    );
  drawTally();
  drawStatus();
  drawSwitcher();
  showTab();
  el("loading").hidden = true;
  void follow();
  addEventListener("pagehide", () => {
    disposed = true;
    clearTimeout(saveTimer);
    for (const control of controls) control.dispose();
    routingView?.dispose();
    client.dispose();
  });
} catch (error) {
  if (error instanceof PartGone) {
    // Hubble's own words for a part of a page that is gone, with nothing else drawn.
    el("app").classList.add("no-toolbar");
    el("listener").hidden = true;
    el("status-line").textContent = "";
    el("loading").textContent = "This part of the page is no longer here.";
  } else {
    // The reason stays on screen, with a way to try again.
    const reason = document.createElement("p");
    reason.textContent = `TSL Tally could not open: ${text(error, "the module did not answer")}`;
    const again = document.createElement("button");
    again.type = "button";
    again.dataset.hubbleButton = "other";
    again.textContent = "Try again";
    again.addEventListener("click", () => location.reload());
    el("loading").setAttribute("role", "alert");
    el("loading").replaceChildren(reason, again);
    el("status-line").textContent = "";
    again.focus();
  }
}
