import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createFirmwareService, type DeviceUpdateInfo, type FirmwareDevice } from '../src/firmware.js';
import { copyPlan, readSetting, SETTING_BY_ID, type PanelTopics, type PanelWrite } from '../src/panel-settings/model.js';
import { restorePanel, restoreSummary, savePanel, type SavedPanel } from '../src/panel-settings/keep.js';

// RCP 1 on Dec 4, 2026: 26.11.1rc4 went on from the Firmware tab and the RCP came back with its panel settings started
// afresh, its encoders and buttons gone. Its settings are now saved before the file goes and put back afterwards.

const before: PanelTopics = {
  version: '26.11.1rc1',
  values: { 'rcp/encoders': '5 7 8 12', 'rcp/assignables': '0 0 0 0 0 62 61 64 120 7 145', 'rcp/dual_assignables': '1', 'rcp/lcd_brightness': '40', 'ij/camlock': 'uge5se' },
};
// What RCP 1 published after its install: three brightnesses and the joystick's shaft, under a newer panel software.
const afresh = (): PanelTopics => ({ version: '26.11.1rc3', activeCamera: 'uge5se', values: { 'rcp/lcd_brightness': '100', 'rcp/btn_pass_brightness': '42', 'rcp/oled_brightness': '29', 'ij/js_shaft_capa': 'iris', 'ij/js_shaft_mode': 'relative' } });

/** A panel that takes each write and reports it back, as a real one publishes the status topic again. */
function fakePanel(topics: PanelTopics, connection: number, { applies = true } = {}) {
  const state = { topics, connection, writes: [] as PanelWrite[] };
  let clock = 0;
  return {
    state,
    deps: {
      report: () => ({ topics: { ...state.topics, values: { ...state.topics.values } }, connection: state.connection }),
      write: async (writes: readonly PanelWrite[]) => { state.writes.push(...writes); if (applies) for (const write of writes) state.topics.values[write.key] = write.payload; },
      sleep: async (ms: number) => { clock += ms; },
      now: () => clock,
    },
  };
}

const label = (id: string, topics: PanelTopics) => readSetting(SETTING_BY_ID.get(id)!, topics).label;

test('what the panel reported is saved, and nothing it didn’t report', () => {
  const saved = savePanel({ topics: before, connection: 3 })!;
  assert.equal(saved.connection, 3);
  assert.deepEqual(saved.ids.sort(), ['button_1', 'button_10', 'button_2', 'button_3', 'button_4', 'button_5', 'button_6', 'button_7', 'button_8', 'button_9', 'camlock', 'dual_assignables', 'encoder_1', 'encoder_2', 'encoder_3', 'encoder_4', 'lcd_brightness', 'lock_pwr'].sort());
  assert.equal(savePanel(null), null);
  assert.equal(savePanel({ topics: { values: {} }, connection: 1 }), null);
});

test('after the install the saved settings go back by what they are, and the panel reports them again', async () => {
  const saved = savePanel({ topics: before, connection: 3 })!;
  const panel = fakePanel(afresh(), 4);
  const result = await restorePanel(saved, panel.deps, new AbortController().signal);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.refused, []);
  // Every saved setting reads the same on the panel as it did before, under its new panel software.
  assert.deepEqual(copyPlan(saved.topics, panel.state.topics, saved.ids).changes, []);
  for (const id of ['encoder_4', 'button_6', 'lock_pwr', 'camlock', 'dual_assignables', 'lcd_brightness']) assert.equal(label(id, panel.state.topics), label(id, before), id);
  // The encoders and the buttons each go as one write, whole.
  const keys = panel.state.writes.map(write => write.key);
  assert.equal(keys.filter(key => key === 'rcp/encoders').length, 1);
  assert.equal(keys.filter(key => key === 'rcp/assignables').length, 1);
  assert.equal(panel.state.writes.find(write => write.key === 'rcp/encoders')!.payload.split(' ').length, 4);
  assert.equal(panel.state.writes.find(write => write.key === 'rcp/assignables')!.payload.split(' ').length, 11);
  assert.match(restoreSummary(result), /^18 panel settings kept$/);
});

test('nothing is written until the RCP has connected again after its install', async () => {
  const saved = savePanel({ topics: before, connection: 3 })!;
  const panel = fakePanel(before, 3);
  let polls = 0;
  const report = panel.deps.report;
  panel.deps.report = () => { polls++; if (polls === 5) { panel.state.connection = 4; panel.state.topics = afresh(); } return report(); };
  await restorePanel(saved, panel.deps, new AbortController().signal);
  assert.ok(polls >= 5);
  assert.ok(panel.state.writes.length > 0);
  // Had it written on the old connection, it would have found nothing to change and written nothing.
  assert.ok(panel.state.writes.some(write => write.key === 'rcp/encoders'));
});

test('an RCP that never connects again leaves its settings unwritten and says so', async () => {
  const saved = savePanel({ topics: before, connection: 3 })!;
  const panel = fakePanel(afresh(), 3);
  await assert.rejects(restorePanel(saved, panel.deps, new AbortController().signal, { connectMs: 1000 }), /didn’t connect again within 1 seconds/);
  assert.deepEqual(panel.state.writes, []);
});

