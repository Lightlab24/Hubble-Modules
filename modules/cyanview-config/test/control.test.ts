import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture, FakeController } from './helpers.js';
import { broker, closeBrokers } from './control-broker.js';
import { RcpSession } from '../src/control/rcp-session.js';
import { RecordingCoordinator } from '../src/control/recording-coordinator.js';
import { feedbackTimeout } from '../src/control/service.js';
import { matrix } from '../src/control/matrix.js';
import * as edit from '../src/plan/edits.js';
import { copyRowId } from '../src/plan/view.js';
import { commands, localCommands } from '../src/control/config.js';
import manifest from '../src/manifest.js';
import { createModuleDocumentClient, moduleMatrixMatches, ModulePromptSchema, parseModuleMatrixValue, resolveModuleMatrixField } from '@hubble/module-sdk';
import { MASTER_RCP, masterDevice, object, validatePlan, type Plan, type RecordValue } from '../src/model.js';

afterEach(closeBrokers);
const eventually = async (predicate: () => boolean, attempts = 200) => {
  for (let i = 0; i < attempts; i++) { if (predicate()) return; await delay(5); }
  assert.ok(predicate(), 'Expected control observation');
};
/** An RCP and a second controller, a RIO with no panel unless a test asks for another kind. */
async function fleet({ second = { Serial: 'CY-RIO-1-20', Name: 'RIO' }, secondPanel = false, cameraSettleMs = undefined as number | undefined, selectHoldMs = undefined as number | undefined, ndConfirmMs = undefined as number | undefined, whiteBalanceConfirmMs = undefined as number | undefined,
  // Hubble refuses to watch the saved plan, so every press reads it first. `networkRows` saves the controllers' network rows too.
  planRecheckMs = undefined as number | undefined, refusePlanWatch = false, networkRows = false, groupRestoreWaitMs = undefined as number | undefined, groupSettleMs = undefined as number | undefined,
  // The host's feature list. Left out, the module runs as on a Hubble that hands it none.
  hostFeatures = undefined as readonly string[] | undefined } = {}) {
  const a = new FakeController(), b = new FakeController();
  a.config.Product = { Serial: 'CY-RCP-1-10', Name: 'RCP' };
  b.config.Product = { ...second };
  b.config.IP.protected.IP = '10.192.1.20'; b.config.IP.old.IP = '10.20.101.201';
  for (const fake of [a, b]) fake.config.Camera = {
    a: { Number: '1', Name: 'Wide', Model: 'Sony - Venice-IP' },
    b: { Number: '2', Name: 'Tight', Model: 'Sony - Venice-IP' },
  };
  await Promise.all([a.start(), b.start()]);
  const networks = [await broker(), await broker()];
  networks[1]!.controls.panel = secondPanel;
  const addresses = new Map([['10.192.1.10', a], ['10.192.1.20', b], ['10.20.101.200', a]]);
  // Each entry slows or fails one configuration read, so tests can finish a press's check out of order.
  const verifyDelays: (number | Error)[] = [];
  // Holds one controller's broker as not ready yet, which is what a press waits on now.
  const stall = (index: number, ms: number) => {
    const serial = [a, b][index]!.config.Product.Serial, until = Date.now() + ms;
    for (const session of sessions.filter(item => item.definition.serial === serial)) {
      const snapshot = session.snapshot.bind(session);
      session.snapshot = () => Date.now() < until ? { ...snapshot(), phase: 'checking' as const } : snapshot();
    }
  };
  const sessions: RcpSession[] = [];
  const options: Parameters<typeof fixture>[1] = {
    client: address => {
      const fake = addresses.get(address); if (!fake) throw new Error('Simulated controller offline');
      const client = fake.client(address), wait = verifyDelays.shift();
      if (wait instanceof Error) throw wait;
      if (wait) { const connect = client.connect.bind(client); client.connect = async signal => { await delay(wait); return connect(signal); }; }
      return client;
    },
    control: { cameraSettleMs, ...(planRecheckMs === undefined ? {} : { planRecheckMs }), ...(selectHoldMs === undefined ? {} : { selectHoldMs }), ...(ndConfirmMs === undefined ? {} : { ndConfirmMs }), ...(whiteBalanceConfirmMs === undefined ? {} : { whiteBalanceConfirmMs }), ...(groupRestoreWaitMs === undefined ? {} : { groupRestoreWaitMs }), ...(groupSettleMs === undefined ? {} : { groupSettleMs }), session: (definition, changed) => {
      const network = networks[definition.serial === a.config.Product.Serial ? 0 : 1]!;
      const session = new RcpSession({ ...definition, requestTimeoutMs: 350 }, changed, true,
        () => createConnection({ host: '127.0.0.1', port: network.port }));
      sessions.push(session); return session;
    } },
  };
  const f = fixture({}, options, undefined, hostFeatures);
  if (refusePlanWatch) f.refusePlanWatches(Number.MAX_SAFE_INTEGER);
  await f.instance.start();
  const snapshots = [a.snapshot(), b.snapshot('10.192.1.20')];
  let plan: Plan = { formatVersion: 1 as const, devices: snapshots.map(snapshot => ({ ...snapshot.device, name: 'Same label' })),
    cameras: snapshots.flatMap(snapshot => snapshot.cameras), lans: networkRows ? snapshots.flatMap(snapshot => snapshot.lans) : [], uiState: null };
  await f.call('save-plan', { revision: null, plan });
  const ids = plan.devices.map(device => device.id);
  const run = (command: string, controller = 0, cameraNumber?: number, signal?: AbortSignal, gesture: 'press' | 'long-press-2s' = 'press') => f.instance.execute(command,
    { controllerId: ids[controller]!, ...(cameraNumber === undefined ? {} : { cameraNumber }) }, { ...f.execution(), gesture, ...(signal ? { signal } : {}) });
  /** The 2-second hold Hubble sends a Record camera key on top of its press. */
  const hold = (command: string, controller = 0, cameraNumber?: number) => run(command, controller, cameraNumber, undefined, 'long-press-2s');
  const state = async () => f.call('camera-control-state');
  const save = async () => { const current = await f.repository.read(f.signal); await f.call('save-plan', { revision: current.revision, plan }); };
  return { f, a, b, networks, sessions, plan, ids, run, hold, state, save, verifyDelays, stall, options,
    async close() { await f.instance.dispose(); await Promise.all([a.close(), b.close()]); },
  };
}

test('new Matrix descriptor requires a named controller and declares camera series and portable selection', () => {
  assert.equal(matrix.fields.find(field => field.id === 'module.controllerId')!.required, true);
  assert.equal(matrix.fields.find(field => field.id === 'module.cameraNumber')!.fill, 'series');
  assert.equal(matrix.fields.find(field => field.id === 'module.controllerId')!.fill, 'copy');
  assert.equal(parseModuleMatrixValue(matrix.fields.find(field => field.id === 'module.controllerId')!, 'CY-RCP-1-10'), 'CY-RCP-1-10');
  // Typing = in Cyanview Controller makes a formula, as it does in Camera, so many rows can follow one cell.
  assert.equal(matrix.fields.find(field => field.id === 'module.controllerId')!.formula, true);
  assert.equal(matrix.fields.find(field => field.id === 'module.cameraNumber')!.formula, true);
  assert.ok(manifest.documents?.some(document => document.id === 'camera-control'));
  assert.equal(manifest.actions.some(action => 'legacy' in action && action.legacy), false);
});

test('a row with no action is empty rather than incomplete, and only actions that reach equipment need a controller', () => {
  const field = (id: string) => matrix.fields.find(row => row.id === id)!;
  assert.equal(field('actionType').default, '');
  assert.equal(field('actionType').required, false);
  assert.equal(parseModuleMatrixValue(field('actionType'), ''), '');
  assert.equal(moduleMatrixMatches(matrix.inactiveWhen!, { actionType: '' }), true);
  const controller = field('module.controllerId');
  assert.equal(moduleMatrixMatches(controller.enabledWhen!, { actionType: '' }), false, 'Nothing is missing on an empty row');
  for (const [command] of commands) {
    assert.equal(moduleMatrixMatches(matrix.inactiveWhen!, { actionType: command }), false);
    assert.equal(moduleMatrixMatches(controller.enabledWhen!, { actionType: command }), true, `${command} can name a controller`);
    assert.equal(resolveModuleMatrixField(controller, { actionType: command }).required, !localCommands.includes(command), `${command} requiredness`);
    assert.equal(parseModuleMatrixValue(field('actionType'), command), command, 'Saved actions stay valid');
  }
  for (const action of manifest.actions.filter(item => commands.some(([command]) => command === item.id)))
    assert.equal(action.fields.find(item => item.id === 'controllerId')!.required, !localCommands.includes(action.id), `${action.id} in Advanced`);
});

test('named choices are offline, distinguish duplicate names, filter camera numbers, and survive rename/address changes', async () => {
  const s = await fleet();
  try {
    const query = (provider: string, draft = {}) => s.f.instance.discoverChoices!({ version: 2, provider, draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal });
    // Master RCP is first in the list, then each controller.
    const controllers = { choices: (await query('control-controllers')).choices.slice(1) };
    // Both are named Same label, so each is listed by its serial. The RIO is also RIO 1, after the camera on it.
    assert.deepEqual(controllers.choices.map(choice => choice.id), ['RIO 1', s.ids[0], s.ids[1]]);
    assert.equal(new Set(controllers.choices.map(choice => choice.label)).size, 3);
    assert.equal((await query('control-controllers', { actionType: 'select-camera' })).choices.length, 2);
    const cameras = await query('control-cameras', { 'module.controllerId': s.ids[1]! });
    assert.deepEqual(cameras.choices.map(choice => choice.values?.['module.cameraNumber']), [1, 2]);
    assert.equal(s.a.actions.length, 0);
    s.plan.devices[0]!.name = 'Stage left'; s.plan.devices[0]!.address = '10.20.101.200'; await s.save();
    assert.match((await query('control-controllers')).choices[1]!.label, /Stage left/);
    const routeResult = await s.run('select-camera', 0, 1);
    assert.equal(routeResult.status, 'success', JSON.stringify(routeResult));
    // MQTT stays on the controller's own base address. The address it is reached by is only the way back.
    const first = s.sessions.filter(item => item.definition.serial === 'CY-RCP-1-10');
    assert.equal(first.length, 1, 'A changed way in doesn’t drop the MQTT connection');
    assert.equal(first[0]!.definition.host, '10.192.1.10');
    assert.equal(first[0]!.definition.fallbackHost, '10.20.101.200');
    assert.deepEqual(s.networks[0]!.commands.map(command => [command.topic, command.value]), [['unit/RCP/rcp/action/set/active_camera_number', '1']]);
    assert.equal(s.networks[1]!.commands.length, 0);
  } finally { await s.close(); }
});

test('a Gateway is in both pick lists, by its name and as a box by its serial', async () => {
  const s = await fleet({ second: { Serial: 'CY-GATEWAY-1-40', Name: 'GATEWAY' }, secondPanel: true });
  try {
    assert.equal(s.plan.devices[1]!.kind, 'Gateway');
    const query = async (provider: string, draft = {}) => (await s.f.instance.discoverChoices!({ version: 2, provider, draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal })).choices;
    // The Gateway as a box is saved by its serial, under the list's Always this box heading (0.8.2).
    const gateway = async (provider: string, draft = {}) => (await query(provider, draft)).find(choice => choice.id === s.ids[1]!);
    for (const [provider, draft] of [['control-controllers', {}], ['control-controllers', { actionType: 'select-camera' }], ['control-rcps', {}]] as const)
      assert.ok(await gateway(provider, draft), `${provider} ${JSON.stringify(draft)} lists the Gateway`);
    assert.deepEqual((await query('control-controllers', { actionType: 'select-camera' })).map(choice => choice.id), [MASTER_RCP, ...s.ids], 'Master RCP, then an RCP and a Gateway, not a RIO');
    s.plan.devices[1]!.name = 'CY-GATEWAY-1-40'; await s.save();
    assert.deepEqual((await query('control-controllers')).filter(choice => choice.label.includes('GATEWAY')), [{ id: 'CY-GATEWAY-1-40', label: 'CY-GATEWAY-1-40', group: 'Always this box' }], 'A name that is still the serial is listed once, as the box');
    s.plan.devices[1]!.name = 'Truck Gateway'; await s.save();
    // By name it reads as its name alone, and as a box it reads its serial with the name it has now in brackets.
    assert.deepEqual((await query('control-controllers')).filter(choice => choice.label.includes('Gateway')), [
      { id: 'Truck Gateway', label: 'Truck Gateway' },
      { id: 'CY-GATEWAY-1-40', label: 'CY-GATEWAY-1-40 (Truck Gateway)', group: 'Always this box' },
    ]);
    const cameras = await query('control-cameras', { 'module.controllerId': s.ids[1]! });
    assert.deepEqual(cameras.map(choice => choice.values?.['module.cameraNumber']), [1, 2]);
    assert.equal(s.b.actions.length, 0);
  } finally { await s.close(); }
});

test('Master RCP is first in the controller lists before one is named, and reads the controller it names once one is', async () => {
  const s = await fleet({ second: { Serial: 'CY-RCP-1-20', Name: 'RCP' }, secondPanel: true });
  try {
    const query = async (provider: string, draft = {}) => (await s.f.instance.discoverChoices!({ version: 2, provider, draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal })).choices;
    // It is offered with no master named, so keys can be set up before the equipment is.
    for (const [provider, draft] of [['control-controllers', {}], ['control-controllers', { actionType: 'select-camera' }], ['control-rcps', {}]] as const)
      assert.deepEqual((await query(provider, draft))[0], { id: MASTER_RCP, label: 'Master RCP · not set' }, `${provider} ${JSON.stringify(draft)}`);
    assert.deepEqual(await query('control-cameras', { 'module.controllerId': MASTER_RCP }), [], 'No master, so no cameras to offer');
    s.plan.devices[1]!.name = 'Truck'; s.plan.cameras = s.plan.cameras.filter(row => row.device !== s.ids[1] || row.number === '2');
    s.plan.master = { id: s.ids[1]!, autoAdd: false }; await s.save();
    assert.equal((await query('control-controllers'))[0]!.label, 'Master RCP · Truck', 'The name alone: the serial is the master’s own business');
    // The Camera list of a key on Master RCP is the master’s cameras.
    assert.deepEqual((await query('control-cameras', { 'module.controllerId': MASTER_RCP })).map(choice => choice.values?.['module.cameraNumber']), [2]);
    // A master that has left the list reads as not set, and nothing is sent anywhere.
    s.plan.master = { id: 'CY-RCP-9-99', autoAdd: false }; await s.save();
    assert.equal((await query('control-controllers'))[0]!.label, 'Master RCP · not set');
    assert.equal(s.networks[0]!.commands.length + s.networks[1]!.commands.length, 0);
  } finally { await s.close(); }
});

test('a key on Master RCP goes to the controller the project names, follows a new one at once, and says so when none is named', async () => {
  const s = await fleet({ second: { Serial: 'CY-RCP-1-20', Name: 'RCP' }, secondPanel: true });
  try {
    const press = () => s.f.instance.execute('select-camera', { controllerId: MASTER_RCP, cameraNumber: 1 }, s.f.execution());
    const sent = (index: number) => s.networks[index]!.commands.map(command => command.value);
    const none = await press();
    assert.equal(none.status, 'failure');
    assert.match(String((none as { message?: string }).message), /Choose a Master RCP on the Cyanview page/);
    assert.deepEqual([sent(0), sent(1)], [[], []], 'With no master named the key sends nothing');
    s.plan.master = { id: s.ids[0]!, autoAdd: false }; await s.save();
    assert.equal((await press()).status, 'success');
    assert.deepEqual([sent(0), sent(1)], [['1'], []]);
    // Naming another master is all it takes: the key itself is untouched.
    s.plan.master = { id: s.ids[1]!, autoAdd: false }; await s.save();
    assert.equal((await press()).status, 'success');
    assert.deepEqual([sent(0), sent(1)], [['1'], ['1']]);
    // A selection key on Master RCP covers the master alone, not every controller as a blank one does.
    await s.f.instance.execute('enable-all-cameras', { controllerId: MASTER_RCP }, s.f.execution());
    const control = object(await s.state());
    const ticked = Object.entries(object(control.enabled)).filter(([, on]) => on).map(([id]) => s.plan.cameras.find(row => row.id === id)?.device);
    assert.ok(ticked.length > 0 && ticked.every(device => device === s.ids[1]), JSON.stringify(control.enabled));
  } finally { await s.close(); }
});

test('a key on Master RCP shows which controller that is, and its feedback follows a new master', async () => {
  const s = await fleet({ second: { Serial: 'CY-RCP-1-20', Name: 'RCP' }, secondPanel: true });
  try {
    s.plan.devices[0]!.name = 'Stage'; s.plan.devices[1]!.name = 'Truck'; await s.save();
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: { actionId: 'key', actionColumnId: 'column-one', values: { enabled: true, actionType: 'select-camera',
      'module.controllerId': MASTER_RCP, 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } } }], { signal: s.f.signal });
    const latest = () => object(s.f.feedback.filter(item => object(object(item).fields).actionId === 'key').at(-1));
    const label = () => object(object(latest().appearance).cells)['module.controllerId']?.label;
    const until = async (what: string, predicate: () => boolean) => { try { await eventually(predicate); } catch { assert.fail(what + ': ' + JSON.stringify(latest())); } };
    await until('before a master is named', () => label() === 'Master RCP · not set');
    s.plan.master = { id: s.ids[0]!, autoAdd: false }; await s.save();
    await until('once Stage is the master', () => label() === 'Master RCP · Stage');
    // The key lights for the camera selected on the master's panel, and that is the master's alone: with another
    // controller named, the same key reads that one instead.
    assert.equal((await s.f.instance.execute('select-camera', { controllerId: MASTER_RCP, cameraNumber: 1 }, s.f.execution())).status, 'success');
    await until('lit after its press on Stage', () => latest().state === 'active');
    s.plan.master = { id: s.ids[1]!, autoAdd: false }; await s.save();
    await until('once Truck is the master', () => label() === 'Master RCP · Truck' && latest().state !== 'active');
  } finally { await s.close(); }
});

test('the saved Master RCP survives a save and a read, an RCP or Gateway can be it, and a broken one is refused', async () => {
  const s = await fleet({ second: { Serial: 'CY-RIO-1-20', Name: 'RIO' } });
  try {
    assert.equal((await s.f.repository.read(s.f.signal)).plan.master, undefined, 'A setup saved before Master RCP has none');
    s.plan.master = { id: s.ids[0]!, autoAdd: true }; await s.save();
    const saved = (await s.f.repository.read(s.f.signal)).plan;
    assert.deepEqual(saved.master, { id: s.ids[0], autoAdd: true });
    assert.equal(masterDevice(saved)?.id, s.ids[0]);
    // A RIO has no panel to select a camera on, so one named as the master reads as not set.
    assert.equal(masterDevice({ ...saved, master: { id: s.ids[1]!, autoAdd: false } }), undefined);
    assert.equal(masterDevice({ ...saved, master: { id: '', autoAdd: false } }), undefined);
    assert.deepEqual(validatePlan({ ...saved, master: { id: 'CY-RCP-1-10' } }).master, { id: 'CY-RCP-1-10', autoAdd: false });
    for (const master of [{ id: 7 }, { id: 'has spaces' }, { id: 'CY-RCP-1-10', autoAdd: 'yes' }]) assert.throws(() => validatePlan({ ...saved, master }), /Invalid Master RCP/);
  } finally { await s.close(); }
});

test('a key set up on a blank device goes to the controller that took it over, and Master RCP follows a blank master the same way', async () => {
  const s = await fleet({ second: { Serial: 'CY-RCP-1-20', Name: 'RCP' }, secondPanel: true });
  try {
    const press = (controllerId: string) => s.f.instance.execute('select-camera', { controllerId, cameraNumber: 1 }, s.f.execution());
    const sent = (index: number) => s.networks[index]!.commands.map(command => command.value);
    // The second RCP took over a blank RCP, which had been named as the master while it was still blank.
    s.plan.aliases = { 'blank-rcp-9': s.ids[1]! };
    s.plan.master = { id: 'blank-rcp-9', autoAdd: false };
    await s.save();
    assert.equal((await press('blank-rcp-9')).status, 'success');
    assert.deepEqual([sent(0), sent(1)], [[], ['1']], 'The key still holds the blank id and reaches the real RCP');
    assert.equal((await press(MASTER_RCP)).status, 'success');
    assert.deepEqual([sent(0), sent(1)], [[], ['1', '1']]);
    assert.equal(masterDevice((await s.f.repository.read(s.f.signal)).plan)?.id, s.ids[1]);
    // Its cell names the controller it became, by the name it has now and nothing else.
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: { actionId: 'key', actionColumnId: 'column-one', values: { enabled: true, actionType: 'select-camera',
      'module.controllerId': 'blank-rcp-9', 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } } }], { signal: s.f.signal });
    const label = () => object(object(object(s.f.feedback.filter(item => object(object(item).fields).actionId === 'key').at(-1)).appearance).cells)['module.controllerId']?.label;
    await eventually(() => label() === 'Same label');
    s.plan.devices[1]!.name = 'RCP 9'; await s.save();
    await eventually(() => label() === 'RCP 9');
  } finally { await s.close(); }
});

