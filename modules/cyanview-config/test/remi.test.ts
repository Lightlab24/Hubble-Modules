import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { FakeController, FakeRemiFleet, fixture } from './helpers.js';
import { object } from '../src/model.js';
import * as edit from '../src/plan/edits.js';
import { changesOf } from '../src/plan/status.js';
import type { Links, PlanCamera } from '../src/plan/types.js';
import { copyRowId } from '../src/plan/view.js';

// REMI copies, sent by the worker to simulated controllers: a RIO with cameras 1 and 2, and RCPs that can take copies
// from it and from each other. Copies can go any way here, as an older workspace had them (`customLinks`), so a chain of
// any length is tried, not only camera, Master, RCP.

async function setup(extra = 0) {
  const rio = new FakeController(), master = new FakeController(), leaf = new FakeController(), others = Array.from({ length: extra }, () => new FakeController());
  const devices = [rio, master, leaf, ...others], addresses = devices.map((_, index) => '10.192.1.' + (10 + index * 10));
  for (const [index, device] of devices.entries()) {
    device.config.IP.protected.IP = addresses[index];
    device.config.IP.old.IP = '10.20.101.' + (200 + index);
    if (index) device.config.Product = { Serial: 'CY-RCP-1-' + (10 + index * 10), Name: 'RCP', MaxCam: 'unlimited' };
  }
  rio.config.Camera.original = { Number: '1', Name: 'Wide', Model: 'Sony - Venice-IP', IP: '10.20.20.1', Port: '80' };
  rio.config.Camera.second = { Number: '2', Name: 'Close', Model: 'Sony - Venice-IP', IP: '10.20.20.2', Port: '80' };
  rio.addressable('original', 'second');
  const fleet = new FakeRemiFleet(devices);
  await Promise.all(devices.map(device => device.start()));
  const snapshots = devices.map((device, index) => device.snapshot(addresses[index]));
  const [source, receiver, downstream, ...ids] = snapshots.map(snapshot => String(snapshot.device.id)) as [string, string, string, ...string[]];
  const options = { client: fleet.client, sending: { retryMs: 40, reportMs: 400, remiMs: 400, openMs: 400 } };
  const session = fixture({}, options);
  await session.instance.start();
  await session.call('save-plan', { revision: null, plan: { formatVersion: 1, devices: snapshots.map((snapshot, index) => ({ ...snapshot.device, ...(index ? { number: index } : {}) })), cameras: snapshots.flatMap(snapshot => snapshot.cameras), lans: snapshots.flatMap(snapshot => snapshot.lans), uiState: null } });
  const wide = source + ':camera:original', close2 = source + ':camera:second';
  const change = (id: string, next: (camera: PlanCamera) => PlanCamera) => session.edit(plan => ({ ...plan, cameras: plan.cameras.map(row => row.id === id ? next(row) : row) }));
  /** Says where each copy of a camera is to come from, and sends that camera. */
  const route = async (tree: Links, id = wide) => { await change(id, camera => ({ ...camera, customLinks: tree })); return session.send({ cameras: [id] }); };
  const set = async (field: string, value: string, id = wide) => { await session.edit(plan => edit.setSetting(plan, id, field, value)); return session.send({ cameras: [id] }); };
  const enables = () => (fleet.writes as { device: string; enable: string }[]).map(row => [row.device, row.enable]);
  const confirmed = async (id = wide) => (await session.readShow()).plan.cameras.find(row => row.id === id)!.confirmed!;
  const close = async () => { await session.instance.dispose(); await Promise.all(devices.map(device => device.close())); };
  return { rio, master, leaf, others, ids, devices, fleet, session, source, receiver, downstream, wide, close2, change, route, set, enables, confirmed, close, options };
}
type Rig = Awaited<ReturnType<typeof setup>>;
const names = (device: FakeController) => Object.values(object(device.config.Camera)).map(row => row.Name);
const done = (sent: Awaited<ReturnType<Rig['route']>>) => assert.deepEqual([sent.failed, changesOf(sent.plan)], [{}, []]);

