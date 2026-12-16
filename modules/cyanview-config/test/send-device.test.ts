import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { object, type RecordValue } from '../src/model.js';
import { convertPlan } from '../src/plan/convert.js';
import * as edit from '../src/plan/edits.js';
import type { WanSettings } from '../src/plan/types.js';
import { Lost, readLans, removeElements, removeLan, setLan, setWan } from '../src/send/device.js';
import { Sender } from '../src/send/sender.js';
import type { CyanviewClient } from '../src/transport.js';
import { fixture } from './helpers.js';
import { Show } from './send-rig.js';

// What is written on one controller, setting by setting: the rules found on real RIOs and RCPs, each kept by the sender.
// The simulated RIO's own lens ports are on RIO-1-10, so that is the one used.
const RIO = 'CY-RIO-1-10', RCP = 'CY-RCP-1-20', WAN = 'wan';
const timing = { reportMs: 200, remiMs: 200 }, signal = () => AbortSignal.timeout(5000);
async function show(t: TestContext) { const it = await Show.with([RIO, 'RIO']); t.after(() => it.close()); return it; }
/** Plans camera 1 on the RIO, sends it, and forgets the writes that took. */
async function made(t: TestContext, settings: RecordValue = {}, before?: (it: Show) => void) {
  const it = await show(t);
  before?.(it);
  it.camera(1);
  it.edit(plan => edit.assign(Object.entries(settings).reduce((next, [field, value]) => edit.setSetting(next, 'c1', field, value), plan), 'c1', RIO));
  const state = await it.send();
  assert.deepEqual([state.failed, it.left()], [{}, []]);
  return it;
}
const gearOf = (it: Show) => it.gear.get(RIO)!;
const row = (it: Show, id = 'c1') => object(gearOf(it).config.Camera)[it.plan.cameras.find(camera => camera.id === id)!.confirmed!.key] as RecordValue;
const change = async (it: Show, values: RecordValue, id = 'c1') => { it.writes.length = 0; gearOf(it).options.length = 0; it.edit(plan => Object.entries(values).reduce((next, [field, value]) => edit.setSetting(next, id, field, value), plan)); return it.send(); };
const requests = (it: Show) => it.writes.map(write => write.request);
const updates = (it: Show) => requests(it).map(request => request.update?.changes);
/** Changes what a simulated controller does with a request, after it has done it. */
function after(it: Show, then: (request: RecordValue, result: string[]) => void) {
  const gear = gearOf(it) as unknown as { apply(request: RecordValue): string[] }, apply = gear.apply.bind(gear);
  gear.apply = request => { const result = apply(request); then(request, result); return result; };
}
const cameras = (it: Show) => Object.values(object(gearOf(it).config.Camera)) as RecordValue[];
/** A settings socket to a simulated controller, at one of its addresses. */
async function open(t: TestContext, it: Show, address = '10.192.1.10'): Promise<CyanviewClient> {
  const client = gearOf(it).client(address); await client.connect(signal()); t.after(() => client.close()); return client;
}

// ----- Address, port and sign-in -----
test('a camera with no address is made and confirmed, an address it had is taken off, and one that isn’t one writes nothing', async t => {
  const it = await made(t, { ip: '', login: '', password: '' });
  assert.deepEqual([row(it).Name, String(row(it).IP ?? '')], ['1-VEN', '']);
  assert.deepEqual((await change(it, { ip: '10.20.100.101' })).failed, {});
  assert.equal(row(it).IP, '10.20.100.101');
  assert.deepEqual((await change(it, { ip: '' })).failed, {});
  assert.equal(row(it).IP, '');
  for (const [values, why] of [[{ ip: '10.20.300' }, /needs a valid camera IP/], [{ ip: '', port: '70000' }, /needs a camera port from 1 to 65535/], [{ port: 'http' }, /needs a camera port/]] as const) {
    assert.match((await change(it, values)).failed.c1!, why);
    assert.deepEqual(requests(it), []);
  }
});

test('a number and a name are both needed, and nothing is written without them', async t => {
  const it = await made(t);
  const state = await change(it, { name: '' });
  assert.ok(state.failed.c1, 'A camera with no name isn’t sent');
  assert.deepEqual([requests(it), row(it).Name], [[], '1-VEN']);
});