// Dec 4, 2026: keys whose Cyanview Controller read "Master", typed before there was a master to pick from the list, failed
// with "Choose a named Cyanview controller" until the cell was typed again. A cell holds what was typed when the list
// couldn't offer it, so text is read by what it says, every time a key is pressed.
test('a key whose controller is typed text, Master or RCP 1, goes to whatever is the master or RCP 1 when it is pressed', async () => {
  const s = await fleet({ second: { Serial: 'CY-RCP-1-20', Name: 'RCP' }, secondPanel: true });
  try {
    const press = (controller: string, actionType = 'select-camera') => s.f.instance.execute('camera-control', { values: { enabled: true, actionType,
      'module.controllerId': controller, 'module.cameraNumber': 1 } }, s.f.execution());
    const message = (result: unknown) => String(object(result).message ?? '');
    const sent = (index: number) => s.networks[index]!.commands.map(command => command.value);
    const [stage, truck] = s.plan.devices as [Plan['devices'][number], Plan['devices'][number]];
    // Before the show: Stage is RCP 2, no master is picked and there is no RCP 1 yet.
    Object.assign(stage, { name: 'Stage', number: 2 });
    const cameras = s.plan.cameras;
    s.plan.devices = [stage]; s.plan.cameras = cameras.filter(row => row.device === s.ids[0]); await s.save();
    const early = await press('Master');
    assert.equal(early.status, 'failure');
    assert.match(message(early), /Choose a Master RCP on the Cyanview page/, 'It reads as Master RCP, which isn’t picked yet');
    const missing = await press('RCP 1');
    assert.equal(missing.status, 'failure');
    assert.match(message(missing), /Choose a named Cyanview controller.*RCP 1/);
    assert.deepEqual([sent(0), sent(1)], [[], []]);
    // The second RCP connects as RCP 1 and Stage is made the master. The keys themselves are untouched.
    Object.assign(truck, { name: 'Truck', number: 1 });
    s.plan.devices = [stage, truck]; s.plan.cameras = cameras; s.plan.master = { id: s.ids[0]!, autoAdd: false }; await s.save();
    for (const said of ['Master', 'master', ' MASTER RCP ', 'Master RCP · not set']) assert.equal((await press(said)).status, 'success', said);
    assert.deepEqual([sent(0), sent(1)], [['1', '1', '1', '1'], []]);
    for (const said of ['RCP 1', 'rcp1', 'Truck', 'Truck · CY-RCP-1-20', 'cy-rcp-1-20']) assert.equal((await press(said)).status, 'success', said);
    assert.deepEqual(sent(1), ['1', '1', '1', '1', '1']);
    // One box by its serial as it is said, by the list's own label for it, or by an address it has on Devices (0.8.2).
    for (const said of ['1-20', ' 1-20 ', 'RCP 1-20', 'rcp-1-20', 'CY-RCP-1-20 (Truck)', '10.192.1.20']) assert.equal((await press(said)).status, 'success', said);
    assert.deepEqual([sent(0).length, sent(1).length], [4, 11]);
    // The end of a serial or an address that no controller here has names nothing, and the key says which text.
    for (const said of ['9-99', '10.192.9.99']) assert.match(message(await press(said)), /Choose a named Cyanview controller: there is no (9-99|10\.192\.9\.99) in this project/, said);
    assert.deepEqual([sent(0).length, sent(1).length], [4, 11]);
    // A key that ticks cameras, as the user's were, reads the text the same way.
    assert.equal((await press('Master', 'toggle-camera-enabled')).status, 'success');
    const ticked = Object.entries(object(object(await s.state()).enabled)).filter(([, on]) => on).map(([id]) => s.plan.cameras.find(row => row.id === id)?.device);
    assert.deepEqual(ticked, [s.ids[0]]);
    // Whatever is RCP 1 now: renumbering moves the key with it, and so does picking another master.
    Object.assign(stage, { number: 1 }); Object.assign(truck, { number: 2 }); s.plan.master = { id: s.ids[1]!, autoAdd: false }; await s.save();
    assert.equal((await press('RCP 1')).status, 'success');
    assert.equal((await press('Master')).status, 'success');
    assert.deepEqual([sent(0).length, sent(1).length], [5, 12]);
    // A name two controllers share names neither, so the key sends nothing and says so.
    Object.assign(truck, { name: 'Stage' }); await s.save();
    const shared = await press('Stage');
    assert.equal(shared.status, 'failure');
    assert.match(message(shared), /More than one Cyanview controller is called Stage/);
    assert.deepEqual([sent(0).length, sent(1).length], [5, 12]);
    // A device that isn't here yet says so by name, and the box that takes it over is the one the key reaches.
    Object.assign(truck, { name: 'Truck' }); s.plan.blankDevices = [{ id: 'blank-rcp-3', kind: 'RCP', number: 3, name: 'RCP 3', lan: '' }]; await s.save();
    assert.match(message(await press('RCP 3')), /RCP 3 isn’t here yet/);
    Object.assign(truck, { name: 'RCP 3', number: 3 }); s.plan.blankDevices = []; s.plan.aliases = { 'blank-rcp-3': s.ids[1]! }; await s.save();
    assert.equal((await press('RCP 3')).status, 'success');
    assert.deepEqual([sent(0).length, sent(1).length], [5, 13]);
  } finally { await s.close(); }
});

test('a key whose controller is typed text shows the controller it reaches, and its Camera list is that controller’s', async () => {
  const s = await fleet({ second: { Serial: 'CY-RCP-1-20', Name: 'RCP' }, secondPanel: true });
  try {
    const query = async (provider: string, draft = {}) => (await s.f.instance.discoverChoices!({ version: 2, provider, draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal })).choices;
    Object.assign(s.plan.devices[0]!, { name: 'Stage', number: 1 }); Object.assign(s.plan.devices[1]!, { name: 'Truck', number: 2 });
    s.plan.cameras = s.plan.cameras.filter(row => row.device !== s.ids[1] || row.number === '2');
    await s.save();
    // A key that follows a name, and keys held to one box: by its serial, by the serial as it is said, by the label the
    // list showed until 0.8.2, by the list's label for the box now, and by an address the box has on Devices.
    const keys = [['master-key', 'Master'], ['rcp-key', 'RCP 2'], ['name-key', 'truck'], ['serial-key', 'CY-RCP-1-20'], ['short-key', '1-20'], ['old-label-key', 'Truck · CY-RCP-1-20'], ['box-label-key', 'CY-RCP-1-20 (Truck)'], ['address-key', '10.192.1.20']] as const;
    await s.f.instance.subscribeFeedback!(keys.map(([actionId, controller]) => ({ id: 'camera-control', fields: { actionId, actionColumnId: 'column-one', values: { enabled: true,
      actionType: 'select-camera', 'module.controllerId': controller, 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } } })), { signal: s.f.signal });
    const label = (actionId: string) => object(object(object(s.f.feedback.filter(item => object(object(item).fields).actionId === actionId).at(-1)).appearance).cells)['module.controllerId']?.label;
    const until = async (what: string, predicate: () => boolean) => { try { await eventually(predicate); } catch { assert.fail(what + ': ' + label('master-key') + ' / ' + label('rcp-key')); } };
    await until('before a master is picked', () => label('master-key') === 'Master RCP · not set' && label('rcp-key') === 'Truck');
    // Dec 10, 2026: the cell "should just be RCP 1 not whatever it autofills to". Every key reads the controller's name
    // alone, where it read Truck · CY-RCP-1-20, whether it follows the name or is held to the box.
    assert.deepEqual(keys.slice(1).map(([actionId]) => label(actionId)), ['Truck', 'Truck', 'Truck', 'Truck', 'Truck', 'Truck', 'Truck']);
    // A controller with no name typed reads the one Defaults makes of its number. Text that gave its old name, alone or
    // inside a list label, names nothing now, so those cells show what they hold.
    s.plan.devices[1]!.name = 'CY-RCP-1-20'; await s.save();
    await until('while it has no name', () => label('rcp-key') === 'RCP 2');
    assert.deepEqual(keys.slice(1).map(([actionId]) => label(actionId)), ['RCP 2', undefined, 'RCP 2', 'RCP 2', undefined, undefined, 'RCP 2']);
    s.plan.devices[1]!.name = 'Truck'; await s.save();
    await until('named again', () => keys.slice(1).every(([actionId]) => label(actionId) === 'Truck'));
    s.plan.master = { id: s.ids[0]!, autoAdd: false }; await s.save();
    await until('once Stage is the master', () => label('master-key') === 'Master RCP · Stage');
    assert.deepEqual((await query('control-cameras', { actionType: 'select-camera', 'module.controllerId': 'Master' })).map(choice => choice.values?.['module.cameraNumber']), [1, 2]);
    assert.deepEqual((await query('control-cameras', { actionType: 'select-camera', 'module.controllerId': 'RCP 2' })).map(choice => choice.values?.['module.cameraNumber']), [2]);
  } finally { await s.close(); }
});

// Dec 4, 2026: "if RCP 55-125 is connected and it's labeled RCP 5 and I have RCP 5 in the Button Matrix it should route to
// RCP 55-125 automatically". The list saved the box's serial, which kept a key on that box after another took its label.
test('the Controller list saves a controller’s label, so a key picked from it follows the label to whichever box has it', async () => {
  const s = await fleet({ second: { Serial: 'CY-RCP-1-20', Name: 'RCP' }, secondPanel: true });
  try {
    const query = async (draft = {}) => (await s.f.instance.discoverChoices!({ version: 2, provider: 'control-controllers', draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal })).choices;
    const press = (controller: string) => s.f.instance.execute('camera-control', { values: { enabled: true, actionType: 'select-camera', 'module.controllerId': controller, 'module.cameraNumber': 1 } }, s.f.execution());
    const sent = (index: number) => s.networks[index]!.commands.map(command => command.value);
    const [first, second] = s.plan.devices as [Plan['devices'][number], Plan['devices'][number]];
    Object.assign(first, { name: 'RCP 2', number: 2 }); Object.assign(second, { name: 'RCP 5', number: 5 });
    s.plan.blankDevices = [{ id: 'blank-rcp-7', kind: 'RCP', number: 7, name: 'RCP 7', lan: '' }];
    s.plan.master = { id: s.ids[0]!, autoAdd: false }; await s.save();
    // What a pick from the list saves is the label, which is all the list shows for it (0.8.2). Each box follows under
    // Always this box, saved by its serial and read as the serial with the name it has now in brackets.
    assert.deepEqual(await query({ actionType: 'select-camera' }), [
      { id: MASTER_RCP, label: 'Master RCP · RCP 2' },
      { id: 'RCP 2', label: 'RCP 2' },
      { id: 'RCP 5', label: 'RCP 5' },
      { id: 'RCP 7', label: 'RCP 7 · not here yet' },
      { id: 'CY-RCP-1-10', label: 'CY-RCP-1-10 (RCP 2)', group: 'Always this box' },
      { id: 'CY-RCP-1-20', label: 'CY-RCP-1-20 (RCP 5)', group: 'Always this box' },
    ]);
    const key = (await query({ actionType: 'select-camera' })).find(choice => choice.label === 'RCP 5')!.id;
    assert.equal((await press(key)).status, 'success');
    assert.deepEqual([sent(0), sent(1)], [[], ['1']]);
    // The other box is labelled RCP 5 now, as when a new box takes its place. The same key goes to it, untouched.
    Object.assign(first, { name: 'RCP 5', number: 5 }); Object.assign(second, { name: 'Unassigned RCP 2', number: 2 }); await s.save();
    assert.equal((await press(key)).status, 'success');
    assert.deepEqual([sent(0), sent(1)], [['1'], ['1']]);
    // A name two boxes share is no label: the list saves the kind and number, and with neither it saves the box, as before.
    Object.assign(first, { name: 'Truck', number: 5 }); Object.assign(second, { name: 'Truck', number: 2 }); await s.save();
    assert.deepEqual((await query()).slice(1, 3), [{ id: 'RCP 5', label: 'RCP 5' }, { id: 'RCP 2', label: 'RCP 2' }]);
    Object.assign(first, { number: undefined }); Object.assign(second, { number: undefined }); await s.save();
    assert.deepEqual((await query()).map(choice => choice.id), [MASTER_RCP, 'RCP 7', ...s.ids], 'Each is listed once, as its box');
    assert.deepEqual((await query()).filter(choice => choice.group).map(choice => choice.label), ['CY-RCP-1-10 (Truck)', 'CY-RCP-1-20 (Truck)']);
  } finally { await s.close(); }
});

test('a press goes over MQTT alone and opens no connection to read the controller first', async () => {
  const s = await fleet();
  try {
    await s.run('toggle-camera-enabled', 0, 1);
    const opened = [s.a.opened, s.b.opened];
    // The controller's web side is gone entirely, and a press still goes.
    await s.a.close();
    const record = await s.run('roll-enabled-cameras');
    assert.equal(record.status, 'success', JSON.stringify(record));
    assert.equal((await s.run('record-camera', 0, 2)).status, 'success');
    assert.deepEqual(s.networks[0]!.commands.map(command => command.topic), ['unit/a/camhead/action/set/keyboard', 'unit/b/camhead/action/set/keyboard']);
    assert.deepEqual([s.a.opened, s.b.opened], opened, 'No WebSocket');
  } finally { await s.f.instance.dispose(); await s.b.close(); }
});

test('MQTT uses the base address, and the address a controller was added by only while the base won’t connect', async () => {
  const network = await broker();
  const definition = { connectionId: 'c', name: 'RCP', serial: 'unit', host: '10.192.1.10', port: 1883, requestTimeoutMs: 350 };
  let baseUp = false;
  const dial = (hosts: string[]) => (host: string) => {
    hosts.push(host);
    return createConnection({ host: '127.0.0.1', port: host === '10.192.1.10' && !baseUp ? 9 : network.port });
  };
  const both: string[] = [], alone: string[] = [];
  const session = new RcpSession({ ...definition, fallbackHost: '10.20.101.200' }, () => undefined, true, dial(both));
  const baseOnly = new RcpSession({ ...definition }, () => undefined, true, dial(alone));
  try {
    assert.equal(session.host, '10.192.1.10');
    await eventually(() => session.snapshot().phase === 'ready', 1200);
    assert.deepEqual(both, ['10.192.1.10', '10.20.101.200']);
    assert.equal(session.host, '10.20.101.200');
    // With no other address there is nowhere else to go, so it keeps trying the base.
    assert.ok(alone.length >= 2 && alone.every(host => host === '10.192.1.10'), alone.join());
    // A connection that was up and dropped starts again at the base.
    baseUp = true; network.disconnect();
    await eventually(() => both.length === 3 && session.snapshot().phase === 'ready', 1200);
    assert.equal(both[2], '10.192.1.10');
    assert.equal(session.host, '10.192.1.10');
  } finally { session.stop(); baseOnly.stop(); }
});

test('an address that answers as another controller is refused over MQTT', async () => {
  const a = new FakeController(); a.config.Product = { Serial: 'CY-RCP-9-108', Name: 'RCP' };
  a.config.Camera = { a: { Number: '1', Name: 'Wide', Model: 'Sony - Venice-IP' } };
  await a.start();
  const network = await broker();
  // Two controllers were given the same LAN address, and the other one answers on it.
  network.controls.root = 'cy-rcp-9-132';
  const f = fixture({}, { client: a.client, control: { session: (definition, changed) => new RcpSession({ ...definition, requestTimeoutMs: 350 }, changed, true, () => createConnection({ host: '127.0.0.1', port: network.port })) } });
  await f.instance.start();
  try {
    const snapshot = a.snapshot(), plan: Plan = { formatVersion: 1, devices: [snapshot.device], cameras: snapshot.cameras, lans: [], uiState: null };
    await f.call('save-plan', { revision: null, plan });
    const press = await f.instance.execute('record-camera', { 'module.controllerId': plan.devices[0]!.id, 'module.cameraNumber': 1 }, f.execution());
    assert.equal(press.status, 'failure');
    assert.match(String((press as { message?: string }).message), /another controller \(CY-RCP-9-132\)/);
    assert.equal(network.commands.length, 0, 'Nothing is sent to the other controller');
    // Once it answers under its own serial, the same press goes.
    network.controls.root = 'cy-rcp-9-108';
  } finally { await f.instance.dispose(); await a.close(); }
});

test('a press by number reaches a camera the controller has and this list doesn’t yet', async () => {
  const s = await fleet();
  try {
    const control = () => object(object(object(s.f.states.at(-1)).values).cameraControl), [wide] = s.plan.cameras;
    await eventually(() => control().controllers?.[s.ids[0]!] === true && control().cameras?.[wide!.id]?.online === true);
    // The RCP was given a third camera, and nothing here has read it yet.
    s.networks[0]!.send('unit/c/camhead/status/persist/number', '3');
    s.networks[0]!.send('unit/c/camhead/status/volatile/control', 'online');
    await delay(40);
    assert.equal((await s.f.repository.read(s.f.signal)).plan.cameras.some(row => row.device === s.ids[0] && row.number === '3'), false);
    const select = await s.run('select-camera', 0, 3);
    assert.equal(select.status, 'success', JSON.stringify(select));
    assert.deepEqual(s.networks[0]!.commands.map(command => [command.topic, command.value]), [['unit/RCP/rcp/action/set/active_camera_number', '3']]);
    // Nor does a row that hasn't been sent, or one whose number is being edited, hold a press back.
    s.plan.cameras[0]!.dirty = ['number']; s.plan.cameras[1]!.isNew = true; await s.save();
    assert.equal((await s.run('select-camera', 0, 1)).status, 'success');
    assert.equal((await s.run('select-camera', 0, 2)).status, 'success');
    s.networks[0]!.commands.splice(1);
    // A number the controller doesn't have is still refused, with nothing sent.
    const missing = await s.run('select-camera', 0, 9);
    assert.equal(missing.status, 'failure');
    assert.match(JSON.stringify(missing), /not found on this RCP/);
    assert.equal(s.networks[0]!.commands.length, 1);
  } finally { await s.f.instance.dispose(); await Promise.all([s.a.close(), s.b.close()]); }
});

test('a camera deleted and added back on the controller rolls straight away', async () => {
  const s = await fleet();
  try {
    const control = () => object(object(object(s.f.states.at(-1)).values).cameraControl), [wide] = s.plan.cameras;
    await eventually(() => control().controllers?.[s.ids[0]!] === true && control().cameras?.[wide!.id]?.online === true);
    // The controller gives it a new identity, and the saved plan still has the old one.
    const { a: camera, ...others } = s.a.config.Camera;
    s.a.config.Camera = { ...others, readded: camera };
    // Its old MQTT entry can linger for a moment with the same number.
    s.networks[0]!.send('unit/old/camhead/status/persist/number', '1');
    s.networks[0]!.send('unit/old/camhead/status/volatile/control', 'offline');
    await delay(30);
    const record = await s.run('record-camera', 0, 1);
    assert.equal(record.status, 'success', JSON.stringify(record));
    assert.equal(s.networks[0]!.commands.at(-1)!.topic, 'unit/a/camhead/action/set/keyboard');
  } finally { await s.f.instance.dispose(); await Promise.all([s.a.close(), s.b.close()]); }
});

test('a camera added or removed over MQTT is announced once, and connecting is not a change', async () => {
  const s = await fleet({ cameraSettleMs: 60 });
  try {
    const control = () => object(object(object(s.f.states.at(-1)).values).cameraControl), [wide] = s.plan.cameras, id = s.ids[0]!;
    await eventually(() => control().controllers?.[id] === true && control().cameras?.[wide!.id]?.online === true);
    await delay(150);
    assert.equal(control().cameraChanges?.[id], undefined, 'What was already there is not a change');
    const opened = s.a.opened;
    s.networks[0]!.send('unit/new/camhead/status/persist/number', '7');
    s.networks[0]!.send('unit/other/camhead/status/persist/number', '8');
    await eventually(() => control().cameraChanges?.[id] === 1);
    await delay(150);
    assert.equal(control().cameraChanges?.[id], 1, 'Several changes close together count once');
    assert.equal(s.a.opened, opened, 'Noticing opens no connection');
    s.networks[0]!.send('unit/new/camhead/status/persist/number', '');
    await eventually(() => control().cameraChanges?.[id] === 2);
  } finally { await s.f.instance.dispose(); await Promise.all([s.a.close(), s.b.close()]); }
});

test('a Gateway is watched over MQTT from the start and takes camera commands like an RCP', async () => {
  const s = await fleet({ second: { Serial: 'CY-GATEWAY-1-40', Name: 'GATEWAY' }, secondPanel: true });
  try {
    const [, , wide] = s.plan.cameras, control = () => object(object(object(s.f.states.at(-1)).values).cameraControl);
    // Nothing is ticked or pressed, and it answers by itself.
    await eventually(() => control().controllers?.[s.ids[1]!] === true && control().cameras?.[wide!.id]?.online === true);
    assert.equal(s.networks[1]!.commands.length, 0, 'Watching sends nothing');
    const select = await s.run('select-camera', 1, 2);
    assert.equal(select.status, 'success', JSON.stringify(select));
    assert.deepEqual(s.networks[1]!.commands.map(command => [command.topic, command.value]), [['unit/RCP/rcp/action/set/active_camera_number', '2']]);
    const record = await s.run('record-camera', 1, 1);
    assert.equal(record.status, 'success', JSON.stringify(record));
    assert.equal(s.networks[1]!.commands.at(-1)!.topic, 'unit/a/camhead/action/set/keyboard');
    // Ticks and steps work on its cameras, and leave the RCP's alone.
    assert.equal((await s.run('enable-all-cameras', 1)).status, 'success');
    const { enabled } = await s.state();
    assert.deepEqual(s.plan.cameras.map(row => !!enabled[row.id]), [false, false, true, true]);
    const nd = await s.run('nd-up-enabled-cameras', 1);
    assert.equal(nd.status, 'success', JSON.stringify(nd));
    assert.deepEqual(s.networks[1]!.commands.slice(-2).map(command => command.topic), ['unit/a/camhead/action/next/nd_filter', 'unit/b/camhead/action/next/nd_filter']);
    assert.equal(s.networks[0]!.commands.length, 0);
  } finally { await s.close(); }
});

test('Select camera on a controller with no RCP panel says so, and sends nothing', async () => {
  const s = await fleet({ second: { Serial: 'CY-GATEWAY-1-40', Name: 'GATEWAY' } });
  try {
    const control = () => object(object(object(s.f.states.at(-1)).values).cameraControl);
    await eventually(() => control().controllers?.[s.ids[1]!] === true);
    const result = await s.run('select-camera', 1, 1);
    assert.equal(result.status, 'failure');
    assert.match(String((result as { message?: string }).message), /No single RCP panel has reported on this controller/);
    assert.equal(s.networks[1]!.commands.length, 0);
  } finally { await s.close(); }
});

