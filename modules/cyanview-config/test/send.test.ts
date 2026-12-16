import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as edit from '../src/plan/edits.js';
import { observe } from '../src/send/observe.js';
import { interrupts, only, stepsOf } from '../src/send/steps.js';
import { Show } from './send-rig.js';

const A = 'CY-RIO-1-1', B = 'CY-RIO-1-2', C = 'CY-RIO-1-3', M = 'CY-GATEWAY-2-1', R1 = 'CY-RCP-3-1', R2 = 'CY-RCP-3-2';
/** Cameras 1 and 2 on RIOs A and B, on the Master and both RCPs, sent. */
async function show(t: TestContext, cameras = 2) {
  const it = await Show.with([M, 'Gateway'], [R1, 'RCP'], [R2, 'RCP'], [A, 'RIO'], [B, 'RIO'], [C, 'RIO']);
  t.after(() => it.close());
  it.edit(plan => edit.setAutoMaster(edit.setMaster(plan, M), true));
  for (let number = 1; number <= cameras; number++) { it.camera(number); it.edit(plan => edit.assign(edit.setCopy(edit.setCopy(plan, 'c' + number, R1, true), 'c' + number, R2, true), 'c' + number, [A, B, C][number - 1]!)); }
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
  it.writes.length = 0;
  return it;
}
const camera = (it: Show, id: string) => it.plan.cameras.find(row => row.id === id)!;
const settle = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms));
const reach = async (test: () => boolean, what: string) => { for (let at = 0; at < 200; at++) { if (test()) return; await settle(10); } assert.fail(what); };

test('a first send puts every camera, copy and LAN IP where the plan has it, and nothing is left or sent twice', async t => {
  const it = await show(t);
  assert.deepEqual(it.on(A), ['1 1-VEN 10.20.100.101']);
  assert.deepEqual(it.on(M), ['copy 1 1-VEN', 'copy 2 2-VEN']);
  assert.deepEqual(it.lans(A), ['10.20.101.101/16']);
  assert.equal(camera(it, 'c1').confirmed!.values.password, 'pw1');
  await it.send();
  assert.deepEqual(it.writes, [], 'A send with nothing to do writes nothing');
});

test('settings of one element go in one write, and copies on one controller in one request', async t => {
  const it = await Show.with([M, 'Gateway'], [A, 'RIO']);
  t.after(() => it.close());
  for (const number of [1, 2, 3]) { it.camera(number); it.edit(plan => edit.assign(plan, 'c' + number, A)); }
  await it.send();
  it.edit(plan => ['c1', 'c2', 'c3'].reduce((next, id) => edit.setCopy(next, id, 'master', true), edit.setMaster(plan, M)));
  await it.send();
  assert.deepEqual(it.wrong(), []);
  const updates = it.writes.filter(row => row.on === A && row.request.update).map(row => Object.keys(row.request.update.changes).sort().join());
  assert.deepEqual(updates.filter(row => row.includes('ip') && row.includes('where')), ['interface,ip,mask,where'], 'A LAN IP is one write with its save');
  assert.equal(updates.filter(row => row === 'model,name,number').length, 3);
  assert.equal(updates.filter(row => row === 'ip,login,password').length, 3);
  assert.equal(it.writes.filter(row => row.on === M && Array.isArray(row.request) && row.request.length === 3).length, 1, 'Three copies in one request');
});

test('two RIOs swap: both let go of their LAN IP and camera before either takes the other’s', async t => {
  const it = await show(t);
  it.edit(plan => edit.swap(plan, A, B));
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
  assert.deepEqual([it.on(A), it.lans(A)], [['2 2-VEN 10.20.100.102'], ['10.20.101.102/16']]);
  const lan = it.writes.map((row, index) => ({ ...row, index })).filter(row => row.request.update?.changes?.where === 'etc'), last = it.writes.map((row, index) => row.request.delete ? index : -1);
  assert.equal(lan.length, 2);
  assert.ok(Math.min(...lan.map(row => row.index)) > Math.min(...last.filter(index => index >= 0)));
});

