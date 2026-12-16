import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uptimeMs } from '../src/control/rcp-session.js';
import { controllerChoices, syncText } from '../src/page/rows.js';
import * as edit from '../src/plan/edits.js';
import { cameraProblem, holds, limitOf, planProblem, type Seen } from '../src/plan/problems.js';
import { emptyShow, type ShowPlan } from '../src/plan/types.js';

const A = 'CY-RIO-1-1', B = 'CY-RIO-1-2';
const add = (plan: ShowPlan, n: number, settings: object = {}, rio = A) => edit.assign(edit.addCamera(plan, { id: 'c' + n, number: String(n), name: n + '-BUR', settings: { model: 'Burano', ip: '10.20.100.10' + n, port: '', lens: 'None', ...settings } }), 'c' + n, rio);
const rio = (plan: ShowPlan, serial: string, capacity: unknown = 'unlimited', wan?: object) => edit.setLan(edit.addController(plan, { id: serial, kind: 'RIO', serial, info: { capacity }, confirmed: { lans: [], ...(wan ? { wan: wan as never } : {}) } }), serial, '10.20.101.' + (serial === A ? '1' : '2') + '/16');
const show = () => add(rio(rio(emptyShow(), A), B), 1);
const camera = (plan: ShowPlan, n: number) => plan.cameras.find(row => row.id === 'c' + n)!;
const placed = (plan: ShowPlan): ShowPlan => ({ ...plan, cameras: plan.cameras.map(row => ({ ...row, confirmed: { controller: row.controller, key: 'k' + row.id, values: { number: row.number, name: row.name, ...row.settings }, links: {}, copies: {} } })), controllers: plan.controllers.map(row => ({ ...row, confirmed: { ...row.confirmed, lans: [{ key: 'l', address: row.lanIp!, iface: 'LAN1' }] } })) });
const seen = (live: object | undefined, more: Partial<Seen> = {}): Seen => ({ controllerOnline: () => true, camera: () => live, ...more });
const kind = (plan: ShowPlan, n: number, live?: object, more?: Partial<Seen>) => cameraProblem(plan, camera(plan, n), seen(live, more))?.kind ?? null;

