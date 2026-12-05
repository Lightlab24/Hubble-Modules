import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './helpers.js';
import { validatePlan, type Plan } from '../src/model.js';

// Blank devices are RCPs and RIOs planned before the equipment is there. They are saved with the plan and only the
// page uses them: the worker keeps them, and nothing in it treats one as a controller.
const empty = (): Plan => ({ formatVersion: 1, devices: [], cameras: [], lans: [], uiState: null });
const blank = { id: 'blank-rio-7f3c', kind: 'RIO' as const, number: 3, name: 'Cam 3', lan: '10.20.101.103/16' };

test('blank devices survive a save and a read beside a plan with no controllers, and no controller is made of one', async () => {
  const f = fixture({});
  await f.instance.start();
  try {
    assert.equal((await f.repository.read(f.signal)).plan.blankDevices, undefined, 'A setup saved before blank devices has none');
    await f.call('save-plan', { revision: null, plan: { ...empty(), blankDevices: [blank, { ...blank, id: 'blank-rcp-1', kind: 'RCP', number: 1, name: 'RCP 1', lan: '' }] } });
    const saved = (await f.repository.read(f.signal)).plan;
    assert.deepEqual(saved.blankDevices, [blank, { id: 'blank-rcp-1', kind: 'RCP', number: 1, name: 'RCP 1', lan: '' }]);
    assert.deepEqual(saved.devices, [], 'A blank device is never a controller');
    // The key lists offer Master RCP and then each blank device, marked as not here yet, so keys can be set up ahead.
    const query = async (provider: string, draft = {}) => (await f.instance.discoverChoices!({ version: 2, provider, draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: f.signal })).choices;
    // Each is saved by its label (0.6.14), so a key set up on one follows the label to the box that gets it.
    assert.deepEqual(await query('control-controllers'), [{ id: 'master-rcp', label: 'Master RCP · not set' }, { id: 'Cam 3', label: 'Cam 3 · not here yet' }, { id: 'RCP 1', label: 'RCP 1 · not here yet' }]);
    // Select camera needs a panel, so a blank RIO isn't offered for it.
    assert.deepEqual((await query('control-rcps')).map(choice => choice.id), ['master-rcp', 'RCP 1']);
    // A key on one refuses with the device's name, and one on a blank master says the master isn't here yet.
    const press = (controllerId: string) => f.instance.execute('enable-all-cameras', { controllerId }, f.execution());
    const refused = await press(blank.id);
    assert.equal(refused.status, 'failure');
    assert.match(String((refused as { message?: string }).message), /Cam 3 isn’t here yet/);
    const saved2 = await f.repository.read(f.signal);
    await f.call('save-plan', { revision: saved2.revision, plan: { ...saved2.plan, master: { id: 'blank-rcp-1', autoAdd: false } } });
    assert.equal((await query('control-controllers'))[0]!.label, 'Master RCP · RCP 1 (not here yet)');
    const waiting = await press('master-rcp');
    assert.match(String((waiting as { message?: string }).message), /RCP 1, the Master RCP, isn’t here yet/);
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

test('the address a blank device’s box is expected at is kept with it, and one that is not an address is refused', async () => {
  // 0.5.4: typed before the box answers there, so the box can take the device over once it does.
  const waiting = { ...blank, expect: '10.192.90.153' };
  assert.deepEqual(validatePlan({ ...empty(), blankDevices: [waiting] }).blankDevices, [waiting]);
  assert.deepEqual(validatePlan({ ...empty(), blankDevices: [{ ...blank, expect: '' }] }).blankDevices, [blank], 'An empty one is left out');
  for (const expect of ['10.192.90', '10.192.90.300', '10.192.90.153/16', 42, 'rio.local']) assert.throws(() => validatePlan({ ...empty(), blankDevices: [{ ...blank, expect }] }), /Invalid blank devices/, String(expect));
  // It survives a save and a read, and a camera's move to a device that isn't here yet rides on the camera untouched.
  const f = fixture({});
  await f.instance.start();
  try {
    await f.call('save-plan', { revision: null, plan: { ...empty(), blankDevices: [waiting] } });
    assert.deepEqual((await f.repository.read(f.signal)).plan.blankDevices, [waiting]);
  } finally { await f.instance.dispose(); }
});

test('aliases are kept with the plan, and one that is not a blank id is refused', () => {
  assert.deepEqual(validatePlan({ ...empty(), aliases: { 'blank-rio-7f3c': 'CY-RIO-1-10' } }).aliases, { 'blank-rio-7f3c': 'CY-RIO-1-10' });
  for (const wrong of [{ 'CY-RIO-1-10': 'CY-RIO-1-10' }, { 'blank-rio-1': 7 }, { 'blank-rio-1': 'has spaces' }, ['blank-rio-1']]) assert.throws(() => validatePlan({ ...empty(), aliases: wrong }), /Invalid device aliases/, JSON.stringify(wrong));
});