// On a real RIO (10.192.33.156, Nov 17, 2026) a Burano made in Cyanview's page had endpoint port 22 and was online. One
// made by Hubble had port "", because the blank Port cell was sent, and the RIO never built its camera control.
function buranos(it: Show) {
  const gear = gearOf(it), ports = new Map<string, string>(), endpoints = (gear as unknown as { endpoints: Map<string, string> }).endpoints;
  gear.modelChoices.push(['Sony - Burano', 'SonyBurano']);
  after(it, request => {
    const update = request.update;
    if (update?.changes?.model === 'SonyBurano') ports.set(update.key, '22');
    if (update && endpoints.has(update.key) && update.changes.port !== undefined) ports.set(endpoints.get(update.key)!, update.changes.port);
    // A RIO never lists a Burano's port on the camera.
    for (const camera of cameras(it)) if (camera.Model === 'Sony - Burano') delete camera.Port;
  });
  gear.endpointElements = () => [...ports].flatMap(([camera, port]) => [
    { key: 'ctrl-' + camera, module: 'CyElement.CamCtrl', parents: ['endpoint-of-' + camera, camera], properties: {} },
    { key: 'endpoint-of-' + camera, module: 'CyElement.IpEndpoint', parents: [], properties: { port } },
  ]);
  return (id: string) => ports.get(it.plan.cameras.find(camera => camera.id === id)!.confirmed!.key);
}
test('a blank port keeps the one the controller gave the model, a typed one is sent, and neither has to be listed', async t => {
  let portOf!: ReturnType<typeof buranos>;
  const it = await made(t, { model: 'Burano', port: '' }, rig => { portOf = buranos(rig); });
  assert.equal('Port' in row(it), false);
  assert.deepEqual([portOf('c1'), it.plan.cameras[0]!.confirmed!.values.port], ['22', '22'], 'The port the RIO loaded is the one confirmed');
  it.camera(2);
  it.edit(plan => edit.assign(edit.setSetting(edit.setSetting(plan, 'c2', 'model', 'Burano'), 'c2', 'port', '2222'), 'c2', RIO));
  assert.deepEqual((await it.send()).failed, {});
  assert.equal(portOf('c2'), '2222');
  // Changing something else later with the port still blank leaves the port alone too.
  assert.deepEqual((await change(it, { name: 'Renamed' })).failed, {});
  assert.deepEqual([portOf('c1'), it.left()], ['22', []]);
  assert.equal(it.writes.some(write => write.request.update?.changes.port === ''), false);
});

test('a port nobody typed on a camera that was never sent isn’t taken over from an older plan', () => {
  // A row added with Number of cameras carried 80 as a placeholder, and only what was marked as changed was sent.
  const old = { formatVersion: 1 as const, devices: [], lans: [], uiState: { privateContent: { remiView: { unassigned: [{ id: 'counted', device: '', number: '3', name: 'BUR 3', model: 'Burano', ip: '10.20.100.105', port: '80', isNew: true, dirty: ['number', 'name', 'model', 'ip'] }, { id: 'typed', device: '', number: '4', name: 'BUR 4', model: 'Burano', ip: '10.20.100.106', port: '80', isNew: true, dirty: ['number', 'name', 'model', 'ip', 'port'] }] } } }, cameras: [] };
  assert.deepEqual(convertPlan(old).cameras.map(camera => [camera.id, camera.settings.port ?? '']), [['counted', ''], ['typed', '80']]);
});

test('a new sign-in goes in one write, and a model that replaces the address element gets the address again', async t => {
  const it = await made(t);
  assert.deepEqual((await change(it, { login: 'operator', password: 'new one' })).failed, {});
  assert.deepEqual(updates(it), [{ login: 'operator', password: 'new one' }]);
  // The controller makes a model's address fields afresh, blank.
  assert.deepEqual((await change(it, { model: 'Alpha-IP' })).failed, {});
  assert.deepEqual([row(it).Model, row(it).IP, row(it).Login, row(it).Password], ['Sony - Alpha-IP', '10.20.100.101', 'operator', 'new one']);
});

