import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { documentDefinitions } from '../src/repository.js';
import type { Plan } from '../src/model.js';
import { convertPlan } from '../src/plan/convert.js';
import * as edit from '../src/plan/edits.js';
import { mergeShows, samePlans } from '../src/plan/merge.js';
import { changesOf } from '../src/plan/status.js';
import { readShow, storeShow } from '../src/plan/storage.js';
import { emptyShow, type ShowPlan } from '../src/plan/types.js';
import { validateShow } from '../src/plan/validate.js';

const recorded = JSON.parse(readFileSync('test/fixtures/plans-before-format-2.json', 'utf8')) as { name: string; plan: Plan }[];
const at = '2026-12-15T22:00:00.000Z', plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const limit = 262_144;

test('a plan is the same after it is stored and read, and an older one is converted as it is read', () => {
  for (const { plan } of recorded) {
    const next = validateShow(convertPlan(plan, at));
    assert.deepEqual(readShow(plain(storeShow(next))), next);
    const { cameras, lans, ...main } = plan;
    assert.deepEqual(readShow({ main: { ...main, cameraCount: cameras.length, lanCount: lans.length, cameraBank: 0 }, cameras: [cameras, [], [], []], network: [lans, [], [], [], [], [], [], []] }, at), next);
  }
  assert.throws(() => readShow({ main: { formatVersion: 1, cameraCount: 2, lanCount: 0 }, cameras: [[]], network: [[]] }), /incomplete/);
});

test('the largest plan fits the documents the module already has', () => {
  assert.equal(documentDefinitions().length, 64, 'Hubble takes 64 at most');
  let plan = emptyShow();
  const settings = { model: 'Burano', modelLabel: 'Sony - Burano', ip: '10.20.100.101', port: '22', login: 'admin', password: 'a password of some length', usb: 'USB · Automatic', lens: 'ARRI - cforce', lensPort: 'Port 1', irisMotor: '', irisMin: '1', irisMax: '99', irisTorque: '2', irisDirection: 'left', enabledLensAxes: ['iris'] };
  plan = { ...plan, controllers: Array.from({ length: 128 }, (_, index) => ({ id: 'CY-RIO-1-' + index, kind: 'RIO' as const, serial: 'CY-RIO-1-' + index, name: 'A RIO with a long name ' + index, extraLans: Array.from({ length: 7 }, (_, lan) => ({ id: 'lan-' + lan, address: '10.30.' + lan + '.' + index + '/16' })), confirmed: { lans: Array.from({ length: 8 }, (_, lan) => ({ key: 'key-' + lan, address: '10.30.' + lan + '.' + index + '/16', iface: 'LAN1' })) }, info: { base: '10.192.1.' + index, interfaces: ['LAN1', 'LAN2'], lastSeen: at } })),
    cameras: Array.from({ length: 512 }, (_, index) => ({ id: 'c' + index, number: String(index + 1), name: 'Camera with a long name ' + index, settings, type: 'RIO' as const, controller: 'CY-RIO-1-' + index % 128, master: false, rcps: [], confirmed: { controller: 'CY-RIO-1-' + index % 128, key: 'element-' + index, values: { number: String(index + 1), name: 'Camera with a long name ' + index, ...settings }, links: {}, copies: {} } })) };
  for (let index = 0; index < 500; index++) plan = edit.remembered(plan, 'Camera ' + index + ' assigned to RIO 34-143, replacing RIO 32-19', 'person', at);
  const stored = storeShow(plan);
  for (const part of [stored.main, ...stored.cameras, ...stored.network]) assert.ok(JSON.stringify(part).length < limit, JSON.stringify(part).length + ' characters');
  assert.deepEqual(readShow(plain(stored)), plain(plan));
});

const show = (): ShowPlan => {
  let plan = emptyShow();
  plan = edit.addController(plan, { id: 'CY-RIO-1-1', kind: 'RIO', serial: 'CY-RIO-1-1', info: {}, confirmed: { lans: [] } });
  plan = edit.addRcp(plan, 'rcp-1');
  for (const number of ['1', '2']) plan = edit.addCamera(plan, { id: 'c' + number, number, name: number + '-BUR', settings: { model: 'Burano', ip: '10.20.100.10' + number }, type: 'RIO' });
  return edit.setCopy(edit.assign(plan, 'c1', 'CY-RIO-1-1'), 'c1', 'rcp-1', true);
};

