import assert from 'node:assert/strict';
import { test } from 'node:test';
import { automaticLan, camerasOn, hostOf, lanOf, linksOf, nameOf, numberOf, plannedLanOf } from '../src/plan/derive.js';
import * as edit from '../src/plan/edits.js';
import { cameraDifference, cameraDiffers, cameraStatus, changesOf, lanDifference, plannedValue, presentLinks, sentFields } from '../src/plan/status.js';
import { emptyShow, type ShowPlan } from '../src/plan/types.js';

// The rules of the rewrite the owner approved on Dec 15, 2026 (docs/modules/cyanview-camera-plan.md in Hubble).
const found = (serial: string, kind: 'RIO' | 'RCP' | 'Gateway' = 'RIO') => ({ id: serial, kind, serial, info: {}, confirmed: { lans: [] } });
const online = { online: () => true };
const now = '2026-12-15T22:00:00.000Z';
/** 1 to `count` as Buranos, with a Gateway as Master and two RCPs. */
function show(count = 4): ShowPlan {
  let plan = emptyShow();
  plan = edit.addController(plan, found('CY-GATEWAY-20-54', 'Gateway'));
  plan = edit.useSpare(plan, 'CY-GATEWAY-20-54');
  for (const serial of ['CY-RCP-21-199', 'CY-RCP-22-108']) plan = edit.useSpare(edit.addController(plan, found(serial, 'RCP')), serial);
  plan = edit.setAutoMaster(edit.setMaster(plan, 'CY-GATEWAY-20-54'), true);
  for (let number = 1; number <= count; number++) plan = edit.addCamera(plan, { id: 'c' + number, number: String(number), name: number + '-BUR', settings: { model: 'Burano', ip: '10.20.100.10' + number }, type: 'RIO' });
  return plan;
}
const withRio = (plan: ShowPlan, serial: string, camera: string) => edit.assign(edit.addController(plan, found(serial)), camera, serial);
/** Every change is on the gear, as after a send that went well. */
function sent(plan: ShowPlan): ShowPlan {
  return { ...plan, removals: [], controllers: plan.controllers.map(row => {
    const { clearFirst, ...rest } = row; void clearFirst;
    return row.serial ? { ...rest, confirmed: { lans: [lanOf(plan, row), ...row.extraLans.map(lan => lan.address)].filter(Boolean).map((address, index) => ({ key: 'lan' + index, address, iface: 'LAN1' })), ...(row.wan ? { wan: row.wan } : {}) } } : rest;
  }), cameras: plan.cameras.map(camera => {
    const host = hostOf(plan, camera);
    if (!host?.serial) { const { released, ...rest } = camera; return released ? { ...rest, confirmed: null } : camera; }
    return { ...camera, confirmed: { controller: host.id, key: 'key-' + camera.id, values: Object.fromEntries(sentFields.map(field => [field, plannedValue(camera, field)])), links: presentLinks(plan, linksOf(plan, camera)), copies: {} } };
  }) };
}
const identity = (plan: ShowPlan) => plan.cameras.map(camera => [camera.id, camera.number, camera.name, camera.settings]);
const camera = (plan: ShowPlan, id: string) => plan.cameras.find(row => row.id === id)!;
const controller = (plan: ShowPlan, id: string) => plan.controllers.find(row => row.id === id)!;

test('the December 15 fault: a RIO added for camera 3 takes number 3, and camera 3 stays camera 3', () => {
  let plan = show();
  for (const [serial, id] of [['CY-RIO-31-146', 'c1'], ['CY-RIO-32-19', 'c2']] as const) plan = withRio(plan, serial, id);
  const before = identity(plan);
  // Added first and given to the camera after, which is how number 7 came about.
  plan = edit.addController(plan, found('CY-RIO-34-143'));
  assert.equal(numberOf(plan, controller(plan, 'CY-RIO-34-143')), null, 'A RIO with no camera has no number to give');
  assert.equal(lanOf(plan, controller(plan, 'CY-RIO-34-143')), '');
  plan = edit.assign(plan, 'c3', 'CY-RIO-34-143');
  assert.deepEqual(identity(plan), before);
  assert.equal(nameOf(plan, controller(plan, 'CY-RIO-34-143')), 'Cam 3');
  assert.equal(lanOf(plan, controller(plan, 'CY-RIO-34-143')), '10.20.101.103/16');
});