test('a model the controller doesn’t offer is refused, and the camera made for it is the one Retry goes on with', async t => {
  const it = await show(t);
  it.camera(1); it.edit(plan => edit.assign(edit.setSetting(plan, 'c1', 'model', 'FX99'), 'c1', RIO));
  assert.match((await it.send()).failed.c1!, /RIO 1-10 does not offer FX99/);
  const { key, partial } = it.plan.cameras[0]!.confirmed!;
  assert.equal(partial, true);
  assert.deepEqual((await change(it, { model: 'Venice-IP' })).failed, {});
  assert.deepEqual([it.plan.cameras[0]!.confirmed!.key, it.plan.cameras[0]!.confirmed!.partial, it.on(RIO)], [key, undefined, ['1 1-VEN 10.20.100.101']]);
  assert.equal(requests(it).some(request => request.new), false);
});

// ----- USB -----
test('a USB camera is sent no address or sign-in, stays on the port it has, and one that isn’t plugged in is refused', async t => {
  const it = await made(t, { model: 'Alpha-USB', login: 'admin', password: 'pw' });
  assert.equal(row(it).Model, 'Sony - Alpha-USB');
  assert.equal(updates(it).some(changes => changes && ['ip', 'login', 'password', 'port'].some(field => field in changes) && !('where' in changes)), false);
  assert.deepEqual(gearOf(it).options.filter(field => ['IP', 'Port', 'Login', 'Password'].includes(field)), []);
  assert.equal(updates(it).some(changes => changes && 'content' in changes), false, 'Automatic is what it has');
  // A named port is the controller's own list's.
  const gear = gearOf(it) as unknown as { option(request: string[]): unknown }, option = gear.option.bind(gear), key = it.plan.cameras[0]!.confirmed!.key;
  gear.option = request => request[1] === 'Interface' ? [...option(request) as unknown[], [{ device: 'SN', port: 'ILCE-7M4 1234', status: 'free' }, { update: { key: [...(gearOf(it) as unknown as { endpoints: Map<string, string> }).endpoints].find(([, camera]) => camera === key)![0], changes: { content: 'ILCE-7M4 1234' } } }]] : option(request);
  assert.deepEqual((await change(it, { usb: 'ILCE-7M4 1234' })).failed, {});
  assert.deepEqual([updates(it), row(it).Interface.port], [[{ content: 'ILCE-7M4 1234' }], 'ILCE-7M4 1234']);
  assert.match((await change(it, { usb: 'ILCE-1 9999' })).failed.c1!, /does not have the USB camera ILCE-1 9999/);
  assert.deepEqual(requests(it), []);
  assert.equal(row(it).Interface.port, 'ILCE-7M4 1234');
});

// ----- Lens -----
test('a new camera with lens None sends nothing about the lens, whatever lens the controller gives it', async t => {
  // Some controllers list no blank lens and give a new camera a lens of their own.
  const it = await made(t, { lens: 'None', lensPort: 'None' }, rig => {
    gearOf(rig).lensChoices = gearOf(rig).lensChoices.filter(([, id]) => id !== '');
    after(rig, (request, result) => { if (request.new?.[0] === 'CyElement.Camera') gearOf(rig).config.Camera[result[1]!].LensModel = 'B4 Generic'; });
  });
  assert.equal(requests(it).some(request => JSON.stringify(request).includes('lens-')), false);
});

test('lens None takes a lens off a camera that had one', async t => {
  const it = await made(t, { lens: 'B4 Generic' });
  assert.equal(row(it).LensModel, 'B4 Generic');
  assert.deepEqual((await change(it, { lens: 'None' })).failed, {});
  assert.deepEqual([row(it).LensModel, it.left()], ['', []]);
  assert.match((await change(it, { lens: 'Nobody’s lens' })).failed.c1!, /does not offer the lens Nobody’s lens/);
});

test('a lens and its connection go with a new camera, a value an earlier version saved still sends, and a port there isn’t is refused', async t => {
  const it = await made(t, { lens: 'B4 Generic', lensPort: 'Port 2' });
  assert.deepEqual(row(it).LensInterface, { device: 'RIO-1-10', port: '2', status: 'current' });
  assert.deepEqual((await change(it, { lensPort: 'RIO-1-10 : 1' })).failed, {});
  assert.equal(row(it).LensInterface.port, '1');
  assert.match((await change(it, { lensPort: 'Port 3' })).failed.c1!, /does not offer Port 3 for this lens/);
  assert.equal(row(it).LensInterface.port, '1');
  // This one lists no way to disconnect a lens, so the connection stays and isn't said to be gone.
  assert.match((await change(it, { lensPort: 'None' })).failed.c1!, /does not offer None for this lens/);
  assert.deepEqual([requests(it), row(it).LensInterface.port], [[], '1']);
});

