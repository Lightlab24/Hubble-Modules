import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './helpers.js';
import { emptyPlan, type Plan } from '../src/model.js';
import { convertPlan } from '../src/plan/convert.js';
import * as edit from '../src/plan/edits.js';
import { changesOf } from '../src/plan/status.js';
import type { ShowPlan } from '../src/plan/types.js';
import { packProject, startingPlan, unpackProject } from '../src/projects.js';

// What the Configuration page saves that the three tabs before it did not (Dec 12, 2026), with values that are not the
// defaults: the order its lanes were dragged into, its Control and Sync lanes hidden, a camera whose Type is RCP with
// no RCP chosen yet, a camera deleted from Hubble only that a read found again, and a planned device. All of it is in
// the plan, so it goes wherever the plan goes: Hubble's documents (its workspace file) and a saved project.
// Which part of Configuration is folded is where one window is, like its tab: the page keeps it out of the plan
// (ui-plan-follow.js, e2e/configuration.spec.ts).
function configurationPlan(): Plan {
  const plan = emptyPlan();
  plan.devices.push({ id: 'CY-RCP-1-20', base: '10.192.1.20', serial: 'CY-RCP-1-20', name: 'Truck RCP', kind: 'RCP', number: 1 });
  plan.cameras.push(
    // Its Camera Priority was chosen on the page (Dec 14, 2026, ui-camera-priority.js): Post, which is not what a camera
    // starts with. Chosen before the camera is online, it is put on it when it reports in (control/service.ts).
    { id: 'camera-1', device: 'CY-RCP-1-20', number: '1', name: 'Wide', model: 'Venice-IP', elementKey: 'k1', followMaster: true, priority: 'post' },
    // Deleted from Hubble only, then read again on its device: listed under Not set up by Hubble, and it says why.
    { id: 'camera-2', device: 'CY-RCP-1-20', number: '2', name: 'Old', model: 'Venice-IP', elementKey: 'k2', foreign: true, removedHere: true },
  );
  plan.blankDevices = [{ id: 'blank-rio-3', kind: 'RIO', number: 3, name: 'Rio 3', lan: '10.20.101.103/16' }];
  plan.master = { id: 'CY-RCP-1-20', autoAdd: false };
  plan.uiState = { privateContent: {
    revision: 6,
    ui: { sendMode: 'Manual' },
    cameraLayouts: { '__camera-setup__': { version: 2, columns: { name: 210, remiMaster: 150, 'remi:CY-RCP-1-20': 96 }, rows: {}, groups: {}, hiddenGroups: ['control', 'sync'], textSize: 14,
      laneOrder: ['remi', 'controller', 'lens', 'iris', 'zoom', 'focus', 'control', 'sync'] } },
    hiddenCameraColumnsByDevice: { '__camera-setup__': ['password', 'remi:CY-RCP-1-20'] },
    axisGroupsByDevice: { '__camera-setup__': { iris: true, zoom: false, focus: true } },
    // Cameras with no device yet are kept with the page's state. One waits on a planned RIO, one says RCP and has none.
    // A found device said to be another production's is left out of what Discover finds, for this project.
    // Where the line between Cameras and Devices was left (Dec 14, 2026): the Devices part's height.
    remiView: { notOurs: ['CY-RIO-9-99'], devicesHeight: 312, unassigned: [
      { id: 'new-camera-a', device: '', number: '3', name: 'Jib', model: 'Venice-IP', isNew: true, pending: true, blankDevice: 'blank-rio-3', priority: 'camera', dirty: ['number', 'name'] },
      { id: 'new-camera-b', device: '', number: '4', name: 'Crane', model: 'Choose model…', isNew: true, pending: true, wantedKind: 'RCP', dirty: ['number', 'name'] },
    ] },
  } };
  return plan;
}

/**
 * The plan as Configuration saves it now, with every part of it set to something that isn't what a new plan has. The one
 * above is converted, so what an older workspace holds goes the same way.
 */
