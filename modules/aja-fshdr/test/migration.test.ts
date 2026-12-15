import test from 'node:test';
import assert from 'node:assert/strict';
import { ModuleDocumentValueSchema } from '@hubble/module-sdk';
import module from '../src/index.js';
import manifest from '../src/manifest.js';
import { applyMutation, clone, defaultDocument, inverse, migratePlan, newUnit, PLAN_VERSION, validateDocument, type FsDocument, type View } from '../src/model.js';
// Decision 45's edits, read off the module so the test fails on its own on a plan without them.
import * as model from '../src/model.js';
const anotherUnitEdits: typeof model.anotherUnitEdits = (...input) => model.anotherUnitEdits(...input);

/** A plan as version 1 (the installed module, before the page kit) saved it: each tab's text size and sizes in pixels as drawn. */
function saved(open: Partial<View>, master: Partial<View> = {}, hdr: Partial<View> = {}): FsDocument {
  const doc = defaultDocument();
  // Until plan 3 the second tab was Master, a tab of its own kind.
  doc.sheets.splice(1, 0, { id: 'master', name: 'Master', kind: 'master' as 'channels', orientation: 'rows', view: clone(doc.sheets[1]!.view!) });
  doc.units = [newUnit('unit-1', 'Stage', '10.0.0.21'), newUnit('unit-2', '', '')];
  const v1 = (view: View) => ({ ...view, textSize: 13 });
  doc.view = { ...v1(doc.view), ...open };
  doc.sheets[1]!.view = { ...v1(doc.sheets[1]!.view!), ...master };
  doc.sheets[2]!.view = { ...v1(doc.sheets[2]!.view!), ...hdr };
  return doc;
}
const migrate = (value: unknown) => migratePlan({ id: 'fshdr-plan', fromVersion: 1, toVersion: PLAN_VERSION, value });
const sizeOf = (view: View | undefined) => view?.textSize;
/** Hubble's sheet text size when a tab has none of its own (the kit's `metrics().baseTextSize`). */
const HUBBLE_TEXT_SIZE = 12;
/** What version 1 drew (origin/main's ui-grid.ts): `--camera-text-size` of `textSize ?? 13` px, every size at its own px. */
const version1Drew = (view: View) => ({ text: view.textSize ?? 13, sizes: [view.widths, view.rowHeights, view.cameraWidths, view.settingHeights, view.settingLabelWidth] });
/** What version 2 draws: Hubble's sheet at `textSize`, or its own size with none, every size at its own px. */
const version2Draws = (view: View) => ({ text: view.textSize ?? HUBBLE_TEXT_SIZE, sizes: [view.widths, view.rowHeights, view.cameraWidths, view.settingHeights, view.settingLabelWidth] });

test('every tab draws its text at the size version 1 drew: a saved size stays, and a tab with none keeps version 1\'s 13', () => {
  for (const size of [9, 10, 12, 13, 14, 16, 18, 20, 24]) {
    const before = saved({ textSize: size });
    assert.equal(version2Draws(migrate(before).view).text, version1Drew(before.view).text);
  }
  const next = migrate(saved({ textSize: 13 }, { textSize: 18 }, { textSize: 9 }));
  assert.deepEqual([sizeOf(next.view), sizeOf(next.sheets[1]!.view), sizeOf(next.sheets[2]!.view)], [13, 18, 9], 'a tab that is not open moves too');
  // A layout saved without a size drew at version 1's 13, so it keeps 13 rather than take Hubble's 12.
  const { textSize: _none, ...unsized } = saved({}).view;
  assert.equal(sizeOf(migrate({ ...saved({}), view: unsized }).view), 13);
});

