import { createModuleDocumentClient, ModuleDocumentValueSchema, type ModuleDocumentSnapshot, type ModuleHostServices } from '@hubble/module-sdk';
import { json, object, type Plan, type RecordValue } from '../model.js';
import type { RemiData } from '../remi-model.js';
import { stampOf, type ProjectStamp } from '../repository.js';
import { projectChangedMessage, staleDraftMessage } from '../save-conflict.js';
import type { SendJournal } from '../send/journal.js';
import { cameraParts, networkParts, readShow, storeShow } from './storage.js';
import type { ShowPlan } from './types.js';
import { planView } from './view.js';

// The saved plan. It is in the documents a plan always had, in two banks: a save writes the bank that isn't in use and then
// the main document, so one that is cut off changes nothing. Everything read here has in it what the controllers have
// confirmed since it was saved (send/journal.ts), and everything saved here takes that along.

/** A plan that was never saved, or one from before format 2, as the old format reads it. */
const mainOf = (plan: RecordValue): RecordValue => plan.formatVersion === 2 ? plan : { devices: [], uiState: null, ...plan, formatVersion: 1 };
export interface ReadShow { revision: string | null; show: ShowPlan; plan: Plan; fresh: boolean; project: ProjectStamp | null }
export class ShowRepository {
  private documents: ReturnType<typeof createModuleDocumentClient>;
  private tail: Promise<unknown> = Promise.resolve();
  private head: string | null | undefined;
  journal?: SendJournal;
  constructor(services: ModuleHostServices, readonly sample: boolean) { this.documents = createModuleDocumentClient(services); }
  get root() { return this.sample ? 'sample-plan' : 'plan'; }
  /** The newest revision this module has itself read or written. The main document is written last, so its revision names the whole plan. */
  get revision() { return this.head; }
  watch(signal: AbortSignal) { return this.documents.watch(this.root, signal); }
  /** Before format 2 the copies were kept apart. They are in the plan now, so there is nothing to read. */
  async readRemi(_signal: AbortSignal) { return { document: undefined as unknown as ModuleDocumentSnapshot, data: { links: [], refreshes: [], creates: [] } as RemiData }; }
  private async stored(signal: AbortSignal) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const main = await this.documents.read(this.root, signal), value = object(main.value), bank = Number(value.cameraBank ?? 0), part = async (kind: string, index: number) => (await this.documents.read(`${this.root}-${kind}${bank}-${index}`, signal)).value as unknown[];
      const old = value.formatVersion !== 2, rows = (count: unknown) => Math.ceil(Number(count ?? 0) / 128);
      const cameras = await Promise.all(Array.from({ length: Math.min(cameraParts, rows(value.cameraCount)) }, (_, index) => part('c', index)));
      const network = await Promise.all(Array.from({ length: old ? Math.min(networkParts, rows(value.lanCount)) : networkParts }, (_, index) => !old && index < 4 && index * 32 >= Number(value.lanCount ?? 0) || !old && index === 4 && !value.historyCount || !old && index > 4 ? Promise.resolve([]) : part('l', index)));
      const after = (await this.documents.read(this.root, signal)).revision;
      this.head = after;
      if (after === main.revision) return { main, value, bank, cameras, network };
    }
    throw new Error('Configuration changed while reading; refresh and try again');
  }
  async read(signal: AbortSignal): Promise<ReadShow> {
    const { main, value, cameras, network } = await this.stored(signal), { project, ...plan } = value;
    const saved = readShow({ main: mainOf(plan), cameras, network });
    this.journal?.seen(saved);
    const show = this.journal?.into(saved) ?? saved;
    return { revision: main.revision, show, plan: planView(show), fresh: main.revision === null, project: stampOf(project) };
  }
  /** `load` is the project load the writer read its plan at. A page that still holds the project that was open before is refused. */
  private async writeNow(revision: string | null, input: ShowPlan, signal: AbortSignal, load?: number, stamp?: ProjectStamp) {
    const { main, value, bank, ...parts } = await this.stored(signal), project = stampOf(value.project), { project: _project, ...plan } = value; void _project;
    if (load !== undefined && (project?.load ?? 0) !== load) throw new Error(projectChangedMessage);
    if (!stamp && main.revision !== revision) throw new Error(staleDraftMessage);
    const before = readShow({ main: mainOf(plan), ...parts });
    const show = stamp ? this.journal?.mark(input) ?? input : this.journal?.into(input) ?? input, stored = storeShow(show), next = bank ? 0 : 1;
    for (const [kind, rows] of [['c', stored.cameras], ['l', stored.network]] as const) for (const [index, chunk] of rows.entries()) {
      if (!chunk.length) continue;
      if (JSON.stringify(chunk).length > 260_000) throw new Error('A group of rows exceeds the storage budget; shorten large field values');
      await this.documents.write(await this.documents.read(`${this.root}-${kind}${next}-${index}`, signal), json(chunk), signal);
    }
    const saved = await this.documents.write(main, ModuleDocumentValueSchema.parse(json({ ...stored.main, cameraBank: next, ...(stamp ?? project ? { project: stamp ?? project } : {}) })), signal);
    this.head = saved.revision;
    await this.journal?.saved(show);
    const kept = new Set(show.controllers.map(row => row.id));
    return { revision: saved.revision, show, plan: planView(show), removedDeviceIds: before.controllers.filter(row => !kept.has(row.id)).map(row => row.id) };
  }
  private queue<T>(run: () => Promise<T>): Promise<T> { const task = this.tail.catch(() => undefined).then(run); this.tail = task; return task; }
  write(revision: string | null, show: ShowPlan, signal: AbortSignal, load?: number) { return this.queue(() => this.writeNow(revision, show, signal, load)); }
  /** Puts a whole project's plan in place of the saved one. */
  replace(show: ShowPlan, stamp: ProjectStamp, signal: AbortSignal) { return this.queue(() => this.writeNow(null, show, signal, undefined, stamp)); }
  /** Saves what the controllers confirmed since the plan was saved. Null when there is nothing. */
  keep(signal: AbortSignal) {
    return this.queue(async () => { if (!this.journal?.ahead) return null; const { revision, show } = await this.read(signal); return this.writeNow(revision, show, signal); });
  }
}
