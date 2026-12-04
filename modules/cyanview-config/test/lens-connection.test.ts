import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { FakeController, fixture, planFor } from './helpers.js';
import { ConfigurationOperations, type HeldControllers } from '../src/operations.js';
import { normalizeSnapshot } from '../src/normalize.js';
import { findLensChoice, lensConnectionShown, lensConnectionTarget, lensConnectionValue, sameLensConnection } from '../src/lens-connection.js';
import type { RecordValue } from '../src/model.js';

// Nov 19, 2026: Lens connection waited on the RIO for its ID. The user: "just set one or two on the port, and then
// when it connects, it sets it correctly." Dec 3, 2026: "get the rio lens connection to 1 or 2 and THEN find the
// exact setting once its online so you're able to preset it".

async function waitFor(condition: () => boolean, what: string) {
  for (let attempt = 0; attempt < 400 && !condition(); attempt++) await delay(5);
  assert.ok(condition(), what);
}

test('a port on the camera’s own RIO is Port 1, and a port on another device keeps that device’s name', () => {
  assert.equal(lensConnectionValue('CY-RIO-90-153', 'RIO-90-153', '1'), 'Port 1');
  assert.equal(lensConnectionValue('cy-rio-90-153', 'rio-90-153', '2'), 'Port 2');
  assert.equal(lensConnectionValue('CY-RCP-46-197', 'RIO-90-153', '1'), 'RIO-90-153 : 1');
  assert.equal(lensConnectionValue('CY-RIO-90-153', 'RIO-90-153', 'usb'), 'usb');
  assert.equal(lensConnectionValue('CY-RIO-90-153', '', ''), 'None');
  // What earlier versions saved for a RIO's own port reads the same as Port 1.
  assert.deepEqual(lensConnectionTarget('CY-RIO-90-153', 'RIO-90-153 : 1'), { device: 'RIO-90-153', port: '1' });
  assert.deepEqual(lensConnectionTarget('CY-RIO-90-153', 'Port 1'), { device: 'RIO-90-153', port: '1' });
  assert.equal(lensConnectionTarget('CY-RIO-90-153', 'None'), null);
  assert.ok(sameLensConnection('CY-RIO-90-153', 'RIO-90-153 : 1', 'Port 1'));
  assert.ok(!sameLensConnection('CY-RIO-90-153', 'RIO-90-154 : 1', 'Port 1'));
  // The screenshot of Dec 3, 2026: each camera's own RIO, saved by 0.6.1 as RIO-52-143 : 1, now reads Port 1.
  assert.equal(lensConnectionShown('CY-RIO-52-143', 'RIO-52-143 : 1'), 'Port 1');
  assert.equal(lensConnectionShown('CY-RIO-54-19', 'RIO-54-19 : 2'), 'Port 2');
  assert.equal(lensConnectionShown('CY-RCP-76-108', 'RIO-54-19 : 2'), 'RIO-54-19 : 2');
  assert.equal(lensConnectionShown('CY-RIO-54-19', 'None'), 'None');
  // A camera with no controller yet keeps what it has, Port 1 included.
  assert.equal(lensConnectionShown('', 'Port 1'), 'Port 1');
  assert.equal(lensConnectionShown(undefined, 'RIO-54-19 : 2'), 'RIO-54-19 : 2');
});

test('Port 2 is matched to the connection the controller describes, whatever IDs it connects through', () => {
  const choices = [
    { label: 'RIO-90-153 : 1', request: [{ connect: ['v0m2cj_P1', '1xarn8r_l'] }], description: { device: 'RIO-90-153', port: '1', status: 'free' } },
    { label: 'RIO-90-153 : 2', request: [{ connect: ['v0m2cj_P2', '1xarn8r_l'] }], description: { device: 'RIO-90-153', port: '2', status: 'free' } },
  ];
  assert.equal(findLensChoice('CY-RIO-90-153', 'Port 2', choices), choices[1]);
  assert.equal(findLensChoice('CY-RIO-90-153', 'RIO-90-153 : 1', choices), choices[0]);
  assert.equal(findLensChoice('CY-RIO-90-153', 'Port 3', choices), undefined);
  // A port named for another RIO is never taken for this RIO's port with the same number.
  assert.equal(findLensChoice('CY-RIO-90-153', 'RIO-90-154 : 1', choices), undefined);
  // A Port 1 preset on a RIO that wasn't here yet finds the port of whichever RIO took it over.
  assert.equal(findLensChoice('CY-RIO-52-143', 'Port 1', [{ label: 'RIO-52-143 : 1', description: { device: 'RIO-52-143', port: '1' } }])?.label, 'RIO-52-143 : 1');
});

