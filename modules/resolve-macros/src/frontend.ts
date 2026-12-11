import {
  connectModuleFrontend,
  type ModuleFrontendValue,
} from "@hubble/module-sdk/frontend";
import {
  confirm as confirmInHubble,
  mountChoicePicker,
  mountSegmented,
  showToast,
  type ChoicePickerChoice,
  type MountedControl,
} from "@hubble/module-sdk/controls";
import {
  blockedSettings,
  settingAllowed,
  scienceNames,
  colorProfiles,
  colorSettings,
  colorSlots,
  defaults,
  describeStep,
  kinds,
  layerLabel,
  levels,
  needsLayer,
  object,
  profileLabel,
  resolutions,
  settingGroup,
  settingValueLabel,
  stepMenu,
  stepProblem,
  toSettings,
  type ColorSlot,
  type Extra,
  type Macro,
  type Step,
} from "./model.js";
import { readLayerView } from "./clip-layers.js";
import { el, icon } from "./dom.js";
import "./style.css";
import modulePackage from "../package.json" with { type: "json" };

type Run = Record<string, any>;
type Context = {
  state: "checking" | "online" | "offline";
  message: string;
  project: string;
  timeline: string;
  clip: string;
  clipLayers: number;
  group: string;
};

const root = document.querySelector<HTMLDivElement>("#app")!;
const life = new AbortController();
let bridge: Awaited<ReturnType<typeof connectModuleFrontend>>;

// What the page shows. Edits land here first; saving follows in order behind them.
let macros: Macro[] = [];
const saved = new Map<string, string>(); // macro ID → the JSON Hubble last confirmed
const dirty = new Set<string>(); // edited, not yet sent
const sending = new Set<string>(); // sent, not yet confirmed
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let chain: Promise<void> = Promise.resolve();
let revision: string | null = null;

let currentId: string | null = null;
// The steps that are open. Any number can be open at once, and each macro keeps its own while you look at another.
const openSteps = new WeakSet<Step>();
let tab: "macros" | "stills" = "macros";
let filter = "";
let context: Context = { state: "checking", message: "", project: "", timeline: "", clip: "", clipLayers: 0, group: "" };
let layerNames: string[] = [];
let last: Run = { status: "idle" };
let lastAt: Date | null = null;
// Which of Run, Continue and Cancel run is waiting on Resolve. Only that button is marked busy.
let running: "" | "run" | "resume" | "cancel" = "";
let marksEdited = false; // the macro of the last run was edited since, so its step marks no longer apply
let controls = new AbortController(); // everything mounted by the current editor
const pickingTimeline = new WeakSet<Step>();

const err = (e: unknown) => (e instanceof Error ? e.message : String(e));
const call = (id: string, value: ModuleFrontendValue = {}) => bridge.call(id, value);
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
const current = () => macros.find((m) => m.id === currentId) ?? null;
const toast = (title: string, message?: string, kind: "success" | "failure" = "failure") =>
  void showToast({ kind, title, message }).catch(() => undefined);

window.addEventListener(
  "pagehide",
  () => {
    life.abort();
    controls.abort();
    bridge?.dispose();
  },
  { once: true },
);

// ---------------------------------------------------------------- saving

function showSaveState() {
  const mark = root.querySelector<HTMLElement>("#saved");
  if (!mark) return;
  const id = currentId ?? "";
  const busy = dirty.has(id) || sending.has(id);
  mark.dataset.state = busy ? "saving" : "saved";
  mark.lastChild!.textContent = busy ? "Saving" : "Saved";
}
/** Record an edit to a macro: it is already on screen, and is saved a moment later. */
function touch(macro: Macro, soon = false) {
  dirty.add(macro.id);
  if (last.macroId === macro.id) marksEdited = true;
  clearTimeout(timers.get(macro.id));
  timers.set(macro.id, setTimeout(() => void flush(macro.id), soon ? 0 : 350));
  showSaveState();
}
function flush(id: string): Promise<void> {
  clearTimeout(timers.get(id));
  timers.delete(id);
  const macro = macros.find((m) => m.id === id);
  if (!dirty.has(id) || !macro) return chain;
  dirty.delete(id);
  sending.add(id);
  const body = structuredClone(macro);
  const text = JSON.stringify(body);
  // A macro that is new to Hubble keeps the place it has in this list.
  const next = saved.has(id) ? undefined : macros[macros.indexOf(macro) + 1]?.id;
  chain = chain.then(async () => {
    try {
      const data = object(await call("save", { macro: body, ...(next ? { before: next } : {}) }));
      saved.set(id, text);
      revision = data.revision;
    } catch (e) {
      // Put back what Hubble has, unless newer typing is already waiting to be saved.
      if (!dirty.has(id)) {
        const before = saved.get(id);
        const at = macros.findIndex((m) => m.id === id);
        if (before && at >= 0) {
          const back: Macro = JSON.parse(before);
          macros[at].steps.forEach((step, i) => {
            if (openSteps.has(step) && back.steps[i]) openSteps.add(back.steps[i]);
          });
          macros[at] = back;
        }
        else if (at >= 0) {
          macros.splice(at, 1);
          if (currentId === id) select(macros[Math.max(0, at - 1)]?.id ?? null);
        }
        render();
      }
      toast("Couldn’t save “" + body.name + "”", err(e));
    } finally {
      sending.delete(id);
      showSaveState();
    }
  });
  return chain;
}
async function flushAll() {
  for (const id of [...dirty]) void flush(id);
  await chain;
}
/** Take what Hubble has saved, keeping anything this window is still saving. */
function follow(list: Macro[]) {
  const mine = (id: string) => dirty.has(id) || sending.has(id);
  const incoming = new Map(list.map((m) => [m.id, m]));
  // The same macro stays the same object, so an open step keeps editing what is on screen.
  const next: Macro[] = list.map((m) => {
    const here = macros.find((x) => x.id === m.id);
    if (here && (mine(m.id) || JSON.stringify(here) === JSON.stringify(m))) return here;
    here?.steps.forEach((step, i) => {
      if (openSteps.has(step) && m.steps[i]?.kind === toSettings(step).kind) openSteps.add(m.steps[i]);
    });
    return m;
  });
  // Macros made here that Hubble has not heard of yet stay where they are.
  macros.forEach((m, i) => {
    if (!incoming.has(m.id) && (mine(m.id) || !saved.has(m.id))) next.splice(Math.min(i, next.length), 0, m);
  });
  for (const id of [...saved.keys()]) if (!incoming.has(id) && !mine(id)) saved.delete(id);
  for (const m of list) if (!mine(m.id)) saved.set(m.id, JSON.stringify(m));
  macros = next;
  if (!current()) select(macros[0]?.id ?? null);
}
async function load() {
  const data = object(await call("read"));
  revision = data.revision;
  follow(data.macros);
}

// ---------------------------------------------------------------- small parts

type ButtonKind = "main" | "other" | "quiet" | "danger";
/** Hubble draws every button on this page (module-buttons-v1): the page only says which kind. */
function button(label: string, click: (event: MouseEvent) => void, kind: ButtonKind = "quiet", glyph = "", verb = "") {
  const b = el("button");
  b.type = "button";
  b.dataset.hubbleButton = kind;
  if (glyph) b.append(icon(glyph));
  const text = el("span", "label", label);
  // A button that can wait on Resolve is as wide as the longer of its two labels, so it never changes size.
  if (verb) text.dataset.other = verb;
  b.append(text);
  b.onclick = click;
  return b;
}
function iconButton(glyph: string, label: string, click: (event: MouseEvent) => void, kind: ButtonKind = "quiet") {
  const b = el("button", "", icon(glyph));
  b.type = "button";
  b.dataset.hubbleButton = kind;
  b.dataset.iconOnly = "true";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.onclick = click;
  return b;
}
/** A button that is waiting on Resolve keeps its look and its place, and says what it is doing. */
function setBusy(b: HTMLElement, busy: boolean, label: string, verb: string) {
  if (busy) b.setAttribute("aria-busy", "true");
  else b.removeAttribute("aria-busy");
  const text = b.querySelector<HTMLElement>(".label");
  if (!text) return;
  const [shown, other] = busy ? [verb, label] : [label, verb];
  if (text.textContent !== shown) text.textContent = shown;
  if (text.dataset.other !== other) text.dataset.other = other;
}
/** A button that can't be pressed says why. */
function setDisabled(b: HTMLButtonElement, why: string) {
  b.disabled = Boolean(why);
  b.title = why;
}
/** Words for what a colour or a mark shows, for anyone who can't see it. */
function spoken(text = "") {
  return el("span", "spoken", text);
}
function field(name: string, control: HTMLElement, cls = "") {
  const f = el("div", ("f " + cls).trim(), el("span", "f-name", name), control);
  control.setAttribute("aria-label", name);
  return f;
}
/**
 * Hubble's own segmented choice. `value` is read each time it is drawn, so a choice that leaves the
 * step's fields as they are only saves, and the control stays the one on screen.
 * Hubble draws two to eight segments, so a longer list is its dropdown.
 */