test('Action choices separate RCP camera selection from Cyanview and retain existing saved values', async () => {
  const f=fixture();
  try {
    await f.instance.start();
    const query=(search='',cursor: string|null=null,limit=100)=>f.instance.discoverChoices!({version:2,provider:'control-actions',draft:{actionType:'select-camera'},search,cursor,limit,requestRevision:1},{signal:f.signal});
    const page=await query();
    assert.deepEqual([...new Set(page.choices.map(choice=>choice.group))],['RCP set active camera','RCP group','Cyanview']);
    assert.deepEqual(page.choices.filter(choice=>choice.group==='RCP set active camera').map(choice=>choice.id),['select-camera']);
    assert.deepEqual(page.choices.filter(choice=>choice.group==='RCP group').map(choice=>[choice.id,choice.label]),[['select-group-all','Select group All'],['select-group','Select group Custom'],['deselect-group','Deselect group'],['toggle-group','Toggle group']]);
    assert.equal(page.choices.filter(choice=>choice.group==='Cyanview').length,18);
    const actionField=matrix.fields.find(field=>field.id==='actionType')!;
    for(const choice of page.choices)assert.equal(parseModuleMatrixValue(actionField,choice.id),choice.id);
    assert.equal((await query('rcp')).choices[0]?.id,'select-camera');
    assert.deepEqual((await query('rcp')).choices.map(choice=>choice.id),['select-camera','select-group-all','select-group','deselect-group','toggle-group']);
    assert.deepEqual((await query('group')).choices.map(choice=>choice.id),['select-group-all','select-group','deselect-group','toggle-group']);
    assert.equal((await query('',null,1)).nextCursor,'1');
    assert.equal((await query('','1',1)).choices[0]?.group,'RCP group');
    assert.equal((await query('','5',1)).choices[0]?.group,'Cyanview');
    assert.equal(f.records.size,0);
    assert.deepEqual((await f.instance.choices!('control-actions')).map(choice=>choice.group),page.choices.map(choice=>choice.group));
  } finally { await f.instance.dispose(); }
});

test('local quick groups, Enable All and Single switch are scoped to the named controller', async () => {
  const s = await fleet();
  try {
    assert.deepEqual((await s.state()).enabled, {});
    for (const index of [0, 1]) assert.equal((await s.run('enable-all-cameras', index)).status, 'success');
    await s.run('single-switch', 0);
    let state = await s.state();
    assert.deepEqual(s.plan.cameras.map(row => !!state.enabled[row.id]), [true, false, true, true]);
    await s.run('toggle-camera-enabled', 0, 2);
    state = await s.state();
    assert.deepEqual(s.plan.cameras.map(row => !!state.enabled[row.id]), [false, true, true, true]);
    await s.run('enable-all-cameras', 0);
    assert.equal((await s.state()).singleSwitch[s.ids[0]!], false);
    assert.deepEqual(s.networks.map(network => network.commands.length), [0, 0]); assert.equal(s.a.actions.length, 0);
    const ndResult = await s.run('nd-up-enabled-cameras', 1);
    assert.equal(ndResult.status, 'success', JSON.stringify(ndResult));
    assert.deepEqual(s.networks[1]!.commands.map(command => command.topic), ['unit/a/camhead/action/next/nd_filter', 'unit/b/camhead/action/next/nd_filter']);
    assert.equal(s.networks[0]!.commands.length, 0);
    assert.equal((await s.run('select-camera', 1, 1)).status, 'failure');
  } finally { await s.close(); }
});

/** A press from a Matrix row with its Cyanview controller cell left blank. */
const blankController = (s: Awaited<ReturnType<typeof fleet>>, actionType: string, cameraNumber: number | null = null) =>
  s.f.instance.execute('camera-control', { values: { enabled: true, actionType, 'module.controllerId': '', 'module.cameraNumber': cameraNumber } }, s.f.execution());

test('with no controller named, the selection actions cover every controller and contact none', async () => {
  const s = await fleet();
  try {
    const ticks = async () => { const { enabled } = await s.state(); return s.plan.cameras.map(row => !!enabled[row.id]); };
    const opened = [s.a.opened, s.b.opened];
    const first = await blankController(s, 'toggle-camera-enabled', 2);
    assert.equal(first.status, 'success', JSON.stringify(first));
    assert.equal(first.status === 'success' && first.evidence?.kind, 'local');
    assert.deepEqual(await ticks(), [false, true, false, true], 'That number on both controllers');
    await blankController(s, 'toggle-camera-enabled', 2);
    assert.deepEqual(await ticks(), [false, false, false, false]);
    await s.run('toggle-camera-enabled', 0, 1);
    await blankController(s, 'toggle-camera-enabled', 1);
    assert.deepEqual(await ticks(), [true, false, true, false], 'A controller that disagrees is brought into line, not flipped the other way');
    await blankController(s, 'enable-all-cameras');
    assert.deepEqual(await ticks(), [true, true, true, true]);
    await blankController(s, 'enable-all-cameras');
    assert.deepEqual(await ticks(), [false, false, false, false]);
    await blankController(s, 'toggle-camera-enabled', 2);
    await blankController(s, 'single-switch');
    let state = await s.state();
    assert.deepEqual(s.ids.map(id => state.singleSwitch[id]), [true, true]);
    assert.deepEqual(await ticks(), [false, true, false, true]);
    await blankController(s, 'toggle-camera-enabled', 1);
    assert.deepEqual(await ticks(), [true, false, true, false], 'Single switch moves to that number everywhere');
    await blankController(s, 'toggle-camera-enabled', 1);
    assert.deepEqual(await ticks(), [true, false, true, false], 'Pressing the picked camera keeps it, as it does with a controller named');
    await blankController(s, 'single-switch');
    state = await s.state();
    assert.deepEqual(s.ids.map(id => state.singleSwitch[id]), [false, false]);
    assert.deepEqual([s.a.opened, s.b.opened], opened, 'No configuration read');
    assert.deepEqual(s.networks.map(network => network.commands.length), [0, 0], 'Nothing sent');
    assert.equal(s.a.actions.length + s.b.actions.length, 0);
  } finally { await s.close(); }
});

test('Single switch with no controller keeps one camera number even when controllers list cameras in a different order', async () => {
  const s = await fleet();
  try {
    const [wide, tight, otherWide, otherTight] = s.plan.cameras;
    s.plan.cameras = [wide!, tight!, otherTight!, otherWide!]; await s.save();
    await blankController(s, 'enable-all-cameras');
    await blankController(s, 'single-switch');
    const { enabled } = await s.state();
    assert.deepEqual([wide, tight, otherWide, otherTight].map(row => !!enabled[row!.id]), [true, false, true, false]);
  } finally { await s.close(); }
});

test('a blank controller still works with no controller reachable, and a press that needs one still refuses', async () => {
  const controller = new FakeController();
  controller.config.Product = { Serial: 'CY-RCP-1-10', Name: 'RCP' };
  controller.config.Camera = { a: { Number: '1', Name: 'Wide', Model: 'Sony - Venice-IP' } };
  const snapshot = controller.snapshot(), f = fixture();
  try {
    await f.instance.start();
    await f.call('save-plan', { revision: null, plan: { formatVersion: 1, devices: [snapshot.device], cameras: snapshot.cameras, lans: [], uiState: null } });
    const press = (actionType: string, cameraNumber: number | null = null) => f.instance.execute('camera-control', { values: { enabled: true, actionType, 'module.controllerId': '', 'module.cameraNumber': cameraNumber } }, f.execution());
    const result = await press('toggle-camera-enabled', 1);
    assert.equal(result.status, 'success', JSON.stringify(result));
    assert.equal((await f.call('camera-control-state')).enabled[snapshot.cameras[0]!.id], true);
    assert.equal((await press('toggle-camera-enabled', 99)).status, 'failure', 'A number no controller has');
    for (const [command, number] of [['select-camera', 1], ['record-camera', 1], ['roll-enabled-cameras', null]] as const) {
      const refused = await press(command, number);
      assert.equal(refused.status, 'failure', command);
      assert.match(String((refused as { message?: string }).message), /Choose a named Cyanview controller/);
    }
  } finally { await f.instance.dispose(); }
});

test('a controller left blank offers each camera number once, and an unsent camera can still be ticked', async () => {
  const s = await fleet();
  try {
    const query = async (draft: Record<string, string>) => (await s.f.instance.discoverChoices!({ version: 2, provider: 'control-cameras', draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal })).choices.map(choice => choice.values?.['module.cameraNumber']);
    assert.deepEqual(await query({ actionType: 'toggle-camera-enabled', 'module.controllerId': '' }), [1, 2]);
    assert.deepEqual(await query({ actionType: 'select-camera', 'module.controllerId': '' }), [], 'Select camera still needs its controller first');
    s.plan.cameras.push({ ...s.plan.cameras[0]!, id: 'unsent', elementKey: '', isNew: true, number: '7', name: 'New' }); await s.save();
    assert.deepEqual(await query({ actionType: 'toggle-camera-enabled', 'module.controllerId': '' }), [1, 2, 7]);
    assert.deepEqual(await query({ actionType: 'toggle-camera-enabled', 'module.controllerId': s.ids[0]! }), [1, 2, 7]);
    assert.deepEqual(await query({ actionType: 'record-camera', 'module.controllerId': s.ids[0]! }), [1, 2], 'Anything sent to a camera needs one that is on its controller');
    assert.equal((await blankController(s, 'toggle-camera-enabled', 7)).status, 'success');
  } finally { await s.close(); }
});

test('a number a controller lists twice still works: its own camera over a REMI copy, and its own cameras together', async () => {
  const s = await fleet();
  try {
    const own = s.plan.cameras.find(row => row.device === s.ids[0] && Number(row.number) === 1)!;
    // The Gateway's camera 1, copied onto this controller, beside this controller's own camera 1.
    const copy = { ...own, id: `${s.ids[0]}:camera:copy`, elementKey: 'copy', name: 'Gateway copy', model: 'Cyan - Imported',
      remi: { peer: 'cy-gateway-1-30', sourceKey: 'x', origin: { serial: 'CY-GATEWAY-1-30', model: 'Venice-IP' } } };
    s.plan.cameras.push(copy); await s.save();
    const query = async (draft: Record<string, string>) => (await s.f.instance.discoverChoices!({ version: 2, provider: 'control-cameras', draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal })).choices.map(choice => choice.label);
    assert.deepEqual(await query({ actionType: 'toggle-camera-enabled', 'module.controllerId': s.ids[0]! }), ['1 · Wide', '2 · Tight'], 'The copy is not offered under the same number');

    const ticked = await s.run('toggle-camera-enabled', 0, 1);
    assert.equal(ticked.status, 'success', JSON.stringify(ticked));
    const { enabled } = await s.state() as { enabled: Record<string, boolean> };
    assert.equal(enabled[String(own.id)], true, 'Its own camera is ticked');
    assert.notEqual(enabled[copy.id], true, 'The copy is left alone');
    assert.equal((await blankController(s, 'toggle-camera-enabled', 1)).status, 'success', 'A blank controller ticks it too');

    // Rolling the ticked cameras on this controller reaches its own camera 1.
    const rolled = await s.run('roll-enabled-cameras');
    assert.equal(rolled.status, 'success', JSON.stringify(rolled));
    assert.deepEqual(s.networks[0]!.commands.map(command => command.topic), ['unit/a/camhead/action/set/keyboard']);

    // A second saved row for the same camera (one the controller no longer has) ticks with it, and the camera gets one command.
    s.plan.cameras.push({ ...own, id: `${s.ids[0]}:camera:stale`, elementKey: 'stale', name: 'Stale' }); await s.save();
    const together = await s.run('toggle-camera-enabled', 0, 1);
    assert.equal(together.status, 'success', JSON.stringify(together));
    const paired = (await s.state() as { enabled: Record<string, boolean> }).enabled;
    assert.deepEqual([paired[String(own.id)], paired[`${s.ids[0]}:camera:stale`]], [true, true], 'Rows that share the number are ticked together');
    assert.equal((await s.run('stop-enabled-cameras')).status, 'success');
    s.networks[0]!.commands.length = 0;
    assert.equal((await s.run('record-camera', 0, 1)).status, 'success');
    assert.deepEqual(s.networks[0]!.commands.map(command => command.topic), ['unit/a/camhead/action/set/keyboard'], 'One camera, one command');

    // Two cameras the controller really has under one number roll together.
    s.plan.cameras.splice(s.plan.cameras.findIndex(row => row.id === `${s.ids[0]}:camera:stale`), 1);
    s.plan.cameras.find(row => row.device === s.ids[0] && Number(row.number) === 2)!.number = '1'; await s.save();
    s.networks[0]!.send('unit/b/camhead/status/persist/number', '1'); await delay(30);
    assert.equal((await s.run('stop-enabled-cameras')).status, 'success');
    s.networks[0]!.commands.length = 0;
    const both = await s.run('record-camera', 0, 1);
    assert.equal(both.status, 'success', JSON.stringify(both));
    assert.deepEqual(s.networks[0]!.commands.map(command => command.topic).sort(), ['unit/a/camhead/action/set/keyboard', 'unit/b/camhead/action/set/keyboard']);
    const missing = await s.run('toggle-camera-enabled', 0, 99);
    assert.match(String((missing as { message?: string }).message), /has no camera 99/);
  } finally { await s.close(); }
});

test('button feedback with no controller named follows every controller', async () => {
  const s = await fleet();
  try {
    const fields = (id: string, actionType: string, cameraNumber: number | null = null) => ({ actionId: id, actionColumnId: 'column-one', values: { enabled: true, actionType,
      'module.controllerId': '', 'module.cameraNumber': cameraNumber, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } });
    await s.f.instance.subscribeFeedback!([
      { id: 'camera-control', fields: fields('camera', 'toggle-camera-enabled', 1) },
      { id: 'camera-control', fields: fields('all', 'enable-all-cameras') },
      { id: 'camera-control', fields: fields('single', 'single-switch') },
    ], { signal: s.f.signal });
    const latest = (id: string) => object(s.f.feedback.filter(item => object(object(item).fields).actionId === id).at(-1));
    await eventually(() => latest('camera').state === 'inactive' && latest('all').state === 'inactive' && latest('single').state === 'inactive');
    assert.equal(object(object(latest('camera').appearance).cells)['module.cameraNumber'].label, '1 · Wide');
    await s.run('toggle-camera-enabled', 0, 1);
    await delay(30);
    assert.equal(latest('camera').state, 'inactive', 'Camera 1 is only ticked on one controller');
    await blankController(s, 'enable-all-cameras');
    await eventually(() => latest('camera').state === 'active' && latest('all').state === 'active');
    await blankController(s, 'single-switch');
    await eventually(() => latest('single').state === 'active');
  } finally { await s.close(); }
});

test('a held save with no controller named shows at once, takes a second press, and rolls back whole', async () => {
  const s = await fleet(); let release = () => {};
  try {
    const live = () => object(object(object(s.f.states.at(-1)).values).cameraControl).enabled ?? {};
    const shown = () => s.plan.cameras.map(row => !!live()[row.id]);
    release = s.f.holdWrites('camera-control');
    const first = blankController(s, 'toggle-camera-enabled', 1);
    await eventually(() => shown()[0] === true && shown()[2] === true);
    const second = blankController(s, 'toggle-camera-enabled', 2);
    await eventually(() => shown().every(Boolean));
    assert.equal(s.f.records.has('camera-control'), false, 'Still waiting on the save');
    s.f.failNextWrite('camera-control'); release();
    assert.equal((await first).status, 'failure'); assert.equal((await second).status, 'failure');
    const { enabled } = await s.state();
    assert.deepEqual(s.plan.cameras.map(row => !!enabled[row.id]), [false, false, false, false]);
    assert.equal((await blankController(s, 'toggle-camera-enabled', 1)).status, 'success', 'Works again after the failure');
  } finally { release(); await s.close(); }
});

test('held selection writes publish immediately, accept second edits, roll back dependents and preserve other controllers', async () => {
  const s = await fleet(); let release = () => {};
  try {
    release = s.f.holdWrites('camera-control');
    const first = s.run('toggle-camera-enabled', 0, 1);
    await eventually(() => object(object(s.f.states.at(-1)).values?.cameraControl).enabled?.[s.plan.cameras[0]!.id] === true);
    const second = s.run('toggle-camera-enabled', 0, 2);
    const independent = s.run('toggle-camera-enabled', 1, 1);
    await eventually(() => object(object(s.f.states.at(-1)).values?.cameraControl).enabled?.[s.plan.cameras[2]!.id] === true);
    assert.equal(s.f.records.has('camera-control'), false);
    s.f.failNextWrite('camera-control'); release();
    assert.equal((await first).status, 'failure'); assert.equal((await second).status, 'failure');
    assert.equal((await independent).status, 'success');
    const state = await s.state();
    assert.deepEqual(s.plan.cameras.map(row => !!state.enabled[row.id]), [false, false, true, false]);
    assert.equal((await s.run('nd-up-enabled-cameras', 1)).status, 'success');
  } finally { release(); await s.close(); }
});

test('selection survives stale configuration saves, portable document transfer and worker restart', async () => {
  const s = await fleet();
  try {
    await s.run('toggle-camera-enabled', 0, 2); await s.run('single-switch', 0);
    s.plan.cameras[0]!.name = 'Edited locally'; await s.save();
    const transferred = new Map(structuredClone([...s.f.records]));
    const restored = fixture({}, {}, transferred);
    try {
      await restored.instance.start();
      const state = await restored.call('camera-control-state');
      assert.equal(state.enabled[s.plan.cameras[1]!.id], true);
      assert.equal(state.singleSwitch[s.ids[0]!], true);
      assert.equal((await restored.repository.read(restored.signal)).plan.cameras[0]!.name, 'Edited locally');
      const sample = fixture({ sampleData: true }, {}, transferred);
      try { await sample.instance.start(); assert.deepEqual((await sample.call('camera-control-state')).enabled, {}); }
      finally { await sample.instance.dispose(); }
    } finally { await restored.instance.dispose(); }
  } finally { await s.close(); }
});

test('external document changes update quick-group feedback without a page reload', async () => {
  const s=await fleet();
  try {
    const documents=createModuleDocumentClient(s.f.context.services!);
    const saved=await documents.read('camera-control',s.f.signal);
    await documents.write(saved,{enabled:{[s.plan.cameras[0]!.id]:true},singleSwitch:{[s.ids[0]!]:true}},s.f.signal);
    await eventually(()=>object(object(s.f.states.at(-1)).values?.cameraControl).enabled?.[s.plan.cameras[0]!.id]===true);
    assert.equal((await s.state()).singleSwitch[s.ids[0]!],true);
  } finally { await s.close(); }
});

test('the selection keeps following its document after the host refuses a watch, and only a lasting refusal is logged', async () => {
  const f = fixture();
  try {
    f.refuseSelectionWatches(1);
    await f.instance.start();
    const documents = createModuleDocumentClient(f.context.services!);
    await delay(50);
    const saved = await documents.read('camera-control', f.signal);
    await documents.write(saved, { enabled: { 'camera-one': true }, singleSwitch: {} }, f.signal);
    await eventually(() => object(object(f.states.at(-1)).values?.cameraControl).enabled?.['camera-one'] === true);
    const refusals = () => f.traces.filter(entry => object(entry).stage === 'control-selection').length;
    assert.equal(refusals(), 0);
    f.refuseSelectionWatches(6);
    const next = await documents.read('camera-control', f.signal);
    await documents.write(next, { enabled: { 'camera-two': true }, singleSwitch: {} }, f.signal);
    for (let i = 0; i < 800 && !refusals(); i++) await delay(5);
    assert.equal(refusals(), 1);
  } finally { await f.instance.dispose(); }
});

test('unchecked groups send nothing, and applied numbers guard against stale or staged targets', async () => {
  const s = await fleet();
  try {
    assert.equal((await s.run('nd-up-enabled-cameras')).status, 'failure');
    assert.equal(s.networks[0]!.commands.length, 0);
    await s.run('toggle-camera-enabled', 0, 1);
    s.plan.cameras[0]!.number = '2'; s.plan.cameras[0]!.dirty = ['number']; await s.save();
    assert.equal((await s.run('nd-up-enabled-cameras')).status, 'failure');
    assert.equal(s.networks[0]!.commands.length, 0);
    s.plan.cameras[0]!.number = '1'; s.plan.cameras[0]!.dirty = []; await s.save();
    // The controller says over MQTT that this camera now has another number, so the ticked row reaches nothing.
    s.networks[0]!.send('unit/a/camhead/status/persist/number', '3'); await delay(20);
    assert.equal((await s.run('nd-up-enabled-cameras')).status, 'failure');
    assert.equal((await s.run('record-camera', 0, 1)).status, 'failure');
    assert.equal(s.networks[0]!.commands.length, 0);
  } finally { await s.close(); }
});

test('MQTT recording preserves direct camera targeting, confirmed Start/Stop, locks and no replay', async () => {
  const s = await fleet();
  try {
    assert.equal((await s.run('record-camera', 0, 1)).status, 'success');
    assert.equal((await s.state()).enabled[s.plan.cameras[0]!.id], undefined);
    await s.run('toggle-camera-enabled', 0, 1);
    const start = await s.run('roll-enabled-cameras');
    assert.equal(start.status, 'success');
    if (start.status === 'success') assert.equal(start.evidence.kind, 'state-confirmed');
    assert.equal(s.networks[0]!.commands.length, 1); // Already recording: no duplicate toggle.
    assert.equal((await s.run('stop-enabled-cameras')).status, 'success');
    assert.deepEqual(s.networks[0]!.commands.map(command => command.value), ['Rec', 'Stop']);
    s.networks[0]!.send('unit/a/camhead/status/volatile/rec_lock', '1'); await delay(20);
    assert.equal((await s.run('roll-enabled-cameras')).status, 'failure');
    assert.equal(s.networks[0]!.commands.length, 2);
    s.networks[0]!.disconnect(); await delay(150);
    assert.equal(s.networks[0]!.commands.length, 2);
  } finally { await s.close(); }
});

