import { randomUUID } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createModuleDocumentClient, type ModuleHostServices, type ModuleJsonValue } from '@hubble/module-sdk';
import { emptyPlan, json, object, validatePlan, type Plan, type RecordValue } from './model.js';
import type { RemiData } from './remi-model.js';
import { PROJECT_INDEX, PROJECT_STORES } from './project-documents.js';
import type { PlanRepository, ProjectStamp } from './repository.js';

/**
 * Projects: whole Cyanview setups that are switched between. A project holds the Devices list with its addresses, the
 * cameras, the REMI Matrix, Defaults, the Master RCP, the devices that aren't here yet and which cameras are ticked
 * for control. Saved devices and the lists a controller gave are shared by every project, and so is the Button Matrix.
 *
 * The open project is the saved plan itself, exactly as before projects existed, so every edit is saved into the open
 * project as it is made. The others are kept compressed. Opening one stores the open project and puts the other in
 * its place. Nothing is sent to any controller by that: each controller of the opened project is marked, and the page
 * compares what the project says with what the controller holds the first time it reads it (ui-projects.js).
 */
export type ProjectEntry = { id: string; name: string; store: string | null; modified: string; devices: number; cameras: number; master: string };
export type ProjectSummary = { id: string; name: string; modified: string; devices: number; cameras: number; master: string; current: boolean };
export type ProjectList = { current: string; load: number; projects: ProjectSummary[] };
type Selection = { enabled: Record<string, boolean>; singleSwitch: Record<string, boolean> };
type Snapshot = { plan: Plan; remi: RemiData; selection: Selection };
type Removed = { entry: ProjectEntry; snapshot: Snapshot; wasOpen: boolean; cleared: boolean; replacement?: string };
type Mode = 'real' | 'simulated';
export type ProjectKind = 'empty' | 'devices' | 'copy';

export const projectCapacity = 48, projectNameLimit = 80;
/** A store document may hold 262,144 characters. This leaves room for its keys and brackets. */
const STORE_BUDGET = 250_000;
const FIRST_PROJECT = 'project-1';
const emptyRemi = (): RemiData => ({ links: [], refreshes: [], creates: [] });
const emptySelection = (): Selection => ({ enabled: {}, singleSwitch: {} });
const newId = () => 'p-' + randomUUID().replace(/-/g, '').slice(0, 12);