function segmented(name: string, options: [string, string][], value: () => string, change: (v: string) => void) {
  if (options.length > 8)
    return picker(name, "seg:" + name, options.map(([id, label]) => ({ value: id, label })), () => ({ value: value() }), change);
  const slot = el("div", "seg");
  slot.dataset.focusKey = "seg:" + name;
  const signal = controls.signal;
  let mounted: MountedControl | undefined;
  void mountSegmented({
    root: slot,
    label: name,
    getState: () => ({ value: value(), options: options.map(([id, label]) => ({ value: id, label })) }),
    onValueChange: (v) => {
      if (v === value()) return;
      change(v);
      if (!signal.aborted) mounted?.refresh();
    },
    onError: (e) => toast(name, err(e)),
  })
    .then((control) => {
      if (signal.aborted) return control.dispose();
      mounted = control;
      signal.addEventListener("abort", () => queueMicrotask(() => control.dispose()), { once: true });
      focusWhenMounted(slot);
    })
    .catch((e) => {
      if (!signal.aborted) toast("Hubble’s control didn’t open", err(e));
    });
  return slot;
}
function textBox(value: string, placeholder: string, input: (v: string) => void, key: string, type = "text") {
  const box = el("input", "text");
  box.type = type;
  box.value = value;
  box.placeholder = placeholder;
  box.dataset.focusKey = key;
  box.spellcheck = false;
  if (type === "number") {
    box.min = "1";
    box.step = "1";
  }
  box.oninput = () => input(box.value);
  return box;
}
/** Hubble's own dropdown. `choices` is a list, or a search that asks Resolve. */
function picker(
  name: string,
  key: string,
  choices: readonly ChoicePickerChoice[] | ((query: string, signal: AbortSignal) => Promise<ChoicePickerChoice[]>),
  state: () => { value: string; valueLabel?: string },
  change: (value: string) => void,
) {
  const slot = el("div", "pick");
  slot.dataset.focusKey = key;
  const signal = controls.signal;
  let mounted: MountedControl | undefined;
  void mountChoicePicker({
    root: slot,
    label: name,
    choices,
    // With no value Hubble's dropdown prints its own prompt; a stand-in lets the page's wording show.
    getState: () => {
      const now = state();
      return now.value ? now : { ...now, value: "\u0000none" };
    },
    onValueChange: (value) => {
      change(value);
      // A choice that didn't redraw the step leaves this dropdown on screen: it shows the new value.
      if (!signal.aborted) mounted?.refresh();
    },
    onError: (e) => toast(name, err(e)),
  })
    .then((control) => {
      if (signal.aborted) return control.dispose();
      mounted = control;
      signal.addEventListener("abort", () => queueMicrotask(() => control.dispose()), { once: true });
      focusWhenMounted(slot);
    })
    .catch((e) => {
      if (!signal.aborted) toast("Hubble’s dropdown didn’t open", err(e));
    });
  return slot;
}
/** A list that Resolve fills in. With Resolve away, typing a name still works. */
function resolveChoices(
  what: string,
  step: () => Record<string, unknown>,
  row: (r: Record<string, any>) => ChoicePickerChoice | null,
  typed: (query: string) => ChoicePickerChoice | null,
  extra: Record<string, unknown> = {},
) {
  return async (query: string) => {
    let rows: ChoicePickerChoice[] = [];
    try {
      const data = object(await call("discover", { what, search: query, step: step(), ...extra } as ModuleFrontendValue));
      rows = (data.rows as Record<string, any>[]).map(row).filter((r): r is ChoicePickerChoice => r !== null);
    } catch (e) {
      if (!query.trim()) throw e;
    }
    const own = query.trim() ? typed(query.trim()) : null;
    return own && !rows.some((r) => r.label === query.trim()) ? [...rows, own] : rows;
  };
}

// ---------------------------------------------------------------- menus

let focusNext = "";
// A control Hubble mounts a moment after the page is drawn takes the focus it is owed then.
let focusOwed: HTMLElement | null = null;
function focusIn(target: HTMLElement) {
  const to = target.matches("button,input")
    ? target
    : target.querySelector<HTMLElement>('[aria-checked="true"],[aria-pressed="true"]') ?? target.querySelector<HTMLElement>("button:not(:disabled),input");
  to?.focus({ preventScroll: true });
  return Boolean(to);
}
function focusWhenMounted(slot: HTMLElement) {
  if (focusOwed !== slot) return;
  focusOwed = null;
  focusIn(slot);
}
let closeMenu = () => {};
function openMenu(anchor: HTMLElement, groups: { title?: string; items: { label: string; glyph?: string; danger?: boolean; run: () => void }[] }[]) {
  closeMenu();
  const menu = el("div", "menu");
  menu.setAttribute("role", "menu");
  const entries: HTMLButtonElement[] = [];
  groups.forEach((group, g) => {
    if (g) menu.append(el("hr"));
    if (group.title) menu.append(el("h4", "", group.title));
    for (const item of group.items) {
      const b = el("button", item.danger ? "danger" : "");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      if (item.glyph) b.append(icon(item.glyph));
      b.append(item.label);
      b.onclick = () => {
        closeMenu();
        // Focus goes back to the button that opened the menu, unless the item puts it somewhere itself.
        const key = anchor.dataset.focusKey ?? "";
        focusNext = key;
        item.run();
        if (focusNext !== key) return;
        focusNext = "";
        if (anchor.isConnected && (!document.activeElement || document.activeElement === document.body)) anchor.focus();
      };
      entries.push(b);
      menu.append(b);
    }
  });
  document.body.append(menu);
  const a = anchor.getBoundingClientRect();
  const below = innerHeight - a.bottom - 8;
  const height = menu.offsetHeight;
  // Open downward when there is room, else upward, else as tall as the page allows.
  if (height <= below) menu.style.top = a.bottom + 4 + "px";
  else if (height <= a.top - 8) menu.style.top = a.top - 4 - height + "px";
  else {
    menu.style.top = "8px";
    menu.style.maxHeight = innerHeight - 16 + "px";
  }
  menu.style.left = Math.max(8, Math.min(a.left, innerWidth - menu.offsetWidth - 8)) + "px";
  const away = (e: Event) => {
    if (!menu.contains(e.target as Node)) closeMenu();
  };
  const keys = (e: KeyboardEvent) => {
    const at = entries.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      closeMenu();
      anchor.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      entries[(at + (e.key === "ArrowDown" ? 1 : entries.length - 1)) % entries.length]?.focus();
    }
  };
  closeMenu = () => {
    menu.remove();
    document.removeEventListener("pointerdown", away, true);
    document.removeEventListener("keydown", keys, true);
    anchor.setAttribute("aria-expanded", "false");
    closeMenu = () => {};
  };
  anchor.setAttribute("aria-expanded", "true");
  document.addEventListener("pointerdown", away, true);
  document.addEventListener("keydown", keys, true);
  entries[0]?.focus();
}

// ---------------------------------------------------------------- macros

