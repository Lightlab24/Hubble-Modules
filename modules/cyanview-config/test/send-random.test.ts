import assert from 'node:assert/strict';
import { test } from 'node:test';
import { camerasOn } from '../src/plan/derive.js';
import * as edit from '../src/plan/edits.js';
import type { ShowPlan } from '../src/plan/types.js';
import { Show } from './send-rig.js';

// Random shows, with controllers losing power in the middle of a write, the worker stopping, and edits while a send is
// going. However it went, once everything is back one more Send leaves the gear exactly as the plan has it.
const shoots = Number(process.env.CYANVIEW_SEND_SHOOTS ?? 25), seed = Number(process.env.CYANVIEW_SEND_SEED ?? 1);
const random = (from: number) => () => { from = (from + 0x6d2b79f5) | 0; let t = Math.imul(from ^ (from >>> 15), 1 | from); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const asked = (plan: ShowPlan) => plan.cameras.map(({ confirmed, released, ...row }) => { void confirmed; void released; return row; });

async function shoot(number: number) {
  const roll = random(number), pick = <T>(rows: readonly T[]) => rows[Math.floor(roll() * rows.length)]!, log: string[] = [];
  const it = await Show.with(['CY-GATEWAY-2-1', 'Gateway'], ['CY-RCP-3-1', 'RCP'], ['CY-RCP-3-2', 'RCP'], ['CY-RIO-1-1', 'RIO'], ['CY-RIO-1-2', 'RIO'], ['CY-RIO-1-3', 'RIO'], ['CY-RIO-1-4', 'RIO']);
  const serials = [...it.gear.keys()], rios = serials.filter(serial => serial.includes('RIO')), rcps = serials.filter(serial => !serial.includes('RIO'));
  let next = 5;
  const edits: Record<string, () => void> = {
    assign: () => { it.edit(plan => edit.assign(plan, pick(plan.cameras).id, pick(roll() < 0.8 ? rios : rcps))); },
    unassign: () => { it.edit(plan => edit.unassign(plan, pick(plan.cameras).id)); },
    type: () => { it.edit(plan => edit.setType(plan, pick(plan.cameras).id, pick(['RIO', 'Master'] as const))); },
    swap: () => { it.edit(plan => edit.swap(plan, pick(rios), pick(rios))); },
    replace: () => { it.edit(plan => edit.replace(plan, pick(rios), pick(rios))); },
    number: () => { it.edit(plan => edit.setNumber(plan, pick(plan.cameras).id, String(1 + Math.floor(roll() * 20)))); },
    numbers: () => { it.edit(plan => edit.swapNumbers(plan, pick(plan.cameras).id, pick(plan.cameras).id)); },
    copy: () => { it.edit(plan => edit.setCopy(plan, pick(plan.cameras).id, pick(['master', ...rcps]), roll() < 0.6)); },
    name: () => { it.edit(plan => edit.setSetting(plan, pick(plan.cameras).id, pick(['name', 'login']), 'N' + Math.floor(roll() * 1000))); },
    ip: () => { it.edit(plan => edit.setSetting(plan, pick(plan.cameras).id, 'ip', '10.20.50.' + Math.floor(roll() * 250))); },
    master: () => { it.edit(plan => edit.setMaster(plan, pick(rcps))); },
    // Never one another controller has in the plan: Hubble refuses that by name, and it stays not sent.
    lan: () => { const address = '10.20.77.' + (1 + Math.floor(roll() * 250)) + '/16'; if (!it.plan.controllers.some(row => row.lanIp === address)) it.edit(plan => edit.setLan(plan, pick(serials), address)); },
    add: () => { if (it.plan.cameras.length < 7 && !it.plan.cameras.some(row => row.number === String(20 + next))) it.camera(20 + next++); },
    remove: () => { if (it.plan.cameras.length > 2) it.edit(plan => edit.deleteCamera(plan, pick(plan.cameras).id)); },
    clear: () => { const id = pick(serials); it.edit(plan => ({ ...plan, controllers: plan.controllers.map(row => row.id === id ? { ...row, clearFirst: true as const } : row) })); },
  };
  const change = () => { const name = pick(Object.keys(edits)); try { edits[name]!(); log.push(name); } catch (error) { if (!(error instanceof edit.EditRefused)) throw error; } };
  try {
    for (const camera of [1, 2, 3, 4]) it.camera(camera);
    it.edit(plan => edit.setAutoMaster(edit.setMaster(plan, rcps[0]!), true));
    for (let at = 0; at < 4; at++) change();
    for (let round = 0; round < 3; round++) {
      for (let at = Math.floor(roll() * 5); at >= 0; at--) change();
      for (const serial of serials) {
        if (roll() < 0.15) { it.power(serial, false); log.push('off ' + serial); }
        else if (roll() < 0.3) { const gear = it.gear.get(serial)!, back = roll() * 30; gear.loseAt = { writes: 1 + Math.floor(roll() * 6), before: roll() < 0.5 }; gear.onLost = () => { it.fleet.power(gear, false); log.push('lost ' + serial); setTimeout(() => it.power(serial, true), back); }; }
      }
      const before = asked(it.plan);
      it.start(roll() < 0.8 ? 'all' : { cameras: [pick(it.plan.cameras).id], settings: roll() < 0.5 });
      assert.deepEqual(asked(it.plan), before, 'Sending never changes the plan');
      log.push('send');
      await wait(roll() * 60);
      const what = roll();
      if (what < 0.25) { log.push('worker stops'); it.run.dispose(); await it.journal.close(); if (roll() < 0.5) it.edit(plan => plan); await it.worker(); }
      else if (what < 0.5) { change(); it.start('all'); log.push('send'); await wait(roll() * 40); }
      else if (what < 0.6) { it.run.stop(); log.push('stop'); }
      if (roll() < 0.4) await it.save();
    }
    for (const serial of serials) { it.gear.get(serial)!.loseAt = undefined; }
    await wait(35);
    for (const serial of serials) { it.gear.get(serial)!.loseAt = undefined; it.power(serial, true); }
    const before = asked(it.edit(plan => plan));
    // One Send that ends with failures can leave another to finish, as for a person who presses Retry.
    for (let again = 0; again < 3; again++) { const state = await Promise.race([it.send(), wait(15000).then(() => { throw new Error('It never ended: ' + JSON.stringify(it.run.state())); })]); log.push('last ' + JSON.stringify(state.failed)); if (!it.left().length) break; }
    assert.deepEqual([it.wrong(), it.left(), it.plan.removals], [[], [], []]);
    assert.deepEqual(asked(it.plan), before);
  } catch (error) { throw new Error('Shoot ' + number + ': ' + log.join(', ') + '\n' + (error instanceof Error ? error.message + error.stack : error)); }
  finally { await it.close(); }
}
test('random shows with power loss, worker stops and edits in the middle end with the gear as the plan has it', async () => {
  const failures: string[] = [];
  for (let start = 0; start < shoots; start += 8) await Promise.all(Array.from({ length: Math.min(8, shoots - start) }, (_, index) => shoot(seed + start + index).catch(error => { failures.push(String(error.message)); })));
  assert.equal(failures.length, 0, failures.length + ' of ' + shoots + '\n' + failures.slice(0, 2).join('\n\n'));
});
