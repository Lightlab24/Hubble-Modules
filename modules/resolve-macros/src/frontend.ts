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
import { attachPage, mountMenu, mountPopover } from "@hubble/module-sdk/page-kit";
import {
  blockedSettings,
  settingAllowed,
  scienceNames,
  colorProfiles,
  colorSettings,
  colorSlots,
  defaults,
  describeStep,
  editMacros,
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

/**
 * Macros holding something typed that cannot be saved, with the reason: a name another macro has, a number out of
 * range. Nothing failed, so no toast says it. What was typed stays, the status line says why it is not saved, a name
 * that cannot be used is marked in its field, and the next edit is checked again.
 */
const refusedSaves = new Map<string, string>();
function showSaveState() {
  const mark = root.querySelector<HTMLElement>("#saved");
  if (!mark) return;
  const busy = dirty.size > 0 || sending.size > 0;
  const refused = currentId ? refusedSaves.get(currentId) : undefined;
  const words = refused ? "Not saved: " + refused : busy ? "Saving" : "Saved";
  if (mark.textContent !== words) mark.textContent = words;
  if (refused) mark.dataset.tone = "failure";
  else delete mark.dataset.tone;
  const name = root.querySelector<HTMLInputElement>("#macro-name");
  if (!name) return;
  if (refused === NAME_TAKEN) {
    name.setAttribute("aria-invalid", "true");
    name.setAttribute("data-hubble-tip", "Not saved: " + refused);
  } else {
    name.removeAttribute("aria-invalid");
    name.removeAttribute("data-hubble-tip");
  }
}
const NAME_TAKEN = "A macro already uses this name.";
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
  // What the worker would refuse for what was typed is caught here, before a save is tried.
  try {
    editMacros(macros, macro);
    refusedSaves.delete(id);
  } catch (e) {
    refusedSaves.set(id, err(e));
    showSaveState();
    return chain;
  }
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
// Open steps can hold the same control, so a key inside a step carries the step's place.
let keyScope = "";
/**
 * Gives an element its stable name. Hubble keeps the keyboard on it through a redraw
 * (data-hubble-key); the page uses the same name when an action says where focus goes next.
 */
function keyed<T extends HTMLElement>(element: T, key: string) {
  element.dataset.focusKey = key;
  element.dataset.hubbleKey = keyScope + key;
  return element;
}
/** Hubble draws every button on this page: the page says which kind, its words and its busy verb. */
function button(label: string, click: (event: MouseEvent) => void, kind: ButtonKind = "quiet", glyph = "", verb = "") {
  const b = el("button");
  b.type = "button";
  b.dataset.hubbleButton = kind;
  if (glyph) b.append(icon(glyph));
  b.append(label);
  // Written beforehand, so Hubble holds the button at the wider of its two faces.
  if (verb) b.dataset.busyVerb = verb;
  b.onclick = click;
  return b;
}
function iconButton(glyph: string, label: string, click: (event: MouseEvent) => void, kind: ButtonKind = "quiet") {
  const b = el("button", "", icon(glyph));
  b.type = "button";
  b.dataset.hubbleButton = kind;
  b.dataset.iconOnly = "true";
  b.dataset.hubbleTip = label;
  b.setAttribute("aria-label", label);
  b.onclick = click;
  return b;
}
/** A button that is waiting on Resolve: Hubble draws its spinner and its verb from aria-busy. */
function setBusy(b: HTMLElement, busy: boolean) {
  if (busy) b.setAttribute("aria-busy", "true");
  else b.removeAttribute("aria-busy");
}
/** A button that can't be pressed says why, in Hubble's tip. */
function setDisabled(b: HTMLButtonElement, why: string) {
  b.disabled = Boolean(why);
  if (why) b.dataset.hubbleTip = why;
  else delete b.dataset.hubbleTip;
}
/** A tag: a small word on a thing, in the tone that word has. */
function tag(words: string, tone: string) {
  const t = el("span", "", words);
  t.setAttribute("data-hubble-tag", "");
  t.dataset.tone = tone;
  return t;
}
/** Quiet words under or beside a control. */
function hintText(text: string, cls = "") {
  const hint = el("p", cls, text);
  hint.setAttribute("data-hubble-field-hint", "");
  return hint;
}
/** A region's state: what is being read, or why there is nothing. */
function state(kind: "loading" | "empty", title: string, body = "", ...actions: HTMLElement[]) {
  const box = el("div");
  box.dataset.hubbleState = kind;
  if (kind === "loading") {
    box.setAttribute("role", "status");
    const spinner = el("span");
    spinner.setAttribute("data-hubble-spinner", "");
    box.append(spinner, title);
    return box;
  }
  if (title) {
    const head = el("h2", "", title);
    head.setAttribute("data-hubble-state-title", "");
    box.append(head);
  }
  if (body) {
    const words = el("p", "", body);
    words.setAttribute("data-hubble-state-body", "");
    box.append(words);
  }
  if (actions.length) {
    const row = el("div", "", ...actions);
    row.setAttribute("data-hubble-state-actions", "");
    box.append(row);
  }
  return box;
}
/** Something that could not be read: what, why, and the way to ask again. */
function failedNotice(title: string, why: string, again: () => void, key: string) {
  const head = el("strong", "", title);
  head.setAttribute("data-hubble-notice-title", "");
  const body = el("p", "hubble-copyable", why);
  body.setAttribute("data-hubble-notice-body", "");
  const acts = el("div", "", keyed(button("Try again", again, "other"), key));
  acts.setAttribute("data-hubble-notice-actions", "");
  const notice = el("div", "", head, body, acts);
  notice.setAttribute("data-hubble-notice", "");
  notice.dataset.tone = "failure";
  notice.setAttribute("role", "alert");
  return notice;
}
/**
 * A step's control in its place. A text box gets Hubble's field row and its name above it;
 * a dropdown or a segmented choice Hubble mounts draws its own name.
 */
function field(name: string, control: HTMLElement, cls = "") {
  if (!(control instanceof HTMLInputElement)) return el("div", ("f " + cls).trim(), control);
  const label = el("span", "", name);
  label.setAttribute("data-hubble-field-label", "");
  const row = el("label", ("f " + cls).trim(), label, control);
  row.setAttribute("data-hubble-field-row", "");
  return row;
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
    onError: () => toast(name + " couldn’t be changed", "Try again. If it keeps happening, reopen the page."),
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
  const box = el("input");
  box.setAttribute("data-hubble-field", "");
  box.type = type;
  box.value = value;
  box.placeholder = placeholder;
  keyed(box, key);
  box.spellcheck = false;
  if (type === "number") {
    box.min = "1";
    box.step = "1";
  }
  box.oninput = () => input(box.value);
  return box;
}
/** A text box that stands outside a field row says its own name. */
function named(box: HTMLInputElement, name: string) {
  box.setAttribute("aria-label", name);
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
    onError: () => toast(name + " couldn’t be changed", "Try again. If it keeps happening, reopen the page."),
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
type MenuEntry = { label: string; danger?: boolean; run: () => void };
/**
 * Hubble's action menu on a button of the editor. Hubble opens it, moves through it and gives the
 * keyboard back to the button; an item that puts focus somewhere itself does so after that.
 */
function menuOn(anchor: HTMLElement, groups: () => { title?: string; items: MenuEntry[] }[]) {
  const menu = mountMenu({
    anchor,
    groupLabels: Object.fromEntries(groups().flatMap((group, g) => (group.title ? [["g" + g, group.title]] : []))),
    items: () =>
      groups().flatMap((group, g) =>
        group.items.map((item, i) => ({ id: g + ":" + i, label: item.label, group: "g" + g, danger: item.danger, onSelect: () => queueMicrotask(item.run) })),
      ),
    onError: (e) => toast("Hubble’s menu didn’t open", err(e)),
  });
  overlays.add(menu);
  controls.signal.addEventListener("abort", () => (overlays.delete(menu), menu.dispose()), { once: true });
  return menu;
}
/**
 * Whether something Hubble opened over the page is showing: nothing under it is drawn again
 * meanwhile. An open dropdown's list (the choice picker) is a dialog and Hubble's confirm an alert
 * dialog, so their roles say so; the page reads no class or mark of Hubble's own editors.
 */
const overlayOpen = () =>
  [...overlays].some((overlay) => overlay.isOpen()) || Boolean(document.querySelector("[role=listbox], [role=dialog], [role=alertdialog]"));
/** The menus and the popover Hubble has mounted for this page. */
const overlays = new Set<{ isOpen(): boolean }>();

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
  rowControls.delete(row);
  // Drawn over the row on the page, so the step's line under the pointer stays where it is.
  const next = stepRow(macro, index, row);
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
const stepTags: Record<string, [string, string]> = {
  done: ["Done", "healthy"],
  failed: ["Stopped here", "failure"],
  paused: ["Paused here", "attention"],
  missing: ["Not ready", "attention"],
};
/** A step row's summary, and its state from the last run as a tag with the word for it. */
function paintStep(row: HTMLElement, s: { text: string; state: string }) {
  row.dataset.state = s.state;
  const text = row.querySelector<HTMLElement>(".sum")!;
  if (text.textContent !== s.text) text.textContent = s.text;
  const trail = row.querySelector<HTMLElement>(".step-state")!;
  const [words, tone] = stepTags[s.state] ?? ["", ""];
  if ((trail.textContent ?? "") !== words) trail.replaceChildren(...(words ? [tag(words, tone)] : []));
}
function refreshRows() {
  const macro = current();
  root.querySelectorAll<HTMLElement>(".step").forEach((row, i) => {
    const step = macro?.steps[i];
    if (step) paintStep(row, summary(step, i));
  });
  const count = root.querySelector<HTMLElement>(".m[aria-current] [data-hubble-list-note]");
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
  // One line under the layer choice. What must be mended before the macro can run is Hubble's
  // field error; everything else is its quiet hint.
  const hint = el("p", "hint");
  hint.setAttribute("role", "status");
  const say = (text: string, state = "") => {
    hint.replaceChildren(text);
    hint.dataset.state = state;
    hint.toggleAttribute("data-hubble-field-error", state === "stop");
    hint.toggleAttribute("data-hubble-field-hint", state !== "stop");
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
        tell("“" + name + "” is on " + found.map(rowPlace).join(" and ") + ". Choose its node layer above, or the macro will stop here.", "stop");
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
    body.append(hintText("Replaces every node on that layer with the still’s grade.", "hint"));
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
  // Hubble's check circle.
  const box = el("input");
  box.type = "checkbox";
  box.setAttribute("data-hubble-check", "");
  box.checked = step.create === true;
  keyed(box, "create");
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
      const busy = overlayOpen();
      // Only the open steps this answer is about are drawn again; the rest of the page stays as it is.
      if (tab === "macros" && !typing && !busy)
        for (const open of current()?.steps ?? []) if (openSteps.has(open) && open.kind === "settings" && scienceKey(open) === key) redrawStep(open);
      refreshRows();
    })
    .catch(() => scienceNow.delete(key));
}
const scienceName = (science: string) => scienceNames[science] ?? science;
/** One setting: its control, with Hubble's own name above it, a note when Resolve won't take it, and its remove. */
function settingRow(name: string, control: HTMLElement, remove?: () => void, note = "") {
  const row = el("div", "set-row", control);
  if (note) row.append(tag(note, "attention"));
  if (remove) row.append(keyed(iconButton("x", "Remove " + name, remove), "remove:" + name));
  return row;
}
/** A small heading over a group of settings. */
function settingsHeading(words: string) {
  const head = el("h5", "", words);
  head.setAttribute("data-hubble-list-heading", "");
  return head;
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
      named(textBox(String(step[slot + "Gamut"] ?? ""), "Color space", (v) => edit(step, () => (step[slot + "Gamut"] = v)), slot + "Gamut"), name + ", color space"),
      named(textBox(String(step[slot + "Gamma"] ?? ""), "Gamma", (v) => edit(step, () => (step[slot + "Gamma"] = v)), slot + "Gamma"), name + ", gamma"),
    );
  return settingRow(name, cell, undefined, blocked ? (value ? "Not accepted with " : "Not used with ") + scienceName(science) : "");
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
      actions.append(keyed(button("Change settings instead", () => edit(step, () => (step.inherit = false), true)), "inherit"));
    }
    body.append(hintText("The timeline goes back to using the project’s settings, and its own settings are dropped.", "hint wide"));
    return;
  }
  const read = button(
    "Read from Resolve",
    () => {
      // One read at a time: a second press while Resolve is answering would apply it twice.
      if (reading.has(step)) return;
      reading.add(step);
      setBusy(read, true);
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
          if (shown) setBusy(shown, false);
        });
    },
    "other",
    "",
    "Reading",
  );
  keyed(read, "read-settings");
  readButtons.set(step, read);
  if (reading.has(step)) setBusy(read, true);
  actions.append(read);
  if (step.scope === "timeline") {
    actions.append(keyed(button("Back to project settings", () => edit(step, () => (step.inherit = true), true)), "inherit"));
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
      named(textBox(String(step.width), "Width", (v) => edit(step, () => (step.width = Math.max(1, Math.round(Number(v)) || 1))), "width", "number"), "Width"),
      el("span", "times", "×"),
      named(textBox(String(step.height), "Height", (v) => edit(step, () => (step.height = Math.max(1, Math.round(Number(v)) || 1))), "height", "number"), "Height"),
    );
  } else sizeCustom.delete(step);
  table.append(settingsHeading("Format"), settingRow("Resolution", sizeCell));
  table.append(
    settingsHeading("Color"),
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
    ),
    profileRow(step, "timeline"),
    profileRow(step, "output"),
  );
  const extras = step.extras as Extra[];
  const science = scienceFor(step);
  if (!step.science) askScience(step);
  if (extras.length) table.append(settingsHeading("More"));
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
      : field(spec.label, textBox(extra.value, "Value as Resolve shows it", (v) => edit(step, () => (extra.value = v)), "extra:" + extra.key));
    table.append(
      settingRow(spec.label, el("div", "set-value", control), () => ((focusNext = "add-setting"), edit(step, () => extras.splice(i, 1), true)), settingAllowed(extra.key, science) ? "" : "Not accepted with " + scienceName(science)),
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
      hintText(hidden + (hidden === 1 ? " setting isn’t" : " settings aren’t") + " offered: Resolve doesn’t accept " + (hidden === 1 ? "it" : "them") + " with " + scienceName(science) + " color science.", "set-hidden"),
    );
  body.append(addLine);
}
const sizeCustom = new WeakSet<Step>();
const reading = new WeakSet<Step>(); // steps whose Read from Resolve is waiting on Resolve
const readButtons = new WeakMap<Step, HTMLElement>(); // each step's Read from Resolve button, as last drawn