test('a swap starts only when both answer, and goes on by itself when the second one is back', async t => {
  const it = await show(t);
  it.power(B, false);
  it.edit(plan => edit.swap(plan, A, B));
  it.start();
  await reach(() => it.run.state().state === 'waiting', 'It waits');
  await settle();
  assert.deepEqual(it.writes, [], 'Nothing is taken off the one that is here');
  assert.equal(it.run.state().cameras.c1!.waits, B);
  it.power(B, true);
  await it.run.finished(); await it.save();
  assert.deepEqual([it.wrong(), it.left()], [[], []]);
});

test('a broken RIO is replaced while it is off, and is cleaned when it comes back', async t => {
  const it = await show(t);
  it.power(A, false);
  it.edit(plan => edit.replace(plan, A, C));
  it.start();
  await reach(() => it.run.state().state === 'waiting', 'Only the old one is left');
  assert.deepEqual([it.on(C), it.lans(C), it.on(M), it.on(R1)], [['1 1-VEN 10.20.100.101'], ['10.20.101.101/16'], ['copy 1 1-VEN', 'copy 2 2-VEN'], ['copy 1 1-VEN', 'copy 2 2-VEN']]);
  assert.deepEqual(it.on(A), ['1 1-VEN 10.20.100.101'], 'Still on the one that is off');
  it.power(A, true);
  await it.run.finished(); await it.save();
  assert.deepEqual([it.on(A), it.lans(A), it.wrong(), it.left()], [[], [], [], []]);
});

test('a camera stays on its old controller until its new one answers', async t => {
  const it = await show(t);
  it.power(C, false);
  it.edit(plan => edit.assign(plan, 'c1', C));
  it.start();
  await reach(() => it.run.state().state === 'waiting', 'It waits');
  assert.deepEqual([it.on(A), it.on(M), it.on(R1)], [['1 1-VEN 10.20.100.101'], ['copy 1 1-VEN', 'copy 2 2-VEN'], ['copy 1 1-VEN', 'copy 2 2-VEN']]);
  it.power(C, true);
  await it.run.finished(); await it.save();
  assert.deepEqual([it.on(A), it.on(C), it.wrong()], [[], ['1 1-VEN 10.20.100.101'], []]);
});

test('a changed number takes the copies off and makes them again, and two cameras trade numbers', async t => {
  const it = await show(t);
  it.edit(plan => edit.swapNumbers(plan, 'c1', 'c2'));
  assert.deepEqual([...interrupts(it.plan)].sort(), ['c1', 'c2'], 'Both are interrupted, so a recording one can be asked about');
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
  assert.deepEqual(it.on(R2), ['copy 1 2-VEN', 'copy 2 1-VEN']);
});

test('an RCP that is off holds up only its own copies, and gets the right ones when it is back', async t => {
  const it = await show(t);
  it.power(R2, false);
  it.edit(plan => edit.setNumber(plan, 'c1', '7'));
  it.start();
  await reach(() => it.run.state().state === 'waiting', 'Only the RCP is left');
  assert.deepEqual([it.on(A), it.on(M), it.on(R1), it.on(R2)], [['7 1-VEN 10.20.100.101'], ['copy 2 2-VEN', 'copy 7 1-VEN'], ['copy 2 2-VEN', 'copy 7 1-VEN'], ['copy 1 1-VEN', 'copy 2 2-VEN']]);
  it.power(R2, true);
  await it.run.finished(); await it.save();
  assert.deepEqual([it.on(R2), it.wrong(), it.left()], [['copy 2 2-VEN', 'copy 7 1-VEN'], [], []]);
});

test('a number someone put on a controller by hand is not used twice, and Retry goes on from there', async t => {
  const it = await show(t);
  it.gear.get(C)!.addCamera('byhand', { Number: '3', Name: 'Theirs', Model: 'Sony - Venice-IP', IP: '10.20.100.9', Port: '80', Login: '', Password: '' });
  it.camera(3); it.edit(plan => edit.assign(plan, 'c3', C));
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'Wide'));
  const state = await it.send();
  assert.deepEqual(state.failed, { c3: 'RIO 1-3 already has a camera 3 (Theirs)' });
  assert.deepEqual(it.on(A), ['1 Wide 10.20.100.101'], 'The others go');
  assert.equal(it.gear.get(C)!.config.Camera.byhand.Name, 'Theirs', 'Theirs is left alone');
  delete it.gear.get(C)!.config.Camera.byhand;
  const again = await it.send({ cameras: ['c3'] });
  assert.deepEqual([again.failed, it.wrong()], [{}, []]);
});

