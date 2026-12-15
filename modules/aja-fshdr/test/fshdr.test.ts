import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { ModuleDocumentValueSchema, type ModuleContext, type ModuleInstance } from '@hubble/module-sdk';
import manifest from '../src/manifest.js';
import { createBackend, toWire, withinLimit, type Observed, type WireObserved } from '../src/backend.js';
import { packNumbers, unpackNumbers } from '../src/wire.js';
import { PREREQUISITE, parameterId, readCatalog } from '../src/device.js';
import { activeSheetId, addSheet, applyMutation, viewChange, masterChange, masterSelection, masterState, masterSyncChange, masterShows, channelRowId, clone, defaultDocument, fieldById, fields, groups, inverse, moveSheet, newUnit, removeSheet, renameSheet, setUnitCount, sheetList, validateDocument, valueOf, visibleFields, watchedFieldIds, withColumnVisibility, withSectionVisibility, withShownWhenCollapsed, type FsDocument, type Mutation } from '../src/model.js';
import { fromWire, labelTitle, masterRows, normalize, pendingFields, reportedEdits, rowTitle, rowsFor, shownLabel, shownName, unitTitle } from '../src/rows.js';
// Decision 39's helpers, read off the module itself so the tests that use them fail one by one on a plan without them.
import * as rows from '../src/rows.js';
// Decision 45's edits for another unit at a row, read off the module the same way.
import * as model from '../src/model.js';
import { DraftStore, takeReported, type SaveReceipt } from '../src/draft-store.js';
import { fakeUnit, type FakeUnit } from './fake-unit.js';

const until = async (check: () => boolean, message = 'condition') => { for (let i = 0; i < 400 && !check(); i++) await delay(10); assert.ok(check(), message); };
const edit = (rowId: string, columnId: string, value: string, expected = ''): Mutation => ({ kind: 'edit', edits: [{ rowId, columnId, value, expected }] });

/**
 * The worker code with a stand-in for Hubble's document store, so a test sees exactly what the page would.
 * Like Hubble, the store refuses a write unless a page command or a button press is running.
 */
function host(plan: FsDocument, options: { settings?: Record<string, unknown>; earlier?: unknown; connectionEnabled?: boolean; simulated?: unknown; hostFeatures?: readonly string[] } = {}) {
  const stored = new Map<string, { revision: number; value: unknown }>([['fshdr-plan', { revision: 1, value: plan }], ['setup', { revision: 1, value: options.earlier ?? {} }], ['fshdr-sim', { revision: 1, value: options.simulated ?? { version: 1, units: {} } }]]);
  const record = (id: string) => ({ id, version: 1, revision: String(stored.get(id)!.revision), value: stored.get(id)!.value });
  const states: { values: WireObserved & { revision: string } }[] = [], feedback: { id: string; state: string }[] = [], logs: { level: string; message: string }[] = [], lifetime = new AbortController();
  const services = { async request(_service: string, _version: number, input: { method: string; id: string; expectedRevision?: string; value?: unknown }, signal?: AbortSignal) {
    if (input.method === 'watch') return await new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(Error('cancelled')), { once: true }));
    if (input.method === 'write') { if (!commands) throw Error('Document edits require an active command'); if (input.expectedRevision !== String(stored.get(input.id)!.revision)) return { status: 'conflict', document: record(input.id) }; stored.set(input.id, { revision: stored.get(input.id)!.revision + 1, value: input.value }); }
    return { status: 'document', document: record(input.id) };
  } };
  let commands = 0;
  const during = async <T>(run: () => Promise<T>): Promise<T> => { commands++; try { return await run(); } finally { commands--; } };
  const worker: ModuleInstance = createBackend({ services, ...(options.hostFeatures ? { hostFeatures: options.hostFeatures } : {}), connectionEnabled: options.connectionEnabled ?? true, settings: options.settings ?? {}, log: (entry: never) => logs.push(entry), publishState: (value: never) => states.push(value), publishFeedback: (value: never) => feedback.push(value) } as unknown as ModuleContext);
  const backend: ModuleInstance = { ...worker, call: (...input) => during(async () => worker.call!(...input)), execute: (...input) => during(async () => worker.execute!(...input)) } as ModuleInstance;
  const call = (commandId: string, value?: unknown) => backend.call!('page.fshdr', { sectionId: 'frontend', commandId, value } as never, { signal: lifetime.signal } as never) as unknown as Promise<WireObserved & { document: FsDocument; outcomes?: { fieldId: string; status: string; message?: string }[] }>;
  return { backend, call, states, feedback, logs, plan: () => stored.get('fshdr-plan')!.value as FsDocument, simulated: () => stored.get('fshdr-sim')!.value as { version: 1; units: Record<string, Record<string, string>> }, observed: () => fromWire(states.at(-1)!.values), save: (operation: Mutation) => call('save', { operation }), async stop() { lifetime.abort(); await backend.dispose?.(); } };
}
/**
 * The edits the page makes when the first unit's name or one of its input labels is cleared (ui-grid.ts): the name blank, and
 * the unit's own name as it reports it now kept beside it (decision 39), unless it is not known.
 */
function clearing(doc: FsDocument, observed: Observed, fieldId: string): Mutation {
  const unit = doc.units[0]!, name = rows.clearedName(observed, unit, fieldId);
  return { kind: 'edit', edits: [
    fieldId === 'unit-name' ? { rowId: unit.id, columnId: fieldId, value: '', expected: unit.values[fieldId] ?? '' } : { rowId: unit.id, columnId: fieldId, value: '', expected: unit.values[fieldId] ?? '', blank: true },
    ...(name ? [{ rowId: unit.id, columnId: 'cleared:' + fieldId, value: name, expected: '' }] : []),
  ] };
}
const planFor = (...units: FakeUnit[]) => { const plan = defaultDocument(); plan.units = units.map((unit, index) => newUnit('u' + (index + 1), 'FS-HDR ' + (index + 1), unit.host)); return plan; };

test('the settings list has stable, unique IDs split between units and channels', () => {
  assert.equal(new Set(fields.map(f => f.id)).size, fields.length);
  assert.ok(groups.filter(g => g.scope === 'channel').every(g => g.fields.every(f => f.id.includes('Vid#'))));
  assert.ok(groups.filter(g => g.scope === 'unit').every(g => g.fields.every(f => !f.id.includes('Vid#'))));
  assert.equal(fieldById.get('Vid#ColorHDRTransform')!.kind, 'choice');
  assert.equal(parameterId('Vid#ColorHDRTransform', 3, '1'), 'eParamID_Vid3ColorHDRTransform');
  assert.equal(parameterId('ChannelName2', null, '1'), 'eParamID_Vid2_ChannelName');
  assert.equal(parameterId('ChannelName1', null, '2'), 'eParamID_Vid0_ChannelName');
  assert.equal(parameterId('ChannelName2', null, '2'), null);
  assert.equal(parameterId('GenlockSource', null, '1'), 'eParamID_GenlockSource');
  assert.equal(parameterId('GenlockSource', 1, '1'), null);
  assert.ok(!fieldById.has('Authentication') && !fieldById.has('SoftwareReset'));
});
test('the manifest keeps the button action and feedback IDs earlier workspaces saved', () => {
  assert.deepEqual(manifest.actions.map(a => a.id), ['set-hdr-transform']);
  assert.deepEqual(manifest.feedback.map(f => f.id), ['all-online', 'hdr-transform-matches']);
  assert.equal(manifest.configVersion, 2);
  validateDocument(manifest.documents!.find(d => d.id === 'fshdr-plan')!.defaultValue);
});
test('the plan stages unit and channel settings, and clears them without leaving empty records', () => {
  let doc = defaultDocument();
  doc = applyMutation(doc, { kind: 'units', add: [newUnit('a', 'FS-HDR 1', '10.0.0.1')], remove: [] });
  doc = applyMutation(doc, edit('a', 'ChannelName1', 'CAM 13'));
  doc = applyMutation(doc, edit(channelRowId('a', 2), 'Vid#ColorHDRTransform', '8'));
  assert.equal(valueOf(doc, 'a', 'ChannelName1'), 'CAM 13'); assert.equal(valueOf(doc, 'a#2', 'Vid#ColorHDRTransform'), '8');
  assert.deepEqual(doc.units[0]!.channels, { '2': { 'Vid#ColorHDRTransform': '8' } });
  assert.throws(() => applyMutation(doc, edit('a#2', 'Vid#ColorHDRTransform', '1', 'wrong')), /changed in another editor/);
  assert.throws(() => applyMutation(doc, edit('a', 'Vid#ColorHDRTransform', '1')), /not editable/);
  assert.throws(() => applyMutation(doc, edit('a#1', 'GenlockSource', '1')), /not editable/);
  assert.throws(() => applyMutation(doc, edit('a', 'unit-host', 'not a host!', '10.0.0.1')), /valid hostname/);
  const undo = inverse(doc, edit('a#2', 'Vid#ColorHDRTransform', '', '8'));
  const cleared = applyMutation(doc, edit('a#2', 'Vid#ColorHDRTransform', '', '8'));
  assert.equal(cleared.units[0]!.channels, undefined);
  assert.equal(valueOf(applyMutation(cleared, undo), 'a#2', 'Vid#ColorHDRTransform'), '8');
  assert.deepEqual(watchedFieldIds(doc).unit.slice(0, 5), ['SystemName', 'ChannelName1', 'ChannelName2', 'ChannelName3', 'ChannelName4']);
  assert.ok(watchedFieldIds(doc).channel.includes('Vid#ColorHDRTransform'));
  const more = setUnitCount(doc, 3, (() => { let n = 0; return () => 'new-' + ++n; })())!;
  assert.deepEqual(applyMutation(doc, more).units.map(unit => unit.values['unit-name']), ['FS-HDR 1', 'FS-HDR 2', 'FS-HDR 3']);
  assert.throws(() => setUnitCount(doc, 41, () => 'x'), /0 to 40/);
});
test('Setup is the fixed first tab, and settings sheets can be added, renamed, moved and removed', () => {
  let doc = defaultDocument();
  assert.deepEqual(sheetList(doc).map(sheet => [sheet.id, sheet.kind]), [['setup', 'setup'], ['hdr', 'channels']]);
  assert.equal(renameSheet(doc, 'setup', 'Other'), null); assert.equal(removeSheet(doc, 'setup'), null); assert.equal(moveSheet(doc, 'setup', null), null);
  doc = applyMutation(doc, addSheet(doc, 'framing', 'Framing'));
  assert.equal(doc.activeSheetId, 'framing'); assert.equal(sheetList(doc).at(-1)!.kind, 'channels');
  // A new sheet is blank: no column (owner, December 14, 2026).
  assert.deepEqual(visibleFields(doc.view, 'channel'), []);
  doc = applyMutation(doc, moveSheet(doc, 'framing', 'setup')!);
  assert.deepEqual(doc.sheets.map(sheet => sheet.id), ['setup', 'framing', 'hdr']);
  doc = applyMutation(doc, renameSheet(doc, 'framing', 'Crop')!);
  assert.throws(() => applyMutation(doc, addSheet(doc, 'x', 'setup')), /its own name/);
  // A plan saved with Setup or a settings sheet open opens on it, and the last settings sheet can go.
  for (const open of ['setup', 'hdr', 'framing']) assert.equal(activeSheetId(validateDocument(JSON.parse(JSON.stringify(applyMutation(doc, { kind: 'select-sheet', sheetId: open }))))), open);
  doc = applyMutation(doc, removeSheet(doc, 'framing')!);
  doc = applyMutation(doc, removeSheet(doc, 'hdr')!);
  assert.deepEqual(doc.sheets.map(sheet => sheet.id), ['setup']);
  assert.throws(() => validateDocument({ ...doc, sheets: [{ id: 'hdr', name: 'HDR', kind: 'channels', orientation: 'rows' }], activeSheetId: 'hdr' }), /Setup is the first tab/);
});
test('every settings sheet has a Master row, each sheet keeps its own Master selection, and Sync Master selection shares one', () => {
  let doc = defaultDocument(); doc.units = [newUnit('u1', 'One', ''), newUnit('u2', 'Two', '')];
  doc = applyMutation(doc, addSheet(doc, 'framing', 'Framing'));
  // Always, with channels in rows: no switch turns it on. Setup has none, and channels in columns have none.
  assert.equal(masterShows(doc), true);
  assert.equal(masterShows(applyMutation(doc, { kind: 'select-sheet', sheetId: 'setup' })), false);
  assert.equal(masterShows(applyMutation(doc, { ...viewChange(doc, doc.view), kind: 'sheets', sheets: sheetList(doc).map(sheet => sheet.id === 'framing' ? { ...sheet, orientation: 'columns' as const } : sheet), expected: sheetList(doc) })), false);
  // A layout saved by the unpublished build that had a switch for each section is still read.
  assert.doesNotThrow(() => applyMutation(doc, viewChange(doc, { ...doc.view, master: ['framing'] })));
  // Each sheet's own selection.
  doc = applyMutation(doc, masterChange(doc, ['u1#1', 'u1#2']));
  doc = applyMutation(doc, masterChange(doc, ['u2#4'], 'hdr'));
  assert.deepEqual([masterSelection(doc), masterSelection(doc, 'hdr')], [['u1#1', 'u1#2'], ['u2#4']]);
  assert.throws(() => applyMutation(doc, { kind: 'master', selected: [], expected: [], sheetId: 'hdr' }), /another editor/);
  assert.throws(() => applyMutation(doc, masterChange(doc, [], 'setup')), /removed/);
  // Sync on: every sheet takes the selection of the sheet it was switched on from.
  const own = doc, sync = masterSyncChange(doc, true)!;
  assert.equal(masterSyncChange(doc, false), null);
  doc = applyMutation(doc, sync);
  assert.deepEqual([masterSelection(doc), masterSelection(doc, 'hdr'), doc.masterSync], [['u1#1', 'u1#2'], ['u1#1', 'u1#2'], true]);
  doc = applyMutation(doc, masterChange(doc, ['u2#1'], 'hdr'));
  assert.deepEqual(masterSelection(doc, 'framing'), ['u2#1'], 'a selection made on one sheet is every sheet’s');
  // Undo of the switch puts each sheet's own selection back.
  const undone = applyMutation(applyMutation(own, sync), inverse(own, sync));
  assert.deepEqual(masterState(undone), masterState(own));
  // Sync off: each sheet keeps the shared selection as its own, and they part from there.
  doc = applyMutation(doc, masterSyncChange(doc, false)!);
  assert.deepEqual([masterSelection(doc), masterSelection(doc, 'hdr'), doc.masterSync, doc.master], [['u2#1'], ['u2#1'], false, undefined]);
  doc = applyMutation(doc, masterChange(doc, [], 'hdr'));
  assert.deepEqual([masterSelection(doc, 'framing'), masterSelection(doc, 'hdr')], [['u2#1'], []]);
  // A unit that goes takes its channels out of every selection, and a sheet that goes takes its own with it.
  doc = applyMutation(doc, { kind: 'units', add: [], remove: [doc.units[1]!] });
  assert.deepEqual(masterSelection(doc, 'framing'), []);
  doc = applyMutation(doc, removeSheet(doc, 'framing')!);
  assert.deepEqual(Object.keys(doc.masters ?? {}), ['hdr']);
  // It is saved with the plan and travels with an export.
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(own))), own);
});
test('ticking a setting in a section that is off brings the section back with only that setting', () => {
  const doc = defaultDocument(), view = sheetList(doc).find(sheet => sheet.id === 'hdr')!.view;
  assert.ok(view.hiddenGroups!.includes('framing'));
  const next = withColumnVisibility(view, [{ id: 'Vid#CustomSize', visible: true }]);
  assert.ok(!next.hiddenGroups!.includes('framing'));
  assert.deepEqual(visibleFields(next, 'channel').filter(f => f.group === 'framing').map(f => f.id), ['Vid#CustomSize']);
});
test('column sections: Show is each setting’s own tick, and When collapsed picks what a collapsed section keeps', () => {
  const view = sheetList(defaultDocument()).find(sheet => sheet.id === 'hdr')!.view!;
  const onScreen = (next: typeof view) => visibleFields(next, 'channel').map(f => f.id);
  // HDR collapsed keeps its three; hiding one of them takes it off, and expanding never brings it back.
  const hidden = withSectionVisibility(view, [{ id: 'Vid#DynamicRangeAndGamut', visible: false }]);
  assert.ok(!onScreen(hidden).includes('Vid#DynamicRangeAndGamut'));
  assert.ok(!onScreen({ ...hidden, expanded: { ...hidden.expanded, hdr: true } }).includes('Vid#DynamicRangeAndGamut'));
  assert.ok(onScreen({ ...hidden, expanded: { ...hidden.expanded, hdr: true } }).includes('Vid#SdrPreview'));
  // When collapsed adds a setting to what the collapsed section keeps, without touching Show.
  const kept = withShownWhenCollapsed(view, [{ id: 'Vid#SdrPreview', shownWhenCollapsed: true }]);
  assert.ok(onScreen(kept).includes('Vid#SdrPreview'));
  assert.deepEqual(kept.hidden, view.hidden);
  // Every setting off switches the section off; ticking one brings it back with just that one.
  const hdr = groups.find(g => g.id === 'hdr')!;
  const off = withSectionVisibility(view, hdr.fields.map(f => ({ id: f.id, visible: false })));
  assert.ok(off.hiddenGroups?.includes('hdr'));
  assert.ok(!off.hidden.some(id => fieldById.get(id)?.group === 'hdr'));
  const one = withSectionVisibility(off, [{ id: 'Vid#ColorHDRTransform', visible: true }]);
  assert.ok(!one.hiddenGroups?.includes('hdr'));
  assert.deepEqual(onScreen(one).filter(id => fieldById.get(id)?.group === 'hdr'), ['Vid#ColorHDRTransform']);
  const all = withSectionVisibility(off, hdr.fields.map(f => ({ id: f.id, visible: true })));
  assert.equal(onScreen({ ...all, expanded: { ...all.expanded, hdr: true } }).filter(id => fieldById.get(id)?.group === 'hdr').length, hdr.fields.length);
});

