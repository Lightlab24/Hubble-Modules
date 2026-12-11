import { connectModuleFrontend, ModuleFrontendValueSchema } from '@hubble/module-sdk/frontend';
import { mountSpreadsheetSheets, mountSpreadsheetToolbar, type SpreadsheetAddress } from '@hubble/module-sdk/spreadsheet-controls';
import { confirm, mountSegmented, showToast, type ToastHandle } from '@hubble/module-sdk/controls';
import { activeKind, activeSheet, activeSheetId, addSheet, autoSendOn, clone, fieldById, groupsOf, isFlipped, isSimulated, masterSelection, moveSheet, nameField, newUnit, parseRowId, removeSheet, renameSheet, scopeOf, setOrientation, setUnitCount, sheetList, unitHasData, validHost, valueOf, viewChange, type CellEdit, type Field, type Mutation, type Orientation, type SheetKind, type Unit, type View } from './model.js';
import { displayValue, fromWire, hostOf, isLive, isSimulatedLive, masterRows, pendingFields, reportedEdits, rowObservation, rowReady, rowTitle, rowsFor, sendsAfter, shownName, stagedRowIds, unitObservation, waitingLabel } from './rows.js';
import { DraftStore, followSaved, takeReported, type SaveReceipt } from './draft-store.js';
import { createGrid, type LiveWrite } from './ui-grid.js';
import type { Observed, WireObserved } from './backend.js';
import './frontend.css';
import modulePackage from '../package.json' with { type: 'json' };

