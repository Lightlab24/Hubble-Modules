import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { baseFromSerial, object } from '../src/model.js';
import * as edit from '../src/plan/edits.js';
import { lanOf } from '../src/plan/derive.js';
import { planProblem } from '../src/plan/problems.js';
import { lanClashes, OutsideLook, plannedLans } from '../src/send/clash.js';
import { CyanviewClient } from '../src/transport.js';
import { Show } from './send-rig.js';

const A = 'CY-RIO-1-1', B = 'CY-RIO-2-2', OUT = 'CY-RIO-32-20', signal = () => AbortSignal.timeout(10_000), none = new Map();
async function rig(t: TestContext) { const it = await Show.with([A, 'RIO'], [B, 'RIO']); t.after(() => it.close()); it.camera(1); it.camera(2); it.edit(plan => edit.assign(edit.assign(plan, 'c1', A), 'c2', B)); await it.send(); return it; }
const give = (it: Show, serial: string, ip: string) => { const gear = it.gear.get(serial)!; object(gear.config.IP).extra = { IP: ip, Interface: 'LAN1', Type: 'Static', mask: '16' }; gear.broadcast(); };
const look = (it: Show) => { const asked: string[] = []; return { asked, at: new OutsideLook(address => { asked.push(address); const gear = [...it.gear.values()].find(row => row.answers(address) && !it.fleet.off.has(row)); return gear ? new CyanviewClient(address, { socket: gear.socket, timeout: 400 }) : { connect: async () => { throw new Error('nothing there'); }, close() { /* nothing was open */ } } as unknown as CyanviewClient; }, 300) }; };
const bare = (it: Show, serial: string) => it.lans(serial).map(lan => lan.split('/')[0]!);

test('two controllers in Devices that both have an address clash, and one that has its own does not', async t => {
  const it = await rig(t), have = (id: string) => bare(it, id), ip = bare(it, A)[0]!;
  assert.deepEqual(lanClashes(it.plan, have, none), []);
  give(it, B, ip);
  assert.deepEqual(lanClashes(it.plan, have, none), [{ address: ip, controllers: [A, B] }]);
});
test('a controller that was taken out of Devices is found at its own address, though another answers on the shared one', async t => {
  const it = await rig(t), ip = bare(it, A)[0]!; it.add(OUT, 'RIO', false); give(it, OUT, ip);
  it.plan = { ...it.plan, savedDevices: [{ serial: OUT, address: baseFromSerial(OUT) }] };
  const { at, asked } = look(it), before = it.writes.length;
  await at.look(it.plan, signal());
  assert.deepEqual(lanClashes(it.plan, () => undefined, at.found), [{ address: ip, controllers: [A], outside: OUT, cameras: [] }]);
  assert.equal(it.writes.length, before, 'A look writes nothing');
  // The shared addresses are tried on every fifth look only.
  asked.length = 0; await at.look(it.plan, signal()); assert.deepEqual(asked, [baseFromSerial(OUT)]);
  // Once it has given the address up, nothing is left of it.
  delete object(it.gear.get(OUT)!.config.IP).extra; await at.look(it.plan, signal()); assert.deepEqual(lanClashes(it.plan, () => undefined, at.found), []);
});
test('one Hubble never had is found at an address the plan wants, and is kept for two looks that miss it', async t => {
  const it = await rig(t); it.add(OUT, 'RIO', false); const ip = plannedLans(it.plan, it.plan.controllers[0]!)[0]!;
  it.power(A, false); give(it, OUT, ip);
  const { at } = look(it); await at.look(it.plan, signal()); assert.deepEqual([...at.found.keys()], [OUT]);
  it.power(OUT, false);
  for (const left of [1, 1, 0]) { await at.look(it.plan, signal()); assert.equal(at.found.size, left); }
});
test('taking one address off leaves the others and the cameras', async t => {
  const it = await rig(t), main = lanOf(it.plan, it.plan.controllers[0]!);
  it.edit(plan => edit.setExtraLans(plan, A, [{ id: 'lan-2', address: '10.30.1.1/16' }, { id: 'lan-3', address: '10.40.1.1/16' }])); await it.send();
  it.edit(plan => edit.dropLan(plan, A, '10.40.1.1')); await it.send(); assert.deepEqual(it.lans(A), [main, '10.30.1.1/16'].sort());
  it.edit(plan => edit.dropLan(plan, A, main.split('/')[0]!)); await it.send(); assert.deepEqual(it.lans(A), ['10.30.1.1/16']);
  it.edit(plan => edit.dropLan(plan, A, '10.30.1.1')); await it.send(); assert.deepEqual([it.lans(A), it.on(A).length], [[], 1]);
  assert.equal(edit.dropLan(it.plan, B, '10.99.9.9'), it.plan, 'An address it doesn’t have changes nothing');
});
test('one LAN IP typed for two controllers is said on the cameras of both', async t => {
  const it = await rig(t); it.edit(plan => edit.setLan(plan, B, lanOf(plan, plan.controllers[0]!)));
  assert.deepEqual(it.plan.cameras.map(camera => planProblem(it.plan, camera)?.text), ['Same LAN IP as RIO 2-2', 'Same LAN IP as RIO 1-1']);
});
