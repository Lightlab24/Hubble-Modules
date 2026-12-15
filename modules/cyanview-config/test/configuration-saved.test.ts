import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './helpers.js';
import { emptyPlan, type Plan } from '../src/model.js';
import { countCameras, packProject, startingPlan, unpackProject } from '../src/projects.js';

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

test('what Configuration saves survives Hubble’s documents: written, read by a worker that starts again, and written again unchanged', async () => {
  const first = fixture(); await first.instance.start();
  const plan = configurationPlan();
  try {
    // Export: the plan as Hubble's documents hold it.
    await first.repository.write(null, plan, first.signal);
    const exported = new Map([...first.records].map(([id, record]) => [id, structuredClone(record)]));
    // Import: another worker starts on those documents and reads the same plan.
    const second = fixture({}, {}, new Map([...exported].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await second.instance.start();
      const read = await second.repository.read(second.signal);
      assert.deepEqual(read.plan.uiState, plan.uiState);
      assert.deepEqual(read.plan.cameras, plan.cameras);
      assert.deepEqual(read.plan.blankDevices, plan.blankDevices);
      const layout = (read.plan.uiState as any).privateContent.cameraLayouts['__camera-setup__'];
      assert.deepEqual(layout.laneOrder, ['remi', 'controller', 'lens', 'iris', 'zoom', 'focus', 'control', 'sync']);
      assert.deepEqual(layout.hiddenGroups, ['control', 'sync']);
      assert.equal((read.plan.uiState as any).privateContent.remiView.unassigned[1].wantedKind, 'RCP');
      assert.equal(read.plan.cameras[1]!.removedHere, true);
      // Re-export: saving what was read writes the same plan again.
      await second.repository.write(read.revision, read.plan, second.signal);
      const again = await second.repository.read(second.signal);
      assert.deepEqual(again.plan.uiState, plan.uiState);
      assert.deepEqual(again.plan.cameras, plan.cameras);
      assert.deepEqual(again.plan.blankDevices, plan.blankDevices);
    } finally { await second.instance.dispose(); }
  } finally { await first.instance.dispose(); }
});

test('a saved project keeps what Configuration saves, and a new project keeps its lanes but none of its cameras', () => {
  const plan = configurationPlan();
  const packed = packProject({ plan, remi: { links: [], refreshes: [], creates: [] }, selection: { enabled: {}, singleSwitch: {} } });
  const back = unpackProject(packed);
  assert.deepEqual(back.plan.uiState, plan.uiState);
  assert.deepEqual(back.plan.cameras, plan.cameras);
  assert.deepEqual(back.plan.blankDevices, plan.blankDevices);
  // Packed again, it is the same project.
  assert.deepEqual(unpackProject(packProject(back)).plan, back.plan);

  // A new project that starts from this one's devices keeps how the page is laid out: the lanes' order and what is
  // hidden. The cameras that had no device were this project's, so they do not come along.
  const started = startingPlan(plan, 'devices');
  const content = (started.uiState as any).privateContent;
  assert.deepEqual(content.cameraLayouts['__camera-setup__'].laneOrder, ['remi', 'controller', 'lens', 'iris', 'zoom', 'focus', 'control', 'sync']);
  assert.deepEqual(content.cameraLayouts['__camera-setup__'].hiddenGroups, ['control', 'sync']);
  assert.equal(content.remiView.unassigned, undefined);
  assert.equal(content.remiView.notOurs, undefined);
  // The page's layout comes along, the line between the parts with it.
  assert.equal(content.remiView.devicesHeight, 312);
  assert.deepEqual(started.cameras, []);
});

// A camera taken off its device on Configuration (Dec 14, 2026, ui-blank-devices.js) is saved as two rows. The project's
// camera has no device, so it is kept with the page's state, among the cameras with no device. The one its device still
// holds stays in the plan, out of the sheets and waiting to be deleted there, and names the project's row and how that
// row read when it came off (`takenOff`), which is what lets Cancel put it back after a restart. All of it is saved as
// it is, and the project counts the camera once.
function takenOffPlan(): Plan {
  const plan = emptyPlan();
  plan.devices.push({ id: 'CY-RIO-1-10', base: '10.192.1.10', serial: 'CY-RIO-1-10', name: 'Stage RIO', kind: 'RIO', number: 1 });
  const row = { id: 'new-camera-off', device: '', number: '1', name: 'Wide', model: 'Venice-IP', ip: '10.20.20.1', isNew: true, pending: true, dirty: ['number', 'name', 'model', 'ip'], preset: { master: 'CY-RCP-1-20', to: [] } };
  plan.cameras.push({ id: 'CY-RIO-1-10:camera:wide', device: 'CY-RIO-1-10', number: '1', name: 'Wide', model: 'Venice-IP', ip: '10.20.20.1', elementKey: 'wide', removeStaged: true, leftBehind: true,
    takenOff: { row: row.id, settings: JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))), routeDraft: { links: { 'CY-RCP-1-20': 'CY-RIO-1-10' } }, waitingFields: ['name'] } });
  plan.uiState = { privateContent: { revision: 3, ui: { sendMode: 'Manual' }, remiView: { unassigned: [row] } } };
  return plan;
}
test('a camera taken off its device is saved as the project’s row and the one waiting to be deleted, through documents and a project', async () => {
  const plan = takenOffPlan();
  assert.equal(countCameras(plan), 1);
  // Export and import through Hubble's documents, then export again.
  const first = fixture(); await first.instance.start();
  try {
    await first.repository.write(null, plan, first.signal);
    const second = fixture({}, {}, new Map([...first.records].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await second.instance.start();
      const read = await second.repository.read(second.signal);
      assert.deepEqual(read.plan.cameras, plan.cameras);
      assert.deepEqual(read.plan.uiState, plan.uiState);
      assert.equal((read.plan.cameras[0] as any).takenOff.row, (read.plan.uiState as any).privateContent.remiView.unassigned[0].id);
      assert.equal(countCameras(read.plan), 1);
      await second.repository.write(read.revision, read.plan, second.signal);
      const again = await second.repository.read(second.signal);
      assert.deepEqual(again.plan.cameras, plan.cameras);
      assert.deepEqual(again.plan.uiState, plan.uiState);
    } finally { await second.instance.dispose(); }
  } finally { await first.instance.dispose(); }
  // A saved project keeps both rows, and packing it again changes nothing.
  const back = unpackProject(packProject({ plan, remi: { links: [], refreshes: [], creates: [] }, selection: { enabled: {}, singleSwitch: {} } }));
  assert.deepEqual(back.plan.cameras, plan.cameras);
  assert.deepEqual(back.plan.uiState, plan.uiState);
  assert.deepEqual(unpackProject(packProject(back)).plan, back.plan);
  // A new project from this one's devices takes neither row: both were this project's camera.
  const started = startingPlan(plan, 'devices');
  assert.deepEqual(started.cameras, []);
  assert.equal((started.uiState as any).privateContent.remiView?.unassigned, undefined);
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
    const saved = await f.repository.write(null, plan, f.signal);
    const read = await f.repository.read(f.signal);
    assert.deepEqual((read.plan.uiState as any).privateContent.remiView.devices, kept);
    await f.repository.write(saved.revision, read.plan, f.signal);
    assert.deepEqual(((await f.repository.read(f.signal)).plan.uiState as any).privateContent.remiView.devices, kept);
  } finally { await f.instance.dispose(); }
});