test('a lens given to a camera that had none takes its connection and its motors along', async t => {
  const it = await made(t);
  const state = await change(it, { lens: 'Tilta - Nucleus-M', lensPort: 'Port 1', irisMotor: '7', irisMin: '2.8', irisMax: '22', enabledLensAxes: ['iris'] });
  assert.deepEqual([state.failed, it.left()], [{}, []]);
  assert.equal(row(it).LensModel, 'Tilta - Nucleus-M');
  assert.equal(object(row(it).LensInterface).port, '1', 'Its connection is made');
  assert.equal(row(it).LensParams, '7:I:2.8:22', 'and its motor is set');
});

test('one send sets a new lens and its connection, even on a controller that drops the first connection', async t => {
  const it = await made(t, { lens: 'B4 Generic', lensPort: 'None' });
  // As a RIO did on Nov 17, 2026: a connection made just after a lens change is gone a moment later.
  let drop = false, dropped = 0;
  after(it, request => {
    if (request.update?.changes?.model !== undefined) drop = true;
    else if (request.connect && drop) { drop = false; dropped++; const camera = row(it); setTimeout(() => { camera.LensInterface = {}; gearOf(it).broadcast(); }, 0); }
  });
  const state = await change(it, { lens: 'ARRI - cforce', lensPort: 'Port 1' });
  assert.deepEqual([state.failed, dropped], [{}, 1]);
  assert.deepEqual([row(it).LensModel, row(it).LensInterface.port], ['ARRI - cforce', '1']);
  assert.equal(requests(it).filter(request => request.connect || Array.isArray(request) && request.some(item => item.connect)).length, 2);
});

test('a Tilta lens’s motors go as one setting, and a change to one axis keeps the others the controller has', async t => {
  const it = await made(t, { lens: 'Tilta - Nucleus-M', irisMotor: '7', irisMin: '2.8', irisMax: '22', enabledLensAxes: ['iris'] });
  assert.equal(row(it).LensParams, '7:I:2.8:22');
  // Set on the controller's own page.
  row(it).LensParams = '7:I:2.8:22,8:Z';
  assert.deepEqual((await change(it, { irisMin: '22', irisMax: '2.8' })).failed, {});
  assert.deepEqual([updates(it), row(it).LensParams], [[{ params: '7:I:22:2.8,8:Z' }], '7:I:22:2.8,8:Z']);
  assert.match((await change(it, { irisMax: '22' })).failed.c1!, /valid iris limits/);
  assert.deepEqual(requests(it), [], 'Limits that aren’t a range write nothing');
});

test('a cforce lens’s torque and direction go as one setting, and one the controller writes another way is left alone', async t => {
  const it = await made(t, { lens: 'ARRI - cforce', irisMin: '2', irisMax: '22', irisTorque: '4', irisDirection: 'right', zoomTorque: '3', zoomDirection: 'left', enabledLensAxes: ['iris', 'zoom'] });
  assert.equal(row(it).LensParams, '2:22:iris:4:right,zoom:3:left');
  assert.deepEqual((await change(it, { zoomTorque: '1' })).failed, {});
  assert.equal(row(it).LensParams, '2:22:iris:4:right,zoom:1:left');
  row(it).LensParams = 'iris:_:_,zoom:1:left';
  assert.match((await change(it, { zoomTorque: '2' })).failed.c1!, /advanced lens parameters/);
  assert.deepEqual([requests(it), row(it).LensParams], [[], 'iris:_:_,zoom:1:left']);
});

test('what a cGate lens needs isn’t known yet, so it is refused and nothing is written or said to be confirmed', async t => {
  const it = await made(t);
  const state = await change(it, { lens: 'cmotion cGate', lensIp: '10.20.100.60' });
  assert.ok(state.failed.c1, 'It is refused');
  assert.deepEqual(requests(it), []);
  assert.equal(it.plan.cameras[0]!.confirmed!.values.lensIp, undefined, 'An address that was never written isn’t confirmed');
});