test('two cameras on one IP name each other, unless they are on ports of their own', () => {
  const twins = add(show(), 2, { ip: '10.20.100.101' }, B);
  assert.deepEqual([planProblem(twins, camera(twins, 1))?.text, planProblem(twins, camera(twins, 2))?.text], ['Same IP as camera 2', 'Same IP as camera 1']);
  const bridged = add(show(), 2, { ip: '10.20.100.101', port: '2022' }, B);
  assert.equal(planProblem(bridged, camera(bridged, 1)), null);
  const onRio = add(show(), 2, { ip: '10.20.101.1' }, B);
  assert.equal(planProblem(onRio, camera(onRio, 2))?.text, 'Same IP as RIO 1-1');
});
test('a camera its RIO can’t reach says so, and one behind a gateway is left alone', () => {
  const far = add(show(), 2, { ip: '192.168.1.20' }), problem = planProblem(far, camera(far, 2));
  assert.deepEqual([problem?.kind, problem?.text, problem?.field], ['network', 'Not on RIO 1-1’s network', 'ip']);
  assert.equal(kind(edit.setExtraLans(far, A, [{ id: 'x', address: '192.168.1.5/24' }]), 2), null);
  const routed = add(rio(emptyShow(), A, 'unlimited', { dhcp: false, address: '', gateway: '10.20.0.1', dns1: '', dns2: '' }), 1, { ip: '192.168.1.20' });
  assert.equal(kind(routed, 1), null);
  // Its own base network counts, and a camera on USB or with no IP yet has nothing to be wrong.
  for (const settings of [{ ip: '10.192.4.4' }, { ip: '' }, { model: 'Alpha-USB', ip: '' }]) { const plan = add(show(), 2, settings); assert.equal(kind(plan, 2), null); }
});
test('two cameras on one lens port of a RIO name each other, and the same port on two RIOs is fine', () => {
  const lens = { lens: 'B4 Generic', lensPort: 'Port 1' }, plan = add(add(rio(rio(emptyShow(), A), B), 1, lens), 2, { ...lens, lensPort: 'RIO-1-1 : 1' });
  assert.equal(planProblem(plan, camera(plan, 1))?.text, 'Lens Port 1 is camera 2’s');
  const apart = add(add(rio(rio(emptyShow(), A), B), 1, lens), 2, lens, B);
  assert.deepEqual([kind(apart, 1), kind(apart, 2)], [null, null]);
  const none = add(add(rio(emptyShow(), A), 1, lens), 2, { lens: 'None', lensPort: 'Port 1' });
  assert.equal(kind(none, 1), null);
});
test('a RIO with room for two says it is full for the third, counts what is on it already, and not once it is cleared', () => {
  const two = placed(add(add(rio(emptyShow(), A, '2'), 1), 2)), three = add(two, 3);
  assert.deepEqual([limitOf(two.controllers[0]!), holds(two, two.controllers[0]!), kind(two, 1), kind(three, 1), kind(three, 3)], [2, 2, null, null, 'full']);
  const one = add(rio(emptyShow(), A, '2'), 1);
  assert.equal(kind(one, 1, undefined, { existing: () => 2 }), 'full');
  const cleared = { ...one, controllers: one.controllers.map(row => ({ ...row, clearFirst: true as const })) };
  assert.equal(kind(cleared, 1, undefined, { existing: () => 2 }), null);
  const free = edit.addCamera(two, { id: 'c4', number: '4', name: 'Four', settings: {}, type: 'RIO' });
  assert.ok(controllerChoices(free, camera(free, 4)).some(row => row.label.endsWith('· full')));
  assert.equal(kind(add(add(add(rio(emptyShow(), A), 1), 2), 3), 3), null);
});
test('a camera or lens that doesn’t answer is told only once it is sent, switched on, and its controller answers', () => {
  const lens = { lens: 'B4 Generic', lensPort: 'Port 1' }, plan = placed(add(rio(emptyShow(), A), 1, lens));
  assert.equal(cameraProblem(plan, camera(plan, 1), seen({ online: true, lens: false }))?.text, 'Lens not responding on Port 1');
  const off = cameraProblem(plan, camera(plan, 1), seen({ online: false, lens: false }));
  assert.deepEqual([off?.text, off?.check.length], ['Camera not answering', 3]); assert.match(off!.check[1]!, /10\.20\.100\.101, port 22/);
  for (const live of [undefined, {}, { online: null, lens: null }, { online: true, lens: true }, { online: false, enabled: false }]) assert.equal(kind(plan, 1, live), null);
  assert.equal(kind(plan, 1, { online: false }, { controllerOnline: () => false }), null);
  const without = placed(add(rio(emptyShow(), A), 1)); assert.equal(kind(without, 1, { online: true, lens: false }), null);
  const unsent = add(rio(emptyShow(), A), 1); assert.equal(kind(unsent, 1, { online: false }), null);
});
test('Sync names the problem in place of In sync, and one in the sheet in place of Not sent', () => {
  const plan = placed(show()), live = (state: object) => ({ online: () => true, seen: seen(state) });
  assert.equal(syncText(plan, camera(plan, 1), live({ online: true })).text, 'In sync');
  assert.deepEqual([syncText(plan, camera(plan, 1), live({ online: false })).state, syncText(plan, camera(plan, 1), live({ online: false })).text], ['not-working', 'Camera not answering']);
  const renamed = edit.setSetting(plan, 'c1', 'name', 'Crane');
  assert.equal(syncText(renamed, camera(renamed, 1), live({ online: false })).text, 'Not sent');
  const far = edit.setSetting(plan, 'c1', 'ip', '192.168.1.20');
  assert.deepEqual([syncText(far, camera(far, 1), live({ online: true })).state, syncText(far, camera(far, 1), live({ online: true })).text], ['problem', 'Not on RIO 1-1’s network']);
});
test('how long a controller has been up is read with and without days', () => {
  assert.deepEqual(['18:18:58', '1 day, 2:00:00', '3 days, 00:00:10', '2d 01:00:00', '26:00:00', '', 'soon'].map(uptimeMs), [65938000, 93600000, 259210000, 176400000, 93600000, null, null]);
});