test('Start and Stop send what each connected camera accepts, and only when its state says it needs it', async () => {
  const s = await fleet();
  try {
    const live = () => object(cameraControl(s.f).cameras), network = s.networks[0]!, [wide, tight] = s.plan.cameras;
    const values = () => network.commands.map(command => [command.topic.split('/')[1], command.value]);
    await eventually(() => live()[wide!.id]?.recording === 'stopped' && live()[tight!.id]?.recording === 'stopped');
    await s.run('toggle-camera-enabled', 0, 1); await s.run('toggle-camera-enabled', 0, 2);
    // Camera a is a switch and camera b only takes a toggle.
    assert.equal((await s.run('roll-enabled-cameras')).status, 'success');
    assert.deepEqual(values().sort(), [['a', 'Rec'], ['b', 'RecToggle']]);
    // Both are recording, so there's nothing to send, and a toggle would have stopped b.
    assert.equal((await s.run('roll-enabled-cameras')).status, 'success');
    assert.equal(values().length, 2);
    network.commands.length = 0;
    assert.equal((await s.run('stop-enabled-cameras')).status, 'success');
    assert.deepEqual(values().sort(), [['a', 'Stop'], ['b', 'RecToggle']]);
    // Mixed states: Start only touches the camera that isn't rolling.
    network.commands.length = 0;
    network.send('unit/b/camhead/status/volatile/recording', '1');
    await eventually(() => live()[tight!.id]?.recording === 'recording');
    assert.equal((await s.run('roll-enabled-cameras')).status, 'success');
    assert.deepEqual(values(), [['a', 'Rec']]);
    // Toggle Recording flips each from its own state, using what that camera accepts.
    network.commands.length = 0;
    network.send('unit/a/camhead/status/volatile/recording', '0');
    await eventually(() => live()[wide!.id]?.recording === 'stopped');
    assert.equal((await s.run('roll-toggle-enabled-cameras')).status, 'success');
    assert.deepEqual(values().sort(), [['a', 'Rec'], ['b', 'RecToggle']]);
  } finally { await s.close(); }
});

test('the wait for a camera to report its state grows with the number of cameras in the press', async () => {
  assert.equal(feedbackTimeout(1), 15_000);
  assert.equal(feedbackTimeout(11), 20_000);
  assert.equal(feedbackTimeout(31), 30_000);
  assert.equal(feedbackTimeout(500), 60_000, 'Capped well inside the host\u2019s two minute limit');
  const s = await fleet();
  try {
    await s.f.instance.dispose();
    const network = s.networks[0]!;
    // Cameras that report after 300 ms: too late for one camera's wait here, in time for two cameras'.
    network.controls.feedbackDelay = 300;
    const f = fixture({}, { ...s.options, control: { ...s.options!.control, feedbackWait: { baseMs: 100, perCameraMs: 500, maxMs: 2000 } } }, s.f.records);
    const run = (command: string, cameraNumber?: number) => f.instance.execute(command, { controllerId: s.ids[0]!, ...(cameraNumber === undefined ? {} : { cameraNumber }) }, f.execution());
    try {
      await f.instance.start();
      await eventually(() => object(cameraControl(f).cameras)[s.plan.cameras[1]!.id]?.recording === 'stopped');
      await run('toggle-camera-enabled', 1);
      assert.equal((await run('roll-enabled-cameras')).status, 'failure', 'One camera, 100 ms');
      await delay(350);
      network.send('unit/a/camhead/status/volatile/recording', '0');
      network.send('unit/b/camhead/status/volatile/recording', '0');
      await run('toggle-camera-enabled', 2);
      await eventually(() => [0, 1].every(index => object(cameraControl(f).cameras)[s.plan.cameras[index]!.id]?.recording === 'stopped'));
      assert.equal((await run('roll-enabled-cameras')).status, 'success', 'Two cameras, 600 ms');
    } finally { await f.instance.dispose(); }
  } finally { await s.close(); }
});

test('a camera that isn\u2019t connected is sent nothing, on any command, and the others in the press still go', async () => {
  const s = await fleet();
  try {
    const live = () => object(cameraControl(s.f).cameras), network = s.networks[0]!, [wide, tight] = s.plan.cameras;
    const sent = () => network.commands.map(command => [command.topic, command.value]);
    await eventually(() => live()[wide!.id]?.online === true && live()[tight!.id]?.online === true);
    network.send('unit/a/camhead/status/persist/gain_mode', 'Native');
    network.send('unit/a/camhead/status/persist/model', 'Venice');
    network.send('unit/a/camhead/status/volatile/control', 'offline');
    await eventually(() => live()[wide!.id]?.online === false);
    await s.run('toggle-camera-enabled', 0, 1);
    for (const command of ['roll-enabled-cameras', 'stop-enabled-cameras', 'roll-toggle-enabled-cameras', 'nd-up-enabled-cameras', 'iso-down-enabled-cameras',
      'base-gain-up-enabled-cameras', 'save-white-balance-preset-enabled-cameras'] as const) {
      const result = await s.run(command);
      assert.equal(result.status, 'failure', command);
      if (result.status === 'failure') assert.match(result.message, /isn.t connected, so nothing was sent/, command);
    }
    assert.equal((await s.run('record-camera', 0, 1)).status, 'failure');
    assert.deepEqual(sent(), [], 'Nothing reached a camera that isn\u2019t connected');
    // A toggle-only camera that isn't connected can't be stopped by mistake.
    await s.run('toggle-camera-enabled', 0, 2);
    assert.equal((await s.run('roll-enabled-cameras')).status, 'failure');
    assert.deepEqual(sent(), [['unit/b/camhead/action/set/keyboard', 'RecToggle']], 'The connected camera still went');
    network.commands.length = 0;
    network.send('unit/b/camhead/status/volatile/control', 'offline');
    await eventually(() => live()[tight!.id]?.online === false);
    assert.equal((await s.run('stop-enabled-cameras')).status, 'failure');
    assert.deepEqual(sent(), []);
    // A camera that has never said it's connected counts as not connected.
    network.send('unit/c/camhead/status/persist/number', '3');
    s.plan.cameras.push({ ...wide!, id: 'quiet', elementKey: 'c', number: '3' }); await s.save();
    s.a.config.Camera.c = { Number: '3', Name: 'Quiet', Model: 'Sony - Venice-IP' };
    await eventually(() => live().quiet?.online === false);
    assert.equal((await s.run('record-camera', 0, 3)).status, 'failure');
    assert.deepEqual(sent(), []);
    // The panel works the same way.
    network.send('unit/RCP/rcp_helper/status/volatile/control', 'offline');
    await delay(20);
    assert.equal((await s.run('select-camera', 0, 1)).status, 'failure');
    assert.deepEqual(sent(), []);
    // When a camera comes back, commands go again. Nothing was held to replay.
    network.send('unit/a/camhead/status/volatile/control', 'online');
    await eventually(() => live()[wide!.id]?.online === true);
    assert.deepEqual(sent(), []);
  } finally { await s.close(); }
});

test('a connected camera that has not reported its state still gets a switch command, and a toggle-only one waits', async () => {
  const s = await fleet();
  try {
    await s.f.instance.dispose();
    const network = s.networks[0]!;
    network.controls.initialRecording = null;
    network.controls.feedback = false;
    const f = fixture({}, s.options, s.f.records), live = () => object(cameraControl(f).cameras);
    const run = (command: string, cameraNumber?: number) => f.instance.execute(command, { controllerId: s.ids[0]!, ...(cameraNumber === undefined ? {} : { cameraNumber }) }, f.execution());
    try {
      await f.instance.start();
      const [wide, tight] = s.plan.cameras;
      await eventually(() => live()[wide!.id]?.online === true && live()[tight!.id]?.online === true);
      await run('toggle-camera-enabled', 1);
      const started = Date.now();
      const start = await run('roll-enabled-cameras');
      assert.ok(start.status === 'success' && start.evidence.kind === 'response', 'Sent, and not claimed as confirmed');
      assert.ok(Date.now() - started < 5000, 'It didn\u2019t wait on a state that may never come');
      assert.deepEqual(network.commands.map(command => [command.topic, command.value]), [['unit/a/camhead/action/set/keyboard', 'Rec']]);
      await run('toggle-camera-enabled', 1); await run('toggle-camera-enabled', 2);
      network.commands.length = 0;
      assert.equal((await run('roll-enabled-cameras')).status, 'failure', 'A blind toggle could stop a rolling camera');
      assert.equal(network.commands.length, 0);
      assert.equal((await run('roll-toggle-enabled-cameras')).status, 'success', 'A toggle is what was asked for');
      assert.deepEqual(network.commands.map(command => [command.topic, command.value]), [['unit/b/camhead/action/set/keyboard', 'RecToggle']]);
    } finally { await f.instance.dispose(); }
  } finally { await s.close(); }
});

test('a connected camera with a known state is checked and confirmed, and a broker that is down sends nothing later', async () => {
  const s = await fleet();
  try {
    const live = () => object(cameraControl(s.f).cameras), network = s.networks[0]!, [wide] = s.plan.cameras;
    await eventually(() => live()[wide!.id]?.online === true);
    await s.run('toggle-camera-enabled', 0, 1);
    const start = await s.run('roll-enabled-cameras');
    assert.ok(start.status === 'success' && start.evidence.kind === 'state-confirmed');
    assert.equal(live()[wide!.id]!.message, 'Confirmed by fresh camera feedback');
    assert.equal((await s.run('roll-enabled-cameras')).status, 'success');
    assert.deepEqual(network.commands.map(command => command.value), ['Rec'], 'Already recording, so nothing more to send');
    await s.f.instance.dispose();
    const f = fixture({}, s.options, s.f.records);
    try {
      network.controls.silent = true;
      await f.instance.start();
      const count = network.commands.length;
      const refused = await f.instance.execute('stop-enabled-cameras', { controllerId: s.ids[0]! }, f.execution());
      assert.equal(refused.status, 'failure', 'Nothing can be sent without the broker');
      network.controls.silent = false;
      await eventually(() => cameraControl(f).controllers?.[s.ids[0]!] === true, 800);
      await delay(50);
      assert.equal(network.commands.length, count, 'Commands are never replayed');
    } finally { await f.instance.dispose(); }
  } finally { await s.close(); }
});

test('Record Group ALL is gone, and a row that has it saved sends nothing', async () => {
  const s = await fleet();
  try {
    assert.equal(commands.some(([id]) => String(id) === 'record-group-all'), false);
    assert.equal(manifest.actions.some(action => action.id === 'record-group-all'), false);
    const page = await s.f.instance.discoverChoices!({ version: 2, provider: 'control-actions', draft: {}, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal });
    assert.equal(page.choices.some(choice => choice.id === 'record-group-all'), false);
    assert.throws(() => parseModuleMatrixValue(matrix.fields.find(field => field.id === 'actionType')!, 'record-group-all'));
    const result = await s.f.instance.execute('camera-control', { values: { actionType: 'record-group-all', 'module.controllerId': s.ids[0]! } }, s.f.execution());
    assert.equal(result.status, 'failure');
    assert.equal(s.networks[0]!.commands.length, 0);
  } finally { await s.close(); }
});

test('a failed press does not stop the next press on that controller', async () => {
  const s = await fleet();
  try {
    await s.run('toggle-camera-enabled', 0, 1);
    // Not ready for longer than a press waits, then ready for the next one.
    s.stall(0, 400);
    const results = await Promise.all([s.run('roll-enabled-cameras'), s.run('roll-enabled-cameras')]);
    assert.deepEqual(results.map(result => result.status), ['failure', 'success'], JSON.stringify(results));
    assert.deepEqual(s.networks[0]!.commands.map(command => command.value), ['Rec']);
  } finally { await s.close(); }
});

test('a press cancelled while waiting its turn sends nothing', async () => {
  const s = await fleet();
  try {
    await s.run('toggle-camera-enabled', 0, 1);
    s.stall(0, 200);
    const abort = new AbortController();
    const first = s.run('roll-enabled-cameras'), second = s.run('stop-enabled-cameras', 0, undefined, abort.signal);
    await delay(20); abort.abort();
    assert.equal((await first).status, 'success');
    assert.equal((await second).status, 'failure');
    await delay(30);
    assert.deepEqual(s.networks[0]!.commands.map(command => command.value), ['Rec']);
  } finally { await s.close(); }
});

test('a tick made just before a press counts, and one made just after it does not', async () => {
  // With nothing watching the saved plan, each press reads it first, and that read can be slow.
  const s = await fleet({ refusePlanWatch: true });
  try {
    await delay(20);
    // The tick starts first but finishes reading the plan last.
    s.f.slowNextRead(s.f.repository.root, 100);
    const [tick, press] = await Promise.all([s.run('toggle-camera-enabled', 0, 1), s.run('roll-enabled-cameras')]);
    assert.equal(tick.status, 'success');
    assert.equal(press.status, 'success', JSON.stringify(press));
    assert.deepEqual(s.networks[0]!.commands.map(command => [command.topic, command.value]), [['unit/a/camhead/action/set/keyboard', 'Rec']]);
    // The press is still waiting on the controller when the later tick lands.
    s.stall(0, 150);
    const [stop] = await Promise.all([s.run('stop-enabled-cameras'), s.run('toggle-camera-enabled', 0, 2)]);
    assert.equal(stop.status, 'success', JSON.stringify(stop));
    assert.deepEqual(s.networks[0]!.commands.map(command => [command.topic, command.value]), [
      ['unit/a/camhead/action/set/keyboard', 'Rec'], ['unit/a/camhead/action/set/keyboard', 'Stop'],
    ]);
  } finally { await s.close(); }
});

test('a press that counted a tick whose save fails sends nothing, even if it is still waiting behind another press', async () => {
  const s = await fleet(); let release = () => {};
  try {
    await s.run('toggle-camera-enabled', 0, 1);
    s.stall(0, 150);
    // Holds this controller's queue, so the next press hasn't started when the tick fails.
    const slow = s.run('nd-up-enabled-cameras');
    await delay(20);
    release = s.f.holdWrites('camera-control');
    const tick = s.run('toggle-camera-enabled', 0, 2);
    await eventually(() => object(object(s.f.states.at(-1)).values?.cameraControl).enabled?.[s.plan.cameras[1]!.id] === true);
    const press = s.run('nd-down-enabled-cameras');
    await delay(20);
    s.f.failNextWrite('camera-control'); release();
    assert.equal((await tick).status, 'failure');
    assert.equal((await slow).status, 'success');
    assert.equal((await press).status, 'failure');
    assert.deepEqual(s.networks[0]!.commands.map(command => command.topic), ['unit/a/camhead/action/next/nd_filter']);
  } finally { release(); await s.close(); }
});

test('a tick made after a press, whose save fails, does not stop that press', async () => {
  const s = await fleet(); let release = () => {};
  try {
    await s.run('toggle-camera-enabled', 0, 1);
    s.stall(0, 150);
    const press = s.run('nd-up-enabled-cameras');
    await delay(20);
    release = s.f.holdWrites('camera-control');
    const tick = s.run('toggle-camera-enabled', 0, 2);
    await eventually(() => object(object(s.f.states.at(-1)).values?.cameraControl).enabled?.[s.plan.cameras[1]!.id] === true);
    s.f.failNextWrite('camera-control'); release();
    assert.equal((await tick).status, 'failure');
    assert.equal((await press).status, 'success');
    assert.deepEqual(s.networks[0]!.commands.map(command => command.topic), ['unit/a/camhead/action/next/nd_filter']);
  } finally { release(); await s.close(); }
});

test('page edits apply in the order they were made, even if the first is slow to start', async () => {
  // With nothing watching the saved plan, each edit reads it first, and that read can be slow.
  const s = await fleet({ refusePlanWatch: true });
  try {
    await delay(20);
    const controllerId = s.ids[0]!;
    s.f.slowNextRead(s.f.repository.root, 100);
    await Promise.all([
      s.f.call('camera-control-mutate', { requestId: 'first', mutations: [{ kind: 'all', controllerId, enabled: true }] }),
      s.f.call('camera-control-mutate', { requestId: 'second', mutations: [{ kind: 'single', controllerId, enabled: true }] }),
    ]);
    const state = await s.state();
    assert.equal(state.singleSwitch[controllerId], true);
    assert.deepEqual(s.plan.cameras.slice(0, 2).map(row => !!state.enabled[row.id]), [true, false]);
  } finally { await s.close(); }
});

/** Waits until the module has taken in the saved plan as it now stands and has nothing left to read. */
const planSettled = async (s: Awaited<ReturnType<typeof fleet>>) => {
  const root = s.f.repository.root;
  let seen = -1;
  await eventually(() => {
    if (!s.f.watchingAfter(root, s.f.records.get(root)?.revision ?? null)) return false;
    const still = s.f.requests.length === seen;
    seen = s.f.requests.length;
    return still;
  }, 600);
};
/**
 * Another editor takes the second controller and its cameras out of the plan. The rows are written here and now. The plan
 * changes when what comes back is called and the main document, the one that is watched, is written.
 */
const retireSecondController = async (s: Awaited<ReturnType<typeof fleet>>) => {
  const documents = createModuleDocumentClient(s.f.context.services!), root = await documents.read(s.f.repository.root, s.f.signal), value = object(root.value);
  const rows = async (kind: string, keep: (row: RecordValue) => boolean) => {
    const part = await documents.read(`${s.f.repository.root}-${kind}${value.cameraBank}-0`, s.f.signal), kept = (part.value as RecordValue[]).filter(keep);
    await documents.write(part, kept as never, s.f.signal);
    return kept.length;
  };
  const cameraCount = await rows('c', row => row.controller !== s.ids[1]), lanCount = await rows('l', row => row.id !== s.ids[1]);
  return () => documents.write(root, { ...value, cameraCount, lanCount } as never, s.f.signal);
};

test('a press acts on the plan in memory: a tick, Single switch, Enable All and Select camera read no saved plan first', async () => {
  const s = await fleet({ networkRows: true });
  try {
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    await planSettled(s);
    for (const [command, camera] of [['toggle-camera-enabled', 1], ['single-switch', undefined], ['enable-all-cameras', undefined], ['select-camera', 2]] as const) {
      // The press before has finished saving its tick, and the selection's own watch has caught up with it.
      await planSettled(s);
      const from = s.f.requests.length;
      const result = await s.run(command, 0, camera);
      assert.equal(result.status, 'success', command + ': ' + JSON.stringify(result));
      assert.deepEqual(s.f.planReads(from), [], command + ' read the saved plan');
      // A press that names its camera asks Hubble for nothing at all. The others save their tick afterwards.
      if (command === 'select-camera') assert.deepEqual(s.f.requests.slice(from).filter(request => request.method !== 'watch'), []);
    }
    // The presses did act: Enable All left Single switch off and both cameras on the first controller ticked.
    const state = await s.state();
    assert.equal(state.singleSwitch[s.ids[0]!], false);
    assert.deepEqual(s.plan.cameras.map(row => !!state.enabled[row.id]), [true, true, false, false]);
    assert.deepEqual(s.networks[0]!.commands.map(command => command.topic), ['unit/RCP/rcp/action/set/active_camera_number']);
  } finally { await s.close(); }
});

test('a plan saved by another editor reaches the next press through the watch, with nothing read at the press', async () => {
  const s = await fleet();
  try {
    await planSettled(s);
    const current = await s.f.repository.read(s.f.signal);
    const row = current.plan.cameras.find(row => row.device === s.ids[0] && Number(row.number) === 2)!;
    row.number = '3';
    await s.f.repository.writeOld(current.revision, current.plan, s.f.signal);
    await planSettled(s);
    const from = s.f.requests.length;
    const tick = await s.run('toggle-camera-enabled', 0, 3);
    assert.equal(tick.status, 'success', JSON.stringify(tick));
    assert.deepEqual(s.f.planReads(from), []);
    assert.equal((await s.state()).enabled[row.id], true);
    // The number it had before is no longer a camera there.
    assert.equal((await s.run('toggle-camera-enabled', 0, 2)).status, 'failure');
  } finally { await s.close(); }
});

test('a press that arrives while a reported save is still being read waits for it, and acts on the new plan', async () => {
  const s = await fleet();
  try {
    await planSettled(s);
    const root = s.f.repository.root;
    // The read of the changed plan gets as far as its camera rows and stops there.
    const retire = await retireSecondController(s), release = s.f.holdReads(root + '-c'), saved = await retire();
    await eventually(() => s.f.watchingAfter(root, saved.revision));
    const from = s.f.requests.length;
    let settled = false;
    const press = s.run('enable-all-cameras', 1).finally(() => { settled = true; });
    await delay(60);
    assert.equal(settled, false, 'the press went ahead on a plan known to be behind');
    assert.deepEqual(s.f.requests.slice(from), [], 'the press read or saved something while it waited');
    release();
    const result = await press;
    // On the plan it had before, this press would have ticked the second controller's cameras.
    assert.equal(result.status, 'failure');
    assert.match(String((result as { message?: string }).message), /Choose a named Cyanview controller/);
    // One read served the watch and the press: all that was left of it was the controllers and its closing check of the main document.
    assert.deepEqual(s.f.planReads(from), [root + '-l1-0', root]);
    assert.deepEqual((await s.state()).enabled, {});
  } finally { await s.close(); }
});

test('a reported save that can’t be read is not papered over: the press says why, and the next one acts on the new plan', async () => {
  const s = await fleet();
  try {
    await planSettled(s);
    const root = s.f.repository.root;
    // The read behind the watch fails, and so does the press's own.
    const retire = await retireSecondController(s);
    s.f.failNextReads(root + '-c', 2);
    const saved = await retire();
    await eventually(() => s.f.watchingAfter(root, saved.revision) && s.f.failedReadsLeft() === 1);
    await delay(10);
    const refused = await s.run('enable-all-cameras', 1);
    assert.equal(refused.status, 'failure');
    assert.match(String((refused as { message?: string }).message), /Simulated storage failure/);
    assert.equal(s.f.failedReadsLeft(), 0);
    // Nothing was ticked on the plan it could no longer vouch for.
    assert.deepEqual((await s.state()).enabled, {});
    const next = await s.run('enable-all-cameras', 1);
    assert.equal(next.status, 'failure');
    assert.match(String((next as { message?: string }).message), /Choose a named Cyanview controller/);
    assert.equal((await s.run('enable-all-cameras', 0)).status, 'success');
  } finally { await s.close(); }
});

test('while Hubble refuses to watch the saved plan every press reads it first, and goes back to memory once the watch holds', async () => {
  const s = await fleet();
  try {
    await planSettled(s);
    const root = s.f.repository.root;
    // The next two watches are refused: the one after this change, and the first retry.
    const retire = await retireSecondController(s);
    s.f.refusePlanWatches(2);
    const saved = await retire();
    await eventually(() => s.f.requests.filter(request => request.method === 'watch' && request.id === root).length >= 2 && !s.f.watchingAfter(root, saved.revision));
    await delay(10);
    let from = s.f.requests.length;
    assert.equal((await s.run('toggle-camera-enabled', 0, 1)).status, 'success');
    assert.deepEqual(s.f.planReads(from), [root, root + '-c1-0', root + '-l1-0', root], 'a press with nothing watching must read the saved plan');
    // A lasting refusal would be logged; two in a row are not.
    assert.equal(s.f.traces.filter(entry => object(entry).stage === 'control-plan').length, 0);
    await planSettled(s);
    from = s.f.requests.length;
    assert.equal((await s.run('toggle-camera-enabled', 0, 1)).status, 'success');
    assert.deepEqual(s.f.planReads(from), []);
  } finally { await s.close(); }
});