// ----- What was lost or refused -----
test('a create whose answer never came is never repeated: Send finds the camera it made', async t => {
  const it = await show(t);
  it.camera(1); it.edit(plan => edit.setLan(edit.assign(plan, 'c1', RIO), RIO, '10.20.101.101/16')); await it.send({ cameras: [] });
  gearOf(it).dropCreateReply = true;
  it.edit(plan => edit.noLan(plan, RIO));
  // It looks again when the controller is back, and if it can't, Send does.
  const first = await it.send(), last = first.failed.c1 ? await it.send() : first;
  assert.deepEqual([last.failed, it.on(RIO), it.left()], [{}, ['1 1-VEN 10.20.100.101'], []]);
  assert.equal(requests(it).filter(request => request.new?.[0] === 'CyElement.Camera').length, 1);
});

test('a delete whose answer never came is finished, and one the controller refuses stays to be sent', async t => {
  const it = await made(t);
  gearOf(it).dropDeleteReply = true;
  it.edit(plan => edit.deleteCamera(plan, 'c1'));
  assert.deepEqual([(await it.send()).failed, it.on(RIO), it.left().filter(text => text.startsWith('Delete'))], [{}, [], []]);

  it.camera(2); it.edit(plan => edit.assign(plan, 'c2', RIO)); await it.send();
  gearOf(it).refuseCameraDeletes = true;
  it.edit(plan => edit.deleteCamera(plan, 'c2'));
  const refused = await it.send();
  assert.match(Object.values(refused.failed).join(), /did not delete the camera/);
  assert.deepEqual([it.on(RIO), it.left()], [['2 2-VEN 10.20.100.102'], ['Delete camera 2 from RIO 1-10']]);
  gearOf(it).refuseCameraDeletes = false;
  assert.deepEqual([(await it.send()).failed, it.on(RIO), it.left()], [{}, [], []]);
});

test('deleting what has already gone writes nothing', async t => {
  const it = await made(t), client = await open(t, it);
  it.writes.length = 0;
  await removeElements(client, ['never-there', ''], timing, signal());
  assert.deepEqual(requests(it), []);
});

// ----- LAN IPs -----
// Nov 23, 2026: a LAN IP change left RCPs with two LAN1 addresses, the old one and the new one.
test('a LAN IP change is one write on the address the controller has, with its save, and leaves one address', async t => {
  const it = await made(t);
  it.writes.length = 0;
  const key = it.plan.controllers[0]!.confirmed!.lans[0]!.key;
  it.edit(plan => edit.setLan(plan, RIO, '10.20.101.202/24'));
  assert.deepEqual((await it.send()).failed, {});
  assert.deepEqual(requests(it), [{ update: { key, changes: { interface: 'LAN1', mask: '24', ip: '10.20.101.202', where: 'etc' } } }]);
  assert.deepEqual([it.lans(RIO), it.plan.controllers[0]!.confirmed!.lans], [['10.20.101.202/24'], [{ key, address: '10.20.101.202/24', iface: 'LAN1' }]]);
  it.writes.length = 0;
  await it.send();
  assert.deepEqual(requests(it), []);
});

test('another LAN IP is made beside the first, and taken off again by itself', async t => {
  const it = await made(t);
  it.edit(plan => edit.setExtraLans(plan, RIO, [{ id: 'second', address: '192.168.10.40/24' }]));
  assert.deepEqual([(await it.send()).failed, it.lans(RIO)], [{}, ['10.20.101.101/16', '192.168.10.40/24']]);
  const key = it.plan.controllers[0]!.confirmed!.lans.find(lan => lan.address === '192.168.10.40/24')!.key;
  it.writes.length = 0;
  it.edit(plan => edit.setExtraLans(plan, RIO, []));
  assert.deepEqual([(await it.send()).failed, it.lans(RIO), requests(it)], [{}, ['10.20.101.101/16'], [{ delete: [key] }]]);
});