test('a controller’s report of its own lens port reads as Port 1', () => {
  const config = { Product: { Serial: 'CY-RIO-90-153', Name: 'RIO' }, IP: {}, Camera: {
    a: { Number: '1', Name: 'One', Model: 'Sony - Burano', LensModel: 'B4 Generic', LensInterface: { device: 'RIO-90-153', port: '1', status: 'current' } },
    b: { Number: '2', Name: 'Two', Model: 'Sony - Burano', LensModel: 'B4 Generic', LensInterface: { device: 'RIO-90-154', port: '2', status: 'current' } },
    c: { Number: '3', Name: 'Three', Model: 'Sony - Burano', LensModel: '', LensInterface: {} },
  } };
  const lensPorts = normalizeSnapshot(config, '10.192.90.153').cameras.map(camera => camera.lensPort);
  assert.deepEqual(lensPorts, ['Port 1', 'RIO-90-154 : 2', 'None']);
});

test('Send sets Port 2 on the RIO, and a value an earlier version saved still sends', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), camera: RecordValue = { id: 'port-camera', device: plan.devices[0]!.id, number: '1', name: 'Burano', model: 'Venice-IP', ip: '10.20.100.101', port: '80', login: 'admin', password: 'password', lens: 'None', lensPort: 'None', isNew: true };
    plan.cameras.push(camera); await f.repository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.repository, fake.client);
    // A new camera, its lens and Port 2 in one send: nothing had listed this camera's connections before.
    const made = await operations.run({ items: [{ kind: 'camera', item: { ...camera, lens: 'B4 Generic', lensPort: 'Port 2' }, fields: ['number', 'name', 'model', 'ip', 'lens', 'lensPort'] }] }, f.signal);
    assert.equal(made.results[0].error, undefined, JSON.stringify(made.results[0]));
    const key = String(made.results[0].elementKey);
    assert.deepEqual(fake.config.Camera[key].LensInterface, { device: 'RIO-1-10', port: '2', status: 'current' });
    assert.equal(fake.snapshot().cameras[0]!.lensPort, 'Port 2');

    const stored = (await f.repository.read(f.signal)).plan.cameras[0]!;
    const again = await operations.run({ kind: 'camera', item: { ...stored, lens: 'B4 Generic', lensPort: 'RIO-1-10 : 1' }, fields: ['lensPort'] }, f.signal);
    assert.equal(again.verified, true);
    assert.equal(fake.config.Camera[key].LensInterface.port, '1');

    await assert.rejects(() => operations.run({ kind: 'camera', item: { ...stored, lens: 'B4 Generic', lensPort: 'Port 3' }, fields: ['lensPort'] }, f.signal), /does not offer Port 3/);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a send to a controller that isn’t there says so, so it can wait for it, and changes nothing', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), device = plan.devices[0]!;
    const camera: RecordValue = { id: 'waiting-camera', device: device.id, number: '1', name: 'Burano', model: 'Venice-IP', ip: '10.20.100.101', port: '80', lens: 'B4 Generic', lensPort: 'Port 1', isNew: true };
    plan.cameras.push(camera); await f.repository.write(null, plan, f.signal);
    // The RIO is off, as when it isn't on the network yet.
    fake.setReachable(false);
    const operations = new ConfigurationOperations(f.repository, fake.client);
    const report = await operations.run({ items: [{ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip', 'lens', 'lensPort'] }] }, f.signal);
    assert.equal(report.results[0].unreachable, true, JSON.stringify(report.results[0]));
    assert.match(String(report.results[0].error), /could not be reached/);
    assert.equal(fake.actions.length, 0);
    // A controller that answers and refuses is a real error, which doesn't wait.
    fake.setReachable(true);
    fake.failProperty = 'name';
    const refused = await operations.run({ items: [{ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip', 'lens', 'lensPort'] }] }, f.signal);
    assert.ok(refused.results[0].error, JSON.stringify(refused.results[0]));
    assert.notEqual(refused.results[0].unreachable, true);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a RIO the worker knows is off waits at once, without waiting for a connection to give up', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), device = plan.devices[0]!;
    const camera: RecordValue = { id: 'down-camera', device: device.id, number: '1', name: 'Burano', model: 'Venice-IP', ip: '10.20.100.101', lens: 'B4 Generic', lensPort: 'Port 2', isNew: true };
    plan.cameras.push(camera); await f.repository.write(null, plan, f.signal);
    // Its held settings socket is down and so is its MQTT link.
    const held: HeldControllers = { lend: () => undefined, opened: () => () => {}, watched: () => true, down: () => true };
    const operations = new ConfigurationOperations(f.repository, fake.client, undefined, held);
    const began = performance.now();
    const report = await operations.run({ items: [{ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip', 'lens', 'lensPort'] }] }, f.signal);
    assert.equal(report.results[0].unreachable, true);
    assert.ok(performance.now() - began < 200, 'It waits at once');
    assert.equal(fake.opened, 0, 'No socket was tried');
    // A camera delete isn't held, so it still tries as it always has.
    const deleting = await operations.run({ items: [{ kind: 'camera', deleting: true, item: { ...camera, elementKey: 'nothing' } }] }, f.signal);
    assert.notEqual(deleting.results[0].unreachable, true);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('the worker lists the controllers whose settings socket is open, and takes one off when it goes', async () => {
  const fake = new FakeController(); await fake.start();
  const f = fixture({}, { client: fake.client, liveConfig: { retryMs: [20, 40], settleMs: 10, connectMs: 300 } });
  const connected = () => ((f.states.at(-1) as any)?.values?.configChanges?.connected ?? []) as string[];
  try {
    await f.instance.start();
    const plan = planFor(fake), id = String(plan.devices[0]!.id);
    await f.call('save-plan', { revision: null, plan });
    await waitFor(() => connected().includes(id), 'The RIO is listed once its socket is open');
    fake.setReachable(false);
    await waitFor(() => !connected().includes(id), 'It leaves the list when it goes off the network');
    fake.setReachable(true);
    await waitFor(() => connected().includes(id), 'It is listed again when it is back');
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a camera that waited is sent by one open copy of the page, and another copy is told it is shared', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture({}, { client: fake.client });
  try {
    await f.instance.start();
    const plan = planFor(fake), device = plan.devices[0]!;
    fake.addCamera('one', { Number: '1', Name: 'One', Model: 'Sony - Venice-IP', LensModel: 'B4 Generic', LensInterface: {} });
    const camera: RecordValue = { id: 'shared-camera', device: device.id, elementKey: 'one', number: '1', name: 'One', model: 'Venice-IP', lens: 'B4 Generic', lensPort: 'Port 1' };
    plan.cameras.push(camera);
    await f.call('save-plan', { revision: null, plan });
    const items = [{ kind: 'camera', item: camera, fields: ['lensPort'] }];
    // Each copy claims before it marks anything as sending: the first gets it, the second is told it is shared.
    assert.deepEqual(await f.call('send', { claim: 'copy-a', ids: ['shared-camera'] }), { claimed: ['shared-camera'], shared: [] });
    assert.deepEqual(await f.call('send', { claim: 'copy-b', ids: ['shared-camera'] }), { claimed: [], shared: ['shared-camera'] });
    assert.equal(fake.actions.length, 0, 'A claim sends nothing');
    // The RIO is slow to list its lens connections, so the first copy's send is still going when the second asks.
    fake.optionDelayMs = 150;
    const first = f.call('send', { items, waiting: 'copy-a' });
    await waitFor(() => fake.options.includes('LensInterface'), 'The first copy is sending it');
    const second = await f.call('send', { items, waiting: 'copy-b' });
    assert.deepEqual(second.shared, ['shared-camera']);
    assert.deepEqual(second.results, []);
    fake.optionDelayMs = 0;
    const sent = await first;
    assert.equal(sent.results[0].verified, true, JSON.stringify(sent.results[0]));
    assert.equal(sent.shared, undefined);
    assert.equal(fake.config.Camera.one.LensInterface.port, '1');
    // Shortly after, the other copy still follows the first copy's save rather than sending it again.
    const later = await f.call('send', { items, waiting: 'copy-b' });
    assert.deepEqual(later.shared, ['shared-camera']);
    // A send that didn't wait is never held back.
    const pressed = await f.call('send', { items });
    assert.equal(pressed.results[0].verified, true);
  } finally { await f.instance.dispose(); await fake.close(); }
});