test('REMI adds cameras using one manual connection, and a changed camera’s copies are made again through an RCP chain', async () => {
  const s = await setup();
  try {
    // Each controller is linked to at the REMI IP typed for it.
    await s.session.edit(plan => edit.setAddresses(plan, s.source, '', '10.20.101.200'));
    await s.change(s.close2, camera => ({ ...camera, customLinks: { [s.receiver]: s.source } }));
    await s.change(s.wide, camera => ({ ...camera, customLinks: { [s.receiver]: s.source, [s.downstream]: s.receiver } }));
    done(await s.session.send());
    assert.deepEqual(s.master.actions.flat().filter(row => row.new).map(row => row.new), [['CyElement.SessionImporter', '10.20.101.200']]);
    const imported = Object.keys(s.master.config.Camera);
    assert.equal(imported.length, 2);
    const wide = imported.find(key => s.master.config.Camera[key].Name === 'Wide')!, untouched = imported.find(key => s.master.config.Camera[key].Name === 'Close')!, leafBefore = Object.keys(s.leaf.config.Camera)[0]!;
    assert.deepEqual((await s.confirmed()).copies, { [s.receiver]: wide, [s.downstream]: leafBefore });
    // The keys find each copy by its own controller, and know which camera it is.
    const rows = (await s.session.repository.read(s.session.signal)).plan.cameras;
    for (const [on, key] of [[s.receiver, wide], [s.downstream, leafBefore]] as const) {
      const copy = rows.find(row => row.id === copyRowId(on, s.wide))!;
      assert.deepEqual([copy.device, copy.elementKey, copy.number, copy.name, copy.remi.origin], [on, key, '1', 'Wide', { serial: s.source, model: 'Venice-IP' }]);
    }

    s.fleet.writes.length = 0;
    done(await s.set('name', 'Wide renamed'));
    assert.equal(s.master.config.Camera[wide], undefined);
    assert.equal(s.master.config.Camera[untouched].Name, 'Close');
    assert.equal(s.leaf.config.Camera[leafBefore], undefined);
    const wideAfter = Object.keys(s.master.config.Camera).find(key => s.master.config.Camera[key].Name === 'Wide renamed')!;
    assert.ok(wideAfter);
    assert.deepEqual(names(s.leaf), ['Wide renamed']);
    assert.deepEqual(s.fleet.writes, [
      { device: s.downstream, enable: '0', sourceKey: wide },
      { device: s.receiver, enable: '0', sourceKey: 'original' },
      { device: s.receiver, enable: '1', sourceKey: 'original' },
      { device: s.downstream, enable: '1', sourceKey: wideAfter },
    ]);
    s.fleet.writes.length = 0;
    done(await s.set('name', 'Wide renamed'));
    assert.deepEqual(s.fleet.writes, []);
    done(await s.set('number', '9'));
    assert.deepEqual(Object.values(object(s.leaf.config.Camera)).map(row => [row.Number, row.Name]), [['9', 'Wide renamed']]);
    assert.equal(s.fleet.writes.length, 4);
    assert.doesNotMatch(JSON.stringify(s.session.states), /fixture-access-tag/);
  } finally { await s.close(); }
});

test('REMI checks capacity before creating a link, and a lost create reply doesn’t make a second one', async () => {
  const s = await setup();
  try {
    const tree = { [s.receiver]: s.source };
    s.master.config.Product.MaxCam = '1';
    await s.change(s.wide, camera => ({ ...camera, customLinks: tree }));
    await s.change(s.close2, camera => ({ ...camera, customLinks: tree }));
    const refused = await s.session.send();
    assert.deepEqual(Object.keys(refused.failed).sort(), [s.wide, s.close2].sort());
    assert.match(refused.failed[s.wide]!, /RCP 1 has room for only 1 cameras/);
    assert.equal(s.master.actions.length, 0);

    s.master.config.Product.MaxCam = 'unlimited';
    s.master.dropCreateReply = true;
    const uncertain = await s.session.send({ cameras: [s.wide] });
    if (uncertain.failed[s.wide]) done(await s.session.send({ cameras: [s.wide] }));
    assert.equal(s.master.dropCreateReply, false, 'The answer was lost');
    assert.equal(s.master.actions.flat().filter(row => row.new).length, 1);
    assert.deepEqual(names(s.master), ['Wide']);
  } finally { await s.close(); }
});

