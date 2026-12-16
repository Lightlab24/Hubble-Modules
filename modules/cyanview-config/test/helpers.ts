import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { createConnection } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket, { WebSocketServer } from 'ws';
import { createModuleHarness } from '@hubble/module-sdk/testing';
import type { HubbleModule, ModuleDocumentSnapshot, ModuleJsonValue } from '@hubble/module-sdk';
import { createInstance } from '../src/index.js';
import { documentDefinitions, PlanRepository } from '../src/repository.js';
import { ShowRepository } from '../src/plan/repository.js';
import { convertPlan } from '../src/plan/convert.js';
import type { ShowPlan } from '../src/plan/types.js';
import type { SendState } from '../src/send/run.js';
import type { SocketFactory } from '../src/transport.js';
import { SimulatedController } from '../src/simulated/controller.js';
import { emptyPlan, object, type Plan, type RecordValue } from '../src/model.js';
import type { ServiceOptions } from '../src/service.js';
import { RcpSession } from '../src/control/rcp-session.js';
import type { ControlOptions } from '../src/control/service.js';
import { noUpdatePages } from '../src/firmware.js';

export const noEquipment: ControlOptions = { session: (definition, changed) => new RcpSession(definition, changed, true, () => createConnection({ host: '127.0.0.1', port: 9 })) };

