import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import type { ModuleDocumentSnapshot } from '@hubble/module-sdk';
import { object, type RecordValue } from '../src/model.js';
import * as edit from '../src/plan/edits.js';
import { changesOf } from '../src/plan/status.js';
import { emptyShow, type ShowPlan } from '../src/plan/types.js';
import { fixture } from './helpers.js';

// The worker on its simulated controllers, spoken to as the page does: a RIO with cameras 1 and 2, and two RCPs with both.
const RIO = 'CY-RIO-1-10', RCP1 = 'CY-RCP-1-20';
const timings = { liveConfig: { retryMs: [50, 100], settleMs: 10 }, sending: { retryMs: 50, reportMs: 1000, remiMs: 1000, openMs: 500 } };
const until = async (test: () => boolean, what: string) => { for (let at = 0; at < 500; at++) { if (test()) return; await delay(10); } assert.fail(what); };

class Page {
  plan: ShowPlan = emptyShow(); revision: string | null = null; load = 0;
  constructor(readonly f: ReturnType<typeof fixture>) {}
  get state() { return object(object(this.f.states.at(-1)).values); }
  get sending() { return object(this.state.send); }
  async read() { const result = await this.f.call('read-plan'); this.plan = result.plan; this.revision = result.revision; this.load = result.projectLoad; return this.plan; }
  async save(change: (plan: ShowPlan) => ShowPlan) { this.plan = change(this.plan); const saved = await this.f.call('save-plan', { revision: this.revision, plan: this.plan, load: this.load }); this.revision = saved.revision; await this.read(); }
  async add(serial: string) {
    const address = '10.192.' + serial.split('-').slice(-2).join('.'), { found, existing } = await this.f.call('probe', { address });
    await this.save(plan => { const next = edit.addController(plan, found); return found.kind === 'RIO' ? next : edit.useSpare(next, found.id); });
    return existing as RecordValue[];
  }
  async send(what: RecordValue = { scope: 'all' }) { await this.f.call('send-start', what); await until(() => this.sending.state === 'idle', 'The send ends'); await this.f.call('keep'); await this.read(); }
  left() { return changesOf(this.plan).map(change => change.text); }
}
async function open(t: TestContext, records = new Map<string, ModuleDocumentSnapshot>(), folder = mkdtempSync(join(tmpdir(), 'cyanview-worker-'))) {
  const f = fixture({ sampleData: true }, timings, records, undefined, folder);
  await f.instance.start(); t.after(() => f.instance.dispose());
  const page = new Page(f); await page.read();
  return { f, page, records, folder };
}

test('the page adds controllers, plans a camera and sends it, and the keys find it under its number', async t => {
  const { page } = await open(t);
  assert.deepEqual((await page.add(RIO)).map(row => [row.number, row.name, row.copy]), [['1', 'Wide', false], ['2', 'Tight', false]]);
  await page.add(RCP1);
  await page.save(plan => edit.assign(edit.setAutoMaster(edit.setMaster(edit.addCamera(plan, { id: 'c5', number: '5', name: 'Crane', settings: { model: 'Venice-IP', ip: '10.20.20.5', login: 'admin', password: 'secret', lens: 'None' }, type: 'RIO' }), RCP1), true), 'c5', RIO));
  assert.ok(page.left().includes('Controller RIO 1-10'));
  await page.send();
  assert.deepEqual([page.sending.failed, page.left()], [{}, []]);
  const confirmed = page.plan.cameras[0]!.confirmed!;
  assert.deepEqual([confirmed.controller, confirmed.links], [RIO, { [RCP1]: RIO }]);
  await until(() => object(object(page.state.cameraControl).cameras).c5?.online === true || JSON.stringify(page.state.cameraControl).includes('c5'), 'Live status knows the camera');
  assert.ok(!JSON.stringify(page.f.states).includes('secret'), 'No sign-in is in the state');
  await until(() => JSON.stringify(object(object(page.state.observed).existing)[RIO]?.map((row: RecordValue) => row.number)) === '["1","2"]', 'What was there before is told and left alone');
});

test('a send goes on with no page, and what it did is saved by the next call', async t => {
  const { page, f } = await open(t);
  await page.add(RIO);
  await page.save(plan => edit.assign(edit.addCamera(plan, { id: 'c5', number: '5', name: 'Crane', settings: { model: 'Venice-IP', ip: '10.20.20.5', lens: 'None' }, type: 'RIO' }), 'c5', RIO));
  const before = page.revision;
  await f.call('send-start', { scope: 'all' });
  await until(() => page.sending.state === 'idle', 'It ends by itself');
  await page.read();
  assert.deepEqual(page.left(), [], 'A read has it whether or not it is saved');
  await f.call('keep');
  await page.read();
  assert.notEqual(page.revision, before);
  assert.ok(page.plan.cameras[0]!.confirmed);
});