export function packProject(snapshot: Snapshot): string {
  return gzipSync(Buffer.from(JSON.stringify(snapshot), 'utf8'), { level: 9 }).toString('base64');
}
export function unpackProject(text: unknown): Snapshot {
  if (typeof text !== 'string' || !text) throw new Error('This project could not be read');
  let value: RecordValue;
  try { value = object(JSON.parse(gunzipSync(Buffer.from(text, 'base64'), { maxOutputLength: 8_000_000 }).toString('utf8'))); }
  catch { throw new Error('This project could not be read'); }
  const remi = object(value.remi), selection = object(value.selection);
  return {
    plan: validatePlan(value.plan),
    remi: { links: Array.isArray(remi.links) ? remi.links : [], refreshes: Array.isArray(remi.refreshes) ? remi.refreshes : [], creates: Array.isArray(remi.creates) ? remi.creates : [] } as RemiData,
    selection: { enabled: { ...object(selection.enabled) }, singleSwitch: { ...object(selection.singleSwitch) } },
  };
}
export function cleanProjectName(value: unknown): string {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!name) throw new Error('Give the project a name');
  if (name.length > projectNameLimit) throw new Error('A project name can be ' + projectNameLimit + ' characters at most');
  return name;
}
/** A name no project has yet: the one asked for, or that name with the next free number after it. */
export function freeProjectName(wanted: string, taken: readonly string[]): string {
  const used = new Set(taken.map(name => name.toLocaleLowerCase()));
  if (!used.has(wanted.toLocaleLowerCase())) return wanted;
  const stem = wanted.replace(/ \d+$/, '').slice(0, projectNameLimit - 5);
  for (let number = 2; ; number++) if (!used.has((stem + ' ' + number).toLocaleLowerCase())) return stem + ' ' + number;
}
/** The page's own state for a project that starts with no cameras: columns, widths and Send mode stay, what belonged to the cameras goes. */
function freshUiState(uiState: RecordValue | null): RecordValue | null {
  if (!uiState) return null;
  const copy = json(uiState) as RecordValue, data = object(copy.privateContent);
  delete data.remiDrafts; delete data.deviceOrder; delete data.openControllers;
  if (data.remiView && typeof data.remiView === 'object') for (const key of ['unassigned', 'cleared', 'ignored', 'notOurs']) delete data.remiView[key];
  return copy;
}
/** A plan with every controller marked to be compared with the project the first time it is read. */
function marked(plan: Plan): Plan {
  return { ...plan, devices: plan.devices.map(device => ({ ...device, online: null, projectOpened: true })) };
}
/** What a project keeps of a plan. Saved devices and panel presets belong to every project, so they stay with the plan that is open. */
function projectPlan(plan: Plan): Plan {
  const { savedDevices, panelPresets, ...kept } = plan;
  return { ...kept, devices: plan.devices.map(({ modelCatalog, models, lensOptions, snapshot, ...device }) => device) };
}
export function startingPlan(from: Plan, kind: ProjectKind): Plan {
  const shared = { ...(from.cameraLogins ? { cameraLogins: from.cameraLogins } : {}), ...(from.defaults ? { defaults: from.defaults } : {}) };
  if (kind === 'copy') return projectPlan(from);
  if (kind === 'devices') return {
    ...emptyPlan(), ...shared, uiState: freshUiState(from.uiState), devices: projectPlan(from).devices,
    // Each controller's addresses are settings of the controller, which the new project starts from too.
    lans: from.lans.filter(row => !row.pending && !(Array.isArray(row.dirty) && row.dirty.length)),
    ...(from.master ? { master: from.master } : {}), ...(from.blankDevices ? { blankDevices: from.blankDevices } : {}), ...(from.aliases ? { aliases: from.aliases } : {}),
  };
  return { ...emptyPlan(), ...shared, uiState: freshUiState(from.uiState) };
}

export class Projects {
  private documents: ReturnType<typeof createModuleDocumentClient>;
  /** What Delete project and Clear project took away, kept while this worker runs so Undo can put it back. */
  private removed = new Map<string, Removed>();
  private tail: Promise<unknown> = Promise.resolve();
  constructor(services: ModuleHostServices, private repository: PlanRepository, private sample: boolean,
    /** Called before a project is put in place, to let anything still being saved finish. */
    private settle: (signal: AbortSignal) => Promise<void> = async () => {}) {
    this.documents = createModuleDocumentClient(services);
  }
  private get mode(): Mode { return this.sample ? 'simulated' : 'real'; }
  private get selectionDocument() { return this.sample ? 'sample-camera-control' : 'camera-control'; }

  private async index(signal: AbortSignal) {
    const document = await this.documents.read(PROJECT_INDEX, signal), value = object(document.value);
    const entries = (Array.isArray(value[this.mode]) ? value[this.mode] as unknown[] : []).flatMap((item): ProjectEntry[] => {
      const row = object(item);
      if (typeof row.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(row.id) || typeof row.name !== 'string' || !row.name) return [];
      return [{ id: row.id, name: row.name.slice(0, projectNameLimit), store: (PROJECT_STORES as readonly string[]).includes(row.store) ? row.store : null,
        modified: typeof row.modified === 'string' ? row.modified : '', devices: Number(row.devices) || 0, cameras: Number(row.cameras) || 0, master: typeof row.master === 'string' ? row.master.slice(0, 160) : '' }];
    }).slice(0, projectCapacity);
    return { document, value, entries };
  }
  private async writeIndex(index: Awaited<ReturnType<Projects['index']>>, entries: ProjectEntry[], signal: AbortSignal) {
    index.document = await this.documents.write(index.document, json({ formatVersion: 1, real: [], simulated: [], ...index.value, [this.mode]: entries }) as ModuleJsonValue, signal);
    index.entries = entries;
  }
  /** The list as it stands, with the open project in it even before anything about projects was ever saved. */
  private async state(signal: AbortSignal) {
    const index = await this.index(signal), live = await this.repository.read(signal);
    // The plan as it was before projects is the first project, and stays it until another is opened.
    let entries = index.entries, current = live.project ? entries.find(entry => entry.id === live.project!.id) : entries.find(entry => entry.id === FIRST_PROJECT && !entry.store);
    if (!current) {
      // A plan whose project is missing from the list (its list was lost, or Hubble's Undo brought back an older
      // plan) is listed again under a name of its own.
      const id = live.project?.id ?? (entries.some(entry => entry.id === FIRST_PROJECT) ? newId() : FIRST_PROJECT);
      current = { id, name: freeProjectName('Project 1', entries.map(entry => entry.name)), store: null, modified: '', devices: 0, cameras: 0, master: '' };
      entries = [...entries, current];
    }
    Object.assign(current, counts(live.plan));
    return { index, entries, live, current, load: live.project?.load ?? 0 };
  }
  private summary(state: { entries: ProjectEntry[]; current: ProjectEntry; load: number }): ProjectList {
    return { current: state.current.id, load: state.load, projects: state.entries.map(({ store, ...entry }) => ({ ...entry, current: entry.id === state.current.id })) };
  }
  async list(signal: AbortSignal): Promise<ProjectList> { return this.summary(await this.state(signal)); }

