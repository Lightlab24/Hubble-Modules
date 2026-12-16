import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Plan, RecordValue } from '../src/model.js';
import { convertPlan } from '../src/plan/convert.js';
import { hostOf, lanOf, linksOf, nameOf } from '../src/plan/derive.js';
import { cameraStatus, changesOf } from '../src/plan/status.js';

// Plans as the 0.10.2 page saved them, in each state it can leave something unsent, with what its Not sent panel read.
// They were recorded from the page on its simulated rig on Dec 15, 2026. A converted plan has the same things to send.
const recorded = JSON.parse(readFileSync('test/fixtures/plans-before-format-2.json', 'utf8')) as { name: string; count: number; panel: string[]; plan: Plan }[];
// 0.10.2 never saved a camera's only REMI circle being turned off: its save check read a route with no copies as no route
// (plan-merge.ts, blank). The page held it, as it does until it is closed, so it is put back here.
(recorded.find(row => row.name === 'uncopy')!.plan.cameras.find(row => row.number === '1') as RecordValue).routeDraft = { links: {} };
const at = '2026-12-15T22:00:00.000Z', plan = (name: string) => convertPlan(recorded.find(row => row.name === name)!.plan, at), lines = (name: string) => changesOf(plan(name)).map(change => change.text).sort();
const MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30', RIO = 'CY-RIO-1-10', jib = (name: string) => plan(name).cameras.find(camera => camera.number === '7')!;

test('a saved plan has the same things to send after it is converted, and nothing more', () => {
  const expected: Record<string, string[]> = {
    renamed: ['name'], address: ['ip', 'port'], copy: ['Downstream RCP'], uncopy: ['Remove from Downstream RCP'], mastered: ['Master'],
    notSet: ['Remove from Master RCP'], lan: ['LAN IP 10.20.101.150', 'Remove LAN IP 10.20.101.201'], lanChanged: ['LAN IP 10.20.101.151', 'Remove LAN IP 10.20.101.150'], deletedOffline: ['Delete camera 7 from Master RCP'],
    // Its delete was listed though Send left it: the camera works on until its RIO is here, so there is nothing to send.
    plannedRio: [],
  };
  for (const { name, count } of recorded) {
    assert.deepEqual(lines(name), expected[name] ?? [], name);
    if (!(name in expected)) assert.equal(count, 0, name + ' had something to send that isn’t accounted for');
  }
});

test('every camera, its settings and where it is come across', () => {
  for (const { name, plan: old } of recorded) {
    const next = plan(name), unassigned = (old.uiState as RecordValue)?.privateContent?.remiView?.unassigned ?? [];
    const own = [...old.cameras, ...unassigned].filter((row: RecordValue) => !row.leftBehind && !row.foreign && !row.remi && !/imported/i.test(String(row.modelLabel)));
    assert.deepEqual(next.cameras.map(camera => [camera.number, camera.name, camera.settings.model, camera.settings.ip, camera.settings.login, camera.settings.password, camera.settings.lens]).sort(), own.map((row: RecordValue) => [String(row.number), row.name, row.model, row.ip, row.login, row.password, row.lens]).sort(), name);
    assert.deepEqual(next.controllers.filter(row => row.serial).map(row => [row.serial, nameOf(next, row)]), old.devices.map(device => [device.serial, device.name]), name);
    const text = JSON.stringify(next.cameras);
    for (const mark of ['dirty', 'sentValues', 'routeDraft', 'takenOff', 'leftBehind', 'blankDevice', 'isNew', 'waitingFields']) assert.equal(text.includes('"' + mark + '"'), false, name + ' still holds ' + mark);
    assert.deepEqual(JSON.parse(JSON.stringify(next)), next, name + ' survives being saved');
  }
});

test('a camera planned on a RIO is one row again, works on where it is, and needs its RIO', () => {
  const next = plan('plannedRio'), camera = jib('plannedRio');
  assert.equal(next.cameras.length, 2);
  assert.deepEqual([camera.type, camera.controller, camera.confirmed?.controller], ['RIO', '', MASTER]);
  assert.equal(cameraStatus(next, camera, { online: () => true }).text, 'Active on Master RCP');
  assert.equal(next.controllers.some(row => row.kind === 'RIO' && !row.serial), false, 'There are no planned RIO rows');
});

test('the Master, Auto master, REMI and planned RCPs come across', () => {
  const sent = plan('masteredSent'), wide = sent.cameras.find(camera => camera.number === '1')!;
  assert.deepEqual(sent.master, { id: MASTER, autoAdd: true });
  assert.equal(wide.master, true);
  assert.deepEqual(linksOf(sent, wide), { [MASTER]: RIO });
  assert.equal(hostOf(sent, jib('masteredSent'))!.id, MASTER);
  assert.deepEqual(plan('copied').cameras.find(camera => camera.number === '1')!.rcps, [LEAF]);
  const planned = plan('plannedRcp').controllers.find(row => !row.serial)!;
  assert.deepEqual([planned.kind, typeof planned.number], ['RCP', 'number']);
});

test('a LAN IP or name that isn’t the one Defaults makes is kept as typed, so an update changes nothing on the gear', () => {
  for (const { name, plan: old } of recorded.filter(row => row.count === 0)) {
    const next = plan(name);
    for (const controller of next.controllers.filter(row => row.serial && row.confirmed)) {
      const had = old.lans.filter(row => row.device === controller.id && row.type !== 'WAN' && !row.readOnly && !row.blank).map(row => row.current);
      assert.deepEqual([lanOf(next, controller), ...controller.extraLans.map(row => row.address)].filter(Boolean), had, name + ' ' + controller.serial);
    }
  }
  assert.equal(plan('clean').defaults!.camera.rioNumber, false, 'No controller gives a camera its number');
});

test('a numbered controller whose addresses an older plan never had keeps the ones it turns out to have', async () => {
  const { confirm } = await import('../src/send/confirm.js'), { stepsOf } = await import('../src/send/steps.js');
  const id = 'CY-RCP-1-20', old = { formatVersion: 1, devices: [{ id, serial: id, kind: 'RCP', name: 'RCP 1', number: 1, base: '10.192.1.20', address: '10.192.1.20' }], cameras: [], lans: [], uiState: null } as unknown as Plan;
  const plan = convertPlan(old);
  assert.deepEqual(stepsOf(plan, () => true), [], 'Nothing is set or removed before it is read');
  const read = confirm(plan, { kind: 'lans', controller: id, lans: [{ key: 'a', address: '10.20.55.5/16', iface: 'LAN1' }] });
  assert.deepEqual(stepsOf(read, () => true), []);
  assert.equal(read.controllers[0]!.lanIp, '10.20.55.5/16');
});
