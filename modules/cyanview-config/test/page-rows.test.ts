import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as edit from '../src/plan/edits.js';
import { changesOf } from '../src/plan/status.js';
import { emptyShow, type ShowPlan } from '../src/plan/types.js';
import { cameraRows, cancelled, changeGroups, controllerChoices, controllerText, kept, lanText, marksOf, remiCell, syncText, type Sending } from '../src/page/rows.js';

const A = 'CY-RIO-1-1', B = 'CY-RIO-1-2', M = 'CY-GATEWAY-2-1', live = { online: () => true };
const found = (serial: string, kind: 'RIO' | 'RCP' | 'Gateway') => ({ id: serial, kind, serial, info: {}, confirmed: { lans: [] } });
function show(): ShowPlan {
  let plan = edit.useSpare(edit.addController(emptyShow(), found(M, 'Gateway')), M);
  plan = edit.setAutoMaster(edit.setMaster(edit.addRcp(plan, 'rcp-1'), M), true);
  for (const serial of [A, B]) plan = edit.addController(plan, found(serial, 'RIO'));
  for (const number of ['1', '2', '3']) plan = edit.addCamera(plan, { id: 'c' + number, number, name: number + '-BUR', settings: { model: 'Burano', ip: '10.20.100.10' + number, login: 'a', password: 'secret' }, type: 'RIO' });
  return edit.assign(plan, 'c1', A);
}
const camera = (plan: ShowPlan, id: string) => plan.cameras.find(row => row.id === id)!;
const sent = (plan: ShowPlan): ShowPlan => ({ ...plan, cameras: plan.cameras.map(row => row.id === 'c1' ? { ...row, confirmed: { controller: A, key: 'k', values: { number: row.number, name: row.name, ...row.settings }, links: { [M]: A }, copies: { [M]: 'm' } } } : row), controllers: plan.controllers.map(row => row.id === A ? { ...row, confirmed: { lans: [{ key: 'l', address: '10.20.101.101/16', iface: 'LAN1' }] } } : row) });