test('a RIO keeps its number while that camera is on it, and takes the one that is left when it goes', () => {
  let plan = withRio(show(), 'CY-RIO-1-3', 'c3');
  plan = edit.assign(plan, 'c2', 'CY-RIO-1-3');
  assert.equal(numberOf(plan, controller(plan, 'CY-RIO-1-3')), 3, 'A lower camera joining does not rename it');
  plan = edit.renameController(plan, 'CY-RIO-1-3', 'Crane');
  plan = edit.unassign(plan, 'c3');
  assert.equal(numberOf(plan, controller(plan, 'CY-RIO-1-3')), 2);
  assert.equal(nameOf(plan, controller(plan, 'CY-RIO-1-3')), 'Cam 2', 'A name typed for another camera does not stay');
});

test('changing Type to RIO leaves a working camera where it is until it has one', () => {
  let plan = sent(edit.setType(show(), 'c1', 'Master'));
  plan = edit.setType(plan, 'c1', 'RIO');
  assert.equal(hostOf(plan, camera(plan, 'c1')), undefined);
  assert.equal(cameraStatus(plan, camera(plan, 'c1'), online).text, 'Active on Master');
  assert.deepEqual(changesOf(plan), [], 'Nothing is taken off the Master');
  assert.equal(plannedLanOf(plan, camera(plan, 'c1')), '10.20.101.101/16', 'Its RIO’s LAN IP is ready');
  plan = withRio(plan, 'CY-RIO-1-1', 'c1');
  const difference = cameraDifference(plan, camera(plan, 'c1'));
  assert.equal(difference.place, true);
  assert.equal(camera(plan, 'c1').confirmed!.controller, 'CY-GATEWAY-20-54', 'It is still confirmed there until the send');
});

test('removing a controller never puts a camera on the Master, and keeps its Type', () => {
  const plan = sent(withRio(show(), 'CY-RIO-1-1', 'c1'));
  for (const next of [edit.unassign(plan, 'c1'), edit.removeController(plan, 'CY-RIO-1-1'), edit.clearController(plan, 'CY-RIO-1-1')]) {
    assert.equal(camera(next, 'c1').type, 'RIO');
    assert.equal(hostOf(next, camera(next, 'c1')), undefined);
    assert.equal(cameraStatus(next, camera(next, 'c1'), online).text, 'RIO not assigned');
  }
  assert.deepEqual(changesOf(edit.unassign(plan, 'c1')).map(change => change.text), ['Remove LAN IP 10.20.101.101', 'Remove from RIO 1-1']);
  assert.deepEqual(changesOf(edit.removeController(plan, 'CY-RIO-1-1')).map(change => [change.text, change.needs]), [['Delete camera 1 from Gateway 1', ['CY-GATEWAY-20-54']]], 'Out of Devices, nothing is sent to it, and its copy on the Master goes');
  assert.deepEqual(changesOf(edit.clearController(plan, 'CY-RIO-1-1')).map(change => change.kind).filter(kind => kind === 'clear').length, 1);
});

test('a value typed back to what its controller has is sent', () => {
  let plan = sent(withRio(show(), 'CY-RIO-1-1', 'c1'));
  assert.deepEqual(changesOf(plan), []);
  plan = edit.setSetting(plan, 'c1', 'ip', '10.20.100.199');
  assert.deepEqual(changesOf(plan).map(change => change.text), ['ip']);
  assert.equal(cameraStatus(plan, camera(plan, 'c1'), online).state, 'not-sent');
  assert.equal(cameraStatus(plan, camera(plan, 'c1'), { online: () => false }).text, 'Waiting for RIO 1-1');
  plan = edit.setSetting(plan, 'c1', 'ip', '10.20.100.101');
  assert.deepEqual(changesOf(plan), []);
});

test('a setting its model or lens has no use for, and a blank port, are never a change', () => {
  let plan = sent(withRio(show(), 'CY-RIO-1-1', 'c1'));
  plan = { ...plan, cameras: plan.cameras.map(row => row.id === 'c1' ? { ...row, confirmed: { ...row.confirmed!, values: { ...row.confirmed!.values, port: '22', irisMotor: '4', usb: 'USB 1', lensPort: 'Port 1', lensIp: '10.1.1.1' } } } : row) };
  assert.deepEqual(changesOf(plan), []);
});

