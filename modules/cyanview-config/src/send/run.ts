import { cameraOf, controllerOf, hostOf, lanOf, spoken } from '../plan/derive.js';
import type { PlanController, ShowPlan } from '../plan/types.js';
import { stable, type RecordValue } from '../model.js';
import type { CyanviewClient } from '../transport.js';
import { confirm, type Confirmation } from './confirm.js';
import { addCopies, clearCameras, createCamera, findCopy, Lost, madeEarlier, readLans, removeBlankLans, removeElements, removeLan, setCamera, setLan, setWan, type Timing } from './device.js';
import { makingId, type Creating } from './journal.js';
import { everything, only, removalId, stepsOf, type Scope, type Step } from './steps.js';

// A send, from the press of Send to the last controller that had to come online. Every controller works at once, each on
// one thing at a time. After each confirmation what is left is worked out again (steps.ts), so there is no list to lose.

export interface SendHost {
  /** A settings socket on a controller that has answered as itself. The run gives it back with `close`. */
  open(controller: PlanController, signal: AbortSignal): Promise<CyanviewClient>;
  /** The serial of a Cyanview controller that answers at an address, or ''. Only a look. */
  probe?(address: string, signal: AbortSignal): Promise<string>;
  /** Whether a controller in the plan says it has an address now, whatever is on record. */
  has?(id: string, ip: string): boolean;
  confirmed(event: Confirmation): Promise<void>;
  creating(row: Creating): Promise<void>;
  began(): Promise<void>;
  ended(): Promise<void>;
  changed(state: SendState): void;
}
export interface SendTiming extends Timing { /** Between tries to reach a controller a send waits for. */ retryMs: number; openMs: number; /** How long a step that keeps losing its controller is tried before it is said to have failed. */ giveUpMs: number }
export const sendTiming: SendTiming = { reportMs: 8000, remiMs: 15000, retryMs: 5000, openMs: 5000, giveUpMs: 60_000 };
export interface SendState {
  /** `waiting` is when everything left needs a controller that isn't online. */
  state: 'idle' | 'sending' | 'waiting' | 'stopping';
  done: number; total: number;
  /** How much of the steps going on now is done, added up. */
  part: number;
  /** What each camera in the send is doing. `waits` names the controller it is waiting for. */
  cameras: Record<string, { text: string; done: number; total: number; waits?: string; active?: true; /** Its controller is being connected to. */ joining?: true }>;
  controllers: Record<string, { text: string; active?: true; waits?: string }>;
  failed: Record<string, string>;
  /** Each camera's steps in order: the words, whether it is done, active, waiting or failed, and how long it took in ms. */
  steps: Record<string, SentStep[]>;
  /** Which send this is, the cameras it has finished something on, and, once it is over, how long it took. A send can be over before a page hears it began. */
  run: number; sent: string[]; ms?: number;
}
export type SentStep = [text: string, at: 'done' | 'active' | 'next' | 'failed', /** How long a finished one took in ms, or how much of an active one is done, from 0 to 1. */ much?: number];
/** Above this many cameras only those being worked on say their steps, so a large send stays small to publish. */
const everyStep = 48;
const together = new Set(['removal', 'uncopy', 'lift', 'copy']);
const text = (error: unknown) => error instanceof Error ? error.message : 'did not respond';

export class SendRun {
  plan: ShowPlan;
  private scope: Scope = { cameras: new Set(), controllers: new Set(), removals: new Set(), held: new Map() };
  private clients = new Map<string, CyanviewClient>();
  /** Whether each controller answers, as far as this send knows. One it hasn't tried isn't here. */
  private reach = new Map<string, 'trying' | 'up' | 'down' | 'retrying'>();
  private busy = new Map<string, Step[]>();
  private failures = new Map<string, string>();
  /** How many times a step lost its controller, and since when. */
  private lost = new Map<string, { times: number; since: number }>();
  private done = new Map<string, Map<string, SentStep>>();
  private started = new Map<string, number>();
  /** How much of a step that is going on is done. */
  private parts = new Map<string, number>();
  private part = (step: Step) => (how: number) => { if (how !== this.parts.get(step.id)) { this.parts.set(step.id, how); this.tell(); } };
  private id = 0;
  private began = 0;
  private took: number | undefined;
  private making = new Map<string, Creating>();
  private probes = new Map<string, Promise<string>>();
  private running = false;
  private stopping = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private idle: (() => void)[] = [];
  private settling: Promise<void> = Promise.resolve();
  private readonly abort = new AbortController();
  private last = '';
  constructor(plan: ShowPlan, private host: SendHost, unfinished: Creating[] = [], private timing: SendTiming = sendTiming) {
    this.plan = plan;
    for (const row of unfinished) this.making.set(makingId({ ...row, copy: !!row.from }), row);
  }
  get active() { return this.running; }
  /** The controllers a send is working on or waiting for. */
  private online = (id: string) => !['down', 'retrying'].includes(this.reach.get(id) ?? '');

