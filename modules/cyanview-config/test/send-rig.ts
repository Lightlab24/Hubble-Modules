import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseFromSerial, object, type RecordValue } from '../src/model.js';
import { camerasOn, controllerOf, hostOf, lanOf, linksOf } from '../src/plan/derive.js';
import * as edit from '../src/plan/edits.js';
import { changesOf, presentLinks } from '../src/plan/status.js';
import { emptyShow, type ControllerKind, type ShowPlan } from '../src/plan/types.js';
import { isRemiModel } from '../src/remi-model.js';
import { SendJournal } from '../src/send/journal.js';
import { SendRun, type SendHost, type SendState, type SendTiming } from '../src/send/run.js';
import { SimulatedController, SimulatedRemiFleet } from '../src/simulated/controller.js';
import { CyanviewClient } from '../src/transport.js';

/** Simulated controllers, a plan, and what a worker keeps between them. */
export class Show {
  gear = new Map<string, SimulatedController>();
  fleet = new SimulatedRemiFleet([]);
  plan: ShowPlan = emptyShow();
  journal!: SendJournal;
  run!: SendRun;
  states: SendState[] = [];
  /** Every write on every controller, in the order they arrived. */
  writes: { on: string; request: RecordValue }[] = [];
  /** A worker lives on while a send waits. A test needs telling. */
  private alive = setInterval(() => undefined, 1000);
  readonly folder = mkdtempSync(join(tmpdir(), 'cyanview-send-'));
  timing: SendTiming = { reportMs: 400, remiMs: 400, retryMs: 25, openMs: 400, giveUpMs: 2000 };
  static async with(...controllers: [string, ControllerKind][]) { const show = new Show(); for (const [serial, kind] of controllers) show.add(serial, kind); await show.worker(); return show; }
  add(serial: string, kind: ControllerKind, inPlan = true) {
    const gear = new SimulatedController();
    gear.config.Product = { Serial: serial, Name: kind === 'Gateway' ? 'GATEWAY' : kind, MaxCam: 'unlimited' };
    gear.config.IP = { protected: { IP: baseFromSerial(serial), Interface: 'LAN1', Type: 'Local', mask: '16', ReadOnly: true, NoDelete: true } };
    gear.onAction = request => { this.writes.push({ on: serial, request }); };
    this.gear.set(serial, gear); this.fleet.adopt([gear]);
    if (inPlan) { this.plan = edit.addController(this.plan, { id: serial, kind, serial, info: { address: baseFromSerial(serial) } }); if (kind !== 'RIO') this.plan = edit.useSpare(this.plan, serial); }
    return gear;
  }
  private host: Pick<SendHost, 'open' | 'probe' | 'changed'> = {
    open: async (controller, signal) => {
      const gear = [...this.gear.values()].find(row => row.answers(baseFromSerial(controller.serial)));
      if (!gear || this.fleet.off.has(gear)) throw new Error('offline');
      const client = new CyanviewClient(baseFromSerial(controller.serial), { socket: gear.socket, timeout: 400 });
      await client.connect(signal);
      return client;
    },
    probe: async address => [...this.gear].find(([, row]) => row.answers(address))?.[0] ?? '',
    changed: state => { this.states.push(state); },
  };
  /** A worker that has just started. */
  async worker() { this.journal = await SendJournal.open(this.folder); this.plan = this.journal.into(this.plan); 
    // A worker that has stopped writes nothing more, to its journal or to a controller.
    const journal = this.journal, mine = async <T>(run: () => Promise<T>) => { if (this.journal !== journal) throw new Error('This worker has stopped'); return run(); };
    this.run = new SendRun(this.plan, { ...this.host, confirmed: event => mine(() => journal.confirmed(event)), creating: row => mine(() => journal.creating(row)), began: () => mine(() => journal.began()), ended: () => mine(() => journal.ended()) }, this.journal.unfinished(), this.timing); }
  /** An edit the way a page call makes one: on everything confirmed so far. */
  edit(change: (plan: ShowPlan) => ShowPlan) { this.plan = change(this.journal.into(this.plan)); return this.plan; }
  async save() { this.plan = this.journal.into(this.plan); await this.journal.saved(this.plan); }
  start(what: Parameters<SendRun['start']>[1] = 'all') { this.run.start(this.edit(plan => plan), what); }
  async send(what: Parameters<SendRun['start']>[1] = 'all') { this.start(what); await this.run.finished(); await this.save(); return this.run.state(); }
  camera(number: number, type: 'RIO' | 'Master' = 'RIO') { this.plan = edit.addCamera(this.plan, { id: 'c' + number, number: String(number), name: number + '-VEN', settings: { model: 'Venice-IP', ip: '10.20.100.' + (100 + number), login: 'admin', password: 'pw' + number, lens: 'None' }, type }); }
  power(serial: string, on: boolean) { const gear = this.gear.get(serial)!; if (on) { gear.setReachable(true); this.fleet.power(gear, true); } else { this.fleet.power(gear, false); gear.losePower(); } }
  /** What a controller has, as number, name and address, its copies marked. */
  on(serial: string) { return Object.values(object(this.gear.get(serial)!.config.Camera)).map(object).map(row => isRemiModel(row.Model) ? 'copy ' + row.Number + ' ' + row.Name : row.Number + ' ' + row.Name + ' ' + row.IP).sort(); }
  lans(serial: string) { return Object.values(object(this.gear.get(serial)!.config.IP)).map(object).filter(row => !row.ReadOnly).map(row => row.IP + '/' + row.mask).sort(); }
  /** Everywhere the gear and the plan don't agree. */
  wrong(plan = this.plan): string[] {
    const out: string[] = [];
    for (const controller of plan.controllers) {
      if (!controller.serial) continue;
      const want = [...camerasOn(plan, controller.id).map(row => row.number + ' ' + row.name + ' ' + row.settings.ip), ...plan.cameras.filter(row => controller.id in presentLinks(plan, linksOf(plan, row))).map(row => 'copy ' + row.number + ' ' + row.name),
        ...plan.cameras.filter(row => !hostOf(plan, row)?.serial && !row.released && !row.confirmed?.partial && row.confirmed?.controller === controller.id).map(row => row.confirmed!.values.number + ' ' + row.confirmed!.values.name + ' ' + row.confirmed!.values.ip),
        ...plan.cameras.filter(row => !hostOf(plan, row)?.serial && !row.released && !row.confirmed?.partial && row.confirmed?.links[controller.id]).map(row => 'copy ' + row.confirmed!.values.number + ' ' + row.confirmed!.values.name)].sort();
      const have = this.on(controller.serial), lans = [lanOf(plan, controller), ...controller.extraLans.map(row => row.address)].filter(Boolean).sort();
      if (JSON.stringify(want) !== JSON.stringify(have)) out.push(controller.serial + ' has ' + have.join(', ') + ' and should have ' + want.join(', '));
      if (JSON.stringify(lans) !== JSON.stringify(this.lans(controller.serial))) out.push(controller.serial + ' is at ' + this.lans(controller.serial) + ' and should be at ' + lans);
    }
    return out;
  }
  left() { return changesOf(this.plan).map(change => change.text); }
  nameOf(id: string) { return controllerOf(this.plan, id)?.serial; }
  async close() { clearInterval(this.alive); this.run.dispose(); await this.journal.remove(); for (const gear of this.gear.values()) await gear.close(); }
}