test('a watch that goes quiet without failing is caught: a press has the plan read again behind it, and the next press has the change', async () => {
  const s = await fleet({ planRecheckMs: 0 });
  try {
    await planSettled(s);
    const root = s.f.repository.root;
    s.f.quietWatches(root);
    const current = await s.f.repository.read(s.f.signal);
    const row = current.plan.cameras.find(row => row.device === s.ids[0] && Number(row.number) === 2)!;
    row.number = '3';
    await s.f.repository.writeOld(current.revision, current.plan, s.f.signal);
    await delay(20);
    // Nothing told the module, so this press still goes by the plan it has. It starts a read behind itself.
    const from = s.f.requests.length;
    assert.equal((await s.run('toggle-camera-enabled', 0, 3)).status, 'failure');
    await eventually(() => s.f.planReads(from).length >= 3);
    const tick = await s.run('toggle-camera-enabled', 0, 3);
    assert.equal(tick.status, 'success', JSON.stringify(tick));
    assert.equal((await s.state()).enabled[row.id], true);
  } finally { await s.close(); }
});

test('Enable All from the page says which way it goes, so a repeat keeps the result and a button still toggles', async () => {
  const s = await fleet();
  try {
    const controllerId = s.ids[0]!, flags = async () => { const { enabled } = await s.state(); return s.plan.cameras.slice(0, 2).map(row => !!enabled[row.id]); };
    const all = (requestId: string, enabled: unknown) => s.f.call('camera-control-mutate', { requestId, mutations: [{ kind: 'all', controllerId, enabled }] });
    await all('on', true); await all('on-again', true);
    assert.deepEqual(await flags(), [true, true]);
    await all('off', false); await all('off-again', false);
    assert.deepEqual(await flags(), [false, false]);
    await assert.rejects(all('invalid', 'yes'), /Enable All/);
    assert.equal((await s.run('enable-all-cameras')).status, 'success');
    assert.deepEqual(await flags(), [true, true]);
    assert.equal((await s.run('enable-all-cameras')).status, 'success');
    assert.deepEqual(await flags(), [false, false]);
  } finally { await s.close(); }
});

test('each camera shows recording state and last result without being ticked, and watching sends nothing', async () => {
  const s = await fleet();
  try {
    const [wide, tight, otherController] = s.plan.cameras;
    const live = () => object(object(object(s.f.states.at(-1)).values?.cameraControl).cameras);
    assert.equal(s.sessions.length, 2, 'One connection for each RCP and RIO, with nothing ticked');
    await eventually(() => live()[wide!.id]?.recording === 'stopped');
    assert.deepEqual(live()[wide!.id], { recording: 'stopped', available: true, message: 'Ready', online: true });
    assert.deepEqual(live()[tight!.id], { recording: 'stopped', available: true, message: 'Ready', online: true });
    await eventually(() => live()[otherController!.id]?.online === true);
    await s.run('toggle-camera-enabled', 0, 1);
    s.networks[0]!.send('unit/b/camhead/status/volatile/recording', '1');
    await eventually(() => live()[tight!.id]?.recording === 'recording');
    assert.equal(s.networks[0]!.commands.length, 0);
    assert.equal((await s.run('roll-enabled-cameras')).status, 'success');
    assert.deepEqual(live()[wide!.id], { recording: 'recording', available: true, message: 'Confirmed by fresh camera feedback', online: true });
    assert.equal((await s.run('roll-enabled-cameras')).status, 'success');
    assert.equal(live()[wide!.id]?.message, 'Camera is already recording');
    s.networks[0]!.send('unit/a/camhead/status/volatile/rec_lock', '1');
    await eventually(() => live()[wide!.id]?.message === 'Recording locked');
    s.networks[0]!.send('unit/a/camhead/status/volatile/control', 'offline');
    await eventually(() => live()[wide!.id]?.available === false);
    assert.deepEqual(live()[wide!.id], { recording: 'unknown', available: false, message: 'Camera offline', online: false });
    s.networks[0]!.disconnect();
    await eventually(() => live()[tight!.id]?.available === false);
    assert.equal(live()[tight!.id]?.recording, 'unknown');
    assert.deepEqual(s.networks[0]!.commands.map(command => command.value), ['Rec']);
  } finally { await s.close(); }
});

test('a failed press shows on the cameras it targeted, and a sent command shows while it waits', async () => {
  const s = await fleet();
  try {
    const [wide] = s.plan.cameras;
    const live = () => object(object(object(s.f.states.at(-1)).values?.cameraControl).cameras);
    await s.run('toggle-camera-enabled', 0, 1);
    await eventually(() => live()[wide!.id]?.recording === 'stopped');
    s.stall(0, 400);
    assert.equal((await s.run('roll-enabled-cameras')).status, 'failure');
    await delay(80);
    assert.match(String((await s.state()).cameras[wide!.id]?.message), /broker did not become ready/);
    s.networks[0]!.controls.feedbackDelay = 200;
    const press = s.run('roll-enabled-cameras');
    await eventually(() => live()[wide!.id]?.message === 'Sending…');
    assert.equal((await press).status, 'success');
    assert.equal(live()[wide!.id]?.message, 'Confirmed by fresh camera feedback');
    // A renumbered camera no longer inherits the old camera's result.
    s.plan.cameras[0]!.number = '2'; s.plan.cameras[0]!.dirty = ['number']; await s.save();
    await eventually(() => live()[wide!.id]?.available === false);
    assert.match(String(live()[wide!.id]?.message), /Send this camera/);
  } finally { await s.close(); }
});

test('camera traffic that changes nothing publishes nothing, and a real change publishes once', async () => {
  const s = await fleet();
  try {
    const [wide] = s.plan.cameras;
    const fields = { actionId: 'row-one', actionColumnId: 'column-one', values: { enabled: true, actionType: 'roll-enabled-cameras',
      'module.controllerId': s.ids[0]!, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    await s.run('toggle-camera-enabled', 0, 1);
    const live = () => object(object(object(s.f.states.at(-1)).values?.cameraControl).cameras);
    await eventually(() => live()[wide!.id]?.recording === 'stopped');
    await delay(30);
    const states = s.f.states.length, feedback = s.f.feedback.length;
    for (let index = 0; index < 20; index++) s.networks[0]!.send('unit/a/camhead/status/volatile/recording', '0');
    await delay(40);
    assert.equal(s.f.states.length, states);
    assert.equal(s.f.feedback.length, feedback);
    s.networks[0]!.send('unit/a/camhead/status/volatile/recording', '1');
    await eventually(() => live()[wide!.id]?.recording === 'recording');
    await delay(30);
    assert.equal(s.f.states.length, states + 1);
    assert.equal(s.f.feedback.length, feedback + 1);
    assert.equal(object(s.f.feedback.at(-1)).state, 'active');
    // A new subscription always gets its first state, even when nothing changed.
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    assert.equal(s.f.feedback.length, feedback + 2);
  } finally { await s.close(); }
});

test('a worker restart is recognisable, so an open page accepts its first state', async () => {
  const s = await fleet();
  try {
    const before = await s.state();
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 0, 1);
    const restored = fixture({}, {}, new Map(structuredClone([...s.f.records])));
    try {
      await restored.instance.start();
      const after = await restored.call('camera-control-state');
      assert.equal(typeof after.epoch, 'string');
      assert.notEqual(after.epoch, before.epoch);
    } finally { await restored.instance.dispose(); }
  } finally { await s.close(); }
});

// What the page is told about one controller over a worker's life, in order and without repeats.
const controllerHistory = (f: ReturnType<typeof fixture>, id: string) => {
  const history: unknown[] = [];
  for (const state of f.states) {
    const value = object(object(object(state).values).cameraControl).controllers?.[id];
    if (value !== undefined && history.at(-1) !== value) history.push(value);
  }
  return history;
};
const cameraControl = (f: ReturnType<typeof fixture>) => object(object(object(f.states.at(-1)).values).cameraControl);

test('after a worker restart nothing reads Offline before it has been tried, and saved status does not come back', async () => {
  const s = await fleet();
  try {
    // What an old page saved, in both directions.
    s.plan.devices[0]!.online = true; s.plan.devices[1]!.online = false;
    s.plan.cameras[0]!.online = true; s.plan.cameras[1]!.online = false;
    await s.save();
    await s.f.instance.dispose();
    const opened = [s.a.opened, s.b.opened];
    // The attempts stay out, because the brokers accept the connection and don't answer.
    for (const network of s.networks) network.controls.silent = true;
    const f = fixture({}, s.options, s.f.records);
    try {
      await f.instance.start();
      assert.ok(f.states.length > 0);
      for (const state of f.states) assert.deepEqual(object(state).values?.observations, {});
      assert.deepEqual(Object.values(cameraControl(f).controllers), [null, null]);
      assert.ok(Object.values(object(cameraControl(f).cameras)).every(row => object(row).online === null));
      const { plan } = await f.call('read-plan');
      assert.ok(plan.controllers.length && plan.cameras.length);
      for (const row of [...plan.controllers, ...plan.cameras]) assert.equal(row.online ?? (row.info ?? row.settings).online ?? null, null);
      assert.deepEqual([s.a.opened, s.b.opened], opened, 'No WebSocket');
    } finally { await f.instance.dispose(); }
  } finally { await s.close(); }
});

test('after a worker restart every RCP and RIO answers by itself over MQTT, with nothing ticked', async () => {
  const s = await fleet();
  try {
    await s.f.instance.dispose();
    const opened = [s.a.opened, s.b.opened];
    const f = fixture({}, s.options, s.f.records);
    try {
      await f.instance.start();
      const [wide, tight, other] = s.plan.cameras;
      await eventually(() => [wide, tight, other].every(row => cameraControl(f).cameras?.[row!.id]?.online === true));
      assert.deepEqual(cameraControl(f).cameras[wide!.id], { recording: 'stopped', available: true, message: 'Ready', online: true });
      assert.deepEqual(controllerHistory(f, s.ids[0]!), [null, true], 'Never Offline on the way up');
      assert.deepEqual(controllerHistory(f, s.ids[1]!), [null, true]);
      assert.deepEqual([s.a.opened, s.b.opened], opened, 'No WebSocket');
      assert.equal(s.networks[0]!.commands.length, 0, 'Watching sends nothing');
    } finally { await f.instance.dispose(); }
  } finally { await s.close(); }
});

test('a controller reads Offline only once a connection has failed, and a reconnect goes straight back', async () => {
  const s = await fleet();
  try {
    const [wide] = s.plan.cameras, id = s.ids[0]!;
    await s.f.instance.dispose();
    s.networks[0]!.controls.silent = true;
    const f = fixture({}, s.options, s.f.records);
    const live = () => cameraControl(f);
    try {
      await f.instance.start();
      assert.equal(live().controllers[id], null, 'An attempt still out is not an answer');
      assert.equal(live().cameras[wide!.id].online, null);
      assert.equal(live().cameras[wide!.id].message, 'Connecting to the controller');
      await eventually(() => live().controllers[id] === false);
      assert.equal(live().cameras[wide!.id].online, null, 'The camera itself has not reported');
      assert.equal(live().cameras[wide!.id].message, 'CyanView RCP connection timed out');
      s.networks[0]!.controls.silent = false;
      await eventually(() => live().controllers[id] === true, 800);
      await eventually(() => live().cameras[wide!.id].online === true);
      s.networks[0]!.disconnect();
      await eventually(() => live().controllers[id] === false);
      await eventually(() => live().controllers[id] === true, 800);
      assert.deepEqual(controllerHistory(f, id), [null, false, true, false, true]);
      assert.equal(s.networks[0]!.commands.length, 0);
    } finally { await f.instance.dispose(); }
  } finally { await s.close(); }
});

test('a camera reads online only from its own report, and a listed camera with no report reads offline', async () => {
  const s = await fleet();
  try {
    const base = s.plan.cameras[0]!, live = () => object(cameraControl(s.f).cameras);
    s.plan.cameras.push({ ...base, id: 'quiet', elementKey: 'c', number: '3' }, { ...base, id: 'absent', elementKey: 'd', number: '9' },
      { ...base, id: 'staged', elementKey: 'e', number: '4', dirty: ['number'] });
    await s.save();
    await eventually(() => live()[base.id]?.online === true);
    s.networks[0]!.send('unit/c/camhead/status/persist/number', '3');
    // Plugged into the RCP itself, it has no RIO to be offline.
    await eventually(() => live().quiet?.message === 'Camera offline');
    assert.deepEqual(live().quiet, { recording: 'unknown', available: false, message: 'Camera offline', online: false });
    assert.equal(live().absent.online, null);
    assert.equal(live().absent.message, 'Camera number was not found on this RCP');
    assert.equal(live().staged.online, null);
    s.networks[0]!.send('unit/c/camhead/status/volatile/control', 'online');
    await eventually(() => live().quiet?.online === true);
    s.networks[0]!.send('unit/c/camhead/status/volatile/control', 'offline');
    await eventually(() => live().quiet?.online === false);
    assert.equal(live().quiet.message, 'Camera offline');
  } finally { await s.close(); }
});

test('a camera that reports slowly still confirms, because the status wait matches CCC', async () => {
  const s = await fleet();
  try {
    s.networks[0]!.controls.feedbackDelay = 3500;
    const result = await s.run('record-camera', 0, 1);
    assert.equal(result.status, 'success', JSON.stringify(result));
    if (result.status === 'success') assert.equal(result.evidence.kind, 'state-confirmed');
    assert.equal(s.networks[0]!.commands.length, 1);
  } finally { await s.close(); }
});

test('presses on one controller act in press order while its broker is slow to answer', async () => {
  const s = await fleet();
  try {
    await s.run('toggle-camera-enabled', 0, 1);
    s.stall(0, 200);
    const results = await Promise.all([s.run('roll-enabled-cameras'), s.run('stop-enabled-cameras')]);
    assert.deepEqual(results.map(result => result.status), ['success', 'success'], JSON.stringify(results));
    assert.deepEqual(s.networks[0]!.commands.map(command => command.value), ['Rec', 'Stop']);
  } finally { await s.close(); }
});

test('a slow controller holds up neither ticks nor another controller', async () => {
  const s = await fleet();
  try {
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 1, 1);
    s.stall(0, 300);
    const slow = s.run('roll-enabled-cameras', 0);
    await delay(20);
    const started = Date.now();
    assert.equal((await s.run('toggle-camera-enabled', 0, 2)).status, 'success');
    assert.equal((await s.run('nd-up-enabled-cameras', 1)).status, 'success');
    assert.ok(Date.now() - started < 220, 'Expected no wait on the slow controller');
    assert.equal(s.networks[0]!.commands.length, 0);
    assert.equal((await slow).status, 'success');
  } finally { await s.close(); }
});

test('exposure commands retain variable ND, ISO, reported Base Gain and exact VENICE preset payloads', async () => {
  const s = await fleet();
  try {
    s.networks[0]!.controls.variableNd = true;
    await s.run('toggle-camera-enabled', 0, 1);
    assert.equal((await s.run('nd-up-enabled-cameras')).status, 'success');
    assert.equal((await s.run('nd-down-enabled-cameras')).status, 'success');
    assert.equal((await s.run('iso-up-enabled-cameras')).status, 'success');
    assert.equal((await s.run('iso-down-enabled-cameras')).status, 'success');
    assert.equal((await s.run('base-gain-up-enabled-cameras')).status, 'failure');
    s.networks[0]!.send('unit/a/camhead/status/persist/gain_mode', '3200');
    s.networks[0]!.send('unit/a/camhead/status/persist/model', 'Sony Venice'); await delay(20);
    assert.equal((await s.run('base-gain-up-enabled-cameras')).status, 'success');
    assert.equal((await s.run('base-gain-down-enabled-cameras')).status, 'success');
    assert.equal((await s.run('save-white-balance-preset-enabled-cameras')).status, 'success');
    assert.deepEqual(s.networks[0]!.commands.map(command => [command.topic, command.value]), [
      ['unit/a/camhead/action/mult/nd_filter', '2'], ['unit/a/camhead/action/mult/nd_filter', '0.5'],
      ['unit/a/camhead/action/next/master_gain', ''], ['unit/a/camhead/action/prev/master_gain', ''],
      ['unit/a/camhead/action/next/gain_mode', ''], ['unit/a/camhead/action/prev/gain_mode', ''],
      ['unit/a/camhead/action/set/keyboard', 'addWB'],
    ]);
    assert.ok(s.networks[0]!.commands.every(command => command.header === 0x32));
  } finally { await s.close(); }
});

test('Matrix execution and feedback use the same quick group and clear device feedback on disconnect', async () => {
  const s = await fleet({ secondPanel: true });
  try {
    const fields = { actionId: 'row-one', actionColumnId: 'column-one', values: { enabled: true, actionType: 'toggle-camera-enabled',
      'module.controllerId': s.ids[0]!, 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    assert.equal((await s.f.instance.execute('camera-control', fields, s.f.execution())).status, 'success');
    assert.equal(object(s.f.feedback.at(-1)).state, 'active');
    assert.equal(object(s.f.feedback.at(-1)).appearance?.backgroundColor, '#00FF00');
    const route = { ...fields, values: { ...fields.values, actionType: 'select-camera' } };
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: route }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    s.networks[0]!.send('unit/RCP/rcp/status/volatile/active_camera', 'a');
    await eventually(() => object(s.f.feedback.at(-1)).state === 'active');
    // Another RCP in its place, which the rig's second broker stands in for.
    Object.assign(s.plan.devices[0]!,{serial:'CY-RCP-1-99',base:'10.192.1.99',address:'10.192.1.99'});await s.save();
    await eventually(()=>s.sessions.at(-1)!.definition.host==='10.192.1.99'&&s.sessions.at(-1)!.snapshot().phase==='ready');
    s.networks[1]!.send('unit/RCP/rcp/status/volatile/active_camera','a');
    await eventually(()=>object(s.f.feedback.at(-1)).state==='active');
    s.networks[1]!.disconnect();
    await eventually(() => object(s.f.feedback.at(-1)).state === 'unavailable');
    assert.equal(object(s.f.feedback.at(-1)).appearance?.backgroundColor, null);
  } finally { await s.close(); }
});

test('a camera row reports its recording, state and connection as feedback triggers', async () => {
  const s = await fleet();
  try {
    const fields = { actionId: 'row-rec', actionColumnId: 'column-one', values: { enabled: true, actionType: 'record-camera',
      'module.controllerId': s.ids[0]!, 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    const triggers = () => object(object(s.f.feedback.at(-1)).appearance).triggers;
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    s.networks[0]!.send('unit/a/camhead/status/volatile/recording', '0');
    await eventually(() => JSON.stringify(triggers()) === '["online"]');
    s.networks[0]!.send('unit/a/camhead/status/volatile/recording', '1');
    await eventually(() => JSON.stringify(triggers()) === '["rolling","online"]');
    // The colour stays for hosts without triggers.
    assert.equal(object(object(s.f.feedback.at(-1)).appearance).backgroundColor, '#00FF00');
    s.networks[0]!.send('unit/a/camhead/status/volatile/control', 'offline');
    await eventually(() => JSON.stringify(triggers()) === '["offline"]');
    // With Button Feedback off nothing is reported.
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: { ...fields, values: { ...fields.values, 'module.feedbackEnabled': false } } }], { signal: s.f.signal });
    await eventually(() => triggers() === null);
    assert.equal(s.networks[0]!.commands.length, 0, 'Watching sends nothing');
  } finally { await s.close(); }
});

