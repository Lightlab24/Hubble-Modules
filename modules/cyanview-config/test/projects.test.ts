import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { fixture } from './helpers.js';
import { cleanProjectName, freeProjectName, packProject, startingPlan, unpackProject } from '../src/projects.js';
import { documentDefinitions } from '../src/repository.js';
import { isProjectChanged } from '../src/save-conflict.js';
import type { Plan, RecordValue } from '../src/model.js';
import { convertPlan } from '../src/plan/convert.js';
import * as edit from '../src/plan/edits.js';
import { lanOf, nameOf } from '../src/plan/derive.js';
import type { ShowPlan } from '../src/plan/types.js';

// Projects (0.5.0): whole Cyanview setups that are switched between. The open project is the saved plan itself, the
// others are kept compressed, and opening one puts it in the plan's place. Nothing here reaches a controller: every
// test runs with no equipment, and a project's controllers are only marked to be compared with it on their first read.
const rcp = (number: number): RecordValue => ({ id: 'CY-RCP-1-' + (19 + number), name: 'RCP ' + number, number, kind: 'RCP', serial: 'CY-RCP-1-' + (19 + number), base: '10.192.1.' + (19 + number), address: '10.192.1.' + (19 + number), online: true });
const camera = (device: string, number: number, fields: RecordValue = {}): RecordValue => ({ id: device + ':camera:' + number, device, elementKey: 'cam' + number, number: String(number), name: 'Camera ' + number, model: 'FX6', ip: '10.20.1.' + number, dirty: [], pending: false, result: 'In sync', revision: 0, ...fields });
const lan = (device: string, address: string): RecordValue => ({ id: device + ':lan:1', device, elementKey: 'lan1', type: 'LAN', iface: 'LAN1', current: address, planned: address, operation: 'Keep', dirty: [], pending: false, result: 'In sync', revision: 0 });
const goats = (): Plan => ({ formatVersion: 1, devices: [rcp(1), rcp(2)], cameras: [camera('CY-RCP-1-20', 1), camera('CY-RCP-1-20', 2), camera('CY-RCP-1-21', 3)], lans: [lan('CY-RCP-1-20', '10.20.100.1/16')], uiState: null,
  master: { id: 'CY-RCP-1-20', autoAdd: true }, savedDevices: [{ serial: 'CY-RCP-1-20', kind: 'RCP', base: '10.192.1.20', address: '10.192.1.20' }],
  defaults: undefined });
const names = (list: { projects: { name: string }[] }) => list.projects.map(project => project.name);
const open = (list: { projects: { name: string; current: boolean }[] }) => list.projects.find(project => project.current)?.name;
async function started(plan?: Plan, settings: RecordValue = {}) {
  const session = fixture(settings);
  await session.instance.start?.();
  if (plan) { const read = await session.call('read-plan'); await session.call('save-plan', { revision: read.revision, plan, load: read.projectLoad }); }
  return session;
}
const saved = async (session: Awaited<ReturnType<typeof started>>) => (await session.call('read-plan')) as { revision: string | null; projectLoad: number; plan: ShowPlan };
/** The LAN IP typed for each controller. */
const addresses = (plan: ShowPlan) => plan.controllers.map(row => row.lanIp === undefined ? '' : lanOf(plan, row));

test('the four project documents fit inside the 64 a module may declare', () => {
  const ids = documentDefinitions().map(definition => definition.id);
  assert.equal(ids.length, 64);
  assert.equal(new Set(ids).size, 64);
  for (const id of ['projects', 'projects-1', 'projects-2', 'projects-3']) assert.ok(ids.includes(id));
});

test('the setup that was there before projects is the first project, and listing it writes nothing', async () => {
  const session = await started(goats());
  try {
    const before = session.requests.filter(request => request.method === 'write').length;
    const list = await session.call('projects', { op: 'list' });
    assert.deepEqual(names(list), ['Project 1']);
    assert.equal(list.projects[0].current, true);
    assert.equal(list.projects[0].devices, 2);
    assert.equal(list.projects[0].cameras, 3);
    assert.equal(list.projects[0].master, 'RCP 1');
    assert.equal(list.load, 0);
    assert.equal(session.requests.filter(request => request.method === 'write').length, before);
    // Renaming it keeps it the open project.
    assert.deepEqual(names(await session.call('projects', { op: 'rename', id: list.current, name: '  Goats ' })), ['Goats']);
    assert.equal(open(await session.call('projects', { op: 'list' })), 'Goats');
    assert.equal((await saved(session)).plan.cameras.length, 3, 'the plan is untouched');
  } finally { await session.instance.dispose?.(); }
});

