import { connectModuleFrontend, ModuleFrontendValueSchema } from '@hubble/module-sdk/frontend';
import { mountSpreadsheetSheets, mountSpreadsheetToolbar, prepareSpreadsheetRuntime, type SpreadsheetAddress } from '@hubble/module-sdk/spreadsheet-controls';
import { confirm, mountSegmented, showToast, type ToastHandle } from '@hubble/module-sdk/controls';
import { attachPage, mountSidePanel, promptForm } from '@hubble/module-sdk/page-kit';
import { activeKind, activeSheet, activeSheetId, addSheet, autoSendOn, blankName, clone, fieldById, groupsOf, isBlank, isFlipped, isSimulated, masterSelection, moveSheet, nameField, newUnit, numberedName, parseRowId, removeSheet, renameSheet, scopeOf, setOrientation, setUnitCount, sheetList, unitHasData, validHost, valueOf, viewChange, viewSheets, worksheetSheets, type CellEdit, type Field, type Mutation, type Orientation, type SheetKind, type Unit, type View } from './model.js';
import { clearTakenBack, displayValue, fromWire, restoredName, hostOf, isLive, isSimulatedLive, masterRows, pendingFields, reportedEdits, rowObservation, rowReady, rowTitle, rowsFor, sendsAfter, shownName, stagedRowIds, unitObservation, unitTitle, waitingClears, waitingLabel } from './rows.js';
import { applyMutation } from './model.js';
import { DraftStore, followSaved, takeReported, type SaveReceipt } from './draft-store.js';
import { createGrid, type LiveWrite } from './ui-grid.js';
import type { Observed, WireObserved } from './backend.js';
import './page.css';
import modulePackage from '../package.json' with { type: 'json' };

// Hubble's sheet runtime starts loading now, so each sheet is drawn at its kept zoom from its first frame.
prepareSpreadsheetRuntime();

type Reply = Partial<WireObserved> & { sequence?: number };
type Snapshot = SaveReceipt & Reply;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
// The header shows this build's version beside the module's name.
el('app-version').textContent = `v${modulePackage.version}`;
const saveStatus = el('save-status'), pendingStatus = el('pending-status');
const input = (id: string) => el<HTMLInputElement>(id);
/** A tone Hubble draws: on a status, a footer line or a note. No tone is the quiet one. */
const setTone = (node: HTMLElement, tone: string) => { if (tone) node.dataset.tone = tone; else delete node.dataset.tone; };
// The page is drawn again on every update from the units. Writing text again, even the same text, replaces it,
// which drops a highlight on it: so text is written only where it differs from what is drawn.
const setText = (node: Element, value: string) => { if (node.textContent !== value) node.textContent = value; };
/** Makes `drawn` hold what `wanted` holds, marks included, leaving alone every text that is already right. */
function keepDrawn(drawn: Element, wanted: Element) {
  const next = [...wanted.childNodes]; let index = 0;
  for (; index < next.length; index++) {
    const now = drawn.childNodes[index], other = next[index]!;
    if (!now || now.nodeName !== other.nodeName) break;
    if (now instanceof Element) {
      const from = other as Element;
      if (now.getAttributeNames().join() !== from.getAttributeNames().join() || from.getAttributeNames().some(name => now.getAttribute(name) !== from.getAttribute(name))) break;
      keepDrawn(now, from);
    } else if (now.nodeValue !== other.nodeValue) now.nodeValue = other.nodeValue;
  }
  while (drawn.childNodes.length > index) drawn.lastChild!.remove();
  drawn.append(...next.slice(index));
}
const kinds: SheetKind[] = ['setup', 'master', 'channels'];
let active: SpreadsheetAddress | undefined, observed: Observed = { units: {}, rows: {}, choiceSets: [] };
// What is running, so the button that was pressed says so and the rest say why they wait. `all` is Send all or Refresh all;
// otherwise `rows` are the rows whose own Send was pressed.
let working: { kind: 'send' | 'refresh'; all: boolean; rows: ReadonlySet<string> } | undefined;
// Per row: settings not yet handed to the worker, so Cancel can still take them back.
const unsent = new Map<string, { id: string; value: string }[]>();
let lastSaveError = '';
// Hubble delivers state on its own slow cycle, so an older copy can arrive after a newer reply.
let newestState = 0, tooLarge = false;
function adopt(next: Reply) {
  if (!next.units || !next.rows || !next.choiceSets || !next.columns || !next.strings || !next.cells || !next.shapes) return;
  if (typeof next.sequence === 'number') { if (next.sequence < newestState) return; newestState = next.sequence; }
  observed = fromWire({ units: next.units, rows: next.rows, choiceSets: next.choiceSets, columns: next.columns, strings: next.strings, cells: next.cells, shapes: next.shapes });
  // The worker leaves the rows out rather than go past Hubble's limit. Say so once each time it happens.
  if (next.tooLarge && !tooLarge) report('Too many settings are shown for this many FS-HDRs, so their values can’t be shown. Hide some columns.');
  tooLarge = next.tooLarge === true;
}
// A failure shows in Hubble's toast. What failed also stays on the page: a send on its cell and in the Not sent list, a save in
// the footer. An empty message takes the toast away.
let toast: ToastHandle | undefined, toastTurn = 0;
function report(title: string, message?: string) {
  const turn = ++toastTurn; toast?.dismiss(); toast = undefined;
  if (!title) return;
  void showToast({ kind: 'failure', title, ...(message ? { message } : {}) }).then(handle => { if (turn === toastTurn) toast = handle; else handle.dismiss(); }, error => console.error(title, message ?? '', error));
}
/** One failure is the toast's title. Several are counted in the title and listed under it. */
function reportAll(messages: string[], what: string) {
  const unique = [...new Set(messages)];
  if (unique.length === 1) report(unique[0]!); else if (unique.length) report(unique.length + ' ' + what, unique.join(' '));
}
/**
 * A change this copy or the workspace turned down because another window made one first: the one refusal a toast still
 * tells, since what the operator sees changed under them. Every such reason speaks of another editor, or of what
 * happened before the change saved.
 */
