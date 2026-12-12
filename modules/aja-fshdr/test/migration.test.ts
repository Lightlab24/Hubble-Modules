import test from 'node:test';
import assert from 'node:assert/strict';
import { ModuleDocumentValueSchema } from '@hubble/module-sdk';
import module from '../src/index.js';
import manifest from '../src/manifest.js';
import { clone, defaultDocument, migratePlan, newUnit, PLAN_VERSION, validateDocument, type FsDocument, type View } from '../src/model.js';

/** A plan as version 1 saved it: each tab's text size as the wrapper's scale, and its sizes before that scale. */
function saved(open: Partial<View>, master: Partial<View> = {}, hdr: Partial<View> = {}): FsDocument {
  const doc = defaultDocument();
  doc.units = [newUnit('unit-1', 'Stage', '10.0.0.21'), newUnit('unit-2', '', '')];
  const v1 = (view: View) => ({ ...view, textSize: 13 });
  doc.view = { ...v1(doc.view), ...open };
  doc.sheets[1]!.view = { ...v1(doc.sheets[1]!.view!), ...master };
  doc.sheets[2]!.view = { ...v1(doc.sheets[2]!.view!), ...hdr };
  return validateDocument(doc);
}
const migrate = (value: unknown) => migratePlan({ id: 'fshdr-plan', fromVersion: 1, toVersion: PLAN_VERSION, value });
const sizeOf = (view: View | undefined) => view?.textSize;

test('every tab keeps the text the operator saw: 12 × s / 13 in whole pixels, from 9 to 24, and 13 as no size', () => {
  const sizes = [9, 10, 12, 13, 14, 16, 18, 20, 24].map(size => sizeOf(migrate(saved({ textSize: size })).view));
  assert.deepEqual(sizes, [9, 9, 11, undefined, 13, 15, 17, 18, 22]);
  const next = migrate(saved({ textSize: 13 }, { textSize: 18 }, { textSize: 9 }));
  assert.equal('textSize' in next.view, false, 'the open tab at the old default has no size of its own');
  assert.equal(sizeOf(next.sheets[1]!.view), 17, 'a tab that is not open moves too');
  assert.equal(sizeOf(next.sheets[2]!.view), 9);
  // A layout saved before it had a size was drawn at the old default, so it stays at Hubble's.
  const { textSize: _none, ...unsized } = saved({}).view;
  assert.equal('textSize' in migrate({ ...saved({}), view: unsized }).view, false);
});

test('each saved width and height stays as wide and tall as it was drawn, inside the sizes a layout accepts', () => {
  const next = migrate(saved(
    { textSize: 18, widths: { 'unit-name': 200, 'unit-host': 700 }, rowHeights: { 'unit-1': 44, 'unit-2': 160 } },
    { textSize: 9, cameraWidths: { 'unit-1#1': 120 }, settingHeights: { 'hdr-mode': 30 }, settingLabelWidth: 150 },
  ));
  // 18 / 13 of each, rounded: 200 → 277, 44 → 61; 700 → 969 is kept at 800, 160 → 222 at 200.
  assert.deepEqual(next.view.widths, { 'unit-name': 277, 'unit-host': 800 });
  assert.deepEqual(next.view.rowHeights, { 'unit-1': 61, 'unit-2': 200 });
  // 9 / 13 of each: 120 → 83; 30 → 21 is kept at 28 (and drawn at Hubble's row, which is taller); 150 → 104 at 120.
  const master = next.sheets[1]!.view!;
  assert.deepEqual([master.cameraWidths, master.settingHeights, master.settingLabelWidth], [{ 'unit-1#1': 83 }, { 'hdr-mode': 28 }, 120]);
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
  assert.deepEqual(next.sheets.map(sheet => [sheet.id, sheet.name, sheet.kind, sheet.orientation]), copy.sheets.map(sheet => [sheet.id, sheet.name, sheet.kind, sheet.orientation]));
  assert.equal(next.activeSheetId, copy.activeSheetId);
  assert.deepEqual(next.sheets[2]!.view!.hiddenGroups, ['input']);
  assert.equal(next.version, 1);
  assert.doesNotThrow(() => validateDocument(next));
});

test('the plan declares the migration, the module runs it, and it refuses a version or a document it does not know', async () => {
  const plan = manifest.documents!.find(document => document.id === 'fshdr-plan')!;
  assert.deepEqual([plan.version, plan.migrate], [2, true]);
  assert.ok(('requiredFeatures' in manifest.host ? manifest.host.requiredFeatures ?? [] : []).includes('module-document-migrations-v1'));
  const value = ModuleDocumentValueSchema.parse(saved({ textSize: 16 }));
  assert.deepEqual(await module.migrateDocument!({ id: 'fshdr-plan', fromVersion: 1, toVersion: 2, value }), migrate(saved({ textSize: 16 })));
  assert.throws(() => migratePlan({ id: 'fshdr-plan', fromVersion: 2, toVersion: 2, value }));
  assert.throws(() => migratePlan({ id: 'fshdr-plan', fromVersion: 0, toVersion: 2, value }));
  assert.throws(() => migratePlan({ id: 'setup', fromVersion: 1, toVersion: 2, value }));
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
