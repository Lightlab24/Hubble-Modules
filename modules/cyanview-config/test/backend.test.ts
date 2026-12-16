import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { FakeController, fixture, noEquipment, planFor } from './helpers.js';
import { ConfigurationOperations } from '../src/operations.js';
import { Discovery, networkRange } from '../src/discovery.js';
import { normalizeSnapshot } from '../src/normalize.js';
import { decodeLensParameters, emptyPlan, lensParameters, type RecordValue } from '../src/model.js';
import { ModuleFrontendValueSchema } from '@hubble/module-sdk/frontend';
import { parseAnnouncement } from '../src/announcements.js';
import { parseNeighbors } from '../src/neighbors.js';
import { CyanviewClient, endpointPorts } from '../src/transport.js';
import { baseFromSerial, CyanviewService } from '../src/service.js';
import { ChoiceCatalogs } from '../src/choice-catalogs.js';
import { convertPlan } from '../src/plan/convert.js';
import * as edit from '../src/plan/edits.js';
import { changesOf } from '../src/plan/status.js';
import { cameraChoiceKey } from '../src/choice-context.js';
import { setTimeout as delay } from 'node:timers/promises';

async function waitFor(test: () => boolean) {
  for (let attempt = 0; attempt < 200; attempt++) { if (test()) return; await delay(5); }
  assert.ok(test(), 'The expected controller requests did not arrive');
}