test('Record camera starts on a tap, stops only on a 2-second hold, and blinks Stopping until the camera has stopped', async () => {
  const s = await fleet();
  try {
    assert.ok(manifest.host?.requiredFeatures?.includes('module-matrix-hold-v1'), 'Without the hold lane a key could never stop');
    assert.deepEqual(matrix.hold, { ms: 2000, when: [{ field: 'actionType', values: ['record-camera'] }] });
    const stopping = matrix.triggers?.find(trigger => trigger.id === 'stopping');
    assert.deepEqual(stopping && [stopping.part, stopping.color, stopping.effect], ['background', '#37A65B', { kind: 'blink', cycleMs: 400 }]);
    assert.ok(matrix.triggers!.findIndex(trigger => trigger.id === 'stopping') < matrix.triggers!.findIndex(trigger => trigger.id === 'rolling'),
      'Stopping outranks Recording, which stays on until the camera reports');
    const fields = { actionId: 'row-rec', actionColumnId: 'column-one', values: { enabled: true, actionType: 'record-camera',
      'module.controllerId': s.ids[0]!, 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    const triggers = () => JSON.stringify(object(object(s.f.feedback.at(-1)).appearance).triggers);
    const seen: string[] = [];
    const network = s.networks[0]!, values = () => network.commands.map(command => command.value);
    const live = () => object(cameraControl(s.f).cameras), wide = s.plan.cameras[0]!;
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    await eventually(() => triggers() === '["online"]');
    // A tap on a stopped camera rolls it.
    assert.equal((await s.run('record-camera', 0, 1)).status, 'success');
    assert.deepEqual(values(), ['Rec']);
    await eventually(() => triggers() === '["rolling","online"]');
    // A tap on a rolling camera sends nothing and says how to stop it.
    assert.equal((await s.run('record-camera', 0, 1)).status, 'success');
    assert.deepEqual(values(), ['Rec']);
    await eventually(() => live()[wide.id]?.message === 'Recording. Hold for 2 seconds to stop');
    // The hold stops it, and the key blinks Stopping from the send until the camera reports it stopped.
    network.controls.feedbackDelay = 300;
    const check = setInterval(() => seen.push(triggers()), 5);
    try {
      const held = s.hold('record-camera', 0, 1);
      await eventually(() => triggers() === '["stopping","rolling","online"]');
      assert.deepEqual(values(), ['Rec', 'Stop']);
      const result = await held;
      assert.equal(result.status, 'success');
      if (result.status === 'success') assert.equal(result.evidence.kind, 'state-confirmed');
      await eventually(() => triggers() === '["online"]');
    } finally { clearInterval(check); }
    assert.ok(!seen.slice(seen.lastIndexOf('["stopping","rolling","online"]')).includes('["rolling","online"]'),
      'Nothing goes back to plain Recording between the blink and the stop');
    // A hold on a stopped camera rolls it, so holding a little too long still starts a take.
    network.controls.feedbackDelay = 0;
    assert.equal((await s.hold('record-camera', 0, 1)).status, 'success');
    assert.deepEqual(values(), ['Rec', 'Stop', 'Rec']);
    await eventually(() => triggers() === '["rolling","online"]');
  } finally { await s.close(); }
});

test('a camera row with no controller named rolls with its camera and stays online while any controller sees it', async () => {
  const s = await fleet();
  try {
    const fields = { actionId: 'row-any', actionColumnId: 'column-one', values: { enabled: true, actionType: 'toggle-camera-enabled',
      'module.controllerId': '', 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    const triggers = () => object(object(s.f.feedback.at(-1)).appearance).triggers;
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    for (const network of s.networks) network.send('unit/a/camhead/status/volatile/recording', '0');
    await eventually(() => JSON.stringify(triggers()) === '["online"]');
    // Rolling seen on one controller lights Recording, the way the named Record camera key does.
    s.networks[0]!.send('unit/a/camhead/status/volatile/recording', '1');
    await eventually(() => JSON.stringify(triggers()) === '["recording","online"]');
    // One controller losing the camera leaves it online through the other.
    s.networks[1]!.send('unit/a/camhead/status/volatile/control', 'offline');
    await delay(60);
    assert.deepEqual(triggers(), ['recording', 'online']);
    s.networks[0]!.send('unit/a/camhead/status/volatile/control', 'offline');
    await eventually(() => JSON.stringify(triggers()) === '["offline"]');
    assert.equal(s.networks[0]!.commands.length + s.networks[1]!.commands.length, 0, 'Watching sends nothing');
  } finally { await s.close(); }
});

test('a camera row for a camera no controller has reads Not configured, never Online from its controller being up', async () => {
  const s = await fleet();
  try {
    // Both controllers list cameras 1 and 2 only. Camera 6 is named on the first, camera 7 on none.
    const row = (id: string, actionType: string, controllerId: string, cameraNumber: number) => ({ id: 'camera-control', fields: { actionId: id, actionColumnId: 'column-one',
      values: { enabled: true, actionType, 'module.controllerId': controllerId, 'module.cameraNumber': cameraNumber, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } } });
    const rows = [row('named-6', 'toggle-camera-enabled', s.ids[0]!, 6), row('record-6', 'record-camera', s.ids[0]!, 6), row('any-7', 'toggle-camera-enabled', '', 7), row('named-1', 'toggle-camera-enabled', s.ids[0]!, 1),
      // A controller the setup doesn't have (Nov 18 2026: CY-RCP-22-108), and a Select camera key with none named.
      row('ghost-1', 'select-camera', 'CY-RCP-22-108', 1), row('loose-1', 'select-camera', '', 1)];
    const triggers = (id: string) => JSON.stringify(object(object([...s.f.feedback].reverse().find(item => object(object(item).fields).actionId === id)).appearance).triggers);
    await s.f.instance.subscribeFeedback!(rows, { signal: s.f.signal });
    await eventually(() => s.sessions.length === 2 && s.sessions.every(session => session.snapshot().phase === 'ready'));
    await eventually(() => triggers('named-1') === '["online"]');
    assert.equal(triggers('named-6'), '["not-configured"]');
    assert.equal(triggers('record-6'), '["not-configured"]');
    assert.equal(triggers('any-7'), '["not-configured"]');
    assert.equal(triggers('ghost-1'), '["not-configured"]');
    assert.equal(triggers('loose-1'), '["not-configured"]');
    // A camera that turns up on the controller follows its own report from then on.
    s.networks[0]!.send('unit/f/camhead/status/persist/number', '6');
    s.networks[0]!.send('unit/f/camhead/status/volatile/control', 'online');
    await eventually(() => triggers('named-6') === '["online"]');
    assert.equal(triggers('any-7'), '["not-configured"]');
    // A controller that drops: camera 1, plugged into it with no RIO, reads Camera offline; a number it never had stays Not configured.
    s.networks[0]!.controls.silent = true; s.networks[0]!.disconnect();
    await eventually(() => triggers('named-1') === '["offline"]');
    await eventually(() => triggers('named-6') === '["not-configured"]');
    assert.equal(s.networks[0]!.commands.length + s.networks[1]!.commands.length, 0, 'Watching sends nothing');
  } finally { await s.close(); }
});

// Run once as on a Hubble with the lane features and once as on one that hands the module no feature list: the keys' own
// path is the same on both, and only the first adds the lane's words and the dimmed rows.
for (const hostFeatures of [['module-matrix-summary-v1', 'module-matrix-cell-states-v1'], undefined] as const) test(`a camera key shows its path: RIO offline with no report, Camera offline with the RIO and no camera, then Online${hostFeatures ? '' : ' (a Hubble with no feature list)'}`, async () => {
  const s = await fleet(hostFeatures ? { hostFeatures } : {});
  const details = hostFeatures !== undefined;
  try {
    // RCP 1, Nov 18 2026: cameras 1-5 listed by number and name, their RIOs off the network, no connection report at all.
    const row = (id: string, actionType: string, controllerId: string, cameraNumber: number) => ({ id: 'camera-control', fields: { actionId: id, actionColumnId: 'column-one',
      values: { enabled: true, actionType, 'module.controllerId': controllerId, 'module.cameraNumber': cameraNumber, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } } });
    const rows = [row('named-2', 'toggle-camera-enabled', s.ids[0]!, 2), row('select-2', 'select-camera', s.ids[0]!, 2), row('any-2', 'toggle-camera-enabled', '', 2),
      row('named-1', 'toggle-camera-enabled', s.ids[0]!, 1)];
    const triggers = (id: string) => JSON.stringify(object(object([...s.f.feedback].reverse().find(item => object(object(item).fields).actionId === id)).appearance).triggers);
    // The lane's own state, on the column's subscription, and the mark on a row's Camera cell.
    const said = (id: string) => object(object([...s.f.feedback].reverse().find(item => object(object(item).fields).actionId === id)).appearance);
    const lane = () => { const lane = said('column-column-one').lane; return lane ? object(lane).attention + ' | ' + object(lane).warning : 'null'; }, staleOn = (id: string) => JSON.stringify(object(object(said(id).cells)['module.cameraNumber']).stale ?? null);
    rows.push({ id: 'camera-control', fields: { actionId: 'column-column-one', actionColumnId: 'column-one', values: { enabled: false, actionType: '' } as never } });
    const live = () => object(cameraControl(s.f).cameras), tight = s.plan.cameras.find(camera => camera.number === '2' && camera.device === s.ids[0]);
    // Camera 2 on the RCP is a REMI copy of camera 2 on the RIO, so it comes in through the RIO.
    Object.assign(tight!, { remi: { peer: 'cy-rio-1-20', selector: 'sel', connection: 'con', sourceKey: 'b', origin: { serial: 'CY-RIO-1-20', model: 'Venice-IP' } } });
    await s.save();
    await s.f.instance.subscribeFeedback!(rows, { signal: s.f.signal });
    await eventually(() => triggers('named-2') === '["online"]');
    // Every camera is reached: the lane has nothing to add and no row is dimmed.
    await eventually(() => lane() === 'null');
    assert.equal(staleOn('named-2'), 'null');
    // Both controllers reconnect and hand over what they keep: camera 2 is listed, with no report.
    for (const network of s.networks) { network.controls.unreported = ['b']; network.disconnect(); }
    await eventually(() => s.sessions.length >= 2 && s.sessions.every(session => session.snapshot().phase !== 'ready'));
    await eventually(() => s.sessions.every(session => session.snapshot().phase === 'ready'), 2000);
    // While its controller was away, the lane said so and the rows naming it were dimmed.
    const history = JSON.stringify(s.f.feedback.map(item => object(object(item).appearance)));
    if (details) {
      assert.match(history, /"attention":"1 controller offline"/);
      assert.match(history, /"module\.controllerId":\{[^}]*"stale":\{"reason":"[^"]+ is offline"\}/);
    }
    await eventually(() => triggers('named-2') === '["rio-offline"]');
    assert.equal(triggers('select-2'), '["rio-offline"]');
    assert.equal(triggers('any-2'), '["rio-offline"]', 'No controller reaches its RIO, so a row with none named reads RIO offline too');
    // The lane says so once, however many rows name the camera, and those rows are dimmed with the reason.
    if (details) {
      await eventually(() => lane() === '1 camera offline | Camera 2 offline');
      assert.equal(staleOn('named-2'), JSON.stringify({ reason: 'RIO offline' }));
      assert.equal(staleOn('select-2'), JSON.stringify({ reason: 'RIO offline' }));
    }
    assert.equal(staleOn('named-1'), 'null', 'A camera that is reached is not dimmed');
    await eventually(() => triggers('named-1') === '["online"]');
    if (tight) assert.deepEqual(live()[copyRowId(s.ids[0]!, s.ids[1] + ':camera:b')], { recording: 'unknown', available: false, message: 'RIO offline', online: false });
    // The RIO comes back with no camera on it.
    s.networks[0]!.send('unit/b/camhead/status/volatile/control', 'offline', true);
    await eventually(() => triggers('named-2') === '["offline"]');
    if (details) await eventually(() => staleOn('named-2') === JSON.stringify({ reason: 'Camera offline' }));
    if (tight) assert.equal(live()[copyRowId(s.ids[0]!, s.ids[1] + ':camera:b')]?.message, 'Camera offline');
    // A row with none named takes the furthest any controller gets: the second still has no report.
    await eventually(() => triggers('any-2') === '["offline"]');
    // The camera is plugged in.
    s.networks[0]!.send('unit/b/camhead/status/volatile/control', 'online', true);
    await eventually(() => triggers('named-2') === '["online"]');
    await eventually(() => triggers('any-2') === '["online"]');
    // Back: the lane clears and no mark is left. Nothing in this lane is ever "not sent".
    await eventually(() => lane() === 'null');
    assert.equal(staleOn('named-2'), 'null');
    assert.ok(!JSON.stringify(s.f.feedback).includes('notSent'));
    // A Hubble with no feature list is sent nothing 0.7.0 added, at any point of this run.
    if (!details) assert.ok(!/"lane"|"stale"/.test(JSON.stringify(s.f.feedback)));
    // The RIO goes again and the RCP drops its report.
    s.networks[0]!.send('unit/b/camhead/status/volatile/control', '', true);
    await eventually(() => triggers('named-2') === '["rio-offline"]');
    await eventually(() => triggers('any-2') === '["rio-offline"]');
    assert.equal(s.networks[0]!.commands.length + s.networks[1]!.commands.length, 0, 'Watching sends nothing');
  } finally { await s.close(); }
});

test('a camera with no RIO in its path never reads RIO offline', async () => {
  const s = await fleet();
  try {
    // Camera 1 is plugged into the RCP itself, as cameras 6 and 10 are into the Gateway (Nov 18 2026).
    const row = (id: string, controllerId: string) => ({ id: 'camera-control', fields: { actionId: id, actionColumnId: 'column-one',
      values: { enabled: true, actionType: 'toggle-camera-enabled', 'module.controllerId': controllerId, 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } } });
    const triggers = (id: string) => JSON.stringify(object(object([...s.f.feedback].reverse().find(item => object(object(item).fields).actionId === id)).appearance).triggers);
    const wide = s.plan.cameras.find(camera => camera.number === '1' && camera.device === s.ids[0])!;
    const live = () => object(cameraControl(s.f).cameras);
    await s.f.instance.subscribeFeedback!([row('named', s.ids[0]!)], { signal: s.f.signal });
    await eventually(() => triggers('named') === '["online"]');
    // The RCP lists it with no report: no RIO to blame, so the camera is offline.
    s.networks[0]!.controls.unreported = ['a']; s.networks[0]!.disconnect();
    await eventually(() => live()[wide.id]?.message === 'Camera offline', 2000);
    assert.equal(triggers('named'), '["offline"]');
    // The controller drops too: still Camera offline, never RIO offline.
    s.networks[0]!.controls.silent = true; s.networks[0]!.disconnect();
    await delay(400);
    assert.equal(triggers('named'), '["offline"]');
    assert.ok(!s.f.feedback.some(item => JSON.stringify(object(object(item).appearance).triggers ?? []).includes('rio-offline')), 'Never orange');
  } finally { await s.close(); }
});

test('the connection path lights the bar by default, one state at a time, and Recording rings the outline beside it', () => {
  const path = matrix.triggers!.filter(trigger => ['online', 'offline', 'rio-offline', 'not-configured'].includes(trigger.id));
  assert.deepEqual(path.map(trigger => [trigger.id, trigger.label, trigger.part, trigger.color, trigger.effect ?? null]), [
    ['online', 'Online', 'bar', '#2563EB', null], ['offline', 'Camera offline', 'bar', '#E0C829', null], ['rio-offline', 'RIO offline', 'bar', '#F97316', null],
    ['not-configured', 'Not configured', 'bar', '#8A8F98', null]]);
  for (const trigger of path) assert.deepEqual(trigger.when, [{ field: 'actionType', values: ['select-camera', 'record-camera', 'toggle-camera-enabled'] }]);
  // One Connection setting in Hubble's popup, each state saying where the path stops.
  assert.deepEqual(path.map(trigger => [trigger.group, trigger.marks?.map(mark => `${mark.label} ${mark.state}`)]), [
    [{ id: 'connection', label: 'Connection' }, ['RIO on', 'Camera on']],
    [{ id: 'connection', label: 'Connection' }, ['RIO on', 'Camera off']],
    [{ id: 'connection', label: 'Connection' }, ['RIO off', 'Camera unknown']],
    [{ id: 'connection', label: 'Connection' }, ['No camera set up unknown']]]);
  assert.ok(manifest.host && 'requiredFeatures' in manifest.host && manifest.host.requiredFeatures?.includes('module-feedback-trigger-groups-v1'));
  assert.ok(!matrix.triggers!.some(trigger => trigger.group && !path.includes(trigger)), 'Only the path is grouped');
  const recording = matrix.triggers!.find(trigger => trigger.id === 'recording');
  assert.deepEqual(recording && [recording.part, recording.effect], ['outline', { kind: 'fade', cycleMs: 2000 }]);
  assert.ok(!matrix.triggers!.some(trigger => trigger.part === 'bar' && trigger.when?.some(condition => condition.values.includes('toggle-camera-enabled')) && !path.includes(trigger)),
    'Nothing else on an Enable/Disable camera key competes with the path for the bar');
});

test('group rows report all or some of their cameras, and only their own triggers', async () => {
  const s = await fleet();
  try {
    const row = (actionType: string) => ({ actionId: `row-${actionType}`, actionColumnId: 'column-one', values: { enabled: true, actionType,
      'module.controllerId': s.ids[0]!, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } });
    const triggers = () => object(object(s.f.feedback.at(-1)).appearance).triggers;
    await s.run('toggle-camera-enabled', 0, 1);
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: row('enable-all-cameras') }], { signal: s.f.signal });
    await eventually(() => JSON.stringify(triggers()) === '["some-enabled"]');
    await s.run('toggle-camera-enabled', 0, 2);
    await eventually(() => JSON.stringify(triggers()) === '["all-enabled"]');
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: row('roll-enabled-cameras') }], { signal: s.f.signal });
    s.networks[0]!.send('unit/a/camhead/status/volatile/recording', '1');
    s.networks[0]!.send('unit/b/camhead/status/volatile/recording', '0');
    await eventually(() => JSON.stringify(triggers()) === '["some-rolling"]');
    s.networks[0]!.send('unit/b/camhead/status/volatile/recording', '1');
    await eventually(() => JSON.stringify(triggers()) === '["all-rolling"]');
    assert.equal(s.networks[0]!.commands.length, 0, 'Watching sends nothing');
  } finally { await s.close(); }
});

test('ND In, ND Out and the toggle send what RCP 1’s panel sent, only to checked cameras with ND in/out, and wait for the camera’s report', async () => {
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 0, 2);
    const none = await s.run('nd-in-enabled-cameras');
    assert.equal(none.status, 'failure');
    assert.match(String(object(none).message), /No checked camera on this controller has ND in\/out/);
    assert.equal(network.commands.length, 0, 'A camera that never reported ND in/out is sent none');
    // How an RCP holds camera 1's ND, under volatile, clear: Nov 18 2026.
    network.send('unit/a/camhead/status/volatile/nd_filter_clear', '1', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/a' && camera.ndClear === true));
    const sent = () => network.commands.map(command => [command.topic, command.value]);
    const press = async (command: string, value: string) => {
      const before = network.commands.length, result = await s.run(command);
      assert.equal(result.status, 'success', JSON.stringify(result));
      assert.equal(object(object(result).evidence).kind, 'state-confirmed', 'The camera reported the state the press asked for');
      assert.deepEqual(sent().slice(before), [['unit/a/camhead/action/set/nd_filter_clear', value]], `${command} sends ${value} to camera 1 only`);
    };
    await press('nd-in-enabled-cameras', '0');
    await press('nd-toggle-enabled-cameras', '1');
    await press('nd-toggle-enabled-cameras', '0');
    await press('nd-out-enabled-cameras', '1');
    await press('nd-out-enabled-cameras', '1');
    assert.ok(network.commands.every(command => command.header === 0x32), 'QoS 1, never retained');
    const { cameras } = await s.state();
    const [wide, tight] = s.plan.cameras.filter(row => row.device === s.ids[0]);
    assert.equal(cameras[wide!.id]!.message, 'ND out');
    assert.equal(cameras[tight!.id]!.message, 'No ND in/out on this camera');
    // A toggle brings mixed cameras the same way: in, unless every one is already in.
    network.send('unit/b/camhead/status/volatile/nd_filter_clear', '0', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/b' && camera.ndClear === false));
    const before = network.commands.length;
    assert.equal((await s.run('nd-toggle-enabled-cameras')).status, 'success');
    assert.deepEqual(sent().slice(before).sort(), [['unit/a/camhead/action/set/nd_filter_clear', '0'], ['unit/b/camhead/action/set/nd_filter_clear', '0']]);
  } finally { await s.close(); }
});

test('an ND press the camera never reports back fails as unconfirmed, and an offline camera is sent nothing', async () => {
  const s = await fleet({ ndConfirmMs: 150 });
  try {
    const network = s.networks[0]!;
    network.controls.ndFeedback = false;
    await s.run('toggle-camera-enabled', 0, 1);
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    network.send('unit/a/camhead/status/persist/nd_filter_clear', '1', true);
    await eventually(() => s.sessions[0]?.cameraObservations().some(camera => camera.address === 'unit/a' && camera.ndClear === true) === true);
    const silent = await s.run('nd-in-enabled-cameras');
    assert.equal(silent.status, 'failure');
    assert.equal(object(silent).category, 'timeout');
    assert.match(String(object(silent).message), /hasn’t reported ND in/);
    assert.deepEqual(network.commands.map(command => [command.topic, command.value]), [['unit/a/camhead/action/set/nd_filter_clear', '0']]);
    network.send('unit/a/camhead/status/volatile/control', 'offline', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/a' && camera.online === false));
    const offline = await s.run('nd-out-enabled-cameras');
    assert.equal(offline.status, 'failure');
    assert.match(String(object(offline).message), /isn't connected/);
    assert.equal(network.commands.length, 1, 'Nothing more was sent');
  } finally { await s.close(); }
});

test('ND rows light ND in when every checked camera with ND has it in, Some ND in when only some do', async () => {
  const nd = matrix.triggers!.filter(trigger => ['nd-in', 'some-nd-in'].includes(trigger.id));
  assert.deepEqual(nd.map(trigger => [trigger.id, trigger.label, trigger.part, trigger.color]), [['nd-in', 'ND in', 'background', '#37A65B'], ['some-nd-in', 'Some ND in', 'bar', '#F59E0B']]);
  for (const trigger of nd) assert.deepEqual(trigger.when, [{ field: 'actionType', values: ['nd-in-enabled-cameras', 'nd-out-enabled-cameras', 'nd-toggle-enabled-cameras'] }]);
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    const row = (actionType: string) => ({ actionId: `row-${actionType}`, actionColumnId: 'column-one', values: { enabled: true, actionType,
      'module.controllerId': s.ids[0]!, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } });
    const last = () => object(object(s.f.feedback.at(-1)).appearance);
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 0, 2);
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: row('nd-toggle-enabled-cameras') }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    // Camera 2 has no ND in/out, so camera 1 alone decides.
    network.send('unit/a/camhead/status/volatile/nd_filter_clear', '0');
    await eventually(() => JSON.stringify(last().triggers) === '["nd-in"]');
    network.send('unit/b/camhead/status/volatile/nd_filter_clear', '1');
    await eventually(() => JSON.stringify(last().triggers) === '["some-nd-in"]');
    network.send('unit/b/camhead/status/volatile/nd_filter_clear', '0');
    await eventually(() => JSON.stringify(last().triggers) === '["nd-in"]');
    network.send('unit/a/camhead/status/volatile/nd_filter_clear', '1');
    network.send('unit/b/camhead/status/volatile/nd_filter_clear', '1');
    await eventually(() => JSON.stringify(last().triggers) === '[]');
    // An ND Out key is on when every camera is clear, for hosts that colour by state.
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: row('nd-out-enabled-cameras') }], { signal: s.f.signal });
    await eventually(() => last().backgroundColor === '#00FF00');
    assert.equal(network.commands.length, 0, 'Watching sends nothing');
  } finally { await s.close(); }
});