test('a copy that failed holds back only its own camera, and after a restart Send goes on from the copy above it', async () => {
  const s = await setup();
  let restarted: ReturnType<typeof fixture> | undefined;
  try {
    done(await s.route({ [s.receiver]: s.source, [s.downstream]: s.receiver }));
    const masterBefore = Object.keys(s.master.config.Camera)[0]!;
    s.fleet.failEnable = s.downstream;
    s.fleet.writes.length = 0;
    const changed = await s.set('name', 'Wide updated');
    assert.deepEqual(Object.keys(changed.failed), [s.wide]);
    assert.match(changed.failed[s.wide]!, /RCP 2 did not accept the camera/);
    assert.equal(s.rio.config.Camera.original.Name, 'Wide updated');
    assert.equal(Object.keys(s.leaf.config.Camera).length, 0);
    const masterAfter = Object.keys(s.master.config.Camera)[0]!;
    assert.notEqual(masterAfter, masterBefore);
    assert.deepEqual(changed.plan.cameras.find(row => row.id === s.wide)!.confirmed!.links, { [s.receiver]: s.source }, 'What was done is known');
    // The second camera on the same controllers has nothing to do with the one that failed.
    const other = await s.route({ [s.receiver]: s.source }, s.close2);
    assert.deepEqual(other.failed, changed.failed, 'The first is still said to have failed');
    assert.deepEqual(changesOf(other.plan).map(change => change.camera), [s.wide]);
    assert.deepEqual(names(s.master).sort(), ['Close', 'Wide updated']);

    await s.session.instance.dispose();
    s.fleet.failEnable = '';
    s.fleet.writes.length = 0;
    restarted = fixture({}, s.options, s.session.records);
    await restarted.instance.start();
    await delay(60);
    assert.deepEqual(s.fleet.writes, [], 'Nothing is sent by itself');
    done(await restarted.send({ cameras: [s.wide] }));
    assert.ok(s.master.config.Camera[masterAfter]);
    assert.deepEqual(s.fleet.writes, [{ device: s.downstream, enable: '1', sourceKey: masterAfter }]);
    assert.deepEqual(names(s.leaf), ['Wide updated']);
  } finally { await restarted?.instance.dispose(); await s.close(); }
});

test('a camera goes from its RIO to a source RCP, a master, then each individual RCP', async () => {
  const s = await setup(2);
  try {
    const [truck, stage] = s.ids as [string, string];
    const tree = { [s.receiver]: s.source, [s.downstream]: s.receiver, [truck]: s.downstream, [stage]: s.downstream };
    done(await s.route(tree));
    for (const device of [s.master, s.leaf, ...s.others]) assert.deepEqual(names(device), ['Wide']);
    const order = s.fleet.writes.map(row => row.device);
    assert.deepEqual([order.slice(0, 2), order.slice(2).sort()], [[s.receiver, s.downstream], [truck, stage].sort()]);
    const { copies } = await s.confirmed();
    assert.equal(s.fleet.source(s.others[0]!, copies[truck]!)!.key, copies[s.downstream]);

    // Asking for what is already there writes nothing.
    s.fleet.writes.length = 0;
    done(await s.route(tree));
    assert.equal(s.fleet.writes.length, 0);

    // Dropping one individual RCP leaves the master and the others alone.
    const { [stage]: _gone, ...fewer } = tree;
    done(await s.route(fewer));
    assert.deepEqual(names(s.others[1]!), []);
    assert.deepEqual(names(s.others[0]!), ['Wide']);
    assert.deepEqual(s.enables(), [[stage, '0']]);

    // Removing everything takes the copies out, furthest first.
    s.fleet.writes.length = 0;
    done(await s.route({}));
    assert.deepEqual(s.fleet.writes.map(row => row.device), [truck, s.downstream, s.receiver]);
    for (const device of [s.master, s.leaf, ...s.others]) assert.deepEqual(names(device), []);
    assert.deepEqual(names(s.rio), ['Wide', 'Close'], 'The camera itself stays');
  } finally { await s.close(); }
});