test('each saved width and height stays as it was drawn, kept only inside the sizes a layout accepts', () => {
  const before = saved(
    { textSize: 18, widths: { 'unit-name': 200, 'unit-host': 700 }, rowHeights: { 'unit-1': 44, 'unit-2': 160 } },
    { textSize: 9, cameraWidths: { 'unit-1#1': 120 }, settingHeights: { 'hdr-mode': 30 }, settingLabelWidth: 150 },
  );
  const next = migrate(before);
  assert.deepEqual(version2Draws(next.view), version1Drew(before.view));
  assert.deepEqual(version2Draws(next.sheets[1]!.view!), version1Drew(before.sheets[1]!.view!));
  assert.deepEqual(next.view.widths, { 'unit-name': 200, 'unit-host': 700 });
  assert.deepEqual(next.view.rowHeights, { 'unit-1': 44, 'unit-2': 160 });
  const master = next.sheets[1]!.view!;
  assert.deepEqual([master.cameraWidths, master.settingHeights, master.settingLabelWidth], [{ 'unit-1#1': 120 }, { 'hdr-mode': 30 }, 150]);
  // Version 1 accepted the same sizes; a value outside them (hand-edited) is kept at the nearest one.
  const edited = { ...before, view: { ...before.view, widths: { 'unit-name': 20, 'unit-host': 900 }, rowHeights: { 'unit-1': 10 }, settingLabelWidth: 90 } };
  const kept = migrate(edited).view;
  assert.deepEqual([kept.widths, kept.rowHeights, kept.settingLabelWidth], [{ 'unit-name': 44, 'unit-host': 800 }, { 'unit-1': 28 }, 120]);
  const same = migrate(saved({ widths: { 'unit-name': 211 }, rowHeights: { 'unit-1': 50 } }));
  assert.deepEqual([same.view.widths, same.view.rowHeights], [{ 'unit-name': 211 }, { 'unit-1': 50 }]);
  assert.equal('cameraWidths' in same.sheets[2]!.view!, false, 'a size the operator never set is not added');
});

test('every unit, tab and setting keeps its identity, values and order, and the plan it is given is not changed', () => {
  const before = saved({ textSize: 20, widths: { 'unit-host': 180 } }, {}, { hiddenGroups: ['input'] });
  const copy = clone(before);
  const next = migrate(before);
  assert.deepEqual(before, copy);
  assert.deepEqual(next.units, copy.units);
  assert.deepEqual(next.sheets.map(sheet => [sheet.id, sheet.name, sheet.kind, sheet.orientation]), [['setup', 'Setup', 'setup', 'rows'], ['master', 'Sheet 1', 'channels', 'rows'], ['hdr', 'HDR', 'channels', 'rows']]);
  assert.equal(next.activeSheetId, copy.activeSheetId);
  assert.deepEqual(next.sheets[2]!.view!.hiddenGroups, ['input']);
  assert.equal(next.version, 1);
  assert.doesNotThrow(() => validateDocument(next));
});

test('the plan declares the migration, the module runs it, and it refuses a version or a document it does not know', async () => {
  const plan = manifest.documents!.find(document => document.id === 'fshdr-plan')!;
  assert.deepEqual([plan.version, plan.migrate], [3, true]);
  assert.ok(('requiredFeatures' in manifest.host ? manifest.host.requiredFeatures ?? [] : []).includes('module-document-migrations-v1'));
  const value = ModuleDocumentValueSchema.parse(saved({ textSize: 16 }));
  assert.deepEqual(await module.migrateDocument!({ id: 'fshdr-plan', fromVersion: 1, toVersion: 3, value }), migrate(saved({ textSize: 16 })));
  assert.throws(() => migratePlan({ id: 'fshdr-plan', fromVersion: 3, toVersion: 3, value }));
  assert.throws(() => migratePlan({ id: 'fshdr-plan', fromVersion: 1, toVersion: 2, value }));
  assert.throws(() => migratePlan({ id: 'fshdr-plan', fromVersion: 0, toVersion: 3, value }));
  assert.throws(() => migratePlan({ id: 'setup', fromVersion: 1, toVersion: 3, value }));
  assert.throws(() => migrate({ version: 1, units: [] }), /can’t be read/);
});