test('a controller’s own addresses can’t be changed or removed, nor the one it is reached through', async t => {
  const it = await made(t), client = await open(t, it);
  gearOf(it).addWan({ DHCP: false, IP: '192.168.1.5', mask: '24' }); gearOf(it).broadcast();
  await client.waitFor(config => !!config.IP?.[WAN], signal());
  it.writes.length = 0;
  const before = structuredClone(gearOf(it).config.IP);
  await assert.rejects(() => removeLan(client, '10.192.1.10/16', timing, signal()), /keeps 10\.192\.1\.10, which is its own address/);
  await assert.rejects(() => removeLan(client, '192.168.1.5/24', timing, signal()), /keeps 192\.168\.1\.5/);
  await assert.rejects(() => setLan(client, '10.20.101.201/16', '10.192.1.10/16', async () => undefined, timing, signal()), /keeps 10\.192\.1\.10/);
  assert.deepEqual(readLans(client.config, client.address).lans.map(lan => lan.address), ['10.20.101.101/16'], 'and neither is listed as one that can be');
  // Its base address doesn't answer from here, so Hubble is on the LAN IP.
  const other = await open(t, it, '10.20.101.101');
  await assert.rejects(() => removeLan(other, '10.20.101.101/16', timing, signal()), /is reached through 10\.20\.101\.101, so it was left in place/);
  assert.deepEqual([requests(it), gearOf(it).config.IP], [[], before]);
});

test('a controller reached only by the LAN IP being changed is found again at the new one', async () => {
  const it = await Show.with([RIO, 'RIO']), gear = gearOf(it);
  gear.config.IP = { protected: { ...gear.config.IP.protected, IP: '10.192.9.9' }, old: { IP: '10.20.101.200', Interface: 'LAN1', Type: 'LAN', mask: '16', ReadOnly: false, NoDelete: false } };
  const f = fixture({}, { client: gear.client, sending: { reportMs: 300, openMs: 300, retryMs: 50 } });
  try {
    await f.instance.start();
    await f.edit(plan => edit.setLan(edit.setAddresses(edit.addController(plan, { id: RIO, kind: 'RIO', serial: RIO, info: { address: '10.20.101.200' } }), RIO, '10.20.101.200', ''), RIO, '10.20.101.202/16'));
    const sent = await f.send();
    assert.deepEqual([gear.config.IP.old.IP, gear.actions.filter(action => action.new || action.delete)], ['10.20.101.202', []]);
    assert.equal(gear.config.IP.old.where, undefined, 'It was saved with the same write');
    assert.deepEqual([sent.failed, sent.state], [{}, 'idle'], 'The send ends');
  } finally { await f.instance.dispose(); await it.close(); }
});

test('a new LAN IP that can’t be finished isn’t left beside the one the next send makes', async t => {
  const it = await made(t);
  it.writes.length = 0;
  gearOf(it).failProperty = 'ip';
  it.edit(plan => edit.setExtraLans(plan, RIO, [{ id: 'second', address: '10.20.101.250/16' }]));
  assert.match((await it.send()).failed[RIO]!, /rejected/);
  assert.equal(it.plan.controllers[0]!.confirmed!.lans.length, 1, 'It isn’t confirmed');
  gearOf(it).failProperty = '';
  assert.deepEqual([(await it.send()).failed, it.lans(RIO), it.left()], [{}, ['10.20.101.101/16', '10.20.101.250/16'], []]);
  assert.equal(Object.values(gearOf(it).config.IP).some(lan => !object(lan).IP), false, 'Nothing half-made is left');
});

test('a LAN IP whose create was never answered is made once', async t => {
  const it = await made(t);
  gearOf(it).dropCreateReply = true;
  it.edit(plan => edit.setExtraLans(plan, RIO, [{ id: 'second', address: '10.20.101.250/16' }]));
  const first = await it.send();
  if (first.failed[RIO]) assert.deepEqual((await it.send()).failed, {});
  assert.deepEqual([it.lans(RIO), it.left()], [['10.20.101.101/16', '10.20.101.250/16'], []]);
  assert.equal(Object.values(gearOf(it).config.IP).some(lan => !object(lan).IP), false);
});

test('a LAN IP taken off on the controller’s own page is made again when the plan has it', async t => {
  const it = await made(t);
  for (const [key, lan] of Object.entries(gearOf(it).config.IP)) if (object(lan).IP === '10.20.101.101') delete gearOf(it).config.IP[key];
  assert.deepEqual([(await it.send()).failed, it.lans(RIO)], [{}, ['10.20.101.101/16']]);
});