  private async liveSnapshot(plan: Plan, signal: AbortSignal): Promise<Snapshot> {
    const remi = (await this.repository.readRemi(signal)).data, selection = object((await this.documents.read(this.selectionDocument, signal)).value);
    return { plan: projectPlan(plan), remi, selection: { enabled: { ...object(selection.enabled) }, singleSwitch: { ...object(selection.singleSwitch) } } };
  }
  private async stored(entry: ProjectEntry, signal: AbortSignal): Promise<Snapshot> {
    if (!entry.store) throw new Error('This project could not be read');
    return unpackProject(object((await this.documents.read(entry.store, signal)).value)[entry.id]);
  }
  /** Keeps a project that isn't open, in the first store with room for it. */
  private async store(entry: ProjectEntry, snapshot: Snapshot, signal: AbortSignal) {
    const text = packProject(snapshot);
    if (text.length > STORE_BUDGET - 200) throw new Error('This project is too large to keep beside another one');
    const stores = await Promise.all(PROJECT_STORES.map(id => this.documents.read(id, signal)));
    // Its old copy goes first, so a project that grew can move to a store with more room.
    for (const [at, document] of stores.entries()) if (entry.id in object(document.value)) {
      const { [entry.id]: _old, ...rest } = object(document.value);
      stores[at] = await this.documents.write(document, json(rest) as ModuleJsonValue, signal);
    }
    for (const document of stores) {
      const value = object(document.value);
      if (JSON.stringify(value).length + text.length + entry.id.length + 8 > STORE_BUDGET) continue;
      await this.documents.write(document, json({ ...value, [entry.id]: text }) as ModuleJsonValue, signal);
      entry.store = document.id;
      Object.assign(entry, counts(snapshot.plan));
      return;
    }
    throw new Error('There is no room for another project. Delete one you no longer need.');
  }
  private async unstore(entry: ProjectEntry, signal: AbortSignal) {
    for (const id of PROJECT_STORES) {
      const document = await this.documents.read(id, signal), value = object(document.value);
      if (!(entry.id in value)) continue;
      const { [entry.id]: _old, ...rest } = value;
      await this.documents.write(document, json(rest) as ModuleJsonValue, signal);
    }
    entry.store = null;
  }
  /** Puts a project in place of the saved plan. The plan's main document is written last, and names the project. */
  private async place(snapshot: Snapshot, stamp: ProjectStamp, { savedDevices, panelPresets }: Pick<Plan, 'savedDevices' | 'panelPresets'>, signal: AbortSignal) {
    await this.repository.replaceRemi(snapshot.remi, signal);
    const selection = await this.documents.read(this.selectionDocument, signal);
    await this.documents.write(selection, json(snapshot.selection) as ModuleJsonValue, signal);
    return this.repository.replace(validatePlan({ ...marked(snapshot.plan), ...(savedDevices ? { savedDevices } : {}), ...(panelPresets ? { panelPresets } : {}) }), stamp, signal);
  }
  private queued<T>(work: () => Promise<T>): Promise<T> {
    const task = this.tail.catch(() => undefined).then(work);
    this.tail = task; return task;
  }