test('a LAN IP another controller has is refused, by name, and nothing is changed', async t => {
  const it = await show(t);
  it.add('CY-RIO-9-9', 'RIO', false).config.IP.x = { IP: '10.20.101.50', Interface: 'LAN1', Type: 'LAN', mask: '16' };
  it.edit(plan => edit.setLan(plan, A, '10.20.101.50/16'));
  const state = await it.send();
  assert.deepEqual(state.failed, { [A]: 'RIO 1-1 can’t have 10.20.101.50: CY-RIO-9-9 has it' });
  assert.deepEqual(it.lans(A), ['10.20.101.101/16']);
});

test('a camera made by a send whose answer never came is found again, and not made twice', async t => {
  const it = await show(t);
  it.camera(3); it.edit(plan => edit.assign(plan, 'c3', C));
  // The LAN IP takes two writes, the camera's element is the third.
  const gear = it.gear.get(C)!;
  gear.loseAt = { writes: 3, before: false };
  gear.onLost = () => setTimeout(() => it.power(C, true), 30);
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
  assert.deepEqual(it.on(C), ['3 3-VEN 10.20.100.103']);
  assert.equal(it.writes.filter(row => row.on === C && row.request.new?.[0] === 'CyElement.Camera').length, 1);
});

test('the worker stopping in the middle: nothing goes on by itself, what was done is known, and Send finishes it', async t => {
  const it = await show(t);
  it.camera(3); it.edit(plan => edit.assign(plan, 'c3', C));
  it.edit(plan => edit.swap(plan, A, B));
  it.start();
  await reach(() => it.writes.length >= 6, 'It is in the middle');
  it.run.dispose();
  const before = it.writes.length;
  // The saved plan is as it was when Send was pressed: only the journal knows of the rest.
  await it.journal.close(); await it.worker();
  assert.equal(it.journal.interrupted, true);
  await settle();
  assert.ok(it.writes.length <= before + 1, 'Nothing is sent by itself');
  assert.ok(it.left().length > 0);
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left(), it.journal.interrupted], [{}, [], [], false]);
});

test('Stop finishes what each controller is doing and leaves the rest not sent', async t => {
  const it = await show(t);
  it.edit(plan => edit.swap(plan, A, B));
  it.start();
  await reach(() => it.writes.length >= 2, 'It is in the middle');
  it.run.stop();
  await it.run.finished(); await it.save();
  const count = it.writes.length;
  await settle();
  assert.equal(it.writes.length, count);
  assert.ok(it.left().length > 0);
  await it.send();
  assert.deepEqual([it.wrong(), it.left()], [[], []]);
});

test('settings alone go without the controller, Master or clear changes beside them, and the copies come back where they were', async t => {
  const it = await show(t);
  it.edit(plan => edit.assign(edit.setCopy(edit.setSetting(plan, 'c1', 'ip', '10.20.100.201'), 'c1', R1, false), 'c1', C));
  const state = await it.send({ cameras: ['c1'], settings: true });
  assert.deepEqual(state.failed, {});
  assert.deepEqual([it.on(A), it.on(C), it.on(R1), it.on(M)], [['1 1-VEN 10.20.100.201'], [], ['copy 1 1-VEN', 'copy 2 2-VEN'], ['copy 1 1-VEN', 'copy 2 2-VEN']]);
  assert.ok(it.left().includes('Controller RIO 1-3'));
  await it.send();
  assert.deepEqual([it.wrong(), it.left()], [[], []]);
});

test('an edit made during a send stays not sent, and only what was sent is confirmed', async t => {
  const it = await show(t);
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'First'));
  it.start();
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'Second'));
  await it.run.finished(); await it.save();
  assert.equal(camera(it, 'c1').name, 'Second');
  assert.equal(camera(it, 'c1').confirmed!.values.name, 'First');
  assert.deepEqual(it.left(), ['name']);
});

test('a camera deleted from the sheet while it is being made comes off its controller again', async t => {
  const it = await show(t);
  it.camera(3); it.edit(plan => edit.assign(plan, 'c3', C));
  it.start();
  await reach(() => it.writes.some(row => row.on === C && row.request.new?.[0] === 'CyElement.Camera'), 'It is being made');
  it.plan = edit.deleteCamera(it.plan, 'c3');
  await it.run.finished(); await it.save();
  assert.ok(it.left().some(text => text.startsWith('Delete camera 3')));
  await it.send();
  assert.deepEqual([it.on(C), it.wrong(), it.left()], [[], [], []]);
});

