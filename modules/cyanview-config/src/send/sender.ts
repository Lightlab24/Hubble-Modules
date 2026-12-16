import { baseFromSerial, object, validIp, type RecordValue } from '../model.js';
import { normalizeSnapshot } from '../normalize.js';
import { lentSocket, ownSocket, type ClientFactory, type HeldControllers } from '../operations.js';
import { cameraOf, controllerOf, hostOf, hubbleAddress, lanOf, linksOf } from '../plan/derive.js';
import type { ShowRepository } from '../plan/repository.js';
import { sentFields } from '../plan/status.js';
import type { PlanController, ShowPlan } from '../plan/types.js';
import type { CyanviewClient } from '../transport.js';
import { controllerSaid, lanClashes, OutsideLook } from './clash.js';
import { SendJournal } from './journal.js';
import { observe, type ExistingCamera, type ObservedCamera } from './observe.js';
import { SendRun, sendTiming, type SendState, type SendTiming } from './run.js';
import { readLans } from './device.js';

// The sender as the worker has it: one send, which goes on whether or not a page is open, what each controller last said,
// and the plan as it is now, which the keys and live status follow from one confirmation to the next.

const secret = new Set(['login', 'password']);
export interface SenderHost {
  client: ClientFactory;
  held?: HeldControllers;
  /** The plan has changed under whatever follows it. */
  follow(show: ShowPlan, revision: string | null): void;
  publish(values: RecordValue): void;
  log(message: string): void;
  /** A camera has just been made on a controller. */
  created?(camera: string): void;
  timing?: Partial<SendTiming>;
  /** Between looks for controllers outside Devices that have an address of this project's. */
  lookMs?: number;
}
export class Sender {
  private run!: SendRun;
  private journal!: SendJournal;
  private show!: ShowPlan;
  private revision: string | null = null;
  private configs = new Map<string, RecordValue>();
  private state: SendState = { state: 'idle', done: 0, total: 0, part: 0, cameras: {}, controllers: {}, failed: {}, steps: {}, run: 0, sent: [] };
  private began = 0;
  private comparing = new Set<string>();
  private saidObserved = '';
  private outside!: OutsideLook; private looking: ReturnType<typeof setTimeout> | undefined; private lookedFor = ''; private over = new AbortController();
  constructor(private repository: ShowRepository, private directory: string | undefined, private host: SenderHost) {}
  async start(signal: AbortSignal) {
    this.journal = this.repository.journal = await SendJournal.open(this.directory, this.repository.sample ? 'cyanview-sent-simulated' : 'cyanview-sent');
    const { show, revision } = await this.repository.read(signal);
    this.show = show; this.revision = revision;
    this.run = new SendRun(show, {
      open: (controller, opening) => this.open(controller, opening), probe: (address, probing) => this.serialAt(address, probing), has: (id, ip) => !this.host.held?.down({ id, serial: controllerOf(this.show, id)?.serial ?? '' }) && (controllerSaid(this.show, id, this.configs.get(id))?.includes(ip) ?? false),
      confirmed: async event => {
        const made = event.kind === 'placed' && !event.partial && cameraOf(this.show, event.camera)?.confirmed?.partial;
        await this.journal.confirmed(event); this.follow();
        if (made) this.host.created?.(event.camera);
      }, creating: row => this.journal.creating(row),
      began: () => { this.began = performance.now(); return this.journal.began(); }, ended: () => this.journal.ended(),
      changed: state => { if (this.state.state !== 'idle' && state.state === 'idle') this.report(state); this.state = state; this.say(); },
    }, this.journal.unfinished(), { ...sendTiming, ...this.host.timing });
    this.outside = new OutsideLook(this.host.client);
    this.say(); this.lookLater();
  }
  get busy() { return this.run.active; }
  get plan() { return this.show; }
  /** The plan was read or saved: what is worked from from here on. */
  setPlan(show: ShowPlan, revision: string | null) {
    this.show = show; this.revision = revision; this.sayObserved(); this.say(); this.lookLater();
    for (const row of show.controllers) { const config = row.info.projectOpened && this.configs.get(row.id); if (config) void this.compare(row.id, config); }
  }
  private follow() { this.show = this.journal.into(this.show); this.host.follow(this.show, this.revision); this.sayObserved(); this.say(); }