test('a new plan has no text size of its own, and a migrated plan exports, imports and exports again unchanged', () => {
  const fresh = defaultDocument();
  assert.equal('textSize' in fresh.view, false);
  for (const sheet of fresh.sheets) assert.equal(sheet.view && 'textSize' in sheet.view, sheet.view ? false : undefined);
  assert.deepEqual(manifest.documents!.find(document => document.id === 'fshdr-plan')!.defaultValue, ModuleDocumentValueSchema.parse(fresh));
  const migrated = migrate(saved({ textSize: 18, widths: { 'unit-name': 200 } }, { textSize: 10 }));
  const exported = JSON.stringify(ModuleDocumentValueSchema.parse(migrated));
  const imported = validateDocument(JSON.parse(exported));
  assert.deepEqual(imported, migrated);
  assert.equal(JSON.stringify(ModuleDocumentValueSchema.parse(imported)), exported);
});
test('blank names export, import and export again unchanged, and a plan moved from version 1 keeps them', () => {
  // Owner decision 28: an FS-HDR's name cleared (the plan's own name empty) and an input label cleared (held with no words),
  // each made through the page's own edits.
  let doc = defaultDocument();
  doc.units = [newUnit('unit-1', 'Stage', '10.0.0.21'), newUnit('unit-2', 'Truck', '')];
  doc = applyMutation(doc, { kind: 'edit', edits: [
    { rowId: 'unit-1', columnId: 'unit-name', value: '', expected: 'Stage' },
    { rowId: 'unit-1', columnId: 'ChannelName2', value: '', expected: '', blank: true },
    { rowId: 'unit-2', columnId: 'ChannelName1', value: 'CAM 1', expected: '' },
  ] });
  assert.deepEqual(doc.units[0]!.values, { 'unit-name': '', 'unit-host': '10.0.0.21', 'unit-allow': 'TRUE', ChannelName2: '' });
  const exported = JSON.stringify(ModuleDocumentValueSchema.parse(doc));
  const imported = validateDocument(JSON.parse(exported));
  assert.deepEqual(imported, doc);
  assert.equal(imported.units[0]!.values['unit-name'], ''); assert.equal(imported.units[0]!.values.ChannelName2, '');
  assert.equal(JSON.stringify(ModuleDocumentValueSchema.parse(imported)), exported);
  // A version 1 plan holding them (as an imported one may) is moved with them, and exports the same way.
  const v1 = clone(doc); v1.view = { ...v1.view, textSize: 13 };
  const moved = migrate(v1);
  assert.deepEqual(moved.units, doc.units);
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(ModuleDocumentValueSchema.parse(moved)))), moved);
});
test('names kept beside blanks export, import and export again unchanged, a plan from before them is read as it is, and a kept name goes with its blank', () => {
  // Owner decision 39: beside each blank the plan keeps the unit's own name when it was cleared, so a rename at the unit can be
  // followed later. unit-2's label was cleared before decision 39 (or while its unit was not live): nothing is kept.
  let doc = defaultDocument();
  doc.units = [newUnit('unit-1', 'Stage', '10.0.0.21'), newUnit('unit-2', 'Truck', '')];
  doc = applyMutation(doc, { kind: 'edit', edits: [
    { rowId: 'unit-1', columnId: 'unit-name', value: '', expected: 'Stage' },
    { rowId: 'unit-1', columnId: 'cleared:unit-name', value: 'Stage', expected: '' },
    { rowId: 'unit-1', columnId: 'ChannelName2', value: '', expected: '', blank: true },
    { rowId: 'unit-1', columnId: 'cleared:ChannelName2', value: 'Video 2', expected: '' },
    { rowId: 'unit-2', columnId: 'ChannelName1', value: '', expected: '', blank: true },
  ] });
  // Beside the unit's values, which an earlier version of the module checks key by key, so it still reads the plan.
  assert.deepEqual(doc.units[0], { id: 'unit-1', values: { 'unit-name': '', 'unit-host': '10.0.0.21', 'unit-allow': 'TRUE', ChannelName2: '' }, cleared: { 'unit-name': 'Stage', ChannelName2: 'Video 2' } });
  const exported = JSON.stringify(ModuleDocumentValueSchema.parse(doc));
  const imported = validateDocument(JSON.parse(exported));
  assert.deepEqual(imported, doc);
  assert.deepEqual(imported.units[0]!.cleared, { 'unit-name': 'Stage', ChannelName2: 'Video 2' });
  assert.equal(JSON.stringify(ModuleDocumentValueSchema.parse(imported)), exported);
  // Kept names did not change the plan's version: an older plan is read as it is, its blank with nothing kept.
  assert.equal(PLAN_VERSION, 3);
  assert.deepEqual(imported.units[1], { id: 'unit-2', values: { 'unit-name': 'Truck', 'unit-host': '', 'unit-allow': 'TRUE', ChannelName1: '' } });
  // A plan moved from version 1 keeps them, and exports the same way.
  const v1 = clone(doc); v1.view = { ...v1.view, textSize: 13 };
  const moved = migrate(v1);
  assert.deepEqual(moved.units, doc.units);
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(ModuleDocumentValueSchema.parse(moved)))), moved);
  // Kept names are for a name that can be blank and nothing else; anything else is refused, as hand-edited data.
  for (const id of ['unit-host', 'GenlockSource', 'Vid#ColorHDRTransform', '', 'SystemName']) {
    const edited = clone(doc); edited.units[0]!.cleared![id] = 'x';
    assert.throws(() => validateDocument(edited), /not editable/, id);
  }
  for (const [cleared, error] of [[{ 'unit-name': 'Stage\u0007' }, /control characters/], [{ 'unit-name': '' }, /kept name/], [['Stage'], /kept name/], [null, /kept name/]] as const) {
    const edited = clone(doc); (edited.units[0] as { cleared?: unknown }).cleared = cleared;
    assert.throws(() => validateDocument(edited), error, JSON.stringify(cleared));
  }
  // An edit to a kept name for anything else is refused too.
  assert.throws(() => applyMutation(doc, { kind: 'edit', edits: [{ rowId: 'unit-1', columnId: 'cleared:unit-host', value: 'x', expected: '' }] }), /not editable/);
  // A kept name goes with its blank: a name typed, a label typed, or the clear undone.
  const typed = applyMutation(doc, { kind: 'edit', edits: [{ rowId: 'unit-1', columnId: 'unit-name', value: 'Stage 2', expected: '' }, { rowId: 'unit-1', columnId: 'ChannelName2', value: 'CAM 2', expected: '' }] });
  assert.deepEqual(typed.units[0], { id: 'unit-1', values: { 'unit-name': 'Stage 2', 'unit-host': '10.0.0.21', 'unit-allow': 'TRUE', ChannelName2: 'CAM 2' } });
  // Another unit at the row, by a new address or the Simulated tick (decision 45): the kept names go, and the blanks give way
  // to the first names that unit reports (rows.ts), marked in `followFirst`, also when an edit does not name them.
  for (const [columnId, value, expected] of [['unit-host', '10.0.0.22', '10.0.0.21'], ['unit-simulated', 'TRUE', '']] as const) {
    const moved = applyMutation(doc, { kind: 'edit', edits: [{ rowId: 'unit-1', columnId, value, expected }] });
    assert.deepEqual(moved.units[0], { id: 'unit-1', values: { 'unit-name': '', 'unit-host': '10.0.0.21', 'unit-allow': 'TRUE', ChannelName2: '', [columnId]: value }, followFirst: ['unit-name', 'ChannelName2'] }, columnId);
  }
  // A new address on a simulated unit is kept for later and reaches no unit: it is the same unit, and its blanks stay as they are.
  const simulated = applyMutation(doc, { kind: 'edit', edits: [{ rowId: 'unit-1', columnId: 'unit-simulated', value: 'TRUE', expected: '' }, { rowId: 'unit-1', columnId: 'cleared:unit-name', value: 'Sim', expected: 'Stage' }, { rowId: 'unit-1', columnId: 'followFirst:unit-name', value: '', expected: '' }] });
  assert.deepEqual([simulated.units[0]!.cleared, simulated.units[0]!.followFirst], [{ 'unit-name': 'Sim' }, ['ChannelName2']], 'an edit that names a kept name or a mark is taken as it is');
  const readdressed = applyMutation(simulated, { kind: 'edit', edits: [{ rowId: 'unit-1', columnId: 'unit-host', value: '10.0.0.22', expected: '10.0.0.21' }] }).units[0]!;
  assert.deepEqual([readdressed.cleared, readdressed.followFirst], [{ 'unit-name': 'Sim' }, ['ChannelName2']]);
  // A channel row has no kept names.
  assert.throws(() => applyMutation(doc, { kind: 'edit', edits: [{ rowId: 'unit-1#1', columnId: 'cleared:ChannelName1', value: 'x', expected: '' }] }), /not editable/);
});
test('a kept name beside a name that is not blank, as an earlier version of the module leaves one when it types over a blank, is dropped when the plan is read and does not travel in an export', () => {
  // Decision 39's kept names live beside a unit's values. The plan's version did not change, so a 2.6.0 without decision 39
  // (Hubble-Modules 3be0104) opens the plan, keeps the field through its own edits, and never looks after it: typing a name
  // over a blank there leaves the name kept at the clear beside a name that is no longer blank.
  let doc = defaultDocument();
  doc.units = [newUnit('unit-1', 'Stage', '10.0.0.21')];
  doc = applyMutation(doc, { kind: 'edit', edits: [
    { rowId: 'unit-1', columnId: 'unit-name', value: '', expected: 'Stage' }, { rowId: 'unit-1', columnId: 'cleared:unit-name', value: 'Stage', expected: '' },
    { rowId: 'unit-1', columnId: 'ChannelName2', value: '', expected: '', blank: true }, { rowId: 'unit-1', columnId: 'cleared:ChannelName2', value: 'Video 2', expected: '' },
    { rowId: 'unit-1', columnId: 'ChannelName3', value: '', expected: '', blank: true }, { rowId: 'unit-1', columnId: 'cleared:ChannelName3', value: 'Video 3', expected: '' },
  ] });
  // What the earlier version saves after "Bench" is typed over the blank name and "CAM 3" over Ch 3: only the values change.
  const earlier = clone(doc);
  earlier.units[0]!.values['unit-name'] = 'Bench'; earlier.units[0]!.values.SystemName = 'Bench'; earlier.units[0]!.values.ChannelName3 = 'CAM 3';
  const stored = JSON.parse(JSON.stringify(ModuleDocumentValueSchema.parse(earlier))) as FsDocument, untouched = JSON.stringify(stored);
  const read = validateDocument(stored);
  // The kept names beside "Bench" and "CAM 3" go; the one beside the blank Ch 2 stays. What was read is not changed.
  assert.deepEqual(read.units[0], { id: 'unit-1', values: { 'unit-name': 'Bench', 'unit-host': '10.0.0.21', 'unit-allow': 'TRUE', SystemName: 'Bench', ChannelName2: '', ChannelName3: 'CAM 3' }, cleared: { ChannelName2: 'Video 2' } });
  assert.equal(JSON.stringify(stored), untouched);
  // Exported, imported and exported again without them.
  const exported = JSON.stringify(ModuleDocumentValueSchema.parse(read));
  assert.deepEqual(validateDocument(JSON.parse(exported)), read);
  assert.equal(JSON.stringify(ModuleDocumentValueSchema.parse(validateDocument(JSON.parse(exported)))), exported);
  // With no blank left, the field goes altogether; a plan with every kept name beside its blank is read as it is.
  const none = clone(earlier); none.units[0]!.values.ChannelName2 = 'CAM 2';
  assert.equal('cleared' in validateDocument(none).units[0]!, false);
  assert.equal(validateDocument(clone(doc)).units[0]!.cleared?.['unit-name'], 'Stage');
  // A plan moved from version 1 is read the same way.
  const v1 = clone(earlier); v1.view = { ...v1.view, textSize: 13 };
  assert.deepEqual(migrate(v1).units, read.units);
});