test('a camera sent on its own goes while another still waits for a controller that is off', async t => {
  const it = await show(t);
  it.power(C, false);
  it.camera(3); it.edit(plan => edit.assign(plan, 'c3', C));
  it.start();
  await reach(() => it.run.state().state === 'waiting', 'Camera 3 waits');
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'Wide'));
  it.start({ cameras: ['c1'], settings: true });
  await reach(() => it.on(R1).includes('copy 1 Wide'), 'Camera 1 goes');
  it.power(C, true);
  await it.run.finished(); await it.save();
  assert.deepEqual([it.wrong(), it.left()], [[], []]);
});

test('cancelling a camera that waits ends the send, and nothing is sent when its controller comes', async t => {
  const it = await show(t);
  it.power(C, false);
  it.camera(3); it.edit(plan => edit.assign(plan, 'c3', C));
  it.start({ cameras: ['c3'] });
  await reach(() => it.run.state().state === 'waiting', 'It waits');
  it.run.cancel('c3');
  it.run.stop();
  await it.run.finished();
  it.power(C, true);
  await settle();
  assert.deepEqual(it.on(C), []);
});

test('a controller added to be cleared is emptied first, and its copies come back', async t => {
  const it = await show(t);
  for (const number of [3, 4]) it.gear.get(C)!.addCamera('old' + number, { Number: String(number), Name: 'Old', Model: 'Sony - Venice-IP', IP: '10.20.100.9', Port: '80', Login: '', Password: '' });
  it.camera(3);
  it.edit(plan => ({ ...edit.assign(plan, 'c3', C), controllers: edit.assign(plan, 'c3', C).controllers.map(row => row.id === C || row.id === R1 ? { ...row, clearFirst: true as const } : row) }));
  const state = await it.send();
  assert.deepEqual([state.failed, it.on(C), it.wrong(), it.left()], [{}, ['3 3-VEN 10.20.100.103'], [], []]);
});

test('reading a controller only says what differs, and the plan stays as it is', async t => {
  const it = await show(t), gear = it.gear.get(A)!, row = Object.values(gear.config.Camera)[0] as Record<string, string>, rio = it.plan.controllers.find(item => item.id === A)!;
  const before = structuredClone(it.plan);
  assert.deepEqual([...observe(it.plan, rio, gear.config).cameras], []);
  row.IP = '10.20.100.250';
  gear.addCamera('byhand', { Number: '9', Name: 'Theirs', Model: 'Sony - Venice-IP', IP: '10.20.100.9', Port: '80', Login: '', Password: '' });
  const seen = observe(it.plan, rio, gear.config);
  assert.deepEqual([...seen.cameras], [['c1', { kind: 'differs', controller: A, values: { ip: '10.20.100.250' } }]]);
  assert.deepEqual(seen.existing.map(item => [item.number, item.name, item.copy]), [['9', 'Theirs', false]]);
  const master = it.plan.controllers.find(item => item.id === M)!;
  it.gear.get(M)!.config.Camera = {};
  assert.deepEqual(observe(it.plan, master, it.gear.get(M)!.config).cameras.get('c1')?.kind, 'unlinked');
  assert.deepEqual(it.plan, before);
});

test('the journal: only this user can read it, a torn last line is left out, and nothing is put in twice', async t => {
  const it = await show(t), path = join(it.folder, 'cyanview-sent.jsonl');
  assert.equal(statSync(path).mode & 0o777, 0o600);
  const saved = structuredClone(it.plan);
  it.edit(plan => edit.deleteCamera(plan, 'c2'));
  it.start(); await it.run.finished();
  const once = it.journal.into(it.plan);
  assert.deepEqual(it.journal.into(once), once);
  assert.deepEqual(once.removals, []);
  await it.journal.close();
  const { appendFileSync } = await import('node:fs');
  appendFileSync(path, '{"n":99,"what":"confir');
  it.plan = saved; await it.worker();
  assert.ok(!readFileSync(path, 'utf8').includes('confir"') && !readFileSync(path, 'utf8').includes('"n":99'));
});