  // ----- What a page asks for -----
  /** Sends what is saved. It answers at once, and how it goes is in the state. */
  async send(what: { cameras: string[]; settings?: boolean; controllers?: string[] } | 'all', signal: AbortSignal) {
    const { show, revision } = await this.repository.read(signal);
    this.setPlan(show, revision);
    // What was held back because a read said otherwise is decided on the sheet, so a send goes by the plan.
    this.run.start(show, what);
    return { started: true };
  }
  stop() { this.run.stop(); return { stopped: true }; }
  cancel(camera: string) { this.run.cancel(camera); return { cancelled: camera }; }
  /** Controllers whose settings socket is open now. */
  connected(ids: string[]) { if (this.run?.active) for (const id of ids) this.run.wake(id); }
  finished() { return this.run.finished(); }
  acknowledge() { this.journal.interrupted = false; this.say(); }

  // ----- What controllers say -----
  heard(id: string, config: RecordValue) { this.configs.set(id, config); if (controllerOf(this.show, id)?.info.projectOpened) void this.compare(id, config); this.sayObserved(); }
  forget(ids: string[]) { for (const id of ids) this.configs.delete(id); }
  /** A camera's own values on its controller, which the state leaves its sign-in out of. */
  observed(camera: string) { return this.read().cameras[camera]?.values ?? null; }
  /** The values of a camera on a controller that no camera on the sheet knows, to bring it onto the sheet. */
  existing(controller: string, key: string) {
    const config = this.configs.get(controller), row = config && (normalizeSnapshot(config, '').cameras as RecordValue[]).find(item => String(item.elementKey) === key);
    return row ? Object.fromEntries(sentFields.filter(field => field in row && row[field] !== undefined).map(field => [field, row[field]])) : null;
  }
  private read() {
    const enabled: Record<string, boolean> = {}, cameras: Record<string, ObservedCamera> = {}, existing: Record<string, ExistingCamera[]> = {}, lans: Record<string, { added: string[]; missing: string[] }> = {}, sending = new Set([...Object.keys(this.state.cameras)]);
    for (const [id, config] of this.configs) {
      const controller = controllerOf(this.show, id);
      if (!controller?.serial || controller.info.projectOpened) continue;
      try {
        const seen = observe(this.show, controller, config), rows = object(config.Camera);
        // Cyanview's own Enabled, as each camera's controller has it.
        for (const camera of this.show.cameras) if (camera.confirmed?.controller === id) { const value = object(rows[camera.confirmed.key]).Enabled; if (value !== undefined && value !== '') enabled[camera.id] = value === true || ['1', 1, 'true'].includes(value as string); }
        // A camera being sent differs because of it.
        for (const [camera, row] of seen.cameras) if (!sending.has(camera) && (!cameras[camera] || row.kind === 'missing')) cameras[camera] = row;
        if (seen.existing.length) existing[id] = seen.existing;
        if (seen.lans.added.length || seen.lans.missing.length) lans[id] = seen.lans;
      } catch { /* One that says something this can't read is as if it said nothing. */ }
    }
    const clashes = this.run?.active ? [] : lanClashes(this.show, id => controllerSaid(this.show, id, this.configs.get(id)), this.outside?.found ?? new Map());
    return { cameras, existing, lans, enabled, clashes };
  }
  /** Soon after who is in Devices changes, and then every minute. Not while a send is going, which looks for itself. */
  private lookLater() {
    if (this.over.signal.aborted || !this.outside) return;
    const who = JSON.stringify([this.show.controllers.map(row => row.serial), (this.show.savedDevices ?? []).map(row => row.serial)]), every = this.host.lookMs ?? 60_000;
    if (who === this.lookedFor && this.looking) return;
    const soon = who !== this.lookedFor; this.lookedFor = who;
    clearTimeout(this.looking); this.looking = setTimeout(() => { void this.look(); }, soon ? Math.min(3000, every) : every); this.looking.unref?.();
  }
  private async look() {
    const held = this.looking;
    try { if (!this.run.active && this.show.controllers.some(row => row.serial)) await this.outside.look(this.show, this.over.signal); this.sayObserved(); }
    catch (error) { this.host.log('Looking for a LAN IP that is used twice failed: ' + (error instanceof Error ? error.message : String(error))); }
    // Who is in Devices may have changed meanwhile, and then the next look is already set.
    if (this.looking === held) { this.looking = undefined; this.lookLater(); }
  }
  /** What a controller says its addresses are now goes on record, so one that was added on the controller itself can come off. */
  async takeLans(id: string) {
    const config = this.configs.get(id), controller = controllerOf(this.show, id);
    if (!config || !controller) throw new Error('The controller has not been read yet');
    await this.journal.confirmed({ kind: 'lans', controller: id, ...readLans(config, hubbleAddress(controller)) }); this.follow();
    return { taken: id };
  }
  private observing: ReturnType<typeof setTimeout> | undefined;
  /** A controller reports its whole setup after every change, several in a row while one is made. */
  private sayObserved() { this.observing ??= setTimeout(() => { this.observing = undefined; this.tellObserved(); }, 40); this.observing.unref?.(); }
  private tellObserved() {
    const { cameras, existing, lans, enabled, clashes } = this.read();
    const shown = { cameras: Object.fromEntries(Object.entries(cameras).map(([id, row]) => [id, row.values ? { ...row, values: Object.fromEntries(Object.entries(row.values).map(([field, value]) => [field, secret.has(field) ? null : value])) } : row])), existing, lans, enabled, clashes }, text = JSON.stringify(shown);
    if (text === this.saidObserved) return;
    this.saidObserved = text; this.host.publish({ observed: shown });
  }
  private say() { this.host.publish({ send: { ...this.state, interrupted: this.journal.interrupted && !this.run?.active }, journal: this.journal.position }); }
  private report(state: SendState) {
    const failed = Object.entries(state.failed), seconds = ((performance.now() - this.began) / 1000).toFixed(1);
    this.host.log('Sent ' + state.done + (state.done === 1 ? ' step' : ' steps') + ' in ' + seconds + ' s' + (failed.length ? ', ' + failed.length + ' not confirmed: ' + failed.slice(0, 4).map(([, why]) => why).join('; ') : ''));
  }
  /** After a project is opened, what is on a controller is taken as it is once, so what is different reads as not sent. */
  private async compare(id: string, config: RecordValue) {
    if (this.comparing.has(id) || this.run.active) return;
    this.comparing.add(id);
    try {
      const controller = controllerOf(this.show, id)!, rows = normalizeSnapshot(config, hubbleAddress(controller)).cameras as RecordValue[], byKey = new Map(rows.map(row => [String(row.elementKey), row]));
      const known = new Set(this.show.cameras.flatMap(row => row.confirmed?.controller === id ? [row.confirmed.key] : [])), cameras: { camera: string; key: string; values: RecordValue }[] = [], gone: string[] = [];
      for (const camera of this.show.cameras) {
        const own = camera.confirmed?.controller === id ? camera.confirmed.key : '', copy = camera.confirmed?.copies[id];
        if (copy && !byKey.has(copy)) gone.push(copy);
        if (!own && (camera.confirmed || hostOf(this.show, camera)?.id !== id)) continue;
        // The same camera made again for another project is that camera, under another element.
        const row = byKey.get(own) ?? rows.find(item => !known.has(String(item.elementKey)) && !item.remi && String(item.number) === camera.number && String(item.name) === camera.name);
        if (!row) { if (own) gone.push(own); continue; }
        known.add(String(row.elementKey));
        cameras.push({ camera: camera.id, key: String(row.elementKey), values: Object.fromEntries(sentFields.filter(field => field in row && row[field] !== undefined).map(field => [field, row[field]])) });
      }
      // A copy made again while another project was open is another element. Left there, the camera would be on this
      // controller twice, so it comes off as this project's own is put on.
      const copies = new Set(this.show.cameras.flatMap(row => row.confirmed?.copies[id] ? [row.confirmed.copies[id]] : []));
      const stale = rows.filter(row => row.remi && !copies.has(String(row.elementKey)) && this.show.cameras.some(camera => camera.number === String(row.number) && (id in linksOf(this.show, camera) || id in (camera.confirmed?.links ?? {})) && !byKey.has(camera.confirmed?.copies[id] ?? ''))).map(row => ({ key: String(row.elementKey), number: String(row.number), name: String(row.name) }));
      await this.journal.confirmed({ kind: 'lans', controller: id, ...readLans(config, hubbleAddress(controller)) });
      await this.journal.confirmed({ kind: 'compared', controller: id, cameras, gone, ...(stale.length ? { stale } : {}) });
      this.follow();
    } catch (error) { this.host.log('Comparing ' + id + ' with the project failed: ' + (error instanceof Error ? error.message : String(error))); }
    finally { this.comparing.delete(id); }
  }