test('Camera Priority from Camera Configuration sets each camera’s proc_priority as the panel does, and waits for its report', async () => {
  const s = await fleet({ ndConfirmMs: 300 });
  try {
    const network = s.networks[0]!;
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    const [wide, tight] = s.plan.cameras.filter(row => row.device === s.ids[0]);
    const send = async (cameraFirst: boolean, ...rows: RecordValue[]) => object(await s.f.call('camera-priority-send', { items: rows.map(row => ({ cameraId: row.id, cameraFirst })) })).results as { cameraId: string; ok: boolean; message: string }[];
    // A camera that reports no priority is sent nothing.
    assert.deepEqual(await send(true, wide!), [{ cameraId: wide!.id, ok: false, message: 'This camera hasn’t reported a post processor priority', later: true }]);
    assert.equal(network.commands.length, 0);
    // What every camera on RCP 22-108 reported (Dec 7 2026): 4, the post processor first.
    network.send('unit/a/camhead/status/volatile/proc_priority', '4', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/a' && camera.procPriority === 4));
    assert.equal(object(object(object(await s.state()).cameras)[wide!.id]).priority, 'post');
    const sent = () => network.commands.map(command => [command.topic, command.value]);
    assert.deepEqual(await send(true, wide!), [{ cameraId: wide!.id, ok: true, message: 'Camera has priority' }]);
    assert.deepEqual(sent(), [['unit/a/camhead/action/set/proc_priority', '0']]);
    assert.equal(object(object(object(await s.state()).cameras)[wide!.id]).priority, 'camera');
    assert.deepEqual(await send(false, wide!), [{ cameraId: wide!.id, ok: true, message: 'Post has priority' }]);
    assert.deepEqual(sent().at(-1), ['unit/a/camhead/action/set/proc_priority', '4']);
    // On keeps the post processor in use, and bit 0 as the camera has it; Off only puts the post processor first.
    network.send('unit/a/camhead/status/volatile/proc_priority', '7', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/a' && camera.procPriority === 7));
    await send(true, wide!);
    assert.deepEqual(sent().at(-1), ['unit/a/camhead/action/set/proc_priority', '1']);
    await send(false, wide!);
    assert.deepEqual(sent().at(-1), ['unit/a/camhead/action/set/proc_priority', '5']);
    assert.ok(network.commands.every(command => command.header === 0x32), 'QoS 1, never retained');
    // All at once: each camera gets its own number, and one that doesn't confirm says so.
    network.send('unit/b/camhead/status/persist/proc_priority', '4', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/b' && camera.procPriority === 4));
    network.controls.ndFeedback = false;
    const both = await send(true, wide!, tight!);
    assert.deepEqual(both.map(result => [result.ok, result.message]), [[false, 'The camera hasn’t reported the new priority'], [false, 'The camera hasn’t reported the new priority']]);
    assert.deepEqual(sent().slice(-2).sort(), [['unit/a/camhead/action/set/proc_priority', '1'], ['unit/b/camhead/action/set/proc_priority', '0']]);
  } finally { await s.close(); }
});

test('a Camera Priority chosen before a camera is online is put on it when it reports in, once, and the panel may change it after', async () => {
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    const [wide, tight] = s.plan.cameras.filter(row => row.device === s.ids[0]);
    const sent = () => network.commands.map(command => [command.topic, command.value]);
    // Chosen while neither camera has reported a priority: saved with the plan, and nothing is sent.
    const current = await s.f.repository.read(s.f.signal);
    await s.f.call('save-plan', { revision: current.revision, plan: { ...current.plan, cameras: current.plan.cameras.map(row => row.id === wide!.id ? { ...row, priority: 'camera' } : row.id === tight!.id ? { ...row, priority: 'post' } : row) } });
    await delay(100);
    assert.deepEqual(sent(), []);
    // Wide comes up with the post processor first: it is given the camera first. Tight is already as chosen.
    network.send('unit/a/camhead/status/persist/proc_priority', '4', true);
    network.send('unit/b/camhead/status/persist/proc_priority', '4', true);
    await eventually(() => network.commands.length > 0);
    await delay(100);
    assert.deepEqual(sent(), [['unit/a/camhead/action/set/proc_priority', '0']]);
    // The operator puts the post processor first on the panel afterwards: Hubble leaves it.
    network.send('unit/a/camhead/status/persist/proc_priority', '0', true);
    network.send('unit/a/camhead/status/persist/proc_priority', '4', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/a' && camera.procPriority === 4));
    await delay(100);
    assert.equal(network.commands.length, 1);
  } finally { await s.close(); }
});

test('a camera this Hubble creates takes Camera Priority from Defaults once it reports in, and one already set that way is sent nothing', async () => {
  const s = await fleet({ networkRows: true });
  try {
    const network = s.networks[0]!;
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    const create = async (id: string, number: string) => {
      await s.f.edit(plan => edit.assign(edit.addCamera(plan, { id, number, name: 'New ' + number, settings: { model: 'Venice-IP', ip: '', port: '', login: '', password: '', lens: 'None', lensPort: 'None' }, type: 'RCP' }), id, s.ids[0]!));
      const sent = await s.f.send({ cameras: [id] });
      assert.deepEqual(sent.failed, {});
      assert.equal(sent.plan.cameras.find(row => row.id === id)!.confirmed!.controller, s.ids[0]);
    };
    // Defaults as a workspace starts: the post processor first. The new camera comes up with the camera first.
    await create('new-3', '3');
    for (const [field, value] of [['number', '3'], ['proc_priority', '0']] as const) network.send('unit/c/camhead/status/persist/' + field, value, true);
    network.send('unit/c/camhead/status/volatile/control', 'online', true);
    await eventually(() => network.commands.some(command => command.topic === 'unit/c/camhead/action/set/proc_priority'));
    assert.deepEqual(network.commands.map(command => [command.topic, command.value]), [['unit/c/camhead/action/set/proc_priority', '4']]);
    // Already the post processor first: nothing to send.
    await create('new-4', '4');
    for (const [field, value] of [['number', '4'], ['proc_priority', '4']] as const) network.send('unit/d/camhead/status/persist/' + field, value, true);
    network.send('unit/d/camhead/status/volatile/control', 'online', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/d' && camera.procPriority === 4 && camera.online === true));
    await delay(100);
    assert.equal(network.commands.length, 1);
    // Cameras already in the project are never touched by it.
    network.send('unit/a/camhead/status/volatile/proc_priority', '0', true);
    await delay(100);
    assert.equal(network.commands.length, 1);
  } finally { await s.close(); }
});

test('Base Gain Up and Down work on a camera an RCP reports, and leave out a camera with no base gain', async () => {
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 0, 2);
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    // RCP 1 holds camera 1's base gain under volatile only (Nov 18 2026), which Base Gain refused before 0.1.84.
    network.send('unit/a/camhead/status/volatile/gain_mode', 'High', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/a' && camera.baseGain === 'High'));
    const down = await s.run('base-gain-down-enabled-cameras');
    assert.equal(down.status, 'success', JSON.stringify(down));
    assert.deepEqual(network.commands.map(command => [command.topic, command.value]), [['unit/a/camhead/action/prev/gain_mode', '']],
      'What RCP 1’s panel sent for Low, and nothing to camera 2, which reports no base gain');
    const { cameras } = await s.state();
    const tight = s.plan.cameras.find(row => row.device === s.ids[0] && row.elementKey === 'b');
    assert.equal(cameras[tight!.id]!.message, 'No base gain on this camera');
    network.send('unit/b/camhead/status/volatile/gain_mode', 'Low');
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.address === 'unit/b' && camera.baseGain === 'Low'));
    assert.equal((await s.run('base-gain-up-enabled-cameras')).status, 'success');
    assert.deepEqual(network.commands.slice(1).map(command => [command.topic, command.value]).sort(),
      [['unit/a/camhead/action/next/gain_mode', ''], ['unit/b/camhead/action/next/gain_mode', '']]);
  } finally { await s.close(); }
});

test('Base Gain keys light High base, Low base, or Mixed base when the checked cameras differ', async () => {
  const declared = matrix.triggers!.filter(trigger => trigger.id.startsWith('base-'));
  assert.deepEqual(declared.map(trigger => [trigger.id, trigger.label, trigger.part, trigger.color, trigger.when?.[0]?.values]), [
    ['base-high', 'High base', 'background', '#37A65B', ['base-gain-up-enabled-cameras']],
    ['base-low', 'Low base', 'background', '#37A65B', ['base-gain-down-enabled-cameras']],
    ['base-mixed', 'Mixed base', 'bar', '#F59E0B', ['base-gain-up-enabled-cameras', 'base-gain-down-enabled-cameras']]]);
  assert.ok(matrix.triggers!.length > 16 && manifest.host && 'requiredFeatures' in manifest.host
    && manifest.host.requiredFeatures?.includes('module-feedback-triggers-64-v1'), 'More than 16 states needs a host that takes them');
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    const row = (actionType: string) => ({ actionId: `row-${actionType}`, actionColumnId: 'column-one', values: { enabled: true, actionType,
      'module.controllerId': s.ids[0]!, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } });
    const triggers = () => JSON.stringify(object(object(s.f.feedback.at(-1)).appearance).triggers);
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 0, 2);
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: row('base-gain-down-enabled-cameras') }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    // Camera 2 reports no base gain, so camera 1 alone decides.
    network.send('unit/a/camhead/status/volatile/gain_mode', 'Low');
    await eventually(() => triggers() === '["base-low"]');
    network.send('unit/b/camhead/status/volatile/gain_mode', 'High');
    await eventually(() => triggers() === '["base-mixed"]');
    network.send('unit/a/camhead/status/volatile/gain_mode', 'High');
    await eventually(() => triggers() === '[]');
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields: row('base-gain-up-enabled-cameras') }], { signal: s.f.signal });
    await eventually(() => triggers() === '["base-high"]');
    assert.equal(network.commands.length, 0, 'Watching sends nothing');
  } finally { await s.close(); }
});

test('White Balance asks HubDash for a temperature and tint for the enabled cameras, and sends nothing on the press', async () => {
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 0, 2);
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    // How RCP 1 reports a Burano (camera 1) and a camera with no tint.
    network.send('unit/a/camhead/status/volatile/wb_temp', '4560', true);
    network.send('unit/a/camhead/status/volatile/wb_tint', '0.99', true);
    network.send('unit/b/camhead/status/volatile/wb_temp', '3200', true);
    await eventually(() => s.sessions[0]!.cameraObservations().filter(camera => camera.wbTemp !== null).length === 2);
    const pressed = await s.run('wb-dialog-enabled-cameras');
    assert.equal(pressed.status, 'success', JSON.stringify(pressed));
    assert.equal(object(object(pressed).evidence).summary, 'Asked HubDash for a white balance for 2 enabled cameras');
    assert.equal(network.commands.length, 0, 'The press only asks');
    assert.equal(s.f.events.length, 1);
    const { channel, value } = s.f.events[0]!;
    assert.equal(channel, 'host.prompt.v1');
    const prompt = ModulePromptSchema.parse(value);
    assert.equal(prompt.title, 'White Balance');
    assert.equal(prompt.update, false);
    assert.match(prompt.description!, /^Cyanview · .+ · 2 enabled cameras$/u);
    assert.deepEqual(prompt.fields.map(field => [field.id, field.default, field.min, field.max, field.optional]), [
      ['temperature', 4560, 2000, 15000, false], ['tint', 99, -99, 99, true]]);
    assert.deepEqual(prompt.table!.rows.map(row => [row.number, row.now, row.tint]), [['1', '4560 K', '+99'], ['2', '3200 K', 'none']]);
    assert.deepEqual(prompt.notes, ['Camera 2 has no tint, so it gets the temperature only.']);
    assert.equal(prompt.submitLabel, 'Send to 2 cameras');
    assert.equal(prompt.answer.actionId, 'wb-dialog-enabled-cameras');
    // Pressed again, it asks for the same dialog again, which Hubble brings to the front.
    await s.run('wb-dialog-enabled-cameras');
    assert.equal(object(s.f.events[1]!.value).key, prompt.key);
    assert.notEqual(object(s.f.events[1]!.value).update, true);
  } finally { await s.close(); }
});

test('the White Balance answer moves each camera by the difference with the RCP panel\'s own commands, and waits for its report', async () => {
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    network.controls.wb = { a: { temp: 4560, tint: 0.99 }, b: { temp: 3200, tint: null } };
    await s.run('toggle-camera-enabled', 0, 1);
    await s.run('toggle-camera-enabled', 0, 2);
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    network.send('unit/a/camhead/status/volatile/wb_temp', '4560', true);
    network.send('unit/a/camhead/status/volatile/wb_tint', '0.99', true);
    network.send('unit/b/camhead/status/volatile/wb_temp', '3200', true);
    await eventually(() => s.sessions[0]!.cameraObservations().filter(camera => camera.wbTemp !== null).length === 2);
    await s.run('wb-dialog-enabled-cameras');
    const prompt = ModulePromptSchema.parse(s.f.events.at(-1)!.value);
    const answer = (values: Record<string, number>) => s.f.instance.execute(prompt.answer.actionId,
      { ...(prompt.answer.fields as Record<string, never>), prompt: values }, s.f.execution());
    const result = await answer({ temperature: 4300, tint: -12 });
    assert.equal(result.status, 'success', JSON.stringify(result));
    assert.equal(object(object(result).evidence).kind, 'state-confirmed');
    assert.deepEqual(network.commands.map(command => [command.topic, command.value]).sort(), [
      ['unit/a/camhead/action/add/wb_temp', '-260'],
      ['unit/a/camhead/action/add/wb_tint', '-1.110000'],
      ['unit/b/camhead/action/add/wb_temp', '1100'],
    ]);
    const { cameras } = await s.state();
    const [wide, tight] = s.plan.cameras.filter(row => row.device === s.ids[0]);
    assert.equal(cameras[wide!.id]!.message, '4300 K, tint -12');
    assert.equal(cameras[tight!.id]!.message, '4300 K');
    // Already there: nothing more is sent.
    const before = network.commands.length;
    assert.equal(object(object(await answer({ temperature: 4300, tint: -12 })).evidence).kind, 'state-confirmed');
    assert.equal(network.commands.length, before);
    // Tint left empty leaves it alone.
    await answer({ temperature: 5600 });
    assert.deepEqual(network.commands.slice(before).map(command => [command.topic, command.value]).sort(), [
      ['unit/a/camhead/action/add/wb_temp', '1300'], ['unit/b/camhead/action/add/wb_temp', '1300']]);
    const outOfRange = await answer({ temperature: 90000 });
    assert.equal(outOfRange.status, 'failure');
    assert.match(String(object(outOfRange).message), /Temperature must be from 2000 to 15000 K/u);
  } finally { await s.close(); }
});

test('White Balance says so when the camera never reports back, and on a Hubble that can\'t show its dialog', async () => {
  const s = await fleet({ whiteBalanceConfirmMs: 150 });
  try {
    const network = s.networks[0]!;
    network.controls.wbFeedback = false;
    await s.run('toggle-camera-enabled', 0, 1);
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    network.send('unit/a/camhead/status/volatile/wb_temp', '4560', true);
    await eventually(() => s.sessions[0]!.cameraObservations().some(camera => camera.wbTemp === 4560));
    const silent = await s.f.instance.execute('wb-dialog-enabled-cameras', { controllerId: s.ids[0]!, prompt: { temperature: 5600 } }, s.f.execution());
    assert.equal(silent.status, 'failure');
    assert.match(String(object(silent).message), /hasn’t reported the new colour temperature/u);
    delete (s.f.context as { publishEvent?: unknown }).publishEvent;
    const old = await s.run('wb-dialog-enabled-cameras');
    assert.equal(old.status, 'failure');
    assert.match(String(object(old).message), /update Hubble/u);
  } finally { await s.close(); }
});

test('an open White Balance dialog follows the cameras checked and what they report, and stops after Send', async () => {
  const s = await fleet();
  try {
    const network = s.networks[0]!;
    network.controls.wb = { a: { temp: 4560, tint: 0.99 }, b: { temp: 3200, tint: null } };
    await s.run('toggle-camera-enabled', 0, 1);
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    network.send('unit/a/camhead/status/volatile/wb_temp', '4560', true);
    network.send('unit/a/camhead/status/volatile/wb_tint', '0.99', true);
    network.send('unit/b/camhead/status/volatile/wb_temp', '3200', true);
    await eventually(() => s.sessions[0]!.cameraObservations().filter(camera => camera.wbTemp !== null).length === 2);
    await s.run('wb-dialog-enabled-cameras');
    const opened = ModulePromptSchema.parse(s.f.events.at(-1)!.value);
    assert.equal(opened.submitLabel, 'Send to 1 camera');
    const refreshes = () => s.f.events.slice(1).map(event => ModulePromptSchema.parse(event.value));
    // Camera 2 is checked while the dialog is open: the dialog refreshes in place to send to both.
    await s.run('toggle-camera-enabled', 0, 2);
    await eventually(() => refreshes().at(-1)?.submitLabel === 'Send to 2 cameras');
    const both = refreshes().at(-1)!;
    assert.equal(both.update, true);
    assert.equal(both.key, opened.key);
    assert.match(both.description!, / · 2 enabled cameras$/u);
    assert.deepEqual(both.table!.rows.map(row => [row.number, row.now]), [['1', '4560 K'], ['2', '3200 K']]);
    assert.deepEqual(both.notes, ['Camera 2 has no tint, so it gets the temperature only.']);
    // A camera reporting a new value refreshes it too, and nothing changed sends nothing.
    network.send('unit/b/camhead/status/volatile/wb_temp', '3300', true);
    await eventually(() => refreshes().at(-1)?.table?.rows[1]?.now === '3300 K');
    const settled = s.f.events.length;
    await delay(60);
    assert.equal(s.f.events.length, settled);
    // Every camera cleared: the dialog stays, keeping its last fields, with nothing to send to.
    await s.run('toggle-camera-enabled', 0, 2);
    await s.run('toggle-camera-enabled', 0, 1);
    await eventually(() => refreshes().at(-1)?.submitLabel === 'Send to 0 cameras');
    assert.deepEqual(refreshes().at(-1)!.fields.map(field => field.id), ['temperature', 'tint']);
    await s.run('toggle-camera-enabled', 0, 1);
    await eventually(() => refreshes().at(-1)?.submitLabel === 'Send to 1 camera');
    // After Send, checking cameras refreshes nothing.
    const sent = await s.f.instance.execute(opened.answer.actionId, { ...(opened.answer.fields as Record<string, never>), prompt: { temperature: 4560 } }, s.f.execution());
    assert.equal(sent.status, 'success', JSON.stringify(sent));
    const afterSend = s.f.events.length;
    await s.run('toggle-camera-enabled', 0, 2);
    await delay(60);
    assert.equal(s.f.events.length, afterSend);
  } finally { await s.close(); }
});