test('steps: a camera sent alone takes its RIO’s LAN IP with it, and nothing else', async t => {
  const it = await show(t);
  it.camera(3);
  it.edit(plan => edit.setSetting(edit.assign(plan, 'c3', C), 'c1', 'name', 'Wide'));
  it.plan = { ...it.plan, controllers: it.plan.controllers.map(row => row.id === C ? { ...row, confirmed: { lans: [] } } : row) };
  assert.deepEqual([...new Set(stepsOf(it.plan, () => true, only(it.plan, ['c3'])).map(step => step.camera ?? step.controller))].sort(), [C, 'c3']);
});

test('a controller that was never read and only needs its LAN IP gets it', async t => {
  const it = await show(t);
  it.add('CY-RCP-5-5', 'RCP');
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
  assert.equal(it.lans('CY-RCP-5-5').length, 1);
});

test('what is confirmed after the journal was emptied and the worker restarted is not taken for old', async t => {
  const it = await show(t);
  assert.ok(it.plan.journal!.through > 0);
  await it.journal.close(); await it.worker();
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'Wide'));
  await it.send();
  assert.deepEqual([camera(it, 'c1').confirmed!.values.name, it.left()], ['Wide', []]);
});

test('a plan saved with more than the journal has on disk still takes what is confirmed next', async t => {
  const it = await show(t), path = join(it.folder, 'cyanview-sent.jsonl');
  it.plan = { ...it.plan, journal: { ...it.plan.journal!, through: it.plan.journal!.through + 5 } };
  await it.journal.close(); await it.worker();
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'Wide'));
  await it.send();
  assert.equal(camera(it, 'c1').confirmed!.values.name, 'Wide');
  assert.ok(readFileSync(path, 'utf8').length > 0);
});

test('a camera given another Type while it is being made leaves nothing half made behind', async t => {
  const it = await show(t);
  it.camera(3); it.edit(plan => edit.assign(plan, 'c3', C));
  // The RIO makes the camera and doesn't answer about its settings, so it stays half made.
  const gear = it.gear.get(C)!, seen = gear.onAction!;
  gear.onAction = request => { seen(request); if (request.new?.[0] === 'CyElement.Camera') gear.holdAction = 'update'; };
  it.start();
  await reach(() => !!it.journal.into(it.plan).cameras.find(row => row.id === 'c3')!.confirmed?.partial, 'It is being made');
  it.run.dispose(); gear.releaseActionReplies(); gear.onAction = seen; await it.journal.close(); await it.worker();
  it.edit(plan => edit.setType(edit.setType(plan, 'c3', ''), 'c3', 'RIO'));
  await it.send();
  assert.deepEqual([it.on(C), it.wrong(), it.left()], [[], [], []]);
});

test('a copy waits for another camera’s with its number to come off, however long that takes', async t => {
  const it = await show(t), slow = it.gear.get(R1)!, master = it.gear.get(M)!, twice: string[][] = [];
  it.edit(plan => edit.setCopy(edit.setCopy(plan, 'c2', R1, false), 'c2', R2, false)); await it.send();
  master.changed = () => { const numbers = Object.values(master.config.Camera).map(row => String((row as { Number: string }).Number)); if (new Set(numbers).size < numbers.length) twice.push(numbers); };
  // Camera 1's copy on the Master can't go before the ones made from it, and this RCP takes its time.
  slow.holdAction = 'update';
  it.edit(plan => edit.swapNumbers(plan, 'c1', 'c2'));
  it.start();
  await reach(() => it.on(B)[0]!.startsWith('1 '), 'Camera 2 has its number');
  await settle(100);
  slow.releaseActionReplies();
  await it.run.finished(); await it.save();
  assert.deepEqual([twice, it.wrong(), it.left()], [[], [], []]);
});

test('an RCP that has never been read and is off is waited for, and gets its LAN IP', async t => {
  const it = await show(t);
  it.add('CY-RCP-5-5', 'RCP'); it.power('CY-RCP-5-5', false);
  it.start();
  await reach(() => it.run.state().state === 'waiting', 'It waits');
  assert.equal(it.run.state().controllers['CY-RCP-5-5']!.waits, 'CY-RCP-5-5');
  it.power('CY-RCP-5-5', true);
  await it.run.finished(); await it.save();
  assert.equal(it.lans('CY-RCP-5-5').length, 1);
});