test('a new empty project opens with nothing in it, and opening the first one again puts everything back', async () => {
  const session = await started(goats());
  try {
    const first = (await session.call('projects', { op: 'list' })).current;
    const made = await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' });
    assert.equal(made.placed, true);
    assert.deepEqual(names(made), ['Project 1', 'Arena Show']);
    assert.equal(open(made), 'Arena Show');
    assert.equal(made.load, 1);
    const empty = await saved(session);
    assert.equal(empty.projectLoad, 1);
    assert.deepEqual([empty.plan.controllers.length, empty.plan.cameras.length, empty.plan.removals.length], [0, 0, 0]);
    assert.equal(empty.plan.master.id, '');
    // Saved devices belong to every project.
    assert.equal(empty.plan.savedDevices?.[0]?.serial, 'CY-RCP-1-20');
    assert.equal(made.projects[0].devices, 2);
    assert.equal(made.projects[0].cameras, 3);

    const back = await session.call('projects', { op: 'open', id: first });
    assert.equal(open(back), 'Project 1');
    assert.equal(back.load, 2);
    const restored = await saved(session);
    assert.deepEqual(restored.plan.controllers.map(row => row.id), ['CY-RCP-1-20', 'CY-RCP-1-21']);
    assert.deepEqual(restored.plan.cameras.map(row => [row.id, row.number, row.name, row.settings.ip, row.confirmed?.key]), goats().cameras.map(row => [row.id, row.number, row.name, row.ip, row.elementKey]));
    assert.deepEqual(addresses(restored.plan), ['10.20.100.1/16', '']);
    assert.deepEqual(restored.plan.master, { id: 'CY-RCP-1-20', autoAdd: true });
    // Each controller is marked, so it is compared with the project the first time it is read.
    assert.ok(restored.plan.controllers.every(row => row.info.projectOpened === true));
    // Opening the project that is already open does nothing.
    const again = await session.call('projects', { op: 'open', id: first });
    assert.equal(again.placed, false);
    assert.equal(again.load, 2);
  } finally { await session.instance.dispose?.(); }
});

test('a page still holding the project that was open before cannot save over the one that is open now', async () => {
  const session = await started(goats());
  try {
    const held = await saved(session);
    await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' });
    const now = await saved(session);
    await assert.rejects(() => session.call('save-plan', { revision: now.revision, plan: held.plan, load: held.projectLoad }), error => isProjectChanged(error));
    assert.equal((await saved(session)).plan.cameras.length, 0, 'the open project is untouched');
    // The page that read the open project saves as always.
    const mine = edit.addRcp(now.plan, 'planned-rcp', 3);
    await session.call('save-plan', { revision: now.revision, plan: mine, load: now.projectLoad });
    assert.deepEqual((await saved(session)).plan.controllers.map(row => [row.id, row.number]), [['planned-rcp', 3]]);
  } finally { await session.instance.dispose?.(); }
});

test('cameras of the project that was open before are not taken for deletions after it is opened again', async () => {
  const session = await started(goats());
  try {
    const first = (await session.call('projects', { op: 'list' })).current;
    await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' });
    await session.call('projects', { op: 'open', id: first });
    const read = await saved(session);
    read.plan.cameras[0]!.name = 'Wide';
    await session.call('save-plan', { revision: read.revision, plan: read.plan, load: read.projectLoad });
    const after = await saved(session);
    assert.equal(after.plan.cameras.length, 3);
    assert.equal(after.plan.cameras[0]!.name, 'Wide');
  } finally { await session.instance.dispose?.(); }
});