type Reply = Partial<WireObserved> & { sequence?: number };
type Snapshot = SaveReceipt & Reply;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
// The header shows this build's version beside the module's name.
el('app-version').textContent = `v${modulePackage.version}`;
const saveStatus = el<HTMLOutputElement>('save-status'), pendingStatus = el('pending-status');
const dialog = el<HTMLDialogElement>('unit-dialog'), form = el<HTMLFormElement>('unit-form');
const input = (id: string) => el<HTMLInputElement>(id);
// The page is drawn again on every update from the units. Writing text again, even the same text, replaces it,
// which drops a highlight on it: so text is written only where it differs from what is drawn.
const setText = (node: Element, value: string) => { if (node.textContent !== value) node.textContent = value; };
/** Makes `drawn` hold what `wanted` holds (elements without attributes), leaving alone every text that is already right. */
function keepDrawn(drawn: Element, wanted: Element) {
  const next = [...wanted.childNodes]; let index = 0;
  for (; index < next.length; index++) {
    const now = drawn.childNodes[index], other = next[index]!;
    if (!now || now.nodeName !== other.nodeName) break;
    if (now instanceof Element) keepDrawn(now, other as Element);
    else if (now.nodeValue !== other.nodeValue) now.nodeValue = other.nodeValue;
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
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');
try {
  const client = await connectModuleFrontend(window);
  const initial = await client.call('snapshot') as unknown as Snapshot;
  adopt(initial);
  const store = new DraftStore(initial, async (operation: Mutation) => {
    const reply = await client.call('save', ModuleFrontendValueSchema.parse({ operation })) as unknown as Snapshot;
    adopt(reply); return reply;
  });
  // A window HubDash opened for one tab shows that tab alone, whichever tab the page has open elsewhere, and never changes
  // which tab that is: no tab strip, and its layout changes stay on its own tab (see showSheet).
  const part = client.view;
  store.sheet = part;
  const doc = () => store.shown;
  const layoutChange = (view: View) => viewChange(doc(), view, part !== null);
  const partGone = () => part !== null && !store.document.sheets.some(sheet => sheet.id === part);
  const textControls = await mountSpreadsheetToolbar({ root: el('text-size'), textSize: {
    get: () => doc().view.textSize ?? 13,
    onChange(textSize) { store.submit(layoutChange({ ...clone(doc().view), textSize })); },
  } });
  const submitSheets = (operation: Mutation | null, refusal: string) => { if (operation) store.submit(operation); else report(refusal); };
  const sheetTabs = await mountSpreadsheetSheets({
    root: el('sheet-tabs'),
    getState() { const list = sheetList(doc()); return { sheets: list.map(({ id, name }) => ({ id, name })), activeSheetId: activeSheetId(doc()), counts: new Map(list.map(sheet => [sheet.id, rowsFor(doc(), observed, sheet.kind).filter(row => row.kind !== 'master').length])) }; },
    onSelect(sheetId) { if (part === null && sheetId !== activeSheetId(doc())) store.submit({ kind: 'select-sheet', sheetId }, false); },
    onCreate: name => store.submit(addSheet(doc(), crypto.randomUUID(), name)),
    onRename: (sheetId, name) => submitSheets(renameSheet(doc(), sheetId, name), 'Setup and Master keep their names.'),
    onRemove: sheetId => submitSheets(removeSheet(doc(), sheetId), 'Setup and Master can’t be removed.'),
    onReorder: (sheetId, beforeId) => { const operation = moveSheet(doc(), sheetId, beforeId); if (operation) store.submit(operation); else sheetTabs.refresh(); },
  });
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
  // What Send all would write now: staged settings on units that are live. Offline ones wait.
  const readyToSend = () => stagedRowIds(doc()).reduce((n, rowId) => n + (rowLive(rowId) ? pending(rowId).length : 0), 0);
  const sendBlocked = () => !!working || store.pending.length > 0 || store.invalid.size > 0;
  // Why a Send button is off, for its tooltip. A button nobody can press says why.
  const blockedReason = () => working?.kind === 'send' ? 'Wait for the send to finish' : working ? 'Wait for the refresh to finish' : store.invalid.size > 0 ? 'Correct the highlighted draft first' : store.pending.length > 0 ? 'Saving the plan first' : '';
  // The pressed button keeps its look and can still take focus: `aria-busy` has Hubble run its line along it, and a press does nothing.
  function setBusy(node: HTMLButtonElement, on: boolean) { if (on) node.setAttribute('aria-busy', 'true'); else node.removeAttribute('aria-busy'); }
  const setTitle = (node: HTMLElement, title: string) => { if (node.title !== title) node.title = title; };
  const grids = new Map<SheetKind, Awaited<ReturnType<typeof createGrid>>>();
  const openGrid = () => grids.get(activeKind(doc()))!;
  const refreshGrid = () => grids.get(activeKind(doc()))?.refresh();
  let shownKind: SheetKind | 'gone' | undefined;
  if (part !== null) el('sheet-tabs').hidden = true;
  function showKind() {
    const kind = partGone() ? 'gone' : activeKind(doc());
    if (kind === shownKind) return;
    shownKind = kind;
    for (const item of kinds) el('viewport-' + item).hidden = item !== kind;
    for (const node of document.querySelectorAll<HTMLElement>('.toolbar [data-for], .header-search [data-for]')) node.hidden = !node.dataset.for!.split(' ').includes(kind);
    // A tab's own window whose tab was removed says so, and shows nothing else.
    document.querySelector<HTMLElement>('.toolbar')!.hidden = kind === 'gone'; el('part-gone').hidden = kind !== 'gone';
    if (kind === 'gone') { el('setting-details').hidden = true; el('pending-sends').hidden = true; }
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
    textControls.refresh(); sheetTabs.refresh();
    const kind = activeKind(doc());
    sendMode.refresh(); sheetLayout.refresh();
    if (store.error !== lastSaveError) { lastSaveError = store.error; if (lastSaveError) report(lastSaveError); }
    const staged = stagedRowIds(doc()), all = staged.reduce((n, rowId) => n + pending(rowId).length, 0);
    const inFlight = staged.reduce((n, rowId) => { const seen = observed.rows[rowId]; return n + new Set([...(unsent.get(rowId) ?? []).map(entry => entry.id), ...(seen?.queued ?? []), ...(seen?.sending ?? [])]).size; }, 0);
    const sendable = readyToSend(), sendBar = el<HTMLButtonElement>('send-all-bar'), sendingAll = working?.kind === 'send' && working.all, blocked = blockedReason();
    setBusy(sendBar, sendingAll); sendBar.disabled = !sendingAll && (sendBlocked() || sendable === 0);
    setText(el('send-all-bar-label'), sendingAll ? 'Sending' : 'Send all'); setText(el('send-all-bar-count'), String(sendable)); el('send-all-bar-count').hidden = sendable === 0;
    setTitle(sendBar, sendingAll ? 'Sending to the FS-HDRs that are live' : blocked || (sendable ? 'Send ' + plural(sendable, 'setting') + ' that ' + (sendable === 1 ? 'is' : 'are') + ' not sent to the FS-HDRs that are live' : 'Nothing is waiting to send to a live FS-HDR'));
    // Every unit is counted in words: live, simulated, and the ones that do not answer. The dot says the same, never alone.
    const units = doc().units, simulatedCount = units.filter(unit => isSimulatedLive(observed, unit)).length, liveCount = units.filter(unit => isLive(observed, unit)).length - simulatedCount;
    const away = units.filter(unit => !isLive(observed, unit)).map(unit => unitObservation(observed, unit)?.state ?? (isSimulated(unit) || hostOf(unit) ? 'connecting' : 'unset')), count = (state: string) => away.filter(item => item === state).length;
    const offlineCount = count('offline'), otherCount = away.length - offlineCount - count('connecting') - count('unset');
    const states = [liveCount ? liveCount + ' live' : '', simulatedCount ? simulatedCount + ' simulated' : '', offlineCount ? offlineCount + ' offline' : '', count('connecting') ? count('connecting') + ' connecting' : '', count('unset') ? count('unset') + ' with no address' : '', otherCount ? otherCount + ' not connected' : ''].filter(Boolean).join(' · ');
    setText(el('fleet-status'), units.length ? plural(units.length, 'unit') + ' · ' + states : 'No units');
    el('fleet-status').parentElement!.dataset.ready = liveCount + simulatedCount === 0 ? 'off' : offlineCount ? 'attention' : 'healthy';
    const unitCount = input('unit-count'); if (document.activeElement !== unitCount) unitCount.value = String(units.length);
    const refresh = el<HTMLButtonElement>('refresh-units'), refreshingAll = working?.kind === 'refresh' && working.all, reachable = units.some(unit => hostOf(unit) || isSimulated(unit));
    setBusy(refresh, refreshingAll); refresh.disabled = !refreshingAll && (!!working || !reachable); setText(el('refresh-label'), refreshingAll ? 'Refreshing' : 'Refresh all');
    setTitle(refresh, refreshingAll ? 'Reading every FS-HDR again' : working ? blocked : reachable ? 'Read every FS-HDR again' : 'Add an address in Setup first');
    setText(el('pending-count'), String(all)); el('pending-count').hidden = all === 0; el('pending-toggle').dataset.pending = String(all > 0);
    if (kind === 'master') {
      const channels = rowsFor(doc(), observed, 'channels').filter(row => row.kind === 'channel'), editing = masterRows(doc(), observed).length;
      setText(el('master-summary'), 'Editing ' + editing + ' of ' + channels.length + ' channel' + (channels.length === 1 ? '' : 's'));
      const all = el<HTMLButtonElement>('master-all'), none = el<HTMLButtonElement>('master-none');
      all.disabled = editing === channels.length; setTitle(all, !channels.length ? 'There are no channels yet' : all.disabled ? 'Every channel is already selected' : '');
      none.disabled = editing === 0; setTitle(none, none.disabled ? 'No channel is selected' : '');
    }
    setText(saveStatus, store.error || (store.pending.length ? 'Saving…' : store.invalid.size ? 'Correct the highlighted draft' : 'Workspace saved'));
    saveStatus.dataset.error = String(!!store.error || store.invalid.size > 0);
    // One name for a change its unit does not have yet, here as on the button and the cell: not sent.
    const waiting = all - staged.reduce((n, rowId) => n + (rowLive(rowId) ? pending(rowId).length : 0), 0);
    setText(pendingStatus, inFlight ? inFlight + ' sending · ' + Math.max(0, all - inFlight) + ' not sent' : !all ? 'Nothing waiting to send' : !waiting ? plural(all, 'change') + ' not sent'
      : (all > waiting ? plural(all - waiting, 'change') + ' not sent · ' : '') + waiting + ' waiting for ' + waitingFor(staged));
    pendingStatus.dataset.pending = String(all > 0);
    el('empty').hidden = units.length > 0 || shownKind === 'gone';
    nameWindow();
    if (!el('setting-details').hidden) renderDetails();
    if (!el('pending-sends').hidden) renderPending();
    adoptNames();
  }
  // The plan keeps the last name and mode each unit reported.
  const adoptNames = () => takeReported(store, () => reportedEdits(doc(), observed));
  // Built off the page, then only what differs from what is drawn is written.
  function renderDetails() { keepDrawn(el('detail-content'), detailContent()); }
  function detailContent() {
    const panel = document.createElement('div');
    const field = active && (active.columnId === 'unit-name' ? nameField : fieldById.get(active.columnId)), unit = active && unitOf(active.rowId);
    if (!active || !field || !unit) { panel.textContent = 'Select a setting to see what the unit has and what is staged.'; return panel; }
    const seen = seenRow(active.rowId), limits = seen?.limits[field.id], staged = valueOf(doc(), active.rowId, field.id);
    if (!seen) { panel.textContent = 'This FS-HDR isn’t live.'; return panel; }
    const heading = document.createElement('h3'); heading.textContent = field.label; panel.append(heading);
    const dl = document.createElement('dl');
    const range = limits?.min !== undefined && limits.max !== undefined ? limits.min + ' to ' + limits.max + (limits.units ? ' ' + limits.units : '') + (limits.step ? ', steps of ' + limits.step : '') : limits?.maxLength !== undefined ? (limits.minLength ?? 0) + ' to ' + limits.maxLength + ' characters' : '';
    for (const [label, value] of [['Row', rowTitle(doc(), observed, active.rowId)], ['Unit has', seen.planned ? 'Not known until it connects' : displayValue(observed, seen, field, seen.values[field.id] ?? '') || 'Not reported'], ['Staged', staged ? displayValue(observed, seen, field, staged) : 'No change'], ...(range ? [['Allowed', range]] : [])]) {
      const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label!; dd.textContent = value!; dl.append(dt, dd);
    }
    panel.append(dl);
    for (const note of [seen?.locked[field.id], seen?.errors[field.id]]) if (note) { const p = document.createElement('p'); p.textContent = note; panel.append(p); }
    return panel;
  }
  const groupNodes = new Map<string, { root: HTMLElement; name: HTMLElement; detail: HTMLElement; send: HTMLButtonElement; cancel: HTMLButtonElement }>();
  const itemNodes = new Map<string, { root: HTMLElement; setting: HTMLElement; change: HTMLElement; status: HTMLElement; cancel: HTMLButtonElement }>();
  const button = (label: string, kind: 'other' | 'quiet', run: () => void) => { const node = document.createElement('button'); node.type = 'button'; node.dataset.hubbleButton = kind; node.textContent = label; node.addEventListener('click', run); return node; };
  /** The unit that changes wait for, by name when it is one unit. */
  const waitingFor = (rowIds: string[]) => { const names = new Set(rowIds.filter(rowId => !rowLive(rowId) && pending(rowId).length).map(rowId => { const unit = unitOf(rowId); return (unit && shownName(observed, unit)) || 'an FS-HDR'; })); return names.size === 1 ? [...names][0]! : names.size + ' FS-HDRs'; };
  const addresses = (rowId: string) => pending(rowId).map(field => ({ rowId, fieldId: field.id }));
  function pendingGroup(rowId: string) {
    let node = groupNodes.get(rowId); if (node) return node;
    const root = document.createElement('div'), text = document.createElement('div'), name = document.createElement('strong'), detail = document.createElement('small');
    root.className = 'pending-camera'; root.dataset.rowId = rowId; text.append(name, detail);
    const send = button('Send', 'other', () => void sendRows([rowId])), cancel = button('Discard', 'quiet', () => discardChanges(addresses(rowId), cancel));
    root.append(text, send, cancel); node = { root, name, detail, send, cancel }; groupNodes.set(rowId, node); return node;
  }
  function pendingItem(rowId: string, fieldId: string) {
    const key = rowId + '/' + fieldId; let node = itemNodes.get(key); if (node) return node;
    const root = document.createElement('div'), setting = document.createElement('div'), change = document.createElement('div'), status = document.createElement('div');
    root.className = 'pending-item'; root.dataset.rowId = rowId; root.dataset.settingId = fieldId; setting.className = 'setting'; change.className = 'change'; status.className = 'status';
    const cancel = button('Discard', 'quiet', () => discardChanges([{ rowId, fieldId }], cancel));
    root.append(setting, change, status, cancel); node = { root, setting, change, status, cancel }; itemNodes.set(key, node); return node;
  }
  function renderPending() {
    const list = el('pending-list'), nodes: HTMLElement[] = [], groupsSeen = new Set<string>(), items = new Set<string>();
    const blocked = sendBlocked(), why = blockedReason();
    let total = 0, ready = 0;
    for (const rowId of stagedRowIds(doc())) {
      const waiting = pending(rowId); if (!waiting.length) continue;
      const unit = unitOf(rowId)!, online = rowLive(rowId), seen = seenRow(rowId), raw = observed.rows[rowId], name = rowTitle(doc(), observed, rowId);
      total += waiting.length; if (online) ready += waiting.length; groupsSeen.add(rowId);
      const group = pendingGroup(rowId); nodes.push(group.root);
      const where = isLive(observed, unit) ? (unitObservation(observed, unit)?.simulated ? 'Simulated' : 'Live') : waitingLabel(observed, unit);
      setText(group.name, name); setText(group.detail, (hostOf(unit) && !isSimulated(unit) ? hostOf(unit) + ' · ' : '') + where);
      const sendingRow = working?.kind === 'send' && !working.all && working.rows.has(rowId);
      setBusy(group.send, sendingRow); group.send.disabled = !sendingRow && (blocked || !online); setText(group.send, sendingRow ? 'Sending' : 'Send');
      setTitle(group.send, sendingRow ? '' : !online ? (isLive(observed, unit) ? name + ' is not on this FS-HDR in its mode' : (shownName(observed, unit) || 'This FS-HDR') + ' is offline. This sends when it connects') : why);
      group.send.setAttribute('aria-label', (sendingRow ? 'Sending all changes to ' : 'Send all changes to ') + name); group.cancel.setAttribute('aria-label', 'Discard all changes for ' + name);
      for (const field of waiting) {
        const key = rowId + '/' + field.id, item = pendingItem(rowId, field.id), sending = !!raw?.sending.includes(field.id);
        items.add(key); nodes.push(item.root);
        const queued = !!unsent.get(rowId)?.some(entry => entry.id === field.id) || !!raw?.queued.includes(field.id), failure = raw?.errors[field.id], current = seen?.values[field.id];
        setText(item.setting, field.label); setText(item.change, (current ? displayValue(observed, seen, field, current) : online ? '(empty)' : '—') + ' → ' + displayValue(observed, seen, field, valueOf(doc(), rowId, field.id)));
        // A unit that is live but in the other mode doesn't have this channel. Anything else waits for its unit to connect.
        setText(item.status, sending ? 'Sending' : queued ? 'Next to send' : failure ?? (online ? '' : isLive(observed, unit) ? 'Not on this FS-HDR in ' + (unitObservation(observed, unit)?.mode ?? 'its mode') : sendsAfter(observed, unit)));
        item.status.dataset.kind = sending || queued ? 'active' : failure ? 'failed' : online ? '' : 'offline';
        item.cancel.disabled = sending; setTitle(item.cancel, sending ? 'Already being sent' : ''); item.cancel.setAttribute('aria-label', 'Discard ' + field.label + ' for ' + name);
      }
    }
    // A row that leaves the list (sent, discarded) may hold the keyboard focus. Focus then goes to the row that takes its place,
    // or to the panel's close button when the list is empty, never to the page.
    const focused = document.activeElement, leaving = [...groupNodes].filter(([id]) => !groupsSeen.has(id)).map(([, node]) => node.root).concat([...itemNodes].filter(([key]) => !items.has(key)).map(([, node]) => node.root));
    const lost = leaving.find(root => root.contains(focused)), place = lost ? [...list.children].filter(child => !leaving.includes(child as HTMLElement) || child === lost).indexOf(lost) : -1;
    for (const [id, node] of groupNodes) if (!groupsSeen.has(id)) { node.root.remove(); groupNodes.delete(id); }
    for (const [key, node] of itemNodes) if (!items.has(key)) { node.root.remove(); itemNodes.delete(key); }
    nodes.forEach((node, index) => { if (list.children[index] !== node) list.insertBefore(node, list.children[index] ?? null); });
    if (lost) ([...nodes.slice(place), ...nodes.slice(0, place).reverse()].flatMap(node => [...node.querySelectorAll<HTMLButtonElement>('button')]).find(node => !node.disabled && node.getAttribute('aria-busy') !== 'true') ?? el('pending-close')).focus();
    const presets = total - ready;
    setText(el('pending-summary'), (!total ? 'Nothing is waiting to send.' : (presets ? (ready ? plural(ready, 'setting') + ' not sent. ' : '') + plural(presets, 'setting') + ' waiting for ' + waitingFor(stagedRowIds(doc())) + ' to connect, then ' + (presets === 1 ? 'it goes' : 'they go') + ' with Send. ' : plural(total, 'setting') + ' not sent. ')
      + (autoSendOn(doc()) ? 'New edits send as you commit them. These stay here until you press Send.' : ready && !presets ? 'Nothing goes to an FS-HDR until you press Send.' : '')));
    const all = el<HTMLButtonElement>('send-all'), sendingAll = working?.kind === 'send' && working.all;
    setBusy(all, sendingAll); setText(all, sendingAll ? 'Sending' : ready ? 'Send all (' + ready + ')' : 'Send all'); all.disabled = !sendingAll && (blocked || ready === 0);
    setTitle(all, sendingAll ? '' : why || (ready ? '' : total ? 'These send when their FS-HDR connects' : 'Nothing is waiting to send'));
    const discardAll = el<HTMLButtonElement>('cancel-all'); discardAll.disabled = total === 0; setTitle(discardAll, total ? 'Clear every change that is not sent. Undo brings them back.' : 'Nothing to discard');
  }
  function togglePending(open: boolean) { const pane = el('pending-sends'); pane.hidden = !open; el('pending-toggle').setAttribute('aria-expanded', String(open)); if (open) renderPending(); }
  // Discard takes a change out of the queue and clears it from the plan, as one Undo step, and Hubble's toast offers that Undo.
  // The setting being written at that moment has already gone, so its button is off.
  function discardChanges(items: { rowId: string; fieldId: string }[], pressed: HTMLElement) {
    const edits: CellEdit[] = [];
    for (const rowId of new Set(items.map(item => item.rowId))) {
      const ids = items.filter(item => item.rowId === rowId).map(item => item.fieldId), raw = observed.rows[rowId];
      if (unsent.has(rowId)) unsent.set(rowId, unsent.get(rowId)!.filter(entry => !ids.includes(entry.id)));
      if (rowWork.has(rowId)) void client.call('cancel-send', { rowId, fieldIds: ids }).catch(() => {});
      for (const fieldId of ids) { const value = valueOf(doc(), rowId, fieldId); if (value && !raw?.sending.includes(fieldId)) edits.push({ rowId, columnId: fieldId, value: '', expected: value }); }
    }
    if (!edits.length) { update(); return; }
    if (!store.submit({ kind: 'edit', edits })) return;
    const step = store.undo.at(-1);
    // A row's own Discard leaves with its row, and the list moves focus on (renderPending). Discard all goes off instead.
    if ((pressed as HTMLButtonElement).disabled && document.activeElement === pressed) el('pending-close').focus();
    // Undo puts back exactly this step, and only while it is still the newest one.
    void showToast({ title: plural(edits.length, 'change') + ' discarded', undo: () => { if (store.undo.at(-1) === step) store.history(false); } }).catch(error => console.error('Discarded changes', error));
  }
  function showDialog() {
    input('unit-host').value = ''; el('dialog-error').hidden = true; el<HTMLButtonElement>('dialog-submit').disabled = false;
    dialog.showModal(); input('unit-host').focus();
  }
  // The open tab's sheet has to be on screen before its grid draws, because the grid measures its own headers.
  showKind(); store.subscribe(showKind);
  for (const kind of kinds) grids.set(kind, await createGrid({
    kind, table: el<HTMLTableElement>('grid-' + kind), viewport: el('viewport-' + kind), columnEditor: el('columns-' + kind), search: el('search-' + kind), store,
    observed: () => observed, onSelect: address => { if (activeKind(doc()) === kind) { active = address; update(); } },
    onZoom: ratio => { el('zoom-status').textContent = Math.round(ratio * 100) + '%'; },
    onRefresh: unitId => void refreshUnits([unitId]),
    onEdited: autoSend,
    onLive: sendLive,
    onRemove: unitId => { const unit = doc().units.find(item => item.id === unitId); if (unit) store.submit({ kind: 'units', add: [], remove: [clone(unit)] }); },
    onError: report,
  }));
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
  for (const id of ['add-unit', 'empty-add']) el(id).addEventListener('click', () => showDialog());
  const countInput = input('unit-count');
  countInput.addEventListener('change', async () => {
    const have = doc().units.length;
    try {
      const operation = setUnitCount(doc(), countInput.value === '' ? NaN : Number(countInput.value), () => crypto.randomUUID());
      if (!operation) return;
      const filled = operation.remove.filter(unitHasData);
      if (!filled.length) { store.submit(operation); return; }
      // Units that hold an address or settings go only after Hubble's own question. Anything but its confirm button keeps them.
      const names = filled.map(unit => shownName(observed, unit) || hostOf(unit)).join(', '), many = operation.remove.length !== 1;
      const sure = await confirm({ title: 'Remove ' + plural(operation.remove.length, 'FS-HDR') + '?', message: 'This takes the last ' + (many ? operation.remove.length + ' FS-HDRs' : 'FS-HDR') + ' out of the plan, with ' + (many ? 'their addresses' : 'its address') + ' and settings that are not sent. Filled in: ' + names + '. Undo brings ' + (many ? 'them' : 'it') + ' back.', confirmLabel: many ? 'Remove FS-HDRs' : 'Remove FS-HDR', danger: true });
      // The plan may have changed while the question was open; the count is worked out again from what it holds now.
      if (sure && doc().units.length === have) store.submit(operation); else countInput.value = String(doc().units.length);
      countInput.focus();
    } catch (error) { report(error instanceof Error ? error.message : String(error)); countInput.value = String(have); }
  });
  countInput.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); countInput.blur(); } });
  el('refresh-units').addEventListener('click', () => void refreshUnits());
  el('pending-toggle').addEventListener('click', () => togglePending(el('pending-toggle').getAttribute('aria-expanded') !== 'true'));
  el('pending-close').addEventListener('click', () => togglePending(false));
  const sendAll = () => void sendRows(stagedRowIds(doc()).filter(rowId => rowLive(rowId) && pending(rowId).length > 0), true);
  el('send-all').addEventListener('click', sendAll); el('send-all-bar').addEventListener('click', sendAll);
  el('cancel-all').addEventListener('click', () => discardChanges(stagedRowIds(doc()).flatMap(addresses), el('cancel-all')));
  const selectMaster = (selected: string[]) => store.submit({ kind: 'master', selected, expected: masterSelection(doc()) }, false);
  el('master-all').addEventListener('click', () => selectMaster(rowsFor(doc(), observed, 'channels').filter(row => row.kind === 'channel').map(row => row.id)));
  el('master-none').addEventListener('click', () => selectMaster([]));
  for (const [id, expanded] of [['expand-all', true], ['collapse-all', false]] as const) el(id).addEventListener('click', () => { const view = clone(doc().view); view.expanded = Object.fromEntries(groupsOf(scopeOf(activeKind(doc()))).map(g => [g.id, expanded])); store.submit(layoutChange(view)); });
  el('details-toggle').addEventListener('click', () => { const pane = el('setting-details'); pane.hidden = !pane.hidden; el('details-toggle').setAttribute('aria-expanded', String(!pane.hidden)); renderDetails(); });
  for (const id of ['close-dialog', 'cancel-dialog']) el(id).addEventListener('click', () => dialog.close());
  async function submitDialog() {
    if (el<HTMLButtonElement>('dialog-submit').disabled) return;
    el('dialog-error').hidden = true;
    try {
      const host = input('unit-host').value.trim();
      if (!validHost(host)) throw Error('Enter a valid hostname or IPv4 address, with an optional port.');
      if (doc().units.some(unit => hostOf(unit) === host)) throw Error('That address is already in Setup.');
      const unit: Unit = newUnit(crypto.randomUUID(), 'FS-HDR ' + (doc().units.length + 1), host);
      if (!store.submit({ kind: 'units', add: [unit], remove: [] })) throw Error(store.error);
      dialog.close(); if (activeKind(doc()) === 'setup') openGrid().select({ rowId: unit.id, columnId: 'unit-host' });
    } catch (error) { el('dialog-error').textContent = error instanceof Error ? error.message : String(error); el('dialog-error').hidden = false; }
    finally { el<HTMLButtonElement>('dialog-submit').disabled = false; }
  }
  // Custom pages intentionally omit allow-forms. Handle user intent directly:
  // browsers may block the native submission before dispatching a submit event.
  form.addEventListener('submit', event => { event.preventDefault(); void submitDialog(); });
  el('dialog-submit').addEventListener('click', event => { event.preventDefault(); void submitDialog(); });
  form.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && event.target instanceof HTMLInputElement) { event.preventDefault(); void submitDialog(); } });
  el('loading').hidden = true; update(); refreshGrid();
  void followChanges();
  const first = rowsFor(doc(), observed, activeKind(doc())).find(row => row.kind !== 'master');
  if (first && !partGone()) openGrid().select({ rowId: first.id, columnId: activeKind(doc()) === 'setup' ? 'unit-name' : 'row-unit' });
  window.addEventListener('pagehide', () => { disposed = true; follow.dispose(); stop(); for (const grid of grids.values()) grid.dispose(); textControls.dispose(); sheetTabs.dispose(); sendMode.dispose(); sheetLayout.dispose(); client.dispose(); }, { once: true });
} catch (error) {
  // Nothing on the page works without the workspace, so the page says what went wrong and offers to start again.
  el('loading').hidden = true; saveStatus.textContent = 'Workspace unavailable'; saveStatus.dataset.error = 'true';
  for (const node of document.querySelectorAll<HTMLElement>('.toolbar, .sheet-scroll, #sheet-tabs, #empty, .header-status')) node.hidden = true;
  el('start-failed-reason').textContent = error instanceof Error && error.message ? error.message : 'The workspace did not answer.';
  el('start-failed').hidden = false;
  el('start-retry').addEventListener('click', () => location.reload());
  el('start-retry').focus();
}