test('a copy taken straight from a RIO by an RCP that is off is made again when the camera has changed', async t => {
  const it = await show(t);
  it.edit(plan => edit.setCopy(plan, 'c1', 'master', false)); await it.send();
  assert.deepEqual(it.wrong(), []);
  it.power(R2, false);
  it.edit(plan => edit.setNumber(plan, 'c1', '7'));
  it.start();
  await reach(() => it.run.state().state === 'waiting', 'Only the RCP is left');
  it.run.stop(); await it.run.finished(); await it.save();
  assert.ok(it.left().length > 0, 'It is still said to be not sent');
  it.power(R2, true);
  await it.send();
  assert.deepEqual([it.on(R2), it.wrong(), it.left()], [['copy 2 2-VEN', 'copy 7 1-VEN'], [], []]);
});

test('a camera deleted on its controller reads as missing, and is made there again when the owner says so', async t => {
  const it = await show(t), gear = it.gear.get(A)!;
  gear.config.Camera = {};
  const rio = it.plan.controllers.find(row => row.id === A)!;
  assert.deepEqual([...observe(it.plan, rio, gear.config).cameras], [['c1', { kind: 'missing', controller: A }]]);
  assert.deepEqual(it.left(), [], 'Reading it changes nothing');
  it.edit(plan => edit.restoreToController(plan, 'c1'));
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
});

test('a copy already on an RCP is taken as it is when it is right, and made again when its number is old', async t => {
  for (const number of ['1', '7']) {
    const it = await show(t);
    it.edit(plan => edit.setCopy(edit.setCopy(plan, 'c1', R1, false), 'c1', R2, false)); await it.send(); it.writes.length = 0;
    // The copies are there and Hubble doesn't know, as when its own record of them was lost.
    it.plan = { ...it.plan, cameras: it.plan.cameras.map(row => row.id === 'c1' ? { ...row, confirmed: { ...row.confirmed!, links: {}, copies: {}, linkedAt: {}, values: { ...row.confirmed!.values, number } }, number } : row) };
    for (const row of Object.values(it.gear.get(A)!.config.Camera)) (row as { Number: string }).Number = number;
    const state = await it.send();
    assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
    assert.equal(it.writes.filter(row => row.on === M && row.request.update?.changes.auto_camera === '0').length, number === '1' ? 0 : 1);
  }
});

test('a controller that is cleared or taken out of Devices leaves no copies of its cameras on the others', async t => {
  for (const change of [(it: Show) => edit.clearController(it.plan, A), (it: Show) => edit.removeController(it.plan, A)]) {
    const it = await show(t);
    it.edit(() => change(it));
    assert.ok(it.left().includes('Delete camera 1 from Master') || it.left().some(text => text.startsWith('Delete camera 1')));
    await it.send();
    assert.deepEqual([it.on(M), it.on(R1), it.on(R2)], [['copy 2 2-VEN'], ['copy 2 2-VEN'], ['copy 2 2-VEN']]);
    // One that is out of Devices keeps its LAN IP, and that is refused to another while it answers.
    it.power(A, false);
    it.edit(plan => edit.assign(plan, 'c1', C)); await it.send();
    assert.deepEqual([it.on(M), it.wrong(), it.left()], [['copy 1 1-VEN', 'copy 2 2-VEN'], [], []]);
  }
});

// Found on two real RIOs (Dec 16, 2026): a controller takes about 0.4 s to make a copy, and Hubble is back on it sooner.
test('a copy that turns up after the connection was cut is taken on a Master that is full', async t => {
  const it = await show(t);
  it.gear.get(M)!.config.Product.MaxCam = String(it.on(M).length);
  it.plan = { ...it.plan, cameras: it.plan.cameras.map(row => row.id === 'c1' ? { ...row, confirmed: { ...row.confirmed!, links: {}, copies: {}, linkedAt: {} } } : row) };
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left()], [{}, [], []]);
});