function showPlan(): ShowPlan {
  let plan = convertPlan(configurationPlan());
  // A sheet arranged since the plan was converted: the older page's own arrangement is not kept.
  const was = (configurationPlan().uiState as any).privateContent, state = plan.uiState as any;
  plan = { ...plan, uiState: { ...state, privateContent: { ...state.privateContent, cameraLayouts: was.cameraLayouts, axisGroupsByDevice: was.axisGroupsByDevice } } };
  plan = edit.addRcp(plan, 'planned-rcp', 4);
  plan = edit.setLan(edit.renameController(plan, 'planned-rcp', 'Crane RCP'), 'planned-rcp', '10.20.101.244/16');
  plan = edit.addController(plan, { id: 'CY-RIO-1-30', kind: 'RIO', serial: 'CY-RIO-1-30', info: { address: '10.192.1.30' }, confirmed: { lans: [{ key: 'lan', address: '10.20.101.130/16', iface: 'LAN1' }], wan: { dhcp: true, address: '', gateway: '', dns1: '', dns2: '' } } }, { clear: true });
  plan = edit.setWan(edit.setExtraLans(edit.setAddresses(plan, 'CY-RIO-1-30', '10.20.101.130', '10.20.101.131'), 'CY-RIO-1-30', [{ id: 'extra', address: '192.168.10.40/24', iface: 'LAN2' }]), 'CY-RIO-1-30', { dhcp: false, address: '192.168.1.5/24', gateway: '192.168.1.1', dns1: '1.1.1.1', dns2: '8.8.8.8' });
  plan = edit.addCamera(plan, { id: 'shared', number: '5', name: 'Beauty', settings: { model: 'Venice-IP', ip: '10.20.20.5' }, type: 'RIO' });
  plan = edit.share(plan, 'shared', 'new-camera-a');
  plan = edit.setCopy(edit.setCopy(plan, 'new-camera-a', 'master', true), 'new-camera-a', 'planned-rcp', true);
  plan = edit.setAutoMaster(plan, true);
  plan = edit.remembered(plan, 'Camera 5 shares camera 3’s RIO', 'person', '2026-12-15T10:00:00.000Z');
  const camera = plan.cameras.find(row => row.id === 'camera-1')!;
  return { ...plan, waiting: ['camera-1'], removals: [{ controller: 'CY-RCP-1-20', key: 'gone', number: '9', name: 'Gone', copies: { 'CY-RIO-1-30': 'gone-copy' } }], aliases: { 'blank-rcp-9': 'CY-RCP-1-20' },
    cameras: plan.cameras.map(row => row === camera ? { ...row, rcps: ['planned-rcp'], customLinks: { 'planned-rcp': 'CY-RCP-1-20' }, confirmed: { ...row.confirmed!, linkedAt: { 'planned-rcp': '10.192.1.20' }, partial: true } } : row) };
}
/** Every part of a plan, so one that is lost on the way is named. */
const whole = (read: ShowPlan, plan: ShowPlan) => { for (const [part, value] of Object.entries(plan)) assert.deepEqual(read[part as keyof ShowPlan], JSON.parse(JSON.stringify(value)), part); };

test('what an older Configuration saved is in the converted plan: its cameras with no device, their Type, its text size and what is hidden', () => {
  const plan = convertPlan(configurationPlan());
  assert.deepEqual(plan.cameras.map(row => [row.id, row.number, row.name, row.type, row.controller]), [
    ['camera-1', '1', 'Wide', 'Master', ''], ['new-camera-a', '3', 'Jib', 'RIO', ''], ['new-camera-b', '4', 'Crane', 'RCP', ''],
  ], 'and one deleted from Hubble only isn’t one of them: its controller says it is there');
  const content = (plan.uiState as any).privateContent, before = (configurationPlan().uiState as any).privateContent;
  // The Cameras sheet opens as the new page lays it out. Its text size and what is hidden are kept.
  assert.deepEqual({ ...content, remiView: undefined }, { ...before, remiView: undefined, axisGroupsByDevice: {}, cameraLayouts: { '__camera-setup__': { version: 2, columns: {}, rows: {}, groups: {}, hiddenGroups: ['control', 'sync'], textSize: 14 } } });
  assert.deepEqual(content.remiView, { notOurs: ['CY-RIO-9-99'], devicesHeight: 312 });
});

