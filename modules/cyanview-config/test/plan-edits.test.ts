import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as edit from '../src/plan/edits.js';
import { cameraDifference, lanDifference } from '../src/plan/status.js';
import { emptyShow } from '../src/plan/types.js';

test('a controller added as a spare keeps the LAN IPs it came with until it is used, and one that was used gives them up', () => {
  const found = { id: 'CY-RIO-9-9', kind: 'RIO' as const, serial: 'CY-RIO-9-9', info: {}, confirmed: { lans: [{ key: 'l', address: '10.20.101.150/16', iface: 'LAN1' }] } };
  let plan = edit.addCamera(edit.addController(emptyShow(), found), { id: 'c5', number: '5', name: 'Five', settings: {} });
  const left = () => lanDifference(plan, plan.controllers[0]!).remove;
  assert.deepEqual(left(), []);
  plan = edit.assign(plan, 'c5', found.id); assert.deepEqual(left(), ['10.20.101.150/16']);
  plan = edit.unassign(plan, 'c5'); assert.deepEqual(left(), ['10.20.101.150/16']);
});
test('a camera found on a controller comes onto the sheet as it is there, under a number nobody has', () => {
  const plan = edit.addCamera(edit.addController(emptyShow(), { id: 'CY-RIO-9-9', kind: 'RIO', serial: 'CY-RIO-9-9', info: {} }), { id: 'c1', number: '1', name: 'One', settings: {} });
  const next = edit.adoptCamera(plan, 'c2', 'CY-RIO-9-9', { key: 'k', number: '1', name: 'Left', values: { number: '1', name: 'Left', model: 'FX6', ip: '10.20.100.9' } }), camera = next.cameras[1]!;
  assert.deepEqual([camera.number, camera.name, camera.type, camera.controller, camera.settings.model], ['2', 'Left', 'RIO', 'CY-RIO-9-9', 'FX6']);
  assert.deepEqual(cameraDifference(next, camera).fields, ['number']);
  assert.throws(() => edit.adoptCamera(next, 'c3', 'CY-RIO-9-9', { key: 'k', number: '1', name: 'Left', values: {} }), /already on the sheet/);
});