test('several first and second REMIs branch from a camera set up on an RCP', async () => {
  const s = await setup(2);
  try {
    const [truck, stage] = s.ids as [string, string];
    await s.session.edit(plan => edit.assign(edit.addCamera(plan, { id: 'jib', number: '7', name: 'Jib', settings: { model: 'Venice-IP', ip: '10.20.20.7', lens: 'None' }, type: 'RCP' }), 'jib', s.receiver));
    const tree = { [s.downstream]: s.receiver, [truck]: s.receiver, [stage]: truck };
    done(await s.route(tree, 'jib'));
    for (const device of [s.master, s.leaf, ...s.others]) assert.deepEqual(names(device), ['Jib']);
    assert.deepEqual(names(s.rio), ['Wide', 'Close']);

    // Moving a second REMI to a different first rebuilds only that copy.
    s.fleet.writes.length = 0;
    done(await s.route({ ...tree, [stage]: s.downstream }, 'jib'));
    assert.deepEqual(s.enables(), [[stage, '0'], [stage, '1']]);
    assert.deepEqual(names(s.others[1]!), ['Jib']);
  } finally { await s.close(); }
});

test('changing the first hop rebuilds everything below it', async () => {
  const s = await setup();
  try {
    done(await s.route({ [s.receiver]: s.source, [s.downstream]: s.receiver }));
    s.fleet.writes.length = 0;
    done(await s.route({ [s.downstream]: s.source, [s.receiver]: s.downstream }));
    assert.deepEqual(s.enables(), [[s.downstream, '0'], [s.receiver, '0'], [s.downstream, '1'], [s.receiver, '1']]);
    assert.deepEqual(names(s.leaf), ['Wide']);
    assert.deepEqual(names(s.master), ['Wide']);
  } finally { await s.close(); }
});

test('copies that lead back to themselves are refused, and one that can’t be reached waits while the rest go', async () => {
  const s = await setup();
  try {
    await assert.rejects(() => s.route({ [s.receiver]: s.downstream, [s.downstream]: s.receiver }), /a camera’s copies/);
    assert.equal(s.fleet.writes.length, 0);
    s.fleet.power(s.leaf, false);
    const sent = await s.route({ [s.receiver]: s.source, [s.downstream]: s.receiver });
    assert.deepEqual([sent.state, sent.failed, sent.cameras[s.wide]!.waits], ['waiting', {}, s.downstream]);
    assert.deepEqual(names(s.master), ['Wide']);
    assert.deepEqual(changesOf(sent.plan).map(change => change.text), ['RCP 2'], 'Only that copy is not sent');
    s.fleet.power(s.leaf, true);
    for (let at = 0; s.session.sendState().state !== 'idle' && at < 400; at++) await delay(5);
    assert.deepEqual([s.session.sendState().state, names(s.leaf)], ['idle', ['Wide']], 'It goes by itself when the controller is back');
  } finally { await s.close(); }
});

test('any change to a camera takes its copies off and puts them back, and resending what it has changes nothing', async () => {
  const s = await setup();
  try {
    done(await s.route({ [s.receiver]: s.source, [s.downstream]: s.receiver }));
    const copies = () => [s.master, s.leaf].map(device => Object.keys(device.config.Camera)), before = copies();
    s.fleet.writes.length = 0;
    // An address never shows on a copy, and the copies are still made again (the user's rule, Nov 12).
    done(await s.set('ip', '10.20.20.9'));
    assert.equal(s.rio.config.Camera.original.IP, '10.20.20.9');
    assert.deepEqual(s.enables(), [[s.downstream, '0'], [s.receiver, '0'], [s.receiver, '1'], [s.downstream, '1']]);
    for (const [index, keys] of copies().entries()) {
      assert.equal(keys.length, 1);
      assert.notEqual(keys[0], before[index]![0], 'Each copy is a new camera on its controller');
    }
    for (const device of [s.master, s.leaf]) assert.deepEqual(names(device), ['Wide']);

    s.fleet.writes.length = 0;
    done(await s.set('ip', '10.20.20.9'));
    assert.deepEqual(s.fleet.writes, [], 'Nothing changed, so no copy is taken off');
  } finally { await s.close(); }
});

