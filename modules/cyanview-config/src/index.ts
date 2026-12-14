import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { HubbleModule, ModuleContext, ModuleInstance } from '@hubble/module-sdk';
import { PlanRepository } from './repository.js';
import { CyanviewService, type ServiceOptions } from './service.js';
import { object, validIp, validatePlan, type Plan, type RecordValue } from './model.js';
import { createHostPing } from './ping.js';
import { networkRange } from './discovery.js';
import { ChoiceCatalogs } from './choice-catalogs.js';
import { CameraControl } from './control/service.js';
import { CameraEnabledOperations } from './camera-enabled.js';
import { CyanviewClient } from './transport.js';
import { createHostOpenPage, createHostReveal } from './open-page.js';
import { planWrites } from './panel-settings/model.js';
import { restorePanel, restoreSummary, savePanel, type SavedPanel } from './panel-settings/keep.js';
import { CaptureService, CaptureUnavailable, type SavedCapture } from './support-capture/service.js';
import type { CaptureFilter } from './support-capture/protocol.js';
import { setupGuideStore } from './setup-guide-store.js';
import { pageViewStore } from './page-view-store.js';
import { createFirmwareService } from './firmware.js';
import { SimulatedRig, SimulatedRigStore } from './simulated/rig.js';
import { Projects } from './projects.js';

// A plan too large for one message is read and saved in parts. The page can be open in several HubDash windows or
// on several computers at once, each reading the plan again when another saves, so these allow for a few copies
// each with a save, a send and reads under way. A read is held for a minute or until its last part is fetched.
const READS_HELD = 12, TRANSFERS_OPEN = 6;