test('what is edited in one project stays in that project', async () => {
  const session = await started(goats());
  try {
    const first = (await session.call('projects', { op: 'list' })).current;
    const second = (await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'copy' })).current;
    assert.notEqual(second, first);
    const copy = await saved(session);
    assert.equal(copy.plan.cameras.length, 3, 'a copy starts with everything');
    copy.plan.cameras = copy.plan.cameras.slice(0, 1).map(row => ({ ...row, name: 'Arena wide' }));
    copy.plan.master = { id: 'CY-RCP-1-21', autoAdd: false };
    await session.call('save-plan', { revision: copy.revision, plan: copy.plan, load: copy.projectLoad });
    await session.call('projects', { op: 'open', id: first });
    const goatsNow = await saved(session);
    assert.deepEqual(goatsNow.plan.cameras.map(row => row.name), ['Camera 1', 'Camera 2', 'Camera 3']);
    assert.deepEqual(goatsNow.plan.master, { id: 'CY-RCP-1-20', autoAdd: true });
    const list = await session.call('projects', { op: 'open', id: second });
    assert.deepEqual(list.projects.map((project: RecordValue) => [project.name, project.cameras, project.master]), [['Project 1', 3, 'RCP 1'], ['Arena Show', 1, 'RCP 2']]);
    const arena = await saved(session);
    assert.deepEqual(arena.plan.cameras.map(row => row.name), ['Arena wide']);
    assert.deepEqual(arena.plan.master, { id: 'CY-RCP-1-21', autoAdd: false });
  } finally { await session.instance.dispose?.(); }
});

test('the same devices, no cameras: the devices and their addresses come along, the cameras and the ticks don’t', async () => {
  const session = await started(goats());
  try {
    await session.call('camera-control-mutate', { requestId: 'tick', mutations: [{ kind: 'camera', controllerId: 'CY-RCP-1-20', cameraId: 'CY-RCP-1-20:camera:1', enabled: true }] });
    const first = (await session.call('projects', { op: 'list' })).current;
    await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'devices' });
    const fresh = await saved(session);
    assert.deepEqual(fresh.plan.controllers.map(row => nameOf(fresh.plan, row)), ['RCP 1', 'RCP 2']);
    assert.equal(fresh.plan.cameras.length, 0);
    assert.deepEqual(addresses(fresh.plan), ['10.20.100.1/16', '']);
    assert.deepEqual(fresh.plan.master, { id: 'CY-RCP-1-20', autoAdd: true });
    assert.deepEqual((session.records.get('camera-control')!.value as RecordValue).enabled, {});
    await session.call('projects', { op: 'open', id: first });
    assert.deepEqual((session.records.get('camera-control')!.value as RecordValue).enabled, { 'CY-RCP-1-20:camera:1': true }, 'each project keeps its own ticks');
  } finally { await session.instance.dispose?.(); }
});

test('duplicate adds a copy without opening it, and names stay different', async () => {
  const session = await started(goats());
  try {
    const first = (await session.call('projects', { op: 'list' })).current;
    const list = await session.call('projects', { op: 'duplicate', id: first });
    assert.equal(list.placed, false);
    assert.deepEqual(names(list), ['Project 1', 'Project 1 copy']);
    assert.equal(open(list), 'Project 1');
    assert.equal(list.projects[1].cameras, 3);
    assert.deepEqual(names(await session.call('projects', { op: 'duplicate', id: first })), ['Project 1', 'Project 1 copy 2', 'Project 1 copy']);
    await assert.rejects(() => session.call('projects', { op: 'rename', id: first, name: 'project 1 COPY' }), /already a project called/);
    await assert.rejects(() => session.call('projects', { op: 'rename', id: first, name: '   ' }), /Give the project a name/);
    await assert.rejects(() => session.call('projects', { op: 'new', name: 'Project 1', kind: 'empty' }), /already a project called/);
    // The copy opens with what the first held.
    const copy = list.projects[1].id;
    await session.call('projects', { op: 'open', id: copy });
    assert.equal((await saved(session)).plan.cameras.length, 3);
  } finally { await session.instance.dispose?.(); }
});

test('deleting a project that isn’t open takes it out, and Undo brings it back', async () => {
  const session = await started(goats());
  try {
    const first = (await session.call('projects', { op: 'list' })).current;
    await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' });
    const gone = await session.call('projects', { op: 'delete', id: first });
    assert.deepEqual(names(gone), ['Arena Show']);
    assert.equal(gone.placed, false);
    assert.ok(typeof gone.undo === 'string');
    for (const id of ['projects-1', 'projects-2', 'projects-3']) assert.deepEqual(session.records.get(id)?.value ?? {}, {}, 'nothing of it is kept in ' + id);
    const back = await session.call('projects', { op: 'undo', token: gone.undo });
    assert.deepEqual(names(back), ['Arena Show', 'Project 1']);
    await assert.rejects(() => session.call('projects', { op: 'undo', token: gone.undo }), /no longer be undone/);
    await session.call('projects', { op: 'open', id: back.projects[1].id });
    assert.equal((await saved(session)).plan.cameras.length, 3);
  } finally { await session.instance.dispose?.(); }
});