test('Select camera lights as soon as the controller acknowledges, and the RCP report confirms or corrects it', async () => {
  const s = await fleet({ selectHoldMs: 300 });
  try {
    const fields = { actionId: 'row-select', actionColumnId: 'column-one', values: { enabled: true, actionType: 'select-camera',
      'module.controllerId': s.ids[0]!, 'module.cameraNumber': 1, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    const triggers = () => object(object(s.f.feedback.at(-1)).appearance).triggers as string[] | null;
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    assert.ok(!triggers()?.includes('selected'));
    // The RCP hasn't reported anything yet, but the press shows straight away.
    assert.equal((await s.run('select-camera', 0, 1)).status, 'success');
    assert.ok(triggers()?.includes('selected'), JSON.stringify(triggers()));
    // With no report the hold runs out and the key goes back to what the RCP last said.
    await eventually(() => !triggers()?.includes('selected'));
    // The RCP's own report decides from then on.
    s.networks[0]!.send('unit/RCP/rcp/status/volatile/active_camera', 'a');
    await eventually(() => triggers()?.includes('selected') === true);
    // A press for another camera that the RCP then reports elsewhere follows the report at once.
    assert.equal((await s.run('select-camera', 0, 2)).status, 'success');
    s.networks[0]!.send('unit/RCP/rcp/status/volatile/active_camera', 'a');
    await delay(50);
    assert.ok(triggers()?.includes('selected'), 'The report of camera 1 wins over the press for camera 2');
  } finally { await s.close(); }
});

test('Select group Custom sends the Camera cell’s group to the RCP panel, lights while the panel reports it, and Deselect group leaves it', async () => {
  const s = await fleet({ selectHoldMs: 300 });
  try {
    const fields = { actionId: 'row-group', actionColumnId: 'column-one', values: { enabled: true, actionType: 'select-group',
      'module.controllerId': s.ids[0]!, 'module.cameraNumber': 'All', 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    const latest = () => object(s.f.feedback.filter(item => object(object(item).fields).actionId === 'row-group').at(-1));
    const triggers = () => object(latest().appearance).triggers as string[] | null;
    const sent = () => s.networks[0]!.commands.filter(command => command.topic.endsWith('/group')).map(command => [command.topic, command.value]);
    const matrixPress = (actionType: string, group?: string) => s.f.instance.execute('camera-control', { values: { enabled: true, actionType,
      'module.controllerId': s.ids[0]!, ...(group === undefined ? {} : { 'module.cameraNumber': group }) } }, s.f.execution());
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    // The panel doesn't retain its group, so until it reports one the key can't say.
    await eventually(() => latest().state === 'unavailable');
    assert.ok(!triggers()?.includes('selected'));

    // The press is the panel's own topic, as RCP 22-108 reported group All when its operator picked it.
    const selected = await matrixPress('select-group', ' All ');
    assert.equal(selected.status, 'success', JSON.stringify(selected));
    assert.deepEqual(sent(), [['unit/RCP/rcp/action/set/group', 'All']]);
    assert.equal(s.networks[0]!.commands.at(-1)!.header & 1, 0, 'A command is never retained');
    assert.ok(triggers()?.includes('selected'), JSON.stringify(triggers()));
    // The panel's report keeps it lit after the hold runs out.
    await delay(400);
    assert.ok(triggers()?.includes('selected'), 'The panel reported group All');
    assert.equal(s.sessions[0]!.snapshot().activeGroup, 'All');

    // Deselect group sends an empty group, which the panel takes as none.
    assert.equal((await s.run('deselect-group', 0)).status, 'success');
    assert.deepEqual(sent().at(-1), ['unit/RCP/rcp/action/set/group', '']);
    await eventually(() => latest().state === 'inactive' && !triggers()?.includes('selected'));
    assert.equal(s.sessions[0]!.snapshot().activeGroup, '');

    // A group picked on the panel itself is followed too.
    s.networks[0]!.send('unit/RCP/rcp/status/volatile/group', 'All');
    await eventually(() => triggers()?.includes('selected') === true);
    s.networks[0]!.send('unit/RCP/rcp/status/volatile/group', '1');
    await eventually(() => latest().state === 'inactive');

    // The Advanced action names its group in its own field.
    assert.equal((await s.f.instance.execute('select-group', { controllerId: s.ids[0]!, group: '1' }, s.f.execution())).status, 'success');
    assert.deepEqual(sent().at(-1), ['unit/RCP/rcp/action/set/group', '1']);
    // A group named by a number, typed in the Camera cell, is that number's text.
    assert.equal((await matrixPress('select-group', 2 as unknown as string)).status, 'success');
    assert.deepEqual(sent().at(-1), ['unit/RCP/rcp/action/set/group', '2']);
    // Select group All needs no name.
    assert.equal((await matrixPress('select-group-all')).status, 'success');
    assert.deepEqual(sent().at(-1), ['unit/RCP/rcp/action/set/group', 'All']);
    // A key set up on 0.6.15 kept its group in a Group cell, which still works.
    assert.equal((await s.f.instance.execute('camera-control', { values: { enabled: true, actionType: 'select-group', 'module.controllerId': s.ids[0]!, 'module.cameraNumber': null, 'module.group': '1' } }, s.f.execution())).status, 'success');
    assert.deepEqual(sent().at(-1), ['unit/RCP/rcp/action/set/group', '1']);
    // The Camera cell shows the group, not a camera of that number.
    await eventually(() => object(object(latest().appearance).cells)['module.cameraNumber']?.label === 'Group All');

    // The panel keeps 15 characters, so a longer name, or none, is refused and nothing goes.
    const before = s.networks[0]!.commands.length;
    for (const group of ['x'.repeat(16), '', '   ']) {
      const refused = await matrixPress('select-group', group);
      assert.equal(refused.status, 'failure', group);
      assert.match(String((refused as { message?: string }).message), /up to 15 characters|Enter the group/);
    }
    assert.equal((await matrixPress('select-group', 'A/B')).status, 'failure', 'A group name never carries a topic separator');
    assert.equal(s.networks[0]!.commands.length, before);
  } finally { await s.close(); }
});

test('Toggle group selects the group, deselects it once the panel is in it, and lights while it is', async () => {
  const s = await fleet({ selectHoldMs: 300 });
  try {
    const fields = { actionId: 'row-toggle', actionColumnId: 'column-one', values: { enabled: true, actionType: 'toggle-group',
      'module.controllerId': s.ids[0]!, 'module.cameraNumber': 'All', 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
    const latest = () => object(s.f.feedback.filter(item => object(object(item).fields).actionId === 'row-toggle').at(-1));
    const triggers = () => object(latest().appearance).triggers as string[] | null;
    const sent = () => s.networks[0]!.commands.filter(command => command.topic.endsWith('/group')).map(command => command.value);
    const toggle = (group = 'All') => s.f.instance.execute('camera-control', { values: { enabled: true, actionType: 'toggle-group',
      'module.controllerId': s.ids[0]!, 'module.cameraNumber': group } }, s.f.execution());
    await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    // The panel hasn't said which group it is in, so the first press selects.
    assert.equal((await toggle()).status, 'success');
    assert.deepEqual(sent(), ['All']);
    assert.ok(triggers()?.includes('selected'), JSON.stringify(triggers()));
    // The panel now reports All, so the next press deselects, and the key goes dark at once.
    await eventually(() => s.sessions[0]!.snapshot().activeGroup === 'All');
    assert.equal((await toggle()).status, 'success');
    assert.deepEqual(sent(), ['All', '']);
    assert.ok(!triggers()?.includes('selected'), JSON.stringify(triggers()));
    // Two presses in a row, before the panel answers either, still alternate: each reads the one before it.
    s.networks[0]!.controls.groupFeedback = false;
    await Promise.all([toggle(), toggle()]);
    assert.deepEqual(sent(), ['All', '', 'All', '']);
    s.networks[0]!.controls.groupFeedback = true;
    // In another group, Toggle group All selects All rather than leaving that group.
    s.networks[0]!.send('unit/RCP/rcp/status/volatile/group', '1');
    await eventually(() => s.sessions[0]!.snapshot().activeGroup === '1');
    await delay(350);
    assert.equal((await toggle()).status, 'success');
    assert.deepEqual(sent().at(-1), 'All');
    await eventually(() => triggers()?.includes('selected') === true);
    // The Advanced action toggles the group in its own field.
    assert.equal((await s.f.instance.execute('toggle-group', { controllerId: s.ids[0]!, group: 'All' }, s.f.execution())).status, 'success');
    assert.deepEqual(sent().at(-1), '');
  } finally { await s.close(); }
});

for (const switchOrder of ['camera-first', 'group-first'] as const)
  test(`Select camera keeps the RCP in its group: the group goes back once the panel has switched (${switchOrder})`, async () => {
    const s = await fleet({ selectHoldMs: 300, groupRestoreWaitMs: 800, groupSettleMs: 40 });
    try {
      const network = s.networks[0]!;
      // As a Cyanview RCP does: a camera change lands a moment after the command and takes the panel out of its group.
      Object.assign(network.controls, { panelSwitch: true, switchDelay: 30, switchOrder });
      const fields = { actionId: 'row-all', actionColumnId: 'column-one', values: { enabled: true, actionType: 'select-group-all',
        'module.controllerId': s.ids[0]!, 'module.feedbackEnabled': true, 'module.feedbackColor': '#333333 | #00FF00' } };
      const keyFeedback = () => s.f.feedback.filter(item => object(object(item).fields).actionId === 'row-all');
      const lit = (item: unknown) => ((object(object(item).appearance).triggers as string[] | null) ?? []).includes('selected');
      const groupSends = () => network.commands.filter(command => command.topic === 'unit/RCP/rcp/action/set/group').map(command => command.value);
      const press = (actionType: string, extra: Record<string, unknown> = {}) => s.f.instance.execute('camera-control', { values: { enabled: true, actionType,
        'module.controllerId': s.ids[0]!, ...extra } }, s.f.execution());
      await s.f.instance.subscribeFeedback!([{ id: 'camera-control', fields }], { signal: s.f.signal });
      await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');

      assert.equal((await press('select-group-all')).status, 'success');
      await eventually(() => network.group === 'All' && s.sessions[0]!.snapshot().activeGroup === 'All');
      const from = keyFeedback().length;
      // Select camera 2: the panel switches, leaves group All, and Hubble puts it back.
      assert.equal((await press('select-camera', { 'module.cameraNumber': 2 })).status, 'success');
      await eventually(() => groupSends().length === 2 && network.group === 'All' && s.sessions[0]!.snapshot().activeGroup === 'All', 400);
      assert.equal(network.controls.activeCamera, 'b');
      const order = network.commands.map(command => command.topic.split('/').at(-1));
      assert.deepEqual(order.slice(-2), ['active_camera_number', 'group'], 'The group goes after the camera');
      await delay(120);
      assert.equal(network.group, 'All', 'The group sent after the switch stays');
      assert.ok(keyFeedback().slice(from).every(lit), 'The Select group All key stays lit while the panel switches');

      // The camera already selected changes nothing on the panel, so the group isn't sent again.
      assert.equal((await press('select-camera', { 'module.cameraNumber': 2 })).status, 'success');
      await delay(150);
      assert.equal(groupSends().length, 2);

      // A custom group stays only for a camera in it: camera 1 is in group 1, camera 2 isn't.
      network.send('unit/a/camhead/status/volatile/groups', 'All,1');
      network.send('unit/b/camhead/status/volatile/groups', 'All');
      await eventually(() => s.sessions[0]!.cameraGroupsOf('unit/b')?.length === 1);
      assert.equal((await press('select-group', { 'module.cameraNumber': '1' })).status, 'success');
      await eventually(() => network.group === '1' && s.sessions[0]!.snapshot().activeGroup === '1');
      assert.equal((await press('select-camera', { 'module.cameraNumber': 1 })).status, 'success');
      await eventually(() => groupSends().at(-1) === '1' && groupSends().length === 4 && network.group === '1' && network.controls.activeCamera === 'a', 400);
      assert.equal((await press('select-camera', { 'module.cameraNumber': 2 })).status, 'success');
      await eventually(() => network.controls.activeCamera === 'b' && network.group === '');
      await delay(150);
      assert.equal(groupSends().length, 4, 'Camera 2 isn’t in group 1, so the panel leaves it, as Cyanview does');

      // After Deselect group, Select camera leaves the panel out of any group.
      assert.equal((await press('select-group-all')).status, 'success');
      assert.equal((await press('deselect-group')).status, 'success');
      await eventually(() => network.group === '' && s.sessions[0]!.snapshot().activeGroup === '');
      const sends = groupSends().length;
      assert.equal((await press('select-camera', { 'module.cameraNumber': 1 })).status, 'success');
      await eventually(() => network.controls.activeCamera === 'a');
      await delay(150);
      assert.equal(groupSends().length, sends);
    } finally { await s.close(); }
  });

test('a group press made while Select camera is putting the group back wins', async () => {
  const s = await fleet({ selectHoldMs: 300, groupRestoreWaitMs: 800, groupSettleMs: 40 });
  try {
    const network = s.networks[0]!;
    Object.assign(network.controls, { panelSwitch: true, switchDelay: 60 });
    const press = (actionType: string, extra: Record<string, unknown> = {}) => s.f.instance.execute('camera-control', { values: { enabled: true, actionType,
      'module.controllerId': s.ids[0]!, ...extra } }, s.f.execution());
    await eventually(() => s.sessions[0]?.snapshot().phase === 'ready');
    assert.equal((await press('select-group-all')).status, 'success');
    await eventually(() => network.group === 'All');
    // Deselect group lands before the panel has switched: the group must not come back after it.
    assert.equal((await press('select-camera', { 'module.cameraNumber': 2 })).status, 'success');
    assert.equal((await press('deselect-group')).status, 'success');
    await delay(400);
    assert.equal(network.group, '');
    assert.deepEqual(network.commands.filter(command => command.topic.endsWith('/group')).map(command => command.value), ['All', '']);
  } finally { await s.close(); }
});

test('the group actions need an RCP panel, and only RCPs and Gateways are offered for them', async () => {
  const s = await fleet();
  try {
    await eventually(() => s.sessions.length === 2 && s.sessions.every(session => session.snapshot().phase === 'ready'));
    for (const command of ['select-group-all', 'select-group', 'deselect-group', 'toggle-group']) {
      const result = await s.f.instance.execute(command, { controllerId: s.ids[1]!, group: 'All' }, s.f.execution());
      assert.equal(result.status, 'failure', command);
      assert.match(String((result as { message?: string }).message), /needs an RCP or Gateway/);
    }
    assert.equal(s.networks[1]!.commands.length, 0);
    const query = (provider: string, draft = {}) => s.f.instance.discoverChoices!({ version: 2, provider, draft, search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal });
    for (const actionType of ['select-group-all', 'select-group', 'deselect-group', 'toggle-group'])
      assert.deepEqual((await query('control-controllers', { actionType })).choices.map(choice => choice.id), [MASTER_RCP, s.ids[0]], `${actionType}: the RCP, not the RIO`);
    for (const id of ['select-group', 'toggle-group']) {
      const advanced = manifest.actions.find(action => action.id === id)!;
      assert.equal((advanced.fields.find(field => field.id === 'controllerId') as { choiceProvider?: string }).choiceProvider, 'control-rcps', id);
      assert.equal(advanced.fields.find(field => field.id === 'group')!.default, 'All', id);
    }
    // Select group All names its group, and a panel is in one group at most, so Deselect group needs no name either.
    for (const id of ['select-group-all', 'deselect-group']) assert.equal(manifest.actions.find(action => action.id === id)!.fields.some(field => field.id === 'group'), false, id);
    // Select group Custom and Toggle group take the group's name in the Camera cell, as text; camera keys keep a number there.
    assert.equal(matrix.fields.some(field => field.id === 'module.group'), false, 'No separate Group column');
    const camera = matrix.fields.find(field => field.id === 'module.cameraNumber')!;
    for (const actionType of ['select-group', 'toggle-group']) {
      assert.equal(moduleMatrixMatches(camera.enabledWhen!, { actionType }), true, actionType);
      const resolved = resolveModuleMatrixField(camera, { actionType });
      assert.equal(resolved.type, 'text', actionType);
      assert.equal(resolved.fill, 'copy', actionType);
      assert.equal(parseModuleMatrixValue(resolved, 'Wide'), 'Wide');
      assert.equal(parseModuleMatrixValue(resolved, '1'), '1');
    }
    for (const actionType of ['select-group-all', 'deselect-group']) assert.equal(moduleMatrixMatches(camera.enabledWhen!, { actionType }), false, actionType);
    const cameraKey = resolveModuleMatrixField(camera, { actionType: 'select-camera' });
    assert.equal(cameraKey.type, 'number');
    assert.equal(cameraKey.fill, 'series');
    assert.throws(() => parseModuleMatrixValue(cameraKey, 'Wide'));
  } finally { await s.close(); }
});

test('the Group list offers the groups the controller’s cameras report, All first, with how many cameras are in each', async () => {
  const s = await fleet();
  try {
    await eventually(() => s.sessions.length === 2 && s.sessions.every(session => session.snapshot().phase === 'ready'));
    const query = async (controller: string) => (await s.f.instance.discoverChoices!({ version: 2, provider: 'control-groups', draft: { actionType: 'select-group', 'module.controllerId': controller },
      search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal }));
    const before = await query(s.ids[0]!);
    assert.deepEqual(before.choices.map(choice => [choice.id, choice.label]), [['All', 'All']], 'Nothing reported yet: All alone');
    // As RCP 22-108 reported them: "All,1" on some cameras and "All" on others. A deleted camera's groups don't count.
    s.networks[0]!.send('unit/a/camhead/status/volatile/groups', '1,All');
    s.networks[0]!.send('unit/b/camhead/status/volatile/groups', 'All');
    s.networks[0]!.send('unit/gone/camhead/status/volatile/groups', 'All,2');
    await eventually(() => s.sessions[0]!.cameraGroups().size === 2);
    const after = await query(s.ids[0]!);
    assert.deepEqual(after.choices.map(choice => [choice.id, choice.label]), [['All', 'All · 2 cameras'], ['1', '1 · 1 camera']]);
    assert.notEqual(after.revision, before.revision, 'A new group list is a new revision');
    assert.ok(after.revision.length <= 160);
    assert.deepEqual((await query(s.ids[1]!)).choices.map(choice => choice.id), ['All'], 'Each controller has its own list');
    assert.deepEqual((await query('')).choices.map(choice => choice.id), ['All'], 'No controller named: All alone');
    // A group key's Camera list is the same list, and a pick fills the Camera cell with the group's name.
    for (const actionType of ['select-group', 'toggle-group']) {
      const cameraList = await s.f.instance.discoverChoices!({ version: 2, provider: 'control-cameras', draft: { actionType, 'module.controllerId': s.ids[0]! },
        search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal });
      assert.deepEqual(cameraList.choices.map(choice => [choice.id, choice.values?.['module.cameraNumber']]), [['All', 'All'], ['1', '1']], actionType);
    }
    const cameraKeys = await s.f.instance.discoverChoices!({ version: 2, provider: 'control-cameras', draft: { actionType: 'select-camera', 'module.controllerId': s.ids[0]! },
      search: '', cursor: null, limit: 128, requestRevision: 1 }, { signal: s.f.signal });
    assert.deepEqual(cameraKeys.choices.map(choice => choice.values?.['module.cameraNumber']), [1, 2], 'A camera key still lists cameras');
    assert.equal(s.networks.flatMap(network => network.commands).length, 0, 'Listing groups sends nothing');
  } finally { await s.close(); }
});

test('cancelled recording is not replayed and controller removal invalidates named targets', async () => {
  const s = await fleet();
  try {
    s.networks[0]!.controls.feedback = false;
    const abort = new AbortController();
    const recording = s.run('record-camera', 0, 1, abort.signal);
    await eventually(() => s.networks[0]!.commands.length === 1); abort.abort();
    assert.equal((await recording).status, 'failure');
    await delay(50); assert.equal(s.networks[0]!.commands.length, 1);
    s.plan.devices.splice(0, 1); s.plan.cameras.splice(0, 2); await s.save();
    assert.equal((await s.run('select-camera', 0, 1)).status, 'failure');
    assert.equal(s.networks[0]!.commands.length, 1);
  } finally { await s.close(); }
});

test('a command sent without a known state means the old state is not trusted until the camera reports again', async () => {
  const observation = { address: 'unit/a', number: 1, name: 'Wide', online: true, lensOnline: null, recording: null as boolean | null, recordingLocked: false,
    recordingSequence: 5, variableNd: false, ndClear: null, procPriority: null, wbTemp: null, wbTint: null, baseGain: null, model: 'Sony Venice', recordMode: 'rec-stop' as const, persistentLock: false, volatileLock: false };
  const target = { address: 'unit/a', generation: 1, observation };
  const sent: string[] = [];
  const coordinator = new RecordingCoordinator({ feedbackTimeoutMs: 100 });
  try {
    const result = await coordinator.record({ key: 'camera', target, session: { observeTarget: () => observation, async sendCameraCommand(_, command) { sent.push(command); } } }, 'start');
    assert.equal(result.evidence, 'delivered'); assert.deepEqual(sent, ['Rec']);
    assert.equal(coordinator.isUncertain('camera'), true);
    observation.recording = false;
    assert.equal(coordinator.usableObservation('camera', target, observation), false, 'The state it had before the command proves nothing');
    observation.recordingSequence++;
    assert.equal(coordinator.usableObservation('camera', target, observation), true);
    assert.equal(coordinator.isUncertain('camera'), false);
  } finally { await coordinator.dispose(); }
});

test('after an unclean stop, old state is not trusted: explicit commands still go out, and a toggle waits for a fresh report', async () => {
  const camera = (recordMode: 'rec-stop' | 'toggle') => {
    const observation = { address: 'unit/a', number: 1, name: 'Wide', online: true, lensOnline: null, recording: false, recordingLocked: false,
      recordingSequence: 0, variableNd: false, ndClear: null, procPriority: null, wbTemp: null, wbTint: null, baseGain: null, model: 'Sony Venice', recordMode, persistentLock: false, volatileLock: false };
    const sent: string[] = [];
    return { observation, sent, target: { key: 'camera', target: { address: 'unit/a', generation: 1, observation }, session: {
      observeTarget: () => observation,
      async sendCameraCommand(_: unknown, command: string) { sent.push(command); observation.recording = true; observation.recordingSequence++; },
    } } };
  };
  const coordinator = () => new RecordingCoordinator({ feedbackTimeoutMs: 100, recovery: 'unclean', checkpoint: { uncertain: ['camera'] } });
  const explicit = camera('rec-stop'), first = coordinator();
  try {
    const result = await first.record(explicit.target, 'start');
    assert.equal(result.outcome, 'success'); assert.equal(result.evidence, 'delivered');
    assert.deepEqual(explicit.sent, ['Rec']);
  } finally { await first.dispose(); }
  const toggle = camera('toggle'), second = coordinator();
  try {
    assert.equal((await second.record(toggle.target, 'start')).outcome, 'failure'); assert.deepEqual(toggle.sent, []);
    toggle.observation.recordingSequence++;
    assert.equal((await second.record(toggle.target, 'start')).outcome, 'success'); assert.deepEqual(toggle.sent, ['RecToggle']);
  } finally { await second.dispose(); }
});

test('a lens and an uptime a controller reports reach the page, and deleted cameras take up no room', async () => {
  const s = await fleet();
  try {
    const control = () => object(object(object(s.f.states.at(-1)).values).cameraControl), [wide] = s.plan.cameras, network = s.networks[0]!, id = s.ids[0]!;
    await eventually(() => control().cameras?.[wide!.id]?.online === true);
    assert.equal('lens' in control().cameras[wide!.id], false, 'A camera that reports no lens says nothing of one');
    network.send('unit/a/camhead/status/volatile/lens/control', 'offline');
    await eventually(() => control().cameras?.[wide!.id]?.lens === false);
    network.send('unit/a/camhead/status/volatile/lens/control', 'online');
    await eventually(() => control().cameras?.[wide!.id]?.lens === true);
    // Another thing a lens reports isn't whether it answers.
    network.send('unit/a/camhead/status/volatile/lens/model', 'offline');
    // As RIO 33-156 kept 261 of them: what a deleted camera reported comes before and after the word that it is deleted.
    for (let n = 0; n < 1500; n++) { network.send(`unit/d${n}/camhead/status/persist/scene_filter`, '1E'); network.send(`unit/d${n}/camhead/status/volatile/control`, 'deleted'); network.send(`unit/d${n}/camhead/status/volatile/groups`, 'All'); network.send(`unit/d${n}/camhead/status/volatile/prod`, '0'); }
    network.send('unit/b/camhead/status/volatile/control', 'offline');
    await eventually(() => control().cameras?.[s.plan.cameras[1]!.id]?.online === false);
    network.send('unit/late/camhead/status/persist/number', '9'); network.send('unit/late/camhead/status/volatile/control', 'online');
    await delay(60);
    assert.equal((await s.run('select-camera', 0, 9)).status, 'success');
    assert.equal(control().cameras[wide!.id].lens, true);
    const root = String(s.plan.devices.find(row => row.id === id)!.serial).toLowerCase();
    network.send(`${root}/${root}/system/status/volatile/OSVersion`, 'CyanOS 26.11.1rc4'); network.send(`${root}/${root}/system/status/volatile/AppRestarts`, '2'); network.send(`${root}/${root}/system/status/volatile/Uptime`, '00:03:00');
    await eventually(() => control().systems?.[id]?.startedAt > 0);
    const first = control().systems[id]; assert.deepEqual([first.osVersion, first.restarts, Math.round((Date.now() - first.startedAt) / 60000)], ['CyanOS 26.11.1rc4', 2, 3]);
    // Said again a moment later it is the same start, and a shorter one is a restart.
    network.send(`${root}/${root}/system/status/volatile/Uptime`, '00:03:04'); await delay(40);
    assert.equal(control().systems[id].startedAt, first.startedAt);
    network.send(`${root}/${root}/system/status/volatile/Uptime`, '00:00:05');
    await eventually(() => control().systems[id].startedAt - first.startedAt > 90_000);
  } finally { await s.f.instance.dispose(); await Promise.all([s.a.close(), s.b.close()]); }
});