export function createInstance(context: ModuleContext, options: ServiceOptions = {}): ModuleInstance {
  if (!context.services) throw new Error('Module storage is unavailable');
  // The Simulated setting keeps its saved id, sampleData, from when it showed made-up rows. It now runs the module as it
  // runs live, against Cyanview controllers simulated inside this worker, with its own plan, selection and choice lists,
  // so the real setup is untouched and comes back when it is switched off.
  const sample = context.settings.sampleData === true, repository = new PlanRepository(context.services, sample), lifetime = new AbortController();
  const rig = sample ? new SimulatedRig() : undefined;
  // In Simulated, every way out to the network comes from the rig and only timings come from `options`.
  const io: ServiceOptions = rig ? rig.options(options) : options;
  const rigStore = rig ? new SimulatedRigStore(context.services, rig, message => context.log({ level: 'info', stage: 'simulated', message: message.slice(0, 500) })) : undefined;
  let stopped = false;
  let control: CameraControl | undefined;
  // A restarted worker has observed nothing, and says so from its first state.
  let serviceState: RecordValue = { observations: {} };
  const publish = (values: RecordValue = {}) => { serviceState = { ...serviceState, ...values }; if (!stopped) context.publishState({ phase: 'ready', observedAt: new Date().toISOString(), message: sample ? 'Simulated' : null, values: { sample, simulated: sample, ...serviceState, cameraControl: control?.state() ?? null } }); };
  const hostPing = io.discovery?.ping ? null : createHostPing(context.services);
  const choices = new ChoiceCatalogs(context.services, sample);
  const openPage = io.openPage ?? createHostOpenPage(context.services);
  const revealFile = io.revealFile ?? createHostReveal(context.services);
  // Support capture: a unit records its traffic for Cyanview support, and the worker saves the package on this Mac.
  const capture = new CaptureService(io.capture);
  const savedCaptures = new Map<string, SavedCapture>();
  const captureUnit = async (deviceId: unknown, signal: AbortSignal) => {
    const device = (await repository.read(signal)).plan.devices.find(row => row.id === String(deviceId ?? ''));
    const address = String(device?.base || device?.address || '');
    if (!device || !validIp(address)) throw new Error('This unit has no address');
    return { id: String(device.id), name: String(device.name || device.serial || 'Cyanview'), address };
  };
  const captureLog = (message: string) => context.log({ level: 'info', stage: 'support-capture', message: message.slice(0, 500) });
  const service = new CyanviewService(repository, choices, publish, lifetime.signal, { ...io, discovery: { ...io.discovery, ping: io.discovery?.ping ?? hostPing!.sweep } });
  // Firmware goes to a device's own update page. Only the managed devices with an address are offered.
  const firmware = createFirmwareService({
    devices: async () => (await repository.read(lifetime.signal)).plan.devices
      .filter(device => device.address || device.base)
      .map(device => ({ id: String(device.id ?? device.serial), name: String(device.name || device.serial || ''), kind: String(device.kind ?? ''), address: String(device.address || device.base), online: true })),
    log: entry => context.log({ level: entry.level, stage: 'firmware', message: entry.message }),
    // An RCP's panel settings are kept across its install: an install can start them afresh (RCP 1, Dec 4, 2026).
    panel: {
      count: device => device.kind === 'RCP' ? savePanel(control?.panelReport(device.id) ?? null)?.ids.length ?? null : null,
      save: async device => {
        if (device.kind !== 'RCP' || !control) return null;
        const saved = savePanel(control.panelReport(device.id));
        // A copy goes beside the module's other files on this computer, so what the panel held is never only in memory.
        if (saved && context.runtimeDirectory) {
          const folder = path.join(context.runtimeDirectory, 'panel-settings-before-install');
          const name = device.id.replace(/[^A-Za-z0-9._-]/g, '_') + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
          await mkdir(folder, { recursive: true }).then(() => writeFile(path.join(folder, name), JSON.stringify({ device: device.name, ...saved }, null, 1))).catch(() => undefined);
        }
        return saved;
      },
      restore: async (device, saved, signal) => {
        if (!control) throw new Error('The RCP link isn’t running');
        const live = control;
        const result = await restorePanel(saved as SavedPanel, {
          report: () => live.panelReport(device.id),
          write: (writes, writeSignal) => live.setPanelSettings(device.id, writes, writeSignal),
          sleep: (ms, sleepSignal) => new Promise<void>((resolve, reject) => { const timer = setTimeout(resolve, ms); sleepSignal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('Cancelled')); }, { once: true }); }),
          now: () => Date.now(),
        }, signal);
        return { summary: restoreSummary(result), complete: !result.missing.length && !result.refused.length };
      },
    },
    ...io.firmware,
  });
  control = new CameraControl(repository, context, sample, () => publish(), io.control);
  // A camera this Hubble creates gets Camera Priority from Defaults once it reports in.
  service.onCameraCreated = id => control?.cameraCreated(id);
  // Every open copy of the page follows the saved plan's revision: in another HubDash window, or on another computer.
  // A copy that sees one it doesn't hold reads the plan again, so an edit made in one shows in the others.
  const publishRevision = (revision: string | null) => { if (serviceState.planRevision !== revision) publish({ planRevision: revision }); };
  control.onPlanRevision = publishRevision;
  // Cyanview's own Enabled on each camera, with every REMI copy following the camera it comes from.
  const cameraEnabled = new CameraEnabledOperations(repository, io.client ?? (address => new CyanviewClient(address)), service.remi,
    (device, number, key) => control!.cameraOnline(device, number, key), () => publish({ cameraEnabledJobs: cameraEnabled.state() }),
    message => context.log({ level: 'info', stage: 'camera-enabled', message: message.slice(0, 500) }), lifetime.signal, io.cameraEnabled, service.held);
  service.followMqtt(id => control!.controllerDown(id));
  service.observeConfig((device, before, after) => cameraEnabled.observe(device, before, after));
  // Whole setups that are switched between. Ticks still being saved are written before a project is put in place.
  const projects = new Projects(context.services, repository, sample, async () => { await control!.selection.flush(); });
  const guide = setupGuideStore(() => context.runtimeDirectory);
  const view = pageViewStore(() => context.runtimeDirectory);
  const transfers = new Map<string, { kind: 'save' | 'send'; revision: string | null; load?: number; parts: string[]; size: number; expires: number }>();
  const imports = new Map<string, { cameras: RecordValue[]; expires: number }>();
  const reads = new Map<string, { text: string; expires: number }>();
  const bounded = (result: RecordValue) => {
    const text = JSON.stringify(result);
    if (text.length < 180000) return result;
    if (reads.size >= READS_HELD) reads.delete(reads.keys().next().value!);
    const token = randomUUID(); reads.set(token, { text, expires: Date.now() + 60000 }); return { token, length: text.length };
  };
  // How long each send took and how many controllers it opened, so a slow one can be read back from Hubble's log.
  const timing = (stage: string, rows: RecordValue[], controllers: unknown, elapsed: number, opening?: unknown) => {
    const failed = rows.filter(row => row.error), count = Number(controllers) || 0;
    const longest = (field: string) => Math.max(0, ...rows.map(row => Number(row[field]) || 0));
    // Opening a controller, waiting for it to report a change back and rebuilding copies on other controllers are the controllers' time.
    const parts = [...(Number(opening) > 0 ? ['opening took ' + Number(opening) + ' ms'] : []),
      ...(longest('confirmMs') > 0 ? ['the controller confirmed after ' + longest('confirmMs') + ' ms'] : []),
      ...(longest('copiesMs') > 0 ? ['its copies on other controllers took ' + longest('copiesMs') + ' ms'] : [])];
    const copies = rows.find(row => row.remiError);
    // An address change is named as one, and a failure says which controller, so the log can be read back
    // (Nov 23, 2026: LAN IP changes that failed were logged as "1 camera on 1 controller").
    const addresses = rows.filter(row => row.kind === 'lan').length, cameras = rows.length - addresses;
    const what = [...(cameras || !addresses ? [cameras + (cameras === 1 ? ' camera' : ' cameras')] : []), ...(addresses ? [addresses + (addresses === 1 ? ' address' : ' addresses')] : [])].join(' and ');
    context.log({ level: 'info', stage, message: what + ' on ' + count + (count === 1 ? ' controller' : ' controllers') +
      ' in ' + Math.round(elapsed) + ' ms' + (parts.length ? ' (' + parts.join(', ') + ')' : '') +
      (failed.length ? ', ' + failed.length + ' not confirmed' + (failed[0]!.device ? ' on ' + String(failed[0]!.device) : '') + ': ' + reason(failed[0]!.error) : '') + (copies ? ', copies not rebuilt: ' + reason(copies.remiError) : '') });
  };
  // The page and the controller sockets follow the saved plan.
  // A plan that was just read comes with its saved revision, which lets the next press act on it without reading again.
  const followPlan = (plan: Plan, revision?: string | null) => { control!.setPlan(plan, revision); service.watch(plan); };
  const followSaved = async (signal: AbortSignal) => { const saved = await repository.read(signal); followPlan(saved.plan, saved.revision); publishRevision(saved.revision); };
  const reason = (error: unknown) => String(error instanceof Error ? error.message : error || 'no reason given').slice(0, 200);
  // A request that gives up has no result to time, and a timeout is the longest wait a page has. So it's logged here, as is one that was slow.
  const watched = async <T>(stage: string, what: string, signal: AbortSignal, work: () => Promise<T>, slowMs = Infinity): Promise<T> => {
    const began = performance.now();
    try {
      const result = await work(), elapsed = Math.round(performance.now() - began);
      if (elapsed >= slowMs) context.log({ level: 'info', stage, message: what + ' took ' + elapsed + ' ms' });
      return result;
    } catch (error) {
      if (!signal.aborted) context.log({ level: 'info', stage, message: what + ' gave up after ' + Math.round(performance.now() - began) + ' ms: ' + reason(error) });
      throw error;
    }
  };
  // A camera send that couldn't reach its controller waits on the page, and every open copy of the page sees that
  // controller connect. The first copy to send a waiting camera sends it; the others are told it is shared and follow
  // the plan that copy saves. A claim lasts while its send runs and a little after, so a copy closed partway lets go.
  // A copy claims its waiting cameras before it marks them as sending, so a copy that loses the claim never holds a
  // row as busy: a busy row doesn't take in another copy's save, and saving it later would put the sent change back.
  const waitingClaims = new Map<string, { copy: string; until: number }>();
  const claimWaiting = <T>(entries: T[], idOf: (entry: T) => string, copy: string, until: number) => {
    const now = Date.now(), mine: T[] = [], shared: string[] = [];
    for (const [id, claim] of waitingClaims) if (claim.until <= now) waitingClaims.delete(id);
    for (const entry of entries) {
      const id = idOf(entry), claim = waitingClaims.get(id);
      if (claim && claim.copy !== copy) { shared.push(id); continue; }
      waitingClaims.set(id, { copy, until: Math.max(until, claim?.until ?? 0) });
      mine.push(entry);
    }
    return { mine, shared };
  };
  const send = async (input: RecordValue, signal: AbortSignal) => {
    // A claim alone sends nothing. It lasts long enough for the copy to send what it claimed.
    if (typeof input.claim === 'string' && input.claim && Array.isArray(input.ids)) {
      const { mine, shared } = claimWaiting(input.ids.slice(0, 1536).map(String), id => id, input.claim.slice(0, 64), Date.now() + 15000);
      return { claimed: mine, shared };
    }
    const copy = typeof input.waiting === 'string' && input.waiting ? input.waiting.slice(0, 64) : '';
    let shared: string[] = [], claimed: string[] = [];
    if (copy && Array.isArray(input.items)) {
      const { mine, shared: others } = claimWaiting(input.items as unknown[], value => String(object(object(value).item).id ?? ''), copy, Infinity);
      shared = others; claimed = mine.map(value => String(object(object(value).item).id ?? ''));
      if (!mine.length) return { results: [], shared };
      context.log({ level: 'info', stage: 'send-timing', message: ('Sending ' + mine.length + (mine.length === 1 ? ' camera' : ' cameras') + ' that waited for ' + [...new Set(mine.map(value => String(object(object(value).item).device ?? '')))].join(', ') + ' to connect').slice(0, 500) });
      input = { ...input, items: mine };
    }
    try {
      const began = performance.now(), result = await watched('send-timing', 'A send', signal, () => service.send(input, signal));
      if (Array.isArray(result.results)) timing('send-timing', result.results, result.controllers, performance.now() - began, result.openMs);
      await followSaved(signal);
      return bounded(shared.length ? { ...result, shared } : result);
    } finally {
      const until = Date.now() + 15000;
      for (const id of claimed) { const claim = waitingClaims.get(id); if (claim?.copy === copy) claim.until = until; }
    }
  };
  // `load` is the project load the page read its plan at. A page still holding the project that was open before is refused.
  const save = async (revision: unknown, value: unknown, signal: AbortSignal, load?: unknown) => {
    if (revision !== null && typeof revision !== 'string') throw new Error('Invalid configuration revision');
    const saved = await repository.write(revision, validatePlan(value), signal, Number.isInteger(load) ? Number(load) : undefined);
    service.forgetManagedDevices(saved.removedDeviceIds);
    followPlan(saved.plan);
    publish({ ...service.state(), planRevision: saved.revision }); return { revision: saved.revision };
  };
  // Every open copy of the page reads a controller again when the controller reports a change: in each HubDash window,
  // or on each computer. The first copy to ask for a controller's latest change reads it and saves what it found, and
  // the other copies are told it is shared and follow the plan that copy saves. A copy that asks again for the same
  // change reads it again, and a claim lapses after a while, so a copy closed partway through holds no one up for long.
  const autoReaders = new Map<string, { copy: string; mark: string; until: number }>();
  function claimAutoReads(ids: string[], copy: string) {
    const now = Date.now(), counts = (service.state().configChanges as { counts?: Record<string, number> } | null)?.counts ?? {};
    const only: string[] = [], shared: string[] = [];
    for (const id of ids) {
      const mark = String(counts[id] ?? 0) + ':' + String(control?.cameraChangeCount(id) ?? 0), held = autoReaders.get(id);
      if (held && held.copy !== copy && held.mark === mark && held.until > now) shared.push(id);
      else { autoReaders.set(id, { copy, mark, until: now + 15000 }); only.push(id); }
    }
    return { only, shared };
  }
  const instance: ModuleInstance = {
    async start() {
      // The simulated controllers are put back as they were before anything connects to them.
      await rigStore?.load(lifetime.signal);
      await control!.start(lifetime.signal);
      const saved = await repository.read(lifetime.signal);
      service.watch(saved.plan);
      publish({ ...service.state(), planRevision: saved.revision, projects: await projects.list(lifetime.signal) });
    },
    async call(method, raw, execution) {
      execution.signal.throwIfAborted();
      if (stopped || method !== 'page.studio') throw new Error('Cyanview module is unavailable');
      const signal = AbortSignal.any([execution.signal, lifetime.signal]);
      const request = object(raw), input = object(request.value);
      if (request.sectionId !== 'frontend') throw new Error('Unknown module frontend');
      for (const [id, transfer] of transfers) if (transfer.expires < Date.now()) transfers.delete(id);
      for (const [id, transfer] of imports) if (transfer.expires < Date.now()) imports.delete(id);
      for (const [id, transfer] of reads) if (transfer.expires < Date.now()) reads.delete(id);
      switch (request.commandId) {
        case 'camera-control-state': await followSaved(signal); return control!.state();
        case 'camera-control-mutate': return control!.mutate(input, signal);
        case 'read-plan': {
          const saved = await repository.read(signal);
          await service.remi.describeCameras(saved.plan, [], signal);
          // A saved plan holds whatever the page last showed. Only live state can say Online or Offline.
          for (const row of [...saved.plan.devices, ...saved.plan.cameras]) row.online = null;
          // `sample` asks the page to show its own made-up rows and send nothing. Simulated is live to the page, so it never does.
          const plan = saved.plan, text = JSON.stringify(plan), mode = { sample: false, simulated: sample, projectLoad: saved.project?.load ?? 0 };
          if (text.length < 180000) return { revision: saved.revision, ...mode, plan };
          if (reads.size >= READS_HELD) reads.delete(reads.keys().next().value!);
          const token = randomUUID(); reads.set(token, { text, expires: Date.now() + 60000 });
          return { revision: saved.revision, ...mode, plan: null, token, length: text.length };
        }
        case 'read-part': {
          const transfer = reads.get(input.token), offset = Number(input.offset);
          if (!transfer || !Number.isInteger(offset) || offset < 0 || offset % 60000 || offset >= transfer.text.length) throw new Error('Configuration read expired');
          const text = transfer.text.slice(offset, offset + 60000);
          if (offset + 60000 >= transfer.text.length) reads.delete(input.token);
          return { text };
        }
        case 'save-plan': return save(input.revision, input.plan, signal, input.load);
        case 'save-begin':
        case 'send-begin': {
          const kind = request.commandId === 'save-begin' ? 'save' : 'send';
          if (transfers.size >= TRANSFERS_OPEN) throw new Error('Finish the pending configuration transfers first');
          const id = randomUUID(); transfers.set(id, { kind, revision: input.revision ?? null, ...(Number.isInteger(input.load) ? { load: Number(input.load) } : {}), parts: [], size: 0, expires: Date.now() + 60000 }); return { id };
        }
        case 'save-part':
        case 'send-part': {
          const transfer = transfers.get(input.id);
          const kind = request.commandId === 'save-part' ? 'save' : 'send';
          if (!transfer || transfer.kind !== kind || typeof input.text !== 'string' || input.text.length > 60000 || transfer.size + input.text.length > (kind === 'save' ? 2_000_000 : 2_500_000) || input.index !== transfer.parts.length) throw new Error('Invalid configuration transfer');
          transfer.parts.push(input.text); transfer.size += input.text.length; transfer.expires = Date.now() + 60000; return { accepted: input.index };
        }
        case 'save-commit':
        case 'send-commit': {
          const transfer = transfers.get(input.id), kind = request.commandId === 'save-commit' ? 'save' : 'send';
          if (!transfer || transfer.kind !== kind) throw new Error('Configuration transfer expired'); transfers.delete(input.id);
          let value: unknown; try { value = JSON.parse(transfer.parts.join('')); } catch { throw new Error('Invalid configuration transfer'); }
          return kind === 'save' ? save(transfer.revision, value, signal, transfer.load) : send(object(value), signal);
        }
        case 'find-rig': {
          const ignore = Array.isArray(input.ignore) ? input.ignore.filter((serial: unknown): serial is string => typeof serial === 'string').slice(0, 256) : [];
          return bounded(await service.findRig(ignore, signal));
        }
        case 'probe': { const snapshot = await service.probe(String(input.address ?? ''), signal); return { device: snapshot.device, cameraCount: snapshot.cameras.length }; }
        case 'import-device': {
          if (imports.size >= 16) throw new Error('Finish adding the selected controllers before adding more');
          const snapshot = await service.importDevice(String(input.id ?? ''), String(input.address ?? ''), signal), token = randomUUID();
          if(snapshot.cameras.length)imports.set(token, { cameras: snapshot.cameras, expires: Date.now() + 60000 });
          return { token, device: snapshot.device, lans: snapshot.lans, cameraCount: snapshot.cameras.length };
        }
        case 'import-part': {
          const transfer = imports.get(input.token), offset = Number(input.offset);
          if (!transfer || !Number.isInteger(offset) || offset < 0 || offset % 64) throw new Error('Controller import expired');
          const cameras = transfer.cameras.slice(offset, offset + 64);
          if (offset + 64 >= transfer.cameras.length) imports.delete(input.token);
          return { cameras };
        }
        case 'scan': {
          const range = String(input.range ?? ''), method = input.method ?? 'ping';
          if (method === 'ping') { networkRange(range); await hostPing?.prepare(signal); }
          const started = service.startScan(range, method);
          if (method === 'ping') await service.waitForScan(signal);
          return started;
        }
        case 'stop-scan': service.stopScan(); return { stopped: true };
        case 'refresh': {
          const began = performance.now(), live = input.live === true;
          let only = Array.isArray(input.devices) ? input.devices.map(String) : undefined, shared: string[] = [];
          if (live && only && typeof input.copy === 'string' && input.copy) ({ only, shared } = claimAutoReads(only, input.copy.slice(0, 64)));
          if (only && !only.length) return { snapshots: [], failed: [], observations: service.state().observations, shared };
          const value = { ...await watched('read-timing', 'Reading the controllers', signal, () => service.refresh(signal, only, live)), shared };
          // A controller that doesn't answer is waited on until its read times out, so a slow or failed read says which.
          const elapsed = Math.round(performance.now() - began), read = value.snapshots.length + value.failed.length;
          if (elapsed >= 1000 || value.failed.length) context.log({ level: 'info', stage: 'read-timing', message: 'Read ' + read + (read === 1 ? ' controller' : ' controllers') + ' in ' + elapsed + ' ms' +
            (value.failed.length ? ', no answer from ' + value.failed.slice(0, 8).join(', ') : '') });
          const text = JSON.stringify(value);
          if (text.length < 180000) return value;
          if (reads.size >= READS_HELD) reads.delete(reads.keys().next().value!);
          const token = randomUUID(); reads.set(token, { text, expires: Date.now() + 60000 }); return { token, length: text.length };
        }
        case 'choice-catalogs': return bounded({ catalogs: await choices.read(signal) });
        case 'options': return bounded(await service.optionsFor(input, signal));
        case 'remi-state': return bounded(await service.remi.state(input, signal));
        case 'remi-send':
          return bounded(await watched('route-timing', 'A REMI change', signal, () => service.remi.send(input, signal), 1000));
        case 'remi-route': {
          const began = performance.now(), result = await watched('route-timing', 'A REMI route', signal, () => service.remi.route(input, signal));
          timing('route-timing', result.results, result.controllers, performance.now() - began);
          return bounded(result);
        }
        case 'camera-enabled':
        case 'camera-refresh': {
          const device = String(input.device ?? ''), key = String(input.key ?? '');
          if (!device || !key) throw new Error('Choose a camera that is on its controller');
          const refresh = request.commandId === 'camera-refresh', began = performance.now();
          const result = await watched('camera-enabled', refresh ? 'A camera refresh' : 'A Camera Enabled change', signal,
            () => refresh ? cameraEnabled.refresh(device, key, signal) : cameraEnabled.set(device, key, input.enabled === true, signal));
          context.log({ level: 'info', stage: 'camera-enabled', message: (refresh ? 'Refreshed' : input.enabled === true ? 'Switched on' : 'Switched off') + ' camera ' + key + ' on ' + device +
            ' and ' + result.copies + (result.copies === 1 ? ' copy' : ' copies') + ' in ' + Math.round(performance.now() - began) + ' ms' + (result.unread.length ? ', could not read ' + result.unread.join(', ') : '') });
          return result;
        }
        case 'open-device-page': {
          // A simulated controller has no page, and Simulated's opener says so.
          const address = String(input.address ?? '').trim();
          if (!validIp(address)) throw new Error('This device has no address to open');
          await openPage(address, signal);
          context.log({ level: 'info', stage: 'open-page', message: 'Opened http://' + address + '/ in the browser' });
          return { opened: address };
        }
        // Camera Priority: each camera's priority over its post processor, sent to the camera's own controller.
        case 'camera-priority-send': {
          const items = (Array.isArray(input.items) ? input.items : []).slice(0, 512).map(item => object(item))
            .filter(item => typeof item.cameraId === 'string' && typeof item.cameraFirst === 'boolean')
            .map(item => ({ cameraId: String(item.cameraId), cameraFirst: item.cameraFirst === true }));
          const results = await control!.setCameraPriority(items, signal);
          const failed = results.filter(result => !result.ok);
          context.log({ level: 'info', stage: 'camera-priority', message: ('Camera priority ' + (items[0]?.cameraFirst ? 'on' : 'off') + ' for ' + items.length + ' camera(s)' + (failed.length ? '; ' + failed.length + ' not set: ' + failed.map(result => result.message).slice(0, 3).join(', ') : '')).slice(0, 500) });
          return { results };
        }
        // Panel settings: one RCP's edits, written to its panel over its MQTT link. Several edits to one setting
        // (the four encoders, the eleven buttons) go as one write built from what the panel holds now.
        case 'panel-settings-send': {
          const deviceId = String(input.deviceId ?? ''), topics = control!.panelTopics(deviceId);
          if (!topics) throw new Error('This RCP hasn’t reported its panel settings');
          const edits = (Array.isArray(input.edits) ? input.edits : []).slice(0, 64).map(edit => object(edit)).filter(edit => typeof edit.id === 'string')
            .map(edit => ({ id: String(edit.id), value: typeof edit.value === 'boolean' || typeof edit.value === 'number' ? edit.value : String(edit.value ?? '') }));
          const plan = planWrites(topics, edits);
          await control!.setPanelSettings(deviceId, plan.writes, signal);
          context.log({ level: 'info', stage: 'panel-settings', message: ('Sent ' + plan.writes.map(write => write.key + '=' + write.payload).join(', ') + ' to ' + deviceId + (plan.refused.length ? '; refused ' + plan.refused.map(item => item.id + ' (' + item.error + ')').join(', ') : '')).slice(0, 500) });
          return { sent: plan.writes.map(write => write.key), refused: plan.refused };
        }
        // Support capture. Each answer says what the unit is doing; one that has no capture says so.
        case 'capture-probe': {
          const ids = (Array.isArray(input.deviceIds) ? input.deviceIds : []).slice(0, 64).map(String);
          const answers = await Promise.all(ids.map(async id => {
            try { const unit = await captureUnit(id, signal); const { status } = await capture.status(unit.address, signal); return [id, { available: true, phase: status?.phase ?? 'idle', bytes: status?.bytes ?? 0, saved: savedCaptures.get(id) ?? null }] as const; }
            catch (error) { return [id, { available: false, reason: error instanceof CaptureUnavailable ? 'no-capture' : 'unreachable', message: reason(error) }] as const; }
          }));
          return { units: Object.fromEntries(answers) };
        }
        case 'capture-status': {
          const unit = await captureUnit(input.deviceId, signal);
          const { status, usb } = await capture.status(unit.address, signal);
          return { status, usb, saved: savedCaptures.get(unit.id) ?? null, folder: capture.folder() };
        }
        case 'capture-start': {
          const unit = await captureUnit(input.deviceId, signal);
          const raw = object(input.filter), mode = String(raw.mode ?? 'all');
          const filter: CaptureFilter = mode === 'easy' ? { mode: 'easy', targets: [{ ip: String(raw.ip ?? '').trim(), ...(raw.port ? { port: Number(raw.port) } : {}) }] } : mode === 'advanced' ? { mode: 'advanced', expr: String(raw.expr ?? '') } : { mode: 'all' };
          const status = await capture.start(unit.address, { filter, ...(input.maxMb == null ? {} : { maxMb: Number(input.maxMb) }), ...(input.maxMinutes == null || input.maxMinutes === '' ? {} : { maxMinutes: Number(input.maxMinutes) }), ...(input.storage ? { storage: String(input.storage) } : {}) }, signal);
          savedCaptures.delete(unit.id);
          captureLog('Started a support capture on ' + unit.name + ' (' + unit.address + '), ' + mode + ', up to ' + (input.maxMb ?? 50) + ' MB');
          return { status };
        }
        case 'capture-stop': { const unit = await captureUnit(input.deviceId, signal); const status = await capture.stop(unit.address, signal); captureLog('Stopped the support capture on ' + unit.name); return { status }; }
        case 'capture-discard': { const unit = await captureUnit(input.deviceId, signal); const status = await capture.discard(unit.address, typeof input.id === 'string' ? input.id : undefined, signal); captureLog('Deleted the support capture on ' + unit.name); return { status }; }
        case 'capture-download': {
          const unit = await captureUnit(input.deviceId, signal);
          const saved = await capture.download(unit.address, unit.name, typeof input.id === 'string' ? input.id : undefined, signal);
          savedCaptures.set(unit.id, saved);
          captureLog('Saved ' + unit.name + '’s support capture, ' + saved.size + ' bytes, as ' + saved.path);
          return { saved };
        }
        case 'capture-reveal': {
          const path = String(input.path ?? '');
          if (![...savedCaptures.values()].some(saved => saved.path === path)) throw new Error('Only a capture saved here can be shown in Finder');
          await revealFile(path, signal);
          return { revealed: path };
        }
        case 'firmware-begin': return firmware.begin({
          ...(input.fileName === undefined ? {} : { fileName: String(input.fileName) }),
          ...(input.size === undefined ? {} : { size: Number(input.size) }),
          ...(input.partBytes === undefined ? {} : { partBytes: Number(input.partBytes) }),
          ...(input.text === undefined ? {} : { text: String(input.text) }),
        });
        case 'firmware-part': return firmware.part({ id: String(input.id ?? ''), index: Number(input.index), text: String(input.text ?? '') });
        case 'firmware-commit': return firmware.commit({ id: String(input.id ?? ''), fileName: String(input.fileName ?? '') }, signal);
        case 'firmware-targets': return firmware.targets(String(input.packageId ?? ''), signal);
        case 'firmware-install': return firmware.install({ packageId: String(input.packageId ?? ''), deviceIds: Array.isArray(input.deviceIds) ? input.deviceIds.map(String) : [] });
        case 'firmware-status': return firmware.status(typeof input.jobId === 'string' ? input.jobId : null);
        case 'send': return send(input, signal);
        // Clearing a box: an RCP's LAN addresses deleted and its WAN left Static with nothing set, over its base address.
        case 'clear-network': {
          const began = performance.now(), result = await watched('setup-clear', 'Clearing an RCP or Gateway for setup', signal, () => service.clearNetwork({ device: String(input.device ?? ''), lans: input.lans !== false, wan: input.wan !== false }, signal));
          context.log({ level: 'info', stage: 'setup-clear', message: 'Cleared ' + String(result.device) + ' for setup in ' + Math.round(performance.now() - began) + ' ms: ' + result.deleted + (result.deleted === 1 ? ' LAN address' : ' LAN addresses') + ' deleted' + (result.wan ? ', WAN set to Static with no address' : '') });
          await followSaved(signal);
          return bounded(result);
        }
        // Projects: the list, and New, Open, Rename, Duplicate, Delete, Clear and Undo. Nothing here reaches a controller.
        case 'projects': {
          const began = performance.now(), result = await projects.run(input, signal);
          if (result.placed) {
            // The worker follows the project now open: its controllers are the ones watched, and no read of the old ones is owed.
            service.forgetManagedDevices(result.removedDeviceIds);
            autoReaders.clear();
            await followSaved(signal);
          }
          publish({ projects: result.list });
          const open = result.list.projects.find(project => project.current);
          if (input.op && input.op !== 'list') context.log({ level: 'info', stage: 'projects', message: ('Project ' + String(input.op) + ' in ' + Math.round(performance.now() - began) + ' ms. Open: ' + (open?.name ?? '') + ' (' + result.list.projects.length + ' in the list). Nothing was sent to a controller.').slice(0, 500) });
          return bounded({ ...result.list, placed: result.placed, ...(result.undo ? { undo: result.undo } : {}) });
        }
        // The setup tour's progress on this Mac. Simulated is walked through apart from the real setup.
        case 'setup-guide': return request.value == null ? guide.read(sample ? 'simulated' : 'real') : guide.write(sample ? 'simulated' : 'real', request.value);
        // Where the page was last left. Each open copy keeps its own while it is open; this is where the next one starts.
        case 'page-view': return request.value == null ? { view: view.read(sample ? 'simulated' : 'real') } : view.write(sample ? 'simulated' : 'real', request.value);
        default: throw new Error('Unknown Cyanview command');
      }
    },
    execute(id, fields, execution) { return control!.execute(id, fields, { ...execution, signal: AbortSignal.any([execution.signal, lifetime.signal]) }); },
    discoverChoices(query, execution) { return control!.discover(query.provider, query.draft, query.search, query.cursor, query.limit, AbortSignal.any([execution.signal, lifetime.signal])); },
    async choices(provider) { return (await control!.discover(provider, {}, '', null, 512, lifetime.signal)).choices.map(({ id, label, group }) => ({ id, label, ...(group ? { group } : {}) })); },
    subscribeFeedback(subscriptions, execution) { control!.subscribe(subscriptions, execution.signal); },
    async dispose() { if (stopped) return; stopped = true; lifetime.abort(); service.dispose(); const firmwareGone = firmware.dispose(); await control!.dispose(); await rig?.dispose(); await firmwareGone; transfers.clear(); imports.clear(); reads.clear(); },
  };
  // A change going out to the controllers from any open copy of the page is counted in the state. While one is out,
  // every copy holds its automatic reads, since a read partway through a change would show half of it.
  const controllerChanges = new Set(['send', 'send-commit', 'remi-send', 'remi-route', 'camera-enabled', 'camera-refresh', 'clear-network']);
  const answer = instance.call!.bind(instance);
  let changing = 0;
  instance.call = async (method, raw, execution) => {
    if (!controllerChanges.has(String(object(raw).commandId))) return answer(method, raw, execution);
    publish({ controllersChanging: ++changing });
    try { return await answer(method, raw, execution); }
    finally { publish({ controllersChanging: --changing }); }
  };
  if (!rigStore) return instance;
  // Simulated keeps what was sent to its controllers in a document. Hubble lets a module write one only during a
  // command, so each page call and key press saves the rig on its way out, if anything changed.
  const saveRig = async (signal: AbortSignal) => {
    if (stopped) return;
    try { await rigStore.save(signal); }
    catch (error) { if (!signal.aborted) context.log({ level: 'info', stage: 'simulated', message: ('The simulated controllers could not be saved: ' + reason(error)).slice(0, 500) }); }
  };
  return { ...instance,
    async call(method, raw, execution) { try { return await instance.call!(method, raw, execution); } finally { await saveRig(AbortSignal.any([execution.signal, lifetime.signal])); } },
    async execute(id, fields, execution) { try { return await instance.execute!(id, fields, execution); } finally { await saveRig(AbortSignal.any([execution.signal, lifetime.signal])); } },
  };
}
export default { createInstance } satisfies HubbleModule;
