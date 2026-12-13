import test from 'node:test';
import assert from 'node:assert/strict';
import { ModuleDocumentValueSchema } from '@hubble/module-sdk';
import module from '../src/index.js';
import manifest from '../src/manifest.js';
import { applyMutation, clone, defaultDocument, migratePlan, newUnit, PLAN_VERSION, validateDocument, type FsDocument, type View } from '../src/model.js';

/** A plan as version 1 (the installed module, before the page kit) saved it: each tab's text size and sizes in pixels as drawn. */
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