// The Camera Priority chosen for a camera (Dec 14, 2026: "We should be able to set up priority before the cameras are
// online or not") is saved on its row as `priority`, 'camera' or 'post', and a camera with no choice has no such field.
// It is in the plan, so it goes wherever the plan goes. A plan saved before the field existed reads as it was, with
// nothing added to it.
test('a camera’s chosen Camera Priority survives Hubble’s documents and a saved project, and a plan from before it reads with none', async () => {
  const plan = configurationPlan();
  const waiting = () => (plan.uiState as any).privateContent.remiView.unassigned;
  assert.equal(plan.cameras[0]!.priority, 'post');
  assert.equal(waiting()[0].priority, 'camera');
  const priorities = (read: Plan) => [read.cameras.map(camera => camera.priority), (read.uiState as any).privateContent.remiView.unassigned.map((camera: any) => camera.priority)];
  const expected = [['post', undefined], ['camera', undefined]];

  const first = fixture(); await first.instance.start();
  try {
    // Export, import in a worker that starts again, and export again.
    await first.repository.write(null, plan, first.signal);
    const second = fixture({}, {}, new Map([...first.records].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await second.instance.start();
      const read = await second.repository.read(second.signal);
      assert.deepEqual(priorities(read.plan), expected);
      await second.repository.write(read.revision, read.plan, second.signal);
      assert.deepEqual(priorities((await second.repository.read(second.signal)).plan), expected);
    } finally { await second.instance.dispose(); }
  } finally { await first.instance.dispose(); }

  // A saved project, packed, unpacked and packed again.
  const back = unpackProject(packProject({ plan, remi: { links: [], refreshes: [], creates: [] }, selection: { enabled: {}, singleSwitch: {} } }));
  assert.deepEqual(priorities(back.plan), expected);
  assert.deepEqual(priorities(unpackProject(packProject(back)).plan), expected);

  // A plan from before the field: no camera gains one on the way through.
  const older = configurationPlan();
  delete older.cameras[0]!.priority;
  delete (older.uiState as any).privateContent.remiView.unassigned[0].priority;
  const third = fixture(); await third.instance.start();
  try {
    await third.repository.write(null, older, third.signal);
    const fourth = fixture({}, {}, new Map([...third.records].map(([id, record]) => [id, structuredClone(record)])));
    try {
      await fourth.instance.start();
      const read = await fourth.repository.read(fourth.signal);
      assert.deepEqual(read.plan.cameras, older.cameras);
      assert.ok(read.plan.cameras.every(camera => !('priority' in camera)));
      assert.ok((read.plan.uiState as any).privateContent.remiView.unassigned.every((camera: any) => !('priority' in camera)));
    } finally { await fourth.instance.dispose(); }
  } finally { await third.instance.dispose(); }
});