test('two RIOs swap everything but the cameras, and a swap back leaves nothing to send', () => {
  let plan = withRio(withRio(show(), 'CY-RIO-1-1', 'c1'), 'CY-RIO-1-3', 'c3');
  plan = sent(edit.setExtraLans(edit.setLan(plan, 'CY-RIO-1-3', '10.20.101.77/16'), 'CY-RIO-1-1', [{ id: 'x', address: '10.30.0.1/16' }]));
  const before = identity(plan), swapped = edit.swap(plan, 'CY-RIO-1-1', 'CY-RIO-1-3');
  assert.deepEqual(identity(swapped), before);
  assert.deepEqual(camerasOn(swapped, 'CY-RIO-1-3').map(row => row.id), ['c1']);
  assert.equal(lanOf(swapped, controller(swapped, 'CY-RIO-1-1')), '10.20.101.77/16');
  assert.deepEqual(lanDifference(swapped, controller(swapped, 'CY-RIO-1-3')), { main: true, add: ['10.20.101.101/16', '10.30.0.1/16'], remove: ['10.20.101.77/16'], wan: false });
  assert.deepEqual(changesOf(edit.swap(swapped, 'CY-RIO-1-1', 'CY-RIO-1-3')), []);
});

test('a replacement takes over a RIO, an RCP and the Master, and the old one is left with nothing', () => {
  let plan = sent(withRio(show(), 'CY-RIO-1-1', 'c1'));
  plan = edit.setCopy(plan, 'c1', 'CY-RCP-21-199', true);
  plan = sent(plan);
  const rio = edit.replace(edit.addController(plan, found('CY-RIO-9-9')), 'CY-RIO-1-1', 'CY-RIO-9-9');
  assert.deepEqual(camerasOn(rio, 'CY-RIO-9-9').map(row => row.id), ['c1']);
  assert.equal(numberOf(rio, controller(rio, 'CY-RIO-1-1')), null);
  assert.deepEqual(lanDifference(rio, controller(rio, 'CY-RIO-1-1')).remove, ['10.20.101.101/16'], 'Its LAN IP comes off it');
  const typed = edit.setLan(edit.renameController(plan, 'CY-RIO-1-1', 'Crane'), 'CY-RIO-1-1', '10.20.101.77'), moved = edit.replace(edit.addController(typed, found('CY-RIO-9-9')), 'CY-RIO-1-1', 'CY-RIO-9-9');
  assert.deepEqual([nameOf(moved, controller(moved, 'CY-RIO-9-9')), lanOf(moved, controller(moved, 'CY-RIO-9-9'))], ['Crane', '10.20.101.77/16']);
  assert.deepEqual([nameOf(moved, controller(moved, 'CY-RIO-1-1')), lanOf(moved, controller(moved, 'CY-RIO-1-1'))], ['CY-RIO-1-1', ''], 'A typed name and LAN IP go with the place, not with both');
  const rcp = edit.replace(edit.addController(plan, found('CY-RCP-9-9', 'RCP')), 'CY-RCP-21-199', 'CY-RCP-9-9');
  assert.equal(nameOf(rcp, controller(rcp, 'CY-RCP-9-9')), 'RCP 1');
  assert.deepEqual([controller(rcp, 'CY-RCP-21-199').spare, controller(rcp, 'CY-RCP-21-199').number, lanOf(rcp, controller(rcp, 'CY-RCP-21-199'))], [true, undefined, ''], 'There is one RCP 1');
  assert.deepEqual(linksOf(rcp, camera(rcp, 'c1')), { 'CY-GATEWAY-20-54': 'CY-RIO-1-1', 'CY-RCP-9-9': 'CY-GATEWAY-20-54' });
  const master = edit.replace(edit.addController(plan, found('CY-GATEWAY-2-2', 'Gateway')), 'CY-GATEWAY-20-54', 'CY-GATEWAY-2-2');
  assert.equal(master.master.id, 'CY-GATEWAY-2-2');
  assert.deepEqual(linksOf(master, camera(master, 'c1')), { 'CY-GATEWAY-2-2': 'CY-RIO-1-1', 'CY-RCP-21-199': 'CY-GATEWAY-2-2' });
  assert.throws(() => edit.replace(plan, 'CY-RIO-1-1', 'CY-RCP-21-199'), /can only be replaced by a RIO/);
});

test('a planned RCP holds its copies, and the one that takes its place gets them', () => {
  let plan = edit.addRcp(sent(withRio(show(), 'CY-RIO-1-1', 'c1')), 'planned-rcp');
  assert.equal(nameOf(plan, controller(plan, 'planned-rcp')), 'RCP 3');
  plan = edit.setCopy(plan, 'c1', 'planned-rcp', true);
  assert.deepEqual(changesOf(plan), [], 'There is nothing to send to an RCP that is not here');
  plan = edit.replace(edit.addController(plan, found('CY-RCP-3-3', 'RCP')), 'planned-rcp', 'CY-RCP-3-3');
  assert.equal(plan.aliases['planned-rcp'], 'CY-RCP-3-3', 'A key set up on it finds the real one');
  assert.deepEqual(changesOf(plan).filter(change => change.kind === 'copy').map(change => change.text), ['RCP 3']);
});