test('what Configuration saves survives Hubble’s documents: written, read by a worker that starts again, and written again unchanged', async () => {
  const first = fixture(); await first.instance.start();
  const plan = showPlan();
  try {
    // Export: the plan as Hubble's documents hold it.
    await first.repository.write(null, plan, first.signal);
    const exported = new Map([...first.records].map(([id, record]) => [id, structuredClone(record)]));
    // Import: another worker starts on those documents and reads the same plan.
    const second = fixture({}, {}, new Map([...exported].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await second.instance.start();
      const read = await second.repository.read(second.signal);
      whole(read.show, plan);
      const layout = (read.show.uiState as any).privateContent.cameraLayouts['__camera-setup__'];
      assert.deepEqual(layout.laneOrder, ['remi', 'controller', 'lens', 'iris', 'zoom', 'focus', 'control', 'sync']);
      assert.deepEqual(layout.hiddenGroups, ['control', 'sync']);
      assert.equal(read.show.cameras.find(row => row.id === 'new-camera-b')!.type, 'RCP');
      // Re-export: saving what was read writes the same plan again.
      await second.repository.write(read.revision, read.show, second.signal);
      whole((await second.repository.read(second.signal)).show, plan);
    } finally { await second.instance.dispose(); }
  } finally { await first.instance.dispose(); }
});

test('a saved project keeps what Configuration saves, and a new project keeps its lanes but none of its cameras', () => {
  const plan = showPlan();
  const back = unpackProject(packProject({ plan, selection: { enabled: {}, singleSwitch: {} } }));
  whole(back.plan, plan);
  // Packed again, it is the same project.
  assert.deepEqual(unpackProject(packProject(back)).plan, back.plan);

  // A new project that starts from this one's devices keeps how the page is laid out: the lanes' order and what is
  // hidden. The cameras were this project's, so they do not come along.
  const started = startingPlan(plan, 'devices');
  const content = (started.uiState as any).privateContent;
  assert.deepEqual(content.cameraLayouts['__camera-setup__'].laneOrder, ['remi', 'controller', 'lens', 'iris', 'zoom', 'focus', 'control', 'sync']);
  assert.deepEqual(content.cameraLayouts['__camera-setup__'].hiddenGroups, ['control', 'sync']);
  assert.equal(content.remiView.unassigned, undefined);
  assert.equal(content.remiView.notOurs, undefined);
  // The page's layout comes along, the line between the parts with it.
  assert.equal(content.remiView.devicesHeight, 312);
  assert.deepEqual([started.cameras, started.removals, started.waiting], [[], [], []]);
});

// Until format 2 a camera taken off its device on Configuration (Dec 14, 2026) was two rows: the project's, with no
// device, and the one its device still held, out of the sheets and waiting to be deleted there. Now it is one camera that
// knows where it was confirmed, marked as released.
function takenOffPlan(): Plan {
  const plan = emptyPlan();
  plan.devices.push({ id: 'CY-RIO-1-10', base: '10.192.1.10', serial: 'CY-RIO-1-10', name: 'Stage RIO', kind: 'RIO', number: 1 });
  const row = { id: 'new-camera-off', device: '', number: '1', name: 'Wide', model: 'Venice-IP', ip: '10.20.20.1', isNew: true, pending: true, dirty: ['number', 'name', 'model', 'ip'], preset: { master: 'CY-RCP-1-20', to: [] } };
  plan.cameras.push({ id: 'CY-RIO-1-10:camera:wide', device: 'CY-RIO-1-10', number: '1', name: 'Wide', model: 'Venice-IP', ip: '10.20.20.1', elementKey: 'wide', removeStaged: true, leftBehind: true,
    takenOff: { row: row.id, settings: JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))), routeDraft: { links: { 'CY-RCP-1-20': 'CY-RIO-1-10' } }, waitingFields: ['name'] } });
  plan.uiState = { privateContent: { revision: 3, ui: { sendMode: 'Manual' }, remiView: { unassigned: [row] } } };
  return plan;
}
test('a camera taken off its device is one camera that still comes off there, through documents and a project', async () => {
  const plan = convertPlan(takenOffPlan());
  const right = (read: ShowPlan) => {
    assert.deepEqual(read.cameras.map(row => [row.id, row.number, row.name, row.settings.ip, row.controller, row.released, row.confirmed?.controller, row.confirmed?.key]), [['new-camera-off', '1', 'Wide', '10.20.20.1', '', true, 'CY-RIO-1-10', 'wide']]);
    assert.deepEqual(changesOf(read).filter(change => change.camera).map(change => change.text), ['Remove from RIO 1-10']);
    whole(read, plan);
  };
  right(plan);
  // Export and import through Hubble's documents, then export again.
  const first = fixture(); await first.instance.start();
  try {
    await first.call('save-plan', { revision: null, plan });
    assert.equal((await first.call('projects', { op: 'list' })).projects[0].cameras, 1, 'the project counts it once');
    const second = fixture({}, {}, new Map([...first.records].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await second.instance.start();
      const read = await second.repository.read(second.signal);
      right(read.show);
      await second.repository.write(read.revision, read.show, second.signal);
      right((await second.repository.read(second.signal)).show);
    } finally { await second.instance.dispose(); }
  } finally { await first.instance.dispose(); }
  // A saved project keeps it, and packing it again changes nothing.
  const back = unpackProject(packProject({ plan, selection: { enabled: {}, singleSwitch: {} } }));
  right(back.plan);
  assert.deepEqual(unpackProject(packProject(back)).plan, back.plan);
  // A new project from this one's devices doesn't have it.
  const started = startingPlan(plan, 'devices');
  assert.deepEqual([started.cameras, started.removals], [[], []]);
});

// The zoom each sheet had until 0.9.0 was kept with the page's place (remiView.devices.zoom and .cameraZoom). The page
// gives it to Hubble once and takes it out (ui-sheet-zoom.js, e2e/configuration.spec.ts). Until a page opens, the
// place holds it as it was, wherever that place is: the worker's own store, or a plan saved before 0.1.112.
test('the zoom an earlier version kept is held as it was until a page takes it: in the place store, and in a plan that still holds its place', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pageViewStore } = await import('../src/page-view-store.js');
  const kept = { wanOpen: false, sort: null, zoom: 1.5, cameraZoom: { '__camera-setup__': 0.8, '__all-cameras__': 1.2, 'CY-RCP-1-20': 1.1 } };
  const folder = mkdtempSync(join(tmpdir(), 'cyanview-view-'));
  try {
    // Export and import of the place: written, read by a store opened again on the same folder, written again.
    const store = pageViewStore(() => folder);
    store.write('real', { tab: 'devices', remiView: { panelOpen: false, devices: kept } });
    const again = pageViewStore(() => folder);
    assert.deepEqual(again.read('real'), { tab: 'devices', remiView: { panelOpen: false, devices: kept } });
    again.write('real', again.read('real'));
    assert.deepEqual(pageViewStore(() => folder).read('real'), { tab: 'devices', remiView: { panelOpen: false, devices: kept } });
    // Once a page has taken the zooms, it saves the place without them, and that is what is kept.
    const { zoom, cameraZoom, ...without } = kept;
    again.write('real', { tab: 'setup', remiView: { panelOpen: false, devices: without } });
    assert.deepEqual(pageViewStore(() => folder).read('real'), { tab: 'setup', remiView: { panelOpen: false, devices: without } });
    assert.equal(zoom, 1.5); assert.equal(cameraZoom['__camera-setup__'], 0.8);
  } finally { rmSync(folder, { recursive: true, force: true }); }

  // A plan saved before 0.1.112 holds its place itself. Hubble's documents keep it whole, zooms and all.
  const f = fixture(); await f.instance.start();
  try {
    const plan = configurationPlan();
    (plan.uiState as any).privateContent.remiView.devices = kept;
    (plan.uiState as any).privateContent.tab = 'assignment';
    const saved = await f.repository.write(null, convertPlan(plan), f.signal);
    const read = await f.repository.read(f.signal);
    assert.equal((read.show.uiState as any).privateContent.tab, 'assignment');
    assert.deepEqual((read.show.uiState as any).privateContent.remiView.devices, kept);
    await f.repository.write(saved.revision, read.show, f.signal);
    assert.deepEqual(((await f.repository.read(f.signal)).show.uiState as any).privateContent.remiView.devices, kept);
  } finally { await f.instance.dispose(); }
});