test('an edit made while a send goes on is saved beside what is confirmed, and stays not sent', async t => {
  const { page, f } = await open(t);
  await page.add(RIO);
  await page.save(plan => edit.assign(edit.addCamera(plan, { id: 'c5', number: '5', name: 'Crane', settings: { model: 'Venice-IP', ip: '10.20.20.5', lens: 'None' }, type: 'RIO' }), 'c5', RIO));
  const held = page.plan;
  await f.call('send-start', { scope: 'all' });
  // The page's plan is the one from before anything was confirmed.
  page.plan = held; await page.save(plan => edit.setSetting(plan, 'c5', 'name', 'Jib'));
  await until(() => page.sending.state === 'idle', 'It ends'); await f.call('keep'); await page.read();
  assert.equal(page.plan.cameras[0]!.name, 'Jib');
  assert.equal(page.plan.cameras[0]!.confirmed!.values.name, 'Crane');
  assert.deepEqual(page.left(), ['name']);
});

test('a restarted worker has the plan as it was confirmed, and sends nothing by itself', async t => {
  const first = await open(t);
  await first.page.add(RIO);
  await first.page.save(plan => edit.assign(edit.addCamera(plan, { id: 'c5', number: '5', name: 'Crane', settings: { model: 'Venice-IP', ip: '10.20.20.5', lens: 'None' }, type: 'RIO' }), 'c5', RIO));
  await first.f.call('send-start', { scope: 'all' });
  await until(() => first.page.sending.state === 'idle', 'It ends');
  await first.f.instance.dispose();
  const second = await open(t, first.records, first.folder);
  assert.deepEqual(second.page.left(), []);
  assert.equal(second.page.sending.state, 'idle');
});

test('a plan from before format 2 is read, converted and saved as format 2 by the first edit', async t => {
  const records = new Map<string, ModuleDocumentSnapshot>(), { page } = await open(t, records);
  await page.add(RIO);
  const main = [...records.values()].find(row => row.id === 'sample-plan')!, parts = [...records.values()].filter(row => /^sample-plan-[cl]/.test(row.id));
  for (const part of parts) records.delete(part.id);
  records.set('sample-plan', { ...main, revision: '11111111-1111-4111-8111-111111111111', value: { formatVersion: 1, devices: [{ id: RIO, serial: RIO, kind: 'RIO', name: 'Rio C1', base: '10.192.1.10', address: '10.192.1.10', number: 1 }], uiState: null, cameraBank: 0, cameraCount: 1, lanCount: 0 } });
  records.set('sample-plan-c0-0', { ...main, id: 'sample-plan-c0-0', revision: '11111111-1111-4111-8111-111111111111', value: [{ id: 'wide', device: RIO, elementKey: 'wide', number: '1', name: 'Wide', model: 'Venice-IP', ip: '10.20.20.1', dirty: [] }] });
  await page.read();
  assert.deepEqual([page.plan.formatVersion, page.plan.cameras[0]!.type, page.left()], [2, 'RIO', []]);
  await page.save(plan => edit.setSetting(plan, 'wide', 'name', 'Wide A'));
  assert.equal(object(records.get('sample-plan')!.value).formatVersion, 2);
  assert.deepEqual(page.left(), ['name']);
});

test('a value changed on the controller is told, and taking it over confirms it', async t => {
  const { page, f } = await open(t);
  await page.add(RIO); await page.add(RCP1);
  await page.save(plan => edit.assign(edit.addCamera(plan, { id: 'c5', number: '5', name: 'Crane', settings: { model: 'Venice-IP', ip: '10.20.20.5', lens: 'None' }, type: 'RIO' }), 'c5', RIO));
  await page.send();
  const key = page.plan.cameras[0]!.confirmed!.key;
  await page.save(plan => ({ ...plan, cameras: plan.cameras.map(row => ({ ...row, confirmed: { ...row.confirmed!, values: { ...row.confirmed!.values, ip: '10.20.20.77' } } })) }));
  await f.call('refresh');
  await until(() => object(object(page.state.observed).cameras).c5?.kind === 'differs', 'It says they differ');
  assert.deepEqual(object(object(page.state.observed).cameras).c5.values, { ip: '10.20.20.5' });
  assert.ok(key);
  const { values } = await f.call('observed-values', { camera: 'c5' });
  await page.save(plan => edit.useControllerValues(plan, 'c5', values));
  assert.deepEqual(page.left(), []);
});

test('a project opened after another: what is different on the controller is not sent, and the same camera is not made twice', async t => {
  const { page, f } = await open(t);
  await page.add(RIO);
  await page.save(plan => edit.assign(edit.addCamera(plan, { id: 'c5', number: '5', name: 'Crane', settings: { model: 'Venice-IP', ip: '10.20.20.5', lens: 'None' }, type: 'RIO' }), 'c5', RIO));
  await page.send();
  const { projects } = await f.call('projects', { op: 'new', kind: 'copy', name: 'Other' }), first = projects.find((row: RecordValue) => !row.current).id;
  await page.read();
  for (let at = 0; at < 100 && page.plan.controllers[0]!.info.projectOpened; at++) { await delay(10); await page.read(); }
  assert.ok(!page.plan.controllers[0]!.info.projectOpened, 'It is compared');
  await page.save(plan => edit.setSetting(plan, 'c5', 'ip', '10.20.20.99')); await page.send();
  await f.call('projects', { op: 'open', id: first }); await page.read();
  for (let at = 0; at < 100 && !page.left().length; at++) { await delay(10); await page.read(); }
  assert.deepEqual(page.left(), ['ip']);
  assert.equal(page.plan.cameras[0]!.settings.ip, '10.20.20.5');
});