test('deleting the open project opens the next one, and the only project is replaced by an empty one', async () => {
  const session = await started(goats());
  try {
    const first = (await session.call('projects', { op: 'list' })).current;
    await session.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' });
    await session.call('projects', { op: 'open', id: first });
    const gone = await session.call('projects', { op: 'delete', id: first });
    assert.equal(gone.placed, true);
    assert.deepEqual(names(gone), ['Arena Show']);
    assert.equal(open(gone), 'Arena Show');
    assert.equal((await saved(session)).plan.cameras.length, 0);
    // Undo opens it again, as it was.
    const back = await session.call('projects', { op: 'undo', token: gone.undo });
    assert.equal(open(back), 'Project 1');
    assert.deepEqual(names(back).sort(), ['Arena Show', 'Project 1']);
    assert.equal((await saved(session)).plan.cameras.length, 3);

    // The last project of all.
    await session.call('projects', { op: 'delete', id: back.projects.find((project: RecordValue) => !project.current).id });
    const last = await session.call('projects', { op: 'delete', id: back.current });
    assert.deepEqual(names(last), ['Project 1']);
    assert.notEqual(last.current, back.current);
    assert.equal((await saved(session)).plan.controllers.length, 0);
    const undone = await session.call('projects', { op: 'undo', token: last.undo });
    assert.deepEqual(names(undone), ['Project 1'], 'the empty stand-in goes when the project comes back');
    assert.equal(undone.current, back.current);
    assert.equal((await saved(session)).plan.cameras.length, 3);
  } finally { await session.instance.dispose?.(); }
});

test('clearing the open project empties it and keeps its name, and Undo puts it all back', async () => {
  const session = await started(goats());
  try {
    const cleared = await session.call('projects', { op: 'clear' });
    assert.equal(cleared.placed, true);
    assert.deepEqual(names(cleared), ['Project 1']);
    assert.deepEqual([cleared.projects[0].devices, cleared.projects[0].cameras, cleared.projects[0].master], [0, 0, '']);
    const empty = await saved(session);
    assert.deepEqual([empty.plan.controllers.length, empty.plan.cameras.length, empty.plan.removals.length, empty.plan.master.id], [0, 0, 0, '']);
    const back = await session.call('projects', { op: 'undo', token: cleared.undo });
    assert.deepEqual([back.projects[0].devices, back.projects[0].cameras, back.projects[0].master], [2, 3, 'RCP 1']);
    assert.equal((await saved(session)).plan.cameras.length, 3);
  } finally { await session.instance.dispose?.(); }
});

test('Simulated keeps its own projects, apart from the real ones', async () => {
  const records = new Map();
  const real = fixture({}, {}, records);
  await real.instance.start?.();
  try {
    await real.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' });
    assert.deepEqual(names(await real.call('projects', { op: 'list' })), ['Project 1', 'Arena Show']);
  } finally { await real.instance.dispose?.(); }
  const simulated = fixture({ sampleData: true }, {}, records);
  await simulated.instance.start?.();
  try {
    assert.deepEqual(names(await simulated.call('projects', { op: 'list' })), ['Project 1']);
    await simulated.call('projects', { op: 'rename', id: (await simulated.call('projects', { op: 'list' })).current, name: 'Practice' });
  } finally { await simulated.instance.dispose?.(); }
  const again = fixture({}, {}, records);
  await again.instance.start?.();
  try { assert.deepEqual(names(await again.call('projects', { op: 'list' })), ['Project 1', 'Arena Show']); }
  finally { await again.instance.dispose?.(); }
});

test('the projects survive a restart of the worker, and the worker publishes the list', async () => {
  const records = new Map();
  const first = fixture({}, {}, records);
  await first.instance.start?.();
  let current = '';
  try {
    const read = await first.call('read-plan');
    await first.call('save-plan', { revision: read.revision, plan: goats(), load: read.projectLoad });
    current = (await first.call('projects', { op: 'new', name: 'Arena Show', kind: 'empty' })).current;
    const published = (first.states.at(-1) as { values: RecordValue }).values.projects;
    assert.deepEqual(names(published), ['Project 1', 'Arena Show']);
    assert.equal(published.load, 1);
  } finally { await first.instance.dispose?.(); }
  const second = fixture({}, {}, records);
  await second.instance.start?.();
  try {
    const list = (second.states.at(-1) as { values: RecordValue }).values.projects;
    assert.deepEqual(names(list), ['Project 1', 'Arena Show']);
    assert.equal(list.current, current);
    await second.call('projects', { op: 'open', id: list.projects[0].id });
    assert.equal((await second.call('read-plan')).plan.cameras.length, 3);
  } finally { await second.instance.dispose?.(); }
});