test('a LAN IP another controller in the plan has is refused by its name, and neither is changed', async t => {
  const it = await made(t);
  it.add(RCP, 'RCP'); await it.send();
  const taken = it.lans(RCP)[0]!;
  it.writes.length = 0;
  it.edit(plan => edit.setLan(plan, RIO, taken));
  const state = await it.send();
  assert.equal(state.failed[RIO], 'RIO 1-10 can’t have ' + taken.split('/')[0] + ': RCP 1 has it');
  assert.deepEqual([it.lans(RIO), it.lans(RCP), requests(it)], [['10.20.101.101/16'], [taken], []]);
});

// A blank address element as a real RCP reported one on Nov 23, 2026: a WAN by type, with nothing on it.
test('a blank address element is never written to: a LAN IP gets its own, and a WAN goes to the real one', async t => {
  const it = await made(t), gear = gearOf(it), leftover = { DHCP: false, DNS1: '', DNS2: '', Gateway: '', IP: '', Interface: '', Locked: false, NoDelete: false, ReadOnly: false, Type: 'WAN', mask: '' };
  gear.addWan({ DHCP: false });
  gear.config.IP = { leftover: { ...leftover }, ...gear.config.IP };
  it.writes.length = 0;
  it.edit(plan => edit.setWan(edit.setExtraLans(plan, RIO, [{ id: 'second', address: '10.20.101.230/16' }]), RIO, { dhcp: false, address: '192.168.1.5/24', gateway: '', dns1: '', dns2: '' }));
  assert.deepEqual((await it.send()).failed, {});
  assert.deepEqual(gear.config.IP.leftover, leftover);
  assert.equal(gear.config.IP[WAN].IP, '192.168.1.5');
  assert.ok(it.lans(RIO).includes('10.20.101.230/16'));
  assert.equal(requests(it).some(request => request.update?.key === 'leftover'), false);
});

// ----- WAN: the commands Cyanview's own page sent to a RIO WAN on Nov 17, 2026 -----
const fixed: WanSettings = { dhcp: false, address: '10.20.101.102/16', gateway: '10.20.100.1', dns1: '', dns2: '' };
async function wan(t: TestContext) { const it = await made(t); gearOf(it).addWan(); it.writes.length = 0; gearOf(it).options.length = 0; return { it, client: await open(t, it) }; }
test('a WAN goes static with an address, mask and gateway, then back to DHCP, with the commands its own page sends', async t => {
  const { it, client } = await wan(t);
  await setWan(client, fixed, timing, signal());
  assert.deepEqual(requests(it), [
    { update: { changes: { dhcp: 'no' }, key: WAN } },
    { update: { key: WAN, changes: { ip: '10.20.101.102' } } },
    { update: { key: WAN, changes: { mask: '16' } } },
    { update: { key: WAN, changes: { gateway: '10.20.100.1' } } },
  ], 'DHCP off as the controller offers it, then the address and the mask on their own, then the gateway');
  assert.deepEqual(gearOf(it).options, ['DHCP', 'mask', 'Gateway']);
  assert.deepEqual(readLans(client.config, client.address).wan, fixed);
  // DHCP on is the controller's own command, which blanks everything else with it.
  it.writes.length = 0;
  await setWan(client, { dhcp: true, address: '', gateway: '', dns1: '', dns2: '' }, timing, signal());
  assert.deepEqual(requests(it), [{ update: { changes: { dhcp: 'yes', dns: '', dns2: '', gateway: '', ip: '', mask: '' }, key: WAN } }]);
  assert.deepEqual(gearOf(it).config.IP[WAN], { ...gearOf(it).config.IP[WAN], DHCP: true, IP: '', mask: '', Gateway: '', DNS1: '' });
});

test('only the part of a WAN that changed is written', async t => {
  const { it, client } = await wan(t);
  await setWan(client, fixed, timing, signal());
  it.writes.length = 0;
  await setWan(client, { ...fixed, dns1: '10.20.100.2' }, timing, signal());
  assert.deepEqual(requests(it), [{ update: { key: WAN, changes: { dns: '10.20.100.2' } } }]);
});