function select(id: string | null) {
  currentId = id;
}
function uniqueName(base: string) {
  const taken = new Set(macros.map((m) => m.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has((base + " " + n).toLowerCase())) return base + " " + n;
}
function addMacro() {
  const macro: Macro = { id: newId(), name: uniqueName("Untitled macro"), steps: [] };
  macros.push(macro);
  filter = "";
  select(macro.id);
  touch(macro, true);
  render();
  const name = root.querySelector<HTMLInputElement>("#macro-name");
  name?.focus();
  name?.select();
}
function duplicateMacro(source: Macro) {
  const copy: Macro = { ...structuredClone(source), id: newId(), name: uniqueName(source.name + " copy") };
  macros.splice(macros.indexOf(source) + 1, 0, copy);
  select(copy.id);
  touch(copy, true);
  render();
}
async function removeMacro(macro: Macro) {
  const sure = await confirmInHubble({
    title: "Remove “" + macro.name + "”?",
    message: "Buttons that run this macro will say it is missing until you choose another.",
    confirmLabel: "Remove",
    cancelLabel: "Cancel",
    danger: true,
  }).catch(() => false);
  if (!sure) return;
  const at = macros.indexOf(macro);
  if (at < 0) return;
  macros.splice(at, 1);
  clearTimeout(timers.get(macro.id));
  dirty.delete(macro.id);
  if (currentId === macro.id) select(macros[Math.min(at, macros.length - 1)]?.id ?? null);
  render();
  if (!saved.has(macro.id) && !sending.has(macro.id)) return;
  chain = chain.then(async () => {
    try {
      const data = object(await call("delete", { id: macro.id }));
      saved.delete(macro.id);
      revision = data.revision;
    } catch (e) {
      macros.splice(Math.min(at, macros.length), 0, macro);
      render();
      toast("Couldn’t remove “" + macro.name + "”", err(e));
    }
  });
}

// ---------------------------------------------------------------- steps

function edit(step: Step, change: () => void, redraw = false) {
  const macro = current();
  if (!macro) return;
  change();
  touch(macro, redraw);
  if (redraw) redrawStep(step);
  else refreshRows();
}
/**
 * Draw one step again, after an edit that changes which fields it shows. The rest of the editor,
 * the other open steps and their controls stay the elements they were.
 */
function redrawStep(step: Step) {
  const macro = current();
  const index = macro ? macro.steps.indexOf(step) : -1;
  const row = root.querySelectorAll<HTMLElement>(".steps > .step")[index];
  if (!macro || !row || tab !== "macros") return render();
  const active = document.activeElement;
  const forced = focusNext;
  const focusKey = focusNext || (active instanceof HTMLElement && row.contains(active) ? active.closest<HTMLElement>("[data-focus-key]")?.dataset.focusKey : undefined);
  focusNext = "";
  rowControls.get(row)?.abort();
  closeMenu();
  const next = stepRow(macro, index);
  row.replaceWith(next);
  refreshRows();
  focusOwed = null;
  if (focusKey && (forced || !document.activeElement || document.activeElement === document.body)) {
    const target = [...next.querySelectorAll<HTMLElement>("[data-focus-key]")].find((e) => e.dataset.focusKey === focusKey);
    if (target && !focusIn(target)) focusOwed = target;
  }
}
// What each step row mounted, so one row can be drawn again without the others.
const rowControls = new WeakMap<Element, AbortController>();
/** Steps are edited as Change settings even when they were saved as one of the four older steps. */
function editable(macro: Macro, index: number): Step {
  const step = toSettings(macro.steps[index]);
  if (step !== macro.steps[index]) {
    if (openSteps.has(macro.steps[index])) openSteps.add(step);
    macro.steps[index] = step;
  }
  return step;
}
function addStep(kind: keyof typeof kinds) {
  const macro = current();
  if (!macro || macro.steps.length >= 64) return;
  macro.steps.push(defaults(kind));
  openSteps.add(macro.steps[macro.steps.length - 1]);
  touch(macro, true);
  focusNext = "step:" + (macro.steps.length - 1);
  render();
  [...root.querySelectorAll<HTMLElement>(".step")].at(-1)?.scrollIntoView({ block: "nearest" });
}
/** Remove a step at once. It can be put back for as long as Hubble's toast offers Undo. */
function removeStep(macro: Macro, step: Step) {
  const index = macro.steps.indexOf(step);
  if (index < 0) return;
  macro.steps.splice(index, 1);
  touch(macro, true);
  focusNext = macro.steps.length ? "step:" + Math.min(index, macro.steps.length - 1) : "add-step";
  render();
  void showToast({
    kind: "success",
    title: "Step " + (index + 1) + " removed",
    message: kinds[step.kind],
    undo: () => {
      // Another window may have changed the macro since; the step goes back into what is here now.
      const now = macros.find((m) => m.id === macro.id);
      if (!now || now.steps.includes(step) || now.steps.length >= 64) return;
      macro = now;
      macro.steps.splice(Math.min(index, macro.steps.length), 0, step);
      touch(macro, true);
      if (currentId !== macro.id || tab !== "macros") return;
      focusNext = "step:" + macro.steps.indexOf(step);
      render();
    },
  }).catch(() => undefined);
}
function moveStep(from: number, to: number) {
  const macro = current();
  if (!macro || from === to || to < 0 || to >= macro.steps.length) return;
  const [step] = macro.steps.splice(from, 1);
  macro.steps.splice(to, 0, step);
  touch(macro, true);
  render();
}
/** How the last run left this step: done, failed (with why), or paused. */
function mark(index: number): { state: "" | "done" | "failed" | "paused"; text: string } {
  if (marksEdited || last.macroId !== currentId || !["error", "waiting", "done"].includes(last.status)) return { state: "", text: "" };
  if (index < (last.completed ?? 0)) return { state: last.status === "done" ? "" : "done", text: "" };
  if (index !== (last.completed ?? 0)) return { state: "", text: "" };
  const text = String(last.message ?? "").replace(/^Step \d+( of \d+)? · /, "");
  return last.status === "error" ? { state: "failed", text } : last.status === "waiting" ? { state: "paused", text } : { state: "", text: "" };
}
function summary(step: Step, index: number) {
  const run = mark(index);
  if (run.state === "failed" || run.state === "paused") return { text: run.text, state: run.state };
  const missing = stepProblem(step);
  if (missing) return { text: missing, state: "missing" };
  const science = step.kind === "settings" ? scienceFor(step) : "";
  const blocked = science ? blockedSettings(step, science) : [];
  if (blocked.length) return { text: blocked[0] + " can’t be set with " + scienceName(science) + " color science", state: "missing" };
  return { text: describeStep(step, usableNames()), state: run.state };
}
/** A step row's state from the last run, in its colour and in words. */
function paintStep(row: HTMLElement, s: { text: string; state: string }) {
  row.dataset.state = s.state;
  const text = row.querySelector<HTMLElement>(".sum")!;
  if (text.textContent !== s.text) text.textContent = s.text;
  text.title = s.text;
  const words = s.state === "done" ? "Done in the last run" : s.state === "failed" ? "Stopped here in the last run" : s.state === "paused" ? "Paused here" : "";
  row.querySelector<HTMLElement>(".n")!.title = words;
  row.querySelector<HTMLElement>(".row .spoken")!.textContent = words ? words + ". " : "";
}
function refreshRows() {
  const macro = current();
  root.querySelectorAll<HTMLElement>(".step").forEach((row, i) => {
    const step = macro?.steps[i];
    if (step) paintStep(row, summary(step, i));
  });
  const count = root.querySelector<HTMLElement>(".m[aria-current] small");
  if (count && macro) count.textContent = macro.steps.length + (macro.steps.length === 1 ? " step" : " steps");
}
const usableNames = () => (layerNames.length && layerNames.length === context.clipLayers ? layerNames : []);

// -------- node steps

function reachable(row: Record<string, any>) {
  return row.level === "clip" || row.level === "timeline" || ((row.level === "pre" || row.level === "post") && !row.group);
}
function rowPlace(row: Record<string, any>) {
  if ((row.level === "pre" || row.level === "post") && !row.group)
    return levels[row.level as "pre"] + (context.group ? " · " + context.group : "");
  return layerLabel(row as Step, usableNames());
}
function nodePicker(step: Step) {
  return picker(
    "Node",
    "node",
    resolveChoices(
      "nodes",
      () => ({ ...step, level: step.level === "auto" ? "" : step.level }),
      (r) => ({ value: "row:" + JSON.stringify([r.node, r.index, r.level, r.group ?? "", r.layer ?? 1]), label: r.node, group: rowPlace(r) }),
      (q) => ({ value: "text:" + q, label: "Use “" + q + "”" }),
      { allGroups: true, inline: true },
    ),
    () => ({ value: step.node ? "current" : "", valueLabel: step.node || "Choose a node" }),
    (value) =>
      edit(
        step,
        () => {
          if (value.startsWith("text:")) {
            step.node = value.slice(5);
            step.index = 0;
            return;
          }
          const [node, index, level, group, layer] = JSON.parse(value.slice(4));
          step.node = node;
          step.index = index;
          // On Auto the layer is found again on every run. A node in another group needs that group named.
          if (step.level !== "auto" || !reachable({ level, group })) Object.assign(step, { level, group, layer: level === "clip" ? layer : 1 });
        },
        true,
      ),
  );
}
function layerControl(step: Step) {
  const count = Math.max(1, context.clipLayers, step.level === "clip" ? Number(step.layer) : 1);
  const names = usableNames();
  const options: [string, string][] = [
    ...(needsLayer(step.kind) ? [] : ([["auto", "Auto"]] as [string, string][])),
    ["pre", levels.pre],
    ...Array.from({ length: count }, (_, i): [string, string] => ["clip:" + (i + 1), count === 1 && !names.length ? "Clip" : "Clip · " + (names[i] || "Layer " + (i + 1))]),
    ["post", levels.post],
    ["timeline", levels.timeline],
  ];
  return segmented("Node layer", options, () => (step.level === "clip" ? "clip:" + step.layer : String(step.level)), (value) =>
    edit(
      step,
      () => {
        const [level, layer] = value.split(":");
        Object.assign(step, { level, layer: layer ? Number(layer) : 1, index: 0 });
        if (level !== "pre" && level !== "post") step.group = "";
      },
      true,
    ),
  );
}
function groupPicker(step: Step, name: string) {
  return picker(
    name,
    "group",
    resolveChoices(
      "groups",
      () => ({ ...step, level: "" }),
      (r) => (r.group ? { value: "g:" + r.group, label: r.group, ...(r.detail ? { group: "This clip’s group" } : {}) } : null),
      (q) => ({ value: "g:" + q, label: "Use “" + q + "”" }),
      { inline: true },
    ),
    () => ({ value: step.group ? "g:" + step.group : "", valueLabel: step.group || "Choose a group" }),
    (value) => edit(step, () => (step.group = value.slice(2))),
  );
}
function followingGroupPicker(step: Step) {
  const search = resolveChoices(
    "groups",
    () => ({ ...step, level: "" }),
    (r) => ({ value: "g:" + r.group, label: r.group }),
    (q) => ({ value: "g:" + q, label: "Use “" + q + "”" }),
    { inline: true },
  );
  return picker(
    "Group",
    "group",
    async (query) => [
      ...(("this clip’s group".includes(query.trim().toLowerCase()) ? [{ value: "g:", label: "This clip’s group" }] : []) as ChoicePickerChoice[]),
      // With Resolve away the one choice that needs no name is still offered.
      ...(await search(query).catch(() => [])),
    ],
    () => ({ value: "g:" + step.group, valueLabel: step.group || "This clip’s group" }),
    (value) => edit(step, () => Object.assign(step, { group: value.slice(2), index: 0 })),
  );
}
/** Under Node layer: where Auto finds the node right now. Its height never changes. */
function layerHint(step: Step) {
  const hint = el("p", "hint");
  hint.setAttribute("role", "status");
  const say = (text: string, state = "") => {
    hint.replaceChildren(...(state === "ok" ? [icon("check")] : []), text);
    hint.dataset.state = state;
  };
  if (step.level !== "auto") {
    say(
      step.level === "timeline"
        ? "Changes the whole timeline."
        : step.level === "clip"
          ? "Changes the clip at the playhead. Resolve doesn’t need to be showing this layer."
          : "Changes every clip in the group.",
    );
    return hint;
  }
  if (!step.node) {
    say("Hubble finds which layer the node is on each time the macro runs.");
    return hint;
  }
  // What Resolve last said about this node on this clip is shown at once, and asked again only when
  // the answer has had time to change, so a redraw of the page neither blanks the line nor repeats it.
  const name = String(step.node);
  const key = [name, context.state, context.project, context.timeline, context.clip, context.clipLayers, context.group, usableNames().join("/")].join("\n");
  const seen = hintSeen.get(step);
  if (seen) say(seen.text, seen.state);
  else say("Looking in Resolve");
  if (seen && seen.key === key && Date.now() - seen.at < 3000) return hint;
  const signal = controls.signal;
  const tell = (text: string, state = "") => {
    if (step.node !== name) return;
    hintSeen.set(step, { key, text, state, at: Date.now() });
    if (!signal.aborted && (hint.textContent !== text || hint.dataset.state !== state)) say(text, state);
  };
  void call("discover", { what: "nodes", search: name, step: { ...step, level: "" }, allGroups: true, inline: true } as ModuleFrontendValue)
    .then((data) => {
      const found: Record<string, any>[] = [];
      const places = new Set<string>();
      for (const r of object(data).rows as Record<string, any>[]) {
        const place = r.level + ":" + (r.layer ?? "");
        if (r.node !== name || !reachable(r) || places.has(place)) continue;
        places.add(place);
        found.push(r);
      }
      if (found.length === 1)
        tell("Found on " + rowPlace(found[0]) + ", node " + String(found[0].index).padStart(2, "0") + ", for the clip at the playhead.", "ok");
      else if (found.length)
        tell("“" + name + "” is on " + found.map(rowPlace).join(" and ") + ". Choose its node layer above, or the macro will stop here.", "warn");
      else tell("No node named “" + name + "” on this clip. The macro looks again on the clip it runs on.", "warn");
    })
    .catch(() => tell("Resolve isn’t connected. Hubble finds the layer when the macro runs."));
  return hint;
}
const hintSeen = new WeakMap<Step, { key: string; text: string; state: string; at: number }>();
const NO_LUT = "\u0000no-lut";
const NO_LUT_LABEL = "None · remove the LUT";
function lutPicker(step: Step) {
  const luts = resolveChoices(
    "luts",
    () => ({}),
    (r) => ({ value: r.lut, label: String(r.label).split("/").pop()!, ...(String(r.label).includes("/") ? { group: String(r.label).split("/").slice(0, -1).join(" / ") } : {}) }),
    (q) => ({ value: q, label: "Use the path “" + q + "”" }),
  );
  // Only Apply LUT to node can take a LUT off; Add node with LUT always adds one.
  const canRemove = step.kind === "lut";
  return picker(
    "LUT",
    "lut",
    !canRemove
      ? luts
      : async (query: string) => {
          const none = { value: NO_LUT, label: NO_LUT_LABEL };
          const q = query.trim().toLowerCase();
          const offered = !q || "none remove the lut no lut".includes(q);
          let rows: ChoicePickerChoice[] = [];
          try {
            rows = await luts(query);
          } catch (e) {
            // With Resolve away, None still works: it needs no LUT list.
            if (!offered) throw e;
          }
          return offered ? [none, ...rows] : rows;
        },
    () =>
      canRemove && step.removeLut
        ? { value: NO_LUT, valueLabel: NO_LUT_LABEL }
        : { value: String(step.lut), valueLabel: step.lut ? String(step.lut).split("/").pop() : "Choose a LUT" },
    (value) =>
      edit(
        step,
        () => {
          if (canRemove) step.removeLut = value === NO_LUT;
          step.lut = value === NO_LUT ? "" : value;
        }),
  );
}
function stillPicker(step: Step) {
  return picker(
    "Still",
    "still",
    resolveChoices(
      "stills",
      () => ({}),
      (r) => ({ value: JSON.stringify([r.still, r.family, r.album]), label: r.still, group: r.family + " · " + r.album }),
      () => null,
    ),
    () => ({ value: step.still ? "current" : "", valueLabel: step.still ? step.still + (step.album ? "  ·  " + step.album : "") : "Choose a still" }),
    (value) =>
      edit(
        step,
        () => {
          const [still, family, album] = JSON.parse(value);
          Object.assign(step, { still, family, album });
        }),
  );
}
function nodeFields(step: Step, body: HTMLElement) {
  const places = () => {
    body.append(field("Node layer", layerControl(step), "wide"));
    if (step.level === "pre" || step.level === "post") body.append(field("Group", followingGroupPicker(step)));
    body.append(layerHint(step));
  };
  if (step.kind === "switch") {
    body.append(
      field("Node", nodePicker(step)),
      field(
        "Set it to",
        segmented("Set it to", [["on", "On"], ["off", "Off"], ["toggle", "Toggle"]], () => String(step.mode), (v) => edit(step, () => (step.mode = v))),
      ),
    );
    places();
  } else if (step.kind === "lut") {
    body.append(
      field("Node", nodePicker(step)),
      field("LUT", lutPicker(step)),
      field(
        "Node on or off",
        segmented("Node on or off", [["keep", "Leave it as it is"], ["on", "Turn it on"]], () => (step.nodeOn ? "on" : "keep"), (v) => edit(step, () => (step.nodeOn = v === "on"))),
      ),
    );
    places();
  } else if (step.kind === "addLut") {
    body.append(
      field("Node name", textBox(String(step.node), "Name for the node", (v) => edit(step, () => Object.assign(step, { node: v, index: 0 })), "node")),
      field("LUT", lutPicker(step)),
    );
    places();
    body.append(
      field(
        "If the node isn’t there yet",
        segmented("If the node isn’t there yet", [["auto", "Add it for me"], ["guided", "Pause so I can add it"]], () => String(step.uiMode), (v) => edit(step, () => (step.uiMode = v))),
        "wide",
      ),
    );
  } else if (step.kind === "stillNode") {
    body.append(
      field("Still", stillPicker(step)),
      field("Node to copy from the still", textBox(String(step.sourceNode), "Node number or name", (v) => edit(step, () => (step.sourceNode = v)), "sourceNode")),
      field("Copy onto node", nodePicker(step)),
      field(
        "Copying",
        segmented("Copying", [["auto", "Do it for me"], ["guided", "Pause so I can do it"]], () => String(step.uiMode), (v) => edit(step, () => (step.uiMode = v))),
      ),
    );
    places();
  } else {
    body.append(
      field("Still", stillPicker(step)),
      field(
        "Keyframes",
        segmented("Keyframes", [["0", "None"], ["1", "By source timecode"], ["2", "By start frame"]], () => String(step.keyframes), (v) => edit(step, () => (step.keyframes = Number(v)))),
      ),
    );
    places();
    body.append(el("p", "hint", "Replaces every node on that layer with the still’s grade."));
  }
}
function groupFields(step: Step, body: HTMLElement) {
  body.append(
    field(
      "Clips",
      segmented(
        "Clips",
        [["current", "Playhead clip"], ["selected", "Selected clips"], ["name", "By clip name"], ["track", "A video track"]],
        () => String(step.clips),
        (v) => edit(step, () => (step.clips = v), true),
      ),
      "wide",
    ),
  );
  if (step.clips === "name") body.append(field("Clip name", textBox(String(step.clipName), "Exact clip name", (v) => edit(step, () => (step.clipName = v)), "clipName")));
  if (step.clips === "track")
    body.append(field("Video track", textBox(String(step.track), "1", (v) => edit(step, () => (step.track = Math.max(1, Math.round(Number(v)) || 1))), "track", "number")));
  body.append(field("Put them in group", groupPicker(step, "Put them in group")));
  const box = el("input");
  box.type = "checkbox";
  box.checked = step.create === true;
  box.dataset.focusKey = "create";
  box.onchange = () => edit(step, () => (step.create = box.checked));
  body.append(el("label", "check wide", box, "Create the group if it isn’t there"));
}

// -------- Change settings

const KEEP: ChoicePickerChoice = { value: "keep", label: "Don’t change" };
// The color science Resolve has now for each thing a step can change. It decides which settings Resolve takes.
const scienceNow = new Map<string, string>();
const scienceAsked = new Map<string, number>();
const scienceKey = (step: Step) => step.scope + "\n" + (step.scope === "timeline" ? step.timelineName : "");
/** The color science this step's settings will meet: its own if it sets one, else what Resolve has. */
function scienceFor(step: Step) {
  if (step.science) return String(step.science);
  return context.state === "online" ? scienceNow.get(scienceKey(step)) ?? "" : "";
}
function askScience(step: Step) {
  const key = scienceKey(step);
  if (context.state !== "online" || Date.now() - (scienceAsked.get(key) ?? 0) < 3000) return;
  scienceAsked.set(key, Date.now());
  void call("discover", { what: "settingsNow", step: { scope: step.scope, timelineName: step.timelineName } })
    .then((data) => {
      const science = String(object(object(data).extras).colorScienceMode ?? "");
      if (scienceNow.get(key) === science) return;
      scienceNow.set(key, science);
      const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.type !== "checkbox";
      const busy = Boolean(document.querySelector(".menu, .details, [data-hubble-cell-editor], [role=alertdialog]"));
      // Only the open steps this answer is about are drawn again; the rest of the page stays as it is.
      if (tab === "macros" && !typing && !busy)
        for (const open of current()?.steps ?? []) if (openSteps.has(open) && open.kind === "settings" && scienceKey(open) === key) redrawStep(open);
      refreshRows();
    })
    .catch(() => scienceNow.delete(key));
}
const scienceName = (science: string) => scienceNames[science] ?? science;
function settingRow(name: string, control: HTMLElement, remove?: () => void, off = false, note = "") {
  const row = el("div", "set-row" + (off ? " off" : "") + (note ? " blocked" : ""), el("span", "set-name", name), control);
  if (note) control.append(el("span", "set-note", note));
  row.append(remove ? iconButton("x", "Remove " + name, remove) : el("span"));
  return row;
}
function profileRow(step: Step, slot: ColorSlot) {
  const key = slot + "Profile";
  const name = slot === "timeline" ? "Timeline color space" : "Output color space";
  const value = String(step[key] || "");
  const science = scienceFor(step);
  const blocked = !settingAllowed(slot === "timeline" ? "colorSpaceTimeline" : "colorSpaceOutput", science);
  // Under a color science that doesn't take it, the only choice is to leave it alone.
  const choices: ChoicePickerChoice[] = blocked ? [KEEP] : [KEEP, ...Object.keys(colorProfiles).map((v) => ({ value: v, label: profileLabel({ ...step, [key]: v }, slot) }))];
  if (value && value !== "custom" && !choices.some((c) => c.value === value)) choices.push({ value, label: profileLabel(step, slot) });
  if (!blocked || value === "custom") choices.push({ value: "custom", label: "Custom" });
  const cell = el(
    "div",
    "set-value",
    picker(name, key, choices, () => ({ value: value || "keep" }), (v) =>
      edit(
        step,
        () => {
          const [gamut, gamma] = colorProfiles[value] ?? ["", ""];
          delete step[slot + "Gamut"];
          delete step[slot + "Gamma"];
          if (v === "custom") Object.assign(step, { [slot + "Gamut"]: gamut, [slot + "Gamma"]: gamma });
          step[key] = v === "keep" ? "" : v;
        },
        true,
      ),
    ),
  );
  if (value === "custom")
    cell.append(
      textBox(String(step[slot + "Gamut"] ?? ""), "Color space", (v) => edit(step, () => (step[slot + "Gamut"] = v)), slot + "Gamut"),
      textBox(String(step[slot + "Gamma"] ?? ""), "Gamma", (v) => edit(step, () => (step[slot + "Gamma"] = v)), slot + "Gamma"),
    );
  return settingRow(name, cell, undefined, !value, blocked ? (value ? "Not accepted with " : "Not used with ") + scienceName(science) : "");
}
function settingsFields(step: Step, body: HTMLElement) {
  const scope = step.scope === "project" ? "project" : step.timelineName || pickingTimeline.has(step) ? "named" : "active";
  const top = el("div", "set-top wide");
  top.append(
    field(
      "Change",
      segmented("Change", [["active", "Active timeline"], ["named", "Named timeline"], ["project", "Project"]], () => scope, (v) =>
        edit(
          step,
          () => {
            pickingTimeline.delete(step);
            if (v === "named") pickingTimeline.add(step);
            step.timelineName = v === "named" ? step.timelineName : "";
            step.scope = v === "project" ? "project" : "timeline";
            if (v === "project") {
              step.inherit = false;
              step.extras = (step.extras as Extra[]).filter((e) => colorSettings[e.key].scopes.includes("project"));
            }
          },
          true,
        ),
      ),
    ),
  );
  if (scope === "named")
    top.append(
      field(
        "Timeline",
        picker(
          "Timeline",
          "timelineName",
          resolveChoices("timelines", () => ({}), (r) => ({ value: r.timelineName, label: r.timelineName }), (q) => ({ value: q, label: "Use “" + q + "”" })),
          () => ({ value: String(step.timelineName), valueLabel: step.timelineName || "Choose a timeline" }),
          (v) => edit(step, () => (step.timelineName = v), true),
        ),
      ),
    );
  const actions = el("div", "set-actions");
  top.append(actions);
  body.append(top);
  if (step.inherit) {
    {
      const back = button("Change settings instead", () => edit(step, () => (step.inherit = false), true));
      back.dataset.focusKey = "inherit";
      actions.append(back);
    }
    body.append(el("p", "hint wide", "The timeline goes back to using the project’s settings, and its own settings are dropped."));
    return;
  }
  const read = button(
    "Read from Resolve",
    () => {
      // One read at a time: a second press while Resolve is answering would apply it twice.
      if (reading.has(step)) return;
      reading.add(step);
      setBusy(read, true, "Read from Resolve", "Reading");
      void call("discover", { what: "settingsNow", step: { scope: step.scope, timelineName: step.timelineName } })
        .then((data) => {
          const now = object(data);
          reading.delete(step);
          // Focus stays on the button if it is still there; it is not taken from wherever it has gone since.
          if (document.activeElement === readButtons.get(step)) focusNext = "read-settings";
          edit(
            step,
            () => {
              if (now.width && now.height) Object.assign(step, { width: now.width, height: now.height });
              for (const slot of colorSlots) {
                const profile = object(now[slot]);
                if (!profile.value) continue;
                delete step[slot + "Gamut"];
                delete step[slot + "Gamma"];
                step[slot + "Profile"] = profile.value;
                if (profile.value === "custom") Object.assign(step, { [slot + "Gamut"]: profile.gamut, [slot + "Gamma"]: profile.gamma });
              }
              const values = object(now.extras);
              if (colorSettings.colorScienceMode.values.includes(values.colorScienceMode)) step.science = values.colorScienceMode;
              for (const extra of step.extras as Extra[]) if (values[extra.key]) extra.value = values[extra.key];
            },
            true,
          );
          toast("Settings read from Resolve", "Every row now shows what Resolve has.", "success");
        })
        .catch((e) => toast("Couldn’t read from Resolve", err(e)))
        .finally(() => {
          reading.delete(step);
          // The step may have been drawn again since the press: the button on screen is the one to change.
          const shown = readButtons.get(step);
          if (shown) setBusy(shown, false, "Read from Resolve", "Reading");
        });
    },
    "other",
    "",
    "Reading",
  );
  read.dataset.focusKey = "read-settings";
  readButtons.set(step, read);
  if (reading.has(step)) setBusy(read, true, "Read from Resolve", "Reading");
  actions.append(read);
  if (step.scope === "timeline") {
    const inherit = button("Back to project settings", () => edit(step, () => (step.inherit = true), true));
    inherit.dataset.focusKey = "inherit";
    actions.append(inherit);
  }

  const table = el("div", "set wide");
  const size = step.width ? step.width + "×" + step.height : "";
  const custom = Boolean(size) && !resolutions[size];
  const sizeCell = el(
    "div",
    "set-value",
    picker(
      "Resolution",
      "resolution",
      [KEEP, ...Object.entries(resolutions).map(([k, v]) => ({ value: k, label: v + " · " + k.replace("×", " × ") })), { value: "custom", label: "Custom" }],
      () => ({ value: (custom || sizeCustom.has(step)) && step.width ? "custom" : size || "keep" }),
      (v) =>
        edit(
          step,
          () => {
            const [w, h] = v === "keep" ? [0, 0] : v === "custom" ? [step.width || 1920, step.height || 1080] : v.split("×").map(Number);
            Object.assign(step, { width: w, height: h });
            if (v === "custom") sizeCustom.add(step);
            else sizeCustom.delete(step);
          },
          true,
        ),
    ),
  );
  if ((custom || sizeCustom.has(step)) && step.width) {
    sizeCustom.add(step);
    sizeCell.append(
      textBox(String(step.width), "Width", (v) => edit(step, () => (step.width = Math.max(1, Math.round(Number(v)) || 1))), "width", "number"),
      el("span", "times", "×"),
      textBox(String(step.height), "Height", (v) => edit(step, () => (step.height = Math.max(1, Math.round(Number(v)) || 1))), "height", "number"),
    );
  } else sizeCustom.delete(step);
  table.append(el("h5", "", "Format"), settingRow("Resolution", sizeCell, undefined, !step.width));
  table.append(
    el("h5", "", "Color"),
    settingRow(
      "Color science",
      el(
        "div",
        "set-value",
        picker(
          "Color science",
          "science",
          [KEEP, ...colorSettings.colorScienceMode.values.map((v) => ({ value: v, label: scienceNames[v] ?? v }))],
          () => ({ value: step.science || "keep" }),
          (v) => edit(step, () => (step.science = v === "keep" ? "" : v), true),
        ),
      ),
      undefined,
      !step.science,
    ),
    profileRow(step, "timeline"),
    profileRow(step, "output"),
  );
  const extras = step.extras as Extra[];
  const science = scienceFor(step);
  if (!step.science) askScience(step);
  if (extras.length) table.append(el("h5", "", "More"));
  extras.forEach((extra, i) => {
    const spec = colorSettings[extra.key];
    const control = spec.values.length
      ? picker(
          spec.label,
          "extra:" + extra.key,
          [...new Set([...spec.values, extra.value])].map((v) => ({ value: v, label: settingValueLabel(extra.key, v) })),
          () => ({ value: extra.value }),
          (v) => edit(step, () => (extra.value = v)),
        )
      : textBox(extra.value, "Value as Resolve shows it", (v) => edit(step, () => (extra.value = v)), "extra:" + extra.key);
    table.append(
      settingRow(spec.label, el("div", "set-value", control), () => ((focusNext = "add-setting"), edit(step, () => extras.splice(i, 1), true)), false, settingAllowed(extra.key, science) ? "" : "Not accepted with " + scienceName(science)),
    );
  });
  body.append(table);
  const fixed = /^(colorScienceMode|colorSpace(Timeline|Output)(Gamma)?)$/;
  const fits = Object.entries(colorSettings).filter(([key, spec]) => spec.scopes.includes(String(step.scope)) && !fixed.test(key) && !extras.some((e) => e.key === key));
  // Only settings Resolve takes under this color science are offered.
  const open = fits.filter(([key]) => settingAllowed(key, science)).map(([key, spec]) => ({ value: key, label: spec.label, group: settingGroup(key) }));
  const hidden = fits.length - open.length;
  const order = ["Color management", "Tone and gamut mapping", "HDR", "ACES", "Other"];
  open.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  const add = picker("Add setting", "add-setting", open, () => ({ value: "", valueLabel: "Add setting" }), (key) =>
    edit(step, () => extras.push({ key, value: colorSettings[key].values[0] ?? "" }), true),
  );
  add.classList.add("add-setting");
  const addLine = el("div", "wide add-line", add);
  if (hidden)
    addLine.append(
      el("span", "set-hidden", hidden + (hidden === 1 ? " setting isn’t" : " settings aren’t") + " offered: Resolve doesn’t accept " + (hidden === 1 ? "it" : "them") + " with " + scienceName(science) + " color science."),
    );
  body.append(addLine);
}
const sizeCustom = new WeakSet<Step>();
const reading = new WeakSet<Step>(); // steps whose Read from Resolve is waiting on Resolve
const readButtons = new WeakMap<Step, HTMLElement>(); // each step's Read from Resolve button, as last drawn

// ---------------------------------------------------------------- drawing

function stepRow(macro: Macro, index: number) {
  const step = editable(macro, index);
  const s = summary(step, index);
  const open = openSteps.has(step);
  const row = el("div", "step" + (open ? " open" : ""));
  const grip = el("span", "grip", icon("grip"));
  grip.title = "Drag to reorder, or press Option-Up or Option-Down on the step";
  const head = el("button", "row");
  head.type = "button";
  head.dataset.focusKey = "step:" + index;
  head.setAttribute("aria-expanded", String(open));
  head.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
  head.append(el("span", "n", String(index + 1)), spoken(), el("b", "", kinds[step.kind]), el("span", "sum"));
  head.onclick = () => {
    if (open) openSteps.delete(step);
    else openSteps.add(step);
    focusNext = "step:" + index;
    redrawStep(step);
  };
  head.onkeydown = (e) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const to = index + (e.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= macro.steps.length) return;
    focusNext = "step:" + to;
    moveStep(index, to);
  };
  const tools = el(
    "span",
    "tools",
    iconButton("copy", "Duplicate step", () => {
      if (macro.steps.length >= 64) return;
      const copy = structuredClone(step);
      macro.steps.splice(index + 1, 0, copy);
      openSteps.add(copy);
      touch(macro, true);
      focusNext = "step:" + (index + 1);
      render();
    }),
    iconButton("trash", "Remove step", () => removeStep(macro, step), "danger"),
  );
  // The chevron is part of the row's picture; a click on it opens the step as the row does.
  const chevron = icon(open ? "down" : "right");
  chevron.classList.add("chev");
  chevron.onclick = () => head.click();
  const top = el("div", "row-line", grip, head, tools, chevron);
  row.append(top);
  paintStep(row, s);
  grip.onpointerdown = (e) => startDrag(e, row, index);
  if (open) {
    // The step's controls are its own to take down: they go with this row, or with the whole editor.
    const all = controls;
    const own = new AbortController();
    all.signal.addEventListener("abort", () => own.abort(), { once: true, signal: own.signal });
    rowControls.set(row, own);
    controls = own;
    try {
      const body = el("div", "fields");
      if (step.kind === "settings") settingsFields(step, body);
      else if (step.kind === "group") groupFields(step, body);
      else nodeFields(step, body);
      row.append(body);
    } finally {
      controls = all;
    }
  }
  return row;
}
/** Drag a step by its grip. A line shows where it will land; nothing moves until release. */
function startDrag(down: PointerEvent, row: HTMLElement, from: number) {
  if (down.button !== 0) return;
  down.preventDefault();
  const list = row.parentElement!;
  const rows = [...list.querySelectorAll<HTMLElement>(":scope > .step")];
  const line = el("div", "drop-line");
  let to = from;
  const move = (e: PointerEvent) => {
    const box = list.getBoundingClientRect();
    let slot = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        slot = i;
        break;
      }
    }
    to = slot > from ? slot - 1 : slot;
    const edge = slot < rows.length ? rows[slot].getBoundingClientRect().top : rows[rows.length - 1].getBoundingClientRect().bottom;
    line.style.top = edge - box.top - 1 + "px";
    if (!line.isConnected) list.append(line);
    row.classList.add("dragging");
  };
  const up = () => {
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    line.remove();
    row.classList.remove("dragging");
    moveStep(from, to);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);
}
function editor() {
  const macro = current();
  const col = el("div", "col");
  if (!macro) {
    col.append(
      el(
        "div",
        "empty",
        el("h2", "", "No macros yet"),
        el("p", "", "A macro is a list of steps Resolve does in order when you press its button."),
        button("Add macro", addMacro, "other", "plus"),
      ),
    );
    return col;
  }
  const name = el("input", "name");
  name.id = "macro-name";
  name.type = "text";
  name.maxLength = 100;
  name.value = macro.name;
  name.spellcheck = false;
  name.dataset.focusKey = "macro-name";
  name.setAttribute("aria-label", "Macro name");
  // The name field is as wide as its text, so Saved sits right after it.
  const ruler = el("span", "name ruler");
  const fit = () => {
    ruler.textContent = name.value || " ";
    name.style.width = Math.ceil(ruler.getBoundingClientRect().width) + 2 + "px";
  };
  queueMicrotask(fit);
  name.oninput = () => {
    fit();
    const text = name.value.trim();
    if (!text) return;
    macro.name = text;
    const item = root.querySelector<HTMLElement>(".m[aria-current] .m-name");
    if (item) item.textContent = text;
    touch(macro);
  };
  name.onblur = () => {
    name.value = macro.name;
    fit();
  };
  name.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === "Escape") name.blur();
  };
  const mark = el("span", "saved", icon("check"), "Saved");
  mark.id = "saved";
  const more = iconButton("more", "More for this macro", () =>
    openMenu(more, [
      {
        items: [
          { label: "Rename", glyph: "pencil", run: () => (name.focus(), name.select()) },
          { label: "Duplicate", glyph: "copy", run: () => duplicateMacro(macro) },
        ],
      },
      {
        items: [
          { label: "Expand all steps", glyph: "down", run: () => (macro.steps.forEach((step) => openSteps.add(step)), render()) },
          { label: "Collapse all steps", glyph: "right", run: () => (macro.steps.forEach((step) => openSteps.delete(step)), render()) },
        ],
      },
      { items: [{ label: "Remove", glyph: "trash", danger: true, run: () => void removeMacro(macro) }] },
    ]),
  );
  more.dataset.focusKey = "macro-more";
  more.setAttribute("aria-haspopup", "menu");
  const run = button("Run", () => void runMacro(), "other", "play");
  run.id = "run";
  run.dataset.focusKey = "run";
  showRunBusy(run);
  col.append(el("div", "title", name, ruler, mark, el("span", "grow"), more, run));
  if (macro.steps.length) {
    const steps = el("div", "steps");
    macro.steps.forEach((_, i) => steps.append(stepRow(macro, i)));
    col.append(steps);
  } else col.append(el("p", "none", "No steps yet. Add the first thing Resolve should do."));
  const add = button("Add step", () =>
    openMenu(
      add,
      stepMenu.map((group) => ({
        title: group.group,
        items: group.kinds.map((kind) => ({ label: kinds[kind], glyph: group.group === "Nodes" ? "node" : group.group === "Stills" ? "still" : group.group === "Clips" ? "clips" : "screen", run: () => addStep(kind) })),
      })),
    ),
  "other", "plus");
  add.id = "add-step";
  add.dataset.focusKey = "add-step";
  add.setAttribute("aria-haspopup", "menu");
  setDisabled(add, macro.steps.length >= 64 ? "A macro holds up to 64 steps" : "");
  col.append(el("div", "add", add));
  return col;
}
const dotStates: Record<string, [string, string]> = {
  done: ["ok", "Last run finished"],
  error: ["bad", "Last run stopped"],
  waiting: ["paused", "Paused"],
  running: ["running", "Running"],
};
/** A macro's dot in the list: how its last run went, in a colour, a tooltip and words for a screen reader. */
function paintDot(b: HTMLElement, id: string) {
  const [state, words] = (last.macroId === id ? dotStates[last.status] : undefined) ?? ["", ""];
  const dot = b.querySelector<HTMLElement>(".dot")!;
  dot.dataset.state = state;
  dot.title = words;
  const said = b.querySelector<HTMLElement>(".spoken")!;
  if (said.textContent !== (words ? ". " + words : "")) said.textContent = words ? ". " + words : "";
}
const railRows = new Map<string, HTMLButtonElement>();
/** The list of macros. A macro keeps its row from one drawing to the next, so focus and hover stay on it. */
function rail(list: HTMLElement) {
  const shown = macros.filter((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const rows = shown.map((m) => {
    let b = railRows.get(m.id);
    if (!b) {
      b = el("button", "m", el("span", "dot"), el("span", "m-name"), el("small"), spoken());
      b.type = "button";
      b.dataset.focusKey = "macro:" + m.id;
      b.onclick = () => {
        if (m.id === currentId) return;
        select(m.id);
        render();
      };
      railRows.set(m.id, b);
    }
    const name = b.querySelector<HTMLElement>(".m-name")!;
    if (name.textContent !== m.name) name.textContent = m.name;
    const count = m.steps.length + (m.steps.length === 1 ? " step" : " steps");
    const small = b.querySelector<HTMLElement>("small")!;
    if (small.textContent !== count) small.textContent = count;
    if (m.id === currentId) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
    paintDot(b, m.id);
    return b;
  });
  for (const id of [...railRows.keys()]) if (!macros.some((m) => m.id === id)) railRows.delete(id);
  const next: HTMLElement[] = rows.length ? rows : [el("p", "none", macros.length ? "No macros match your search" : "No macros yet")];
  const now = [...list.children];
  // Rows are only moved when the list itself changed: taking one out and putting it back drops its focus.
  if (now.length !== next.length || next.some((row, i) => row !== now[i] && (rows.length || row.textContent !== now[i].textContent))) list.replaceChildren(...next);
}
function contextPill() {
  const pill = root.querySelector<HTMLElement>("#context");
  if (!pill) return;
  const text =
    context.state === "online"
      ? [context.project, context.timeline || "No timeline", context.clip || "No clip at the playhead"].join(" · ")
      : context.state === "checking"
        ? "Looking for Resolve"
        : "Resolve isn’t connected";
  pill.dataset.state = context.state;
  // Read again every few seconds: written only when it changed, so a highlight on it stays.
  if (pill.lastChild!.textContent !== text) pill.lastChild!.textContent = text;
  pill.title = context.state === "offline" ? context.message : text;
}
type Foot = { line: HTMLElement; go: HTMLButtonElement; cancel: HTMLButtonElement; details: HTMLButtonElement };
let foot: Foot | null = null;
/** The bottom line. Its buttons are made once and stay, so a run's news never takes the focus off one. */
function footer() {
  const bar = root.querySelector<HTMLElement>("footer");
  if (!bar) return;
  if (!foot) {
    const line = el("span", "run-line");
    line.setAttribute("role", "status");
    // A run that is waiting on you can be continued or cancelled right here, in one press.
    const go = button("Continue", () => void resume(), "other");
    go.id = "continue-run";
    const cancel = button("Cancel run", () => void cancelRun());
    cancel.id = "cancel-run";
    const details = button("Details", () => toggleDetails(details));
    details.id = "details";
    details.setAttribute("aria-haspopup", "dialog");
    details.setAttribute("aria-expanded", "false");
    foot = { line, go, cancel, details };
    bar.replaceChildren(line, el("span", "run-more", go, cancel, details));
  }
  const total = last.total ?? 0;
  const at = Math.min((last.completed ?? 0) + 1, total);
  const say: Record<string, [string, string, string]> = {
    done: ["check", "ok", "ran all " + total + (total === 1 ? " step" : " steps")],
    error: ["x", "bad", total ? "stopped at step " + at + " of " + total : "didn’t run"],
    waiting: ["pause", "paused", "paused at step " + at + " of " + total],
    running: ["play", "paused", "running step " + (last.index ?? at) + " of " + total],
    cancelled: ["x", "", "cancelled after " + (last.completed ?? 0) + " of " + total + " steps"],
  };
  const tell = say[last.status];
  const time = lastAt ? " · " + lastAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  const shown = tell ? [tell[0], tell[1], last.name || "Macro", tell[2] + time].join("\n") : "";
  if (foot.line.dataset.shown !== shown || !foot.line.hasChildNodes()) {
    foot.line.dataset.shown = shown;
    if (!tell) foot.line.replaceChildren("No runs yet");
    else {
      const glyph = icon(tell[0]);
      glyph.dataset.state = tell[1];
      foot.line.replaceChildren(glyph, el("b", "", last.name || "Macro"), tell[2] + time);
    }
  }
  const held = document.activeElement;
  foot.go.hidden = last.status !== "waiting";
  foot.cancel.hidden = last.status !== "waiting" && last.status !== "running";
  setDisabled(foot.details, tell ? "" : "No runs yet");
  showRunBusy();
  // Continue and Cancel run leave when the run moves on; focus that was on one goes to Details beside it.
  if ((held === foot.go && foot.go.hidden) || (held === foot.cancel && foot.cancel.hidden)) foot.details.focus();
}
/** Run, Continue and Cancel run while one of them waits on Resolve: that one says so, the others wait. */
function showRunBusy(run = root.querySelector<HTMLButtonElement>("#run")) {
  const buttons: [HTMLButtonElement | null | undefined, typeof running, string, string][] = [
    [run, "run", "Run", "Running"],
    [foot?.go, "resume", String(last.confirmation || "Continue"), "Continuing"],
    [foot?.cancel, "cancel", "Cancel run", "Cancelling"],
  ];
  for (const [b, what, label, verb] of buttons) {
    if (!b) continue;
    // The pressed button keeps its look and the focus, and is not pressed twice (act() sees to that).
    setBusy(b, running === what, label, verb);
    setDisabled(b, running && running !== what ? "Waiting for Resolve" : "");
  }
}
let closeDetails = () => {};
function toggleDetails(anchor: HTMLElement) {
  if (document.querySelector(".details")) return closeDetails();
  const panel = el("div", "details");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Last run");
  panel.tabIndex = -1;
  panel.append(el("h3", "", last.name || "Last run"), el("p", last.status === "error" ? "bad" : "", String(last.message ?? "")));
  if (last.results?.length) {
    const list = el("ol");
    for (const result of last.results) list.append(el("li", "", String(result)));
    panel.append(el("h4", "", "Done"), list);
  }
  if (last.status === "waiting" || last.status === "running") {
    const acts = el("div", "details-acts");
    if (last.status === "waiting") acts.append(button(last.confirmation || "Continue", () => (closeDetails(), void resume()), "other"));
    acts.append(button("Cancel run", () => (closeDetails(), void cancelRun())));
    panel.append(acts);
  }
  document.body.append(panel);
  const away = (e: Event) => {
    if (!panel.contains(e.target as Node) && !anchor.contains(e.target as Node)) closeDetails();
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    closeDetails();
    anchor.focus();
  };
  closeDetails = () => {
    const inside = panel.contains(document.activeElement);
    panel.remove();
    document.removeEventListener("pointerdown", away, true);
    document.removeEventListener("keydown", keys, true);
    anchor.setAttribute("aria-expanded", "false");
    closeDetails = () => {};
    if (inside) anchor.focus();
  };
  anchor.setAttribute("aria-expanded", "true");
  document.addEventListener("pointerdown", away, true);
  document.addEventListener("keydown", keys, true);
  // Focus moves into the panel, so its text is read and Tab reaches its buttons next.
  (panel.querySelector<HTMLElement>("button") ?? panel).focus();
}
function render() {
  const active = document.activeElement;
  const forced = focusNext;
  const focusKey = focusNext || (active instanceof HTMLElement ? active.closest<HTMLElement>("[data-focus-key]")?.dataset.focusKey : undefined);
  focusNext = "";
  // Two open steps can hold the same control, so focus goes back to the one in the same step.
  const stepOf = (e: Element | null) => (e?.closest(".step") ? [...root.querySelectorAll(".step")].indexOf(e.closest(".step")!) : -1);
  const focusStep = stepOf(active);
  const scroll = root.querySelector<HTMLElement>(".main")?.scrollTop ?? 0;
  controls.abort();
  controls = new AbortController();
  closeMenu();
  const work = root.querySelector<HTMLElement>(".work")!;
  for (const b of root.querySelectorAll<HTMLElement>(".tab")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  if (tab === "stills") work.replaceChildren(stillsView());
  else {
    // The list of macros and its search field stay from one drawing to the next; only the editor is made again.
    let side = work.querySelector<HTMLElement>(":scope > .rail");
    let main = work.querySelector<HTMLElement>(":scope > .main");
    if (!side || !main) {
      const list = el("nav", "m-list");
      list.setAttribute("aria-label", "Macros");
      const search = el("input", "search");
      search.type = "search";
      search.placeholder = "Search macros";
      search.dataset.focusKey = "macro-search";
      search.setAttribute("aria-label", "Search macros");
      search.oninput = () => {
        filter = search.value;
        rail(list);
      };
      side = el("aside", "rail", el("div", "rail-head", el("b", "", "Macros"), iconButton("plus", "Add macro", addMacro)), el("label", "search-box", icon("find"), search), list);
      main = el("main", "main");
      work.replaceChildren(side, main);
    }
    const search = side.querySelector<HTMLInputElement>(".search")!;
    if (search.value !== filter) search.value = filter;
    rail(side.querySelector<HTMLElement>(".m-list")!);
    main.replaceChildren(editor());
    main.scrollTop = scroll;
  }
  showSaveState();
  footer();
  focusOwed = null;
  // Focus is put back only where the drawing took it away, or where the action says it belongs.
  if (focusKey && (forced || !document.activeElement || document.activeElement === document.body)) {
    const matches = [...root.querySelectorAll<HTMLElement>("[data-focus-key]")].filter((e) => e.dataset.focusKey === focusKey);
    const target = matches.find((e) => stepOf(e) === focusStep) ?? matches[0];
    if (target && !focusIn(target)) focusOwed = target;
  }
}

// ---------------------------------------------------------------- stills

let stillsAlbum: Record<string, any> | null = null;
function stillsView() {
  const albums = el("div", "st-list");
  const stills = el("div", "st-list");
  const note = el("p", "none", "Choose an album to see its stills.");
  const signal = controls.signal;
  const showStills = (album: Record<string, any>) => {
    stillsAlbum = album;
    for (const b of albums.querySelectorAll("button")) b.setAttribute("aria-current", String(b.dataset.album === album.family + "/" + album.album));
    stills.replaceChildren(el("p", "none", "Reading stills"));
    void call("discover", { what: "albumStills", family: album.family, album: album.album, albumIndex: album.albumIndex } as ModuleFrontendValue)
      .then((data) => {
        if (signal.aborted || stillsAlbum !== album) return;
        const rows = object(data).rows as Record<string, any>[];
        stills.replaceChildren(
          ...(rows.length
            ? rows.map((r) => el("div", "st-row" + (r.still ? "" : " unnamed"), el("span", "n", String(r.position)), el("span", "", r.label)))
            : [el("p", "none", "No stills in this album")]),
        );
      })
      .catch((e) => !signal.aborted && stills.replaceChildren(el("p", "none bad", err(e))));
  };
  const read = () => {
    albums.replaceChildren(el("p", "none", "Reading albums"));
    stills.replaceChildren(note);
    void call("discover", { what: "albums" })
      .then((data) => {
        if (signal.aborted) return;
        const rows = object(data).rows as Record<string, any>[];
        albums.replaceChildren();
        for (const family of ["Gallery", "PowerGrade"]) {
          const mine = rows.filter((r) => r.family === family);
          if (!mine.length) continue;
          albums.append(el("h5", "", family === "Gallery" ? "Stills" : "PowerGrades"));
          for (const r of mine) {
            const b = el("button", "st-album", r.album);
            b.type = "button";
            b.dataset.album = r.family + "/" + r.album;
            b.onclick = () => showStills(r);
            albums.append(b);
          }
        }
        if (!rows.length) albums.append(el("p", "none", "No albums in this project"));
        const again = rows.find((r) => stillsAlbum && r.family === stillsAlbum.family && r.album === stillsAlbum.album);
        if (again) showStills(again);
      })
      .catch((e) => !signal.aborted && albums.replaceChildren(el("p", "none bad", err(e))));
  };
  read();
  return el(
    "div",
    "stills",
    el("div", "st-pane", el("div", "rail-head", el("b", "", "Albums"), iconButton("refresh", "Read albums again", read)), albums),
    el("div", "st-pane", el("div", "rail-head", el("b", "", "Stills"), el("span", "st-note", "A step finds a still by its name, so a still needs a name unique in its album.")), stills),
  );
}

// ---------------------------------------------------------------- runs

function setLast(next: Run) {
  if (JSON.stringify(next) === JSON.stringify(last)) return;
  const sameRun = next.id && next.id === last.id && next.status === last.status;
  last = next;
  if (!sameRun) {
    lastAt = next.status === "idle" ? null : new Date();
    marksEdited = false;
  }
  if (tab === "macros") {
    refreshRows();
    railRows.forEach(paintDot);
  }
  footer();
}
function busyRun(what: typeof running) {
  running = what;
  showRunBusy();
}
async function act(command: "run" | "resume" | "cancel", input: Record<string, unknown>, failed: string) {
  if (running) return;
  busyRun(command);
  try {
    await flushAll();
    setLast(object(await call(command, input as ModuleFrontendValue)));
  } catch (e) {
    toast(failed, err(e));
  } finally {
    busyRun("");
  }
}
const runMacro = () => (currentId ? act("run", { id: currentId }, "Couldn’t run the macro") : Promise.resolve());
const resume = () => act("resume", { runId: last.id }, "Couldn’t continue");
/** Drop a run that is waiting or stuck. What it already did in Resolve stays; nothing more is done. */
async function cancelRun() {
  const total = last.total ?? 0;
  const done = last.completed ?? 0;
  await act("cancel", { runId: last.id }, "Couldn’t cancel the run");
  if (last.status === "cancelled")
    toast("Run cancelled", done ? "The " + done + " of " + total + " steps it finished stay as they are in Resolve." : "Nothing was changed in Resolve.", "success");
}

// ---------------------------------------------------------------- Resolve

let contextTimer: ReturnType<typeof setTimeout> | undefined;
async function readContext() {
  clearTimeout(contextTimer);
  if (life.signal.aborted) return;
  if (!document.hidden && !running) {
    const before = JSON.stringify([context.state, context.clipLayers, Boolean(context.group), layerNames]);
    const where = [context.project, context.timeline, context.clip].join("\n");
    try {
      const r = object(await call("discover", { what: "context" }));
      context = { state: "online", message: "", project: r.project ?? "", timeline: r.timeline ?? "", clip: r.clip ?? "", clipLayers: Number(r.clipLayers) || 0, group: r.group ?? "" };
    } catch (e) {
      context = { ...context, state: "offline", message: err(e), clipLayers: 0, group: "" };
    }
    // The layers' names come from Resolve's Color page; without it they are numbered.
    if (context.state === "online" && context.clip && (where !== [context.project, context.timeline, context.clip].join("\n") || layerNames.length !== context.clipLayers)) {
      try {
        layerNames = context.clipLayers > 1 ? readLayerView(await call("clipLayers")).names ?? [] : [];
      } catch {
        layerNames = [];
      }
    } else if (context.state !== "online" || !context.clip) layerNames = [];
    contextPill();
    const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.type !== "checkbox";
    const menuOpen = Boolean(document.querySelector(".menu, .details, [data-hubble-cell-editor], [role=listbox], [role=alertdialog]"));
    if (before !== JSON.stringify([context.state, context.clipLayers, Boolean(context.group), layerNames]) && tab === "macros" && !typing && !menuOpen) render();
  }
  if (!life.signal.aborted) contextTimer = setTimeout(() => void readContext(), 4000);
}

// ---------------------------------------------------------------- start

function shell() {
  const tabs = el("nav", "tabs");
  tabs.setAttribute("role", "tablist");
  for (const [id, label] of [["macros", "Macros"], ["stills", "Stills"]] as const) {
    const b = el("button", "tab", label);
    b.type = "button";
    b.dataset.tab = id;
    b.setAttribute("role", "tab");
    b.onclick = () => {
      if (tab === id) return;
      tab = id;
      render();
    };
    tabs.append(b);
  }
  const pill = el("span", "pill", el("span", "lamp"), "Looking for Resolve");
  pill.id = "context";
  pill.setAttribute("role", "status");
  const logo = el("img", "logo");
  logo.src = "./logo.png";
  logo.alt = "";
  root.replaceChildren(el("header", "bar", logo, el("h1", "", "Resolve ", el("span", "app-version", `v${modulePackage.version}`)), tabs, el("span", "grow"), pill), el("div", "work"), el("footer", "foot"));
}
root.append(el("p", "none", "Opening Resolve macros"));
async function init() {
  bridge = await connectModuleFrontend(window, life.signal);
  life.signal.addEventListener("abort", () => bridge.dispose(), { once: true });
  await load();
  shell();
  // Hubble's control script is asked for now, so the first step opened draws its dropdowns at once.
  void mountChoicePicker({ root: el("div"), label: "", choices: [], getState: () => ({ value: "" }), onValueChange() {} })
    .then((control) => control.dispose())
    .catch(() => undefined);
  render();
  contextPill();
  try {
    setLast(object(await call("status")));
  } catch {
    // The last run is only history; the page works without it.
  }
  bridge.subscribe((value) => {
    const v = object(object(value).values ?? object(object(value).state).values);
    if (!("revision" in v)) return;
    if (v.last && v.last.status !== "idle") setLast(v.last);
    if (v.revision !== revision) {
      revision = v.revision;
      // This window's own saves come back here too; only another window's change redraws.
      const before = JSON.stringify(macros);
      void chain.then(load).then(() => {
        if (JSON.stringify(macros) !== before) render();
      }).catch(() => undefined);
    }
  });
  void readContext();
}
// A page that couldn't open says why and offers to open again.
void init().catch((e) => root.replaceChildren(el("div", "failed", el("p", "none bad", "Resolve macros couldn’t open. " + err(e)), button("Try again", () => location.reload(), "other"))));