  // ----- What a person asks for -----
  /**
   * Sends the plan, or some of it. Asked again while a send is going, the two go on as one. `plan` has everything
   * confirmed so far in it. What was asked for earlier and has since been moved elsewhere is let go of: it is back to
   * not sent, and goes when Send is pressed for it.
   */
  start(plan: ShowPlan, what: { cameras: Iterable<string>; settings?: boolean; controllers?: Iterable<string> } | 'all') {
    const next = what === 'all' ? everything(plan) : only(plan, what.cameras, what.settings, what.controllers);
    for (const id of this.scope.cameras) {
      if (next.cameras.has(id)) { if (this.scope.held.has(id) && next.held.has(id)) next.held.set(id, this.scope.held.get(id)!); continue; }
      const before = cameraOf(this.plan, id), now = cameraOf(plan, id), place = (row: typeof now) => row && stable([row.type, row.controller, row.shareWith, row.master, row.rcps, row.customLinks, row.released]);
      if (now && (this.scope.held.has(id) || place(before) === place(now))) { next.cameras.add(id); if (this.scope.held.has(id)) next.held.set(id, this.scope.held.get(id)!); }
    }
    for (const id of this.scope.controllers) { const pick = (row?: PlanController) => row && stable([row.lanIp, row.extraLans, row.wan, row.clearFirst, row.numberedBy]); if (pick(controllerOf(this.plan, id)) === pick(controllerOf(plan, id))) next.controllers.add(id); }
    for (const id of this.scope.removals) next.removals.add(id);
    const asked = what === 'all' ? plan.cameras.map(row => row.id) : [...next.cameras];
    this.plan = plan; this.scope = next; this.stopping = false;
    for (const id of asked) { this.failures.delete(id); }
    for (const id of [...this.failures.keys()]) if (!id.startsWith('removal:') && !cameraOf(plan, id) && !controllerOf(plan, id) || next.controllers.has(id) || id.startsWith('removal:')) this.failures.delete(id);
    // One that was off when an earlier part of this send looked for it is looked for again.
    for (const [id, reach] of this.reach) if (reach === 'down') this.reach.delete(id);
    if (!this.running) {
      this.running = true; this.id = Math.max(this.id + 1, Date.now()); this.began = performance.now(); this.took = undefined; this.done.clear(); this.lost.clear(); this.probes.clear(); this.reach.clear();
      this.settling = this.host.began();
      this.timer = setInterval(() => { for (const [id, reach] of this.reach) if (reach === 'down') this.wake(id); }, this.timing.retryMs);
      this.timer.unref?.();
    }
    this.pump();
  }
  /** Finishes what each controller is in the middle of and leaves the rest not sent. */
  stop() { if (this.running) { this.stopping = true; this.pump(); } }
  /** Lets go of one camera's send, as for one that waits for a controller that isn't coming. */
  cancel(camera: string) { this.scope.cameras.delete(camera); this.scope.held.delete(camera); this.failures.delete(camera); this.pump(); }
  /** A controller may be back. It counts as offline until it answers, so nothing else waits while it is tried. */
  wake(id: string) { if (this.running && !this.stopping && this.reach.get(id) === 'down') void this.connect(id, 'retrying'); }
  /** A controller is known to be gone, before anything is tried on it. */
  gone(id: string) { if (this.running && !this.busy.has(id) && this.reach.get(id) !== 'trying') { this.drop(id); this.pump(); } }
  finished(): Promise<void> { return this.running ? new Promise(resolve => this.idle.push(resolve)) : this.settling; }
  /** For a worker that is closing: nothing more is written, and what is under way is cut off where it is. */
  dispose() { this.abort.abort(); this.stopping = true; clearInterval(this.timer); for (const client of this.clients.values()) client.close(); this.clients.clear(); }