test('a controller that keeps a copy after its import is off has it deleted, and the renumbered camera comes back', async () => {
  const s = await setup();
  try {
    done(await s.route({ [s.receiver]: s.source }));
    const [old] = Object.keys(s.master.config.Camera) as [string];
    assert.equal(s.master.config.Camera[old].Number, '1');
    s.fleet.keepCopies = true;
    done(await s.set('number', '6'));
    assert.deepEqual(s.master.actions.flat().filter(row => row.delete).map(row => row.delete), [[old]]);
    assert.deepEqual(Object.values(object(s.master.config.Camera)).map(row => [row.Number, row.Name, row.Model]), [['6', 'Wide', 'Cyan - Imported']]);
    assert.deepEqual(Object.values((await s.confirmed()).copies), Object.keys(s.master.config.Camera));
  } finally { await s.close(); }
});

test('a copy the controller made again under a new key is found and replaced, with the old one it left behind', async () => {
  const s = await setup();
  try {
    done(await s.route({ [s.receiver]: s.source }));
    const key = (await s.confirmed()).copies[s.receiver]!, selector = s.master.actions.flat().find(row => row.update?.changes.auto_camera === '1')!.update.key;
    // Like the live RCP on Nov 12: the record names the old key, and the controller now holds the copy under a new one.
    // Here the old camera is also left behind.
    s.fleet.keepCopies = true;
    s.fleet.apply(s.master, { update: { key: selector, changes: { auto_camera: '0' } } });
    s.fleet.apply(s.master, { update: { key: selector, changes: { auto_camera: '1' } } });
    s.fleet.publish();
    const remade = Object.keys(s.master.config.Camera).find(other => other !== key)!;
    assert.deepEqual(Object.keys(s.master.config.Camera).sort(), [key, remade].sort());
    done(await s.set('number', '6'));
    assert.deepEqual(s.master.actions.flat().filter(row => row.delete).map(row => row.delete[0]).sort(), [key, remade].sort(), 'The left-behind camera and the copy made by hand both go');
    const after = Object.entries(object(s.master.config.Camera));
    assert.deepEqual(after.map(([, row]) => [row.Number, row.Name]), [['6', 'Wide']]);
    assert.deepEqual((await s.confirmed()).copies, { [s.receiver]: after[0]![0] });
  } finally { await s.close(); }
});

test('a rename opens only the controllers that have a copy, and none when there is no copy', async () => {
  const s = await setup(1);
  try {
    const others = [s.master, s.leaf, s.others[0]!], opened = () => others.map(device => device.opened);
    let before = opened();
    done(await s.set('name', 'Solo'));
    assert.deepEqual(opened(), before, 'With no copy no other controller is opened');

    done(await s.route({ [s.receiver]: s.source }));
    assert.deepEqual(names(s.master), ['Solo']);
    before = opened();
    s.fleet.writes.length = 0;
    done(await s.set('name', 'Wide renamed'));
    assert.deepEqual(names(s.master), ['Wide renamed']);
    assert.deepEqual(s.enables(), [[s.receiver, '0'], [s.receiver, '1']]);
    assert.ok(opened()[0]! > before[0]!);
    assert.deepEqual(opened().slice(1), before.slice(1), 'Controllers with no copy of this camera are not opened');
  } finally { await s.close(); }
});