test('typed values are checked against the unit’s limits before they are staged', () => {
  const size = fieldById.get('Vid#CustomSize')!, seen = { values: {}, locked: {}, choices: {}, errors: {}, sending: [], queued: [], limits: { 'Vid#CustomSize': { precision: 1, min: 10, max: 200, step: 0.1, units: '%' }, ChannelName1: { minLength: 1, maxLength: 9 } } };
  assert.deepEqual(normalize(seen, size, '120'), { value: '120.0' });
  assert.deepEqual(normalize(seen, size, '99.5 %'), { value: '99.5' });
  assert.match((normalize(seen, size, '250') as { error: string }).error, /10 to 200/);
  assert.match((normalize(seen, size, '50.05') as { error: string }).error, /steps of 0.1/);
  assert.match((normalize(seen, fieldById.get('ChannelName1')!, 'Far too long a label') as { error: string }).error, /1 to 9 characters/);
});
test('the draft store shows an edit at once, keeps a second edit while the first save is held, and rolls back only the refused one', async () => {
  const doc = applyMutation(defaultDocument(), { kind: 'units', add: [newUnit('a', 'FS-HDR 1', '10.0.0.1')], remove: [] });
  const saves: { resolve(): void; reject(error: Error): void; operation: Mutation }[] = [];
  let saved = doc;
  const store = new DraftStore({ document: doc, revision: '1' }, operation => new Promise((resolve, reject) => saves.push({ operation, resolve: () => { saved = applyMutation(saved, operation); resolve({ document: saved, revision: String(saves.length + 1) }); }, reject })));
  store.submit(edit('a', 'ChannelName1', 'CAM 13')); store.submit(edit('a#1', 'Vid#ColorHDRTransform', '8'));
  assert.equal(valueOf(store.document, 'a', 'ChannelName1'), 'CAM 13'); assert.equal(valueOf(store.document, 'a#1', 'Vid#ColorHDRTransform'), '8');
  assert.equal(saves.length, 1);
  saves[0]!.reject(Error('Workspace refused it.'));
  await until(() => saves.length === 2);
  assert.equal(valueOf(store.document, 'a', 'ChannelName1'), ''); assert.equal(valueOf(store.document, 'a#1', 'Vid#ColorHDRTransform'), '8');
  assert.equal(store.invalid.get('a/ChannelName1')?.message, 'Workspace refused it.');
  saves[1]!.resolve(); await store.whenSaved();
  assert.equal(valueOf(saved, 'a#1', 'Vid#ColorHDRTransform'), '8'); assert.equal(store.pending.length, 0);
});
test('units on the same firmware share one settings list, though each puts its own serial number in it', () => {
  // A real list is about 7 MB; nine units each keeping their own copy ran the worker past Hubble's 128 MB.
  const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const unit = (serial: string, transforms = [{ value: 0, text: 'Colorfront Engine-Live' }, { value: 4, text: 'Off' }]) => bytes([
    { param_id: 'eParamID_FormattedSerialNumber', param_name: 'Serial Number', param_type: 'string', class_names: ['readonly'], default_value: serial, persistence_type: 'none' },
    { param_id: 'eParamID_Vid1ColorHDRTransform', param_name: 'Transform', param_type: 'enum', enum_values: transforms, default_value: 0 },
  ]);
  const map = bytes({ forward_maps: { eParamID_Vid1OutputFormat: { map_scheme: 0 } }, reverse_maps: {} });
  const first = readCatalog(unit('3FF002382  '), map), second = readCatalog(unit('3FF002385  '), map), again = readCatalog(unit('3FF002382  '), map);
  assert.equal(second, first, 'a second unit uses the first one\'s copy');
  assert.equal(again, first, 'a reconnect uses the same copy');
  assert.deepEqual(first.descriptors.get('eParamID_FormattedSerialNumber'), { param_id: 'eParamID_FormattedSerialNumber', param_name: 'Serial Number', param_type: 'string', class_names: ['readonly'] });
  assert.deepEqual(first.maps, { eParamID_Vid1OutputFormat: { map_scheme: 0 } });
  assert.notEqual(readCatalog(unit('3FF002382  ', [{ value: 4, text: 'Off' }]), map), first, 'other firmware gets its own copy');
  assert.throws(() => readCatalog(bytes({}), map), /Invalid FS-HDR catalog/);
});

test('the worker reads each unit, follows changes made at it, and reports its channels by mode', async () => {
  const four = await fakeUnit({ name: 'Truck A' }), single = await fakeUnit({ name: 'Truck B', mode: '2' }), plan = planFor(four, single);
  plan.units.push(newUnit('u3', 'Spare', '')); plan.units.push(newUnit('u4', 'Copy', four.host));
  const h = host(plan);
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().units.u2?.state === 'live', 'both units live');
    const seen = h.observed();
    assert.deepEqual([seen.units.u1!.channels, seen.units.u2!.channels], [[1, 2, 3, 4], [0]]);
    assert.deepEqual([seen.units.u1!.name, seen.units.u1!.mode, seen.units.u2!.mode, seen.units.u3!.state, seen.units.u4!.state], ['Truck A', 'HD/SD 4 Ch', '4K/UHD 1 Ch', 'unset', 'duplicate']);
    assert.equal(seen.rows['u1#2']!.values['Vid#ColorHDRTransform'], '3'); assert.equal(seen.rows['u1#2']!.signal, '1080p 23.98');
    assert.deepEqual(seen.choiceSets[seen.rows['u1#2']!.choices['Vid#ColorHDRTransform']!]!.find(choice => choice.value === '8'), { value: '8', label: 'Colorfront Engine-TV' });
    assert.equal(seen.rows.u2!.values.ChannelName1, 'UHD'); assert.match(seen.rows.u2!.locked.ChannelName2!, /operating mode/);
    assert.equal(seen.rows['u1#1']!.values['Vid#OutputFormat'], '1');
    // A unit that isn't live has the rows of the mode it is planned in, ready for presets.
    assert.deepEqual(rowsFor(h.plan(), seen, 'channels').map(row => row.id), ['u1#1', 'u1#2', 'u1#3', 'u1#4', 'u2#0', 'u3#1', 'u3#2', 'u3#3', 'u3#4', 'u4#1', 'u4#2', 'u4#3', 'u4#4']);
    assert.equal(seen.units.u3!.planned, true); assert.deepEqual(seen.units.u3!.channels, [1, 2, 3, 4]); assert.equal(seen.units.u3!.mode, 'HD/SD 4 Ch');
    assert.equal(shownName(seen, h.plan().units[0]!), 'Truck A'); assert.equal(shownLabel(seen, h.plan().units[1]!, 0), 'UHD');
    assert.ok(h.feedback.every(item => item.id !== 'all-online' || item.state === 'unavailable'), 'a unit with no address keeps All online off');
    four.change('eParamID_Vid2ColorHDRTransform', '1'); four.change('eParamID_FrameRateMode', '1');
    await until(() => h.observed().rows['u1#2']!.values['Vid#ColorHDRTransform'] === '1' && h.observed().rows['u1#1']!.values['Vid#OutputFormat'] === '0', 'the change and the remapped setting show');
  } finally { await h.stop(); await four.close(); await single.close(); }
});
test('Send writes only what is staged, confirms by readback, and leaves a refused or unconfirmed setting staged with its reason', async () => {
  const unit = await fakeUnit(), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live');
    await h.save({ kind: 'view', sheetId: 'hdr', view: withColumnVisibility(sheetList(h.plan()).find(sheet => sheet.id === 'hdr')!.view, [{ id: 'Vid#CustomSizePos', visible: true }, { id: 'Vid#CustomSize', visible: true }, { id: 'Vid#RegionOfInterest', visible: true }, { id: 'Vid#ROILeft', visible: true }]), expected: sheetList(h.plan()).find(sheet => sheet.id === 'hdr')!.view });
    // A save is published within a tenth of a second; the page that saved gets the rows in its reply at once.
    await until(() => h.observed().rows['u1#1']?.limits['Vid#CustomSize'] !== undefined, 'the newly shown columns are published');
    // Custom Size/Pos is off, and the unit still takes Custom Size. ROI Left really does wait for Region Of Interest.
    assert.equal(h.observed().rows['u1#1']!.locked['Vid#CustomSize'], undefined);
    assert.match(h.observed().rows['u1#1']!.locked['Vid#ROILeft']!, /prerequisite/);
    assert.deepEqual(h.observed().rows['u1#1']!.limits['Vid#CustomSize'], { precision: 1, min: 10, max: 200, step: 0.1, units: '%' });
    await h.save({ kind: 'edit', edits: [{ rowId: 'u1', columnId: 'ChannelName1', value: 'CAM 13', expected: '' }, { rowId: 'u1', columnId: 'SystemName', value: 'Truck A', expected: '' }, { rowId: 'u1#1', columnId: 'Vid#ColorHDRTransform', value: '8', expected: '' }, { rowId: 'u1#1', columnId: 'Vid#ROILeft', value: '50.0', expected: '' }] });
    assert.deepEqual(pendingFields(h.plan(), h.observed(), 'u1').map(f => f.id).sort(), ['ChannelName1', 'SystemName']);
    assert.equal(unit.writes.length, 0, 'staging sends nothing');
    assert.deepEqual((await h.call('send', { rowId: 'u1', fieldIds: ['ChannelName1', 'SystemName'] })).outcomes, [{ fieldId: 'ChannelName1', status: 'verified' }, { fieldId: 'SystemName', status: 'verified' }]);
    assert.deepEqual(unit.writes, [{ id: 'eParamID_Vid1_ChannelName', value: 'CAM 13' }, { id: 'eParamID_SystemName', value: 'Truck A' }]);
    const sent = await h.call('send', { rowId: 'u1#1', fieldIds: ['Vid#ColorHDRTransform', 'Vid#ROILeft'] });
    assert.equal(sent.outcomes![0]!.status, 'verified'); assert.equal(sent.outcomes![1]!.status, 'failed'); assert.match(sent.outcomes![1]!.message!, /prerequisite/);
    assert.equal(unit.values.eParamID_Vid1ColorHDRTransform, '8'); assert.equal(unit.values.eParamID_Vid1ROILeft, '100');
    // The reply carries the rows as they are now, which is what the page shows; the published state follows within a tenth of a second.
    assert.match(fromWire(sent).rows['u1#1']!.errors['Vid#ROILeft']!, /prerequisite/);
    // The setting that switches it on is listed later in the same Send, and Send puts it first.
    await h.save({ kind: 'edit', edits: [{ rowId: 'u1#1', columnId: 'Vid#RegionOfInterest', value: '3', expected: '' }, { rowId: 'u1#1', columnId: 'Vid#CustomSize', value: '120.0', expected: '' }] });
    const again = await h.call('send', { rowId: 'u1#1', fieldIds: ['Vid#ROILeft', 'Vid#RegionOfInterest', 'Vid#CustomSize'] });
    assert.deepEqual(again.outcomes!.map(outcome => outcome.fieldId + ' ' + outcome.status), ['Vid#RegionOfInterest verified', 'Vid#ROILeft verified', 'Vid#CustomSize verified']);
    assert.equal(unit.values.eParamID_Vid1ROILeft, '500'); assert.equal(unit.values.eParamID_Vid1CustomSize, '1200'); assert.equal(unit.values.eParamID_Vid1CustomSizePos, '0');
    assert.equal(fromWire(again).rows['u1#1']!.errors['Vid#ROILeft'], undefined);
    // AFD still holds Custom Size, as on the unit.
    unit.change('eParamID_Vid1AFDActive', '1');
    await until(() => !!h.observed().rows['u1#1']!.locked['Vid#CustomSize'], 'AFD locks Custom Size');
    unit.ignoreWrites = true;
    await h.save(edit('u1#2', 'Vid#ColorHDRTransform', '1'));
    const unconfirmed = await h.call('send', { rowId: 'u1#2', fieldIds: ['Vid#ColorHDRTransform'] });
    assert.match(unconfirmed.outcomes![0]!.message!, /did not confirm/);
    assert.equal(valueOf(h.plan(), 'u1#2', 'Vid#ColorHDRTransform'), '1', 'the unconfirmed setting stays staged');
    unit.ignoreWrites = false;
    await h.save(edit('u1', 'unit-allow', 'FALSE', 'TRUE'));
    await assert.rejects(h.call('send', { rowId: 'u1#2', fieldIds: ['Vid#ColorHDRTransform'] }), /Allow sends is off/);
    assert.ok(h.logs.some(entry => entry.level === 'info' && /Vid#ColorHDRTransform = 8: Confirmed/.test(entry.message)));
  } finally { await h.stop(); await unit.close(); }
});
test('the Master selection covers ticked channels, including those of a unit that is not connected, which take presets', async () => {
  const unit = await fakeUnit(), plan = planFor(unit); plan.units.push(newUnit('u2', 'Away', '127.0.0.1:9')); plan.masterSync = true; plan.master = ['u1#1', 'u1#3', 'u2#1'];
  const h = host(plan);
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live');
    assert.deepEqual(masterRows(h.plan(), h.observed()).map(row => row.id), ['u1#1', 'u1#3', 'u2#1']);
    await h.save({ kind: 'units', add: [], remove: [h.plan().units[1]!] });
    assert.deepEqual(h.plan().master, ['u1#1', 'u1#3']);
  } finally { await h.stop(); await unit.close(); }
});
test('units from version 1 are used at once, saved by the first command, and not brought back after being removed', async () => {
  const unit = await fakeUnit(), earlier = { devices: [{ id: 'unit-1', values: { name: 'Bench', address: 'http://' + unit.host, access: 'control' } }, { id: 'unit-2', values: { name: '', address: 'http://10.9.9.9', access: 'monitor' } }] };
  const h = host(defaultDocument(), { earlier });
  let saved: FsDocument;
  try {
    await h.backend.start!();
    // Nothing can be saved while the worker starts, but the unit is already being read and a button could reach it.
    assert.deepEqual(h.plan().units, []);
    assert.deepEqual(h.logs.filter(entry => entry.level === 'error'), []);
    await until(() => h.observed().units['unit-1']?.state === 'live');
    const opened = await h.call('snapshot');
    assert.deepEqual(opened.document.units.map(item => [item.id, item.values['unit-name'], item.values['unit-host'], item.values['unit-allow']]), [['unit-1', 'Bench', unit.host, 'TRUE'], ['unit-2', 'FS-HDR 2', '10.9.9.9', 'FALSE']]);
    assert.deepEqual(h.plan().units, opened.document.units);
    assert.equal(h.plan().adopted, true);
    await h.save({ kind: 'units', add: [], remove: h.plan().units });
    saved = h.plan();
    assert.deepEqual(saved.units, []);
  } finally { await h.stop(); }
  const again = host(saved!, { earlier });
  try {
    await again.backend.start!();
    assert.deepEqual((await again.call('snapshot')).document.units, []);
  } finally { await again.stop(); await unit.close(); }
});
test('units saved in 1.3.1’s connection settings come across view-only, and a button press saves them too', async () => {
  const unit = await fakeUnit(), id = '0f0e0d0c-0b0a-4908-8706-050403020100';
  const h = host(defaultDocument(), { settings: { devicesLayout: { version: 1 }, devices: [{ id, values: { name: '1', address: unit.host, access: 'monitor' } }] } });
  try {
    await h.backend.start!();
    await until(() => h.observed().units[id]?.state === 'live');
    const result = await h.backend.execute!('set-hdr-transform', { values: { 'module.targets': 'all', 'module.processor': '2', 'module.transform': '8' } } as never, { signal: new AbortController().signal } as never) as { status: string };
    assert.notEqual(result.status, 'success');
    assert.deepEqual(unit.writes, []);
    assert.deepEqual(h.plan().units.map(item => [item.id, item.values['unit-name'], item.values['unit-host'], item.values['unit-allow']]), [[id, '1', unit.host, 'FALSE']]);
  } finally { await h.stop(); await unit.close(); }
});
test('a button press sets one transform on the chosen units, and its feedback follows the unit', async () => {
  const a = await fakeUnit(), b = await fakeUnit(), h = host(planFor(a, b));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().units.u2?.state === 'live');
    await until(() => h.feedback.some(item => item.id === 'all-online' && item.state === 'active'), 'All online turns on');
    const values = { 'module.targets': 'all', 'module.processor': '2', 'module.transform': '8' };
    h.backend.subscribeFeedback!([{ id: 'hdr-transform-matches', fields: { values } }] as never, { signal: new AbortController().signal } as never);
    assert.equal(h.feedback.at(-1)!.state, 'inactive');
    const result = await h.backend.execute!('set-hdr-transform', { values } as never, { signal: new AbortController().signal } as never) as { status: string };
    assert.equal(result.status, 'success');
    assert.deepEqual([a.values.eParamID_Vid2ColorHDRTransform, b.values.eParamID_Vid2ColorHDRTransform], ['8', '8']);
    await until(() => h.feedback.at(-1)!.id === 'hdr-transform-matches' && h.feedback.at(-1)!.state === 'active', 'feedback turns on');
    b.change('eParamID_Vid2ColorHDRTransform', '3');
    await until(() => h.feedback.at(-1)!.id === 'hdr-transform-matches' && h.feedback.at(-1)!.state === 'inactive', 'feedback follows a change at the unit');
    const one = await h.backend.execute!('set-hdr-transform', { values: { ...values, 'module.targets': 'http://' + b.host, 'module.transform': '1' } } as never, { signal: new AbortController().signal } as never) as { status: string };
    assert.equal(one.status, 'success'); assert.deepEqual([a.values.eParamID_Vid2ColorHDRTransform, b.values.eParamID_Vid2ColorHDRTransform], ['8', '1']);
    const choices = await h.backend.discoverChoices!({ provider: 'fshdr-targets', search: '', limit: 10 } as never, { signal: new AbortController().signal } as never) as { choices: { id: string }[] };
    assert.deepEqual(choices.choices.map(choice => choice.id), ['all', 'http://' + a.host, 'http://' + b.host]);
  } finally { await h.stop(); await a.close(); await b.close(); }
});
test('the lane in the Button Matrix says which units are offline, and dims the rows aimed at them', async () => {
  const a = await fakeUnit(), b = await fakeUnit(), c = await fakeUnit(), h = host(planFor(a, b, c), { hostFeatures: ['module-matrix-summary-v1', 'module-matrix-cell-states-v1'] });
  type Said = { id: string; state: string; observedAt: string | null; fields: { actionId: string }; appearance?: { lane?: unknown; cells?: Record<string, unknown> } };
  const last = (actionId: string) => (h.feedback as unknown as Said[]).filter(item => item.fields?.actionId === actionId).at(-1)!;
  const column = '4d5c4a0e-7c1c-4f0c-9d5e-0f5a2f8f7a11';
  const row = (actionId: string, targets: string) => ({ id: 'hdr-transform-matches', fields: { actionId, actionColumnId: column, values: { 'module.targets': targets, 'module.processor': '2', 'module.transform': '3' } } });
  try {
    await h.backend.start!();
    await until(() => ['u1', 'u2', 'u3'].every(id => h.observed().units[id]?.state === 'live'));
    h.backend.subscribeFeedback!([
      { id: 'hdr-transform-matches', fields: { actionId: 'column-' + column, actionColumnId: column, values: { 'module.targets': '', 'module.processor': '1', 'module.transform': '3', enabled: false } } },
      row('to-a', 'http://' + a.host), row('to-b', 'http://' + b.host), row('to-all', 'all'),
    ] as never, { signal: new AbortController().signal } as never);
    // Every unit is here: the lane has nothing to add, and no row carries a mark.
    assert.deepEqual(last('column-' + column).appearance, { lane: null });
    for (const id of ['to-a', 'to-b', 'to-all']) { assert.equal(last(id).state, 'active'); assert.equal(last(id).appearance, undefined, id); }

    await b.close();
    await until(() => h.observed().units.u2?.state === 'offline', 'the second unit goes offline');
    await until(() => last('column-' + column).appearance?.lane !== null, 'the lane says so');
    assert.deepEqual(last('column-' + column).appearance, { lane: { attention: '1 unit offline', warning: 'FS-HDR 2 offline' } });
    assert.equal(last('column-' + column).state, 'unavailable');
    const stale = { color: null, stale: { reason: 'FS-HDR 2 is offline' } };
    for (const id of ['to-b', 'to-all']) {
      assert.equal(last(id).state, 'unavailable');
      assert.deepEqual(last(id).appearance, { cells: { 'module.targets': stale, 'module.processor': stale, 'module.transform': stale } }, id);
    }
    // The row aimed at a unit that is here is as it was. Nothing in this lane is ever "not sent": a row is sent by a key press.
    assert.equal(last('to-a').state, 'active'); assert.equal(last('to-a').appearance, undefined);
    assert.ok((h.feedback as unknown as Said[]).every(item => !JSON.stringify(item.appearance ?? {}).includes('notSent')));

    await c.close();
    await until(() => h.observed().units.u3?.state === 'offline', 'the third unit goes offline');
    await until(() => JSON.stringify(last('column-' + column).appearance).includes('2 units'), 'the lane counts both');
    assert.deepEqual(last('column-' + column).appearance, { lane: { attention: '2 units offline', warning: 'FS-HDR 2 and FS-HDR 3 offline' } });
    assert.deepEqual((last('to-all').appearance!.cells!['module.transform'] as { stale: unknown }).stale, { reason: 'FS-HDR 2 and FS-HDR 3 are offline' });
  } finally { await h.stop(); await a.close(); await b.close().catch(() => undefined); await c.close().catch(() => undefined); }
});
test('on a Hubble that hands it no feature list, the lane and its rows are as they were before 2.5.0', async () => {
  const a = await fakeUnit(), b = await fakeUnit();
  const column = '4d5c4a0e-7c1c-4f0c-9d5e-0f5a2f8f7a11';
  const row = (actionId: string, targets: string) => ({ id: 'hdr-transform-matches', fields: { actionId, actionColumnId: column, values: { 'module.targets': targets, 'module.processor': '2', 'module.transform': '3' } } });
  const subscriptions = [{ id: 'hdr-transform-matches', fields: { actionId: 'column-' + column, actionColumnId: column, values: { 'module.targets': '', 'module.processor': '1', 'module.transform': '3', enabled: false } } }, row('to-a', 'http://' + a.host), row('to-b', 'http://' + b.host)];
  // No list at all (today's stable Hubble), and a list without the two features: the same either way.
  for (const hostFeatures of [undefined, ['module-matrix-v1', 'module-host-features-v1']]) {
    const h = host(planFor(a, b), hostFeatures ? { hostFeatures } : {});
    try {
      await h.backend.start!();
      await until(() => h.observed().units.u1?.state === 'live');
      h.backend.subscribeFeedback!(subscriptions as never, { signal: new AbortController().signal } as never);
      const said = () => (h.feedback as unknown as { id: string; state: string; fields?: { actionId: string }; appearance?: unknown }[]).filter(item => item.id === 'hdr-transform-matches');
      // Whether the second unit is there or not, nothing 2.5.0 added is ever sent.
      await until(() => said().some(item => item.fields?.actionId === 'to-a' && item.state === 'active'));
      assert.ok(said().every(item => item.appearance === undefined), 'no appearance on any feedback');
      assert.equal(said().filter(item => item.fields?.actionId === 'column-' + column).at(-1)!.state, 'unavailable');
      assert.ok(!JSON.stringify(h.feedback).match(/lane|stale|notSent/));
    } finally { await h.stop(); }
  }
  await a.close(); await b.close();
});
test('with the connection switched off in Hubble nothing is contacted or sent', async () => {
  const unit = await fakeUnit(), h = host(planFor(unit), { connectionEnabled: false });
  try {
    await h.backend.start!();
    await delay(150);
    assert.equal(h.observed().units.u1!.state, 'disabled');
    await h.save(edit('u1', 'ChannelName1', 'CAM 13'));
    await assert.rejects(h.call('send', { rowId: 'u1', fieldIds: ['ChannelName1'] }), /switched off/);
    assert.equal(unit.writes.length, 0);
  } finally { await h.stop(); await unit.close(); }
});

