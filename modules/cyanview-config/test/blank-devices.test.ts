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
    // The key lists offer Master RCP and no blank device: there is nothing to press a key on yet.
    const controllers = await f.instance.discoverChoices!({ version: 2, provider: 'control-controllers', draft: {}, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: f.signal });
    assert.deepEqual(controllers.choices.map(choice => choice.id), ['master-rcp']);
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
