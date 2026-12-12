import test from 'node:test';
import assert from 'node:assert/strict';
import { ModuleDocumentValueSchema } from '@hubble/module-sdk';
import module, { migrateDocument } from '../src/index.js';
import manifest from '../src/manifest.js';
import { addSheet, applyMutation, clone, defaultDocument, DOCUMENT_VERSION, migrateCameraPlan, validateDocument, type CameraDocument, type View } from '../src/model.js';
import { defaultPresetDocument, migratePresetDocument, validatePresetDocument, type PresetDocument } from '../src/presets-model.js';

/** A camera plan as version 1 saved it: the text size as the wrapper's scale, and sizes before that scale. */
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

test('the camera plan, every tab of it, and the presets keep the text the operator saw: 12 × s / 13, from 9 to 24, and 13 as none', () => {
  const sizes = [9, 10, 12, 13, 14, 16, 18, 20, 24].map(size => plan(savedPlan({ textSize: size })).view.textSize);
  assert.deepEqual(sizes, [9, 9, 11, undefined, 13, 15, 17, 18, 22]);
  const tabs = plan(savedPlan({ textSize: 20 }, { textSize: 16 }));
  assert.equal(tabs.activeSheetId, 'two');
  assert.equal(tabs.view.textSize, 18, 'the open tab');
  assert.equal(tabs.sheets!.find(sheet => sheet.id === 'settings')!.view!.textSize, 15, 'a tab that is not open moves too');
  assert.equal('textSize' in plan(savedPlan({ textSize: 13 })).view, false);
  assert.deepEqual([18, 13, 9].map(size => migratePresetDocument(savedPresets({ textSize: size })).view.textSize), [17, undefined, 9]);
});

test('each saved width and height stays as wide and tall as it was drawn, inside the sizes a layout accepts', () => {
  const next = plan(savedPlan({ textSize: 18, widths: { 'camera-name': 200, ei: 700 }, rowHeights: { 'venice-tested-body': 44 }, cameraWidths: { 'venice-tested-body': 160 }, settingHeights: { ei: 150 }, settingLabelWidth: 240 }));
  // 18 / 13 of each, rounded: 200 → 277, 44 → 61, 160 → 222, 240 → 332; 700 → 969 is kept at 800, 150 → 208 at 200.
  assert.deepEqual(
    [next.view.widths, next.view.rowHeights, next.view.cameraWidths, next.view.settingHeights, next.view.settingLabelWidth],
    [{ 'camera-name': 277, ei: 800 }, { 'venice-tested-body': 61 }, { 'venice-tested-body': 222 }, { ei: 200 }, 332],
  );
  // 9 / 13 of each: 100 → 69 is kept at 72, 38 → 26 at 28 (and drawn at Hubble's row, which is taller).
  const small = plan(savedPlan({ textSize: 9, widths: { 'camera-host': 100 }, rowHeights: { 'venice-tested-body': 38 } }));
  assert.deepEqual([small.view.widths, small.view.rowHeights], [{ 'camera-host': 72 }, { 'venice-tested-body': 28 }]);
  const presets = migratePresetDocument(savedPresets({ textSize: 16, cameraWidths: { 'c-cam': 150 }, settingLabelWidth: 200 }));
  assert.deepEqual([presets.view.cameraWidths, presets.view.settingLabelWidth], [{ 'c-cam': 185 }, 246]);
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