test('a unit that is not connected takes presets with the firmware list’s choices and ranges, and they send once it is live', async () => {
  const unit = await fakeUnit(), plan = planFor(unit); plan.units[0]!.values['unit-host'] = '127.0.0.1:9';
  const h = host(plan);
  try {
    await h.backend.start!();
    await h.save({ kind: 'view', sheetId: 'hdr', view: withColumnVisibility(sheetList(h.plan()).find(sheet => sheet.id === 'hdr')!.view, [{ id: 'Vid#CustomSizePos', visible: true }, { id: 'Vid#CustomSize', visible: true }]), expected: sheetList(h.plan()).find(sheet => sheet.id === 'hdr')!.view });
    await until(() => h.observed().rows['u1#1']?.planned === true && h.observed().rows['u1#1']!.limits['Vid#CustomSize'] !== undefined, 'planned rows');
    const seen = h.observed(), row = seen.rows['u1#1']!;
    assert.deepEqual(Object.keys(row.values), [], 'nothing is known about the unit yet');
    assert.deepEqual(row.limits['Vid#CustomSize'], { precision: 1, min: 10, max: 200, step: 0.1, units: '%' });
    assert.equal(row.locked['Vid#CustomSize'], undefined, 'a preset is not held back by a prerequisite the unit might already have on');
    assert.ok(seen.choiceSets[row.choices['Vid#ColorHDRTransform']!]!.some(choice => choice.label === 'BBC HLG LUT'));
    assert.match(String((normalize(row, fields.find(field => field.id === 'Vid#CustomSize')!, '250') as { error?: string }).error), /from 10 to 200/);
    // Custom Size is staged before the setting it depends on. Send puts Custom Size/Pos first.
    await h.save({ kind: 'edit', edits: [{ rowId: 'u1#1', columnId: 'Vid#CustomSize', value: '120.0', expected: '' }, { rowId: 'u1#1', columnId: 'Vid#CustomSizePos', value: '1', expected: '' }] });
    assert.deepEqual(pendingFields(h.plan(), h.observed(), 'u1#1').map(field => field.id), ['Vid#CustomSize', 'Vid#CustomSizePos']);
    await assert.rejects(h.call('send', { rowId: 'u1#1', fieldIds: ['Vid#CustomSize'] }), /offline/);
    await h.save(edit('u1', 'unit-host', unit.host, '127.0.0.1:9'));
    await until(() => h.observed().units.u1?.state === 'live', 'the unit connects');
    assert.equal(valueOf(h.plan(), 'u1#1', 'Vid#CustomSize'), '120.0', 'presets stay staged when the unit connects');
    assert.equal(unit.writes.length, 0, 'connecting sends nothing by itself');
    const sent = await h.call('send', { rowId: 'u1#1', fieldIds: ['Vid#CustomSize', 'Vid#CustomSizePos'] });
    assert.deepEqual(sent.outcomes!.map(outcome => outcome.fieldId + ' ' + outcome.status), ['Vid#CustomSizePos verified', 'Vid#CustomSize verified']);
    assert.deepEqual([unit.values.eParamID_Vid1CustomSizePos, unit.values.eParamID_Vid1CustomSize], ['1', '1200']);
  } finally { await h.stop(); await unit.close(); }
});
test('a simulated unit runs inside the worker with no address, takes sends, and keeps them over a restart', async () => {
  const plan = defaultDocument(); plan.units = [{ ...newUnit('s1', 'Sim 1', ''), values: { ...newUnit('s1', 'Sim 1', '').values, 'unit-simulated': 'TRUE' } }];
  const h = host(plan);
  let again: ReturnType<typeof host> | undefined;
  try {
    await h.backend.start!();
    await until(() => h.observed().units.s1?.state === 'live', 'the simulated unit is live');
    const seen = h.observed().units.s1!;
    assert.deepEqual([seen.simulated, seen.channels, seen.mode, seen.name, seen.remote], [true, [1, 2, 3, 4], 'HD/SD 4 Ch', 'Sim 1', true]);
    assert.equal(h.observed().rows['s1#1']!.signal, 'No Input');
    await h.save({ kind: 'edit', edits: [{ rowId: 's1#2', columnId: 'Vid#ColorHDRTransform', value: '8', expected: '' }, { rowId: 's1', columnId: 'ChannelName1', value: 'CAM 1', expected: '' }] });
    assert.deepEqual((await h.call('send', { rowId: 's1#2', fieldIds: ['Vid#ColorHDRTransform'] })).outcomes, [{ fieldId: 'Vid#ColorHDRTransform', status: 'verified' }]);
    assert.deepEqual((await h.call('send', { rowId: 's1', fieldIds: ['ChannelName1'] })).outcomes, [{ fieldId: 'ChannelName1', status: 'verified' }]);
    await until(() => h.observed().rows['s1#2']!.values['Vid#ColorHDRTransform'] === '8', 'the simulated unit reports the new value');
    assert.deepEqual(h.observed().units.s1!.changes, { 's1#2': { 'Vid#ColorHDRTransform': '8' }, s1: { ChannelName1: 'CAM 1' } });
    assert.deepEqual(h.simulated().units.s1, { eParamID_Vid2ColorHDRTransform: '8', eParamID_Vid1_ChannelName: 'CAM 1' }, 'saved by the send command');
    await h.stop();
    again = host(h.plan(), { simulated: h.simulated() });
    await again.backend.start!();
    await until(() => again!.observed().rows['s1#2']?.values['Vid#ColorHDRTransform'] === '8', 'the restarted worker brings the simulated unit back with its settings');
    // A new mode is a restart of the simulated unit, with one channel.
    await again.save(edit('s1', 'unit-mode', '2'));
    await until(() => again!.observed().units.s1?.state === 'live' && again!.observed().units.s1!.channels.join() === '0', 'the simulated unit restarts in 4K/UHD');
    // Turned off, the row is a plain unit again and the simulated settings go.
    await again.save(edit('s1', 'unit-simulated', 'FALSE', 'TRUE'));
    await until(() => again!.observed().units.s1?.state === 'unset', 'no longer simulated');
    assert.deepEqual(again.simulated().units, {});
  } finally { await h.stop(); await again?.stop(); }
});
test('buttons never control a simulated unit, and it does not count towards All online', async () => {
  const real = await fakeUnit(), plan = planFor(real);
  plan.units.push({ ...newUnit('s2', 'Sim 2', '10.0.0.42'), values: { ...newUnit('s2', 'Sim 2', '10.0.0.42').values, 'unit-simulated': 'TRUE' } });
  const h = host(plan);
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().units.s2?.state === 'live');
    await until(() => h.feedback.some(item => item.id === 'all-online' && item.state === 'active'), 'All online counts the real unit only');
    const values = { 'module.targets': 'all', 'module.processor': '2', 'module.transform': '8' };
    const all = await h.backend.execute!('set-hdr-transform', { values } as never, { signal: new AbortController().signal } as never) as { status: string };
    assert.equal(all.status, 'success'); assert.equal(real.values.eParamID_Vid2ColorHDRTransform, '8');
    assert.notEqual(h.observed().rows['s2#2']!.values['Vid#ColorHDRTransform'], '8', 'All configured units leaves the simulated unit alone');
    const named = await h.backend.execute!('set-hdr-transform', { values: { ...values, 'module.targets': '10.0.0.42' } } as never, { signal: new AbortController().signal } as never) as { status: string };
    assert.equal(named.status, 'failure');
    assert.ok(h.logs.length >= 0);
    const choices = await h.backend.discoverChoices!({ provider: 'fshdr-targets', search: '', limit: 10 } as never, { signal: new AbortController().signal } as never) as { choices: { id: string }[] };
    assert.deepEqual(choices.choices.map(choice => choice.id), ['all', 'http://' + real.host]);
  } finally { await h.stop(); await real.close(); }
});
test('forty units that are not connected, with every column shown, stay well inside Hubble’s 256K state limit', async () => {
  const plan = defaultDocument();
  plan.units = Array.from({ length: 40 }, (_, index) => newUnit('u' + (index + 1), 'FS-HDR ' + (index + 1), '127.0.0.1:' + (9 + index)));
  // The worker reads every setting a sheet can show, so with nothing hidden it observes them all.
  const showAll = (view: FsDocument['view']) => ({ ...view, hidden: [], hiddenGroups: [] });
  plan.sheets = plan.sheets.map(sheet => sheet.view ? { ...sheet, view: showAll(sheet.view) } : sheet);
  plan.view = showAll(plan.view);
  const h = host(plan);
  try {
    await h.backend.start!();
    await until(() => Object.values(h.observed().rows).filter(row => row.planned).length === 40 * 5, 'every unit and channel row is planned');
    const sent = JSON.stringify(h.states.at(-1)!.values);
    assert.ok(sent.length < 128 * 1024, 'published state is ' + sent.length + ' characters');
    const row = h.observed().rows['u40#4']!;
    assert.deepEqual(row.limits['Vid#CustomSize'], { precision: 1, min: 10, max: 200, step: 0.1, units: '%' }, 'every row gets its limits back from the shared shape');
    assert.ok(h.observed().choiceSets[row.choices['Vid#ColorHDRTransform']!]!.some(choice => choice.label === 'BBC HLG LUT'));
  } finally { await h.stop(); }
});