test('cameras share a RIO before there is one, in either order, and never in a circle', () => {
  let plan = edit.share(edit.share(show(), 'c4', 'c3'), 'c2', 'c4');
  assert.throws(() => edit.share(plan, 'c3', 'c2'), /already shares/);
  assert.equal(cameraStatus(plan, camera(plan, 'c4'), online).text, 'Waiting for camera 3’s RIO');
  plan = withRio(plan, 'CY-RIO-1-3', 'c3');
  assert.deepEqual(camerasOn(plan, 'CY-RIO-1-3').map(row => row.id), ['c2', 'c3', 'c4']);
  assert.equal(numberOf(plan, controller(plan, 'CY-RIO-1-3')), 3);
});

test('a LAN IP typed before there is a RIO is the RIO’s', () => {
  let plan = edit.setCameraLan(show(), 'c2', '10.20.101.88');
  assert.equal(plannedLanOf(plan, camera(plan, 'c2')), '10.20.101.88/16');
  plan = withRio(plan, 'CY-RIO-1-2', 'c2');
  assert.equal(lanOf(plan, controller(plan, 'CY-RIO-1-2')), '10.20.101.88/16');
  assert.equal(camera(plan, 'c2').lanIp, undefined);
  assert.equal(lanOf(edit.setLan(plan, 'CY-RIO-1-2', ''), controller(edit.setLan(plan, 'CY-RIO-1-2', ''), 'CY-RIO-1-2')), automaticLan(plan, 'RIO', 2), 'Blank goes back to Defaults');
});

test('numbers: a used one is refused, two swap, and the RIO follows its camera', () => {
  let plan = sent(withRio(show(), 'CY-RIO-1-1', 'c1'));
  assert.throws(() => edit.setNumber(plan, 'c1', '2'), /in use/);
  const other = edit.swapNumbers(plan, 'c1', 'c2');
  assert.deepEqual(other.cameras.map(row => row.number), ['2', '1', '3', '4']);
  plan = edit.setNumber(plan, 'c1', '12');
  assert.equal(nameOf(plan, controller(plan, 'CY-RIO-1-1')), 'Cam 12');
  assert.deepEqual(changesOf(plan).map(change => change.text).sort(), ['LAN IP 10.20.101.112', 'Remove LAN IP 10.20.101.101', 'number']);
});

test('a deleted camera waits to be deleted on its controller, and goes from the sheet at once', () => {
  const plan = edit.deleteCamera(sent(withRio(show(), 'CY-RIO-1-1', 'c1')), 'c1');
  assert.equal(plan.cameras.some(row => row.id === 'c1'), false);
  assert.deepEqual(changesOf(plan).map(change => change.text).slice(-1), ['Delete camera 1 from RIO 1-1']);
  assert.deepEqual(changesOf(edit.deleteCamera(sent(show()), 'c1')), [], 'One never sent leaves nothing behind');
});

test('a new Master: cameras on the old one stay there and go to the new one by REMI', () => {
  let plan = edit.setCopy(edit.setType(show(), 'c1', 'Master'), 'c1', 'CY-RCP-21-199', true);
  plan = edit.setMaster(sent(plan), 'CY-RCP-21-199');
  assert.equal(hostOf(plan, camera(plan, 'c1'))!.id, 'CY-GATEWAY-20-54');
  assert.deepEqual(linksOf(plan, camera(plan, 'c1')), { 'CY-RCP-21-199': 'CY-GATEWAY-20-54' });
});

test('a different REMI address makes every copy from that controller again', () => {
  let plan = sent(withRio(show(), 'CY-RIO-1-1', 'c1'));
  plan = { ...plan, cameras: plan.cameras.map(row => row.id === 'c1' ? { ...row, confirmed: { ...row.confirmed!, linkedAt: { 'CY-GATEWAY-20-54': '10.192.1.1' } } } : row) };
  assert.deepEqual(changesOf(plan), []);
  plan = edit.setAddresses(plan, 'CY-RIO-1-1', '172.16.4.20', '10.8.0.4');
  assert.deepEqual(cameraDifference(plan, camera(plan, 'c1')).add, { 'CY-GATEWAY-20-54': 'CY-RIO-1-1' });
});