test('a setting the panel doesn’t report back is named', async () => {
  const saved = savePanel({ topics: before, connection: 3 })!;
  const panel = fakePanel(afresh(), 4, { applies: false });
  const result = await restorePanel(saved, panel.deps, new AbortController().signal);
  assert.ok(result.missing.includes('Encoder 4'));
  assert.ok(result.missing.includes('Camlock'));
  assert.match(restoreSummary(result), /not confirmed: .*Encoder 4/);
});

const rcpDescription = await readFile(path.resolve('test/fixtures/firmware/sw-description-rcp.txt'));
function cpioEntry(name: string, body: Buffer): Buffer {
  const nameBytes = Buffer.from(name + '\0');
  const fields = [0, 0o100644, 0, 0, 1, 0, body.length, 0, 0, 0, 0, nameBytes.length, 0];
  const header = Buffer.from('070701' + fields.map(value => value.toString(16).padStart(8, '0')).join(''), 'latin1');
  const pad = (length: number) => Buffer.alloc((4 - (length % 4)) % 4);
  const withName = Buffer.concat([header, nameBytes]);
  return Buffer.concat([withName, pad(withName.length), body, pad(body.length)]);
}
const rcpPackage = () => Buffer.concat([cpioEntry('sw-description', rcpDescription), cpioEntry('sw-description.sig', Buffer.alloc(384, 1)), cpioEntry('cyanos-cy-rcp.rootfs.ext4.gz', Buffer.alloc(4096, 7)), cpioEntry('TRAILER!!!', Buffer.alloc(0))]);
const rcp: FirmwareDevice = { id: 'rcp-1', name: 'RCP 1', kind: 'RCP', address: '10.192.20.11', online: true };

async function installOnRcp(panel: { count: () => number | null; save: () => Promise<unknown | null>; restore: (device: FirmwareDevice, saved: unknown) => Promise<{ summary: string; complete: boolean }> }, events: string[]) {
  const dir = await mkdtemp(path.join(tmpdir(), 'panel-keep-test-'));
  let uploaded = false;
  const page = (): DeviceUpdateInfo => ({ hardware: 'cy-rcp', osVersion: uploaded ? '26.11.1rc4' : '26.11.1rc1', rootfs: uploaded ? 'rootfs2' : 'rootfs1', bootId: uploaded ? 'boot-new' : 'boot-old' });
  const service = createFirmwareService({
    devices: async () => [rcp], log: () => undefined, tempDir: dir, pollMs: 1,
    readPage: async () => page(),
    watch: () => () => undefined,
    upload: async () => { events.push('upload'); uploaded = true; return { status: 200, body: 'Ok, cy-rcp-cyanos-26.11.1rc4.swu' }; },
    panel: {
      count: () => panel.count(),
      save: async () => { events.push('save'); return panel.save(); },
      restore: async (device, saved) => { events.push('restore'); return panel.restore(device, saved); },
    },
  });
  const { id } = await service.begin();
  await service.part({ id, index: 0, text: rcpPackage().toString('base64') });
  const { package: pkg, targets } = await service.commit({ id, fileName: 'cy-rcp-cyanos-26.11.1rc4.swu' }, new AbortController().signal);
  const started = await service.install({ packageId: pkg.id, deviceIds: ['rcp-1'] });
  let job = service.status(started.jobId);
  for (let i = 0; i < 1000 && job?.state !== 'done'; i++) { await new Promise(resolve => setTimeout(resolve, 10)); job = service.status(started.jobId); }
  service.dispose();
  await rm(dir, { recursive: true, force: true });
  return { targets, job: job! };
}

test('an RCP install saves its panel settings before the file goes and puts them back once it is up again', async () => {
  const events: string[] = [];
  const { targets, job } = await installOnRcp({ count: () => 18, save: async () => ({ saved: true }), restore: async (_device, saved) => { assert.deepEqual(saved, { saved: true }); return { summary: '18 panel settings kept', complete: true }; } }, events);
  assert.equal(targets[0]!.panel, 'Keeps its 18 panel settings');
  assert.deepEqual(events, ['save', 'upload', 'restore']);
  assert.equal(job.targets[0]!.phase, 'done');
  assert.equal(job.targets[0]!.result, 'Installed 26.11.1rc4, back online');
  assert.equal(job.targets[0]!.panel, '18 panel settings kept');
});

test('settings that can’t be put back leave the install standing and say why', async () => {
  const events: string[] = [];
  const { job } = await installOnRcp({ count: () => 18, save: async () => ({ saved: true }), restore: async () => { throw new Error('It didn’t connect again within 120 seconds'); } }, events);
  assert.equal(job.targets[0]!.phase, 'done');
  assert.equal(job.targets[0]!.result, 'Installed 26.11.1rc4, back online');
  assert.equal(job.targets[0]!.panel, 'Its panel settings weren’t put back: It didn’t connect again within 120 seconds');
});

test('an RCP that hasn’t reported its panel settings is still installed, and the row says they aren’t put back', async () => {
  const events: string[] = [];
  const { targets, job } = await installOnRcp({ count: () => null, save: async () => null, restore: async () => { throw new Error('must not restore'); } }, events);
  assert.equal(targets[0]!.panel, 'Its panel settings haven’t been read, so they aren’t put back');
  assert.deepEqual(events, ['save', 'upload']);
  assert.equal(job.targets[0]!.phase, 'done');
  assert.equal(job.targets[0]!.panel, 'Its panel settings couldn’t be read, so they aren’t put back');
});

// A saved panel is opaque to the firmware service; the worker gives it this shape.
void (null as unknown as SavedPanel);