test('blanks marked to follow a new unit’s first name export, import and export again unchanged, the mark goes with its blank, and a stray mark is dropped when the plan is read', () => {
  // Decision 45: a new address or the Simulated tick puts another unit on a row; each blank of the row gives way to the first
  // name it reports, marked beside the unit's values in `followFirst`, which travels with the plan. Its version stays 2.
  let doc = defaultDocument();
  doc.units = [newUnit('unit-1', 'Stage', '10.0.0.21'), newUnit('unit-2', 'Truck', '10.0.0.22')];
  doc = applyMutation(doc, { kind: 'edit', edits: [
    { rowId: 'unit-1', columnId: 'unit-name', value: '', expected: 'Stage' }, { rowId: 'unit-1', columnId: 'cleared:unit-name', value: 'Stage', expected: '' },
    { rowId: 'unit-1', columnId: 'ChannelName2', value: '', expected: '', blank: true }, { rowId: 'unit-1', columnId: 'cleared:ChannelName2', value: 'Video 2', expected: '' },
    { rowId: 'unit-2', columnId: 'ChannelName1', value: '', expected: '', blank: true }, { rowId: 'unit-2', columnId: 'cleared:ChannelName1', value: 'Video 1', expected: '' },
  ] });
  // unit-1 gets a new address, as the page saves it (anotherUnitEdits); unit-2 keeps its unit.
  const edits = anotherUnitEdits(doc, [{ rowId: 'unit-1', columnId: 'unit-host', value: '10.0.0.31', expected: '10.0.0.21' }]);
  assert.deepEqual(edits.slice(1), [
    { rowId: 'unit-1', columnId: 'cleared:unit-name', value: '', expected: 'Stage' }, { rowId: 'unit-1', columnId: 'followFirst:unit-name', value: 'TRUE', expected: '' },
    { rowId: 'unit-1', columnId: 'cleared:ChannelName2', value: '', expected: 'Video 2' }, { rowId: 'unit-1', columnId: 'followFirst:ChannelName2', value: 'TRUE', expected: '' },
  ]);
  const moved = applyMutation(doc, { kind: 'edit', edits });
  assert.deepEqual(moved.units[0], { id: 'unit-1', values: { 'unit-name': '', 'unit-host': '10.0.0.31', 'unit-allow': 'TRUE', ChannelName2: '' }, followFirst: ['unit-name', 'ChannelName2'] });
  assert.deepEqual(moved.units[1]!.cleared, { ChannelName1: 'Video 1' }); assert.equal('followFirst' in moved.units[1]!, false);
  // Exported, imported and exported again unchanged.
  const exported = JSON.stringify(ModuleDocumentValueSchema.parse(moved));
  const imported = validateDocument(JSON.parse(exported));
  assert.deepEqual(imported, moved);
  assert.equal(JSON.stringify(ModuleDocumentValueSchema.parse(imported)), exported);
  assert.equal(PLAN_VERSION, 3);
  // A plan moved from version 1 keeps it, and exports the same way.
  const v1 = clone(moved); v1.view = { ...v1.view, textSize: 13 };
  assert.deepEqual(migrate(v1).units, moved.units);
  // Its Undo puts the kept names back and takes the marks away; the blanks were never gone.
  assert.deepEqual(applyMutation(moved, inverse(doc, { kind: 'edit', edits })).units[0], doc.units[0]);
  // The mark goes with its blank: a name typed there, or the first name the new unit reports (rows.ts), takes it away.
  const typed = applyMutation(moved, { kind: 'edit', edits: [{ rowId: 'unit-1', columnId: 'unit-name', value: 'Desk', expected: '' }] });
  assert.deepEqual(typed.units[0]!.followFirst, ['ChannelName2']);
  // Marks are for a name that can be blank, on a unit's row, and are TRUE or nothing; anything else is refused.
  for (const followFirst of [['unit-host'], ['SystemName'], ['unit-name', 'unit-name'], 'unit-name', [1], null] as const) {
    const edited = clone(moved); (edited.units[0] as { followFirst?: unknown }).followFirst = followFirst;
    assert.throws(() => validateDocument(edited), /name to follow/, JSON.stringify(followFirst));
  }
  assert.throws(() => applyMutation(moved, { kind: 'edit', edits: [{ rowId: 'unit-1', columnId: 'followFirst:unit-name', value: 'yes', expected: 'TRUE' }] }), /On or Off/);
  assert.throws(() => applyMutation(moved, { kind: 'edit', edits: [{ rowId: 'unit-1#1', columnId: 'followFirst:ChannelName1', value: 'TRUE', expected: '' }] }), /not editable/);
  // A mark beside a name that is not blank, or beside a kept name, as an earlier 2.6.0 may leave one, is dropped when the plan
  // is read, without changing what was read, and does not travel on in an export.
  const earlier = clone(moved); earlier.units[0]!.values['unit-name'] = 'Bench'; earlier.units[0]!.cleared = { ChannelName2: 'CAM 9' };
  const untouched = JSON.stringify(earlier), read = validateDocument(earlier);
  assert.deepEqual(read.units[0], { id: 'unit-1', values: { 'unit-name': 'Bench', 'unit-host': '10.0.0.31', 'unit-allow': 'TRUE', ChannelName2: '' }, cleared: { ChannelName2: 'CAM 9' } });
  assert.equal(JSON.stringify(earlier), untouched);
  assert.equal(JSON.stringify(ModuleDocumentValueSchema.parse(validateDocument(JSON.parse(JSON.stringify(ModuleDocumentValueSchema.parse(read)))))), JSON.stringify(ModuleDocumentValueSchema.parse(read)));
});