  state(): SendState {
    const steps = this.remaining(), active = new Set([...this.busy.values()].flat().map(step => step.id)), cameras: SendState['cameras'] = {}, controllers: SendState['controllers'] = {}, failed = Object.fromEntries(this.failures);
    let left = 0;
    const listed: SendState['steps'] = {}, many = new Set(steps.map(step => step.camera)).size > everyStep;
    const row = (step: Step): SentStep => active.has(step.id) ? [step.text, 'active', this.parts.get(step.id) ?? 0] : [step.text, this.blocked(step) ? 'failed' : 'next'];
    for (const step of steps) if (step.camera) (listed[step.camera] ??= [...(this.done.get(step.camera)?.values() ?? [])]).push(row(step));
    // What a RIO is being given or cleared of is part of setting up the cameras on it.
    const host = (id: string) => { const on = cameraOf(this.plan, id), at = on && hostOf(this.plan, on); return at?.kind === 'RIO' ? at.id : ''; };
    const ahead = (id: string): SentStep[] => id ? [...(this.done.get(id)?.values() ?? []), ...steps.filter(step => !step.camera && step.kind !== 'removal' && step.controller === id).map(row)] : [];
    for (const [id, rows] of Object.entries(listed)) rows.unshift(...ahead(host(id)));
    for (const [id, rows] of Object.entries(listed)) {
      // Only the step that failed is said to have: what comes after it was never tried.
      const first = rows.findIndex(row => row[1] === 'failed');
      if (first >= 0) for (const row of rows.slice(first + 1)) row[1] = 'next';
      if (many && !this.done.has(id) && !rows.some(row => row[1] === 'active')) delete listed[id];
    }
    for (const step of steps) {
      if (this.blocked(step)) continue;
      left++;
      const name = step.waits && controllerOf(this.plan, step.waits), waits = name ? { waits: name.id } : {}, now = active.has(step.id);
      if (step.camera) {
        const joining = !now && !name && step.needs.find(id => this.reach.get(id) === 'trying'), to = joining && controllerOf(this.plan, joining);
        const row = cameras[step.camera] ?? { text: step.text, done: this.done.get(step.camera)?.size ?? 0, total: this.done.get(step.camera)?.size ?? 0, ...waits };
        cameras[step.camera] = { ...row, total: row.total + 1, ...(now && !row.active ? { text: step.text, active: true as const } : to && !row.active && !cameras[step.camera] ? { text: 'Connecting to ' + spoken(this.plan, to), joining: true as const } : {}) };
      } else if (!controllers[step.controller] || now) controllers[step.controller] = { text: step.text, ...waits, ...(now ? { active: true as const } : {}) };
    }
    for (const [id, row] of Object.entries(cameras)) {
      const first = ahead(host(id)), at = first.find(item => item[1] === 'active');
      if (first.length) cameras[id] = { ...row, done: row.done + first.filter(item => item[1] === 'done').length, total: row.total + first.length, ...(at && !row.active ? { text: at[0], active: true as const } : {}) };
    }
    const part = [...this.busy.values()].flat().reduce((sum, step) => sum + (this.parts.get(step.id) ?? 0), 0);
    const done = [...this.done.values()].reduce((sum, row) => sum + row.size, 0);
    const state = !this.running ? 'idle' : this.stopping ? 'stopping' : this.busy.size || [...this.reach.values()].includes('trying') ? 'sending' : 'waiting';
    return { state, done, total: done + left, part, cameras, controllers, failed, steps: listed, run: this.id, sent: [...this.done.keys()].filter(id => cameraOf(this.plan, id)), ...(this.took === undefined ? {} : { ms: this.took }) };
  }