test('a WAN on Static can be left with no address, cleared the way its own page clears it', async t => {
  const { it, client } = await wan(t);
  await setWan(client, fixed, timing, signal());
  it.writes.length = 0;
  await setWan(client, { ...fixed, address: '', gateway: '' }, timing, signal());
  assert.deepEqual(requests(it), [
    { update: { key: WAN, changes: { ip: '' } } },
    { update: { key: WAN, changes: { mask: '0' } } },
    { update: { key: WAN, changes: { gateway: '' } } },
  ]);
  assert.deepEqual(gearOf(it).config.IP[WAN], { ...gearOf(it).config.IP[WAN], DHCP: false, IP: '', mask: '0', Gateway: '' });
});

test('a WAN is sent nothing at all for an address, gateway or DNS that isn’t one', async t => {
  const { it, client } = await wan(t);
  for (const wrong of [{ address: '10.20.101.102' }, { address: '10.20.300.1/16' }, { gateway: '10.20.100' }, { dns1: 'dns.example' }]) {
    await assert.rejects(() => setWan(client, { ...fixed, ...wrong }, timing, signal()), /valid/i);
    assert.deepEqual(requests(it), [], JSON.stringify(wrong));
  }
  assert.equal(gearOf(it).config.IP[WAN].DHCP, true);
});

test('a WAN is sent nothing when the controller offers no DHCP command, and one that has none says so', async t => {
  const { it, client } = await wan(t);
  (gearOf(it) as unknown as { option: () => unknown }).option = () => [];
  await assert.rejects(() => setWan(client, fixed, timing, signal()), /doesn’t offer DHCP/);
  delete gearOf(it).config.IP[WAN]; gearOf(it).broadcast();
  await client.waitFor(config => !config.IP?.[WAN], signal());
  await assert.rejects(() => setWan(client, fixed, timing, signal()), /has no WAN/);
  assert.deepEqual(requests(it), []);
});

// ----- Reaching the controller -----
async function sender(t: TestContext, it: Show, client: (address: string) => CyanviewClient, down = false) {
  const f = fixture(), published: RecordValue[] = [], sent = new Sender(f.repository, undefined, { client, held: { lend: () => undefined, opened: () => () => undefined, watched: () => true, down: () => down },
    follow: () => undefined, publish: values => { published.push(values); }, log: () => undefined, timing: { reportMs: 300, remiMs: 300, openMs: 300, retryMs: 10_000 } });
  await f.repository.write(null, it.plan, f.signal);
  await sent.start(f.signal);
  t.after(async () => { await sent.dispose(); await f.instance.dispose(); });
  return { sent, state: () => object([...published].reverse().find(values => values.send)!.send) };
}
const reach = async (check: () => boolean, what: string) => { for (let at = 0; at < 400; at++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)); } assert.fail(what); };
test('a RIO the worker knows is off is waited for at once, with no connection tried', async t => {
  const it = await show(t);
  it.camera(1); it.edit(plan => edit.assign(plan, 'c1', RIO));
  let tried = 0;
  const { sent, state } = await sender(t, it, address => { tried++; return gearOf(it).client(address); }, true);
  const began = performance.now();
  await sent.send('all', signal());
  await reach(() => state().state === 'waiting', 'It waits');
  assert.ok(performance.now() - began < 200, 'It waits at once');
  assert.deepEqual([state().cameras.c1.waits, state().failed, tried, requests(it)], [RIO, {}, 0, []]);
});

test('another controller that answers at the address is never written to', async t => {
  const it = await show(t), other = it.add('CY-RIO-9-9', 'RIO', false);
  it.camera(1); it.edit(plan => edit.assign(plan, 'c1', RIO));
  const { sent, state } = await sender(t, it, () => other.client('10.192.9.9'));
  await sent.send('all', signal());
  await reach(() => state().state === 'waiting', 'It waits for its own controller');
  assert.deepEqual([requests(it), state().failed], [[], {}]);
});

test('a controller that goes away in the middle is told apart from one that says no', async t => {
  const it = await made(t), client = await open(t, it);
  gearOf(it).holdAction = 'update';
  const writing = setLan(client, '10.20.101.77/16', '10.20.101.101/16', async () => undefined, timing, signal());
  await reach(() => gearOf(it).heldActionReplies.length === 1, 'The write is under way');
  gearOf(it).setReachable(false);
  await assert.rejects(writing, error => error instanceof Lost || /disconnect|closed/i.test(String(error)));
});