export function fixture(settings: RecordValue = {}, options: ServiceOptions = {}, shared?: Map<string, ModuleDocumentSnapshot>, hostFeatures?: readonly string[], runtimeDirectory?: string) {
  const records = shared ?? new Map<string, ModuleDocumentSnapshot>();
  let failWrite: string | undefined;
  let heldPart: string | undefined, writeHold: Promise<void> | undefined;
  let slowRead: { part: string; ms: number } | undefined;
  let refusedWatches = 0;
  // Every document request the module makes of Hubble, in order, so a test can count what a press reads.
  const requests: { method: string; id: string }[] = [];
  let heldRead: string | undefined, readHold: Promise<void> | undefined;
  let failedReads: { part: string; count: number } | undefined;
  let refusedPlanWatches = 0, quietWatch: string | undefined;
  const pendingWatches = new Map<string, unknown>();
  const watchers = new Map<string, Set<() => void>>();
  const definitions = documentDefinitions();
  const scope = { kind: 'host' as const, workspaceId: randomUUID(), capabilityId: 'lightlab-cyanview-config' };
  // Every managed RCP and RIO opens its connections as soon as the worker starts, so no test may default to a real one.
  // Held settings sockets are off unless a test asks for them, since many tests count sockets.
  const module: HubbleModule = { createInstance: context => createInstance(runtimeDirectory ? { ...context, runtimeDirectory } : context, { neighbors:async()=>[],control:noEquipment,liveConfig:false,firmware:noUpdatePages,...options }) };
  const harness = createModuleHarness(module, { sampleData: false, ...settings }, { scope, ...(hostFeatures ? { hostFeatures } : {}),
    requestHost: async (method, raw, signal) => {
      if (method !== 'service') throw new Error('Unexpected host operation');
      const outer = object(raw), input = object(outer.input), id = String(input.id);
      if (outer.service !== 'documents') throw new Error('Unexpected service');
      requests.push({ method: String(input.method), id });
      if (input.method === 'read' && slowRead && id.includes(slowRead.part)) { const { ms } = slowRead; slowRead = undefined; await delay(ms); }
      if (input.method === 'read' && heldRead && id.includes(heldRead)) await readHold;
      if (input.method === 'read' && failedReads && failedReads.count > 0 && id.includes(failedReads.part)) { failedReads.count--; throw new Error('Simulated storage failure'); }
      if (input.method === 'watch' && refusedWatches > 0 && id.includes('camera-control')) { refusedWatches--; throw new Error('Host service is not granted or available for this scope'); }
      if (input.method === 'watch' && refusedPlanWatches > 0 && (id === 'plan' || id === 'sample-plan')) { refusedPlanWatches--; throw new Error('Host service is not granted or available for this scope'); }
      const definition = definitions.find(item => item.id === id); if (!definition) throw new Error('Unknown document');
      let document: ModuleDocumentSnapshot = records.get(id) ?? { workspaceId: scope.workspaceId, owner: { kind: 'host' as const, capabilityId: scope.capabilityId, moduleId: 'lightlab-cyanview-config' }, id, version: 1, revision: null, value: structuredClone(definition.defaultValue) as ModuleDocumentSnapshot['value'], canUndo: false, canRedo: false };
      if (input.method === 'watch' && input.afterRevision === document.revision) {
        pendingWatches.set(id, input.afterRevision);
        await new Promise<void>((resolve, reject) => {
          const entries = watchers.get(id) ?? new Set(); watchers.set(id, entries);
          const done = () => { entries.delete(done); signal?.removeEventListener('abort', abort); resolve(); };
          const abort = () => { entries.delete(done); reject(new Error('Document watch cancelled')); };
          entries.add(done); signal?.addEventListener('abort', abort, { once: true });
          if (signal?.aborted) abort();
        }).finally(() => pendingWatches.delete(id));
        document = records.get(id) ?? document;
      }
      if (input.method === 'write') {
        if (heldPart && id.includes(heldPart)) { await writeHold; document = records.get(id) ?? document; }
        if (failWrite && id.includes(failWrite)) { failWrite = undefined; throw new Error('Simulated storage failure'); }
        if (input.expectedRevision !== document.revision) return { status: 'conflict', document } as unknown as ModuleJsonValue;
        document = { ...document, revision: randomUUID(), value: structuredClone(input.value) };
        records.set(id, document);
        if (!(quietWatch && id.includes(quietWatch))) for (const done of [...(watchers.get(id) ?? [])]) done();
      }
      return { status: 'document', document } as unknown as ModuleJsonValue;
    },
  });
  // Tests from before format 2 write a plan the way it was then. It is converted as the worker converts a saved one, and what
  // they change next is changed in that same plan.
  const shows = new ShowRepository(harness.context.services!, settings.sampleData === true);
  let before: Plan = emptyPlan();
  const older = (plan: Plan) => { before = structuredClone(plan); return convertPlan(plan); };
  const repository = Object.assign(shows, {
    async update(change: (plan: Plan) => Plan | void, at: AbortSignal) { const next = structuredClone(before); const plan = change(next) ?? next, { revision } = await shows.read(at); return shows.write(revision, older(plan), at); },
    async writeOld(revision: string | null, plan: Plan, at: AbortSignal) { return shows.write(revision, older(plan), at); },
  });
  const signal = new AbortController().signal;
  const call = (command: string, value: unknown = null) => harness.instance.call!('page.studio', { sectionId: 'frontend', commandId: command, value: value as ModuleJsonValue }, harness.execution()) as Promise<any>;
  /** The plan as the page reads it, with everything confirmed so far in it. */
  const readShow = async (): Promise<{ plan: ShowPlan; revision: string | null }> => {
    const { plan, token, length, revision } = await call('read-plan');
    if (plan) return { plan, revision };
    let text = '';
    for (let offset = 0; offset < length; offset += 60000) text += (await call('read-part', { token, offset })).text;
    return { plan: JSON.parse(text), revision };
  };
  const sendState = () => object(object(object(harness.states.at(-1)).values).send) as SendState & { interrupted: boolean };
  return { ...harness, records, repository, signal, readShow, sendState,
    /** Changes the saved plan the way the page does, on top of everything confirmed so far. */
    async edit(change: (plan: ShowPlan) => ShowPlan) { const { plan, revision } = await readShow(); await call('save-plan', { revision, plan: change(plan) }); return (await readShow()).plan; },
    /** Sends what is saved, and comes back with how it went once it has ended or everything left waits for a controller that is off. */
    async send(what: { scope: 'all' } | { cameras: string[]; settings?: boolean } = { scope: 'all' }) {
      await call('send-start', what);
      for (let at = 0; !['idle', 'waiting'].includes(sendState().state); at++) { if (at > 2000) throw new Error('The send did not end: ' + JSON.stringify(sendState())); await delay(5); }
      await call('keep');
      return { ...sendState(), ...await readShow() };
    },
    /** The repository the old sending code writes to. */
    oldRepository: new PlanRepository(harness.context.services!, settings.sampleData === true),
    failNextWrite(part: string) { failWrite = part; },
    slowNextRead(part: string, ms: number) { slowRead = { part, ms }; },
    refuseSelectionWatches(count: number) { refusedWatches = count; },
    requests,
    /** The saved plan's documents read since request number `from`: its main document and its camera and network rows. */
    planReads(from = 0) {
      const root = repository.root;
      return requests.slice(from).filter(request => request.method === 'read' && (request.id === root || request.id.startsWith(root + '-c') || request.id.startsWith(root + '-l'))).map(request => request.id);
    },
    /** True once the module is waiting for the next change to this document after `revision`, so it has taken in that revision. */
    watchingAfter(id: string, revision: string | null) { return pendingWatches.has(id) && pendingWatches.get(id) === revision; },
    refusePlanWatches(count: number) { refusedPlanWatches = count; },
    /** Saves to documents whose id includes `part` reach no watcher, as if a watch had gone quiet without failing. */
    quietWatches(part: string | undefined) { quietWatch = part; },
    failNextReads(part: string, count: number) { failedReads = { part, count }; },
    failedReadsLeft() { return failedReads?.count ?? 0; },
    holdReads(part: string) {
      heldRead = part;
      let release!: () => void;
      readHold = new Promise<void>(resolve => { release = resolve; });
      return () => { heldRead = undefined; release(); };
    },
    holdWrites(part: string) {
      heldPart = part;
      let release!: () => void;
      writeHold = new Promise<void>(resolve => { release = resolve; });
      return () => { heldPart = undefined; release(); };
    },
    /** A plan written the way it was before format 2 is converted as the worker converts a saved one. */
    call(command: string, given: unknown = null) { return call(command, command === 'save-plan' && object(object(given).plan).formatVersion === 1 ? { ...object(given), plan: older(object(given).plan as Plan) } : given); },
  };
}