  /**
   * One project command from the page. `placed` says the saved plan was replaced whole, so the worker follows the new
   * plan and every open copy of the page reads it again.
   */
  run(input: RecordValue, signal: AbortSignal): Promise<{ list: ProjectList; placed: boolean; removedDeviceIds: string[]; undo?: string }> {
    return this.queued(async () => {
      const operation = String(input.op ?? 'list');
      if (operation === 'list') return { list: await this.list(signal), placed: false, removedDeviceIds: [] };
      await this.settle(signal);
      const state = await this.state(signal), { index, live, current } = state;
      let entries = state.entries, load = state.load, placed = false, undo: string | undefined;
      const before = live.plan.devices.map(device => String(device.id));
      const names = (except?: string) => entries.filter(entry => entry.id !== except).map(entry => entry.name);
      const find = (id: unknown) => { const entry = entries.find(item => item.id === id); if (!entry) throw new Error('That project is no longer in the list'); return entry; };
      const unique = (name: string, except?: string) => { if (names(except).some(other => other.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error('There is already a project called ' + name); return name; };
      const now = () => new Date().toISOString();
      let openId = current.id;
      // The open project is stored, then `entry` takes its place.
      const open = async (entry: ProjectEntry, snapshot: Snapshot, keepOpen = true) => {
        if (keepOpen) { await this.store(current, await this.liveSnapshot(live.plan, signal), signal); current.modified = now(); }
        load += 1;
        await this.place(snapshot, { id: entry.id, load }, live.plan, signal);
        // The copy it was opened from stays in its store until the project is next stored. Hubble's own Undo can put
        // an older plan back, and whatever project that plan belongs to, every other project is still there to open.
        openId = entry.id; placed = true;
      };
      switch (operation) {
        case 'rename': { const entry = find(input.id); entry.name = unique(cleanProjectName(input.name), entry.id); entry.modified = now(); break; }
        case 'open': {
          const entry = find(input.id);
          if (entry.id === current.id) break;
          await open(entry, await this.stored(entry, signal));
          break;
        }
        case 'new': {
          if (entries.length >= projectCapacity) throw new Error('That is as many projects as can be kept. Delete one you no longer need.');
          const kind = (['empty', 'devices', 'copy'] as const).find(item => item === input.kind) ?? 'empty';
          const name = input.name === undefined || String(input.name).trim() === '' ? freeProjectName('Project ' + (entries.length + 1), names()) : unique(cleanProjectName(input.name));
          const entry: ProjectEntry = { id: newId(), name, store: null, modified: now(), devices: 0, cameras: 0, master: '' };
          const snapshot: Snapshot = kind === 'copy' ? await this.liveSnapshot(live.plan, signal)
            : { plan: startingPlan(live.plan, kind), remi: emptyRemi(), selection: kind === 'devices' ? { enabled: {}, singleSwitch: (await this.liveSnapshot(live.plan, signal)).selection.singleSwitch } : emptySelection() };
          entries = [...entries, entry];
          await open(entry, snapshot);
          break;
        }
        case 'duplicate': {
          if (entries.length >= projectCapacity) throw new Error('That is as many projects as can be kept. Delete one you no longer need.');
          const from = find(input.id);
          const entry: ProjectEntry = { id: newId(), name: freeProjectName(from.name + ' copy', names()), store: null, modified: now(), devices: from.devices, cameras: from.cameras, master: from.master };
          await this.store(entry, from.id === current.id ? await this.liveSnapshot(live.plan, signal) : await this.stored(from, signal), signal);
          entries = [...entries.slice(0, entries.indexOf(from) + 1), entry, ...entries.slice(entries.indexOf(from) + 1)];
          break;
        }
        case 'clear': {
          // Only the open project is cleared: its devices, cameras, REMI and Master RCP go, and Defaults stay.
          const snapshot = await this.liveSnapshot(live.plan, signal);
          undo = randomUUID();
          this.remember(undo, { entry: { ...current }, snapshot, wasOpen: true, cleared: true });
          await open(current, { plan: startingPlan(live.plan, 'empty'), remi: emptyRemi(), selection: emptySelection() }, false);
          current.modified = now();
          break;
        }
        case 'delete': {
          const entry = find(input.id), wasOpen = entry.id === current.id;
          const snapshot = wasOpen ? await this.liveSnapshot(live.plan, signal) : await this.stored(entry, signal);
          undo = randomUUID();
          let replacement: string | undefined;
          if (wasOpen) {
            // Another project takes its place: the next one in the list, or a new empty one when it was the only project.
            const at = entries.indexOf(entry), next = entries[at + 1] ?? entries[at - 1];
            if (next) await open(next, await this.stored(next, signal), false);
            else {
              const fresh: ProjectEntry = { id: newId(), name: 'Project 1', store: null, modified: now(), devices: 0, cameras: 0, master: '' };
              entries = [...entries, fresh]; replacement = fresh.id;
              await open(fresh, { plan: startingPlan(live.plan, 'empty'), remi: emptyRemi(), selection: emptySelection() }, false);
            }
          }
          await this.unstore(entry, signal);
          entries = entries.filter(item => item !== entry);
          this.remember(undo, { entry: { ...entry, store: null }, snapshot, wasOpen, cleared: false, ...(replacement ? { replacement } : {}) });
          break;
        }
        case 'undo': {
          const kept = this.removed.get(String(input.token ?? ''));
          if (!kept) throw new Error('That can no longer be undone');
          this.removed.delete(String(input.token));
          if (kept.cleared) {
            // Whatever was made in the cleared project since is replaced by what it held.
            if (current.id !== kept.entry.id) throw new Error('Open ' + kept.entry.name + ' to undo clearing it');
            await open(current, kept.snapshot, false);
            break;
          }
          if (entries.length >= projectCapacity) throw new Error('That is as many projects as can be kept. Delete one you no longer need.');
          // The empty project that stood in for the only one goes again, unless something has been put in it since.
          const stand = kept.wasOpen && kept.replacement && current.id === kept.replacement && !live.plan.devices.length && !countCameras(live.plan) && !live.plan.blankDevices?.length ? current : null;
          const entry: ProjectEntry = { ...kept.entry, name: freeProjectName(kept.entry.name, names(stand?.id)), store: null };
          entries = [...entries, entry];
          if (kept.wasOpen) {
            await open(entry, kept.snapshot, !stand);
            if (stand) entries = entries.filter(item => item !== stand);
          } else await this.store(entry, kept.snapshot, signal);
          break;
        }
        default: throw new Error('Unknown project command');
      }
      await this.writeIndex(index, entries, signal);
      const after = placed ? (await this.repository.read(signal)).plan.devices.map(device => String(device.id)) : before;
      const list = await this.list(signal);
      if (list.current !== openId) throw new Error('The project could not be opened');
      return { list, placed, removedDeviceIds: before.filter(id => !after.includes(id)), ...(undo ? { undo } : {}) };
    });
  }
  private remember(token: string, value: Removed) {
    this.removed.set(token, value);
    // Undo is offered for a few seconds, so a handful is plenty.
    while (this.removed.size > 4) this.removed.delete(this.removed.keys().next().value!);
  }
}
/** What the Projects list says about a project: how many devices and cameras, and its Master RCP by name. */
function counts(plan: Plan) {
  const id = plan.master?.id ? plan.aliases?.[plan.master.id] ?? plan.master.id : '';
  const master = id ? plan.devices.find(device => device.id === id) ?? plan.blankDevices?.find(blank => blank.id === id) : undefined;
  return { devices: plan.devices.length + (plan.blankDevices?.length ?? 0), cameras: countCameras(plan), master: master ? String(master.name || (master as RecordValue).serial || '') : '' };
}
/** Cameras a project holds: those on a controller that aren't copies REMI made, and those still waiting for one. */
export function countCameras(plan: Plan): number {
  const waiting = object(object(object(plan.uiState).privateContent).remiView).unassigned;
  return plan.cameras.filter(row => !row.remi && !row.foreign && !row.leftBehind && !/^cyan\s*-\s*imported$/i.test(String(row.modelLabel ?? row.model ?? '').trim())).length + (Array.isArray(waiting) ? waiting.length : 0);
}
