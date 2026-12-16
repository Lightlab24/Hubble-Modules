import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './helpers.js';
import { validatePlan, type Plan } from '../src/model.js';
import * as edit from '../src/plan/edits.js';

// RCPs planned before the equipment is there are saved with the plan, and nothing in the worker treats one as a
// controller. Until format 2 a RIO could be planned this way too, and both were called blank devices.
const empty = (): Plan => ({ formatVersion: 1, devices: [], cameras: [], lans: [], uiState: null });
const blank = { id: 'blank-rio-7f3c', kind: 'RIO' as const, number: 3, name: 'Cam 3', lan: '10.20.101.103/16' };

test('planned RCPs survive a save and a read beside a plan with no controllers, and no controller is made of one', async () => {
  const f = fixture({});
  await f.instance.start();
  try {
    assert.deepEqual((await f.repository.read(f.signal)).plan.blankDevices, [], 'A setup saved before planned RCPs has none');
    await f.edit(plan => edit.setLan(edit.addRcp(edit.addRcp(plan, 'blank-rcp-1'), 'blank-rcp-2'), 'blank-rcp-2', '10.20.101.240/16'));
    const saved = (await f.repository.read(f.signal)).plan;
    assert.deepEqual(saved.blankDevices, [{ id: 'blank-rcp-1', kind: 'RCP', number: 1, name: 'RCP 1', lan: '10.20.101.201' }, { id: 'blank-rcp-2', kind: 'RCP', number: 2, name: 'RCP 2', lan: '10.20.101.240' }]);
    assert.deepEqual(saved.devices, [], 'A planned RCP is never a controller');
    // The key lists offer Master RCP and then each planned RCP, marked as not here yet, so keys can be set up ahead.
    const query = async (provider: string, draft = {}) => (await f.instance.discoverChoices!({ version: 2, provider, draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: f.signal })).choices;
    // Each is saved by its label (0.6.14), so a key set up on one follows the label to the controller that gets it.
    assert.deepEqual(await query('control-controllers'), [{ id: 'master-rcp', label: 'Master RCP · not set' }, { id: 'RCP 1', label: 'RCP 1 · not here yet' }, { id: 'RCP 2', label: 'RCP 2 · not here yet' }]);
    assert.deepEqual((await query('control-rcps')).map(choice => choice.id), ['master-rcp', 'RCP 1', 'RCP 2']);
    // A key on one refuses with its name, and one on a planned Master says the Master isn't here yet.
    const press = (controllerId: string) => f.instance.execute('enable-all-cameras', { controllerId }, f.execution());
    const refused = await press('blank-rcp-2');
    assert.equal(refused.status, 'failure');
    assert.match(String((refused as { message?: string }).message), /RCP 2 isn’t here yet/);
    await f.edit(plan => edit.setMaster(plan, 'blank-rcp-1'));
    assert.equal((await query('control-controllers'))[0]!.label, 'Master RCP · RCP 1 (not here yet)');
    const waiting = await press('master-rcp');
    assert.match(String((waiting as { message?: string }).message), /RCP 1, the Master RCP, isn’t here yet/);
  } finally { await f.instance.dispose(); }
});

test('blank devices from before format 2 become planned RCPs, and a blank RIO becomes its camera’s Type and LAN IP', async () => {
  const f = fixture({});
  await f.instance.start();
  try {
    const rcp = { ...blank, id: 'blank-rcp-1', kind: 'RCP' as const, number: 1, name: 'RCP 1', lan: '' };
    await f.call('save-plan', { revision: null, plan: { ...empty(), blankDevices: [{ ...blank, lan: '10.20.101.150/16' }, rcp], cameras: [{ id: 'three', number: '3', name: 'Cam 3', device: '', blankDevice: blank.id }] } });
    const { plan } = await f.readShow();
    assert.deepEqual(plan.controllers.map(row => [row.id, row.kind, row.serial, row.number]), [['blank-rcp-1', 'RCP', '', 1]]);
    assert.deepEqual([plan.cameras[0]!.type, plan.cameras[0]!.controller, plan.cameras[0]!.lanIp, plan.cameras[0]!.number], ['RIO', '', '10.20.101.150/16', '3']);
  } finally { await f.instance.dispose(); }
});

test('a blank device that is not one is refused', () => {
  assert.deepEqual(validatePlan({ ...empty(), blankDevices: [blank] }).blankDevices, [blank]);
  assert.deepEqual(validatePlan({ ...empty(), blankDevices: [{ ...blank, lan: undefined }] }).blankDevices, [{ ...blank, lan: '' }]);
  for (const wrong of [
    { ...blank, id: 'CY-RIO-1-10' }, { ...blank, id: 'blank-has spaces' }, { ...blank, kind: 'Camera' }, { ...blank, number: 0 }, { ...blank, number: 1000 }, { ...blank, number: 2.5 },
    { ...blank, name: '' }, { ...blank, name: '   ' }, { ...blank, lan: '10.20.101.103' }, { ...blank, lan: '10.20.999.1/16' }, { ...blank, lan: '10.20.101.103/40' },
  ]) assert.throws(() => validatePlan({ ...empty(), blankDevices: [wrong] }), /Invalid blank devices/, JSON.stringify(wrong));
  assert.throws(() => validatePlan({ ...empty(), blankDevices: [blank, blank] }), /Invalid blank devices/, 'Two with one id');
  assert.throws(() => validatePlan({ ...empty(), blankDevices: Array.from({ length: 129 }, (_, index) => ({ ...blank, id: 'blank-rio-' + index })) }), /Invalid blank devices/);
});

test('the address a blank device was expected at is read from an older plan, and one that is not an address is refused', () => {
  // 0.5.4: typed before the controller answers there. Format 2 has no such address: a controller is found and then assigned.
  const waiting = { ...blank, expect: '10.192.33.153' };
  assert.deepEqual(validatePlan({ ...empty(), blankDevices: [waiting] }).blankDevices, [waiting]);
  assert.deepEqual(validatePlan({ ...empty(), blankDevices: [{ ...blank, expect: '' }] }).blankDevices, [blank], 'An empty one is left out');
  for (const expect of ['10.192.90', '10.192.90.300', '10.192.33.153/16', 42, 'rio.local']) assert.throws(() => validatePlan({ ...empty(), blankDevices: [{ ...blank, expect }] }), /Invalid blank devices/, String(expect));
});

test('aliases are kept with the plan, and one that is not a blank id is refused', () => {
  assert.deepEqual(validatePlan({ ...empty(), aliases: { 'blank-rio-7f3c': 'CY-RIO-1-10' } }).aliases, { 'blank-rio-7f3c': 'CY-RIO-1-10' });
  for (const wrong of [{ 'CY-RIO-1-10': 'CY-RIO-1-10' }, { 'blank-rio-1': 7 }, { 'blank-rio-1': 'has spaces' }, ['blank-rio-1']]) assert.throws(() => validatePlan({ ...empty(), aliases: wrong }), /Invalid device aliases/, JSON.stringify(wrong));
});