  // ----- Reaching a controller -----
  private async open(controller: PlanController, signal: AbortSignal): Promise<CyanviewClient> {
    const device = { id: controller.id, serial: controller.serial }, lent = lentSocket(this.host.held, device);
    if (lent) return lent;
    if (this.host.held?.down(device)) throw new Error('is offline');
    // A custom IP is there because the one the serial gives can't be reached from here, or is another controller's.
    const addresses = [...new Set([controller.hubbleIp, baseFromSerial(controller.serial), String(controller.info.address ?? ''), String(controller.info.base ?? ''), ...(controller.confirmed?.lans ?? []).map(row => row.address.split('/')[0]), lanOf(this.show, controller).split('/')[0], ...controller.extraLans.map(row => row.address.split('/')[0])].filter((address): address is string => !!address && validIp(address)))];
    let last: unknown = new Error('has no address');
    for (const address of addresses) {
      try {
        const client = await ownSocket(this.host.held, this.host.client, device, signal, address);
        if (client.serial === controller.serial) { this.heard(controller.id, client.config); client.onConfig(config => this.heard(controller.id, config)); return client; }
        client.close(); last = new Error('Another controller answered at ' + address);
      } catch (error) { signal.throwIfAborted(); last = error; }
    }
    throw last;
  }
  private async serialAt(address: string, signal: AbortSignal) {
    const client = this.host.client(address);
    try { await client.connect(AbortSignal.any([signal, AbortSignal.timeout(1500)])); return client.serial; }
    catch { return ''; } finally { client.close(); }
  }
  async dispose() { this.over.abort(); clearTimeout(this.looking); clearTimeout(this.observing); this.run?.dispose(); await this.journal?.close(); }
}
/** A controller that was found or looked up, as the plan takes it in, with the cameras that are on it already. */
export function foundController(snapshot: ReturnType<typeof normalizeSnapshot>) {
  const { device } = snapshot, kind = device.kind === 'RIO' || device.kind === 'Gateway' ? device.kind : 'RCP', { id, serial, name, kind: _kind, online, modelCatalog, snapshot: _snapshot, ...info } = device; void name; void _kind; void online; void modelCatalog; void _snapshot;
  const lans = snapshot.lans.filter(row => row.type === 'LAN' && !row.readOnly && !row.blank && row.current.includes('/')).map(row => ({ key: String(row.elementKey), address: row.current, iface: row.iface })), wan = snapshot.lans.find(row => row.type === 'WAN' && !row.blank);

  return { found: { id: String(id), kind, serial: String(serial), info, confirmed: { lans, ...(wan ? { wan: { dhcp: !!wan.dhcp, address: wan.dhcp || !wan.current.includes('/') ? '' : wan.current, gateway: wan.gateway, dns1: wan.dns1, dns2: wan.dns2 } } : {}) } },
    existing: snapshot.cameras.map(row => ({ key: String(row.elementKey), number: row.number, name: row.name, model: row.model, ip: row.ip, copy: !!object(row).remi })) };
}