test('two windows: each keeps the other’s edits, and the same cell keeps this one’s and says so', () => {
  const base = show(), mine = edit.setSetting(edit.setCopy(base, 'c1', 'rcp-1', false), 'c2', 'ip', '10.20.100.50'), theirs = edit.setSetting(edit.setSetting(base, 'c1', 'name', 'Crane'), 'c2', 'ip', '10.20.100.60');
  const { plan, conflicts } = mergeShows(base, mine, theirs);
  assert.deepEqual([plan.cameras[0]!.name, plan.cameras[0]!.rcps, plan.cameras[1]!.settings.ip], ['Crane', [], '10.20.100.50']);
  assert.deepEqual(conflicts, [{ id: 'c2', fields: ['settings.ip'], removed: false }]);
  assert.equal(samePlans(base, edit.setCopy(base, 'c1', 'rcp-1', false)), false, 'The only circle turned off is a change');
  assert.equal(samePlans(base, edit.noLan(base, 'rcp-1')), false, 'No LAN IP is not the same as the automatic one');
  assert.equal(samePlans({ customLinks: {} }, {}), false);
});

test('two windows: what was confirmed comes from the saved plan, and a typed cell stays not sent', () => {
  const base = show(), confirmed = { controller: 'CY-RIO-1-1', key: 'k', values: { number: '1', name: '1-BUR', ip: '10.20.100.101', model: 'Burano' }, links: {}, copies: {} };
  const theirs = { ...base, cameras: base.cameras.map(row => row.id === 'c1' ? { ...row, confirmed } : row) }, mine = edit.setSetting(base, 'c1', 'name', 'Crane');
  const { plan } = mergeShows(base, mine, theirs);
  assert.deepEqual(plan.cameras[0]!.confirmed, confirmed);
  assert.deepEqual(changesOf(plan).filter(change => change.camera === 'c1').map(change => change.text), ['name']);
});

test('two windows: a removed row stays removed, a number used twice is put right, and deletes and history are kept once', () => {
  const base = show(), gone = edit.deleteCamera(base, 'c2'), renamed = edit.setSetting(base, 'c2', 'name', 'Crane');
  const lost = mergeShows(base, renamed, gone);
  assert.deepEqual(lost.plan.cameras.map(row => row.id), ['c1']);
  assert.deepEqual(lost.conflicts, [{ id: 'c2', fields: [], removed: true }]);
  const one = edit.addCamera(base, { id: 'mine', number: '3', name: 'A', settings: {} }), two = edit.addCamera(base, { id: 'theirs', number: '3', name: 'B', settings: {} });
  assert.deepEqual(mergeShows(base, one, two).plan.cameras.map(row => [row.id, row.number]), [['c1', '1'], ['c2', '2'], ['theirs', '3'], ['mine', '4']]);
  const a = edit.remembered(base, 'one', 'person', '2026-12-15T22:00:01.000Z'), b = edit.remembered(base, 'two', 'person', '2026-12-15T22:00:02.000Z');
  assert.deepEqual(mergeShows(base, a, b).plan.history.map(row => row.text), ['two', 'one']);
});

test('a plan that contradicts itself is refused, not repaired', () => {
  const good = plain(show()), broken: [string, (plan: any) => void][] = [
    ['another version', plan => { plan.formatVersion = 3; }], ['two rows have one id', plan => { plan.cameras[1].id = 'c1'; }], ['isn’t there', plan => { plan.cameras[1].controller = 'nothing'; }],
    ['don’t agree', plan => { plan.cameras[0].type = 'RCP'; }], ['a RIO has no serial', plan => { plan.controllers[0].serial = ''; }], ['share in a circle', plan => { Object.assign(plan.cameras[0], { shareWith: 'c2' }); Object.assign(plan.cameras[1], { shareWith: 'c1' }); }],
    ['a camera’s copies', plan => { plan.cameras[0].customLinks = { a: 'b', b: 'a' }; }], ['connection IP', plan => { plan.controllers[0].remiIp = '10.8.0.400'; }], ['listed twice', plan => { plan.controllers.push({ ...plan.controllers[0], id: 'other' }); }],
  ];
  assert.deepEqual(validateShow(good), good);
  for (const [why, change] of broken) { const plan = plain(good); change(plan); assert.throws(() => validateShow(plan), new RegExp(why)); }
});