test('rows that were not changed leave the plan exactly as it was', () => {
  const plan = show(), result = kept(plan, cameraRows(plan));
  assert.deepEqual([result.changed, result.refused], [[], []]);
  assert.deepEqual(result.plan, plan);
});
test('what is typed on a row becomes an edit, and the row’s own marks never reach the plan', () => {
  const plan = show(), rows = cameraRows(plan);
  Object.assign(rows[0]!, { ip: '10.20.100.50', name: 'Crane', jobs: 3, online: true });
  const result = kept(plan, rows);
  assert.deepEqual([camera(result.plan, 'c1').settings.ip, camera(result.plan, 'c1').name, result.changed], ['10.20.100.50', 'Crane', ['c1']]);
  assert.deepEqual(Object.keys(camera(result.plan, 'c1').settings).sort(), ['ip', 'login', 'model', 'password']);
});
test('numbers: two rows trade, a used one is refused by name, and the rest of the paste is kept', () => {
  const plan = show(), rows = cameraRows(plan);
  rows[0]!.number = '2'; rows[1]!.number = '1';
  assert.deepEqual(kept(plan, rows).plan.cameras.map(row => row.number), ['2', '1', '3']);
  const other = cameraRows(plan); other[0]!.number = '3'; other[1]!.number = '8'; other[1]!.name = 'Jib';
  const result = kept(plan, other);
  assert.deepEqual(result.plan.cameras.map(row => row.number), ['1', '8', '3']);
  assert.deepEqual(result.refused.map(row => [row.id, row.why]), [['c1', 'Camera number 3 is in use by 3-BUR']]);
  assert.equal(camera(result.plan, 'c2').name, 'Jib');
});
test('a row added or taken away is a camera added or deleted', () => {
  const plan = show(), rows = cameraRows(plan), result = kept(plan, [...rows.slice(0, 2), { ...rows[2]!, id: 'new', number: '9' }], () => ({ type: 'RIO' }));
  assert.deepEqual(result.plan.cameras.map(row => [row.id, row.number, row.type]), [['c1', '1', 'RIO'], ['c2', '2', 'RIO'], ['new', '9', 'RIO']]);
});
test('the Controller, LAN IP and REMI cells say what is planned before there is a controller', () => {
  const plan = edit.share(show(), 'c3', 'c2');
  assert.deepEqual(controllerText(plan, camera(plan, 'c1')).text, 'RIO 1-1');
  assert.deepEqual(controllerText(plan, camera(plan, 'c2')), { text: 'Add RIO', ask: true });
  assert.deepEqual(controllerText(plan, camera(plan, 'c3')).text, 'Shared with camera 2');
  assert.equal(lanText(plan, camera(plan, 'c2')).text, '10.20.101.102');
  assert.match(lanText(edit.setCameraLan(plan, 'c2', '10.20.101.101'), camera(edit.setCameraLan(plan, 'c2', '10.20.101.101'), 'c2')).invalid!, /already assigned to RIO 1-1 \(camera 1\)/);
  assert.deepEqual([remiCell(plan, camera(plan, 'c1'), 'master').on, remiCell(plan, camera(plan, 'c1'), 'rcp-1').on], [true, false]);
  const both = edit.assign(plan, 'c2', A);
  assert.equal(controllerText(both, camera(both, 'c1')).note, 'shared with 2 and 3');
});
test('only the cells that were changed are marked, and not the copies made again because of them', () => {
  const plan = sent(show());
  assert.deepEqual([...marksOf(plan, camera(plan, 'c1'))], []);
  const named = edit.setSetting(plan, 'c1', 'name', 'Crane');
  assert.deepEqual([...marksOf(named, camera(named, 'c1'))], ['name']);
  const moved = edit.setCopy(edit.assign(plan, 'c1', B), 'c1', 'master', false);
  assert.deepEqual([...marksOf(moved, camera(moved, 'c1'))].sort(), ['lan', 'remiMaster', 'source']);
});
test('the controller list offers found and spare RIOs, a swap and a share, and never the Master as an RCP', () => {
  const plan = edit.assign(show(), 'c2', B), choices = controllerChoices(plan, camera(plan, 'c1'), [{ id: 'CY-RIO-9-9', serial: 'CY-RIO-9-9' }, { id: B, serial: B }]);
  assert.deepEqual(choices.map(row => row.value), ['found:CY-RIO-9-9', 'assign:' + B, 'swap:' + B, 'share:c3', 'add', 'settings:' + A, 'remove']);
  const rcp = edit.setType(plan, 'c3', 'RCP');
  assert.deepEqual(controllerChoices(rcp, camera(rcp, 'c3')).map(row => row.value), ['assign:rcp-1', 'add']);
});
test('Sync says the step while sending, what it waits for, and otherwise what the plan says', () => {
  const plan = sent(show()), sending = (row: object): Sending => ({ state: 'sending', done: 0, total: 6, controllers: {}, failed: {}, cameras: { c1: row as never } });
  assert.equal(syncText(plan, camera(plan, 'c1'), live, sending({ text: 'Configuring RIO 1-1', done: 2, total: 6, active: true })).text, 'Configuring RIO 1-1 · 3 of 6');
  assert.equal(syncText(plan, camera(plan, 'c1'), live, sending({ text: 'x', done: 0, total: 2, waits: A })).text, 'Waiting for RIO 1-1');
  assert.equal(syncText(plan, camera(plan, 'c1'), live).text, 'In sync');
  assert.equal(syncText(plan, camera(plan, 'c2'), live).text, 'RIO not assigned');
});
test('Not sent lists each change with its password hidden, and cancelling every one leaves nothing to send', () => {
  const plan = sent(show());
  let next = edit.setSetting(edit.setSetting(plan, 'c1', 'name', 'Crane'), 'c1', 'password', 'other');
  next = edit.setLan(edit.setCopy(edit.setCopy(next, 'c1', 'master', false), 'c1', 'rcp-1', true), A, '10.20.101.77');
  const groups = changeGroups(next, { online: id => id !== A });
  assert.ok(!JSON.stringify(groups).includes('secret') && !JSON.stringify(groups).includes('other'));
  assert.ok(groups.some(group => group.waits === 'RIO 1-1'));
  for (const group of groups) next = cancelled(next, group);
  assert.deepEqual(changesOf(next), []);
  const moved = edit.assign(plan, 'c1', B);
  assert.deepEqual(changesOf(changeGroups(moved, live).reduce((at, group) => cancelled(at, group), moved)).map(change => change.text), []);
});