const changedElsewhere = (reason: string) => / in another editor| before /.test(reason);
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');
try {
  const client = await connectModuleFrontend(window);
  // Hubble keeps focus through a redraw, gives the toolbar its arrow keys and reads the status aloud. Its mounts need it first.
  const attached = await attachPage({ root: el('app') });
  const initial = await client.call('snapshot') as unknown as Snapshot;
  adopt(initial);
  // A blank that Undo or Redo puts back keeps the unit's own name as it is then, as a clear does (decision 39), or over a name
  // typed here and still unsent, the name its step kept, so a rename made meanwhile is followed (decision 44). The worker has
  // the last word on it: it decides when the save reaches it, with what it knows of the unit and its sends.
  const store = new DraftStore(initial, async (operation: Mutation) => {
    const reply = await client.call('save', ModuleFrontendValueSchema.parse({ operation })) as unknown as Snapshot;
    adopt(reply); return reply;
  }, (unit, fieldId, asked) => restoredName(observed, unit, fieldId, asked));
  // A window HubDash opened for one tab shows that tab alone, whichever tab the page has open elsewhere, and never changes
  // which tab that is: no tab strip, and its layout changes stay on its own tab (see showSheet).
  const part = client.view;
  store.sheet = part;
  const doc = () => store.shown;
  const layoutChange = (view: View) => viewChange(doc(), view, part !== null);
  const partGone = () => part !== null && !store.document.sheets.some(sheet => sheet.id === part);
  // Hubble's text size tool, mounted once the sheets are (below): one size for the open tab, saved with its layout.
  let textControls: Awaited<ReturnType<typeof mountSpreadsheetToolbar>> | undefined;
  const submitSheets = (operation: Mutation | null, refuse: () => void) => { if (operation) store.submit(operation); else refuse(); };
  /**
   * What the status line says of something asked for that the page did not do and that is no failure: a count out of
   * range, a new name for Setup or Master. No toast says it. It goes with the next change to the plan.
   */
  let aside = '', asideEpoch = 0;
  const sayAside = (words: string) => { aside = words; asideEpoch = store.epoch; update(); };
  /** The toast for a change that was not kept: one another window made first, or a save the workspace refused. */
  function tellRefusal(reason: string) {
    if (changedElsewhere(reason)) {
      const drafts = [...store.invalid.values()].filter(draft => draft.message === reason), draft = drafts.at(-1);
      const name = draft && rowTitle(doc(), observed, draft.edit.rowId), setting = draft && (fieldById.get(draft.edit.columnId)?.label ?? ({ 'unit-name': 'name', 'unit-host': 'Host / IP', 'unit-mode': 'Mode' } as Record<string, string>)[draft.edit.columnId] ?? 'setting');
      report('Changed in another window', drafts.length > 1 ? drafts.length + ' cells were changed in another window. What you typed is kept in them: press Enter twice on a cell to save it.' : draft ? (name || 'An FS-HDR') + '’s ' + setting + ' was changed in another window. What you typed is kept in the cell: press Enter twice to save it.' : reason.replace('another editor', 'another window'));
    } else if (store.errorFrom === 'save') report(reason);
  }
  /** The rows a tab counts: units on Setup, channels on Master and the settings sheets. */
  const countOf = (sheet: { kind: SheetKind }) => rowsFor(doc(), observed, sheet.kind).filter(row => row.kind !== 'master').length;
  const openSheet = (sheetId: string) => { if (part === null && sheetId !== activeSheetId(doc())) store.submit({ kind: 'select-sheet', sheetId }, false); };
  // Owner decision 28 (5B): the settings sheets are Hubble's worksheet tabs under the sheet; Setup and Master are pills in the
  // tab row under the header (viewTabs, below). While Setup or Master is open the bar keeps every settings sheet and +, with
  // none chosen, as the owner was shown: the bar is the only way to a settings sheet, so it never goes away. The settings
  // sheets are optional beside the views, so the last one can go (minSheets 0), and Hubble's sheet name dialog refuses the
  // views' names inline, in any case, with the typed name kept (reservedNames).
  const sheetTabs = await mountSpreadsheetSheets({
    root: el('sheet-tabs'),
    getState() {
      const list = worksheetSheets(doc());
      return { sheets: list.map(({ id, name }) => ({ id, name })), activeSheetId: activeSheetId(doc()), counts: new Map(list.map(sheet => [sheet.id, countOf(sheet)])), minSheets: 0, reservedNames: viewSheets(doc()).map(sheet => sheet.name) };
    },
    onSelect: openSheet,
    onCreate: name => store.submit(addSheet(doc(), crypto.randomUUID(), name)),
    onRename: (sheetId, name) => submitSheets(renameSheet(doc(), sheetId, name), () => sayAside('Setup and Master keep their names.')),
    onRemove: sheetId => submitSheets(removeSheet(doc(), sheetId), () => report('Setup and Master can’t be removed.')),
    onReorder: (sheetId, beforeId) => { const operation = moveSheet(doc(), sheetId, beforeId); if (operation) store.submit(operation); else sheetTabs.refresh(); },
  });
  // Setup and Master as Hubble's view tabs: one pill group in the row under the header. The plan says which is open; with a
  // settings sheet open neither is chosen, and Hubble's arrow keys and Tab stop work over the pills all the same.
  const viewRow = el('view-tabs'), viewTabs = new Map<string, HTMLButtonElement>();
  for (const sheet of viewSheets(doc())) {
    const tab = document.createElement('button');
    // Each pill names its view's panel (ui/index.html: #viewport-setup and #viewport-master are tab panels labelled by it).
    for (const [name, value] of [['type', 'button'], ['id', 'view-tab-' + sheet.kind], ['role', 'tab'], ['aria-selected', 'false'], ['tabindex', '-1'], ['data-hubble-key', 'view-' + sheet.kind], ['aria-controls', 'viewport-' + sheet.kind]]) tab.setAttribute(name!, value!);
    tab.addEventListener('click', () => openSheet(sheet.id));
    viewTabs.set(sheet.id, tab); viewRow.append(tab);
  }
  function drawViewTabs() {
    const open = activeSheetId(doc()), chosen = viewTabs.has(open);
    for (const sheet of viewSheets(doc())) {
      const tab = viewTabs.get(sheet.id); if (!tab) continue;
      const count = countOf(sheet), on = sheet.id === open;
      setText(tab, sheet.name); setCount(tab, count);
      const label = sheet.name + ', ' + count; if (tab.getAttribute('aria-label') !== label) tab.setAttribute('aria-label', label);
      if (tab.getAttribute('aria-selected') !== String(on)) tab.setAttribute('aria-selected', String(on));
      // The open view is the row's Tab stop. With a settings sheet open Hubble keeps the stop where it was.
      if (chosen && tab.getAttribute('tabindex') !== (on ? '0' : '-1')) tab.setAttribute('tabindex', on ? '0' : '-1');
    }
  }
  // A standing choice, so Undo leaves it alone.
  function setAutoSend(on: boolean) { const expected = autoSendOn(doc()); if (on !== expected) store.submit({ kind: 'auto-send', autoSend: on, expected }, false); }
  function turnSheet(orientation: Orientation) {
    if (activeSheet(doc()).kind !== 'channels' || (orientation === 'columns') === isFlipped(doc())) return;
    const operation = setOrientation(doc(), activeSheetId(doc()), orientation);
    // From a tab's own window it turns that tab only, and leaves the open tab as it is in the page's other windows.
    if (part !== null) delete operation.activeSheetId;
    store.submit(operation);
  }
  // Both are Hubble's segmented choice. Send mode is saved with the plan, so it stays as set when you leave the page. Opening
  // the page never sends anything by itself: Auto send only sends an edit as it is committed.
  const sendMode = await mountSegmented({ root: el('send-mode'), label: 'Send mode', layout: 'inline', onError: error => report(error.message),
    getState: () => ({ value: autoSendOn(doc()) ? 'auto' : 'manual', options: [{ value: 'manual', label: 'Manual' }, { value: 'auto', label: 'Auto send' }] }),
    onValueChange: value => setAutoSend(value === 'auto') });
  const sheetLayout = await mountSegmented({ root: el('sheet-layout'), label: 'Channels', layout: 'inline', onError: error => report(error.message),
    getState: () => ({ value: isFlipped(doc()) ? 'columns' : 'rows', options: [{ value: 'rows', label: 'In rows' }, { value: 'columns', label: 'In columns' }] }),
    onValueChange: value => turnSheet(value as Orientation) });
  const unitOf = (rowId: string) => doc().units.find(unit => unit.id === parseRowId(rowId).unitId);
  // A row Send can reach now: its unit is live, real or simulated, and has that channel. Presets for other rows wait.
  const rowLive = (rowId: string) => rowReady(observed, doc(), rowId);
  const seenRow = (rowId: string) => rowObservation(observed, unitOf(rowId), rowId);
  const pending = (rowId: string) => pendingFields(doc(), observed, rowId);
  // A unit's names cleared while it is not live wait for it (decision 43): changes not sent, counted and listed with the
  // settings staged for it, though nothing is sent for them (rows.ts, waitingClears).
  const clears = (rowId: string) => { const unit = parseRowId(rowId).channel === null ? unitOf(rowId) : undefined; return unit ? waitingClears(observed, unit) : []; };
  const changes = (rowId: string) => pending(rowId).length + clears(rowId).length;
  // What Send all would write now: staged settings on units that are live. Offline ones wait.
  const readyToSend = () => stagedRowIds(doc()).reduce((n, rowId) => n + (rowLive(rowId) ? pending(rowId).length : 0), 0);
  const sendBlocked = () => !!working || store.pending.length > 0 || store.invalid.size > 0;
  // Why a Send button is off, for its tooltip. A button nobody can press says why.
  const blockedReason = () => working?.kind === 'send' ? 'Wait for the send to finish' : working ? 'Wait for the refresh to finish' : store.invalid.size > 0 ? 'Correct the highlighted draft first' : store.pending.length > 0 ? 'Saving the plan first' : '';
  // The pressed button keeps its words and its look: `aria-busy` has Hubble draw its spinner and the button's own verb.
  function setBusy(node: HTMLButtonElement, on: boolean) { if (on) node.setAttribute('aria-busy', 'true'); else node.removeAttribute('aria-busy'); }
  /** What a control does, or why it cannot be pressed now, in Hubble's tooltip. */
  const setTitle = (node: HTMLElement, tip: string) => { if (tip) { if (node.dataset.hubbleTip !== tip) node.dataset.hubbleTip = tip; } else delete node.dataset.hubbleTip; };
  /** The number Hubble draws after a button's words. None is no number. */
  const setCount = (node: HTMLElement, count: number) => { if (count) node.dataset.hubbleCount = String(count); else delete node.dataset.hubbleCount; };
  const grids = new Map<SheetKind, Awaited<ReturnType<typeof createGrid>>>();
  const openGrid = () => grids.get(activeKind(doc()))!;
  const refreshGrid = () => grids.get(activeKind(doc()))?.refresh();
  let shownKind: SheetKind | 'gone' | undefined;
  // A tab's own window shows its tab alone: no pills and no worksheet bar.
  if (part !== null) { el('sheet-tabs').hidden = true; viewRow.hidden = true; }
  function showKind() {
    const kind = partGone() ? 'gone' : activeKind(doc());
    // With no FS-HDR in the plan the work area says so in place of the sheets, and with the tab gone it says that.
    const empty = kind !== 'gone' && doc().units.length === 0;
    el('empty').hidden = !empty; el('sheets').hidden = empty || kind === 'gone';
    if (kind === shownKind) return;
    shownKind = kind;
    for (const item of kinds) el('viewport-' + item).hidden = item !== kind;
    for (const node of document.querySelectorAll<HTMLElement>('#toolbar [data-for], .header-search [data-for]')) node.hidden = !node.dataset.for!.split(' ').includes(kind);
    // A tab's own window whose tab was removed says so, and shows nothing else.
    el('toolbar').hidden = kind === 'gone'; el('part-gone').hidden = kind !== 'gone';
    if (kind === 'gone') { details.close(); notSent.close(); }
  }
  // A tab's own window is named after its tab, and renamed with it.
  let titled: string | undefined;
  function nameWindow() {
    const name = part === null || partGone() ? undefined : doc().sheets.find(sheet => sheet.id === part)?.name;
    if (name === undefined || name === titled) return;
    titled = name;
    void client.setWindowTitle(name).catch(() => { if (titled === name) titled = undefined; });
  }
  function update() {
    showKind();
    textControls?.refresh(); sheetTabs.refresh(); drawViewTabs();
    const kind = activeKind(doc());
    sendMode.refresh(); sheetLayout.refresh();
    // A value a cell would not take is said by the cell and the status line, and by no toast: nothing failed. So is a
    // tab name that cannot be used. A toast says a save the workspace refused, or that another window changed the same
    // thing first.
    if (store.error !== lastSaveError) { lastSaveError = store.error; if (lastSaveError) tellRefusal(lastSaveError); }
    if (aside && store.epoch !== asideEpoch) aside = '';
    const staged = stagedRowIds(doc()), all = staged.reduce((n, rowId) => n + changes(rowId), 0);
    const inFlight = staged.reduce((n, rowId) => { const seen = observed.rows[rowId]; return n + new Set([...(unsent.get(rowId) ?? []).map(entry => entry.id), ...(seen?.queued ?? []), ...(seen?.sending ?? [])]).size; }, 0);
    const sendable = readyToSend(), sendBar = el<HTMLButtonElement>('send-all-bar'), sendingAll = working?.kind === 'send' && working.all, blocked = blockedReason();
    setBusy(sendBar, sendingAll); sendBar.disabled = sendingAll || sendBlocked() || sendable === 0; setCount(sendBar, sendable);
    setTitle(sendBar, sendingAll ? 'Sending to the FS-HDRs that are live' : blocked || (sendable ? 'Send ' + plural(sendable, 'setting') + ' that ' + (sendable === 1 ? 'is' : 'are') + ' not sent to the FS-HDRs that are live' : 'Nothing is waiting to send to a live FS-HDR'));
    // The header keeps the look the installed module has (owner decision 15): the units counted with the live and
    // simulated ones, or "offline" when none answers, and a green dot while any unit is live, grey while none is.
    const units = doc().units, simulatedCount = units.filter(unit => isSimulatedLive(observed, unit)).length, liveCount = units.filter(unit => isLive(observed, unit)).length - simulatedCount;
    const states = [liveCount ? liveCount + ' live' : '', simulatedCount ? simulatedCount + ' simulated' : ''].filter(Boolean).join(' · ');
    setText(el('fleet-status'), plural(units.length, 'unit') + ' / ' + (states || 'offline'));
    setTone(el('fleet-status'), liveCount + simulatedCount === 0 ? 'off' : 'healthy');
    // Hubble draws the status: the dot breathes while the units are being read again, and is still otherwise, a healthy
    // one included (owner decision 31), so the page needs no look of its own for it.
    el('fleet-status').toggleAttribute('data-busy', working?.kind === 'refresh');
    const unitCount = input('unit-count'); if (document.activeElement !== unitCount) unitCount.value = String(units.length);
    const refresh = el<HTMLButtonElement>('refresh-units'), refreshingAll = working?.kind === 'refresh' && working.all, reachable = units.some(unit => hostOf(unit) || isSimulated(unit));
    setBusy(refresh, refreshingAll); refresh.disabled = !!working || !reachable;
    setTitle(refresh, refreshingAll ? 'Reading every FS-HDR again' : working ? blocked : reachable ? 'Read every FS-HDR again' : 'Add an address in Setup first');
    setText(el('pending-count'), String(all)); el('pending-count').hidden = all === 0; el('pending-toggle').setAttribute('aria-label', all ? 'Not sent, ' + all : 'Not sent');
    if (kind === 'master') {
      const channels = rowsFor(doc(), observed, 'channels').filter(row => row.kind === 'channel'), editing = masterRows(doc(), observed).length;
      setText(el('master-summary'), 'Editing ' + editing + ' of ' + channels.length + ' channel' + (channels.length === 1 ? '' : 's'));
      const all = el<HTMLButtonElement>('master-all'), none = el<HTMLButtonElement>('master-none');
      all.disabled = editing === channels.length; setTitle(all, !channels.length ? 'There are no channels yet' : all.disabled ? 'Every channel is already selected' : '');
      none.disabled = editing === 0; setTitle(none, none.disabled ? 'No channel is selected' : '');
    }
    setText(saveStatus, store.error || (store.pending.length ? 'Saving' : store.invalid.size ? 'Correct the highlighted draft' : aside || 'Workspace saved'));
    setTone(saveStatus, store.error || store.invalid.size > 0 || aside ? 'failure' : '');
    // One name for a change its unit does not have yet, here as on the button and the cell: not sent.
    const waiting = all - staged.reduce((n, rowId) => n + (rowLive(rowId) ? pending(rowId).length : 0), 0);
    setText(pendingStatus, inFlight ? inFlight + ' sending · ' + Math.max(0, all - inFlight) + ' not sent' : !all ? 'Nothing waiting to send' : !waiting ? plural(all, 'change') + ' not sent'
      : (all > waiting ? plural(all - waiting, 'change') + ' not sent · ' : '') + waiting + ' waiting for ' + waitingFor(staged));
    setTone(pendingStatus, all > 0 ? 'attention' : '');
    nameWindow();
    if (details.isOpen()) renderDetails();
    if (notSent.isOpen()) renderPending();
    adoptNames();
  }
  // The plan keeps the last name and mode each unit reported, and a name cleared here follows a new one from its unit
  // (decision 39), never one Hubble sent it: the worker keeps beside a blank the name the unit has, or the name a send lands
  // with, whatever this window has heard yet (backend.ts, keptByWorker).
  const adoptNames = () => takeReported(store, () => reportedEdits(doc(), observed));
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, marks: Record<string, string> = {}, text?: string) => { const node = document.createElement(tag); for (const [name, value] of Object.entries(marks)) node.setAttribute(name, value); if (text !== undefined) node.textContent = text; return node; };
  // The two panels lie over the right edge of the work area. Hubble draws them, opens and closes them from their buttons,
  // and returns focus to the button. One shows at a time, since they share that edge.
  const detailBody = make('div', { id: 'detail-content' });
  const details = mountSidePanel({ root: el('work-area'), title: 'Setting details', body: detailBody, opener: el('details-toggle'), onError: error => report(error.message) });
  const pendingSummary = make('p', { 'data-hubble-dialog-text': '', id: 'pending-summary' }), pendingList = make('div', { 'data-hubble-list': '', role: 'list', 'aria-label': 'Changes not sent', id: 'pending-list' });
  const pendingBody = make('div', { class: 'pending-body' }), pendingButtons = make('div', { class: 'pending-actions' });
  const discardAll = make('button', { type: 'button', id: 'cancel-all', 'data-hubble-button': 'danger', 'data-hubble-key': 'cancel-all' }, 'Discard all');
  const sendAllPanel = make('button', { type: 'button', id: 'send-all', 'data-hubble-button': 'main', 'data-hubble-key': 'send-all', 'data-busy-verb': 'Sending' }, 'Send all');
  pendingBody.append(pendingSummary, pendingList); pendingButtons.append(discardAll, sendAllPanel);
  const notSent = mountSidePanel({ root: el('work-area'), title: 'Not sent', body: pendingBody, footer: pendingButtons, opener: el('pending-toggle'), onError: error => report(error.message) });
  // Hubble has opened or closed the panel by the time a press on its button reaches here: the page only fills it.
  el('details-toggle').addEventListener('click', () => { if (details.isOpen()) { notSent.close(); renderDetails(); } });
  el('pending-toggle').addEventListener('click', () => { if (notSent.isOpen()) { details.close(); renderPending(); } });
  // Built off the page, then only what differs from what is drawn is written.
  function renderDetails() { keepDrawn(detailBody, detailContent()); }
  function detailContent() {
    const panel = document.createElement('div'), say = (text: string) => panel.append(make('p', { 'data-hubble-dialog-text': '' }, text));
    const field = active && (active.columnId === 'unit-name' ? nameField : fieldById.get(active.columnId)), unit = active && unitOf(active.rowId);
    if (!active || !field || !unit) { say('Select a setting to see what the unit has and what is staged.'); return panel; }
    const seen = seenRow(active.rowId), limits = seen?.limits[field.id], staged = valueOf(doc(), active.rowId, field.id);
    // A name cleared in Hubble stays blank here, and the unit keeps its own, which it can't make blank (owner decision 28). The
    // range is the unit's, so it says so: beside a blank kept here, "Allowed 1 to 20 characters" read as Hubble's rule.
    const blank = field === nameField ? blankName(unit) : isBlank(doc(), active.rowId, field.id);
    if (!seen) { say('This FS-HDR isn’t live.'); return panel; }
    const list = make('div', { 'data-hubble-list': '', role: 'list', 'aria-label': field.label });
    list.append(make('div', { 'data-hubble-list-heading': '' }, field.label));
    const range = limits?.min !== undefined && limits.max !== undefined ? limits.min + ' to ' + limits.max + (limits.units ? ' ' + limits.units : '') + (limits.step ? ', steps of ' + limits.step : '') : limits?.maxLength !== undefined ? (limits.minLength ?? 0) + ' to ' + limits.maxLength + ' characters' : '';
    for (const [label, value] of [['Row', rowTitle(doc(), observed, active.rowId)], ['Unit has', seen.planned ? 'Not known until it connects' : displayValue(observed, seen, field, seen.values[field.id] ?? '') || 'Not reported'], ['Staged', staged ? displayValue(observed, seen, field, staged) : blank ? 'Blank here, not sent' : 'No change'], ...(range ? [['Unit allows', range]] : [])]) {
      const row = make('div', { 'data-hubble-list-row': '', role: 'listitem' }), trail = make('span', { 'data-hubble-list-trail': '' }), note = make('span', { 'data-hubble-list-note': '' });
      // What the unit reported is text a person copies out.
      note.append(make('span', { class: 'copied' }, value!)); trail.append(note); row.append(make('span', { 'data-hubble-list-label': '' }, label!), trail); list.append(row);
    }
    panel.append(list);
    for (const note of [seen?.locked[field.id], seen?.errors[field.id]]) if (note) say(note);
    return panel;
  }
  const groupNodes = new Map<string, { root: HTMLElement; name: HTMLElement; send: HTMLButtonElement; cancel: HTMLButtonElement }>();
  const itemNodes = new Map<string, { root: HTMLElement; setting: HTMLElement; status: HTMLElement; cancel: HTMLButtonElement }>();
  const button = (label: string, kind: 'other' | 'quiet', key: string, run: () => void) => { const node = make('button', { type: 'button', 'data-hubble-button': kind, 'data-hubble-key': key }, label); node.addEventListener('click', run); return node; };
  /** The unit that changes wait for, by name when it is one unit. */
  const waitingFor = (rowIds: string[], count = changes) => { const names = new Set(rowIds.filter(rowId => !rowLive(rowId) && count(rowId) > 0).map(rowId => { const unit = unitOf(rowId); return unit ? unitTitle(doc(), observed, unit) : 'an FS-HDR'; })); return names.size === 1 ? [...names][0]! : names.size + ' FS-HDRs'; };
  const addresses = (rowId: string) => [...pending(rowId).map(field => field.id), ...clears(rowId)].map(fieldId => ({ rowId, fieldId }));
  // The list is Hubble's: a heading for each row that has changes, with its Send and Discard, and a row for each change.
  function pendingGroup(rowId: string) {
    let node = groupNodes.get(rowId); if (node) return node;
    const root = make('div', { 'data-hubble-list-heading': '', 'data-row-id': rowId }), name = make('span', { class: 'pending-name' });
    const send = button('Send', 'other', 'send:' + rowId, () => void sendRows([rowId])), cancel = button('Discard', 'quiet', 'discard:' + rowId, () => discardChanges(addresses(rowId), cancel));
    send.dataset.busyVerb = 'Sending';
    root.append(name, send, cancel); node = { root, name, send, cancel }; groupNodes.set(rowId, node); return node;
  }
  function pendingItem(rowId: string, fieldId: string) {
    const key = rowId + '/' + fieldId; let node = itemNodes.get(key); if (node) return node;
    const root = make('div', { 'data-hubble-list-row': '', role: 'listitem', 'data-row-id': rowId, 'data-setting-id': fieldId }), setting = make('span', { 'data-hubble-list-label': '' }), trail = make('span', { 'data-hubble-list-trail': '' }), status = make('span', { 'data-hubble-list-note': '' });
    const cancel = button('Discard', 'quiet', 'discard:' + key, () => discardChanges([{ rowId, fieldId }], cancel));
    trail.append(status, cancel); root.append(setting, trail); node = { root, setting, status, cancel }; itemNodes.set(key, node); return node;
  }
  function renderPending() {
    const list = pendingList, nodes: HTMLElement[] = [], groupsSeen = new Set<string>(), items = new Set<string>();
    const blocked = sendBlocked(), why = blockedReason();
    let total = 0, ready = 0, blanks = 0;
    for (const rowId of stagedRowIds(doc())) {
      const waiting = pending(rowId), cleared = clears(rowId); if (!waiting.length && !cleared.length) continue;
      const unit = unitOf(rowId)!, online = rowLive(rowId), seen = seenRow(rowId), raw = observed.rows[rowId], name = rowTitle(doc(), observed, rowId);
      total += waiting.length + cleared.length; blanks += cleared.length; if (online) ready += waiting.length; groupsSeen.add(rowId);
      const group = pendingGroup(rowId); nodes.push(group.root);
      const where = isLive(observed, unit) ? (unitObservation(observed, unit)?.simulated ? 'Simulated' : 'Live') : waitingLabel(observed, unit);
      setText(group.name, name + ' · ' + (hostOf(unit) && !isSimulated(unit) ? hostOf(unit) + ' · ' : '') + where);
      const sendingRow = working?.kind === 'send' && !working.all && working.rows.has(rowId);
      setBusy(group.send, sendingRow); group.send.disabled = sendingRow || blocked || !online;
      setTitle(group.send, sendingRow ? '' : !online ? (isLive(observed, unit) ? name + ' is not on this FS-HDR in its mode' : unitTitle(doc(), observed, unit) + ' is offline. This sends when it connects') : why);
      group.send.setAttribute('aria-label', (sendingRow ? 'Sending all changes to ' : 'Send all changes to ') + name); group.cancel.setAttribute('aria-label', 'Discard all changes for ' + name);
      for (const field of waiting) {
        const key = rowId + '/' + field.id, item = pendingItem(rowId, field.id), sending = !!raw?.sending.includes(field.id);
        items.add(key); nodes.push(item.root);
        const queued = !!unsent.get(rowId)?.some(entry => entry.id === field.id) || !!raw?.queued.includes(field.id), failure = raw?.errors[field.id], current = seen?.values[field.id];
        const change = field.label + ': ' + (current ? displayValue(observed, seen, field, current) : online ? '(empty)' : 'no value') + ' → ' + displayValue(observed, seen, field, valueOf(doc(), rowId, field.id));
        // A unit that is live but in the other mode doesn't have this channel. Anything else waits for its unit to connect.
        const words = sending ? 'Sending' : queued ? 'Next to send' : failure ?? (online ? '' : isLive(observed, unit) ? 'Not on this FS-HDR in ' + (unitObservation(observed, unit)?.mode ?? 'its mode') : sendsAfter(doc(), observed, unit));
        setText(item.setting, change); setText(item.status, words); item.status.hidden = !words;
        // The row is as wide as the panel: the pointer and the keyboard are told the whole of a long change or reason.
        setTitle(item.root, words ? change + '. ' + words : change);
        setTone(item.status, !sending && !queued && failure ? 'failure' : '');
        item.cancel.disabled = sending; setTitle(item.cancel, sending ? 'Already being sent' : ''); item.cancel.setAttribute('aria-label', 'Discard ' + field.label + ' for ' + name);
      }
      // A name cleared while its unit is not live: nothing is sent for it, and it stays blank when the unit connects.
      for (const fieldId of cleared) {
        const key = rowId + '/' + fieldId, item = pendingItem(rowId, fieldId), label = (fieldId === 'unit-name' ? nameField : fieldById.get(fieldId))?.label ?? fieldId;
        items.add(key); nodes.push(item.root);
        // Its words are no longer than a staged setting's ("Sends after FS-HDR 1 connects"), so the row is no wider than theirs.
        const change = label + ': no value → blank', words = 'Waits for ' + unitTitle(doc(), observed, unit);
        setText(item.setting, change); setText(item.status, words); item.status.hidden = false;
        setTitle(item.root, change + '. ' + words); setTone(item.status, '');
        item.cancel.disabled = false; setTitle(item.cancel, ''); item.cancel.setAttribute('aria-label', 'Discard ' + label + ' for ' + name);
      }
    }
    // A row that leaves the list (sent, discarded) may hold the keyboard focus. Focus then goes to the row that takes its place,
    // or to the Not sent button when the list is empty, never to the page.
    const focused = document.activeElement, leaving = [...groupNodes].filter(([id]) => !groupsSeen.has(id)).map(([, node]) => node.root).concat([...itemNodes].filter(([key]) => !items.has(key)).map(([, node]) => node.root));
    const lost = leaving.find(root => root.contains(focused)), place = lost ? [...list.children].filter(child => !leaving.includes(child as HTMLElement) || child === lost).indexOf(lost) : -1;
    for (const [id, node] of groupNodes) if (!groupsSeen.has(id)) { node.root.remove(); groupNodes.delete(id); }
    for (const [key, node] of itemNodes) if (!items.has(key)) { node.root.remove(); itemNodes.delete(key); }
    nodes.forEach((node, index) => { if (list.children[index] !== node) list.insertBefore(node, list.children[index] ?? null); });
    if (lost) ([...nodes.slice(place), ...nodes.slice(0, place).reverse()].flatMap(node => [...node.querySelectorAll<HTMLButtonElement>('button')]).find(node => !node.disabled && node.getAttribute('aria-busy') !== 'true') ?? panelClose()).focus();
    const presets = total - ready - blanks, rowIds = stagedRowIds(doc());
    setText(pendingSummary, (!total ? 'Nothing is waiting to send.' : (presets || blanks ? (ready ? plural(ready, 'setting') + ' not sent. ' : '') + (presets ? plural(presets, 'setting') + ' waiting for ' + waitingFor(rowIds, rowId => pending(rowId).length) + ' to connect, then ' + (presets === 1 ? 'it goes' : 'they go') + ' with Send. ' : '')
      + (blanks ? plural(blanks, 'blank name') + ' ' + (blanks === 1 ? 'waits' : 'wait') + ' for ' + waitingFor(rowIds, rowId => clears(rowId).length) + ' to connect, and ' + (blanks === 1 ? 'stays' : 'stay') + ' blank then. ' : '') : plural(total, 'setting') + ' not sent. ')
      + (autoSendOn(doc()) ? 'New edits send as you commit them. These stay here until you press Send.' : ready && !presets ? 'Nothing goes to an FS-HDR until you press Send.' : '')));
    const sendingAll = working?.kind === 'send' && working.all;
    setBusy(sendAllPanel, sendingAll); setCount(sendAllPanel, ready); sendAllPanel.disabled = sendingAll || blocked || ready === 0;
    setTitle(sendAllPanel, sendingAll ? '' : why || (ready ? '' : total > blanks ? 'These send when their FS-HDR connects' : total ? 'A blank name is not sent' : 'Nothing is waiting to send'));
    discardAll.disabled = total === 0; setTitle(discardAll, total ? 'Clear every change that is not sent. Undo brings them back.' : 'Nothing to discard');
  }
  // When the list empties under the keyboard, focus goes to the button that opened the panel.
  const panelClose = () => el('pending-toggle');
  // Discard takes a change out of the queue and clears it from the plan, as one Undo step, and Hubble's toast offers that Undo.
  // The setting being written at that moment has already gone, so its button is off.
  function discardChanges(items: { rowId: string; fieldId: string }[], pressed: HTMLElement) {
    const edits: CellEdit[] = [];
    for (const rowId of new Set(items.map(item => item.rowId))) {
      const ids = items.filter(item => item.rowId === rowId).map(item => item.fieldId), raw = observed.rows[rowId];
      if (unsent.has(rowId)) unsent.set(rowId, unsent.get(rowId)!.filter(entry => !ids.includes(entry.id)));
      if (rowWork.has(rowId)) void client.call('cancel-send', { rowId, fieldIds: ids }).catch(() => {});
      // A name waiting for its unit is taken back: the unit's own again (rows.ts, clearTakenBack).
      const unit = unitOf(rowId), cleared = clears(rowId);
      for (const fieldId of ids) {
        if (unit && cleared.includes(fieldId)) { edits.push(...clearTakenBack(doc(), unit, fieldId)); continue; }
        const value = valueOf(doc(), rowId, fieldId); if (value && !raw?.sending.includes(fieldId)) edits.push({ rowId, columnId: fieldId, value: '', expected: value });
      }
    }
    if (!edits.length) { update(); return; }
    if (!store.submit({ kind: 'edit', edits })) return;
    const step = store.undo.at(-1);
    // A row's own Discard leaves with its row, and the list moves focus on (renderPending). Discard all goes off instead.
    if ((pressed as HTMLButtonElement).disabled && document.activeElement === pressed) panelClose().focus();
    // Undo puts back exactly this step, and only while it is still the newest one.
    void showToast({ title: plural(edits.length, 'change') + ' discarded', undo: () => { if (store.undo.at(-1) === step) store.history(false); } }).catch(error => console.error('Discarded changes', error));
  }
  // Hubble's form in a dialog. An address that cannot be used stays typed, with the reason under it.
  async function showDialog() {
    let added: Unit | undefined;
    const given = await promptForm({
      title: 'Add FS-HDR', message: 'Its name is read from the unit once it answers.', submitLabel: 'Add FS-HDR', busyVerb: 'Adding',
      fields: [{ id: 'host', label: 'Host / IP', placeholder: '192.0.2.201', required: true, validate(value) {
        const host = String(value).trim();
        return !validHost(host) ? 'Enter a hostname or an IPv4 address, with an optional port' : doc().units.some(unit => hostOf(unit) === host) ? 'That address is already in Setup' : null;
      } }],
      onSubmit(values) {
        const unit = newUnit(crypto.randomUUID(), 'FS-HDR ' + (doc().units.length + 1), String(values.host).trim());
        const operation: Mutation = { kind: 'units', add: [unit], remove: [] };
        // A unit the plan cannot take is said once, in the dialog, which stays open: it is checked before it is asked for.
        applyMutation(store.document, operation);
        if (!store.submit(operation)) throw Error(store.error || 'The FS-HDR could not be added. Try again.');
        added = unit;
      },
    });
    if (given && added && activeKind(doc()) === 'setup') openGrid().select({ rowId: added.id, columnId: 'unit-host' });
  }
  // The open tab's sheet has to be on screen before its grid draws, because the grid measures its own headers.
  showKind(); store.subscribe(showKind);
  for (const kind of kinds) grids.set(kind, await createGrid({
    kind, table: el<HTMLTableElement>('grid-' + kind), viewport: el('viewport-' + kind), columnEditor: el('columns-' + kind), search: el('search-' + kind), store,
    observed: () => observed, onSelect: address => { if (activeKind(doc()) === kind) { active = address; update(); } },
    zoomControl: el('zoom-' + kind),
    onRefresh: unitId => void refreshUnits([unitId]),
    onEdited: autoSend,
    onLive: sendLive,
    onRemove: unitId => { const unit = doc().units.find(item => item.id === unitId); if (unit) store.submit({ kind: 'units', add: [], remove: [clone(unit)] }); },
    onError: report,
  }));
  // Hubble draws the open tab's sheet at its text size: a press at once, before the size is saved with the tab's layout, and
  // the saved size at every refresh, after an Undo or a refused save. A tab with no size of its own is at Hubble's.
  textControls = await mountSpreadsheetToolbar({ root: el('text-size'), sheet: kinds.map(kind => el<HTMLTableElement>('grid-' + kind)), textSize: {
    get: () => doc().view.textSize ?? openGrid().metrics().baseTextSize,
    onChange(textSize) { store.submit(layoutChange({ ...clone(doc().view), textSize })); },
  } });
  store.subscribe(update);
  let disposed = false;
  // Every open copy of this page, in any window, follows what the others save.
  const follow = followSaved(store, async () => await client.call('snapshot') as unknown as Snapshot);
  const stop = client.subscribe(state => {
    if (disposed || !state || typeof state !== 'object' || Array.isArray(state)) return;
    const values = (state as { values?: Reply & { revision?: unknown } }).values;
    if (!values || typeof values !== 'object') return;
    adopt(values);
    refreshGrid(); update();
    follow.saw(values.revision);
  });
  const failureOf = (rowId: string, error: unknown) => rowTitle(doc(), observed, rowId) + ': ' + (error instanceof Error ? error.message : 'The FS-HDR did not take the change.');
  function finish(messages: string[], what: string) { working = undefined; refreshGrid(); update(); reportAll(messages, what); }
  // Everything for one row runs in order. Different rows run side by side, and the worker writes to each unit one setting at a time.
  const rowWork = new Map<string, Promise<void>>();
  function onRow(rowId: string, job: () => Promise<void>): Promise<void> {
    const run = (rowWork.get(rowId) ?? Promise.resolve()).then(job);
    rowWork.set(rowId, run);
    void run.finally(() => { if (rowWork.get(rowId) === run) rowWork.delete(rowId); });
    return run;
  }
  // A value the unit has confirmed stops being staged, so the sheet goes back to showing what the unit reports.
  function dropConfirmed(rowId: string, verified: readonly { id: string; value: string }[] = []) {
    const seen = seenRow(rowId), open = openGrid().editing;
    if (!seen) return;
    store.confirm(pendingFieldsOrStaged(rowId).filter(field => {
      const value = valueOf(doc(), rowId, field.id);
      // A cell open in Hubble's editor keeps its staged value until the edit is done.
      if (!value || (open?.rowId === rowId && open.columnId === field.id) || unsent.get(rowId)?.some(entry => entry.id === field.id)) return false;
      return value === seen.values[field.id] || verified.some(entry => entry.id === field.id && entry.value === value);
    }).map(field => ({ rowId, columnId: field.id, value: '', expected: valueOf(doc(), rowId, field.id) })));
  }
  const pendingFieldsOrStaged = (rowId: string): Field[] => Object.keys((parseRowId(rowId).channel === null ? unitOf(rowId)?.values : unitOf(rowId)?.channels?.[String(parseRowId(rowId).channel)]) ?? {}).flatMap(id => fieldById.has(id) ? [fieldById.get(id)!] : []);
  async function refreshUnits(unitIds?: string[]) {
    if (working) return;
    working = { kind: 'refresh', all: !unitIds, rows: new Set() }; report(''); update();
    const messages: string[] = [];
    try { adopt(await client.call('refresh', unitIds ? { unitIds } : {}) as unknown as Reply); for (const rowId of stagedRowIds(doc())) dropConfirmed(rowId); }
    catch (error) { messages.push(error instanceof Error ? error.message : 'Refresh failed.'); }
    finish(messages, 'FS-HDRs could not be read');
  }
  // Hubble refuses a page's 33rd request in flight, so Send all to 40 channels at once lost the last few. Sends take turns
  // through a few lanes, which also leaves room for saves, the change watch and slider moves.
  const sendLanes = 12, laneQueue: (() => void)[] = [];
  let lanesBusy = 0;
  async function inLane<T>(job: () => Promise<T>): Promise<T> {
    if (lanesBusy >= sendLanes) await new Promise<void>(resolve => laneQueue.push(resolve)); else lanesBusy++;
    try { return await job(); } finally { const next = laneQueue.shift(); if (next) next(); else lanesBusy--; }
  }
  // Each unit takes one setting at a time, so rows go out a unit at a time in turn: one from each unit, then the next.
  function byUnitInTurn(rowIds: string[]): string[] {
    const byUnit = new Map<string, string[]>();
    for (const rowId of rowIds) { const unitId = parseRowId(rowId).unitId; byUnit.set(unitId, [...byUnit.get(unitId) ?? [], rowId]); }
    const lists = [...byUnit.values()], out: string[] = [];
    for (let index = 0; out.length < rowIds.length; index++) for (const list of lists) if (list[index] !== undefined) out.push(list[index]!);
    return out;
  }
  // A slider being dragged, or a held − / +, with Auto send on. One request at a time; whatever arrived meanwhile goes next,
  // newest value only, so a long drag never piles up behind the unit.
  let liveWaiting = new Map<string, LiveWrite>(), liveFinal = false, liveBusy = false, liveFailure = '';
  function sendLive(writes: LiveWrite[], final: boolean): boolean {
    if (!autoSendOn(doc())) return false;
    for (const write of writes) liveWaiting.set(write.rowId + '/' + write.fieldId, write);
    liveFinal ||= final;
    void pumpLive();
    return true;
  }
  async function pumpLive() {
    if (liveBusy || !liveWaiting.size) return;
    liveBusy = true;
    const writes = [...liveWaiting.values()], final = liveFinal;
    liveWaiting = new Map(); liveFinal = false;
    try {
      const reply = await client.call('live', ModuleFrontendValueSchema.parse({ writes, final })) as unknown as { outcomes?: { status: string; message?: string }[] };
      const failed = reply.outcomes?.find(outcome => outcome.status === 'failed')?.message ?? '';
      // One message per problem, not one per step of the drag.
      if (failed && failed !== liveFailure) report(failed);
      liveFailure = failed;
    } catch (error) { const message = error instanceof Error ? error.message : 'The FS-HDR did not take the change.'; if (message !== liveFailure) report(message); liveFailure = message; }
    finally { liveBusy = false; }
    if (final && !liveWaiting.size) liveFailure = '';
    void pumpLive();
  }
  async function drainSends(rowId: string, messages: string[]) {
    await store.whenSaved();
    try {
      for (let waiting = unsent.get(rowId) ?? []; waiting.length; waiting = unsent.get(rowId) ?? []) {
        // The worker sends what the workspace has saved, so a quick second edit waits for its own save before it goes.
        await store.whenSaved(); waiting = unsent.get(rowId) ?? [];
        if (!unitOf(rowId) || !waiting.length) break;
        unsent.set(rowId, waiting.slice(32));
        // A save that failed or a newer edit means this is no longer the value to send.
        const batch = waiting.slice(0, 32).filter(entry => valueOf(doc(), rowId, entry.id) === entry.value && !store.invalid.has(rowId + '/' + entry.id));
        if (!batch.length) continue;
        const reply = await inLane(() => client.call('send', { rowId, fieldIds: batch.map(entry => entry.id) })) as unknown as Reply & { outcomes?: { fieldId: string; status: string; message?: string }[]; confirmed?: Record<string, string> };
        // Replies to Send all arrive one after another, so the sheet draws once a frame rather than for each of them.
        openGrid().batch(() => {
          adopt(reply);
          for (const outcome of reply.outcomes ?? []) if (outcome.status === 'failed') messages.push(rowTitle(doc(), observed, rowId) + ', ' + (fieldById.get(outcome.fieldId)?.label ?? 'Setting') + ': ' + outcome.message);
          // Only a value the unit confirmed stops being staged. If the worker sent an older saved value, this one is sent next time round.
          dropConfirmed(rowId, batch.filter(entry => reply.confirmed?.[entry.id] === entry.value));
          for (const entry of batch) if (reply.confirmed?.[entry.id] !== undefined && reply.confirmed[entry.id] !== entry.value && valueOf(doc(), rowId, entry.id) === entry.value) unsent.set(rowId, [...(unsent.get(rowId) ?? []).filter(item => item.id !== entry.id), entry]);
        });
        update();
      }
    } catch (error) { if (unitOf(rowId)) messages.push(failureOf(rowId, error)); }
    finally { unsent.delete(rowId); }
    openGrid().refreshSoon(); update();
  }
  function queueSend(rowId: string, entries: { id: string; value: string }[], messages: string[]): Promise<void> {
    unsent.set(rowId, [...(unsent.get(rowId) ?? []).filter(entry => !entries.some(next => next.id === entry.id)), ...entries]);
    return onRow(rowId, () => drainSends(rowId, messages));
  }
  async function sendRows(rowIds: string[], all = false) {
    if (working || !rowIds.length) return;
    working = { kind: 'send', all, rows: new Set(rowIds) }; report('');
    const messages: string[] = [];
    const runs = byUnitInTurn(rowIds).map(rowId => queueSend(rowId, pending(rowId).map(field => ({ id: field.id, value: valueOf(doc(), rowId, field.id) })), messages));
    update();
    await Promise.all(runs);
    finish(messages, 'settings were not sent');
  }
  // Only the edit just committed goes. Anything staged earlier stays in the list, and Undo never sends.
  // One Master edit is one commit, so every ticked channel it touched goes together.
  function autoSend(edits: CellEdit[]) {
    if (!autoSendOn(doc())) return;
    const messages: string[] = [], runs: Promise<void>[] = [];
    for (const rowId of byUnitInTurn([...new Set(edits.map(edit => edit.rowId))])) {
      const entries = edits.filter(edit => edit.rowId === rowId && edit.value && fieldById.has(edit.columnId)).map(edit => ({ id: edit.columnId, value: edit.value }));
      if (entries.length && rowLive(rowId)) runs.push(queueSend(rowId, entries, messages));
    }
    if (!runs.length) return;
    update();
    void Promise.all(runs).then(() => reportAll(messages, 'settings were not sent'));
  }
  // The worker holds a connection to every unit whether or not this page is open. While it is open the page waits on the worker,
  // so a change made at a unit shows straight away.
  async function followChanges() {
    while (!disposed) {
      try {
        const before = newestState, reply = await client.call('changes', { after: newestState }) as unknown as Reply & { revision?: unknown };
        adopt(reply);
        if (newestState !== before) { refreshGrid(); update(); }
      } catch { await new Promise(resolve => setTimeout(resolve, 1000)); }
    }
  }
  for (const id of ['add-unit', 'empty-add']) el(id).addEventListener('click', () => void showDialog().catch(error => report(error instanceof Error ? error.message : String(error))));
  const countInput = input('unit-count');
  countInput.addEventListener('change', async () => {
    const have = doc().units.length;
    try {
      const operation = setUnitCount(doc(), countInput.value === '' ? NaN : Number(countInput.value), () => crypto.randomUUID());
      if (!operation) return;
      const filled = operation.remove.filter(unitHasData);
      if (!filled.length) { store.submit(operation); return; }
      // Units that hold an address or settings go only after Hubble's own question. Anything but its confirm button keeps them.
      const names = filled.map(unit => shownName(observed, unit) || hostOf(unit) || numberedName(doc().units, unit)).join(', '), many = operation.remove.length !== 1;
      const sure = await confirm({ title: 'Remove ' + plural(operation.remove.length, 'FS-HDR') + '?', message: 'This takes the last ' + (many ? operation.remove.length + ' FS-HDRs' : 'FS-HDR') + ' out of the plan, with ' + (many ? 'their addresses' : 'its address') + ' and settings that are not sent. Filled in: ' + names + '. Undo brings ' + (many ? 'them' : 'it') + ' back.', confirmLabel: many ? 'Remove FS-HDRs' : 'Remove FS-HDR', danger: true });
      // The plan may have changed while the question was open; the count is worked out again from what it holds now.
      if (sure && doc().units.length === have) store.submit(operation); else countInput.value = String(doc().units.length);
      countInput.focus();
    // A count the plan cannot hold is no failure: the box goes back to what it had and the status line says the range.
    } catch (error) { sayAside(error instanceof Error ? error.message : String(error)); countInput.value = String(have); }
  });
  countInput.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); countInput.blur(); } });
  el('refresh-units').addEventListener('click', () => void refreshUnits());
  const sendAll = () => void sendRows(stagedRowIds(doc()).filter(rowId => rowLive(rowId) && pending(rowId).length > 0), true);
  sendAllPanel.addEventListener('click', sendAll); el('send-all-bar').addEventListener('click', sendAll);
  discardAll.addEventListener('click', () => discardChanges(stagedRowIds(doc()).flatMap(addresses), discardAll));
  const selectMaster = (selected: string[]) => store.submit({ kind: 'master', selected, expected: masterSelection(doc()) }, false);
  el('master-all').addEventListener('click', () => selectMaster(rowsFor(doc(), observed, 'channels').filter(row => row.kind === 'channel').map(row => row.id)));
  el('master-none').addEventListener('click', () => selectMaster([]));
  for (const [id, expanded] of [['expand-all', true], ['collapse-all', false]] as const) el(id).addEventListener('click', () => { const view = clone(doc().view); view.expanded = Object.fromEntries(groupsOf(scopeOf(activeKind(doc()))).map(g => [g.id, expanded])); store.submit(layoutChange(view)); });
  el('loading').hidden = true; update(); refreshGrid();
  delete el('app').dataset.starting;
  void followChanges();
  const first = rowsFor(doc(), observed, activeKind(doc())).find(row => row.kind !== 'master');
  if (first && !partGone()) openGrid().select({ rowId: first.id, columnId: activeKind(doc()) === 'setup' ? 'unit-name' : 'row-unit' });
  window.addEventListener('pagehide', () => { disposed = true; follow.dispose(); stop(); for (const grid of grids.values()) grid.dispose(); textControls?.dispose(); sheetTabs.dispose(); sendMode.dispose(); sheetLayout.dispose(); details.dispose(); notSent.dispose(); attached.dispose(); client.dispose(); }, { once: true });
} catch (error) {
  // Nothing on the page works without the workspace, so the page says what went wrong and offers to start again.
  el('loading').hidden = true; saveStatus.textContent = 'Workspace unavailable'; setTone(saveStatus, 'failure');
  el('fleet-status').textContent = 'Workspace unavailable'; el('fleet-status').removeAttribute('data-busy'); setTone(el('fleet-status'), 'failure');
  for (const node of [el('view-tabs'), el('toolbar'), el('sheet-tabs'), el('empty'), el('header-actions'), el('sheets')]) node.hidden = true;
  delete el('app').dataset.starting;
  el('work-area').append((el('start-failed-state') as HTMLTemplateElement).content.cloneNode(true));
  el('start-failed-reason').textContent = error instanceof Error && error.message ? error.message : 'The workspace did not answer.';
  el('start-retry').addEventListener('click', () => location.reload());
  el('start-retry').focus();
}