/**
 * A simulated controller reached over a real WebSocket on a loopback port, as tests have always used it. The
 * controller itself is the one Simulated runs in the worker, which reaches it in memory instead.
 */
export class FakeController extends SimulatedController {
  server: Server = createServer();
  wss = new WebSocketServer({ noServer: true });
  port = 0;
  constructor() {
    super();
    this.server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url!, 'http://localhost'), address = url.searchParams.get('device');
      if (!this.answers(address)) { socket.destroy(); return; }
      this.wss.handleUpgrade(request, socket, head, ws => this.accept(ws, url.pathname, address, String(request.headers.origin)));
    });
  }
  async start() { await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve)); this.port = (this.server.address() as { port: number }).port; }
  override socket: SocketFactory = (url, options) => { const parsed = new URL(url); return new WebSocket(`ws://127.0.0.1:${this.port}${parsed.pathname}?device=${parsed.hostname}`, options); };
  override async close() { await super.close(); await new Promise<void>(resolve => this.wss.close(() => resolve())); await new Promise<void>(resolve => this.server.close(() => resolve())); }
}
export { SimulatedRemiFleet as FakeRemiFleet } from '../src/simulated/controller.js';

export function planFor(controller: SimulatedController): Plan { const snapshot = controller.snapshot(); return { formatVersion: 1, devices: [snapshot.device], cameras: [], lans: snapshot.lans, uiState: null }; }