test('a copy opens the controller gaining or losing it and the one it comes from, and no others', async () => {
  const s = await setup(1);
  try {
    const [truck] = s.ids as [string], all = [s.rio, s.master, s.leaf, s.others[0]!], opened = () => all.map(device => device.opened);
    let before = opened();
    done(await s.route({ [s.receiver]: s.source }));
    let after = opened();
    assert.ok(after[0]! > before[0]! && after[1]! > before[1]!);
    assert.deepEqual(after.slice(2), before.slice(2), 'Controllers the change doesn’t involve are not opened');

    // A controller nothing here touches can be off.
    s.fleet.power(s.leaf, false);
    before = opened();
    done(await s.route({ [s.receiver]: s.source, [truck]: s.receiver }));
    after = opened();
    assert.ok(after[1]! > before[1]! && after[3]! > before[3]!);
    assert.deepEqual(names(s.others[0]!), ['Wide']);

    // Taking one copy off leaves the controllers it isn't on alone.
    before = opened();
    done(await s.route({ [s.receiver]: s.source }));
    after = opened();
    assert.deepEqual(after.slice(1, 3), before.slice(1, 3));
    assert.ok(after[3]! > before[3]!);
    assert.deepEqual(names(s.others[0]!), []);
    assert.deepEqual(names(s.master), ['Wide']);
  } finally { await s.close(); }
});

test('a copy whose key was never recorded is found by where it comes from, and one already gone counts as done', async () => {
  const s = await setup();
  try {
    for (const gone of [false, true]) {
      done(await s.route({ [s.receiver]: s.source }));
      // A camera set up on the RCP itself, with the same number, is never taken for the copy.
      s.master.config.Camera.local = { Number: '1', Name: 'Wide', Model: 'Sony - Venice-IP' };
      await s.change(s.wide, camera => ({ ...camera, confirmed: { ...camera.confirmed!, copies: {} } }));
      if (gone) {
        const { key } = s.master.actions.flat().reverse().find(row => row.update?.changes.auto_camera === '1')!.update;
        s.fleet.apply(s.master, { update: { key, changes: { auto_camera: '0' } } }); s.fleet.publish();
        assert.deepEqual(Object.keys(s.master.config.Camera), ['local']);
      }
      s.fleet.writes.length = 0;
      done(await s.route({}));
      assert.deepEqual(Object.keys(s.master.config.Camera), ['local']);
      assert.deepEqual(s.enables(), gone ? [] : [[s.receiver, '0']]);
      delete s.master.config.Camera.local;
    }
  } finally { await s.close(); }
});

test('a camera set up on an RCP itself is never deleted as a copy, whatever key is on record', async () => {
  const s = await setup();
  try {
    done(await s.route({ [s.receiver]: s.source }));
    s.master.config.Camera.jib = { Number: '7', Name: 'Jib', Model: 'Sony - Venice-IP', IP: '10.20.20.7', Port: '80' };
    await s.change(s.wide, camera => ({ ...camera, confirmed: { ...camera.confirmed!, copies: { [s.receiver]: 'jib' } } }));
    await s.route({});
    assert.equal(s.master.config.Camera.jib?.Name, 'Jib');
  } finally { await s.close(); }
});

test('the rest of a rig is found from the controllers a read one lists, and only by reading', async () => {
  const s = await setup(1);
  try {
    done(await s.route({ [s.receiver]: s.source, [s.downstream]: s.receiver }));
    // Hubble was only given the first RCP. The last RCP is listed by the RIO alone, and one serial is left over from another job.
    const [truck] = s.ids as [string];
    s.fleet.remembered = ['cy-rcp-9-99'];
    s.fleet.sees = (from, to) => to !== s.others[0] || from === s.rio;
    s.fleet.publish();
    await s.session.edit(plan => ({ ...plan, controllers: plan.controllers.filter(row => row.id === s.receiver), cameras: [] }));
    const actions = () => s.devices.map(device => device.actions.length), before = actions();
    await s.session.call('refresh');
    const started = Date.now();
    const rig = await s.session.call('find-rig', { ignore: [] });
    assert.deepEqual(rig.found.map((device: { id: string }) => device.id).sort(), [s.source, s.downstream, truck].sort());
    assert.ok(Date.now() - started < 4000, 'A serial nothing answers to doesn’t hold the search up');
    assert.deepEqual(actions(), before, 'Nothing is written to any controller');
    // What it found can be added the way a typed address is, and comes in on its base address with its cameras.
    const rio = rig.found.find((device: { id: string }) => device.id === s.source);
    assert.equal(rio.base, '10.192.1.10');
    const imported = await s.session.call('import-device', { id: rio.id, address: rio.address || rio.base });
    assert.deepEqual(imported.existing.map((row: { number: string; copy: boolean }) => [row.number, row.copy]), [['1', false], ['2', false]]);
    assert.equal(imported.found.serial, s.source);
    // A controller that was removed by hand is left out.
    const again = await s.session.call('find-rig', { ignore: [s.source.toLowerCase(), truck] });
    assert.deepEqual(again.found.map((device: { id: string }) => device.id), [s.downstream]);
  } finally { await s.close(); }
});