test('a project packs small, reads back whole, and a damaged one is refused', () => {
  const plan = convertPlan({ ...goats(), cameras: Array.from({ length: 200 }, (_, index) => camera('CY-RCP-1-20', index + 1)) } as Plan);
  const text = packProject({ plan, selection: { enabled: { a: true }, singleSwitch: {} } });
  assert.ok(text.length < JSON.stringify(plan).length / 4, 'compressed to under a quarter');
  const back = unpackProject(text);
  assert.equal(back.plan.cameras.length, 200);
  for (const [part, value] of Object.entries(plan)) assert.deepEqual(back.plan[part as keyof ShowPlan], JSON.parse(JSON.stringify(value)), part);
  assert.deepEqual(back.selection.enabled, { a: true });
  assert.throws(() => unpackProject(text.slice(0, 40)), /could not be read/);
  assert.throws(() => unpackProject(undefined), /could not be read/);
});

test('a project kept by an earlier version is converted when it is read, with every camera and tick', () => {
  const kept = gzipSync(Buffer.from(JSON.stringify({ plan: goats(), remi: { links: [], refreshes: [], creates: [] }, selection: { enabled: { 'CY-RCP-1-20:camera:1': true }, singleSwitch: {} } }), 'utf8')).toString('base64');
  const { plan, selection } = unpackProject(kept);
  assert.equal(plan.formatVersion, 2);
  assert.deepEqual(plan.cameras.map(row => [row.id, row.number, row.name, row.settings.ip, row.confirmed?.controller, row.confirmed?.key]), goats().cameras.map(row => [row.id, row.number, row.name, row.ip, row.device, row.elementKey]));
  assert.deepEqual(addresses(plan), ['10.20.100.1/16', '']);
  assert.deepEqual(plan.master, { id: 'CY-RCP-1-20', autoAdd: true });
  assert.deepEqual(selection.enabled, { 'CY-RCP-1-20:camera:1': true });
});

test('project names are trimmed, limited and made different', () => {
  assert.equal(cleanProjectName('  Arena   Show '), 'Arena Show');
  assert.throws(() => cleanProjectName(''), /Give the project a name/);
  assert.throws(() => cleanProjectName('x'.repeat(81)), /80 characters/);
  assert.equal(freeProjectName('Goats copy', ['Goats']), 'Goats copy');
  assert.equal(freeProjectName('Goats copy', ['goats COPY', 'Goats copy 2']), 'Goats copy 3');
});

test('a project that starts with the same devices drops what belonged to the cameras', () => {
  const from = convertPlan({ ...goats(), uiState: { privateContent: { revision: 6, ui: { sendMode: 'Manual' }, remiDrafts: { a: 1 }, remiView: { unassigned: [{ id: 'x', device: '' }], cleared: ['y'], panelOpen: true } } } } as Plan);
  assert.equal(from.cameras.length, 4, 'the one with no device is one of the cameras');
  const devices = startingPlan({ ...from, controllers: from.controllers.map(row => ({ ...row, clearFirst: true as const })), removals: [{ controller: 'CY-RCP-1-20', key: 'old', number: '9', name: 'Old', copies: {} }], waiting: ['x'] }, 'devices');
  assert.equal(devices.cameras.length, 0);
  assert.equal(devices.controllers.length, 2);
  assert.ok(devices.controllers.every(row => !row.clearFirst), 'nothing that was to be cleared or deleted comes along');
  assert.deepEqual([devices.removals, devices.waiting, devices.history], [[], [], []]);
  assert.equal(devices.savedDevices, undefined, 'saved devices stay with the plan that is open');
  assert.deepEqual(devices.uiState, { privateContent: { revision: 6, ui: { sendMode: 'Manual' }, remiView: { panelOpen: true } } });
  const empty = startingPlan(from, 'empty');
  assert.deepEqual([empty.controllers.length, empty.cameras.length, empty.master.id], [0, 0, '']);
});