test('what a controller says changes nothing until the owner chooses', () => {
  const plan = sent(withRio(show(), 'CY-RIO-1-1', 'c1')), observed = { kind: 'differs' as const, controller: 'CY-RIO-1-1', values: { ip: '10.20.100.142' } };
  assert.equal(cameraStatus(plan, camera(plan, 'c1'), { ...online, observed: () => observed }).text, 'Differs on RIO 1-1');
  const theirs = edit.useControllerValues(plan, 'c1', observed.values);
  assert.equal(camera(theirs, 'c1').settings.ip, '10.20.100.142');
  assert.deepEqual(changesOf(theirs), []);
  const mine = edit.keepSheetValues(plan, 'c1', observed.values);
  assert.equal(camera(mine, 'c1').settings.ip, '10.20.100.101');
  assert.deepEqual(changesOf(mine).map(change => change.text), ['ip']);
});

test('history keeps the newest 500', () => {
  let plan = emptyShow();
  for (let index = 0; index < 520; index++) plan = edit.remembered(plan, 'change ' + index, 'person', now);
  assert.equal(plan.history.length, 500);
  assert.equal(plan.history[0]!.text, 'change 519');
});

test('random edits never rename, renumber, re-address, lose or master a camera, or give two RIOs one number or LAN IP', () => {
  let seed = 11;
  const random = (count: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % count; }, pick = <T>(rows: T[]) => rows[random(rows.length)]!;
  let done = 0, refused = 0;
  const shoots = Number(process.env.CYANVIEW_PLAN_SHOOTS || 4000);
  for (let shoot = 0; shoot < shoots; shoot++) {
    let plan = show(3 + random(6)), next = 0;
    for (let index = 0; index < 4; index++) plan = edit.addController(plan, found('CY-RIO-' + shoot % 200 + '-' + next++));
    for (let step = 0; step < 30; step++) {
      const id = pick(plan.cameras)?.id, rio = pick(plan.controllers.filter(row => row.kind === 'RIO'))?.id, other = pick(plan.controllers.filter(row => row.kind === 'RIO'))?.id, rcp = pick(plan.controllers.filter(row => row.kind !== 'RIO'))?.id;
      const before = plan, acts: Record<string, () => ShowPlan> = {
        assign: () => edit.assign(plan, id, rio), take: () => edit.take(plan, id, rio), rcp: () => edit.assign(plan, id, rcp), unassign: () => edit.unassign(plan, id), type: () => edit.setType(plan, id, pick(['RIO', 'RCP', ''] as const)), share: () => edit.share(plan, id, pick(plan.cameras).id),
        swap: () => edit.swap(plan, rio, other), replace: () => edit.replace(plan, rio, other), remove: () => edit.removeController(plan, rio), removeRcp: () => edit.removeController(plan, rcp), clear: () => edit.clearController(plan, rio), add: () => edit.addController(plan, found('CY-RIO-' + shoot % 200 + '-' + next++)),
        copy: () => edit.setCopy(plan, id, pick(['master', rcp]), !!random(2)), master: () => edit.setMaster(plan, rcp), sent: () => sent(plan), sent2: () => sent(plan), addRcp: () => edit.addRcp(plan, 'planned-' + next++),
      };
      const name = pick(Object.keys(acts));
      if (!id || /^(assign|take|swap|replace|remove|clear)$/.test(name) && (!rio || !other) || ['rcp', 'removeRcp', 'copy', 'master'].includes(name) && !rcp) continue;
      try { plan = acts[name]!(); done++; } catch (error) { if (!(error instanceof edit.EditRefused)) throw error; refused++; continue; }
      const say = name + ' in shoot ' + shoot;
      assert.deepEqual(identity(plan), identity(before), say + ' changed a camera');
      for (const row of plan.cameras) if (row.type === 'Master') assert.equal(camera(before, row.id).type, 'Master', say + ' made a camera Master');
      const rios = plan.controllers.filter(row => row.kind === 'RIO'), numbers = rios.map(row => numberOf(plan, row)).filter(value => value !== null), lans = plan.controllers.filter(row => row.serial).map(row => lanOf(plan, row)).filter(Boolean);
      assert.equal(new Set(numbers).size, numbers.length, say + ' gave two RIOs one number');
      assert.equal(new Set(lans).size, lans.length, say + ' gave two controllers one LAN IP');
      assert.equal(new Set(plan.controllers.map(row => row.id)).size, plan.controllers.length, say + ' repeated a controller');
      // A working camera is only ever to come off its controller because something else has it or it was removed on purpose.
      for (const row of plan.cameras) if (row.confirmed && !hostOf(plan, row)?.serial && !row.released) assert.equal(cameraDiffers(cameraDifference(plan, row)), false, say + ' takes a working camera off with nowhere to go');
      if (name.startsWith('sent')) assert.deepEqual(changesOf(plan), [], say + ' left something to send');
    }
  }
  assert.ok(done > shoots * 15, done + ' edits, ' + refused + ' refused');
});