// ---------------------------------------------------------------- drawing

/**
 * A step's row. Drawn again over `keep` (the row as it is on the page), the row, its line and the
 * line's button stay the elements they were and only what is in them is drawn again: the button
 * is under the pointer that just opened or closed the step, and a new one there would start at
 * rest and ease back into Hubble's hover fill after the press.
 */
function stepRow(macro: Macro, index: number, keep?: HTMLElement) {
  const step = editable(macro, index);
  const s = summary(step, index);
  const open = openSteps.has(step);
  const row = keep ?? el("div");
  row.className = "step" + (open ? " open" : "");
  row.setAttribute("role", "listitem");
  const grip = el("span", "grip", icon("grip"));
  grip.setAttribute("data-hubble-own", "A step's drag handle: the kit has no handle for a list reordered by hand outside a sheet");
  grip.dataset.hubbleTip = "Drag to reorder, or press Option-Up or Option-Down on the step";
  const line = keep?.querySelector<HTMLElement>(":scope > .step-line") ?? undefined;
  // The step's line is Hubble's list row: its number, its name and what it does, and the box that opens it.
  const head = line?.querySelector<HTMLButtonElement>(":scope > [data-hubble-list-row]") ?? el("button");
  head.replaceChildren();
  head.type = "button";
  head.setAttribute("data-hubble-list-row", "");
  keyed(head, "step:" + index);
  head.setAttribute("aria-expanded", String(open));
  head.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
  const number = el("span", "", String(index + 1));
  number.setAttribute("data-hubble-list-number", "");
  const label = el("span", "", el("b", "", kinds[step.kind]), " ", el("span", "sum"));
  label.setAttribute("data-hubble-list-label", "");
  const trail = el("span", "step-state");
  trail.setAttribute("data-hubble-list-trail", "");
  head.append(number, label, trail);
  head.onclick = () => {
    if (open) openSteps.delete(step);
    else openSteps.add(step);
    focusNext = "step:" + index;
    redrawStep(step);
  };
  head.onkeydown = (e) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    // The step moves; Hubble's own Up and Down, which move between rows, do not also run.
    e.preventDefault();
    e.stopPropagation();
    const to = index + (e.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= macro.steps.length) return;
    focusNext = "step:" + to;
    moveStep(index, to);
  };
  keyScope = "s" + index + ":";
  // Each step's buttons say which step they act on: "Duplicate step" three times reads as one button.
  const which = `step ${index + 1}, ${kinds[step.kind]}`;
  const named = (button: HTMLElement, name: string) => {
    button.setAttribute("aria-label", name);
    return button;
  };
  const tools = el(
    "span",
    "tools",
    keyed(
      named(iconButton("copy", "Duplicate step", () => {
        if (macro.steps.length >= 64) return;
        const copy = structuredClone(step);
        macro.steps.splice(index + 1, 0, copy);
        openSteps.add(copy);
        touch(macro, true);
        focusNext = "step:" + (index + 1);
        render();
      }), `Duplicate ${which}`),
      "duplicate",
    ),
    keyed(named(iconButton("trash", "Remove step", () => removeStep(macro, step), "danger"), `Remove ${which}`), "remove"),
  );
  let top: HTMLElement;
  if (line && head.parentElement === line) {
    // Around the kept button, which never leaves the page: its neighbours and what is under the line go.
    for (const child of [...line.children]) if (child !== head) child.remove();
    head.before(grip);
    head.after(tools);
    top = line;
    for (const child of [...row.children]) if (child !== top) child.remove();
  } else {
    top = el("div", "step-line", grip, head, tools);
    row.replaceChildren(top);
  }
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
  keyScope = "";
  return row;
}
/** Drag a step by its grip. A line shows where it will land; nothing moves until release. */
function startDrag(down: PointerEvent, row: HTMLElement, from: number) {
  if (down.button !== 0) return;
  down.preventDefault();
  const list = row.parentElement!;
  const rows = [...list.querySelectorAll<HTMLElement>(":scope > .step")];
  const line = el("div", "drop-line");
  line.setAttribute("data-hubble-own", "Where a dragged step will land: the kit has no drop line for a list reordered by hand");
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
    const add = keyed(button("Add macro", addMacro, "main"), "add-first-macro");
    add.setAttribute("aria-label", "Add your first macro");
    col.append(state("empty", "No macros yet", "A macro is a list of steps Resolve does in order when you press its button.", add));
    return col;
  }
  // The macro's name is Hubble's field. What is typed is the name at once, and saved a moment later.
  const name = el("input");
  name.setAttribute("data-hubble-field", "");
  name.id = "macro-name";
  name.type = "text";
  name.maxLength = 100;
  name.value = macro.name;
  name.spellcheck = false;
  keyed(name, "macro-name");
  name.setAttribute("aria-label", "Macro name");
  name.oninput = () => {
    const text = name.value.trim();
    if (!text) return;
    macro.name = text;
    const item = root.querySelector<HTMLElement>(".m[aria-current] [data-hubble-list-label]");
    if (item) item.textContent = text;
    touch(macro);
  };
  name.onblur = () => {
    name.value = macro.name;
  };
  name.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === "Escape") name.blur();
  };
  const more = keyed(iconButton("more", "More for this macro", () => {}), "macro-more");
  more.onclick = null;
  menuOn(more, () => [
    {
      items: [
        { label: "Rename", run: () => (name.focus(), name.select()) },
        { label: "Duplicate", run: () => duplicateMacro(macro) },
      ],
    },
    {
      items: [
        { label: "Expand all steps", run: () => (macro.steps.forEach((step) => openSteps.add(step)), (focusNext = "macro-more"), render()) },
        { label: "Collapse all steps", run: () => (macro.steps.forEach((step) => openSteps.delete(step)), (focusNext = "macro-more"), render()) },
      ],
    },
    { items: [{ label: "Remove", danger: true, run: () => void removeMacro(macro) }] },
  ]);
  const run = keyed(button("Run", () => void runMacro(), "other", "play", "Running"), "run");
  run.id = "run";
  showRunBusy(run);
  col.append(el("div", "title", name, el("span", "grow"), more, run));
  if (macro.steps.length) {
    const steps = el("div", "steps");
    steps.setAttribute("data-hubble-list", "");
    steps.setAttribute("role", "list");
    steps.setAttribute("aria-label", "Steps of " + macro.name);
    macro.steps.forEach((_, i) => steps.append(stepRow(macro, i)));
    col.append(steps);
  } else col.append(state("empty", "No steps yet", "Add the first thing Resolve should do."));
  const add = keyed(button("Add step", () => {}, "other", "plus"), "add-step");
  add.onclick = null;
  add.id = "add-step";
  const full = macro.steps.length >= 64;
  setDisabled(add, full ? "A macro holds up to 64 steps" : "");
  if (!full)
    menuOn(add, () =>
      stepMenu.map((group) => ({ title: group.group, items: group.kinds.map((kind) => ({ label: kinds[kind], run: () => addStep(kind) })) })),
    );
  col.append(el("div", "add", add));
  return col;
}
const runTags: Record<string, [string, string]> = {
  done: ["Ran", "healthy"],
  error: ["Stopped", "failure"],
  waiting: ["Paused", "attention"],
  running: ["Running", "neutral"],
  cancelled: ["Cancelled", "neutral"],
};
/** A macro's row in the list: how its last run went, as a tag with the word for it. */
function paintRun(b: HTMLElement, id: string) {
  const [words, tone] = (last.macroId === id && last.status !== "cancelled" ? runTags[last.status] : undefined) ?? ["", ""];
  const slot = b.querySelector<HTMLElement>(".m-run")!;
  if ((slot.textContent ?? "") !== words) slot.replaceChildren(...(words ? [tag(words, tone)] : []));
}
const railRows = new Map<string, HTMLButtonElement>();
/** The list of macros, as Hubble's list. A macro keeps its row from one drawing to the next, so focus and hover stay on it. */
function rail(list: HTMLElement) {
  const shown = macros.filter((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const rows = shown.map((m) => {
    let b = railRows.get(m.id);
    if (!b) {
      const name = el("span");
      name.setAttribute("data-hubble-list-label", "");
      const note = el("span");
      note.setAttribute("data-hubble-list-note", "");
      const trail = el("span", "", el("span", "m-run"), note);
      trail.setAttribute("data-hubble-list-trail", "");
      b = el("button", "m", name, trail);
      b.type = "button";
      b.setAttribute("data-hubble-list-row", "");
      keyed(b, "macro:" + m.id);
      b.onclick = () => {
        if (m.id === currentId) return;
        select(m.id);
        render();
      };
      railRows.set(m.id, b);
    }
    const name = b.querySelector<HTMLElement>("[data-hubble-list-label]")!;
    if (name.textContent !== m.name) name.textContent = m.name;
    const count = m.steps.length + (m.steps.length === 1 ? " step" : " steps");
    const small = b.querySelector<HTMLElement>("[data-hubble-list-note]")!;
    if (small.textContent !== count) small.textContent = count;
    if (m.id === currentId) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
    paintRun(b, m.id);
    return b;
  });
  for (const id of [...railRows.keys()]) if (!macros.some((m) => m.id === id)) railRows.delete(id);
  const none = () => {
    if (!macros.length) return state("empty", "", "No macros yet");
    const clear = keyed(el("button", "", "Clear search"), "clear-search");
    clear.type = "button";
    clear.setAttribute("data-hubble-link", "");
    clear.onclick = () => {
      const search = root.querySelector<HTMLInputElement>("#macro-search")!;
      search.value = "";
      // Hubble's search field follows what is typed: tell it the box was emptied.
      search.dispatchEvent(new Event("input", { bubbles: true }));
      search.focus();
    };
    return state("empty", "", "No macros match “" + filter.trim() + "”", clear);
  };
  const next: HTMLElement[] = rows.length ? rows : [none()];
  const now = [...list.children];
  // Rows are only moved when the list itself changed: taking one out and putting it back drops its focus.
  if (now.length !== next.length || next.some((row, i) => row !== now[i] && (rows.length || row.textContent !== now[i].textContent))) list.replaceChildren(...next);
}
/** Where Resolve is, in the header: Hubble's status, a dot and the words. */
function contextPill() {
  const pill = root.querySelector<HTMLElement>("#context");
  if (!pill) return;
  const text =
    context.state === "online"
      ? [context.project, context.timeline || "No timeline", context.clip || "No clip at the playhead"].join(" · ")
      : context.state === "checking"
        ? "Looking for Resolve"
        : "Resolve isn’t connected";
  const tone = context.state === "online" ? "healthy" : context.state === "offline" ? "failure" : "off";
  if ((pill.dataset.tone ?? "") !== tone) pill.dataset.tone = tone;
  // The installed module's look for where Resolve is (owner decision 15): grey words in every state, and a still dot,
  // green when connected, red when not and grey while it looks. Hubble's status colours a failure's words red.
  if (!pill.hasAttribute("data-hubble-own"))
    pill.setAttribute("data-hubble-own", "Where Resolve is keeps the installed module's look (owner decision 15): grey words, and a still dot in the state's colour");
  pill.removeAttribute("data-busy");
  // Read again every few seconds: written only when it changed, so a highlight on it stays.
  if (pill.textContent !== text) pill.textContent = text;
  // Why Resolve isn't connected, or the whole line when the header is too narrow for it.
  const tip = context.state === "offline" ? context.message : text;
  if (pill.dataset.hubbleTip !== tip) pill.dataset.hubbleTip = tip;
}
type Foot = { tag: HTMLElement; line: HTMLElement; go: HTMLButtonElement; cancel: HTMLButtonElement; details: HTMLButtonElement; panel: HTMLElement };
let foot: Foot | null = null;
/** The last run's line. Its buttons are made once and stay, so a run's news never takes the focus off one. */
function footer() {
  const bar = root.querySelector<HTMLElement>("#run-strip");
  if (!bar) return;
  if (!foot) {
    const state = el("span", "run-tag");
    const line = el("span", "hubble-copyable");
    line.setAttribute("data-hubble-strip-text", "");
    line.setAttribute("role", "status");
    // A run that is waiting on you can be continued or cancelled right here, in one press.
    const go = keyed(button("Continue", () => void resume(), "other", "", "Continuing"), "continue-run");
    go.id = "continue-run";
    const cancel = keyed(button("Cancel run", () => void cancelRun(), "quiet", "", "Cancelling"), "cancel-run");
    cancel.id = "cancel-run";
    const details = keyed(button("Details", () => {}), "details");
    details.onclick = null;
    details.id = "details";
    // What the last run said, in Hubble's popover on the Details button.
    const panel = el("div", "details");
    overlays.add(mountPopover({ anchor: details, body: panel, label: "Last run", onOpen: () => fillDetails(panel), onError: (e) => toast("Details didn’t open", err(e)) }));
    const group = el("div", "", go, cancel, details);
    group.setAttribute("data-hubble-group", "");
    foot = { tag: state, line, go, cancel, details, panel };
    // The buttons follow the words, clear of the corner where Hubble's toasts show.
    bar.replaceChildren(state, line, group);
  }
  const total = last.total ?? 0;
  const at = Math.min((last.completed ?? 0) + 1, total);
  const say: Record<string, string> = {
    done: "ran all " + total + (total === 1 ? " step" : " steps"),
    error: total ? "stopped at step " + at + " of " + total : "didn’t run",
    waiting: "paused at step " + at + " of " + total,
    running: "running step " + (last.index ?? at) + " of " + total,
    cancelled: "cancelled after " + (last.completed ?? 0) + " of " + total + " steps",
  };
  const tell = say[last.status];
  const time = lastAt ? " · " + lastAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  const shown = tell ? (last.name || "Macro") + " " + tell + time : "No runs yet";
  if (foot.line.textContent !== shown) foot.line.textContent = shown;
  const [words, tone] = runTags[last.status] ?? ["", ""];
  if ((foot.tag.textContent ?? "") !== words) foot.tag.replaceChildren(...(words ? [tag(words, tone)] : []));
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
  const buttons: [HTMLButtonElement | null | undefined, typeof running][] = [
    [run, "run"],
    [foot?.go, "resume"],
    [foot?.cancel, "cancel"],
  ];
  for (const [b, what] of buttons) {
    if (!b) continue;
    // The pressed button keeps its look and the focus, and is not pressed twice (act() sees to that).
    setBusy(b, running === what);
    setDisabled(b, running && running !== what ? "Waiting for Resolve" : "");
  }
  // What Continue will do is said by the run that is waiting.
  const words = String(last.confirmation || "Continue");
  if (foot && foot.go.textContent !== words) foot.go.textContent = words;
}
/** What the last run said, written into Hubble's popover each time it opens. */
function fillDetails(panel: HTMLElement) {
  const title = el("strong", "", last.name || "Last run");
  title.setAttribute("data-hubble-popover-title", "");
  const said = el("p", "hubble-copyable", String(last.message ?? ""));
  said.setAttribute("data-hubble-popover-text", "");
  panel.replaceChildren(title, said);
  if (last.results?.length) {
    const head = el("h4", "", "Done");
    head.setAttribute("data-hubble-list-heading", "");
    const list = el("ol", "hubble-copyable");
    for (const result of last.results) {
      const item = el("li", "", String(result));
      item.setAttribute("data-hubble-popover-text", "");
      list.append(item);
    }
    panel.append(head, list);
  }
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
  const work = root.querySelector<HTMLElement>(".work")!;
  for (const b of root.querySelectorAll<HTMLElement>("[role=tab]")) {
    b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    if (b.dataset.tab === tab) work.setAttribute("aria-labelledby", b.id);
  }
  if (tab === "stills") work.replaceChildren(stillsView());
  else {
    // The list of macros and its search field stay from one drawing to the next; only the editor is made again.
    let side = work.querySelector<HTMLElement>(":scope > .rail");
    let main = work.querySelector<HTMLElement>(":scope > .main");
    if (!side || !main) {
      const list = el("div", "m-list");
      list.setAttribute("data-hubble-list", "");
      list.setAttribute("role", "list");
      list.setAttribute("aria-label", "Macros");
      // Hubble's search field: it draws the glass and the clear button, and Escape empties it.
      const search = el("input");
      search.id = "macro-search";
      search.type = "text";
      search.placeholder = "Search macros";
      keyed(search, "macro-search");
      search.setAttribute("aria-label", "Search macros");
      search.oninput = () => {
        filter = search.value;
        rail(list);
      };
      const box = el("label", "", search);
      box.dataset.hubbleField = "search";
      const title = el("h2", "", "Macros");
      title.setAttribute("data-hubble-strip-title", "");
      side = el("nav", "rail", el("div", "rail-head", title, keyed(iconButton("plus", "Add macro", addMacro), "add-macro")), box, list);
      side.setAttribute("aria-label", "Macros");
      main = el("main", "main");
      work.replaceChildren(side, main);
    }
    const search = side.querySelector<HTMLInputElement>("#macro-search")!;
    if (search.value !== filter) {
      search.value = filter;
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }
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
  // Albums are Hubble's list, picked a row at a time; an album's stills are Hubble's table, to read.
  const albums = el("div", "st-list");
  albums.setAttribute("data-hubble-list", "");
  albums.setAttribute("role", "list");
  albums.setAttribute("aria-label", "Albums");
  const stills = el("div", "st-list hubble-copyable");
  const signal = controls.signal;
  const table = (rows: Record<string, any>[]) => {
    const t = el("table");
    t.setAttribute("data-hubble-table", "");
    t.setAttribute("aria-label", "Stills in " + (stillsAlbum?.album ?? "the album"));
    const number = el("th", "st-number", "Number");
    number.scope = "col";
    number.dataset.hubbleTableCell = "number";
    const name = el("th", "", "Name");
    name.scope = "col";
    t.createTHead().insertRow().append(number, name);
    const body = t.createTBody();
    for (const r of rows) {
      const tr = body.insertRow();
      // A still with no name can't be found by a step: its row is quieter.
      if (!r.still) tr.setAttribute("aria-disabled", "true");
      const position = tr.insertCell();
      position.dataset.hubbleTableCell = "number";
      position.textContent = String(r.position);
      tr.insertCell().textContent = r.label;
    }
    if (!rows.length) {
      const tr = body.insertRow();
      tr.setAttribute("data-hubble-table-empty", "");
      const cell = tr.insertCell();
      cell.colSpan = 2;
      cell.textContent = "No stills in this album";
    }
    return t;
  };
  const showStills = (album: Record<string, any>) => {
    stillsAlbum = album;
    for (const b of albums.querySelectorAll("button")) {
      if (b.dataset.album === album.family + "/" + album.album) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    }
    stills.replaceChildren(state("loading", "Reading stills"));
    void call("discover", { what: "albumStills", family: album.family, album: album.album, albumIndex: album.albumIndex } as ModuleFrontendValue)
      .then((data) => {
        if (signal.aborted || stillsAlbum !== album) return;
        stills.replaceChildren(table(object(data).rows as Record<string, any>[]));
      })
      .catch((e) => !signal.aborted && stills.replaceChildren(failedNotice("Couldn’t read the stills in " + album.album, err(e), () => showStills(album), "stills-again")));
  };
  const read = () => {
    albums.replaceChildren(state("loading", "Reading albums"));
    stills.replaceChildren(state("empty", "", "Choose an album to see its stills."));
    void call("discover", { what: "albums" })
      .then((data) => {
        if (signal.aborted) return;
        const rows = object(data).rows as Record<string, any>[];
        albums.replaceChildren();
        for (const family of ["Gallery", "PowerGrade"]) {
          const mine = rows.filter((r) => r.family === family);
          if (!mine.length) continue;
          const head = el("div", "", family === "Gallery" ? "Stills" : "PowerGrades");
          head.setAttribute("data-hubble-list-heading", "");
          albums.append(head);
          for (const r of mine) {
            const label = el("span", "", r.album);
            label.setAttribute("data-hubble-list-label", "");
            const b = keyed(el("button", "", label), "album:" + r.family + "/" + r.album);
            b.type = "button";
            b.setAttribute("data-hubble-list-row", "");
            b.dataset.album = r.family + "/" + r.album;
            b.onclick = () => showStills(r);
            albums.append(b);
          }
        }
        if (!rows.length) albums.append(state("empty", "", "No albums in this project"));
        const again = rows.find((r) => stillsAlbum && r.family === stillsAlbum.family && r.album === stillsAlbum.album);
        if (again) showStills(again);
      })
      .catch((e) => !signal.aborted && albums.replaceChildren(failedNotice("Couldn’t read the albums", err(e), read, "albums-again")));
  };
  read();
  const title = (words: string) => {
    const head = el("h2", "", words);
    head.setAttribute("data-hubble-strip-title", "");
    return head;
  };
  return el(
    "div",
    "stills",
    el("div", "st-pane", el("div", "rail-head", title("Albums"), keyed(iconButton("refresh", "Read albums again", read), "albums-refresh")), albums),
    el("div", "st-pane", el("div", "rail-head", title("Stills"), hintText("A step finds a still by its name, so a still needs a name unique in its album.", "st-note")), stills),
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
    railRows.forEach(paintRun);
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
    if (before !== JSON.stringify([context.state, context.clipLayers, Boolean(context.group), layerNames]) && tab === "macros" && !typing && !overlayOpen()) render();
  }
  if (!life.signal.aborted) contextTimer = setTimeout(() => void readContext(), 4000);
}

// ---------------------------------------------------------------- start

/** The page's frame, from Hubble's strips: the header, the view tabs, the work area, the last run and the saved line. */
function shell() {
  const mark = <T extends HTMLElement>(element: T, name: string, value = "") => (element.setAttribute("data-hubble-" + name, value), element);
  const tabs = mark(el("nav"), "tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Resolve views");
  for (const [id, label] of [["macros", "Macros"], ["stills", "Stills"]] as const) {
    const b = keyed(el("button", "", label), "tab-" + id);
    b.type = "button";
    b.id = "tab-" + id;
    b.dataset.tab = id;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", "work");
    b.onclick = () => {
      if (tab === id) return;
      tab = id;
      render();
    };
    tabs.append(b);
  }
  const status = mark(el("span", "hubble-copyable", "Looking for Resolve"), "status");
  status.id = "context";
  const logo = el("img");
  logo.src = "./logo.png";
  logo.alt = "";
  logo.width = logo.height = 20;
  const work = el("div", "work");
  work.id = "work";
  work.setAttribute("role", "tabpanel");
  const runs = mark(el("div"), "strip", "actions");
  runs.id = "run-strip";
  const saved = mark(el("span", "", "Saved"), "strip-text");
  saved.id = "saved";
  root.replaceChildren(
    mark(
      el(
        "header",
        "",
        mark(el("span", "", logo), "page-header-icon"),
        mark(el("div", "", mark(el("h1", "", "Resolve"), "page-header-title"), mark(el("span", "", `v${modulePackage.version}`), "page-header-version")), "page-header-words"),
        mark(el("span"), "spacer"),
        mark(el("span", "", status), "page-header-status"),
      ),
      "page-header",
    ),
    tabs,
    work,
    runs,
    mark(el("footer", "", saved), "strip", "footer"),
  );
}
root.append(state("loading", "Opening Resolve macros"));
async function init() {
  // Hubble's page behaviour first: focus through a redraw, arrow keys in tabs and lists, status read out.
  const page = await attachPage({ root });
  life.signal.addEventListener("abort", () => page.dispose(), { once: true });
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
void init().catch((e) => root.replaceChildren(failedNotice("Resolve macros couldn’t open", err(e), () => location.reload(), "open-again")));