test('the page gets back exactly what the worker observed, with setting names sent once instead of in every row', () => {
  const size = { precision: 1, min: 10, max: 200, step: 0.1, units: '%' };
  const observed: Observed = { units: {}, choiceSets: [[{ value: '4', label: 'Off' }, { value: '8', label: 'Colorfront Engine-TV' }]], rows: {
    u1: { values: { SystemName: 'Truck A', ChannelName1: '' }, locked: { ChannelName2: 'Not available in this operating mode.' }, choices: {}, limits: { SystemName: { minLength: 1, maxLength: 20 } }, errors: {}, sending: [], queued: [] },
    'u1#1': { values: { 'Vid#ColorHDRTransform': '4', 'Vid#CustomSize': '100.0' }, locked: { 'Vid#CustomSize': PREREQUISITE }, choices: { 'Vid#ColorHDRTransform': 0 }, limits: { 'Vid#CustomSize': size }, errors: { 'Vid#ColorHDRTransform': 'The unit did not answer, so the result is unknown.' }, sending: ['Vid#CustomSize'], queued: [], signal: '1080p 23.98' },
    'u1#2': { values: { 'Vid#ColorHDRTransform': '8', 'Vid#CustomSize': '120.0' }, locked: {}, choices: { 'Vid#ColorHDRTransform': 0 }, limits: { 'Vid#CustomSize': size }, errors: {}, sending: [], queued: ['Vid#ColorHDRTransform'], signal: '' },
    u2: { values: {}, locked: { SystemName: 'The unit reports this value. It can’t be set.' }, choices: {}, limits: {}, errors: {}, sending: [], queued: [], planned: true },
  } };
  const wire = toWire(observed);
  assert.deepEqual(fromWire(JSON.parse(JSON.stringify(wire)) as WireObserved), observed);
  assert.ok(['u1', 'u2'].every(rowId => !JSON.stringify(wire.rows[rowId]).includes('Name')), 'a row with nothing pending is values and cell numbers, no setting names');
});

test('forty live units, every column shown and each on its own transforms, stay well inside Hubble’s 256K state limit', async () => {
  // Past the limit the worker stops. Each channel here is on a different transform, so rows differ in their locks and choices.
  const transforms = ['0', '5', '8', '1', '7', '2', '3', '4'];
  const plan = defaultDocument();
  plan.units = Array.from({ length: 40 }, (_, index) => { const unit = newUnit('s' + (index + 1), 'Sim ' + (index + 1), ''); unit.values['unit-simulated'] = 'TRUE'; return unit; });
  const showAll = (view: FsDocument['view']) => ({ ...view, hidden: [], hiddenGroups: [] });
  plan.sheets = plan.sheets.map(sheet => sheet.view ? { ...sheet, view: showAll(sheet.view) } : sheet);
  plan.view = showAll(plan.view);
  const changes = Object.fromEntries(plan.units.map((unit, index) => [unit.id, Object.fromEntries([1, 2, 3, 4].map(n => ['eParamID_Vid' + n + 'ColorHDRTransform', transforms[(index + n) % 8]!]))]));
  const h = host(plan, { simulated: { version: 1, units: changes } });
  try {
    await h.backend.start!();
    await until(() => Object.values(h.observed().units).filter(unit => unit.state === 'live').length === 40, 'all forty units live');
    const sent = JSON.stringify(h.states.at(-1)!.values);
    assert.ok(sent.length < 160 * 1024, 'published state is ' + sent.length + ' characters');
    const seen = h.observed();
    assert.deepEqual([1, 2, 3, 4].map(n => seen.rows['s3#' + n]!.values['Vid#ColorHDRTransform']), ['1', '7', '2', '3']);
    assert.ok(seen.choiceSets[seen.rows['s40#4']!.choices['Vid#ColorHDRTransform']!]!.some(choice => choice.label === 'BBC HLG LUT'));
    assert.ok(Object.keys(seen.rows['s40#4']!.locked).length > 0, 'locks come back too');
  } finally { await h.stop(); }
});

test('row numbers pack into one character each where they can, and come back exactly', () => {
  const list = [0, 1, 31, 32, 33, 1023, 1024, 40_000, 0, 5, 0, 0];
  const text = packNumbers(list);
  assert.match(text, /^[A-Za-z0-9_-]*$/, 'nothing JSON has to escape');
  assert.deepEqual(unpackNumbers(text, list.length), list);
  assert.equal(packNumbers([1, 2, 3]).length, 3);
  assert.equal(packNumbers([0, 0, 0]), '', 'a row of nothing is empty');
  assert.deepEqual(unpackNumbers('', 3), [0, 0, 0]);
});

test('state that would go past Hubble’s limit leaves the rows out and says so, instead of stopping the worker', () => {
  const observed: Observed = { units: { u1: { state: 'live', host: '10.0.0.1', error: null, mode: 'HD/SD 4 Ch', channels: [1], remote: true, name: 'Truck A' } }, choiceSets: [], rows: {
    u1: { values: { SystemName: 'Truck A'.repeat(50) }, locked: {}, choices: {}, limits: {}, errors: {}, sending: [], queued: [] },
  } };
  const fits = withinLimit(observed, { sequence: 7 });
  assert.equal(fits.tooLarge, undefined); assert.ok(Object.keys(fits.rows as object).length === 1);
  const over = withinLimit(observed, { sequence: 7 }, 300);
  assert.equal(over.tooLarge, true); assert.deepEqual(over.rows, {}); assert.equal(over.sequence, 7);
  assert.equal((over.units as Observed['units']).u1!.name, 'Truck A', 'units still go, so Setup still shows them');
});