  // ----- The work -----
  private remaining() { return stepsOf(this.plan, this.online, this.scope); }
  private owner = (step: Step) => step.camera ?? (step.kind === 'removal' ? step.id : step.controller);
  private blocked = (step: Step) => this.failures.has(this.owner(step)) || step.kind !== 'clear' && this.clearFailed(step);
  /** Nothing goes on a controller that was to be cleared first and couldn't be. */
  private clearFailed = (step: Step) => step.needs.some(id => this.failures.has(id) && !!controllerOf(this.plan, id)?.clearFirst);
  private pump() {
    if (!this.running) return;
    if (!this.stopping && !this.abort.signal.aborted) {
      const all = this.remaining();
      // What has to come after something that failed doesn't go either, and says why.
      for (let more = true; more;) { more = false; for (const step of all) if (!this.blocked(step)) { const why = all.find(other => step.after.includes(other.id) && this.blocked(other)); if (why) { this.failures.set(this.owner(step), this.failures.get(this.owner(why)) ?? 'Waiting for a step that failed'); more = true; } } }
      let steps = all.filter(step => !this.blocked(step));
      // Every controller something is needed from is tried before anything is decided on it.
      // Each controller in the send is read first. What it has decides what there is to set, and something can have been
      // left there by a send that was cut off.
      const unread = [...this.scope.controllers, ...[...this.making.values()].map(row => row.controller)].filter(id => controllerOf(this.plan, id)?.serial);
      for (const id of new Set([...steps.flatMap(step => step.needs), ...unread])) if (!this.reach.has(id)) void this.connect(id);
      const left = new Set(steps.map(step => step.id));
      steps = steps.filter(step => !step.waits && step.needs.every(id => this.reach.get(id) === 'up'));
      for (const controller of new Set(steps.map(step => step.controller))) {
        if (this.busy.has(controller)) continue;
        const ready = steps.filter(step => step.controller === controller && !step.after.some(id => left.has(id)));
        const first = ready[0];
        if (first) this.work(controller, together.has(first.kind) ? ready.filter(step => step.kind === first.kind) : [first]);
      }
      if (!this.busy.size && !left.size && ![...this.reach.values()].includes('trying')) return this.finish();
      // Everything left waits for something that failed.
      if (!this.busy.size && ![...this.reach.values()].includes('trying') && !this.remaining().some(step => !this.blocked(step) && step.waits)) return this.finish();
    } else if (!this.busy.size) return this.finish();
    this.tell();
  }
  private tell() { const state = this.state(), said = JSON.stringify(state); if (said !== this.last) { this.last = said; this.host.changed(state); } }
  private finish() {
    this.running = false; this.stopping = false; this.took = Math.round(performance.now() - this.began); clearInterval(this.timer);
    for (const client of this.clients.values()) client.close();
    this.clients.clear(); this.reach.clear(); this.scope = { cameras: new Set(), controllers: new Set(), removals: new Set(), held: new Map() };
    this.settling = this.abort.signal.aborted ? Promise.resolve() : this.settling.then(() => this.host.ended());
    this.tell();
    const idle = this.idle.splice(0), settled = this.settling;
    void settled.catch(() => undefined).then(() => { for (const resolve of idle) resolve(); });
  }
  private drop(id: string) { this.clients.get(id)?.close(); this.clients.delete(id); this.reach.set(id, 'down'); }
  private async connect(id: string, as: 'trying' | 'retrying' = 'trying') {
    const controller = controllerOf(this.plan, id);
    if (!controller?.serial) { this.reach.set(id, 'down'); return; }
    this.reach.set(id, as);
    try {
      const client = await this.host.open(controller, AbortSignal.any([this.abort.signal, AbortSignal.timeout(this.timing.openMs)]));
      if (!this.running) { client.close(); return; }
      this.clients.set(id, client);
      client.onDisconnect(() => { if (this.clients.get(id) === client) { this.clients.delete(id); if (!this.busy.has(id)) { this.reach.delete(id); this.pump(); } } });
      await this.readNetwork(id, client);
      await this.lookFor(id, client);
      this.reach.set(id, client.connected ? 'up' : 'down');
    } catch { if (this.running) this.drop(id); }
    this.pump();
  }
  /** What its addresses are now is what they are compared with: they may have been changed on the controller itself. */
  private async readNetwork(id: string, client: CyanviewClient) {
    const now = readLans(client.config, client.address), was = controllerOf(this.plan, id)?.confirmed, seen = (rows: { lans: { address: string }[]; wan?: unknown }) => stable([rows.lans.map(row => row.address).sort(), rows.wan ?? null]);
    if (!was || seen(was) !== seen(now)) await this.confirm({ kind: 'lans', controller: id, ...now });
  }
  /** What was being made here when an answer, or this worker, was lost. One that is still wanted here is gone on with. */
  private async lookFor(id: string, client: CyanviewClient) {
    for (const [making, row] of [...this.making]) if (row.controller === id) {
      if (row.lan) { await removeBlankLans(client, row.before, this.timing, this.abort.signal); await this.confirm({ kind: 'looked', camera: '', controller: id, copy: false, number: '', name: '' }); this.making.delete(making); continue; }
      const key = madeEarlier(client.config, row.before, this.known(id), row), camera = cameraOf(this.plan, row.camera), host = camera && hostOf(this.plan, camera);
      if (key && !row.from && camera && !camera.confirmed && host?.id === id && this.scope.cameras.has(row.camera)) await this.confirm({ kind: 'placed', camera: row.camera, controller: id, key, values: {}, partial: true, number: row.number, name: row.name });
      else await this.confirm({ kind: 'looked', camera: row.camera, controller: id, copy: !!row.from, ...(key ? { key } : {}), number: row.number, name: row.name });
      this.making.delete(making);
    }
  }
  /** The elements on a controller that are on record, as a camera, a copy or something to take off. */
  private known = (id: string) => new Set([...this.plan.cameras.flatMap(camera => camera.confirmed ? [camera.confirmed.controller === id ? camera.confirmed.key : '', camera.confirmed.copies[id] ?? ''] : []), ...this.plan.removals.flatMap(item => [item.controller === id ? item.key : '', item.copies[id] ?? ''])].filter(Boolean));
  /** Written down before anything is made. */
  private async make(row: Creating) { await this.settling; await this.host.creating(row); this.making.set(makingId({ ...row, copy: !!row.from }), row); }
  /** In the journal first, and only then does anything go on from it. */
  private async confirm(event: Confirmation) {
    await this.settling; await this.host.confirmed(event);
    const before = new Set(this.plan.removals.map(removalId));
    this.plan = confirm(this.plan, event);
    // What a confirmation leaves to be deleted belongs to this send.
    for (const row of this.plan.removals) if (!before.has(removalId(row))) this.scope.removals.add(removalId(row));
  }
  private client(id: string) { const client = this.clients.get(id); if (!client?.connected) throw new Lost('The controller disconnected'); return client; }
  private work(controller: string, steps: Step[]) {
    this.busy.set(controller, steps);
    for (const step of steps) { this.started.set(step.id, performance.now()); this.parts.delete(step.id); }
    const fail = (step: Step, why: string) => { const at = controllerOf(this.plan, step.controller); this.failures.set(this.owner(step), (at ? at.id === this.plan.master.id ? 'Master' : spoken(this.plan, at) : 'Controller') + ' ' + why); };
    void this.perform(controller, steps, fail).then(finished => {
      for (const step of finished) { const owner = this.owner(step); this.done.set(owner, (this.done.get(owner) ?? new Map<string, SentStep>()).set(step.id, [step.text, 'done', Math.round(performance.now() - (this.started.get(step.id) ?? performance.now()))])); }
    }, error => {
      if (this.abort.signal.aborted) return;
      const gone = steps.flatMap(step => step.needs).filter(id => !this.clients.get(id)?.connected);
      // One that went away in the middle is tried again: a step looks at what is there first. A bad cable can drop a few
      // times within a second, so only one that has also had its time is told, and after two tries there is a pause.
      if (gone.length) {
        const now = performance.now(), losses = steps.map(step => { const before = this.lost.get(step.id), loss = { times: (before?.times ?? 0) + 1, since: before?.since ?? now }; this.lost.set(step.id, loss); return { step, loss }; });
        const pause = losses.some(({ loss }) => loss.times > 2);
        for (const id of new Set(gone)) { this.clients.delete(id); if (pause) this.reach.set(id, 'down'); else this.reach.delete(id); }
        for (const { step, loss } of losses) if (loss.times >= 4 && now - loss.since >= this.timing.giveUpMs) { this.lost.delete(step.id); fail(step, 'did not respond'); }
      }
      else for (const step of steps) fail(step, text(error));
    }).finally(() => {
      this.busy.delete(controller);
      if (!this.clients.get(controller)?.connected && this.reach.get(controller) === 'up') { this.clients.delete(controller); this.reach.delete(controller); }
      this.pump();
    });
    this.tell();
  }
  /** Does one step, or several of one kind at once. Comes out with those that are done. */
  private async perform(controller: string, steps: Step[], fail: (step: Step, why: string) => void): Promise<Step[]> {
    const client = this.client(controller), first = steps[0]!, signal = this.abort.signal, timing = this.timing, row = controllerOf(this.plan, controller)!;
    const network = async () => { await this.confirm({ kind: 'lans', controller, ...readLans(client.config, client.address) }); return steps; };
    switch (first.kind) {
      case 'clear': await clearCameras(client, timing, signal); await this.confirm({ kind: 'cleared', controller }); return steps;
      case 'release': await removeLan(client, first.address!, timing, signal); return network();
      case 'wan': await setWan(client, row.wan!, timing, signal); return network();
      case 'lan': {
        const ip = first.address!.split('/')[0]!, holder = await this.holder(ip, controller);
        if (holder) throw new Error('can’t have ' + ip + ': ' + holder + ' has it');
        await setLan(client, first.address!, first.replaces, () => this.make({ camera: '', controller, before: Object.keys(client.config.IP ?? {}), number: '', name: '', lan: true }), timing, signal);
        if (this.making.delete(makingId({ camera: '', controller, copy: false }))) await this.confirm({ kind: 'looked', camera: '', controller, copy: false, number: '', name: '' });
        return network();
      }
      case 'removal': case 'lift': {
        const keys = await Promise.all(steps.map(step => step.key || findCopy(client, '', undefined, step.number!, signal)));
        await removeElements(client, keys.filter(key => key !== undefined), timing, signal);
        await this.confirm({ kind: 'gone', controller, keys: steps.map(step => step.key ?? '') });
        return steps;
      }
      case 'uncopy': {
        const keys = await Promise.all(steps.map(step => { const from = controllerOf(this.plan, step.from!), confirmed = cameraOf(this.plan, step.camera!)?.confirmed, key = confirmed ? confirmed.controller === step.from ? confirmed.key : confirmed.copies[step.from!] ?? '' : ''; return findCopy(client, step.key ?? '', from ? { serial: from.serial, key } : undefined, step.number!, signal); }));
        await removeElements(client, keys.filter(key => key !== undefined), timing, signal);
        for (const step of steps) await this.confirm({ kind: 'uncopied', camera: step.camera!, to: controller });
        return steps;
      }
      case 'settings': case 'place': return this.camera(client, row, first);
      case 'copy': {
        const ready = steps.flatMap(step => { const confirmed = cameraOf(this.plan, step.camera!)?.confirmed, key = confirmed && (confirmed.controller === step.from ? confirmed.key : confirmed.copies[step.from!]); if (!key) { fail(step, 'is waiting for a copy that was not confirmed'); return []; } return [{ step, source: { serial: controllerOf(this.plan, step.from!)!.serial, client: this.client(step.from!), key, address: step.address! } }]; });
        for (const { step, source } of ready) { const camera = source.client.config.Camera?.[source.key];
          // A copy of it that is there and isn't on record was made by a try that was cut off: a controller takes about
          // 0.4 s to make one, and may not have had it yet when it was looked for. It counts as made by this one.
          const mine = madeEarlier(client.config, [], this.known(controller), { number: String(camera?.Number ?? ''), name: String(camera?.Name ?? ''), from: source.serial }), there = Object.keys(client.config.Camera ?? {}).filter(key => key !== mine);
          await this.make({ camera: step.camera!, controller, before: there, number: String(camera?.Number ?? ''), name: String(camera?.Name ?? ''), from: source.serial }); }
        const results = await addCopies(client, ready.map(item => item.source), timing, signal), finished: Step[] = [];
        // A controller that went away took the answers with it.
        if (!client.connected || ready.some(item => !item.source.client.connected) && results.some(result => result instanceof Error)) throw new Lost('The controller disconnected');
        for (const [index, { step, source }] of ready.entries()) {
          const result = results[index]!;
          if (result instanceof Error) { fail(step, text(result)); continue; }
          const camera = cameraOf(this.plan, step.camera!);
          await this.confirm({ kind: 'copied', camera: step.camera!, to: controller, from: step.from!, key: result, at: source.address, number: camera?.number ?? step.number!, name: camera?.name ?? '' });
          this.making.delete(makingId({ camera: step.camera!, controller, copy: true }));
          finished.push(step);
        }
        return finished;
      }
    }
  }
  private async camera(client: CyanviewClient, controller: PlanController, step: Step): Promise<Step[]> {
    const camera = cameraOf(this.plan, step.camera!)!, signal = this.abort.signal, values: RecordValue = { ...camera.settings, number: camera.number, name: camera.name }, id = camera.id;
    const elements = () => client.config.Camera as Record<string, RecordValue> ?? {};
    const mine = new Map(this.plan.cameras.flatMap(row => row.confirmed?.controller === controller.id ? [[row.confirmed.key, row] as const] : []));
    let key = camera.confirmed?.controller === controller.id ? camera.confirmed.key : '';
    // Only this check stops a number from being there twice: a controller takes it. Another camera on the sheet that is
    // about to get its own number doesn't count.
    const taken = Object.entries(elements()).find(([other, row]) => other !== key && String(row.Number) === camera.number && !(mine.has(other) && mine.get(other)!.number !== camera.number));
    if (step.kind === 'settings') {
      if (taken) throw new Error('already has a camera ' + camera.number + (taken[1].Name ? ' (' + taken[1].Name + ')' : ''));
      const sent = await setCamera(client, controller.serial, key, values, step.fields!, false, false, this.timing, signal, this.part(step));
      await this.confirm({ kind: 'settings', camera: id, controller: controller.id, key, values: sent });
      return [step];
    }
    const placed = (element: string, sent: RecordValue, partial: boolean): Confirmation => ({ kind: 'placed', camera: id, controller: controller.id, key: element, values: sent, ...(partial ? { partial: true as const } : {}), number: camera.number, name: camera.name });
    if (key && !elements()[key]) key = '';
    const made = !key;
    if (made) {
      if (taken) throw new Error('already has a camera ' + camera.number + (taken[1].Name ? ' (' + taken[1].Name + ')' : ''));
      await this.make({ camera: id, controller: controller.id, before: Object.keys(elements()), number: camera.number, name: camera.name });
      key = await createCamera(client, signal);
      this.part(step)(.2);
      await this.confirm(placed(key, {}, true));
      this.making.delete(makingId({ camera: id, controller: controller.id, copy: false }));
    }
    const sent = await setCamera(client, controller.serial, key, values, [], true, made, this.timing, signal, this.part(step));
    await this.confirm(placed(key, sent, false));
    return [step];
  }
  /** A Cyanview controller that isn't in Devices and has an address already. Those that are in Devices are in the steps. */
  private async holder(ip: string, self: string) {
    const inPlan = this.plan.controllers.find(row => row.id !== self && row.confirmed?.lans.some(lan => lan.address.split('/')[0] === ip) && (this.reach.get(row.id) === 'up' || [lanOf(this.plan, row), ...row.extraLans.map(lan => lan.address)].some(address => address.split('/')[0] === ip)));
    if (inPlan) return spoken(this.plan, inPlan);
    // One that isn't in this send and was given the address on the controller itself.
    const given = this.plan.controllers.find(row => row.id !== self && row.serial && !this.clients.has(row.id) && this.host.has?.(row.id, ip));
    if (given) return spoken(this.plan, given);
    if (!this.host.probe) return '';
    if (!this.probes.has(ip)) this.probes.set(ip, this.host.probe(ip, this.abort.signal).catch(() => ''));
    const serial = await this.probes.get(ip)!;
    return serial && !this.plan.controllers.some(row => row.serial.toUpperCase() === serial.toUpperCase()) ? serial : '';
  }
}
/** The cameras a send left because of a controller that isn't online, with that controller. */
export const waitingCameras = (plan: ShowPlan, state: SendState) => Object.entries(state.cameras).filter(([, row]) => row.waits).map(([id, row]) => ({ camera: id, controller: row.waits!, host: hostOf(plan, cameraOf(plan, id)!)?.id }));
