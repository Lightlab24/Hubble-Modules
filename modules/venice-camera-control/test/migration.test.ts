import test from 'node:test';
import assert from 'node:assert/strict';
import { ModuleDocumentValueSchema } from '@hubble/module-sdk';
import module, { migrateDocument } from '../src/index.js';
import manifest from '../src/manifest.js';
import { addSheet, applyMutation, clone, defaultDocument, DOCUMENT_VERSION, migrateCameraPlan, validateDocument, type CameraDocument, type View } from '../src/model.js';
import { defaultPresetDocument, migratePresetDocument, validatePresetDocument, type PresetDocument } from '../src/presets-model.js';

/** A camera plan as version 1 (the installed module, before the page kit) saved it: the text size and sizes in pixels as drawn. */
function savedPlan(open: Partial<View>, other?: Partial<View>): CameraDocument {
  let doc = defaultDocument();
  doc.view = { ...doc.view, textSize: 13, ...(other ?? open) };
  if (other) {
    // A second tab starts as a copy of the first and is opened; then its own layout is set.
    doc = applyMutation(doc, addSheet(doc, 'two', 'Close-ups'));
    doc.view = { ...doc.view, ...open };
  }
  return validateDocument(doc);
}
/** The presets as version 1 saved them. */
function savedPresets(view: Partial<View>): PresetDocument {
  const doc = defaultPresetDocument();
  doc.presets.push({ id: 'c-cam', name: 'C Cam', values: { ei: '1600' } });
  doc.view = { ...doc.view, textSize: 13, ...view };
  return validatePresetDocument(doc);
}
const plan = (value: unknown) => migrateCameraPlan(value);
/** Hubble's sheet text size when a sheet has none of its own (the kit's `metrics().baseTextSize`). */
const HUBBLE_TEXT_SIZE = 12;
/** What version 1 drew (origin/main's ui-grid.ts and presets-grid.ts): `--camera-text-size` of `textSize ?? 13` px, every size at its own px. */
const version1Drew = (view: View) => ({ text: view.textSize ?? 13, sizes: [view.widths, view.rowHeights, view.cameraWidths, view.settingHeights, view.settingLabelWidth] });
/** What version 2 draws: Hubble's sheet at `textSize`, or its own size with none, every size at its own px. */
const version2Draws = (view: View) => ({ text: view.textSize ?? HUBBLE_TEXT_SIZE, sizes: [view.widths, view.rowHeights, view.cameraWidths, view.settingHeights, view.settingLabelWidth] });

test('the camera plan, every tab of it, and the presets draw text at the size version 1 drew: a saved size stays, and none keeps 13', () => {
  for (const size of [9, 10, 12, 13, 14, 16, 18, 20, 24]) {
    const before = savedPlan({ textSize: size });
    assert.equal(version2Draws(plan(before).view).text, version1Drew(before.view).text);
    const presets = savedPresets({ textSize: size });
    assert.equal(version2Draws(migratePresetDocument(presets).view).text, version1Drew(presets.view).text);
  }
  const tabs = plan(savedPlan({ textSize: 20 }, { textSize: 16 }));
  assert.equal(tabs.activeSheetId, 'two');
  assert.equal(tabs.view.textSize, 20, 'the open tab');
  assert.equal(tabs.sheets!.find(sheet => sheet.id === 'settings')!.view!.textSize, 16, 'a tab that is not open moves too');
  // A sheet saved without a size drew at version 1's 13, so it keeps 13 rather than take Hubble's 12.
  const { textSize: _none, ...unsized } = savedPlan({}).view;
  assert.equal(plan({ ...savedPlan({}), view: unsized }).view.textSize, 13);
  const { textSize: _nonePresets, ...unsizedPresets } = savedPresets({}).view;
  assert.equal(migratePresetDocument({ ...savedPresets({}), view: unsizedPresets }).view.textSize, 13);
});