test('a slider being dragged sends straight to the unit, without staging or logging, and only where sends are allowed', async () => {
  const unit = await fakeUnit(), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live');
    const live = (writes: unknown[], final = false) => h.call('live', { writes, final }) as unknown as Promise<{ outcomes: { rowId: string; status: string; message?: string }[] }>;
    const before = h.logs.length;
    assert.deepEqual((await live([{ rowId: 'u1#1', fieldId: 'Vid#CustomSize', value: '101.5' }, { rowId: 'u1#2', fieldId: 'Vid#CustomSize', value: '101.5' }])).outcomes.map(o => o.status), ['verified', 'verified']);
    assert.equal(unit.values.eParamID_Vid1CustomSize, '1015'); assert.equal(unit.values.eParamID_Vid2CustomSize, '1015');
    assert.equal(valueOf(h.plan(), 'u1#1', 'Vid#CustomSize'), '', 'nothing is staged');
    assert.equal(h.logs.length, before, 'drag steps are not logged');
    // The same value again is not written twice.
    const writes = unit.writes.length;
    await live([{ rowId: 'u1#1', fieldId: 'Vid#CustomSize', value: '101.5' }], true);
    assert.equal(unit.writes.length, writes);
    assert.deepEqual(h.logs.slice(before).map(entry => entry.message), ['FS-HDR 1 channel 1 Vid#CustomSize = 101.5 (slider): Confirmed'], 'the release is logged');
    // Out of range comes back as a failure; a setting that isn't a slider is refused outright.
    assert.equal((await live([{ rowId: 'u1#1', fieldId: 'Vid#CustomSize', value: '250.0' }])).outcomes[0]!.status, 'failed');
    await assert.rejects(live([{ rowId: 'u1#1', fieldId: 'Vid#ColorHDRTransform', value: '1' }]), /Invalid live setting/);
    await h.save(edit('u1', 'unit-allow', 'FALSE', 'TRUE'));
    const refused = await live([{ rowId: 'u1#1', fieldId: 'Vid#CustomSize', value: '102.0' }]);
    assert.match(refused.outcomes[0]!.message!, /Allow sends is off/); assert.equal(unit.values.eParamID_Vid1CustomSize, '1015');
  } finally { await h.stop(); await unit.close(); }
});
test('an FS-HDR’s name and a channel’s name cleared in Hubble stay blank: saved, shown blank, not filled from the unit while it keeps its own name, and never sent', async () => {
  // Owner decision 28. The unit can't hold a blank name (System Name 1 to 20 characters, Channel Name 1 to 9), so it keeps its own.
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  let again: ReturnType<typeof host> | undefined;
  const blankLabel = (rowId: string, columnId: string, expected = ''): Mutation => ({ kind: 'edit', edits: [{ rowId, columnId, value: '', expected, blank: true }] });
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live', 'the unit is live');
    // The page took the unit's name into the plan, as it does for every live unit.
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const before = h.plan();
    // Delete on the FS-HDR name empties the plan's own name and stages nothing; Delete on Ch 2 holds it blank. Each keeps the
    // unit's own name beside it (decision 39), so the unit's name doesn't fill it while the unit keeps it.
    await h.save(clearing(h.plan(), h.observed(), 'unit-name'));
    await h.save(clearing(h.plan(), h.observed(), 'ChannelName2'));
    let doc = h.plan(), seen = h.observed();
    const [kept] = doc.units;
    assert.equal(kept!.values['unit-name'], ''); assert.equal(kept!.values.ChannelName2, ''); assert.equal('SystemName' in kept!.values, false);
    assert.equal(shownName(seen, kept!), '', 'shown blank, though the unit says Truck A');
    assert.equal(shownLabel(seen, kept!, 2), '', 'shown blank, though the unit says Video 2');
    assert.equal(shownLabel(seen, kept!, 3), 'Video 3', 'a label nobody cleared still shows the unit’s');
    assert.deepEqual(reportedEdits(doc, seen), [], 'the unit’s own name never fills it again');
    assert.deepEqual(pendingFields(doc, seen, 'u1'), [], 'nothing waits to be sent');
    // Where a name has to be said, the unit's place in Setup and the channel's input stand in, and are not saved.
    assert.equal(unitTitle(doc, seen, kept!), 'FS-HDR 1'); assert.equal(labelTitle(seen, kept!, 2), 'Video 2');
    assert.equal(rowTitle(doc, seen, 'u1#2'), 'FS-HDR 1 · Video 2');
    // Undo of the blank label gives back the unit's label; Redo, the undo of that, gives the blank again.
    const undo = inverse(before, blankLabel('u1', 'ChannelName2')), back = applyMutation(doc, undo);
    assert.equal('ChannelName2' in back.units[0]!.values, false); assert.equal(shownLabel(seen, back.units[0]!, 2), 'Video 2');
    assert.equal(applyMutation(back, inverse(doc, undo)).units[0]!.values.ChannelName2, '');
    // An empty value without `blank` is only nothing staged, as before; `blank` is for an input label alone.
    assert.equal('ChannelName3' in applyMutation(doc, edit('u1', 'ChannelName3', '')).units[0]!.values, false);
    assert.throws(() => applyMutation(doc, { kind: 'edit', edits: [{ rowId: 'u1#1', columnId: 'Vid#ColorHDRTransform', value: '', expected: '', blank: true }] }), /input label/);
    // Refresh all reads the unit again, and a worker started afresh on the saved plan reads it from scratch: still blank.
    await h.call('refresh', {});
    await until(() => h.observed().units.u1?.state === 'live', 'live again after the refresh');
    doc = h.plan(); seen = h.observed();
    assert.equal(shownName(seen, doc.units[0]!), ''); assert.equal(shownLabel(seen, doc.units[0]!, 2), ''); assert.deepEqual(reportedEdits(doc, seen), []);
    await h.stop();
    again = host(h.plan());
    await again.backend.start!();
    await until(() => again!.observed().units.u1?.state === 'live', 'live after a restart');
    doc = again.plan(); seen = again.observed();
    assert.equal(shownName(seen, doc.units[0]!), ''); assert.equal(shownLabel(seen, doc.units[0]!, 2), ''); assert.deepEqual(reportedEdits(doc, seen), []);
    // The unit kept its own names, and nothing was written to it.
    assert.equal(unit.values.eParamID_SystemName, 'Truck A'); assert.equal(unit.values.eParamID_Vid2_ChannelName, 'Video 2'); assert.deepEqual(unit.writes, []);
  } finally { await h.stop(); await again?.stop(); await unit.close(); }
});
test('a unit whose name is blank is called by its place in Setup where it has to be named: the Button Matrix lane, its rows and the target menu', async () => {
  const a = await fakeUnit(), b = await fakeUnit(), plan = planFor(a, b);
  for (const unit of plan.units) unit.values['unit-name'] = '';
  const h = host(plan, { hostFeatures: ['module-matrix-summary-v1', 'module-matrix-cell-states-v1'] });
  type Said = { fields: { actionId: string }; appearance?: { lane?: unknown; cells?: Record<string, unknown> } };
  const last = (actionId: string) => (h.feedback as unknown as Said[]).filter(item => item.fields?.actionId === actionId).at(-1)!;
  const column = '4d5c4a0e-7c1c-4f0c-9d5e-0f5a2f8f7a11';
  try {
    await h.backend.start!();
    await until(() => ['u1', 'u2'].every(id => h.observed().units[id]?.state === 'live'));
    const choices = await h.backend.discoverChoices!({ provider: 'fshdr-targets', search: '', limit: 10 } as never, { signal: new AbortController().signal } as never) as { choices: { id: string; label: string }[] };
    assert.deepEqual(choices.choices.map(choice => choice.label), ['All configured units', 'FS-HDR 1 · ' + a.host, 'FS-HDR 2 · ' + b.host]);
    h.backend.subscribeFeedback!([
      { id: 'hdr-transform-matches', fields: { actionId: 'column-' + column, actionColumnId: column, values: { 'module.targets': '', 'module.processor': '1', 'module.transform': '3', enabled: false } } },
      { id: 'hdr-transform-matches', fields: { actionId: 'to-b', actionColumnId: column, values: { 'module.targets': 'http://' + b.host, 'module.processor': '2', 'module.transform': '3' } } },
    ] as never, { signal: new AbortController().signal } as never);
    await b.close();
    await until(() => h.observed().units.u2?.state === 'offline', 'the second unit goes offline');
    await until(() => last('column-' + column).appearance?.lane !== null, 'the lane says so');
    assert.deepEqual(last('column-' + column).appearance, { lane: { attention: '1 unit offline', warning: 'FS-HDR 2 offline' } });
    assert.deepEqual((last('to-b').appearance!.cells!['module.transform'] as { stale: unknown }).stale, { reason: 'FS-HDR 2 is offline' });
    assert.deepEqual(h.plan().units.map(unit => unit.values['unit-name']), ['', ''], 'the names stay blank in the plan');
  } finally { await h.stop(); await a.close(); await b.close().catch(() => undefined); }
});
test('a cleared FS-HDR name and a cleared channel name follow a rename at the unit: each shows the unit’s new name, and the name kept beside it goes', async () => {
  // Owner decision 39: "a blank name should be updated if its renamed on its panel". The fake unit's own change stands in for
  // its front panel: it is not a write from Hubble.
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().rows.u1?.values.ChannelName2 === 'Video 2', 'the unit is live');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    // Cleared as a plan saved before decision 39 holds them, with no name kept beside them (the page keeps one when it clears
    // a name now: the next test). The names the unit reports now are kept, and the cells stay blank.
    await h.save({ kind: 'edit', edits: [{ rowId: 'u1', columnId: 'unit-name', value: '', expected: 'Truck A' }, { rowId: 'u1', columnId: 'ChannelName2', value: '', expected: '', blank: true }] });
    const keep = reportedEdits(h.plan(), h.observed());
    assert.deepEqual(keep, [{ rowId: 'u1', columnId: 'cleared:unit-name', value: 'Truck A', expected: '' }, { rowId: 'u1', columnId: 'cleared:ChannelName2', value: 'Video 2', expected: '' }]);
    await h.save({ kind: 'edit', edits: keep });
    let doc = h.plan();
    assert.deepEqual(doc.units[0]!.values, { 'unit-name': '', 'unit-host': unit.host, 'unit-allow': 'TRUE', ChannelName2: '' });
    assert.deepEqual(doc.units[0]!.cleared, { 'unit-name': 'Truck A', ChannelName2: 'Video 2' });
    assert.equal(shownName(h.observed(), doc.units[0]!), ''); assert.equal(shownLabel(h.observed(), doc.units[0]!, 2), '');
    assert.deepEqual(reportedEdits(doc, h.observed()), [], 'the unit still has the names it had when they were cleared');
    unit.change('eParamID_SystemName', 'Truck B'); unit.change('eParamID_Vid2_ChannelName', 'CAM 2');
    await until(() => h.observed().units.u1?.name === 'Truck B' && h.observed().rows.u1?.values.ChannelName2 === 'CAM 2', 'the worker hears the renames');
    const found = reportedEdits(doc, h.observed());
    assert.deepEqual(found, [
      { rowId: 'u1', columnId: 'unit-name', value: 'Truck B', expected: '' }, { rowId: 'u1', columnId: 'SystemName', value: '', expected: '' },
      { rowId: 'u1', columnId: 'cleared:unit-name', value: '', expected: 'Truck A' },
      { rowId: 'u1', columnId: 'ChannelName2', value: '', expected: '' }, { rowId: 'u1', columnId: 'cleared:ChannelName2', value: '', expected: 'Video 2' },
    ]);
    await h.save({ kind: 'edit', edits: found });
    doc = h.plan();
    const seen = h.observed(), [followed] = doc.units;
    assert.deepEqual(followed!.values, { 'unit-name': 'Truck B', 'unit-host': unit.host, 'unit-allow': 'TRUE' }); assert.equal('cleared' in followed!, false);
    assert.equal(shownName(seen, followed!), 'Truck B'); assert.equal(shownLabel(seen, followed!, 2), 'CAM 2');
    assert.deepEqual(reportedEdits(doc, seen), [], 'nothing more to take');
    // A label nobody cleared still just shows the unit's, and nothing went to the unit.
    assert.equal(shownLabel(seen, followed!, 3), 'Video 3'); assert.deepEqual(unit.writes, []);
  } finally { await h.stop(); await unit.close(); }
});
test('a cleared name stays blank while its unit keeps its own name, over a reconnect, a restart and an import, and one with nothing kept keeps the first name the unit reports', async () => {
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  let again: ReturnType<typeof host> | undefined, imported: ReturnType<typeof host> | undefined;
  const live = (at: ReturnType<typeof host>) => until(() => at.observed().units.u1?.state === 'live' && at.observed().rows.u1?.values.ChannelName2 === 'Video 2', 'live');
  const blank = (at: ReturnType<typeof host>, message: string) => {
    const doc = at.plan(), seen = at.observed();
    assert.deepEqual(reportedEdits(doc, seen), [], message);
    assert.equal(shownName(seen, doc.units[0]!), '', message); assert.equal(shownLabel(seen, doc.units[0]!, 2), '', message);
    assert.deepEqual(doc.units[0]!.cleared, { 'unit-name': 'Truck A', ChannelName2: 'Video 2' }, message);
  };
  try {
    await h.backend.start!(); await live(h);
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    await h.save(clearing(h.plan(), h.observed(), 'unit-name'));
    await h.save(clearing(h.plan(), h.observed(), 'ChannelName2'));
    blank(h, 'blank once cleared');
    await h.call('refresh', {}); await live(h);
    blank(h, 'blank after the unit is read again');
    await h.stop();
    again = host(h.plan()); await again.backend.start!(); await live(again);
    blank(again, 'blank after a restart');
    await again.stop();
    // Exported, and imported into another workspace.
    const copy = validateDocument(JSON.parse(JSON.stringify(ModuleDocumentValueSchema.parse(again.plan()))));
    imported = host(copy); await imported.backend.start!(); await live(imported);
    blank(imported, 'blank after an import');
    // A blank saved before decision 39, or cleared while its unit wasn't live, has nothing kept: the name the unit reports
    // now is kept, and the cell stays blank. A rename after that is followed.
    const old = clone(copy); delete old.units[0]!.cleared!['unit-name'];
    const keep = reportedEdits(old, imported.observed());
    assert.deepEqual(keep, [{ rowId: 'u1', columnId: 'cleared:unit-name', value: 'Truck A', expected: '' }]);
    const kept = applyMutation(old, { kind: 'edit', edits: keep });
    assert.equal(shownName(imported.observed(), kept.units[0]!), ''); assert.deepEqual(reportedEdits(kept, imported.observed()), []);
    assert.equal(rows.clearedName(imported.observed(), { ...kept.units[0]!, values: { ...kept.units[0]!.values, 'unit-host': '' } }, 'unit-name'), '', 'a unit that isn’t live has no name to keep');
    // The fake unit has one event queue: a wait the stopped workers left open takes an event until it times out (250 ms).
    await delay(300);
    unit.change('eParamID_SystemName', 'Truck C');
    await until(() => imported!.observed().units.u1?.name === 'Truck C', 'the rename is heard');
    assert.equal(applyMutation(kept, { kind: 'edit', edits: reportedEdits(kept, imported.observed()) }).units[0]!.values['unit-name'], 'Truck C');
    assert.deepEqual(unit.writes, []);
  } finally { await h.stop(); await again?.stop(); await imported?.stop(); await unit.close(); }
});
test('a name Hubble is sending to the unit is not a rename there: nothing follows or is kept while it is on its way, and the name it lands with is kept', async () => {
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().rows.u1?.values.ChannelName2 === 'Video 2', 'the unit is live');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    await h.save(clearing(h.plan(), h.observed(), 'unit-name'));
    await h.save(clearing(h.plan(), h.observed(), 'ChannelName2'));
    const doc = h.plan(), unitNow = doc.units[0]!;
    // A name the page typed and sent just before it was cleared reaches the unit: the worker is writing it, has it queued, or
    // the page has asked for it and the worker hasn't taken it up yet.
    const landing = (how: 'sending' | 'queued' | 'page'): { seen: Observed; sending?: rows.NameSending } => {
      const seen = clone(h.observed());
      seen.units.u1!.name = 'Truck X'; seen.rows.u1!.values.ChannelName2 = 'CAM X';
      if (how !== 'page') seen.rows.u1![how] = ['SystemName', 'ChannelName2'];
      return { seen, ...(how === 'page' ? { sending: (unitId: string, fieldId: string) => unitId === 'u1' && ['SystemName', 'ChannelName2'].includes(fieldId) } : {}) };
    };
    for (const how of ['sending', 'queued', 'page'] as const) {
      const { seen, sending } = landing(how);
      assert.deepEqual(reportedEdits(doc, seen, sending), [], how + ': nothing follows while a name is on its way');
      // A name cleared while one is on its way keeps nothing, so the name it lands with is not read as a rename.
      assert.equal(rows.clearedName(seen, unitNow, 'unit-name', sending), '', how);
      assert.equal(rows.clearedName(seen, unitNow, 'ChannelName2', sending), '', how);
    }
    // Cleared while on its way, so nothing kept: once it has landed the unit's name is kept, and the cells stay blank.
    const none = clone(doc);
    delete none.units[0]!.cleared;
    const landed = landing('sending').seen; landed.rows.u1!.sending = [];
    const keep = reportedEdits(none, landed);
    assert.deepEqual(keep, [{ rowId: 'u1', columnId: 'cleared:unit-name', value: 'Truck X', expected: '' }, { rowId: 'u1', columnId: 'cleared:ChannelName2', value: 'CAM X', expected: '' }]);
    const after = applyMutation(none, { kind: 'edit', edits: keep });
    assert.equal(shownName(landed, after.units[0]!), ''); assert.equal(shownLabel(landed, after.units[0]!, 2), '');
    assert.deepEqual(reportedEdits(after, landed), []);
  } finally { await h.stop(); await unit.close(); }
});
test('clearing a name and its Undo bring back the name and the name kept beside it together, and a blank that gave way to the unit’s new name leaves no Undo back to it', async () => {
  const start = applyMutation(defaultDocument(), { kind: 'units', add: [newUnit('a', 'Truck A', '10.0.0.1')], remove: [] });
  let saved = start, revision = 1;
  // The unit as it reports itself, and the page's rule for what a blank put back by Undo or Redo keeps (frontend.ts).
  let observed: Observed = { units: { a: { state: 'live', host: '10.0.0.1', error: null, mode: 'HD/SD 4 Ch', channels: [1, 2, 3, 4], remote: true, name: 'Truck A', modeValue: '1' } }, rows: { a: { values: { ChannelName2: 'Video 2' }, locked: {}, choices: {}, limits: {}, errors: {}, sending: [], queued: [] } }, choiceSets: [] };
  const store = new DraftStore({ document: start, revision: '1' }, async operation => { saved = applyMutation(saved, operation); return { document: saved, revision: String(++revision) }; }, (unit, fieldId, asked) => rows.restoredName(observed, unit, fieldId, asked));
  const blankUnit = { id: 'a', values: { 'unit-name': '', 'unit-host': '10.0.0.1', 'unit-allow': 'TRUE', ChannelName2: '' }, cleared: { 'unit-name': 'Truck A', ChannelName2: 'Video 2' } };
  assert.ok(store.submit({ kind: 'edit', edits: [
    { rowId: 'a', columnId: 'unit-name', value: '', expected: 'Truck A' }, { rowId: 'a', columnId: 'cleared:unit-name', value: 'Truck A', expected: '' },
    { rowId: 'a', columnId: 'ChannelName2', value: '', expected: '', blank: true }, { rowId: 'a', columnId: 'cleared:ChannelName2', value: 'Video 2', expected: '' },
  ] }), store.error);
  await store.whenSaved();
  assert.deepEqual(store.document.units[0], blankUnit);
  store.history(false); await store.whenSaved();
  assert.deepEqual(store.document.units[0], { id: 'a', values: { 'unit-name': 'Truck A', 'unit-host': '10.0.0.1', 'unit-allow': 'TRUE' } }, 'Undo brings the name back, and nothing kept');
  store.history(true); await store.whenSaved();
  assert.deepEqual(store.document.units[0], blankUnit, 'Redo clears it again, with the same names kept');
  assert.deepEqual(saved.units[0], blankUnit); assert.equal(store.error, '');
  // Typing a name takes its kept name with it.
  assert.deepEqual(applyMutation(store.document, edit('a', 'unit-name', 'Desk', '')).units[0]!.cleared, { ChannelName2: 'Video 2' });
  // The unit is renamed at its panel: the blanks give way, and Undo no longer goes back to them or to the name before.
  observed = { units: { a: { state: 'live', host: '10.0.0.1', error: null, mode: 'HD/SD 4 Ch', channels: [1, 2, 3, 4], remote: true, name: 'Truck B', modeValue: '1' } }, rows: { a: { values: { ChannelName2: 'CAM 2' }, locked: {}, choices: {}, limits: {}, errors: {}, sending: [], queued: [] } }, choiceSets: [] };
  takeReported(store, () => reportedEdits(store.document, observed)); await store.whenSaved();
  assert.deepEqual(store.document.units[0], { id: 'a', values: { 'unit-name': 'Truck B', 'unit-host': '10.0.0.1', 'unit-allow': 'TRUE' } });
  assert.equal(shownLabel(observed, store.document.units[0]!, 2), 'CAM 2');
  assert.equal(store.undo.length, 0, 'no Undo back to the blank');
  store.history(false); await store.whenSaved();
  assert.deepEqual(store.document.units[0]!.values, { 'unit-name': 'Truck B', 'unit-host': '10.0.0.1', 'unit-allow': 'TRUE' }); assert.equal(store.error, '');
});
test('a label typed over a blank and confirmed sent leaves nothing of itself in Undo: the next Undo is the edit before it', async () => {
  const start = applyMutation(defaultDocument(), { kind: 'units', add: [newUnit('a', 'Truck A', '10.0.0.1')], remove: [] });
  let saved = start, revision = 1;
  const store = new DraftStore({ document: start, revision: '1' }, async operation => { saved = applyMutation(saved, operation); return { document: saved, revision: String(++revision) }; });
  // An earlier edit, which stays in Undo: Allow sends off.
  assert.ok(store.submit(edit('a', 'unit-allow', 'FALSE', 'TRUE')), store.error);
  // Ch 2's label cleared, with the unit's own name kept beside it, then "Wide" typed over the blank: the edits the page makes
  // (ui-grid.ts, stage and keepCleared).
  assert.ok(store.submit({ kind: 'edit', edits: [{ rowId: 'a', columnId: 'ChannelName2', value: '', expected: '', blank: true }, { rowId: 'a', columnId: 'cleared:ChannelName2', value: 'Video 2', expected: '' }] }), store.error);
  assert.ok(store.submit({ kind: 'edit', edits: [{ rowId: 'a', columnId: 'ChannelName2', value: 'Wide', expected: '' }, { rowId: 'a', columnId: 'cleared:ChannelName2', value: '', expected: 'Video 2' }] }), store.error);
  await store.whenSaved();
  // Sent, and the unit confirms "Wide": the page drops the staged label (frontend.ts, dropConfirmed). The name kept beside the
  // blank is part of that cell, so it goes from Undo and Redo with it.
  store.confirm([{ rowId: 'a', columnId: 'ChannelName2', value: '', expected: 'Wide' }]); await store.whenSaved();
  assert.deepEqual(store.undo.map(operation => operation.kind === 'edit' ? operation.edits.map(item => item.columnId) : [operation.kind]), [['unit-allow']], 'only the earlier edit is left to undo');
  store.history(false); await store.whenSaved();
  assert.equal(store.document.units[0]!.values['unit-allow'], 'TRUE', 'the first Undo turns Allow sends back on');
  assert.equal(valueOf(store.document, 'a', 'ChannelName2'), '', 'the sent label is not staged again');
  assert.equal(store.error, '');
});
test('a name typed over a blank, sent and then undone stays blank: the name Hubble sent is not a rename, and Undo and Redo still work', async () => {
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().rows.u1?.values.ChannelName2 === 'Video 2', 'the unit is live');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    // A copy of the page, wired as frontend.ts wires it: its edits save through the worker, and a blank that Undo or Redo puts
    // back keeps the unit's own name as it is then, as a clear does, unless the name it takes away is typed and unsent
    // (restoredName, with the sends the page has on their way).
    const onItsWay = new Set<string>();
    const store = new DraftStore(await h.call('snapshot') as unknown as SaveReceipt, async operation => await h.save(operation) as unknown as SaveReceipt,
      (unitNow, fieldId, asked) => rows.restoredName(h.observed(), unitNow, fieldId, asked, (_unitId, id) => onItsWay.has(id)));
    const adopt = async () => { takeReported(store, () => reportedEdits(store.document, h.observed(), (_unitId, id) => onItsWay.has(id))); await store.whenSaved(); };
    const name = () => store.document.units[0]!.values['unit-name'], kept = () => store.document.units[0]!.cleared?.['unit-name'];
    const typed = (value: string, before: string) => store.submit({ kind: 'edit', edits: [{ rowId: 'u1', columnId: 'unit-name', value, expected: '' }, { rowId: 'u1', columnId: 'SystemName', value, expected: '' }, { rowId: 'u1', columnId: 'cleared:unit-name', value: '', expected: before }] });
    // Delete on the name: blank, with the unit's own name kept beside it.
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error); await store.whenSaved();
    assert.equal(name(), ''); assert.equal(kept(), 'Truck A');
    // "Bench C" typed over the blank, as the page stages it (ui-grid.ts): the name, its System Name to send, the kept name gone.
    assert.ok(typed('Bench C', 'Truck A'), store.error); await store.whenSaved();
    // Send all: the worker writes it and reads it back, and the page drops the staged System Name (frontend.ts, dropConfirmed).
    const sent = await h.call('send', { rowId: 'u1', fieldIds: ['SystemName'] });
    assert.deepEqual(sent.outcomes?.map(outcome => outcome.status), ['verified']);
    store.confirm([{ rowId: 'u1', columnId: 'SystemName', value: '', expected: 'Bench C' }]); await store.whenSaved();
    await until(() => h.observed().units.u1?.name === 'Bench C', 'the unit reports the name Hubble sent');
    await adopt();
    assert.equal(name(), 'Bench C');
    // Undo: the blank comes back, beside the name the unit has now, which Hubble sent, so it is not taken for a rename.
    store.history(false); await store.whenSaved();
    assert.equal(name(), '');
    for (let round = 0; round < 3; round++) { await adopt(); await delay(50); }
    assert.equal(name(), '', 'the blank stays'); assert.equal(kept(), 'Bench C');
    assert.equal(shownName(h.observed(), store.document.units[0]!), '');
    assert.equal(store.redo.length, 1, 'Redo is still there');
    // Redo brings the name back with nothing to send, as the unit has it, and Undo the blank again.
    store.history(true); await store.whenSaved();
    assert.equal(name(), 'Bench C'); assert.equal(valueOf(store.document, 'u1', 'SystemName'), '');
    store.history(false); await store.whenSaved(); await adopt();
    assert.equal(name(), ''); assert.equal(kept(), 'Bench C');
    // Undone while the name is on its way, the unit writing it: nothing is kept then, and the name it lands with is kept, so
    // the blank stays.
    assert.ok(typed('Bench E', 'Bench C'), store.error); await store.whenSaved();
    unit.writeDelay = 300; onItsWay.add('SystemName');
    const landing = h.call('send', { rowId: 'u1', fieldIds: ['SystemName'] });
    await until(() => unit.writes.length === 2, 'the unit is writing the name');
    store.history(false); await store.whenSaved();
    assert.equal(name(), ''); assert.equal(kept(), undefined, 'nothing is kept while a name is on its way');
    assert.deepEqual((await landing).outcomes?.map(outcome => outcome.status), ['verified']);
    onItsWay.delete('SystemName');
    await until(() => h.observed().units.u1?.name === 'Bench E', 'the unit reports the name that landed');
    for (let round = 0; round < 3; round++) { await adopt(); await delay(50); }
    assert.equal(name(), '', 'the blank stays'); assert.equal(kept(), 'Bench E');
    // A rename on the unit's panel after that is followed.
    unit.change('eParamID_SystemName', 'Truck D');
    await until(() => h.observed().units.u1?.name === 'Truck D', 'the rename is heard');
    await adopt();
    assert.equal(name(), 'Truck D'); assert.equal(kept(), undefined);
    assert.deepEqual(unit.writes, [{ id: 'eParamID_SystemName', value: 'Bench C' }, { id: 'eParamID_SystemName', value: 'Bench E' }]);
    assert.equal(store.error, '');
  } finally { await h.stop(); await unit.close(); }
});
/** The page's draft store on the worker, taking what live units report from each state as frontend.ts does, until `done` and for `ms` after. */
async function followUntil(h: ReturnType<typeof host>, store: DraftStore, done: () => boolean, message: string, ms = 600) {
  const round = async () => { takeReported(store, () => reportedEdits(store.document, h.observed())); await store.whenSaved(); await delay(25); };
  for (let i = 0; i < 200 && !done(); i++) await round();
  assert.ok(done(), message);
  for (const end = Date.now() + ms; Date.now() < end;) await round();
}
const pageStore = async (h: ReturnType<typeof host>) => new DraftStore(await h.call('snapshot') as unknown as SaveReceipt, async operation => await h.save(operation) as unknown as SaveReceipt, (unit, fieldId, asked) => rows.restoredName(h.observed(), unit, fieldId, asked));
const simulatedPlan = () => { const plan = defaultDocument(), unit = newUnit('s1', 'Sim A', ''); unit.values['unit-simulated'] = 'TRUE'; plan.units = [unit]; return plan; };
test('a simulated unit whose name is blank starts with the name kept beside it, so its blanks stay over a restart', async () => {
  const h = host(simulatedPlan());
  let again: ReturnType<typeof host> | undefined;
  const live = (at: ReturnType<typeof host>) => until(() => at.observed().units.s1?.state === 'live' && !!at.observed().rows.s1?.values.ChannelName2, 'the simulated unit is live');
  try {
    await h.backend.start!(); await live(h);
    assert.equal(h.observed().units.s1!.name, 'Sim A');
    const label = h.observed().rows.s1!.values.ChannelName2!;
    await h.save(clearing(h.plan(), h.observed(), 'unit-name'));
    await h.save(clearing(h.plan(), h.observed(), 'ChannelName2'));
    assert.deepEqual(h.plan().units[0]!.cleared, { 'unit-name': 'Sim A', ChannelName2: label });
    await h.stop();
    again = host(h.plan(), { simulated: h.simulated() }); await again.backend.start!(); await live(again);
    assert.equal(again.observed().units.s1!.name, 'Sim A', 'the simulated unit starts with the name kept beside the blank');
    assert.deepEqual(reportedEdits(again.plan(), again.observed()), [], 'nothing to follow: no rename');
    assert.equal(shownName(again.observed(), again.plan().units[0]!), ''); assert.equal(shownLabel(again.observed(), again.plan().units[0]!, 2), '');
  } finally { await h.stop(); await again?.stop(); }
});
test('a simulated unit whose Mode is changed in Setup keeps its blank name and blank Ch 1: the unit built again is not a rename', async () => {
  const h = host(simulatedPlan());
  try {
    await h.backend.start!();
    await until(() => h.observed().units.s1?.state === 'live' && !!h.observed().rows.s1?.values.ChannelName1, 'the simulated unit is live');
    const store = await pageStore(h), unit = () => store.document.units[0]!, hd = h.observed().rows.s1!.values.ChannelName1!;
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName1')), store.error);
    await store.whenSaved();
    assert.deepEqual(unit().cleared, { 'unit-name': 'Sim A', ChannelName1: hd });
    // Mode 4K/UHD 1 Ch, as the page stages it: the worker builds the simulated unit again in that mode, where Ch 1's label
    // is another of the unit's settings.
    assert.ok(store.submit(edit('s1', 'unit-mode', '2', valueOf(store.document, 's1', 'unit-mode'))), store.error);
    const inMode = (mode: string) => () => { const seen = h.observed(); return seen.units.s1?.state === 'live' && seen.units.s1.modeValue === mode && !!seen.rows.s1?.values.ChannelName1; };
    await followUntil(h, store, inMode('2'), 'the simulated unit runs in 4K/UHD');
    const uhd = h.observed().rows.s1!.values.ChannelName1!;
    assert.notEqual(uhd, hd);
    assert.equal(unit().values['unit-name'], '', 'the name stays blank'); assert.equal(unit().values.ChannelName1, '', 'Ch 1 stays blank');
    assert.equal(h.observed().units.s1!.name, 'Sim A');
    assert.deepEqual(unit().cleared, { 'unit-name': 'Sim A', ChannelName1: uhd }, 'Ch 1 keeps the name it has in this mode');
    assert.equal(shownName(h.observed(), unit()), ''); assert.equal(shownLabel(h.observed(), unit(), 0), '');
    // And back to HD/SD 4 Ch.
    assert.ok(store.submit(edit('s1', 'unit-mode', '1', '2')), store.error);
    await followUntil(h, store, inMode('1'), 'the simulated unit runs in HD/SD');
    assert.equal(unit().values['unit-name'], ''); assert.equal(unit().values.ChannelName1, '');
    assert.deepEqual(unit().cleared, { 'unit-name': 'Sim A', ChannelName1: hd });
    assert.equal(store.error, '');
  } finally { await h.stop(); }
});
test('an operating mode switched on the unit is not a rename of Ch 1: a blank Ch 1 stays blank over the switch and back, and a rename after it is followed', async () => {
  // In HD/SD 4 Ch the label is Vid1's Channel Name, in 4K/UHD 1 Ch Vid0's: the switch changes which name the unit reports.
  const unit = await fakeUnit({ name: 'Truck A', switchable: true }), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().rows.u1?.values.ChannelName1 === 'Video 1', 'the unit is live');
    const store = await pageStore(h), label = () => store.document.units[0]!.values.ChannelName1, kept = () => store.document.units[0]!.cleared?.ChannelName1;
    await followUntil(h, store, () => true, 'the plan takes the unit', 100);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName1')), store.error); await store.whenSaved();
    assert.equal(label(), ''); assert.equal(kept(), 'Video 1');
    unit.change('eParamID_FS4Mode', '2');
    await followUntil(h, store, () => h.observed().rows.u1?.values.ChannelName1 === 'UHD' && store.document.units[0]!.values['unit-mode'] === '2', 'the plan takes the unit’s new mode');
    assert.equal(label(), '', 'Ch 1 stays blank'); assert.equal(kept(), 'UHD');
    assert.equal(shownLabel(h.observed(), store.document.units[0]!, 0), '');
    unit.change('eParamID_FS4Mode', '1');
    await followUntil(h, store, () => h.observed().rows.u1?.values.ChannelName1 === 'Video 1' && store.document.units[0]!.values['unit-mode'] === '1', 'the plan takes the mode back');
    assert.equal(label(), '', 'Ch 1 stays blank'); assert.equal(kept(), 'Video 1');
    // Renamed on its panel: followed.
    unit.change('eParamID_Vid1_ChannelName', 'CAM 1');
    await followUntil(h, store, () => h.observed().rows.u1?.values.ChannelName1 === 'CAM 1', 'the rename is heard', 300);
    assert.equal(label(), undefined, 'the blank gave way'); assert.equal(kept(), undefined);
    assert.equal(shownLabel(h.observed(), store.document.units[0]!, 1), 'CAM 1');
    assert.deepEqual(unit.writes, []); assert.equal(store.error, '');
  } finally { await h.stop(); await unit.close(); }
});
test('Undo goes back past a blank whose kept name has changed since it was cleared: a name typed over it and sent, by Send all or Auto send, then Undo twice, brings back the name before the clear', async () => {
  // The kept name beside a blank changes by itself: Undo of a name Hubble sent keeps the name the unit took (decision 39), so
  // the step that undoes the clear must not expect the name kept when it was made.
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().rows.u1?.values.ChannelName2 === 'Video 2', 'the unit is live');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h), name = () => store.document.units[0]!.values['unit-name'], kept = () => store.document.units[0]!.cleared?.['unit-name'];
    const adopt = async () => { takeReported(store, () => reportedEdits(store.document, h.observed())); await store.whenSaved(); };
    const typed = (value: string, before: string) => store.submit({ kind: 'edit', edits: [{ rowId: 'u1', columnId: 'unit-name', value, expected: '' }, { rowId: 'u1', columnId: 'SystemName', value, expected: '' }, { rowId: 'u1', columnId: 'cleared:unit-name', value: '', expected: before }] });
    for (const [how, sent] of [['Send all', 'Bench C'], ['Auto send', 'Bench D']] as const) {
      const before = name()!;
      // Delete on the name: blank, with the unit's own name kept beside it.
      assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error); await store.whenSaved();
      assert.equal(name(), '', how); assert.equal(kept(), before, how);
      // A name typed over the blank, sent and confirmed (frontend.ts, dropConfirmed). Send all leaves time for the state to
      // arrive before Undo; Auto send sends it as it is committed, and Undo can come at once.
      assert.ok(typed(sent, before), store.error); await store.whenSaved();
      assert.deepEqual((await h.call('send', { rowId: 'u1', fieldIds: ['SystemName'] })).outcomes?.map(outcome => outcome.status), ['verified'], how);
      store.confirm([{ rowId: 'u1', columnId: 'SystemName', value: '', expected: sent }]); await store.whenSaved();
      await until(() => h.observed().units.u1?.name === sent, 'the unit reports the name Hubble sent');
      if (how === 'Send all') await adopt();
      // The first Undo puts the blank back beside the name the unit took.
      store.history(false); await store.whenSaved(); await adopt();
      assert.equal(name(), '', how); assert.equal(kept(), sent, how); assert.equal(store.error, '', how);
      // The second undoes the clear: the name before it comes back, with nothing refused and nothing kept.
      store.history(false); await store.whenSaved();
      assert.equal(store.error, '', how + ': the second Undo is not refused');
      assert.equal(name(), before, how); assert.equal(kept(), undefined, how);
      assert.equal(store.invalid.size, 0, how);
      // The plan then keeps the unit's own name, as it does for any name with nothing staged.
      await adopt();
      assert.equal(name(), sent, how); assert.equal(store.error, '', how);
      assert.equal(shownName(h.observed(), store.document.units[0]!), sent, how);
    }
    assert.deepEqual(unit.writes, [{ id: 'eParamID_SystemName', value: 'Bench C' }, { id: 'eParamID_SystemName', value: 'Bench D' }]);
  } finally { await h.stop(); await unit.close(); }
});
test('Undo goes back past a blank Ch 1 whose kept name a new operating mode has changed: the label comes back, and Redo and Undo still work back in the first mode', async () => {
  const unit = await fakeUnit({ name: 'Truck A', switchable: true }), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().rows.u1?.values.ChannelName1 === 'Video 1', 'the unit is live');
    const store = await pageStore(h), unitNow = () => store.document.units[0]!, kept = () => unitNow().cleared?.ChannelName1;
    await followUntil(h, store, () => true, 'the plan takes the unit', 100);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName1')), store.error); await store.whenSaved();
    assert.equal(unitNow().values.ChannelName1, ''); assert.equal(kept(), 'Video 1');
    // 4K/UHD on the unit's panel: Ch 1's label is then Vid0's Channel Name, which the blank keeps instead.
    unit.change('eParamID_FS4Mode', '2');
    await followUntil(h, store, () => kept() === 'UHD' && unitNow().values['unit-mode'] === '2', 'the blank keeps the label of the new mode');
    store.history(false); await store.whenSaved();
    assert.equal(store.error, '', 'Undo of the clear is not refused');
    assert.equal('ChannelName1' in unitNow().values, false, 'Ch 1 is no longer blank'); assert.equal(kept(), undefined);
    assert.equal(shownLabel(h.observed(), unitNow(), 0), 'UHD');
    store.history(true); await store.whenSaved();
    assert.equal(store.error, ''); assert.equal(unitNow().values.ChannelName1, ''); assert.equal(kept(), 'UHD');
    // Back to HD/SD 4 Ch on the panel, and Undo again.
    unit.change('eParamID_FS4Mode', '1');
    await followUntil(h, store, () => kept() === 'Video 1' && unitNow().values['unit-mode'] === '1', 'the blank keeps the label of the first mode again');
    store.history(false); await store.whenSaved();
    assert.equal(store.error, ''); assert.equal('ChannelName1' in unitNow().values, false); assert.equal(kept(), undefined);
    assert.equal(shownLabel(h.observed(), unitNow(), 1), 'Video 1');
    assert.deepEqual(unit.writes, []);
  } finally { await h.stop(); await unit.close(); }
});
test('a window that has not heard of a send keeps no stale name: the worker keeps the unit’s own name beside a blank, or nothing while it is sending one, so the name Hubble sent is not followed', async () => {
  // Two windows of the page on one worker. Window A sends a name typed over a blank; window B clears it on a view of the unit
  // from before it heard of the send (the worker says it is sending only in its next state, and HubDash brings that state to
  // each window in its own time), so B asks to keep the unit's old name. The worker, which serves every window, decides.
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!();
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().rows.u1?.values.ChannelName2 === 'Video 2', 'the unit is live');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    unit.writeDelay = 400;
    const settled = () => { const seen = h.observed(); return !seen.rows.u1?.sending.length && !seen.rows.u1?.queued.length; };
    for (const [round, sent] of [['B clears while the unit is writing the name', 'Bench N'], ['B clears after the name landed, before it has heard', 'Bench P']] as const) {
      // Window A: the name cleared and a name typed over it, staged to send, as the page stages it (ui-grid.ts).
      const a = await pageStore(h), before = a.document.units[0]!.values['unit-name']!;
      if (before) { assert.ok(a.submit(clearing(a.document, h.observed(), 'unit-name')), a.error); await a.whenSaved(); }
      assert.ok(a.submit({ kind: 'edit', edits: [{ rowId: 'u1', columnId: 'unit-name', value: sent, expected: '' }, { rowId: 'u1', columnId: 'SystemName', value: sent, expected: '' }, { rowId: 'u1', columnId: 'cleared:unit-name', value: '', expected: valueOf(a.document, 'u1', 'cleared:unit-name') }] }), a.error);
      await a.whenSaved();
      // Window B reads the plan and has a view of the unit from before the send.
      const seenByB = clone(h.observed()), writes = unit.writes.length;
      const b = new DraftStore(await h.call('snapshot') as unknown as SaveReceipt, async operation => await h.save(operation) as unknown as SaveReceipt, (unitNow, fieldId, asked) => rows.restoredName(seenByB, unitNow, fieldId, asked));
      assert.equal(b.document.units[0]!.values['unit-name'], sent);
      // Window A: Send all.
      const landing = h.call('send', { rowId: 'u1', fieldIds: ['SystemName'] });
      await until(() => unit.writes.length === writes + 1, 'the unit is writing the name');
      if (round !== 'B clears while the unit is writing the name') { await landing; await until(() => h.observed().units.u1?.name === sent && settled(), 'the name landed'); }
      // Window B: Delete on the name, as the page makes it: the name and its System Name to send emptied, and beside the blank
      // the unit's own name as B sees it, which is the name before the send.
      const proposed = rows.clearedName(seenByB, b.document.units[0]!, 'unit-name');
      assert.notEqual(proposed, sent, round + ': B does not know of the send');
      assert.ok(b.submit({ kind: 'edit', edits: [{ rowId: 'u1', columnId: 'unit-name', value: '', expected: sent }, { rowId: 'u1', columnId: 'SystemName', value: '', expected: sent }, { rowId: 'u1', columnId: 'cleared:unit-name', value: proposed, expected: '' }] }), b.error);
      await b.whenSaved();
      assert.equal(b.error, '', round);
      if (round === 'B clears while the unit is writing the name') assert.equal(h.plan().units[0]!.cleared?.['unit-name'], undefined, round + ': nothing is kept while the name is on its way');
      else assert.equal(h.plan().units[0]!.cleared?.['unit-name'], sent, round + ': the worker keeps the name the unit has now');
      await landing; await until(() => h.observed().units.u1?.name === sent && settled(), round + ': the name landed');
      // Both windows now hear the unit: the blank stays, beside the name Hubble sent, which is no rename.
      for (const store of [a, b]) for (let i = 0; i < 4; i++) { takeReported(store, () => reportedEdits(store.document, h.observed())); await store.whenSaved(); await delay(30); }
      assert.equal(h.plan().units[0]!.values['unit-name'], '', round + ': the blank stays');
      assert.equal(h.plan().units[0]!.cleared?.['unit-name'], sent, round);
      assert.equal(b.document.units[0]!.values['unit-name'], '', round); assert.equal(shownName(h.observed(), b.document.units[0]!), '', round);
      assert.equal(b.error, '', round);
    }
    assert.deepEqual(unit.writes, [{ id: 'eParamID_SystemName', value: 'Bench N' }, { id: 'eParamID_SystemName', value: 'Bench P' }]);
    // A rename on the unit's panel after that is still followed.
    unit.change('eParamID_SystemName', 'Truck D');
    await until(() => h.observed().units.u1?.name === 'Truck D', 'the rename is heard');
    const after = await pageStore(h);
    takeReported(after, () => reportedEdits(after.document, h.observed())); await after.whenSaved();
    assert.equal(h.plan().units[0]!.values['unit-name'], 'Truck D'); assert.equal(h.plan().units[0]!.cleared, undefined);
  } finally { await h.stop(); await unit.close(); }
});
test('the worker reads a plan without a kept name an earlier version left beside a name that is not blank, and its next save takes it out of the workspace', async () => {
  const plan = defaultDocument(), unit = newUnit('u1', 'Bench', '');
  unit.values.ChannelName2 = '';
  // As a 2.6.0 without decision 39 leaves it: "Bench" typed over a blank name, the name kept at the clear still beside it.
  plan.units = [{ ...unit, cleared: { 'unit-name': 'Truck A', ChannelName2: 'Video 2' } }];
  const h = host(plan);
  try {
    await h.backend.start!();
    const snapshot = await h.call('snapshot');
    assert.deepEqual(snapshot.document.units[0]!.cleared, { ChannelName2: 'Video 2' }, 'the page is given the plan without it');
    await h.save(edit('u1', 'unit-allow', 'FALSE', 'TRUE'));
    assert.deepEqual(h.plan().units[0]!.cleared, { ChannelName2: 'Video 2' }, 'the saved plan no longer has it');
    assert.equal(h.plan().units[0]!.values['unit-name'], 'Bench');
  } finally { await h.stop(); }
});