test('the log says how long a send took and why it was not confirmed, and which controller gave a read no answer', async () => {
  const s = await setup();
  try {
    const lines = (stage: string) => (s.session.traces as { stage?: unknown; message?: unknown }[]).filter(row => row.stage === stage).map(row => String(row.message));
    done(await s.route({ [s.receiver]: s.source }));
    assert.match(lines('send').at(-1)!, /^Sent 1 step in \d+\.\d s$/);
    done(await s.set('name', 'Renamed'));
    assert.match(lines('send').at(-1)!, /^Sent 3 steps in \d+\.\d s$/);
    const refused = await s.set('ip', '10.20.20');
    assert.deepEqual(refused.failed, { [s.wide]: 'RIO 1-10 needs a valid camera IP' });
    assert.match(lines('send').at(-1)!, /, 1 not confirmed: RIO 1-10 needs a valid camera IP$/);

    // A quick read of controllers that all answer stays out of the log.
    const before = lines('read-timing').length;
    assert.deepEqual((await s.session.call('refresh', {})).failed, []);
    assert.equal(lines('read-timing').length, before);
    s.fleet.power(s.leaf, false);
    assert.deepEqual((await s.session.call('refresh', {})).failed, [s.downstream]);
    assert.match(lines('read-timing').at(-1)!, new RegExp('^Read 3 controllers in \\d+ ms, no answer from ' + s.downstream + '$'));
  } finally { await s.close(); }
});

// Nov 20, 2026: a RIO went off with its camera REMI'd to the Gateway and RCP 1. The Gateway stopped listing
// that RIO's cameras and kept the copy, so a move or a delete with the RIO off could not take it off.
test('copies come off while the camera they came from is off, and a copy nothing imports is removed on its own', async () => {
  const s = await setup();
  try {
    done(await s.route({ [s.receiver]: s.source, [s.downstream]: s.receiver }));
    const onMaster = Object.keys(s.master.config.Camera)[0]!;
    s.fleet.power(s.rio, false);
    // The copies stay, and nothing imports them any more.
    assert.deepEqual(names(s.master), ['Wide']);
    assert.deepEqual(Object.values(object(s.master.config.Remi)).flatMap(row => Object.values(object(object(row).Connections))).flatMap(peer => object(peer).cameras ?? []), []);
    done(await s.route({}));
    assert.deepEqual(names(s.master), []);
    assert.deepEqual(names(s.leaf), []);
    assert.deepEqual(s.master.actions.flat().filter(row => row.delete).map(row => row.delete), [[onMaster]]);
    assert.deepEqual((await s.confirmed()).copies, {});
  } finally { await s.close(); }
});

test('taking a copy off switches off the one import that feeds it', async () => {
  const s = await setup();
  try {
    done(await s.route({ [s.receiver]: s.source }, s.close2));
    s.fleet.writes.length = 0;
    done(await s.route({ [s.receiver]: s.source }));
    done(await s.route({}));
    assert.deepEqual(names(s.master), ['Close']);
    assert.deepEqual(s.fleet.writes, [{ device: s.receiver, enable: '1', sourceKey: 'original' }, { device: s.receiver, enable: '0', sourceKey: 'original' }]);
  } finally { await s.close(); }
});