test('a copy nobody recorded comes off when its circle is turned off before the next send', async t => {
  const it = await show(t);
  it.edit(plan => edit.setCopy(edit.setCopy(plan, 'c1', R1, false), 'c1', R2, false)); await it.send();
  it.plan = { ...it.plan, cameras: it.plan.cameras.map(row => row.id === 'c1' ? { ...row, confirmed: { ...row.confirmed!, links: {}, copies: {}, linkedAt: {} } } : row) };
  // The worker stops as it goes to make that copy again.
  const journal = it.journal, creating = journal.creating.bind(journal);
  await new Promise<void>(done => { journal.creating = async row => { await creating(row); done(); return new Promise(() => undefined); }; it.start(); });
  it.run.dispose(); await journal.close(); await it.worker();
  it.edit(plan => edit.setCopy(plan, 'c1', 'master', false));
  const state = await it.send();
  assert.deepEqual([state.failed, it.on(M).filter(text => text.startsWith('copy 1 ')), it.left()], [{}, [], []]);
});

test('a camera that was deleted takes the reason its send failed with it', async t => {
  const it = await show(t);
  it.gear.get(M)!.config.Product.MaxCam = String(it.on(M).length);
  it.camera(9); it.edit(plan => edit.setCopy(edit.assign(plan, 'c9', A), 'c9', 'master', true));
  assert.match((await it.send()).failed.c9 ?? '', /room for only/);
  it.edit(plan => edit.deleteCamera(plan, 'c9'));
  assert.deepEqual((await it.send()).failed, {});
});

test('a LAN IP whose making was cut off is made again without waiting for a report that never comes', async t => {
  const it = await show(t), gear = it.gear.get(A)!;
  gear.config.IP.unfinished = { IP: '', Interface: 'LAN1', mask: '16', Type: 'LAN', ReadOnly: false, NoDelete: false };
  gear.unsavedLans.add('unfinished');
  await it.journal.creating({ camera: '', controller: A, before: Object.keys(gear.config.IP).filter(key => key !== 'unfinished'), number: '', name: '', lan: true });
  await it.journal.close(); await it.worker(); it.writes.length = 0;
  it.edit(plan => edit.setExtraLans(plan, A, [{ id: 'x', address: '198.51.100.5/24' }]));
  const before = performance.now(), state = await it.send(), took = performance.now() - before;
  assert.deepEqual([state.failed, it.lans(A).sort(), it.left(), gear.config.IP.unfinished], [{}, ['10.20.101.101/16', '198.51.100.5/24'], [], undefined]);
  assert.ok(took < it.timing.reportMs, 'it waited ' + Math.round(took) + ' ms');
});

/** Cuts the settings connection of a controller at its next writes, as a bad cable does: the write arrives, its answer doesn't. */
const flicker = (it: Show, serial: string, times: number) => {
  const gear = it.gear.get(serial)!, was = gear.onAction; let left = times, cuts = 0;
  gear.onAction = request => { was?.(request); if (left-- > 0) { cuts++; setImmediate(() => { gear.setReachable(false); gear.setReachable(true); }); } };
  return () => cuts;
};
test('a connection that drops again and again for a moment does not fail the send', async t => {
  const it = await show(t), cuts = flicker(it, A, 9);
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'Crane'));
  const state = await it.send();
  assert.deepEqual([state.failed, it.wrong(), it.left(), cuts() >= 6], [{}, [], [], true]);
});

test('a controller that drops every time is told of once it has had its time', async t => {
  const it = await show(t); it.timing.giveUpMs = 300; flicker(it, A, Infinity);
  it.edit(plan => edit.setSetting(plan, 'c1', 'name', 'Crane'));
  const began = performance.now(), state = await it.send(), took = performance.now() - began;
  assert.match(state.failed.c1 ?? '', /did not respond/);
  assert.ok(took >= 300 && took < 3000, String(took));
});

test('a camera sent by itself to another RIO takes its LAN IP off the one it was on', async t => {
  const it = await show(t);
  assert.deepEqual(it.lans(A), ['10.20.101.101/16']);
  it.edit(plan => edit.assign(plan, 'c1', C));
  const state = await it.send({ cameras: ['c1'] });
  assert.deepEqual([state.failed, it.lans(A), it.lans(C), it.on(A), it.on(C)], [{}, [], ['10.20.101.101/16'], [], ['1 1-VEN 10.20.100.101']]);
  // A controller can be sent alone too, with what is to come off it.
  it.edit(plan => edit.clearController(plan, B));
  assert.deepEqual([(await it.send({ cameras: [], controllers: [B] })).failed, it.lans(B), it.on(B)], [{}, [], []]);
});