// The Camera Priority chosen for a camera (Dec 14, 2026: "We should be able to set up priority before the cameras are
// online or not") is saved on its row as `priority`, 'camera' or 'post', and a camera with no choice has no such field.
// It is in the plan, so it goes wherever the plan goes. A plan saved before the field existed reads as it was, with
// nothing added to it.
test('a camera’s chosen Camera Priority survives Hubble’s documents and a saved project, and a plan from before it reads with none', async () => {
  const older = configurationPlan(), plan = convertPlan(older);
  assert.equal(older.cameras[0]!.priority, 'post');
  assert.equal((older.uiState as any).privateContent.remiView.unassigned[0].priority, 'camera');
  const priorities = (read: ShowPlan) => read.cameras.map(camera => [camera.id, camera.settings.priority]);
  const expected = [['camera-1', 'post'], ['new-camera-a', 'camera'], ['new-camera-b', undefined]];

  const first = fixture(); await first.instance.start();
  try {
    // Export, import in a worker that starts again, and export again.
    await first.repository.write(null, plan, first.signal);
    const second = fixture({}, {}, new Map([...first.records].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await second.instance.start();
      const read = await second.repository.read(second.signal);
      assert.deepEqual(priorities(read.show), expected);
      await second.repository.write(read.revision, read.show, second.signal);
      assert.deepEqual(priorities((await second.repository.read(second.signal)).show), expected);
    } finally { await second.instance.dispose(); }
  } finally { await first.instance.dispose(); }

  // A saved project, packed, unpacked and packed again.
  const back = unpackProject(packProject({ plan, selection: { enabled: {}, singleSwitch: {} } }));
  assert.deepEqual(priorities(back.plan), expected);
  assert.deepEqual(priorities(unpackProject(packProject(back)).plan), expected);

  // A plan from before the field: no camera gains one on the way through.
  delete older.cameras[0]!.priority;
  delete (older.uiState as any).privateContent.remiView.unassigned[0].priority;
  const third = fixture(); await third.instance.start();
  try {
    await third.repository.write(null, convertPlan(older), third.signal);
    const fourth = fixture({}, {}, new Map([...third.records].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await fourth.instance.start();
      const read = await fourth.repository.read(fourth.signal);
      assert.equal(read.show.cameras.length, 3);
      assert.ok(read.show.cameras.every(camera => !('priority' in camera.settings)));
    } finally { await fourth.instance.dispose(); }
  } finally { await third.instance.dispose(); }
});