test('plan 2 to 3: the Master tab becomes Sheet 1 with a Master row over every section and the selection as its own', () => {
  const before = saved({}, { hiddenGroups: ['format'] }) as FsDocument & { master?: string[] };
  before.master = ['unit-1#1', 'unit-1#3'];
  const copy = clone(before);
  const next = migratePlan({ id: 'fshdr-plan', fromVersion: 2, toVersion: PLAN_VERSION, value: before });
  assert.deepEqual(before, copy, 'the plan it was read from is not changed');
  assert.deepEqual(next.sheets.map(sheet => [sheet.id, sheet.name, sheet.kind]), [['setup', 'Setup', 'setup'], ['master', 'Sheet 1', 'channels'], ['hdr', 'HDR', 'channels']]);
  const sheet1 = next.sheets[1]!.view!;
  assert.deepEqual(sheet1.master, model.groupsOf('channel').map(group => group.id), 'every section keeps the Master row the tab had');
  assert.deepEqual(sheet1.hiddenGroups, ['format'], 'its columns are as they were');
  assert.equal(sheet1.textSize, 13, 'a plan 2 size is not moved again');
  assert.equal(next.sheets[2]!.view!.master, undefined, 'the other sheets start with no Master row');
  assert.deepEqual([next.master, next.masters, next.masterSync], [undefined, { master: ['unit-1#1', 'unit-1#3'] }, undefined]);
  assert.deepEqual(model.masterSelection(applyMutation(next, { kind: 'select-sheet', sheetId: 'master' })), ['unit-1#1', 'unit-1#3']);
  assert.deepEqual(next.units, copy.units);
  // Open on Master: the open layout is the one that takes the Master rows.
  const open = migratePlan({ id: 'fshdr-plan', fromVersion: 2, toVersion: PLAN_VERSION, value: { ...clone(before), activeSheetId: 'master', view: before.sheets[1]!.view!, sheets: before.sheets.map((sheet, index) => index === 1 ? { ...sheet, view: undefined } : index === 0 ? { ...sheet, view: before.view } : sheet) } });
  assert.equal(open.activeSheetId, 'master'); assert.equal(open.view.master?.length, model.groupsOf('channel').length);
  // A sheet already named Sheet 1 keeps its name; the old Master tab takes the next free number.
  const taken = clone(before); taken.sheets[2]!.name = 'sheet 1';
  assert.equal(migratePlan({ id: 'fshdr-plan', fromVersion: 2, toVersion: PLAN_VERSION, value: taken }).sheets[1]!.name, 'Sheet 2');
  // From version 1 both moves are made at once.
  const both = migrate(saved({}, { textSize: 18 }));
  assert.deepEqual([both.sheets[1]!.name, both.sheets[1]!.view!.textSize, both.sheets[1]!.view!.master?.length], ['Sheet 1', 18, model.groupsOf('channel').length]);
  // A plan 3 is read as it is.
  assert.deepEqual(validateDocument(JSON.parse(JSON.stringify(next))), next);
});