test('controller choices survive a worker restart and stay scoped to the verified camera configuration', async () => {
  const fake = new FakeController();
  await fake.start();
  const f = fixture({}, { client: fake.client });
  try {
    await f.instance.start();
    fake.modelChoices.push(['Sony - Special model', 'SonySpecial']);
    fake.config.Camera.one = { Number: '1', Name: 'Camera 1', Model: 'Sony - Alpha-USB', LensModel: 'B4 Generic' };
    const snapshot = fake.snapshot(), plan = planFor(fake), camera = snapshot.cameras[0]!;
    plan.cameras.push({ ...camera, lens: 'ARRI - cforce', dirty: ['lens'], pending: true });
    const before = await f.repository.writeOld(null, plan, f.signal);
    const input = { device: snapshot.device.id, rowId: camera.id };
    await Promise.all([
      f.call('options', { ...input, field: 'Model' }),
      f.call('options', { ...input, field: 'LensInterface' }),
    ]);
    assert.equal((await f.repository.read(f.signal)).revision, before.revision);
    assert.equal(fake.actions.length, 0);

    const modelKey = cameraChoiceKey(snapshot.device.serial, 'Model')!;
    const portKey = cameraChoiceKey(snapshot.device.serial, 'LensInterface', 'one', 'Alpha-USB', 'B4 Generic')!;
    const draftKey = cameraChoiceKey(snapshot.device.serial, 'LensInterface', 'one', 'Alpha-USB', 'ARRI - cforce')!;
    const offline = fixture({}, { client: () => { throw new Error('Controller offline'); } }, f.records);
    try {
      await offline.instance.start();
      const { catalogs } = await offline.call('choice-catalogs');
      assert.ok(catalogs[modelKey].some((choice: { label: string }) => choice.label === 'Sony - Special model'));
      assert.deepEqual(catalogs[portKey].map((choice: { label: string }) => choice.label), ['RIO-1-10 : 1', 'RIO-1-10 : 2']);
      assert.equal(catalogs[draftKey], undefined);
      await assert.rejects(() => offline.call('options', { ...input, field: 'LensInterface' }), /Controller offline/);
      assert.deepEqual((await offline.call('choice-catalogs')).catalogs, catalogs);
    } finally { await offline.instance.dispose(); }
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('the page links Hubble\'s stylesheet before its own and requires the page kit', async () => {
  const html = await readFile(path.resolve('ui/index.html'), 'utf8');
  const theme = html.indexOf('/api/module-controls/theme-v1.css'), own = html.indexOf('app.css');
  assert.ok(theme > 0 && theme < own);
  assert.match(html, /Camera Configuration/);
  // Discovery is on the Devices strip: the network to scan and Discover.
  assert.match(html, /data-role="scan-range"/); assert.match(html, /data-action="scan"/);
  const { default: manifest } = await import('../src/manifest.js');
  assert.ok(manifest.host.requiredFeatures.includes('module-page-kit-v1'));
  assert.equal(manifest.host.minimumVersion, '2.4.0-beta.14');
});

test('startup performs no device connections or writes; saved credentials stay out of public state', async () => {
  let connections = 0;
  const f = fixture({}, { client: () => { connections++; throw new Error('Unexpected network access'); } });
  try {
    await f.instance.start();
    const plan = emptyPlan(); plan.devices.push({ id: 'one', address: '10.192.1.10', base: '10.192.1.10', serial: 'SERIAL' });
    plan.cameras.push({ id: 'camera-one', device: 'one', password: 'CANARY_PRIVATE_PASSWORD', name: 'Camera' });
    await f.call('save-plan', { revision: null, plan });
    const read = await f.call('read-plan');
    assert.equal(read.plan.cameras[0].settings.password, 'CANARY_PRIVATE_PASSWORD');
    assert.equal(connections, 0); assert.doesNotMatch(JSON.stringify(f.states), /CANARY_PRIVATE_PASSWORD/);
    await assert.rejects(async () => f.instance.call!('page.unknown', {}, f.execution()), /unavailable/);
  } finally { await f.instance.dispose(); }
});

test('512 rows and non-default layouts survive storage/restart; a failed bank write preserves the active configuration', async () => {
  const f = fixture(); await f.instance.start();
  const plan = emptyPlan();
  for (let i = 0; i < 128; i++) plan.devices.push({ id: 'device-' + i, base: `10.192.1.${i + 1}`, serial: 'SERIAL-' + i, name: 'Controller ' + i });
  for (let i = 0; i < 512; i++) plan.cameras.push({ id: 'camera-' + i, device: 'device-' + i % 128, name: 'Camera ' + i, password: 'private-' + i });
  plan.uiState = { privateContent: { revision: 6, deviceOrder: ['device-127', 'device-0'], hiddenCameraColumnsByDevice: { 'device-0': ['password'] }, axisGroupsByDevice: { 'device-0': { iris: true, zoom: false, focus: true } } } };
  const saved = await f.repository.writeOld(null, plan, f.signal);
  f.failNextWrite('-c0-1');
  const changed = structuredClone(plan); changed.cameras[0]!.name = 'Rejected';
  await assert.rejects(() => f.repository.writeOld(saved.revision, changed, f.signal), /storage failure/);
  assert.equal((await f.repository.read(f.signal)).plan.cameras[0]!.name, 'Camera 0');
  const restarted = fixture({}, {}, f.records);
  try { await restarted.instance.start(); const restored = await restarted.repository.read(restarted.signal); assert.equal(restored.plan.cameras.length, 512); assert.deepEqual(restored.plan.uiState, plan.uiState); await assert.rejects(() => restarted.repository.write(null, convertPlan(plan), restarted.signal), /another editor/); }
  finally { await restarted.instance.dispose(); await f.instance.dispose(); }
});

test('real WebSocket framing discovers identity and config without sending control actions', async () => {
  const fake = new FakeController(); await fake.start(); const client = fake.client('10.192.1.10');
  try { await client.connect(new AbortController().signal); const snapshot = normalizeSnapshot(client.config, '10.192.1.10'); assert.equal(snapshot.device.serial, 'CY-RIO-1-10'); assert.equal(snapshot.lans.find(row => row.elementKey === 'protected')!.readOnly, true); assert.equal(fake.actions.length, 0); assert.equal(fake.origins[0], 'http://10.192.1.10'); }
  finally { client.close(); await fake.close(); }
});

test('camera creation resolves generated endpoint IDs and verifies credentials with a fresh connection', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), camera: RecordValue = { id: 'planned-camera', device: plan.devices[0]!.id, number: '1', name: 'Camera 1', model: 'Venice-IP', ip: '10.20.100.101', port: '80', login: 'admin', password: 'CANARY_CAMERA_PASSWORD', lens: 'None', lensPort: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const result = await operations.run({ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip'] }, f.signal);
    assert.equal(result.verified, true); assert.ok(result.elementKey);
    const row = fake.config.Camera[result.elementKey]; assert.equal(row.Password, camera.password); assert.equal(row.IP, camera.ip);
    assert.equal(fake.actions.filter(action => action.new?.[0] === 'CyElement.Camera').length, 1);
    assert.ok(fake.opened >= 2); assert.equal((await f.oldRepository.read(f.signal)).plan.cameras[0]!.elementKey, result.elementKey);
    assert.equal((await f.oldRepository.read(f.signal)).plan.cameras[0]!.needsInitialization, false);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a camera with no address is created and verified, and an address that is not one is refused', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), camera: RecordValue = { id: 'virtual-camera', device: plan.devices[0]!.id, number: '1', name: 'Virtual 1', model: 'Venice-IP', ip: '', port: '', login: '', password: '', lens: 'None', lensPort: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const result = await operations.run({ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip'] }, f.signal);
    assert.equal(result.verified, true); assert.ok(result.elementKey);
    assert.equal(String(fake.config.Camera[result.elementKey].IP ?? ''), '');
    assert.equal(fake.config.Camera[result.elementKey].Name, 'Virtual 1');
    // An address it had is taken off when the cell is emptied.
    await operations.run({ kind: 'camera', item: { ...camera, elementKey: result.elementKey, ip: '10.20.100.101' }, fields: ['ip'] }, f.signal);
    assert.equal(fake.config.Camera[result.elementKey].IP, '10.20.100.101');
    const cleared = await operations.run({ kind: 'camera', item: { ...camera, elementKey: result.elementKey, ip: '' }, fields: ['ip'] }, f.signal);
    assert.equal(cleared.verified, true); assert.equal(fake.config.Camera[result.elementKey].IP, '');
    const actions = fake.actions.length;
    await assert.rejects(operations.run({ kind: 'camera', item: { ...camera, elementKey: result.elementKey, ip: '10.20.300' }, fields: ['ip'] }, f.signal), /valid camera IP/);
    assert.equal(fake.actions.length, actions);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a new camera with lens None sends nothing about the lens, whatever lens list the controller has', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  // Some controllers list no blank lens and give a new camera a lens of their own.
  fake.lensChoices = fake.lensChoices.filter(([, id]) => id !== '');
  const apply = (fake as any).apply.bind(fake);
  (fake as any).apply = (request: RecordValue) => {
    const result = apply(request);
    if (request?.new?.[0] === 'CyElement.Camera') fake.config.Camera[result[1]].LensModel = 'B4 Generic';
    return result;
  };
  try {
    const plan = planFor(fake), camera: RecordValue = { id: 'no-lens-camera', device: plan.devices[0]!.id, number: '1', name: 'Burano', model: 'Venice-IP', ip: '10.20.100.101', port: '80', login: 'admin', password: 'password', lens: 'None', lensPort: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    // A new row marks its lens cells as changed, so they arrive with the send.
    const result = await operations.run({ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip', 'lens', 'lensPort'] }, f.signal);
    assert.equal(result.verified, true);
    assert.deepEqual(fake.options.filter(field => field === 'LensModel' || field === 'LensInterface'), []);
    assert.equal(fake.actions.some(action => JSON.stringify(action).includes('lens-')), false);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('one send sets a new lens and its connection, even on a controller that drops the first connection', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  // As a RIO did on Nov 17, 2026: a connection made just after a lens change is gone a moment later.
  let dropNext = false;
  const apply = (fake as any).apply.bind(fake);
  (fake as any).apply = (request: RecordValue) => {
    const result = apply(request);
    if (request?.update && String(request.update.key).startsWith('lens-') && request.update.changes?.model !== undefined) dropNext = true;
    else if (request?.connect && dropNext) {
      dropNext = false;
      const camera = fake.config.Camera[(fake as any).lenses.get(request.connect[1])];
      setTimeout(() => { camera.LensInterface = {}; fake.broadcast(); }, 0);
    }
    return result;
  };
  try {
    const plan = planFor(fake), camera: RecordValue = { id: 'lens-port-camera', device: plan.devices[0]!.id, number: '1', name: 'Burano', model: 'Venice-IP', ip: '10.20.100.101', port: '80', login: 'admin', password: 'password', lens: 'None', lensPort: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const made = await operations.run({ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip'] }, f.signal);
    const stored = (await f.oldRepository.read(f.signal)).plan.cameras[0]!;
    const result = await operations.run({ kind: 'camera', item: { ...stored, lens: 'B4 Generic', lensPort: 'RIO-1-10 : 1' }, fields: ['lens', 'lensPort'] }, f.signal);
    assert.equal(result.verified, true);
    assert.equal(fake.config.Camera[made.elementKey].LensModel, 'B4 Generic');
    assert.equal(fake.config.Camera[made.elementKey].LensInterface.port, '1');
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a camera whose model the controller lists with no Port is created and verified in one send', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  // A real RIO stores a Burano's port but never lists Port on the camera.
  fake.modelChoices.push(['Sony - Burano', 'Burano']);
  const apply = (fake as any).apply.bind(fake);
  (fake as any).apply = (request: RecordValue) => {
    const result = apply(request);
    for (const row of Object.values(fake.config.Camera) as RecordValue[]) if (row.Model === 'Sony - Burano') delete row.Port;
    return result;
  };
  try {
    const plan = planFor(fake), camera: RecordValue = { id: 'burano-camera', device: plan.devices[0]!.id, number: '3', name: 'BUR 25-1000 - 3', model: 'Burano', ip: '10.20.100.103', port: '80', login: 'admin', password: 'ABCD1234', lens: 'None', lensPort: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const reply = await operations.run({ items: [{ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip'] }] }, f.signal);
    assert.equal(reply.results[0].error, undefined);
    assert.equal(reply.results[0].verified, true);
    const made = fake.config.Camera[reply.results[0].elementKey];
    assert.equal(made.Model, 'Sony - Burano'); assert.equal(made.IP, '10.20.100.103'); assert.equal('Port' in made, false);
    assert.equal((await f.oldRepository.read(f.signal)).plan.cameras[0]!.needsInitialization, false);
  } finally { await f.instance.dispose(); await fake.close(); }
});

// On a real RIO (10.192.33.156, Nov 17, 2026) a Burano made in Cyanview's page had endpoint port 22 and was
// online; one made by Hubble had port "" because the blank Port cell was sent, and the RIO never built its
// camera control. A blank Port now leaves the port the controller gave the model.
test('a blank Port keeps the port the controller gave the model, and a typed one is sent', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  fake.modelChoices.push(['Sony - Burano', 'SonyBurano']);
  const endpointPort = new Map<string, string>();
  const endpoints = (fake as any).endpoints as Map<string, string>;
  const apply = (fake as any).apply.bind(fake);
  (fake as any).apply = (request: RecordValue) => {
    const update = request.update;
    const result = apply(request);
    if (update?.changes?.model === 'SonyBurano') endpointPort.set(update.key, '22');
    if (update && endpoints.has(update.key) && update.changes.port !== undefined) endpointPort.set(endpoints.get(update.key)!, update.changes.port);
    // A RIO never lists a Burano's port on the camera.
    for (const row of Object.values(fake.config.Camera) as RecordValue[]) if (row.Model === 'Sony - Burano') delete row.Port;
    return result;
  };
  // The element list reports each camera's endpoint and its port, as a RIO's does.
  fake.endpointElements = () => [...endpointPort].flatMap(([camera, port]) => [
    { key: 'ctrl-' + camera, module: 'CyElement.CamCtrl', parents: ['endpoint-of-' + camera, camera], properties: {} },
    { key: 'endpoint-of-' + camera, module: 'CyElement.IpEndpoint', parents: [], properties: { port } },
  ]);
  try {
    const plan = planFor(fake), device = plan.devices[0]!.id;
    const blank: RecordValue = { id: 'burano-blank-port', device, number: '1', name: 'BUR 25-1000 - 1', model: 'Burano', ip: '10.20.100.105', port: '', login: 'admin', password: 'ABCD1234', lens: 'None', lensPort: 'None', isNew: true };
    const typed: RecordValue = { ...blank, id: 'burano-typed-port', number: '2', name: 'BUR 25-1000 - 2', port: '2222' };
    // A row added with Number of cameras carries 80 as a placeholder that nobody typed.
    const counted: RecordValue = { ...blank, id: 'burano-counted', number: '3', name: 'BUR 25-1000 - 3', port: '80' };
    plan.cameras.push(blank, typed, counted); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const typedFields = ['number', 'name', 'model', 'ip', 'port', 'login', 'password'];
    const reply = await operations.run({ items: [
      { kind: 'camera', item: blank, fields: typedFields },
      { kind: 'camera', item: typed, fields: typedFields },
      { kind: 'camera', item: counted, fields: ['number', 'name', 'model', 'ip'] },
    ] }, f.signal);
    assert.deepEqual(reply.results.map((result: RecordValue) => result.error), [undefined, undefined, undefined]);
    const [first, second, third] = reply.results.map((result: RecordValue) => String(result.elementKey));
    assert.equal(endpointPort.get(first!), '22', 'the blank Port left the model\'s port');
    assert.equal(endpointPort.get(second!), '2222');
    assert.equal(endpointPort.get(third!), '22', 'a placeholder port nobody typed isn\'t sent');
    // Each new camera's row is told the port the RIO loaded.
    assert.deepEqual(reply.results.map((result: RecordValue) => result.port), ['22', '2222', '22']);
    assert.equal(fake.actions.some(action => action.update?.changes?.port === ''), false, 'no empty port is ever sent');
    // Editing the row later with Port still blank leaves the port alone too.
    await operations.run({ kind: 'camera', item: { ...blank, elementKey: first, isNew: false, name: 'Renamed' }, fields: ['name', 'port'] }, f.signal);
    assert.equal(endpointPort.get(first!), '22');
  } finally { await f.instance.dispose(); await fake.close(); }
});

// The element list a real RIO (10.192.33.156) reported on Nov 17, 2026: Hubble's Burano with its port emptied,
// and the one made in Cyanview's page with port 22.
test('each camera\'s port is read from its network endpoint', () => {
  const ports = endpointPorts([
    { key: 'zp3b7u', module: 'CyElement.CamCtrl', parents: ['1r9uvra', 'h8618e'], build: false, properties: { auto_camera: '0' } },
    { key: '1r9uvra', module: 'CyElement.IpEndpoint', parents: [], build: false, properties: { ip: '10.20.100.105', login: 'admin', password: 'ABCD1234', port: '' } },
    { key: '71cdnp', module: 'CyElement.CamCtrl', parents: ['xu6ia9', 'ozqifq'], build: true, properties: { auto_camera: '0' } },
    { key: 'xu6ia9', module: 'CyElement.IpEndpoint', parents: [], build: true, properties: { ip: '10.20.100.105', login: 'admin', password: 'ABCD1234', port: '22' } },
    { key: 'h8618e_l', module: 'CyElement.Lens', parents: ['h8618e'], properties: { model: 'sony' } },
  ]);
  assert.deepEqual([...ports], [['h8618e', ''], ['ozqifq', '22']]);
  assert.deepEqual([...endpointPorts(null)], []);
});

test('a camera whose model\'s port the controller doesn\'t list shows the port its endpoint holds', async () => {
  const fake = new FakeController(); await fake.start();
  fake.config.Camera.burano = { Number: '2', Name: 'Burano', Model: 'Sony - Burano', IP: '10.20.100.105', Login: 'admin', Password: 'ABCD1234' };
  fake.config.Camera.venice = { Number: '3', Name: 'Venice', Model: 'Sony - Venice-IP', IP: '10.20.100.106', Port: '80' };
  fake.endpointElements = () => [
    { key: 'ctrl', module: 'CyElement.CamCtrl', parents: ['endpoint', 'burano'], properties: {} },
    { key: 'endpoint', module: 'CyElement.IpEndpoint', parents: [], properties: { ip: '10.20.100.105', port: '22' } },
  ];
  const f = fixture({}, { client: fake.client }), closed = new AbortController();
  const service = new CyanviewService(f.repository, new ChoiceCatalogs(f.context.services!, false), () => undefined, closed.signal, { client: fake.client, neighbors: async () => [], liveConfig: false });
  try {
    const { cameras } = await service.importDevice(fake.config.Product.Serial, '10.192.1.10', f.signal);
    const port = (key: string) => cameras.find((camera: RecordValue) => camera.elementKey === key)?.port;
    assert.equal(port('burano'), '22');
    assert.equal(port('venice'), '80', 'a port the controller lists on the camera stays as listed');
  } finally { service.dispose(); closed.abort(); await f.instance.dispose(); await fake.close(); }
});

test('lens None still takes a lens off a camera that had one', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), camera: RecordValue = { id: 'lens-camera', device: plan.devices[0]!.id, number: '1', name: 'Wide', model: 'Venice-IP', ip: '10.20.100.101', port: '80', login: 'admin', password: 'password', lens: 'B4 Generic', lensPort: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const made = await operations.run({ kind: 'camera', item: camera, fields: ['number', 'name', 'model', 'ip', 'lens'] }, f.signal);
    assert.equal(fake.config.Camera[made.elementKey].LensModel, 'B4 Generic');
    const stored = (await f.oldRepository.read(f.signal)).plan.cameras[0]!;
    await operations.run({ kind: 'camera', item: { ...stored, lens: 'None' }, fields: ['lens'] }, f.signal);
    assert.equal(fake.config.Camera[made.elementKey].LensModel, '');
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('partial camera failure retains the create receipt and retries the same object', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), camera = { id: 'retry-camera', device: plan.devices[0]!.id, number: '1', name: 'Retry', model: 'Venice-IP', ip: '10.20.100.101', port: '80', login: 'operator', password: 'password', lens: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal);
    const operations = new ConfigurationOperations(f.oldRepository, fake.client); fake.failProperty = 'password';
    await assert.rejects(() => operations.run({ kind: 'camera', item: camera, fields: ['model', 'ip'] }, f.signal), /rejected/);
    const stored = (await f.oldRepository.read(f.signal)).plan.cameras[0]!; assert.ok(stored.elementKey); assert.equal(stored.needsInitialization, true);
    fake.failProperty = ''; await operations.run({ kind: 'camera', item: camera, fields: ['password'] }, f.signal);
    assert.equal(fake.actions.filter(action => action.new).length, 1);
    assert.equal(fake.config.Camera[stored.elementKey].Login, 'operator');
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('one send does one thing at a time on a controller over one socket, and what is asked for meanwhile joins it', async () => {
  const fake = new FakeController(); await fake.start();
  const f = fixture({}, { client: address => new CyanviewClient(address, { socket: fake.socket, timeout: 2000 }) });
  try {
    await f.instance.start();
    const plan = planFor(fake), device = plan.devices[0]!.id;
    plan.cameras = [1, 2, 3].map(number => ({ id: 'batch-camera-' + number, device, number: String(number), name: 'Camera ' + number, model: 'Venice-IP', ip: '10.20.100.' + number, port: '80', login: 'operator', password: 'password', lens: 'None', isNew: true }));
    await f.call('save-plan', { revision: null, plan });
    fake.holdAction = 'new';
    await f.call('send-start', { scope: 'all' });
    await waitFor(() => fake.heldActionReplies.length === 1);
    assert.equal(fake.actions.filter(action => action.new?.[0] === 'CyElement.Camera').length, 1);
    assert.equal(fake.sockets.size, 1, 'One socket for the whole send');
    await f.edit(show => edit.setLan(show, device, '10.20.101.201/16'));
    await f.call('send-start', { scope: 'all' });
    await delay(20);
    assert.equal(fake.actions.filter(action => action.new || action.delete || action.update?.changes.where).length, 1, 'The LAN IP waits for the camera being made');
    fake.releaseActionReplies();
    await waitFor(() => f.sendState().state === 'idle');
    await f.call('keep');
    const { plan: saved } = await f.readShow();
    assert.deepEqual(f.sendState().failed, {});
    assert.equal(saved.cameras.filter(row => row.confirmed?.key && !row.confirmed.partial).length, 3);
    assert.deepEqual(changesOf(saved), []);
    assert.deepEqual(Object.values(fake.config.Camera).map((row: any) => row.Number).sort(), ['1', '2', '3']);
    assert.deepEqual(Object.values(fake.config.IP).map((row: any) => row.IP).sort(), ['10.192.1.10', '10.20.101.201']);
  } finally { fake.releaseActionReplies(); await f.instance.dispose(); await fake.close(); }
});

test('pending LAN additions on one controller go in turn', async () => {
  const fake = new FakeController(); await fake.start();
  const f = fixture({}, { client: address => new CyanviewClient(address, { socket: fake.socket, timeout: 2000 }) });
  try {
    await f.instance.start();
    const plan = planFor(fake), device = plan.devices[0]!.id;
    const added = [1, 2].map(number => ({ id: 'new-address-' + number, device, type: 'LAN', iface: 'LAN1', current: '', planned: `10.20.101.${number}/16`, operation: 'Add' }));
    plan.lans.push(...added); await f.call('save-plan', { revision: null, plan });
    fake.holdAction = 'new';
    await f.call('send-start', { scope: 'all' });
    await waitFor(() => fake.heldActionReplies.length === 1);
    assert.equal(fake.actions.filter(action => action.new?.[0] === 'CyElement.LanIp').length, 1);
    fake.releaseActionReplies();
    await waitFor(() => f.sendState().state === 'idle');
    await f.call('keep');
    const { plan: saved, revision } = await f.readShow();
    assert.deepEqual([f.sendState().failed, changesOf(saved)], [{}, []]);
    assert.deepEqual(Object.values(fake.config.IP).map((row: any) => row.IP).sort(), ['10.192.1.10', '10.20.101.1', '10.20.101.2', '10.20.101.200']);
    assert.equal(revision, (await f.repository.read(f.signal)).revision);
  } finally { fake.releaseActionReplies(); await f.instance.dispose(); await fake.close(); }
});

test('one send takes a controller\'s camera deletions in one request over one socket', async () => {
  const fake = new FakeController(); await fake.start();
  const f = fixture({}, { client: address => new CyanviewClient(address, { socket: fake.socket, timeout: 2000 }) });
  try {
    await f.instance.start();
    fake.config.Camera = { first: { Number: '1', Name: 'First' }, second: { Number: '2', Name: 'Second' }, third: { Number: '3', Name: 'Retained' } };
    const snapshot = fake.snapshot(), plan = { ...planFor(fake), cameras: snapshot.cameras };
    // The RIO is numbered after the camera that stays, so nothing about its own address changes with the others.
    plan.devices[0]!.number = 3;
    await f.call('save-plan', { revision: null, plan });
    await f.edit(show => snapshot.cameras.slice(0, 2).reduce((next, row) => edit.deleteCamera(next, String(row.id)), show));
    const opened = fake.opened, sent = await f.send();
    assert.deepEqual(sent.failed, {});
    assert.equal(fake.opened - opened, 1, 'One socket for the whole send');
    assert.deepEqual(fake.actions, [[{ delete: ['first'] }, { delete: ['second'] }]]);
    assert.deepEqual([Object.keys(fake.config.Camera), sent.plan.removals], [['third'], []]);
    assert.equal(sent.revision, (await f.repository.read(f.signal)).revision);
    assert.deepEqual((await f.repository.read(f.signal)).plan.cameras.map(row => row.elementKey), ['third']);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a camera that is refused does not block the others, and the one that was made for it is gone on with by Retry', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture({}, { client: fake.client });
  try {
    await f.instance.start();
    const plan = planFor(fake), device = plan.devices[0]!.id;
    const failed = { id: 'ip-camera', device, number: '1', name: 'IP camera', model: 'Venice-IP', ip: '10.20.100.1', port: '80', password: 'password', lens: 'None', isNew: true };
    const successful = { id: 'usb-camera', device, number: '2', name: 'USB camera', model: 'Alpha-USB', lens: 'None', isNew: true };
    plan.cameras.push(failed, successful); await f.call('save-plan', { revision: null, plan });
    fake.failProperty = 'password';
    const result = await f.send();
    assert.deepEqual(Object.keys(result.failed), [failed.id]);
    assert.match(result.failed[failed.id]!, /rejected/);
    const made = result.plan.cameras.find(row => row.id === failed.id)!.confirmed!, other = result.plan.cameras.find(row => row.id === successful.id)!.confirmed!;
    assert.ok(made.key); assert.equal(made.partial, true);
    assert.ok(other.key); assert.equal(other.partial, undefined);
    assert.equal(result.revision, (await f.repository.read(f.signal)).revision);
    fake.failProperty = '';
    const retried = await f.send({ cameras: [failed.id] }), now = retried.plan.cameras.find(row => row.id === failed.id)!.confirmed!;
    assert.deepEqual(retried.failed, {}); assert.equal(now.partial, undefined); assert.equal(now.key, made.key);
    assert.equal(fake.config.Camera[made.key].Password, 'password');
    assert.equal(fake.actions.filter(action => action.new).length, 2);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('simultaneous new cameras cannot claim the same number', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture({}, { client: fake.client });
  try {
    await f.instance.start();
    const plan = planFor(fake), device = plan.devices[0]!.id;
    plan.cameras = ['first', 'second'].map(id => ({ id, device, number: '1', name: id, model: 'Alpha-USB', lens: 'None', isNew: true }));
    await f.call('save-plan', { revision: null, plan });
    const result = await f.send();
    assert.equal(result.plan.cameras.filter(row => row.confirmed).length, 1);
    assert.match(Object.values(result.failed)[0]!, /already has a camera 1 \(first\)/);
    assert.equal(Object.keys(result.failed).length, 1);
    assert.equal(fake.actions.filter(action => action.new).length, 1);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('the old repository: draft saves accept concurrent receipts and retain completed identities without hiding another editor', async () => {
  const f = fixture();
  try {
    const plan = emptyPlan(); plan.devices.push({ id: 'controller', base: '10.192.1.10' });
    plan.cameras.push({ id: 'camera', device: 'controller', name: 'Original', isNew: true, needsInitialization: true });
    const initial = await f.oldRepository.write(null, plan, f.signal);
    await f.oldRepository.update(plan => { Object.assign(plan.cameras[0]!, { elementKey: 'created', createState: null, needsInitialization: true }); }, f.signal);
    await f.oldRepository.update(plan => { Object.assign(plan.cameras[0]!, { needsInitialization: false, isNew: false }); }, f.signal);
    const draft = structuredClone(plan); draft.cameras[0]!.name = 'Edited while sending';
    const saved = await f.oldRepository.write(initial.revision, draft, f.signal);
    assert.equal(saved.plan.cameras[0]!.elementKey, 'created');
    assert.equal(saved.plan.cameras[0]!.needsInitialization, false); assert.equal(saved.plan.cameras[0]!.isNew, false);
    assert.equal(saved.plan.cameras[0]!.name, 'Edited while sending');
    await assert.rejects(() => f.oldRepository.write(initial.revision, plan, f.signal), /another editor/);
    const other = fixture({}, {}, f.records);
    try {
      const receipt = await f.oldRepository.update(plan => { plan.cameras[0]!.createState = null; }, f.signal);
      await other.oldRepository.write(receipt.revision, saved.plan, other.signal);
      await assert.rejects(() => f.oldRepository.write(saved.revision, saved.plan, f.signal), /another editor/);
      await f.oldRepository.update(plan => { plan.cameras[0]!.createState = null; }, f.signal);
      await assert.rejects(() => f.oldRepository.write(saved.revision, saved.plan, f.signal), /another editor/);
    } finally { await other.instance.dispose(); }
  } finally { await f.instance.dispose(); }
});

test('a save over another window\'s is refused, its edit survives, and what was confirmed meanwhile is in both', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture({}, { client: fake.client });
  try {
    await f.instance.start();
    const plan = planFor(fake), device = plan.devices[0]!.id;
    plan.cameras.push({ id: 'camera', device, number: '1', name: 'Original', model: 'Alpha-USB', lens: 'None', isNew: true });
    await f.call('save-plan', { revision: null, plan });
    const stale = await f.readShow();
    const sent = await f.send();
    assert.ok(sent.plan.cameras[0]!.confirmed);
    // The window whose plan is from before the send, and then one from before another window's edit.
    await assert.rejects(() => f.call('save-plan', { revision: stale.revision, plan: edit.setSetting(stale.plan, 'camera', 'name', 'Stale') }), /another editor/);
    await f.edit(show => edit.setSetting(show, 'camera', 'name', 'Other window'));
    await assert.rejects(() => f.call('save-plan', { revision: sent.revision, plan: edit.setSetting(sent.plan, 'camera', 'name', 'Stale') }), /another editor/);
    const now = (await f.readShow()).plan.cameras[0]!;
    assert.equal(now.name, 'Other window');
    assert.deepEqual(now.confirmed, sent.plan.cameras[0]!.confirmed);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('deletion waits for the same camera edit and later edits or stale saves cannot restore it', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  const client = (address: string) => new CyanviewClient(address, { socket: fake.socket, timeout: 2000 });
  try {
    fake.config.Camera.first = { Number: '1', Name: 'First', Model: 'Sony - Venice-IP', IP: '10.20.100.1', Port: '80' };
    const plan = { ...planFor(fake), cameras: fake.snapshot().cameras };
    const saved = await f.oldRepository.write(null, plan, f.signal), camera = plan.cameras[0]!;
    const operations = new ConfigurationOperations(f.oldRepository, client);
    fake.holdAction = 'update';
    const editing = operations.run({ kind: 'camera', item: { ...camera, name: 'Active edit' }, fields: ['name'] }, f.signal);
    await waitFor(() => fake.heldActionReplies.length === 1);
    const deleting = operations.run({ kind: 'camera', deleting: true, item: camera }, f.signal);
    const later = operations.run({ kind: 'camera', item: { ...camera, name: 'Too late' }, fields: ['name'] }, f.signal).then(() => null, error => error);
    await delay(20); assert.equal(fake.actions.filter(action => action.delete).length, 0);
    fake.releaseActionReplies();
    assert.equal((await editing).verified, true); assert.equal((await deleting).deleted, true);
    assert.match((await later).message, /camera was deleted/);
    await f.oldRepository.write(saved.revision, plan, f.signal);
    assert.deepEqual((await f.oldRepository.read(f.signal)).plan.cameras, []);
    assert.deepEqual(fake.config.Camera, {});
    assert.equal(fake.actions.filter(action => action.update).length, 1);
    assert.equal(fake.actions.filter(action => action.delete).length, 1);
  } finally { fake.releaseActionReplies(); await f.instance.dispose(); await fake.close(); }
});

test('an uncertain create is never automatically repeated', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), camera = { id: 'uncertain-camera', device: plan.devices[0]!.id, number: '1', name: 'Unknown', model: 'Venice-IP', ip: '10.20.100.101', port: '80', lens: 'None', isNew: true };
    plan.cameras.push(camera); await f.oldRepository.write(null, plan, f.signal); fake.dropCreateReply = true;
    const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    await assert.rejects(() => operations.run({ kind: 'camera', item: camera, fields: ['model'] }, f.signal), /timed out/);
    await assert.rejects(() => operations.run({ kind: 'camera', item: camera, fields: ['model'] }, f.signal), /unknown outcome/);
    assert.equal(fake.actions.filter(action => action.new).length, 1);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('LAN Add preserves the existing address; Replace changes the address the controller has, in place', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), old = plan.lans.find(row => row.elementKey === 'old')!;
    await f.oldRepository.write(null, plan, f.signal); const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const added = await operations.run({ kind: 'lan', item: { ...old, operation: 'Add', planned: '10.20.101.201/16' }, fields: ['planned'] }, f.signal);
    assert.equal(fake.config.IP.old.IP, '10.20.101.200'); assert.equal(fake.config.IP[added.elementKey].IP, '10.20.101.201');
    assert.equal(fake.actions.filter(action => action.delete).length, 0);
    const current = (await f.oldRepository.read(f.signal)).plan;
    const staged = { ...old, id: 'replace-row', operation: 'Replace', planned: '10.20.101.202/16' }; current.lans.push(staged); await f.oldRepository.write((await f.oldRepository.read(f.signal)).revision, current, f.signal);
    fake.actions.length = 0;
    const replaced = await operations.run({ kind: 'lan', item: staged, fields: ['planned'] }, f.signal);
    assert.equal(replaced.verified, true); assert.equal(replaced.elementKey, 'old');
    assert.equal(fake.config.IP.old.IP, '10.20.101.202'); assert.equal(fake.config.IP.protected.IP, '10.192.1.10');
    // Nothing is made and nothing is deleted: the address is written over, then saved.
    assert.deepEqual(fake.actions, [{ update: { key: 'old', changes: { ip: '10.20.101.202' } } }, { update: { key: 'old', changes: { where: 'etc' } } }]);
    assert.equal(Object.keys(fake.config.IP).length, 3);
    assert.equal((await f.oldRepository.read(f.signal)).plan.lans.find(row => row.id === staged.id)!.elementKey, 'old');
  } finally { await f.instance.dispose(); await fake.close(); }
});

// The commands below are the ones Cyanview's own page sent to a RIO WAN on Nov 17, 2026.
test('a WAN goes static with an address, mask and gateway, then back to DHCP, with the commands its own page sends', async () => {
  const fake = new FakeController(); fake.addWan(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), wan = plan.lans.find(row => row.type === 'WAN')!;
    assert.equal(wan.current, 'DHCP'); assert.equal(wan.dhcp, true);
    await f.oldRepository.write(null, plan, f.signal); const operations = new ConfigurationOperations(f.oldRepository, fake.client);

    const staticWan = { ...wan, dhcp: false, planned: '10.20.101.102/16', operation: 'Edit', gateway: '10.20.100.1' };
    const result = await operations.run({ kind: 'lan', item: staticWan, fields: ['dhcp', 'planned', 'gateway'] }, f.signal);
    assert.deepEqual(result, { elementKey: 'wan', verified: true });
    assert.deepEqual(fake.actions, [
      { update: { changes: { dhcp: 'no' }, key: 'wan' } },
      { update: { key: 'wan', changes: { ip: '10.20.101.102' } } },
      { update: { key: 'wan', changes: { mask: '16' } } },
      { update: { key: 'wan', changes: { gateway: '10.20.100.1' } } },
    ], 'DHCP off as the controller offers it, then the address and the mask on their own, then the gateway');
    assert.deepEqual(fake.options, ['DHCP', 'mask', 'Gateway']);
    assert.equal(fake.snapshot().lans.find(row => row.type === 'WAN')!.current, '10.20.101.102/16');

    // Sending the same address again writes nothing; only the DNS that changed goes.
    fake.actions.length = 0;
    await operations.run({ kind: 'lan', item: { ...staticWan, dns1: '10.20.100.2' }, fields: ['planned', 'dns1'] }, f.signal);
    assert.deepEqual(fake.actions, [{ update: { key: 'wan', changes: { dns: '10.20.100.2' } } }]);

    // DHCP on is the controller's own command, which blanks everything else with it.
    fake.actions.length = 0;
    await operations.run({ kind: 'lan', item: { ...staticWan, dhcp: true, planned: 'DHCP', gateway: '', dns1: '' }, fields: ['dhcp', 'planned', 'gateway', 'dns1'] }, f.signal);
    assert.deepEqual(fake.actions, [{ update: { changes: { dhcp: 'yes', dns: '', dns2: '', gateway: '', ip: '', mask: '' }, key: 'wan' } }]);
    assert.deepEqual(fake.config.IP.wan, { ...fake.config.IP.wan, DHCP: true, IP: '', mask: '', Gateway: '', DNS1: '' });
    assert.equal(fake.snapshot().lans.find(row => row.type === 'WAN')!.current, 'DHCP');
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a WAN on Static can be left with no address, cleared the way its own page clears it', async () => {
  const fake = new FakeController(); fake.addWan(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), wan = plan.lans.find(row => row.type === 'WAN')!;
    await f.oldRepository.write(null, plan, f.signal); const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    // From DHCP, which already left everything blank, only DHCP goes off.
    assert.deepEqual(await operations.run({ kind: 'lan', item: { ...wan, dhcp: false, planned: '' }, fields: ['dhcp', 'planned'] }, f.signal), { elementKey: 'wan', verified: true });
    assert.deepEqual(fake.actions, [{ update: { changes: { dhcp: 'no' }, key: 'wan' } }]);
    assert.equal(fake.snapshot().lans.find(row => row.type === 'WAN')!.current, '');
    // From an address, the address empties and the mask goes to "0", as the RIO's page sent them.
    await operations.run({ kind: 'lan', item: { ...wan, dhcp: false, planned: '10.20.101.102/16', gateway: '10.20.100.1' }, fields: ['planned', 'gateway'] }, f.signal);
    fake.actions.length = 0;
    await operations.run({ kind: 'lan', item: { ...wan, dhcp: false, planned: '', gateway: '' }, fields: ['planned', 'gateway'] }, f.signal);
    assert.deepEqual(fake.actions, [
      { update: { key: 'wan', changes: { ip: '' } } },
      { update: { key: 'wan', changes: { mask: '0' } } },
      { update: { key: 'wan', changes: { gateway: '' } } },
    ]);
    assert.deepEqual(fake.config.IP.wan, { ...fake.config.IP.wan, DHCP: false, IP: '', mask: '0', Gateway: '' });
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('a WAN sends nothing for a bad address, or when the controller offers no DHCP command', async () => {
  const fake = new FakeController(); fake.addWan(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake), wan = plan.lans.find(row => row.type === 'WAN')!;
    await f.oldRepository.write(null, plan, f.signal); const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    await assert.rejects(() => operations.run({ kind: 'lan', item: { ...wan, dhcp: false, planned: '10.20.101.102' }, fields: ['dhcp', 'planned'] }, f.signal), /valid address and prefix/);
    (fake as unknown as { option: () => unknown }).option = () => [];
    await assert.rejects(() => operations.run({ kind: 'lan', item: { ...wan, dhcp: false, planned: '10.20.101.102/16' }, fields: ['dhcp', 'planned'] }, f.signal), /doesn’t offer DHCP/);
    assert.equal(fake.actions.length, 0);
    assert.equal(fake.config.IP.wan.DHCP, true);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('protected management addresses and deferred cGate writes cause no control request', async () => {
  const fake = new FakeController(); await fake.start(); const f = fixture();
  try {
    const plan = planFor(fake); await f.oldRepository.write(null, plan, f.signal); const operations = new ConfigurationOperations(f.oldRepository, fake.client);
    const protectedRow = plan.lans.find(row => row.elementKey === 'protected')!;
    await assert.rejects(() => operations.run({ kind: 'lan', item: { ...protectedRow, operation: 'Replace', planned: '10.20.101.201/16' }, fields: ['planned'] }, f.signal), /protected/);
    await assert.rejects(() => operations.run({ kind: 'camera', item: { id: 'cgate', device: plan.devices[0]!.id, number: '1', name: 'cGate', model: 'Venice-IP', ip: '10.20.100.101', lens: 'cmotion cGate' }, fields: ['lens'] }, f.signal), /not available yet/);
    assert.equal(fake.actions.length, 0);
  } finally { await f.instance.dispose(); await fake.close(); }
});

test('discovery respects subnet boundaries and deduplicates aliases without control writes', async () => {
  assert.deepEqual([networkRange('10.20.1.2/30').count, networkRange('10.20.1.2/30').address(0), networkRange('10.20.1.2/30').address(1)], [2, '10.20.1.1', '10.20.1.2']);
  assert.throws(() => networkRange('10.20.0.0/8'), /16/);
  let final: any;
  const checked: string[] = [];
  await new Promise<void>(resolve => { const discovery = new Discovery(async address => ({ id: 'same', serial: 'same', address }), value => { if (value.state === 'complete') { final = value; resolve(); } }, async address => { checked.push(address); return true; },
    { ping: async (range, receive, progress) => { receive(['10.20.1.1', '10.20.1.2', '10.20.1.5']); progress(range.count); } }); discovery.start('10.20.1.0/30','ping'); });
  assert.deepEqual(checked.sort(), ['10.20.1.1', '10.20.1.2']); assert.equal(final.results.length, 1); assert.equal(final.results[0].addresses.length, 2);
});

test('large saved fleets transfer in bounded bridge messages and restore all rows', async () => {
  const f = fixture(); await f.instance.start();
  try {
    const plan = emptyPlan(); plan.devices.push({ id: 'controller', base: '10.192.1.10', serial: 'CY-RIO-1-10' });
    for (let i = 0; i < 512; i++) plan.cameras.push({ id: 'camera-' + i, device: 'controller', name: 'Camera ' + i, password: 'x'.repeat(500), lens: 'None', dirty: ['name'] });
    const text = JSON.stringify(convertPlan(plan)); assert.ok(text.length > 262144);
    const transfer = await f.call('save-begin', { revision: null });
    for (let offset = 0, index = 0; offset < text.length; offset += 60000, index++) {
      const part = { id: transfer.id, index, text: text.slice(offset, offset + 60000) };
      ModuleFrontendValueSchema.parse(part); await f.call('save-part', part);
    }
    await f.call('save-commit', { id: transfer.id });
    await assert.rejects(() => f.call('save-commit', { id: transfer.id }), /expired/);
    const header = await f.call('read-plan'); ModuleFrontendValueSchema.parse(header); assert.ok(header.token); assert.equal(header.plan, null);
    let restored = '';
    for (let offset = 0; offset < header.length; offset += 60000) { const part = await f.call('read-part', { token: header.token, offset }); ModuleFrontendValueSchema.parse(part); restored += part.text; }
    assert.equal(JSON.parse(restored).cameras.length, 512); assert.equal(JSON.parse(restored).cameras[511].settings.password, 'x'.repeat(500));
    await assert.rejects(() => f.call('read-part', { token: header.token, offset: 0 }), /expired/);
  } finally { await f.instance.dispose(); }
});

test('existing lens parameter values are restored without inventing values for unrecognized formats', () => {
  assert.deepEqual(decodeLensParameters('Tilta - Nucleus-M', '7:I:2.8:22,8:Z,9:F'), { irisMotor: '7', irisMin: '2.8', irisMax: '22', zoomMotor: '8', focusMotor: '9', lensParamsEditable: true });
  assert.deepEqual(decodeLensParameters('ARRI - cforce', '2:22:iris:4:right,zoom:3:left,focus:1:right'), { irisMin: '2', irisMax: '22', irisTorque: '4', irisDirection: 'right', zoomTorque: '3', zoomDirection: 'left', focusTorque: '1', focusDirection: 'right', lensParamsEditable: true });
  assert.deepEqual(decodeLensParameters('ARRI - cforce', 'iris:_:_,zoom:4:right'), { lensParamsEditable: false });
  assert.deepEqual(decodeLensParameters('Tilta - Nucleus-M', '7:I'), { irisMotor: '7', irisMin: '1.6', irisMax: '32', lensParamsEditable: true });
  assert.deepEqual(decodeLensParameters('ARRI - cforce', 'zoom:4:right'), { zoomTorque: '4', zoomDirection: 'right', lensParamsEditable: true });
  const emptied = { lens: 'Tilta - Nucleus-M', irisMotor: '', irisMin: '', irisMax: '', zoomMotor: '8' };
  assert.equal(lensParameters(emptied, ['irisMotor', 'irisMin', 'irisMax'], '7:I:2.8:22,8:Z'), '8:Z');
  assert.equal(lensParameters({ ...emptied, zoomMotor: '' }, ['irisMotor', 'zoomMotor'], '7:I:2.8:22,8:Z'), '');
  assert.equal(lensParameters({ ...emptied, irisMotor: '7' }, ['irisMin'], '7:I:2.8:22,8:Z'), '7:I,8:Z');
  assert.equal(lensParameters({ ...emptied, irisMin: '2.8', irisMax: '22' }, ['irisMotor'], '7:I:2.8:22'), '');
  assert.equal(lensParameters({ lens: 'ARRI - cforce', zoomTorque: '', zoomDirection: 'left' }, ['zoomTorque'], 'zoom:4:right,focus:1:left'), 'focus:1:left');
  // A setting nobody filled in holds an axis back. It doesn't remove anything.
  assert.throws(() => lensParameters({ ...emptied, irisMotor: '7' }, ['irisMotor'], ''), /iris limits/);
  assert.equal(lensParameters({ lens: 'ARRI - cforce', zoomTorque: '4', zoomDirection: 'left', irisMin: 'invalid' }, ['zoomTorque'], 'zoom:3:right,focus:1:left'), 'zoom:4:right,focus:1:left');
  assert.equal(lensParameters({ lens: 'Tilta - Nucleus-M', focusMotor: '2' }, ['focusMotor'], '7:I'), '7:I,2:F');
  assert.throws(() => lensParameters({ lens: 'Tilta - Nucleus-M', focusMotor: '7' }, ['focusMotor'], '7:I'), /distinct motor IDs/);
});

test('a Tilta iris is reversed by holding Open above Closed, and an ARRI iris keeps its own direction', () => {
  assert.deepEqual(decodeLensParameters('Tilta - Nucleus-M', '7:I:22:2.8,8:Z'), { irisMotor: '7', irisMin: '22', irisMax: '2.8', zoomMotor: '8', lensParamsEditable: true });
  const tilta = { lens: 'Tilta - Nucleus-M', irisMotor: '7', irisMin: '22', irisMax: '2.8' };
  assert.equal(lensParameters(tilta, ['irisMin', 'irisMax'], '7:I:2.8:22,8:Z'), '7:I:22:2.8,8:Z');
  assert.equal(lensParameters({ ...tilta, irisMin: '2.8', irisMax: '22' }, ['irisMin', 'irisMax'], '7:I:22:2.8'), '7:I:2.8:22');
  // Equal or empty limits are still no range at all.
  assert.throws(() => lensParameters({ ...tilta, irisMax: '22' }, ['irisMin', 'irisMax'], '7:I:2.8:22'), /iris limits/);
  assert.throws(() => lensParameters({ ...tilta, irisMax: '0' }, ['irisMin', 'irisMax'], '7:I:2.8:22'), /iris limits/);
  assert.deepEqual(decodeLensParameters('Tilta - Nucleus-M', '7:I:22:22'), { lensParamsEditable: false });
  // A cforce motor has a direction setting, so its limits stay the right way round.
  assert.deepEqual(decodeLensParameters('ARRI - cforce', '22:2:iris:4:right'), { lensParamsEditable: false });
  assert.throws(() => lensParameters({ lens: 'ARRI - cforce', irisMin: '22', irisMax: '2', irisTorque: '4', irisDirection: 'right' }, ['irisMin', 'irisMax'], '2:22:iris:4:right'), /iris limits/);
});

test('Cyanview announcements accept the observed gateway and RCP formats, including the auxiliary address', () => {
  assert.deepEqual(parseAnnouncement(Buffer.from('gateway cy-gateway-1-40 10.192.1.40. - 0 -'),'10.192.1.40'), {role:'gateway',serialHint:'CY-GATEWAY-1-40',addresses:['10.192.1.40']});
  assert.deepEqual(parseAnnouncement(Buffer.from('rcp RCP-1-50 10.192.2.50 cy-rcp-1-50 8 -'),'10.192.2.50'), {role:'rcp',serialHint:'CY-RCP-1-50',addresses:['10.192.1.50','10.192.2.50']});
  assert.equal(parseAnnouncement(Buffer.from('unrelated 10.192.1.10'),'10.192.1.10'),null);
  assert.equal(parseAnnouncement(Buffer.from('rcp cy-rcp-999-1 10.192.1.10'),'10.192.1.10'),null);
});

test('cached-neighbor discovery excludes unresolved entries left by a subnet sweep',()=>{
  assert.deepEqual(parseNeighbors('? (10.192.0.1) at (incomplete) on en10\n? (10.192.1.40) at 02:00:00:6:ab:be on en10\n10.192.1.50 dev eth0 lladdr 02:00:00:0a:76:ae REACHABLE\n10.192.1.5 dev eth0 FAILED'),['10.192.1.40','10.192.1.50']);
});

test('quick discovery probes announced addresses, finds both devices and never sweeps the subnet', async () => {
  const attempts: string[] = [], updates: any[] = [];
  let ended!: () => void;
  const complete=new Promise<void>(resolve=>{ended=resolve;});
  const discovery=new Discovery(async address=>{attempts.push(address);if(address==='10.192.2.50')throw new Error('Auxiliary address');return {id:address,serial:address,address};},state=>{updates.push(structuredClone(state));if(state.state==='complete')ended();},async()=>{throw new Error('A quick discovery must not scan TCP ports');},{durationMs:30,announcements:async(receive,signal)=>{
    receive(parseAnnouncement(Buffer.from('gateway cy-gateway-1-40 10.192.1.40. - 0 -'),'10.192.1.40')!);
    receive(parseAnnouncement(Buffer.from('rcp RCP-1-50 10.192.2.50 cy-rcp-1-50 8 -'),'10.192.2.50')!);
    receive(parseAnnouncement(Buffer.from('gateway cy-gateway-1-40 10.20.101.200. - 0 -'),'10.20.101.200')!);
    await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
  }});
  discovery.start('10.192.0.0/16','broadcast');await complete;
  assert.deepEqual([...attempts].sort(),['10.192.1.40','10.192.1.50','10.192.2.50'].sort());
  assert.equal(discovery.progress!.results.length,2);assert.equal(discovery.progress!.total,0);
  assert.ok(updates.some(state=>state.state==='scanning'&&state.results.length===2));discovery.dispose();
});

test('manual IP lookups remain in public discovery state after an empty scan and exclude credentials', async () => {
  const fake=new FakeController();await fake.start();
  const f=fixture({}, {client:fake.client,reachable:async()=>false,discovery:{ping:async(range,_receive,progress)=>progress(range.count)}});await f.instance.start();
  try {
    await f.call('scan',{range:'10.20.101.250/32',method:'ping'});
    await f.call('probe',{address:'10.192.1.10'});
    const state:any=f.states.at(-1);assert.equal(state.values.lookupResults.length,1);assert.equal(state.values.lookupResults[0].serial,'CY-RIO-1-10');
    await f.call('refresh');assert.equal((f.states.at(-1) as any).values.lookupResults.length,1);
    assert.equal(fake.actions.length,0);assert.doesNotMatch(JSON.stringify(f.states),/"Password"|"password"|"Camera"/);
  }finally{await f.instance.dispose();await fake.close();}
});

test('a busy broadcast port still discovers known neighbors before reporting the warning',async()=>{
  let final:any;
  await new Promise<void>(resolve=>{
    const discovery=new Discovery(async address=>({id:address,serial:address,address}),state=>{if(state.state==='complete'){final=state;resolve();}},undefined,{
      announcements:async()=>{throw new Error('Broadcast port busy');},
      seeds:async receive=>{await new Promise(done=>setTimeout(done,5));receive(['10.192.1.40','10.192.1.50']);},
    });discovery.start('10.192.0.0/16','broadcast');
  });
  assert.equal(final.results.length,2);assert.equal(final.error,'Broadcast port busy');
});

test('removing a managed device forgets what was read and leaves hardware untouched',async()=>{
  const fake=new FakeController();await fake.start();
  let holdSnapshot=false,blocked!:()=>void,release!:()=>void;
  const waiting=new Promise<void>(resolve=>blocked=resolve),released=new Promise<void>(resolve=>release=resolve);
  const f=fixture({}, {client:address=>{const client=fake.client(address),connect=client.connect.bind(client);client.connect=async signal=>{await connect(signal);if(holdSnapshot){holdSnapshot=false;blocked();await released;}};return client;}});await f.instance.start();
  const waitFor=async(condition:()=>boolean)=>{
    const deadline=Date.now()+1000;
    while(!condition()&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
    assert.ok(condition(),'Timed out waiting for status connection cleanup');
  };
  try{
    const snapshot=await f.call('probe',{address:'10.192.1.10'});
    await f.call('import-device',{id:snapshot.device.id,address:'10.192.1.10'});
    const observation=()=>(f.states.at(-1) as any).values.observations[snapshot.device.id];
    assert.equal(observation().online,true);
    await waitFor(()=>fake.sockets.size===0);
    // An unrelated empty-plan save must not forget the provisional import.
    let saved=await f.call('save-plan',{revision:null,plan:emptyPlan()});
    assert.equal(observation().online,true);
    saved=await f.call('save-plan',{revision:saved.revision,plan:planFor(fake)});
    const hardware=structuredClone(fake.config);
    f.failNextWrite('plan');
    // A rejected save must preserve what was read as well as the managed plan.
    await assert.rejects(()=>f.call('save-plan',{revision:saved.revision,plan:emptyPlan()}),/storage failure/);
    assert.equal(observation().online,true);
    holdSnapshot=true;const refreshing=f.call('refresh');await waiting;
    await f.call('save-plan',{revision:saved.revision,plan:emptyPlan()});
    release();const refreshed=await refreshing;assert.deepEqual(refreshed,{read:[],failed:[]});
    await waitFor(()=>fake.sockets.size===0);
    assert.equal((f.states.at(-1) as any).values.observations[snapshot.device.id],undefined);
    assert.deepEqual(fake.config,hardware);assert.equal(fake.actions.length,0);
    // Removing and re-adding a zero-camera device must not exhaust import tokens.
    for(let count=0;count<18;count++)await f.call('import-device',{id:snapshot.device.id,address:'10.192.1.10'});
  }finally{await f.instance.dispose();await fake.close();}
});

test('a controller\'s edited cameras go over one socket, are confirmed from its own report, and only the changed setting is written',async()=>{
  const fake=new FakeController();await fake.start();
  for(const n of [1,2,3,4,5,6])fake.config.Camera['c'+n]={Number:String(n),Name:'Cam '+n,Model:'Sony - Venice-IP',IP:'10.20.20.'+n,Port:'80'};
  fake.addressable(...Object.keys(fake.config.Camera));
  const f=fixture({}, {client:fake.client});await f.instance.start();
  try{
    const snapshot=fake.snapshot(),plan={...planFor(fake),cameras:snapshot.cameras};
    await f.call('save-plan',{revision:null,plan});
    await f.edit(show=>show.cameras.reduce((next,row,index)=>edit.setSetting(next,row.id,'ip','10.20.21.'+(index+1)),show));
    const opened=fake.opened,asked=f.requests.length;
    fake.pushDelayMs=60;
    const reply=await f.send();
    assert.deepEqual(reply.failed,{});assert.deepEqual(changesOf(reply.plan),[]);
    assert.deepEqual(Object.values(fake.config.Camera).map((row:any)=>row.IP),[1,2,3,4,5,6].map(n=>'10.20.21.'+n));
    assert.equal(fake.opened-opened,1,'One socket for the whole send');
    assert.equal(f.requests.slice(asked).filter(request=>request.method==='write'&&request.id==='plan').length,1,'What was confirmed is saved once, after the send');
    assert.equal(reply.done,6);
    assert.deepEqual(fake.options.filter(field=>field!=='IP'),[],'Only the changed setting is looked up');
    assert.deepEqual(fake.actions.map(action=>Object.keys(action.update.changes)),Array(6).fill(['ip']),'and written');
  }finally{await f.instance.dispose();await fake.close();}
});

test('cameras whose numbers change are sent so one can take the number another just left',async()=>{
  const fake=new FakeController();await fake.start();
  fake.config.Camera={a:{Number:'1',Name:'A',Model:'Sony - Venice-IP',IP:'10.20.20.1',Port:'80'},b:{Number:'2',Name:'B',Model:'Sony - Venice-IP',IP:'10.20.20.2',Port:'80'}};
  const f=fixture({}, {client:fake.client});await f.instance.start();
  try{
    const snapshot=fake.snapshot(),plan={...planFor(fake),cameras:snapshot.cameras};
    await f.call('save-plan',{revision:null,plan});
    fake.pushDelayMs=60;
    const [a,b]=snapshot.cameras.map(row=>String(row.id));
    await f.edit(show=>edit.setNumber(edit.setNumber(show,b!,'3'),a!,'2'));
    const reply=await f.send();
    assert.deepEqual([reply.failed,changesOf(reply.plan)],[{},[]]);
    assert.deepEqual([fake.config.Camera.a.Number,fake.config.Camera.b.Number],['2','3']);
  }finally{await f.instance.dispose();await fake.close();}
});

test('a controller that can\'t be reached is tried once for all its cameras, which wait for it and are not failed',async()=>{
  const fake=new FakeController();await fake.start();
  for(const n of [1,2,3,4])fake.config.Camera['c'+n]={Number:String(n),Name:'Cam '+n,Model:'Sony - Venice-IP',IP:'10.20.20.'+n,Port:'80'};
  const attempts:string[]=[];let offline=false;
  const f=fixture({}, {client:address=>{if(offline){attempts.push(address);throw new Error('Simulated controller is offline');}return fake.client(address);}});await f.instance.start();
  try{
    const snapshot=fake.snapshot(),plan={...planFor(fake),cameras:snapshot.cameras},device=plan.devices[0]!.id;
    await f.call('save-plan',{revision:null,plan});
    await f.edit(show=>show.cameras.reduce((next,row,index)=>edit.setSetting(next,row.id,'ip','10.20.22.'+(index+1)),show));
    offline=true;
    const reply=await f.send();
    assert.equal(reply.state,'waiting');assert.deepEqual(reply.failed,{});
    assert.deepEqual(Object.values(reply.cameras).map(row=>row.waits),Array(4).fill(device));
    assert.equal(changesOf(reply.plan).length,4,'All of it is still not sent');
    assert.deepEqual(attempts,['10.192.1.10','10.20.101.200'],'Each address it has, once');
    assert.equal(fake.actions.length,0);
  }finally{await f.instance.dispose();await fake.close();}
});

test('a Cyanview serial gives its base address',()=>{
  assert.equal(baseFromSerial('CY-RCP-1-20'),'10.192.1.20');
  assert.equal(baseFromSerial('cy-gateway-12-200'),'10.192.12.200');
  for(const serial of ['CY-RCP-1','CY-RCP-300-1','RCP-1-20','CY-RCP-a-b',''])assert.equal(baseFromSerial(serial),'',serial);
});

test('a send of many deletes uses one socket per controller and one plan save',async()=>{
  const fake=new FakeController();await fake.start();
  for(const n of [1,2,3,4,5,6])fake.config.Camera['c'+n]={Number:String(n),Name:'Cam '+n,Model:'Sony - Venice-IP'};
  const f=fixture({}, {client:fake.client});await f.instance.start();
  try{
    const snapshot=fake.snapshot(),plan={...planFor(fake),cameras:snapshot.cameras};
    await f.call('save-plan',{revision:null,plan});
    await f.edit(show=>show.cameras.reduce((next,row)=>edit.deleteCamera(next,row.id),show));
    const opened=fake.opened,asked=f.requests.length;
    const reply=await f.send();
    assert.deepEqual(reply.failed,{});
    assert.equal(fake.opened-opened,1,'One socket for the whole send');
    assert.equal(f.requests.slice(asked).filter(request=>request.method==='write'&&request.id==='plan').length,1);
    assert.deepEqual(Object.keys(fake.config.Camera),[]);
    assert.deepEqual([reply.plan.cameras,reply.plan.removals],[[],[]]);
  }finally{await f.instance.dispose();await fake.close();}
});

test('Refresh all reads a controller reached on a LAN address over its base address',async()=>{
  const fake=new FakeController();await fake.start();const hosts:string[]=[];
  const socket:typeof fake.socket=(url,options)=>{hosts.push(new URL(url).hostname);return fake.socket(url,options);};
  const f=fixture({}, {client:address=>new CyanviewClient(address,{socket,timeout:250})});await f.instance.start();
  try{
    const plan=planFor(fake),base=plan.devices[0]!.base,id=plan.devices[0]!.id;
    // The address an older Hubble last reached it at, and one typed as its Hubble IP.
    for(const typed of ['','10.20.101.250']){
      plan.devices[0]!.address='10.20.101.250';
      await f.call('save-plan',{revision:(await f.readShow()).revision,plan});
      if(typed)await f.edit(show=>edit.setAddresses(show,id,typed,''));
      hosts.length=0;
      const reply=await f.call('refresh');
      assert.deepEqual(reply,{read:[id],failed:[]});
      assert.ok(hosts.includes(base));
      assert.ok(!hosts.includes('10.20.101.250'),'The shared LAN address is not touched once the base answers');
    }
  }finally{await f.instance.dispose();await fake.close();}
});

test('a slow full read over the base address still leaves a shared LAN address alone',async()=>{
  const fake=new FakeController();await fake.start();const hosts:string[]=[];
  fake.config.Camera.a={Number:'1',Name:'Cam',Model:'Sony - Venice-IP'};
  const socket:typeof fake.socket=(url,options)=>{hosts.push(new URL(url).hostname);return fake.socket(url,options);};
  const f=fixture({}, {client:address=>{const client=new CyanviewClient(address,{socket,timeout:250});client.option=async()=>{await delay(3300);throw new Error('Slow controller');};return client;}});await f.instance.start();
  try{
    const plan=planFor(fake),base=plan.devices[0]!.base,id=plan.devices[0]!.id;
    await f.call('save-plan',{revision:null,plan});
    await f.edit(show=>edit.setAddresses(show,id,'10.20.101.250',''));
    hosts.length=0;
    const reply=await f.call('refresh');
    assert.deepEqual(reply,{read:[id],failed:[]});
    assert.ok(hosts.includes(base));
    assert.ok(!hosts.includes('10.20.101.250'),'The shared LAN address is left alone');
  }finally{await f.instance.dispose();await fake.close();}
});

test('Refresh all reads each controller once for outside changes, and leaves status to MQTT',async()=>{
  const fake=new FakeController();await fake.start();const urls:string[]=[];
  const socket:typeof fake.socket=(url,options)=>{urls.push(new URL(url).pathname);return fake.socket(url,options);};
  fake.config.Camera.a={Number:'1',Name:'Before',Model:'Sony - Venice-IP'};
  const f=fixture({}, {client:address=>new CyanviewClient(address,{socket,timeout:250})});await f.instance.start();
  try{
    const snapshot=fake.snapshot(),plan={...planFor(fake),cameras:snapshot.cameras},id=plan.devices[0]!.id,camera=String(snapshot.cameras[0]!.id);
    await f.call('save-plan',{revision:null,plan});
    const before=await f.readShow();
    // Someone changes the camera without going through this module.
    fake.config.Camera.a.Name='Changed outside';
    const reply=await f.call('refresh');
    assert.deepEqual(reply,{read:[id],failed:[]});
    const observed=()=>(f.states.at(-1) as any).values.observed?.cameras[camera];
    await waitFor(()=>observed()?.kind==='differs');
    assert.deepEqual(observed().values,{name:'Changed outside'});
    assert.deepEqual(await f.readShow(),before,'The sheet stays as it was');
    assert.ok(urls.length>0&&!urls.includes('/ws/dynstatus'),'Status comes over MQTT');
    await delay(50);
    assert.equal(fake.sockets.size,0,'Nothing stays open');
    assert.deepEqual(Object.keys((f.states.at(-1) as any).values.cameraControl.controllers),[id]);
    await fake.close();
    assert.deepEqual((await f.call('refresh')).failed,[id],'A controller that can’t be read is named');
    assert.equal(fake.actions.length,0);
  }finally{await f.instance.dispose();await fake.close();}
});

test('a Gateway gets an MQTT connection like an RCP, and Refresh all only reads its settings',async()=>{
  const fake=new FakeController();await fake.start();const urls:string[]=[],sessions:string[]=[];
  fake.config.Product={Serial:'CY-GATEWAY-1-40',Name:'GATEWAY',MaxCam:'unlimited'};
  fake.config.Camera.a={Number:'1',Name:'Wide',Model:'Sony - Venice-IP'};
  const socket:typeof fake.socket=(url,options)=>{urls.push(new URL(url).pathname);return fake.socket(url,options);};
  const f=fixture({}, {client:address=>new CyanviewClient(address,{socket,timeout:250}),control:{session:(definition,changed)=>{sessions.push(definition.serial!);return noEquipment.session!(definition,changed);}}});await f.instance.start();
  try{
    const snapshot=fake.snapshot(),plan={...planFor(fake),cameras:snapshot.cameras},id=plan.devices[0]!.id;
    assert.equal(plan.devices[0]!.kind,'Gateway');
    await f.call('save-plan',{revision:null,plan});
    assert.deepEqual(sessions,['CY-GATEWAY-1-40'],'Watched from the save, with nothing pressed');
    assert.deepEqual(Object.keys((f.states.at(-1) as any).values.cameraControl.controllers),[id]);
    const reply=await f.call('refresh');
    assert.deepEqual(reply.failed,[]);
    assert.equal((f.states.at(-1) as any).values.observations[id].online,true);
    assert.equal((f.states.at(-1) as any).values.observations[id].cameras,undefined,'Camera status comes over MQTT');
    assert.ok(urls.length>0&&!urls.includes('/ws/dynstatus'));
    await delay(50);
    assert.equal(fake.sockets.size,0,'Nothing stays open');
    assert.equal(fake.actions.length,0);
  }finally{await f.instance.dispose();await fake.close();}
});
