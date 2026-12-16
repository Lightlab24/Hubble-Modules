import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './helpers.js';
import { validatePlan, type Plan, type PanelPreset, type RecordValue } from '../src/model.js';
import { mergePlans, type PlanValue } from '../src/plan-merge.js';
import { startingPlan } from '../src/projects.js';
import { convertPlan } from '../src/plan/convert.js';
import { planWrites, presetPlan, presetValues, type PanelTopics } from '../src/panel-settings/model.js';

// Panel settings presets (0.6.11, asked for Dec 4, 2026): an RCP's panel settings saved under a name and applied to
// other RCPs. A preset keeps each setting by what it is, so a button lands on the number each RCP's own firmware
// gives it. Presets are saved with the workspace, go into its exports, and belong to every project.

const rc1: PanelTopics = { version: '26.11.1rc1', joystickVersion: '26.11.1rc1', activeCamera: 'a1', values: {
  'rcp/encoders': '5 7 8 12', 'rcp/assignables': '0 0 0 0 0 62 61 64 120 7 145', 'rcp/lcd_brightness': '40', 'rcp/dual_assignables': '1', 'ij/camlock': 'a1', 'ij/js_shaft_mode': 'absolute',
} };
// RCP 1 after its 26.11.1rc4 install: its settings started afresh, with no encoders or buttons reported.
const afresh: PanelTopics = { version: '26.11.1rc3', joystickVersion: '26.11.1rc2', activeCamera: 'uge5se', values: { 'rcp/lcd_brightness': '100', 'ij/js_shaft_capa': 'iris', 'ij/js_shaft_mode': 'relative' } };

test('a preset keeps each known setting by what it is, and none the panel doesn’t know', () => {
  const values = presetValues(rc1);
  assert.equal(values.encoder_1, 'color-temp');
  assert.equal(values.button_6, 'filters');
  assert.equal(values.button_8, 'shutter');
  assert.equal(values.lock_pwr, 'system-power');
  assert.equal(values.lcd_brightness, 40);
  assert.equal(values.dual_assignables, true);
  assert.equal(values.camlock, true);
  assert.equal(values.shaft_mode, 'absolute');
  // Factory values the panel hasn't reported are what it holds, so they are kept too.
  assert.equal(values.follow_router, true);
  // Joystick settings with no factory value, and buttons only known by their code, are left out.
  assert.equal('ring' in values, false);
  assert.equal('button_1' in presetValues({ ...rc1, values: { ...rc1.values, 'rcp/assignables': '999 0 0 0 0 0 0 0 0 0 145' } }), false);
  // Only the settings asked for.
  assert.deepEqual(Object.keys(presetValues(rc1, ['lcd_brightness', 'encoder_2'])), ['lcd_brightness', 'encoder_2']);
});

test('applying a preset to an RCP on other firmware moves each button to its own number and names what can’t go', () => {
  const values = presetValues(rc1);
  const plan = presetPlan(values, afresh);
  const change = (id: string) => plan.changes.find(line => line.id === id);
  assert.equal(change('lcd_brightness')?.from.label, '40');
  assert.equal(change('button_6')?.from.label, 'Filters');
  assert.equal(change('button_8')?.from.label, 'Shutter');
  assert.equal(change('camlock')?.from.label, 'On');
  assert.equal(change('shaft_mode')?.from.label, 'Absolute');
  assert.deepEqual(plan.refused, []);
  // Staged and sent, the buttons go as one write in rc3's numbers, and Camlock locks to this RCP's own camera.
  const { writes, refused } = planWrites(afresh, plan.changes.map(line => ({ id: line.id, value: line.from.value! })));
  assert.deepEqual(refused, []);
  assert.equal(writes.find(write => write.key === 'rcp/assignables')?.payload.split(' ').length, 11);
  assert.deepEqual(writes.find(write => write.key === 'ij/camlock'), { key: 'ij/camlock', payload: 'uge5se' });
  // Applied again to an RCP that already matches, nothing changes.
  const matched = presetPlan(values, rc1);
  assert.deepEqual([matched.changes.length, matched.refused.length], [0, 0]);
  assert.equal(matched.same, Object.keys(values).length);
  // A button the other firmware hasn't is named, not sent.
  const joystickButton = presetPlan({ button_7: 'iris-joystick' }, rc1);
  assert.match(joystickButton.refused[0]!.error!, /Not on 26\.11\.1rc1: no Iris Joystick/);
  assert.equal(joystickButton.refused[0]!.from.label, 'Iris Joystick');
  // Only the settings asked for are applied.
  assert.deepEqual(presetPlan(values, afresh, ['lcd_brightness']).changes.map(line => line.id), ['lcd_brightness']);
});