test('each saved width and height stays as it was drawn, kept only inside the sizes a layout accepts', () => {
  const before = savedPlan({ textSize: 18, widths: { 'camera-name': 200, ei: 700 }, rowHeights: { 'venice-tested-body': 44 }, cameraWidths: { 'venice-tested-body': 160 }, settingHeights: { ei: 150 }, settingLabelWidth: 240 });
  const next = plan(before);
  assert.deepEqual(version2Draws(next.view), version1Drew(before.view));
  assert.deepEqual(
    [next.view.widths, next.view.rowHeights, next.view.cameraWidths, next.view.settingHeights, next.view.settingLabelWidth],
    [{ 'camera-name': 200, ei: 700 }, { 'venice-tested-body': 44 }, { 'venice-tested-body': 160 }, { ei: 150 }, 240],
  );
  // Version 1 accepted the same sizes; a value outside them (hand-edited) is kept at the nearest one.
  const edited = { ...before, view: { ...before.view, widths: { 'camera-host': 30, ei: 900 }, rowHeights: { 'venice-tested-body': 10 } } };
  assert.deepEqual([plan(edited).view.widths, plan(edited).view.rowHeights], [{ 'camera-host': 72, ei: 800 }, { 'venice-tested-body': 28 }]);
  const presetsBefore = savedPresets({ textSize: 16, cameraWidths: { 'c-cam': 150 }, settingLabelWidth: 200 });
  const presets = migratePresetDocument(presetsBefore);
  assert.deepEqual(version2Draws(presets.view), version1Drew(presetsBefore.view));
  assert.deepEqual([presets.view.cameraWidths, presets.view.settingLabelWidth], [{ 'c-cam': 150 }, 200]);
  const same = plan(savedPlan({ widths: { 'camera-name': 211 } }));
  assert.deepEqual(same.view.widths, { 'camera-name': 211 });
  assert.equal('cameraWidths' in same.view, false, 'a size the operator never set is not added');
});

test('every camera, tab and preset keeps its identity, values and order, and the document it is given is not changed', () => {
  const before = savedPlan({ textSize: 20, widths: { 'camera-host': 180 } }, { textSize: 14 });
  const copy = clone(before);
  const next = plan(before);
  assert.deepEqual(before, copy);
  assert.deepEqual(next.cameras, copy.cameras);
  assert.deepEqual(next.sheets!.map(sheet => [sheet.id, sheet.name, sheet.orientation]), copy.sheets!.map(sheet => [sheet.id, sheet.name, sheet.orientation]));
  assert.equal(next.version, 1);
  const presets = savedPresets({ textSize: 18 }), presetsCopy = clone(presets);
  const moved = migratePresetDocument(presets);
  assert.deepEqual(presets, presetsCopy);
  assert.deepEqual(moved.presets, presetsCopy.presets);
  assert.doesNotThrow(() => validateDocument(next));
  assert.doesNotThrow(() => validatePresetDocument(moved));
});

test('both documents declare the migration, the module runs it, and it refuses a version or a document it does not know', async () => {
  for (const id of ['camera-plan', 'camera-presets']) {
    const definition = manifest.documents!.find(document => document.id === id)!;
    assert.deepEqual([definition.version, definition.migrate], [2, true], id);
  }
  assert.equal(DOCUMENT_VERSION, 2);
  assert.ok(('requiredFeatures' in manifest.host ? manifest.host.requiredFeatures ?? [] : []).includes('module-document-migrations-v1'));
  const value = ModuleDocumentValueSchema.parse(savedPlan({ textSize: 16 }));
  assert.deepEqual(await module.migrateDocument!({ id: 'camera-plan', fromVersion: 1, toVersion: 2, value }), plan(savedPlan({ textSize: 16 })));
  const presets = ModuleDocumentValueSchema.parse(savedPresets({ textSize: 16 }));
  assert.deepEqual(migrateDocument({ id: 'camera-presets', fromVersion: 1, toVersion: 2, value: presets }), migratePresetDocument(savedPresets({ textSize: 16 })));
  assert.throws(() => migrateDocument({ id: 'camera-plan', fromVersion: 2, toVersion: 2, value }));
  assert.throws(() => migrateDocument({ id: 'camera-plan', fromVersion: 0, toVersion: 2, value }));
  assert.throws(() => migrateDocument({ id: 'other', fromVersion: 1, toVersion: 2, value }));
  assert.throws(() => plan({ version: 1, cameras: [] }), /can’t be read/);
});

test('new documents have no text size of their own, and migrated ones export, import and export again unchanged', () => {
  assert.equal('textSize' in defaultDocument().view, false);
  assert.equal('textSize' in defaultPresetDocument().view, false);
  assert.deepEqual(manifest.documents!.find(document => document.id === 'camera-plan')!.defaultValue, ModuleDocumentValueSchema.parse(defaultDocument()));
  assert.deepEqual(manifest.documents!.find(document => document.id === 'camera-presets')!.defaultValue, ModuleDocumentValueSchema.parse(defaultPresetDocument()));
  for (const [migrated, validate] of [
    [plan(savedPlan({ textSize: 18, widths: { 'camera-name': 200 } }, { textSize: 10 })), validateDocument],
    [migratePresetDocument(savedPresets({ textSize: 18, cameraWidths: { 'c-cam': 150 } })), validatePresetDocument],
  ] as const) {
    const exported = JSON.stringify(ModuleDocumentValueSchema.parse(migrated));
    const imported = (validate as (value: unknown) => unknown)(JSON.parse(exported));
    assert.deepEqual(imported, migrated);
    assert.equal(JSON.stringify(ModuleDocumentValueSchema.parse(imported)), exported);
  }
});