/** The page's edits for a name typed over a blank and not sent (ui-grid.ts): the name, its System Name or label to send, the kept name gone. */
const typedOver = (doc: FsDocument, fieldId: string, value: string): Mutation => ({ kind: 'edit', edits: fieldId === 'unit-name'
  ? [{ rowId: 'u1', columnId: 'unit-name', value, expected: '' }, { rowId: 'u1', columnId: 'SystemName', value, expected: '' }, { rowId: 'u1', columnId: 'cleared:unit-name', value: '', expected: valueOf(doc, 'u1', 'cleared:unit-name') }]
  : [{ rowId: 'u1', columnId: fieldId, value, expected: '' }, { rowId: 'u1', columnId: 'cleared:' + fieldId, value: '', expected: valueOf(doc, 'u1', 'cleared:' + fieldId) }] });
const liveAs = (h: ReturnType<typeof host>, name: string, label: string, at?: string) => until(() => { const seen = h.observed(); return seen.units.u1?.state === 'live' && seen.units.u1.name === name && seen.rows.u1?.values.ChannelName2 === label && (at === undefined || seen.units.u1.host === at); }, 'the unit reports ' + name + ' and ' + label);
test('a name cleared while its unit is offline waits for the unit, and takes effect when it is back: the name it reports then is kept, the blank stays, and a rename made while it was away is not followed', async () => {
  // Owner decision 43: "It should just stay pending. The router, when it gets back online, that's when you can send it."
  const first = await fakeUnit({ name: 'Truck A' }), port = Number(first.host.split(':')[1]), h = host(planFor(first));
  let back: FakeUnit | undefined;
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h), unit = () => store.document.units[0]!;
    await first.close();
    await until(() => h.observed().units.u1?.state === 'offline', 'the unit is offline');
    // Delete on the name and on Ch 2's name while it is away: blank, with nothing kept beside them yet.
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName2')), store.error); await store.whenSaved();
    assert.equal(h.plan().units[0]!.values['unit-name'], ''); assert.equal(h.plan().units[0]!.values.ChannelName2, ''); assert.equal(h.plan().units[0]!.cleared, undefined);
    // Each waits for the unit, as a setting staged for a unit that is not live does (the page's Pending state); nothing else does.
    assert.equal(rows.clearPending(h.observed(), unit(), 'unit-name'), true); assert.equal(rows.clearPending(h.observed(), unit(), 'ChannelName2'), true);
    assert.equal(rows.clearPending(h.observed(), unit(), 'ChannelName3'), false, 'a name that is not blank does not wait');
    assert.equal(shownName(h.observed(), unit()), ''); assert.equal(shownLabel(h.observed(), unit(), 2), '');
    // Renamed on its panel while it was away, it comes back at the same address with another name and Ch 2 name.
    back = await fakeUnit({ name: 'Renamed Z', port }); back.change('eParamID_Vid2_ChannelName', 'CAM Z');
    await h.call('refresh', {});
    await liveAs(h, 'Renamed Z', 'CAM Z');
    // The clear takes effect now: the names it reports are kept, and the cells stay blank and wait no more.
    await followUntil(h, store, () => !!unit().cleared?.['unit-name'] && !!unit().cleared?.ChannelName2, 'the names it came back with are kept');
    assert.deepEqual(h.plan().units[0]!.cleared, { 'unit-name': 'Renamed Z', ChannelName2: 'CAM Z' });
    assert.equal(h.plan().units[0]!.values['unit-name'], ''); assert.equal(h.plan().units[0]!.values.ChannelName2, '');
    assert.equal(shownName(h.observed(), unit()), ''); assert.equal(shownLabel(h.observed(), unit(), 2), '');
    assert.equal(rows.clearPending(h.observed(), unit(), 'unit-name'), false); assert.equal(rows.clearPending(h.observed(), unit(), 'ChannelName2'), false);
    // A rename on its panel after that is followed, as for any blank.
    back.change('eParamID_SystemName', 'Renamed Y');
    await liveAs(h, 'Renamed Y', 'CAM Z');
    await followUntil(h, store, () => unit().values['unit-name'] === 'Renamed Y', 'the rename after it came back is followed');
    assert.equal(shownLabel(h.observed(), unit(), 2), '', 'Ch 2 stays blank');
    assert.deepEqual(back.writes, []); assert.equal(store.error, '');
  } finally { await h.stop(); await first.close().catch(() => {}); await back?.close(); }
});
test('Undo back to a blank over a name typed and not sent follows a rename made outside the page meanwhile, for the FS-HDR name and a channel name, and Undo and Redo still work', async () => {
  // Owner decision 44: "Should Undo back to a blank take a panel rename made while your typed name was unsent?" "sure".
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h), now = () => store.document.units[0]!, saved = () => h.plan().units[0]!;
    // An edit before them, which Undo and Redo still reach at the end.
    assert.ok(store.submit(edit('u1', 'unit-allow', 'FALSE', 'TRUE')), store.error);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName2')), store.error); await store.whenSaved();
    assert.deepEqual(saved().cleared, { 'unit-name': 'Truck A', ChannelName2: 'Video 2' });
    // "Bench C" and "CAM 2" typed over the blanks, as the page stages them, and not sent.
    assert.ok(store.submit(typedOver(store.document, 'unit-name', 'Bench C')), store.error);
    assert.ok(store.submit(typedOver(store.document, 'ChannelName2', 'CAM 2')), store.error); await store.whenSaved();
    // Meanwhile the unit is renamed on its panel. The typed names are what the page shows, waiting to be sent.
    unit.change('eParamID_SystemName', 'Truck B'); unit.change('eParamID_Vid2_ChannelName', 'Wide');
    await liveAs(h, 'Truck B', 'Wide');
    await followUntil(h, store, () => true, 'the state is taken', 300);
    assert.equal(saved().values['unit-name'], 'Bench C'); assert.equal(saved().values.SystemName, 'Bench C'); assert.equal(saved().values.ChannelName2, 'CAM 2');
    // Cmd+Z twice: Ch 2's name, then the FS-HDR name, back to the blanks. Each keeps the name kept when it was cleared, so the
    // blank follows the rename made while the typed name was unsent: they show the unit's new names.
    store.history(false); await store.whenSaved();
    assert.equal(saved().values.ChannelName2, ''); assert.equal(saved().cleared?.ChannelName2, 'Video 2', 'the worker keeps the name its step kept');
    store.history(false); await store.whenSaved();
    assert.equal(saved().values['unit-name'], ''); assert.equal(saved().values.SystemName, undefined); assert.equal(saved().cleared?.['unit-name'], 'Truck A');
    await followUntil(h, store, () => now().values['unit-name'] === 'Truck B' && now().values.ChannelName2 === undefined, 'both blanks follow the rename');
    assert.equal(shownName(h.observed(), saved()), 'Truck B'); assert.equal(shownLabel(h.observed(), saved(), 2), 'Wide');
    assert.equal(saved().cleared, undefined); assert.equal(saved().values.SystemName, undefined);
    // Undo and Redo stay consistent: nothing is left in them for these names, which gave way to the unit's, and the edit
    // before them is undone and redone with nothing refused.
    const touches = (list: Mutation[]) => list.some(step => step.kind === 'edit' && step.edits.some(item => /unit-name|SystemName|ChannelName2/.test(item.columnId)));
    assert.equal(touches(store.undo), false); assert.equal(touches(store.redo), false);
    store.history(false); await store.whenSaved();
    assert.equal(saved().values['unit-allow'], 'TRUE'); assert.equal(saved().values['unit-name'], 'Truck B');
    store.history(true); await store.whenSaved();
    assert.equal(saved().values['unit-allow'], 'FALSE');
    assert.equal(store.error, ''); assert.equal(store.invalid.size, 0); assert.deepEqual(unit.writes, []);
    assert.ok(store.submit(edit('u1', 'unit-allow', 'TRUE', 'FALSE')), store.error);
    // A typed name that the unit has taken is no rename: Undo back to the blank keeps the name the unit has (decision 39).
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error); await store.whenSaved();
    assert.ok(store.submit(typedOver(store.document, 'unit-name', 'Bench D')), store.error); await store.whenSaved();
    const sent = await h.call('send', { rowId: 'u1', fieldIds: ['SystemName'] });
    assert.deepEqual(sent.outcomes?.map(outcome => outcome.status), ['verified']);
    await liveAs(h, 'Bench D', 'Wide');
    store.history(false); await store.whenSaved();
    await followUntil(h, store, () => true, 'the state is taken', 300);
    assert.equal(saved().values['unit-name'], ''); assert.equal(saved().cleared?.['unit-name'], 'Bench D', 'the blank stays beside the name Hubble sent');
    assert.equal(store.error, '');
  } finally { await h.stop(); await unit.close(); }
});
test('a new address or the Simulated tick on a row with blank names shows the new unit’s names once it reports them, and Undo of it brings back the blanks with their kept names', async () => {
  // Owner decision 45: "Should a new address, or ticking Simulated, show the new unit's name?" "yes".
  const a = await fakeUnit({ name: 'Truck A' }), b = await fakeUnit({ name: 'Truck B' }), h = host(planFor(a));
  b.change('eParamID_Vid2_ChannelName', 'CAM B');
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2', a.host);
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h), now = () => store.document.units[0]!, saved = () => h.plan().units[0]!;
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName2')), store.error); await store.whenSaved();
    const blanks = { 'unit-name': '', 'unit-host': a.host, 'unit-allow': 'TRUE', ChannelName2: '' }, kept = { 'unit-name': 'Truck A', ChannelName2: 'Video 2' };
    assert.deepEqual(saved(), { id: 'u1', values: blanks, cleared: kept });
    // The second unit's address typed into Host / IP, as the page saves it (ui-grid.ts): its blanks are marked to follow.
    const moving = model.anotherUnitEdits(store.document, [{ rowId: 'u1', columnId: 'unit-host', value: b.host, expected: a.host }]);
    assert.ok(store.submit({ kind: 'edit', edits: moving }), store.error); await store.whenSaved();
    assert.deepEqual(saved(), { id: 'u1', values: { ...blanks, 'unit-host': b.host }, followFirst: ['unit-name', 'ChannelName2'] });
    assert.equal(shownName(h.observed(), saved()), '', 'blank until the new unit reports');
    await liveAs(h, 'Truck B', 'CAM B', b.host);
    await followUntil(h, store, () => now().values['unit-name'] === 'Truck B', 'the blank gives way to the new unit’s name');
    assert.deepEqual(saved(), { id: 'u1', values: { 'unit-name': 'Truck B', 'unit-host': b.host, 'unit-allow': 'TRUE' } });
    assert.equal(shownName(h.observed(), saved()), 'Truck B'); assert.equal(shownLabel(h.observed(), saved(), 2), 'CAM B');
    // Cmd+Z: the first unit again, its blanks back with the names kept beside them, and they stay while it keeps its names.
    store.history(false); await store.whenSaved();
    assert.deepEqual(saved(), { id: 'u1', values: blanks, cleared: kept });
    await liveAs(h, 'Truck A', 'Video 2', a.host);
    await followUntil(h, store, () => true, 'the state is taken');
    assert.deepEqual(saved(), { id: 'u1', values: blanks, cleared: kept });
    assert.equal(shownName(h.observed(), saved()), ''); assert.equal(shownLabel(h.observed(), saved(), 2), '');
    // Redo: the second unit and its names. Undo again, and the first unit's blanks; nothing refused.
    store.history(true); await store.whenSaved();
    assert.equal(saved().values['unit-host'], b.host); assert.equal(saved().values['unit-name'], 'Truck B');
    await liveAs(h, 'Truck B', 'CAM B', b.host);
    await followUntil(h, store, () => true, 'the state is taken');
    assert.equal(shownName(h.observed(), saved()), 'Truck B'); assert.equal(shownLabel(h.observed(), saved(), 2), 'CAM B');
    store.history(false); await store.whenSaved();
    assert.deepEqual(saved(), { id: 'u1', values: blanks, cleared: kept });
    // Undone before the new unit has reported: the blanks and their kept names are back as they were.
    assert.ok(store.submit({ kind: 'edit', edits: model.anotherUnitEdits(store.document, [{ rowId: 'u1', columnId: 'unit-host', value: '127.0.0.1:9', expected: a.host }]) }), store.error); await store.whenSaved();
    assert.deepEqual(saved().followFirst, ['unit-name', 'ChannelName2']);
    // A name typed over a marked blank takes the mark away, as the page stages it, and its Undo puts the mark back, with no
    // name kept: the first name of the unit at the new address is still to come.
    const typing = typedOver(store.document, 'unit-name', 'Desk');
    assert.ok(store.submit(typing.kind === 'edit' ? { kind: 'edit', edits: [...typing.edits.filter(item => item.columnId !== 'cleared:unit-name'), { rowId: 'u1', columnId: 'followFirst:unit-name', value: '', expected: 'TRUE' }] } : typing), store.error); await store.whenSaved();
    assert.deepEqual(saved().followFirst, ['ChannelName2']); assert.equal(saved().values['unit-name'], 'Desk');
    store.history(false); await store.whenSaved();
    assert.deepEqual(saved().followFirst, ['unit-name', 'ChannelName2']); assert.equal(saved().values['unit-name'], ''); assert.equal(saved().cleared, undefined);
    store.history(false); await store.whenSaved();
    assert.deepEqual(saved(), { id: 'u1', values: blanks, cleared: kept });
    // The Simulated tick puts the module's own simulated unit there: its names show once it reports them.
    await liveAs(h, 'Truck A', 'Video 2', a.host);
    assert.ok(store.submit({ kind: 'edit', edits: model.anotherUnitEdits(store.document, [{ rowId: 'u1', columnId: 'unit-simulated', value: 'TRUE', expected: '' }]) }), store.error); await store.whenSaved();
    assert.deepEqual(saved().followFirst, ['unit-name', 'ChannelName2']);
    await until(() => !!h.observed().units.u1?.simulated && h.observed().units.u1.state === 'live', 'the simulated unit is live');
    const simulated = h.observed(), simulatedName = simulated.units.u1!.name, simulatedLabel = simulated.rows.u1!.values.ChannelName2!;
    assert.ok(simulatedName && simulatedLabel);
    await followUntil(h, store, () => now().values['unit-name'] === simulatedName, 'the blank gives way to the simulated unit’s name');
    assert.equal(shownName(h.observed(), saved()), simulatedName); assert.equal(shownLabel(h.observed(), saved(), 2), simulatedLabel);
    // Undo: the real unit and its blanks again.
    store.history(false); await store.whenSaved();
    assert.deepEqual(saved(), { id: 'u1', values: { ...blanks, 'unit-simulated': '' }, cleared: kept });
    await liveAs(h, 'Truck A', 'Video 2', a.host);
    await followUntil(h, store, () => true, 'the state is taken');
    assert.equal(shownName(h.observed(), saved()), ''); assert.equal(saved().cleared?.['unit-name'], 'Truck A');
    assert.equal(store.error, ''); assert.equal(store.invalid.size, 0);
    assert.deepEqual([...a.writes, ...b.writes], []);
  } finally { await h.stop(); await a.close(); await b.close(); }
});
test('a rename by another route, the unit’s web page or another Hubble Mac writing it over the unit’s REST interface, fills a blank as a rename on its panel does', async () => {
  // Owner decision 46: "yes it should udpate the name ... this is just like if someone updates a setting somewhere else".
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h), now = () => store.document.units[0]!;
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName2')), store.error); await store.whenSaved();
    // Written to the unit from elsewhere, as its web page or another Mac's Hubble does: the unit's own set call.
    for (const [id, value] of [['eParamID_SystemName', 'Desk D'], ['eParamID_Vid2_ChannelName', 'Desk 2']]) {
      const reply = await fetch('http://' + unit.host + '/config?action=set&paramid=' + id + '&value=' + encodeURIComponent(value));
      assert.equal(reply.status, 200);
    }
    await liveAs(h, 'Desk D', 'Desk 2');
    await followUntil(h, store, () => now().values['unit-name'] === 'Desk D' && now().values.ChannelName2 === undefined, 'both blanks follow');
    assert.equal(shownName(h.observed(), h.plan().units[0]!), 'Desk D'); assert.equal(shownLabel(h.observed(), h.plan().units[0]!, 2), 'Desk 2');
    assert.equal(h.plan().units[0]!.cleared, undefined);
    assert.equal(h.logs.filter(entry => /fshdr-send/.test(JSON.stringify(entry))).length, 0, 'Hubble sent nothing');
  } finally { await h.stop(); await unit.close(); }
});
/** The edits the page makes when a name of the unit `unitId` is cleared (ui-grid.ts), as `clearing` does for the first unit. */
function clearingOf(doc: FsDocument, observed: Observed, unitId: string, fieldId: string): Mutation {
  const unit = doc.units.find(item => item.id === unitId)!, name = rows.clearedName(observed, unit, fieldId);
  return { kind: 'edit', edits: [
    fieldId === 'unit-name' ? { rowId: unitId, columnId: fieldId, value: '', expected: unit.values[fieldId] ?? '' } : { rowId: unitId, columnId: fieldId, value: '', expected: unit.values[fieldId] ?? '', blank: true },
    ...(name ? [{ rowId: unitId, columnId: 'cleared:' + fieldId, value: name, expected: '' }] : []),
  ] };
}
test('a name cleared on a row with no unit yet, with no address or one an earlier row has, waits for the first unit the row reaches: its name is kept and the blank stays, and Undo and Redo of the address keep it so', async () => {
  // Review of decisions 43 and 45: the Pending tag on such a row promised a clear that the first address then threw away, as if
  // the unit it reached were another one.
  const a = await fakeUnit({ name: 'Truck A' }), b = await fakeUnit({ name: 'Bench Two' }), c = await fakeUnit({ name: 'Desk C' });
  b.change('eParamID_Vid2_ChannelName', 'CAM B');
  const plan = planFor(a); plan.units.push(newUnit('u2', 'FS-HDR 2', ''), newUnit('u3', 'FS-HDR 3', a.host));
  const h = host(plan);
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2');
    await until(() => h.observed().units.u2?.state === 'unset' && h.observed().units.u3?.state === 'duplicate', 'u2 has no address and u3 one an earlier row has');
    const store = await pageStore(h), of = (id: string) => store.document.units.find(unit => unit.id === id)!, saved = (id: string) => h.plan().units.find(unit => unit.id === id)!;
    // Delete on u2's name and Ch 2, and on u3's name: each waits for its unit.
    for (const [id, fieldId] of [['u2', 'unit-name'], ['u2', 'ChannelName2'], ['u3', 'unit-name']] as const) assert.ok(store.submit(clearingOf(store.document, h.observed(), id, fieldId)), store.error);
    await store.whenSaved();
    assert.deepEqual([rows.clearPending(h.observed(), of('u2'), 'unit-name'), rows.clearPending(h.observed(), of('u2'), 'ChannelName2'), rows.clearPending(h.observed(), of('u3'), 'unit-name')], [true, true, true]);
    // u2's first address typed into Host / IP, as the page saves it: the unit it reaches is the one its clears wait for.
    assert.ok(store.submit({ kind: 'edit', edits: model.anotherUnitEdits(store.document, [{ rowId: 'u2', columnId: 'unit-host', value: b.host, expected: '' }]) }), store.error); await store.whenSaved();
    assert.equal(saved('u2').followFirst, undefined, 'the row had no unit, so this is not another one');
    await until(() => h.observed().units.u2?.state === 'live' && h.observed().units.u2.name === 'Bench Two', 'u2 is live');
    await followUntil(h, store, () => !!of('u2').cleared?.['unit-name'] && !!of('u2').cleared?.ChannelName2, 'the names it reports are kept');
    assert.deepEqual(saved('u2'), { id: 'u2', values: { 'unit-name': '', 'unit-host': b.host, 'unit-allow': 'TRUE', ChannelName2: '' }, cleared: { 'unit-name': 'Bench Two', ChannelName2: 'CAM B' } });
    assert.equal(shownName(h.observed(), saved('u2')), ''); assert.equal(shownLabel(h.observed(), saved('u2'), 2), '');
    assert.equal(rows.clearPending(h.observed(), of('u2'), 'unit-name'), false);
    // Cmd+Z: no address again, and the clears wait as they did. Cmd+Shift+Z: the unit again, and the blanks stay.
    store.history(false); await store.whenSaved();
    assert.deepEqual(saved('u2'), { id: 'u2', values: { 'unit-name': '', 'unit-host': '', 'unit-allow': 'TRUE', ChannelName2: '' } });
    await until(() => h.observed().units.u2?.state === 'unset', 'no address again');
    assert.equal(rows.clearPending(h.observed(), of('u2'), 'unit-name'), true); assert.equal(rows.clearPending(h.observed(), of('u2'), 'ChannelName2'), true);
    store.history(true); await store.whenSaved();
    await until(() => h.observed().units.u2?.state === 'live', 'u2 is live again');
    await followUntil(h, store, () => !!of('u2').cleared?.['unit-name'] && !!of('u2').cleared?.ChannelName2, 'its names are kept again');
    assert.deepEqual(saved('u2').cleared, { 'unit-name': 'Bench Two', ChannelName2: 'CAM B' }); assert.equal(saved('u2').values['unit-name'], ''); assert.equal(saved('u2').followFirst, undefined);
    // u3's address corrected to a unit of its own: that is the first unit it reaches too.
    assert.ok(store.submit({ kind: 'edit', edits: model.anotherUnitEdits(store.document, [{ rowId: 'u3', columnId: 'unit-host', value: c.host, expected: a.host }]) }), store.error); await store.whenSaved();
    assert.equal(saved('u3').followFirst, undefined);
    await until(() => h.observed().units.u3?.state === 'live' && h.observed().units.u3.name === 'Desk C', 'u3 is live');
    await followUntil(h, store, () => of('u3').cleared?.['unit-name'] === 'Desk C', 'its name is kept');
    assert.equal(saved('u3').values['unit-name'], ''); assert.equal(shownName(h.observed(), saved('u3')), '');
    assert.equal(store.error, ''); assert.equal(store.invalid.size, 0); assert.deepEqual([...a.writes, ...b.writes, ...c.writes], []);
  } finally { await h.stop(); await a.close(); await b.close(); await c.close(); }
});
test('names waiting for their unit are changes not sent: they are listed and counted with the settings staged for it, and Discard takes them back, so the names are the unit’s again', async () => {
  // Review of decision 43: the cells showed Pending as a staged setting does, but Not sent did not list them and Discard all
  // left them waiting.
  const first = await fakeUnit({ name: 'Truck A' }), port = Number(first.host.split(':')[1]), h = host(planFor(first));
  let back: FakeUnit | undefined;
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h), unit = () => store.document.units[0]!, saved = () => h.plan().units[0]!;
    await first.close();
    await until(() => h.observed().units.u1?.state === 'offline', 'the unit is offline');
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'ChannelName2')), store.error); await store.whenSaved();
    assert.deepEqual(rows.waitingClears(h.observed(), unit()), ['unit-name', 'ChannelName2']);
    // Discard all, as Not sent makes it: one step, which the toast's Undo takes back.
    assert.ok(store.submit({ kind: 'edit', edits: rows.waitingClears(h.observed(), unit()).flatMap(fieldId => rows.clearTakenBack(store.document, unit(), fieldId)) }), store.error); await store.whenSaved();
    assert.deepEqual(rows.waitingClears(h.observed(), unit()), []);
    assert.equal(saved().values['unit-name'], 'FS-HDR 1'); assert.equal('ChannelName2' in saved().values, false); assert.equal(saved().cleared, undefined);
    assert.equal(shownName(h.observed(), saved()), 'FS-HDR 1', 'called by its place until the unit says its name');
    store.history(false); await store.whenSaved();
    assert.equal(saved().values['unit-name'], ''); assert.equal(saved().values.ChannelName2, '');
    assert.deepEqual(rows.waitingClears(h.observed(), unit()), ['unit-name', 'ChannelName2'], 'Undo puts them back, waiting');
    store.history(true); await store.whenSaved();
    assert.deepEqual(rows.waitingClears(h.observed(), unit()), []);
    // Back with another name and Ch 2 name: the names are the unit's, as for any name with nothing staged.
    back = await fakeUnit({ name: 'Renamed Z', port }); back.change('eParamID_Vid2_ChannelName', 'CAM Z');
    await h.call('refresh', {});
    await liveAs(h, 'Renamed Z', 'CAM Z');
    await followUntil(h, store, () => unit().values['unit-name'] === 'Renamed Z', 'the plan takes the unit’s name');
    assert.equal(shownName(h.observed(), saved()), 'Renamed Z'); assert.equal(shownLabel(h.observed(), saved(), 2), 'CAM Z');
    assert.deepEqual(back.writes, []); assert.equal(store.error, '');
  } finally { await h.stop(); await first.close().catch(() => {}); await back?.close(); }
});
// The page's edits for Delete on a name typed and not sent (ui-grid.ts submit and keepCleared): the window asks to keep the
// unit's name as it has heard it, which may be older than what the worker knows.
const deletingTyped = (doc: FsDocument, heard: Observed): Mutation => {
  const unit = doc.units[0]!, typed = unit.values['unit-name']!, asked = rows.clearedName(heard, unit, 'unit-name');
  return { kind: 'edit', edits: [{ rowId: 'u1', columnId: 'unit-name', value: '', expected: typed }, { rowId: 'u1', columnId: 'SystemName', value: '', expected: unit.values.SystemName ?? '' }, ...(asked ? [{ rowId: 'u1', columnId: 'cleared:unit-name', value: asked, expected: '' }] : [])] };
};
test('Delete on a name typed and not sent is a clear made now, whatever the window has heard: the worker keeps the name the unit has, so the blank stays after a rename the window had not heard of yet', async () => {
  // Review of decision 44: only Undo or Redo back to the blank keeps the name the window asks for.
  const unit = await fakeUnit({ name: 'Truck A' }), h = host(planFor(unit));
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error); await store.whenSaved();
    assert.ok(store.submit(typedOver(store.document, 'unit-name', 'Bench C')), store.error); await store.whenSaved();
    const heard = clone(h.observed());
    unit.change('eParamID_SystemName', 'Truck B');
    await until(() => h.observed().units.u1?.name === 'Truck B', 'the worker hears the rename');
    assert.ok(store.submit(deletingTyped(store.document, heard)), store.error); await store.whenSaved();
    assert.equal(h.plan().units[0]!.cleared?.['unit-name'], 'Truck B');
    await followUntil(h, store, () => true, 'the state is taken');
    assert.equal(h.plan().units[0]!.values['unit-name'], ''); assert.equal(h.plan().units[0]!.cleared?.['unit-name'], 'Truck B');
    assert.equal(store.error, '');
  } finally { await h.stop(); await unit.close(); }
});
test('Delete on a name typed and not sent while its unit is offline waits for the unit, from a window that still shows it live: a rename made while it was away is not followed', async () => {
  // Review of decisions 43 and 44.
  const first = await fakeUnit({ name: 'Truck A' }), port = Number(first.host.split(':')[1]), h = host(planFor(first));
  let back: FakeUnit | undefined;
  try {
    await h.backend.start!(); await liveAs(h, 'Truck A', 'Video 2');
    await h.save(edit('u1', 'unit-name', 'Truck A', 'FS-HDR 1'));
    const store = await pageStore(h);
    assert.ok(store.submit(clearing(store.document, h.observed(), 'unit-name')), store.error); await store.whenSaved();
    assert.ok(store.submit(typedOver(store.document, 'unit-name', 'Bench C')), store.error); await store.whenSaved();
    const heard = clone(h.observed());
    await first.close();
    await until(() => h.observed().units.u1?.state === 'offline', 'the unit is offline');
    assert.ok(store.submit(deletingTyped(store.document, heard)), store.error); await store.whenSaved();
    assert.equal(h.plan().units[0]!.cleared, undefined, 'nothing is kept while the unit is away');
    back = await fakeUnit({ name: 'Renamed Z', port });
    await h.call('refresh', {});
    await until(() => h.observed().units.u1?.state === 'live' && h.observed().units.u1.name === 'Renamed Z', 'the unit is back');
    await followUntil(h, store, () => store.document.units[0]!.cleared?.['unit-name'] === 'Renamed Z', 'the name it is back with is kept');
    assert.equal(h.plan().units[0]!.values['unit-name'], '');
    assert.deepEqual(back.writes, []); assert.equal(store.error, '');
  } finally { await h.stop(); await first.close().catch(() => {}); await back?.close(); }
});