const preset = (id: string, name: string, values: PanelPreset['values'] = { lcd_brightness: 40, button_1: 'scene-menu' }): PanelPreset => ({ id, name, values, from: 'RCP 1', version: '26.11.1rc3', savedAt: '2026-12-04T22:30:00.000Z' });
const rcp = (number: number): RecordValue => ({ id: 'CY-RCP-1-' + (19 + number), name: 'RCP ' + number, number, kind: 'RCP', serial: 'CY-RCP-1-' + (19 + number), base: '10.192.1.' + (19 + number), address: '10.192.1.' + (19 + number), online: true });
const withPresets = (presets?: PanelPreset[]): Plan => ({ formatVersion: 1, devices: [rcp(1)], cameras: [], lans: [], uiState: null, ...(presets ? { panelPresets: presets } : {}) });

test('presets are checked as they are saved, and a workspace without them still reads', () => {
  const plan = validatePlan(withPresets([preset('preset-a', '  Studio A '), preset('preset-b', 'Truck', { button_7: 'iris-joystick', future_setting: 'kept' })]));
  assert.deepEqual(plan.panelPresets?.map(item => item.name), ['Studio A', 'Truck']);
  assert.equal(plan.panelPresets?.[1]?.values.future_setting, 'kept', 'a setting a newer version knows is kept');
  assert.equal(validatePlan(withPresets()).panelPresets, undefined);
  for (const bad of [[preset('a', 'No prefix')], [preset('preset-a', '')], [preset('preset-a', 'x'.repeat(65))], [preset('preset-a', 'A'), preset('preset-a', 'B')], [preset('preset-a', 'A', { 'Bad Id': 1 })], [preset('preset-a', 'A', { lcd_brightness: { nested: 1 } as never })], Array.from({ length: 65 }, (_, i) => preset('preset-' + i, 'P' + i))])
    assert.throws(() => validatePlan(withPresets(bad)), /Invalid panel presets/);
});

test('presets are saved with the workspace and read back whole', async () => {
  const session = fixture({});
  try {
    await session.instance.start?.();
    const read = await session.call('read-plan');
    const presets = [preset('preset-a', 'Studio A'), preset('preset-b', 'Truck', { encoder_1: 'nd', camlock: true, camera_list: '1 2 3' })];
    await session.call('save-plan', { revision: read.revision, plan: withPresets(presets), load: read.projectLoad });
    const back = (await session.call('read-plan')) as { plan: Plan };
    assert.deepEqual(back.plan.panelPresets, presets);
  } finally { await session.instance.dispose?.(); }
});

test('presets belong to every project: a new one has them, and opening the first again keeps one saved since', async () => {
  const session = fixture({});
  try {
    await session.instance.start?.();
    let read = await session.call('read-plan');
    await session.call('save-plan', { revision: read.revision, plan: withPresets([preset('preset-a', 'Studio A')]), load: read.projectLoad });
    const first = (await session.call('projects', { op: 'list' })).current;
    await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' });
    read = await session.call('read-plan');
    assert.deepEqual(read.plan.panelPresets.map((item: PanelPreset) => item.name), ['Studio A']);
    await session.call('save-plan', { revision: read.revision, plan: { ...read.plan, panelPresets: [...read.plan.panelPresets, preset('preset-b', 'Truck')] }, load: read.projectLoad });
    await session.call('projects', { op: 'open', id: first });
    read = await session.call('read-plan');
    assert.deepEqual(read.plan.panelPresets.map((item: PanelPreset) => item.name), ['Studio A', 'Truck']);
  } finally { await session.instance.dispose?.(); }
  assert.equal(startingPlan(convertPlan(withPresets([preset('preset-a', 'A')])), 'copy').panelPresets, undefined, 'a project’s own copy leaves them with the open plan');
});

test('two copies of the page each change presets, and both changes are kept; a deleted one stays deleted', () => {
  const base = withPresets([preset('preset-a', 'Studio A'), preset('preset-b', 'Truck')]) as unknown as PlanValue;
  const mine = withPresets([preset('preset-a', 'Studio A main'), preset('preset-b', 'Truck'), preset('preset-c', 'Arena')]) as unknown as PlanValue;
  const theirs = withPresets([preset('preset-a', 'Studio A')]) as unknown as PlanValue;
  const { plan } = mergePlans(base, mine, theirs);
  assert.deepEqual((plan.panelPresets as PanelPreset[]).map(item => item.name), ['Studio A main', 'Arena']);
});
