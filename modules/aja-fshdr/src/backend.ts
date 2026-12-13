import { setTimeout as delay } from 'node:timers/promises';
import { createModuleDocumentClient, ModuleDocumentConflictError, ModuleDocumentValueSchema, ModuleTableRowsSchema, hostSupports, moduleMatrixColumnActionId, type ModuleContext, type ModuleFeedbackSubscription, type ModuleInstance, type ModuleJsonValue } from '@hubble/module-sdk';
import { Device, PREREQUISITE, object, parameterId, type Choice, type Limits, type WriteResult } from './device.js';
import { ACTION, MATCHES, PROCESSOR, TARGET_CHOICES, TARGETS, TRANSFORM, createActions, readCommand, type Command } from './actions.js';
import { catalog, plannedReading } from './catalog.js';
import { simulatedTransport } from './simulated.js';
import { packNumbers } from './wire.js';
import { clearedName, restoredName } from './rows.js';
import { applyMutation, blankName, channelRowId, clearedField, clone, defaultDocument, fieldById, fields, isSimulated, maxUnits, modeLabel, movedUnits, newUnit, parseRowId, plannedChannels, plannedMode, same, unitName, validHost, validateDocument, valueOf, watchedFieldIds, windowParts, type FsDocument, type Mutation, type Unit } from './model.js';

export const PLAN = 'fshdr-plan', LEGACY_SETUP = 'setup', SIMULATED = 'fshdr-sim';
/**
 * `unset` has no address yet, and `duplicate` shares one with an earlier row. `disabled` means the connection is switched off in Hubble.
 * A unit that isn't live is `planned`: its rows come from the mode chosen in Setup and its choices from the bundled firmware list.
 * A `simulated` unit is a built-in stand-in; `changes` is every setting written to it, as sheet values by row, so they can become presets.
 */
export interface UnitObservation { state: 'unset' | 'duplicate' | 'disabled' | 'connecting' | 'live' | 'offline'; host: string; error: string | null; mode: string; channels: number[]; remote: boolean; name: string; modeValue?: string; planned?: boolean; simulated?: boolean; changes?: Record<string, Record<string, string>> }
/** One sheet row: a unit, or one of its channels. `choices` points into the shared `choiceSets` list. A `planned` row has no values yet. */
export interface RowObservation { values: Record<string, string>; locked: Record<string, string>; choices: Record<string, number>; limits: Record<string, Limits>; errors: Record<string, string>; sending: string[]; queued: string[]; signal?: string; planned?: boolean }
/** What has been written to each simulated unit, by the unit's own setting IDs. Saved so a simulated unit keeps its settings over a restart. */
interface SimulatedDocument { version: 1; units: Record<string, Record<string, string>> }
const emptySimulated = (): SimulatedDocument => ({ version: 1, units: {} });
const validSimulated = (value: unknown): SimulatedDocument => object(value) && value.version === 1 && object(value.units) && Object.values(value.units).every(changes => object(changes) && Object.values(changes).every(item => typeof item === 'string')) ? clone(value) as unknown as SimulatedDocument : emptySimulated();
const simulatedKey = (unit: Unit) => 'simulated:' + unit.id + ':' + plannedMode(unit);
export interface Observed { units: Record<string, UnitObservation>; rows: Record<string, RowObservation>; choiceSets: Choice[][]; sequence?: number }
/** Which settings a row has, how each is held back, and the choices and limits each offers. */
export type RowShape = Pick<RowObservation, 'locked' | 'choices' | 'limits'>;
/** One cell's lock, choices and limits. `choices` points into `choiceSets`. */
export interface CellShape { locked?: string; choices?: number; limits?: Limits }
/**
 * A row as the page receives it. `columns` points into the shared column lists. `values` packs, in that list's order, one number
 * per setting: 0 for no value, otherwise its place in `strings` plus one. `shapes[shape]` packs each setting's place in `cells`.
 * A row with no values, and empty errors, sends and queues, leave those out.
 */
export type WireRow = Omit<RowObservation, keyof RowShape | 'values' | 'errors' | 'sending' | 'queued'> & { columns: number; values?: string; shape: number } & Partial<Pick<RowObservation, 'errors' | 'sending' | 'queued'>>;
/**
 * What the page receives. Hubble refuses state over 256K characters, and the worker stops when it is refused. So each setting
 * name, each distinct value and each distinct cell lock, choice list and limit is sent once, and a row is two short texts of
 * numbers (see `packNumbers`). Forty units with every column shown fit in about half the limit.
 */
export interface WireObserved { units: Record<string, UnitObservation>; rows: Record<string, WireRow>; choiceSets: Choice[][]; columns: string[][]; strings: string[]; cells: CellShape[]; shapes: string[]; sequence?: number; tooLarge?: true }
/** Settings in sheet order, so every row with the same settings shares one column list. */
const fieldOrder = new Map(fields.map((field, index) => [field.id, index]));
const bySheetOrder = (a: string, b: string) => (fieldOrder.get(a) ?? Infinity) - (fieldOrder.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0);
export function toWire(observed: Observed): WireObserved {
  const columns: string[][] = [], strings: string[] = [], cells: CellShape[] = [{}], shapes: string[] = [], rows: Record<string, WireRow> = {};
  const columnIndex = new Map<string, number>(), stringIndex = new Map<string, number>(), cellIndex = new Map<string, number>([['\u0001\u0001', 0]]), shapeIndex = new Map<string, number>();
  const intern = <T>(list: T[], index: Map<string, number>, signature: string, item: () => T): number => {
    let at = index.get(signature);
    if (at === undefined) { at = list.push(item()) - 1; index.set(signature, at); }
    return at;
  };
  // Built for every cell of every row at each publish, so it is plain text rather than JSON.
  const limitsKey = (l: Limits) => [l.precision, l.min, l.max, l.step, l.units, l.minLength, l.maxLength].join('\u0002');
  for (const [rowId, { values, locked, choices, limits, errors, sending, queued, ...rest }] of Object.entries(observed.rows)) {
    const ids = [...new Set([...Object.keys(values), ...Object.keys(locked), ...Object.keys(choices), ...Object.keys(limits)])].sort(bySheetOrder);
    const shape = packNumbers(ids.map(id => {
      const lock = Object.hasOwn(locked, id) ? locked[id] : undefined, choice = Object.hasOwn(choices, id) ? choices[id] : undefined, limit = Object.hasOwn(limits, id) ? limits[id] : undefined;
      const signature = (lock === undefined ? '' : '=' + lock) + '\u0001' + (choice ?? '') + '\u0001' + (limit ? limitsKey(limit) : '');
      return intern(cells, cellIndex, signature, () => ({ ...(lock !== undefined ? { locked: lock } : {}), ...(choice !== undefined ? { choices: choice } : {}), ...(limit ? { limits: limit } : {}) }));
    }));
    const packed = packNumbers(ids.map(id => Object.hasOwn(values, id) ? intern(strings, stringIndex, values[id]!, () => values[id]!) + 1 : 0));
    const row: WireRow = { ...rest, columns: intern(columns, columnIndex, ids.join('\n'), () => ids), shape: intern(shapes, shapeIndex, shape, () => shape) };
    if (packed) row.values = packed;
    if (Object.keys(errors).length) row.errors = errors;
    if (sending.length) row.sending = sending;
    if (queued.length) row.queued = queued;
    rows[rowId] = row;
  }
  return { units: observed.units, rows, choiceSets: observed.choiceSets, columns, strings, cells, shapes };
}
/** Hubble's limit on a module's state and on a page reply, in characters of JSON. */
export const STATE_LIMIT = 262_144;
/**
 * `extra` and the rows as the page receives them, or, if that would go past Hubble's limit, without the rows and marked
 * `tooLarge`: a refused publish stops the worker, so the page is told instead.
 */
export function withinLimit(observed: Observed, extra: Record<string, unknown>, limit = STATE_LIMIT): Record<string, unknown> {
  const full = { ...extra, ...toWire(observed) };
  if (JSON.stringify(full).length <= limit) return full;
  return { ...extra, ...toWire({ ...observed, rows: {} }), tooLarge: true };
}
interface Running { device: Device; address: string; controller: AbortController; task?: Promise<void> }
interface Transient { errors: Record<string, string>; sending: string[]; queued: string[] }

export const unitAddress = (host: string): string | null => { try { return host && validHost(host) ? new URL('http://' + host).origin : null; } catch { return null; } };

export function createBackend(context: ModuleContext): ModuleInstance {
  if (!context.services) throw Error('FS-HDR requires Hubble portable documents.');
  const documents = createModuleDocumentClient(context.services), lifetime = new AbortController();
  const canConnect = context.connectionEnabled !== false;
  const devices = new Map<string, Running>(), transient = new Map<string, Transient>();
  /**
   * Per row, the settings a send command has taken and not finished with, counted per send (two windows can each send one):
   * from the moment the command arrives, before the worker has read the plan or published that it is queued (decision 39).
   */
  const taken = new Map<string, Map<string, number>>();
  const take = (rowId: string, fieldIds: readonly string[], by: 1 | -1) => {
    const row = taken.get(rowId) ?? new Map<string, number>();
    for (const fieldId of fieldIds) { const count = (row.get(fieldId) ?? 0) + by; if (count > 0) row.set(fieldId, count); else row.delete(fieldId); }
    if (row.size) taken.set(rowId, row); else taken.delete(rowId);
  };
  let plan: FsDocument = defaultDocument(), latestRevision: string | null = null, sequence = 0, started = false;
  let observed: Observed = { units: {}, rows: {}, choiceSets: [] };
  let subscriptions: readonly ModuleFeedbackSubscription[] = [], subscriptionSignal: AbortSignal | undefined, lastOnline: boolean | undefined;
  const waiters = new Set<() => void>();
  let carried: Unit[] = [];
  let simulated = emptySimulated(), simulatedDirty = false, liveSaved = 0;
  const withCarried = (doc: FsDocument): FsDocument => carried.length && !doc.adopted && !doc.units.length ? { ...doc, units: clone(carried), adopted: true } : doc;
  const transientFor = (rowId: string) => { let entry = transient.get(rowId); if (!entry) transient.set(rowId, entry = { errors: {}, sending: [], queued: [] }); return entry; };
  const hostOf = (unit: Unit) => unit.values['unit-host'] ?? '';

  /** Settings written to a simulated unit, as the sheet shows them, by row. Turning Simulated off stages them as presets for the real unit. */
  function simulatedChanges(unit: Unit, device: Device): Record<string, Record<string, string>> {
    const out: Record<string, Record<string, string>> = {}, { logical } = catalog();
    const put = (rowId: string, fieldId: string, value: string) => { if (value) (out[rowId] ??= {})[fieldId] = value; };
    for (const id of Object.keys(simulated.units[unit.id] ?? {})) {
      if (id === 'eParamID_SystemName') { put(unit.id, 'SystemName', device.read(id).value); continue; }
      const label = /^eParamID_Vid([0-4])_ChannelName$/.exec(id);
      if (label) { const n = Number(label[1]); if (device.channels.includes(n)) put(unit.id, 'ChannelName' + (n === 0 ? 1 : n), device.read(id).value); continue; }
      const setting = logical.get(id) ?? id, match = /^eParamID_Vid([0-4])(.+)$/.exec(setting);
      if (match) { const n = Number(match[1]), fieldId = 'Vid#' + match[2]; if (fieldById.has(fieldId) && device.channels.includes(n)) put(channelRowId(unit.id, n), fieldId, device.read(setting).value); continue; }
      const fieldId = setting.replace(/^eParamID_/, '');
      if (fieldById.get(fieldId)?.scope === 'unit') put(unit.id, fieldId, device.read(setting).value);
    }
    return out;
  }
  /** A staged value for the setting a mapped one depends on, so a preset's choices follow, say, a preset frame rate. */
  const stagedParameter = (unit: Unit) => (paramId: string): string | undefined => {
    const match = /^eParamID_Vid([0-4])(.+)$/.exec(paramId);
    if (match) { const fieldId = 'Vid#' + match[2]; return fieldById.has(fieldId) ? unit.channels?.[match[1]!]?.[fieldId] || undefined : undefined; }
    const fieldId = paramId.replace(/^eParamID_/, '');
    return fieldById.get(fieldId)?.scope === 'unit' ? unit.values[fieldId] || undefined : undefined;
  };
  /**
   * Each unit's rows are built again only when something they show has changed: the unit's values or connection, its line in
   * the plan, which settings are shown, or a send in progress. Sending to forty units otherwise rebuilt every row of every unit
   * several times for each setting sent. Choice lists keep their number for the life of the worker, so kept rows stay right.
   */
  const choiceSets: Choice[][] = [], choiceSetIndex = new Map<string, number>(), choiceSignatures = new WeakMap<Choice[], string>();
  const choiceIndex = (choices: Choice[]) => {
    let signature = choiceSignatures.get(choices);
    if (signature === undefined) choiceSignatures.set(choices, signature = JSON.stringify(choices));
    let index = choiceSetIndex.get(signature);
    if (index === undefined) { index = choiceSets.push(choices) - 1; choiceSetIndex.set(signature, index); }
    return index;
  };
  const unitCache = new Map<string, { key: string; unit: UnitObservation; rows: [string, RowObservation][] }>();
  function observe(): Observed {
    const watched = watchedFieldIds(plan), watchedKey = watched.unit.join(',') + '|' + watched.channel.join(',');
    const units: Observed['units'] = {}, rows: Observed['rows'] = {}, seenAddresses = new Set<string>(), heldByUnit = new Map<string, string>();
    for (const [rowId, held] of transient) { const { unitId } = parseRowId(rowId); heldByUnit.set(unitId, (heldByUnit.get(unitId) ?? '') + rowId + JSON.stringify(held)); }
    // A unit that isn't live: no values yet, but every setting it will have, with the choices and ranges it will offer.
    const plannedRow = (unit: Unit, rowId: string, fieldIds: string[], channel: number | null): RowObservation => {
      const row: RowObservation = { values: {}, locked: {}, choices: {}, limits: {}, errors: { ...transient.get(rowId)?.errors }, sending: [], queued: [], planned: true };
      const mode = plannedMode(unit), staged = stagedParameter(unit);
      for (const fieldId of fieldIds) {
        const id = parameterId(fieldId, channel, mode), reading = id ? plannedReading(id, staged) : null;
        if (!id) { row.locked[fieldId] = 'Not available in this operating mode.'; continue; }
        if (!reading) { row.locked[fieldId] = 'This FS-HDR firmware list doesn’t have this setting.'; continue; }
        if (reading.readOnly) row.locked[fieldId] = 'The unit reports this value. It can’t be set.';
        if (reading.limits) row.limits[fieldId] = reading.limits;
        if (reading.choices) row.choices[fieldId] = choiceIndex(reading.choices);
      }
      return row;
    };
    const rowFor = (rowId: string, device: Device | undefined, fieldIds: string[], channel: number | null): RowObservation => {
      const held = transient.get(rowId), row: RowObservation = { values: {}, locked: {}, choices: {}, limits: {}, errors: { ...held?.errors }, sending: [...held?.sending ?? []], queued: [...held?.queued ?? []] };
      if (!device || device.connection !== 'live') return row;
      for (const fieldId of fieldIds) {
        const id = parameterId(fieldId, channel, device.mode);
        if (!id) { row.locked[fieldId] = 'Not available in this operating mode.'; continue; }
        const reading = device.read(id);
        row.values[fieldId] = reading.value;
        if (reading.locked) row.locked[fieldId] = reading.locked;
        if (reading.limits) row.limits[fieldId] = reading.limits;
        if (reading.choices) row.choices[fieldId] = choiceIndex(reading.choices);
      }
      if (channel !== null) row.signal = device.label('eParamID_Vid' + channel + 'DetectedInputFormat');
      return row;
    };
    for (const unit of plan.units) {
      const host = hostOf(unit), simulatedUnit = isSimulated(unit), address = simulatedUnit ? null : unitAddress(host), running = devices.get(unit.id);
      const device = running && running.address === (simulatedUnit ? simulatedKey(unit) : address) ? running.device : undefined;
      const duplicate = !!address && seenAddresses.has(address);
      if (address) seenAddresses.add(address);
      const live = device?.connection === 'live';
      const state = simulatedUnit ? (!canConnect ? 'disabled' : device?.connection ?? 'connecting') : !address ? 'unset' : duplicate ? 'duplicate' : !canConnect ? 'disabled' : device?.connection ?? 'connecting';
      const key = [device?.version ?? -1, state, JSON.stringify(unit), watchedKey, heldByUnit.get(unit.id) ?? '', simulatedUnit ? JSON.stringify(simulated.units[unit.id] ?? null) : ''].join('\u0001');
      let kept = unitCache.get(unit.id);
      if (kept?.key !== key) {
        const seen: UnitObservation = {
          state, host, error: device?.error ?? null, mode: live ? device!.modeLabel : modeLabel(plannedMode(unit)), channels: live ? device!.channels : plannedChannels(unit),
          remote: live ? device!.remoteAllowed : false, name: live ? device!.name : '', ...(live ? { modeValue: device!.mode } : { planned: true }),
          ...(simulatedUnit ? { simulated: true } : {}), ...(simulatedUnit && live ? { changes: simulatedChanges(unit, device!) } : {}),
        };
        const built: [string, RowObservation][] = [[unit.id, live ? rowFor(unit.id, device, watched.unit, null) : plannedRow(unit, unit.id, watched.unit, null)]];
        for (const channel of seen.channels) { const rowId = channelRowId(unit.id, channel); built.push([rowId, live ? rowFor(rowId, device, watched.channel, channel) : plannedRow(unit, rowId, watched.channel, channel)]); }
        unitCache.set(unit.id, kept = { key, unit: seen, rows: built });
      }
      units[unit.id] = kept.unit;
      for (const [rowId, row] of kept.rows) rows[rowId] = row;
    }
    for (const unitId of unitCache.keys()) if (!units[unitId]) unitCache.delete(unitId);
    return { units, rows, choiceSets };
  }
  /** One or two units by name, more by count, short enough for a lane's header and footer. */
  const named = (units: Unit[]): string => {
    const short = (unit: Unit) => { const name = unitName(unit, plan.units); return name.length > 28 ? name.slice(0, 27) + '…' : name; };
    return units.length === 1 ? short(units[0]!) : units.length === 2 ? short(units[0]!) + ' and ' + short(units[1]!) : units.length + ' FS-HDRs';
  };
  const laneState = hostSupports(context, 'module-matrix-summary-v1'), cellStates = hostSupports(context, 'module-matrix-cell-states-v1');
  function publishFeedback() {
    if (lifetime.signal.aborted) return;
    // Buttons only count real units. A simulated one never makes a show look ready.
    const real = plan.units.filter(unit => !isSimulated(unit)), live = real.filter(unit => devices.get(unit.id)?.device.connection === 'live').length, online = real.length > 0 && live === real.length;
    if (lastOnline !== online) { lastOnline = online; context.publishFeedback({ id: 'all-online', state: online ? 'active' : 'unavailable', observedAt: online ? new Date().toISOString() : null }); }
    if (subscriptionSignal?.aborted) return;
    const observedAt = new Date().toISOString();
    // What only this module knows about its lane in Hubble's Button Matrix: which real units cannot be reached. A unit with no
    // address, a duplicate and a simulated one are not offline, and neither is any unit while connections are switched off.
    // A Hubble without these features refuses feedback that carries them, so each is sent only where Hubble has it; on an
    // older Hubble the lane and its rows are as they were before 2.5.0.
    const away = (unit: Unit | undefined): unit is Unit => !!unit && canConnect && devices.get(unit.id)?.device.connection === 'offline';
    const offline = real.filter(away);
    const lane = offline.length ? { attention: offline.length + (offline.length === 1 ? ' unit offline' : ' units offline'), warning: named(offline) + ' offline' } : null;
    for (const request of subscriptions) {
      if (request.id !== MATCHES) continue;
      // The column's own subscription carries the lane's state. It has no row, so it is never active.
      if (laneState && typeof request.fields.actionColumnId === 'string' && request.fields.actionId === moduleMatrixColumnActionId(request.fields.actionColumnId)) {
        context.publishFeedback({ ...request, state: 'unavailable', observedAt: null, appearance: { lane } });
        continue;
      }
      const values = request.fields.values, command = object(values) && values.enabled !== false ? readCommand(values, true) : null;
      const aimed = command ? targets(command.targets) : [];
      const seen = command ? aimed.map(unit => unit ? devices.get(unit.id)?.device.transformValue(command.processor) ?? null : null) : [];
      const available = canConnect && seen.length > 0 && seen.every(value => value !== null);
      // A row aimed at a unit that is offline shows its saved values dimmed: nothing confirms them until the unit is back.
      const missing = cellStates ? aimed.filter(away) : [], stale = missing.length ? { color: null, stale: { reason: named(missing) + (missing.length === 1 ? ' is offline' : ' are offline') } } : null;
      context.publishFeedback({
        ...request, state: !available ? 'unavailable' : seen.every(value => value === command?.transform) ? 'active' : 'inactive', observedAt: available ? observedAt : null,
        ...(stale ? { appearance: { cells: { [TARGETS]: stale, [PROCESSOR]: stale, [TRANSFORM]: stale } } } : {}),
      });
    }
  }
  /** The rows as they are now. Clock-based numbering keeps rising across a worker restart; the page ignores state that arrives late. */
  function observeNow() { observed = observe(); sequence = Math.max(sequence + 1, Date.now()); }
  function publish() {
    if (lifetime.signal.aborted) return;
    observeNow();
    const all = Object.values(observed.units), states = all.filter(unit => !unit.simulated).map(unit => unit.state), live = states.filter(state => state === 'live').length;
    const simulatedLive = all.some(unit => unit.simulated && unit.state === 'live');
    // `windowParts`: each tab, which HubDash's sidebar offers to open in a window of its own (the section's `parts`).
    const extra = { revision: latestRevision, sequence, windowParts: windowParts(plan) };
    context.publishState({
      phase: live > 0 || simulatedLive ? 'ready' : states.includes('connecting') ? 'connecting' : 'unavailable',
      message: live > 0 ? null : simulatedLive ? 'Simulated FS-HDRs only' : plan.units.length ? 'Waiting for FS-HDRs' : 'Add FS-HDRs in Setup',
      observedAt: new Date().toISOString(),
      values: { ...extra, ...(ModuleDocumentValueSchema.parse(fitted(extra)) as Record<string, ModuleJsonValue>) },
    });
    publishFeedback();
    for (const wake of [...waiters]) wake();
  }
  /** The page's state within Hubble's limit, saying so in the log once each time it no longer fits. */
  let tooLarge = false;
  function fitted(extra: Record<string, unknown>): Record<string, unknown> {
    const value = withinLimit(observed, extra);
    if (value.tooLarge && !tooLarge) context.log({ level: 'error', stage: 'fshdr-state', message: 'Too many settings are shown for ' + plan.units.length + ' FS-HDRs for Hubble to pass them to the page. Hide some columns.' });
    tooLarge = value.tooLarge === true;
    return value;
  }
  // A unit can report many values at once, so the page hears about them at most ten times a second.
  let publishTimer: ReturnType<typeof setTimeout> | undefined;
  const publishSoon = () => { publishTimer ??= setTimeout(() => { publishTimer = undefined; publish(); }, 100); };
  const reply = (extra: Record<string, unknown> = {}) => fitted({ ...extra, sequence }) as unknown as ModuleJsonValue;

  /** Keeps one connection per addressed unit and one simulated unit per Simulated row, and drops the ones whose row, address or mode has gone. */
  function planChanged(next: FsDocument) {
    plan = next;
    const wanted = new Map<string, string>(), taken = new Set<string>();
    for (const unit of plan.units) {
      if (isSimulated(unit)) { wanted.set(unit.id, simulatedKey(unit)); continue; }
      const address = unitAddress(hostOf(unit)); if (address && !taken.has(address)) { taken.add(address); wanted.set(unit.id, address); }
    }
    for (const [unitId, running] of devices) if (wanted.get(unitId) !== running.address) { running.controller.abort(); devices.delete(unitId); }
    // A row that stops being simulated starts from the bench values if it is simulated again. The saved copy follows at the next command.
    for (const unitId of Object.keys(simulated.units)) if (!plan.units.some(unit => unit.id === unitId && isSimulated(unit))) { delete simulated.units[unitId]; simulatedDirty = true; }
    for (const [unitId, address] of wanted) {
      if (devices.has(unitId)) continue;
      const unit = plan.units.find(item => item.id === unitId)!;
      // A simulated unit whose name was cleared starts with the name kept beside the blank (decision 39), the one it had, so a
      // restart or a new mode is not taken for a rename.
      const name = blankName(unit) ? unit.cleared?.['unit-name'] ?? '' : unit.values['unit-name'] ?? '';
      const transport = isSimulated(unit) ? simulatedTransport({ name, mode: plannedMode(unit), changes: simulated.units[unitId] ??= {}, onWrite: () => { simulatedDirty = true; } }) : undefined;
      const running: Running = { device: new Device(address, publishSoon, transport), address, controller: new AbortController() };
      devices.set(unitId, running);
      if (canConnect && started) running.task = running.device.run(AbortSignal.any([lifetime.signal, running.controller.signal]));
    }
    const rowIds = new Set(plan.units.flatMap(unit => [unit.id, ...[0, 1, 2, 3, 4].map(channel => channelRowId(unit.id, channel))]));
    for (const [rowId, held] of transient) {
      if (!rowIds.has(rowId)) { transient.delete(rowId); continue; }
      // A failure only means something while that change is still waiting to go.
      for (const fieldId of Object.keys(held.errors)) if (!valueOf(plan, rowId, fieldId)) delete held.errors[fieldId];
    }
  }
  /** Saves what has been written to simulated units. Hubble only lets a module save during a command, so commands call this. */
  // One save at a time: several commands finishing together each tried to save and ran into each other's revision.
  let simulatedSaving: Promise<void> = Promise.resolve();
  const saveSimulated = (signal: AbortSignal): Promise<void> => { const run = simulatedSaving.then(() => saveSimulatedNow(signal)); simulatedSaving = run.catch(() => {}); return run; };
  async function saveSimulatedNow(signal: AbortSignal): Promise<void> {
    if (!simulatedDirty) return;
    const next: SimulatedDocument = { version: 1, units: Object.fromEntries(Object.entries(simulated.units).filter(([, changes]) => Object.keys(changes).length)) };
    for (let attempt = 0; attempt < 3; attempt++) {
      const saved = await documents.read(SIMULATED, signal);
      if (same(saved.value, next)) { simulatedDirty = false; return; }
      try { await documents.write(saved, ModuleDocumentValueSchema.parse(next), signal); simulatedDirty = false; return; }
      catch (error) { if (!(error instanceof ModuleDocumentConflictError) || attempt === 2) throw error; }
    }
  }
  const saveSimulatedQuietly = (signal: AbortSignal) => saveSimulated(signal).catch(error => context.log({ level: 'error', stage: 'fshdr-simulated', message: 'Simulated FS-HDR settings could not be saved: ' + (error instanceof Error ? error.message : String(error)) }));
  async function readPlan(signal: AbortSignal): Promise<FsDocument> {
    const saved = await documents.read(PLAN, signal);
    latestRevision = saved.revision;
    planChanged(withCarried(validateDocument(saved.value)));
    return plan;
  }
  /**
   * Decision 39: the name kept beside a blank is the unit's own when the blank is made, and the worker, which serves every
   * window, has the last word on it. A window asks to keep the unit's name as it last heard it, which can be older than what
   * the worker knows: it may not have heard yet that a name it or another window sent is on its way, or has landed. So the
   * worker puts in the name the unit reports now, or nothing while a send it has taken holds that name, and the name the send
   * lands with is kept once it has (reportedEdits). Kept like that, a name Hubble sent is never taken for a rename, and a
   * name cleared now, by Delete on a name typed and unsent too, keeps the unit's name as the worker knows it, or nothing while
   * the unit is not live (decision 43), whatever the window has heard. Decision 44: only a blank that Undo or Redo puts back
   * over a name typed here and still unsent (`restore`, draft-store.ts rekept) keeps the name the window asks for, the one
   * its step kept, unless the unit reports the typed name (rows.ts, restoredName). Decision 45: a save that puts another unit
   * on a row keeps what the window asks for there, since what the worker knows is of the unit the save takes away.
   */
  function keptByWorker(doc: FsDocument, operation: Mutation): Mutation {
    if (operation.kind !== 'edit' || !operation.edits.some(edit => edit.value && clearedField(edit.columnId) !== undefined)) return operation;
    observeNow();
    const sending = (unitId: string, fieldId: string) => !!taken.get(unitId)?.has(fieldId), moved = new Set(movedUnits(doc, operation.edits).map(unit => unit.id));
    return { ...operation, edits: operation.edits.map(({ restore, ...edit }) => {
      const fieldId = clearedField(edit.columnId), unit = doc.units.find(item => item.id === edit.rowId);
      if (!edit.value || fieldId === undefined || !unit || moved.has(unit.id)) return edit;
      return { ...edit, value: restore ? restoredName(observed, unit, fieldId, edit.value, sending) : clearedName(observed, unit, fieldId, sending) };
    }) };
  }
  async function savePlan(operation: Mutation, signal: AbortSignal): Promise<FsDocument> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const saved = await documents.read(PLAN, signal), base = withCarried(validateDocument(saved.value)), next = applyMutation(base, keptByWorker(base, operation));
      // A change to what is saved already, such as a name two windows both took from a unit, has nothing to save.
      if (same(next, saved.value)) { if (latestRevision !== saved.revision) { latestRevision = saved.revision; planChanged(next); publishSoon(); } return next; }
      try { const result = await documents.write(saved, ModuleDocumentValueSchema.parse(next), signal); latestRevision = result.revision; planChanged(next); observeNow(); publishSoon(); return next; }
      catch (error) { if (!(error instanceof ModuleDocumentConflictError) || attempt === 2) throw error; }
    }
    throw Error('The FS-HDR plan changed before saving.');
  }
  /**
   * Units set up in version 1 come across once, while the new plan has never held any. Hubble lets a module save its
   * documents only during a command, so they are used from memory straight away and saved by the first command.
   */
  async function earlierUnits(signal: AbortSignal): Promise<Unit[]> {
    let rows = ModuleTableRowsSchema.safeParse(context.settings.devices ?? []).data ?? [];
    try { const earlier = await documents.read(LEGACY_SETUP, signal); if (object(earlier.value) && Array.isArray(earlier.value.devices)) rows = ModuleTableRowsSchema.parse(earlier.value.devices); } catch { /* No earlier setup to bring across. */ }
    const ids = new Set<string>();
    return rows.flatMap((row, index) => {
      const host = typeof row.values.address === 'string' ? row.values.address.trim().replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
      const id = /^[^#]+$/.test(row.id) && row.id !== 'master' ? row.id : 'unit-' + (index + 1);
      if (!validHost(host) || ids.has(id)) return [];
      ids.add(id);
      const unit = newUnit(id, typeof row.values.name === 'string' && row.values.name.trim() ? row.values.name.trim().slice(0, 96) : 'FS-HDR ' + (index + 1), host);
      unit.values['unit-allow'] = row.values.access === 'control' ? 'TRUE' : 'FALSE';
      return [unit];
    }).slice(0, maxUnits);
  }
  let saving: Promise<void> | undefined;
  /** Saves the carried-over units. Called at the start of every command until it has worked. */
  const saveCarried = (signal: AbortSignal): Promise<void> | undefined => carried.length ? saving ??= savePlan({ kind: 'units', add: [], remove: [] }, signal).then(() => { carried = []; }, error => context.log({ level: 'error', stage: 'fshdr-plan', message: 'Earlier FS-HDR setup could not be saved: ' + (error instanceof Error ? error.message : String(error)) })).finally(() => { saving = undefined; }) : undefined;
  // Buttons never control a simulated unit, so a press during a show can't look confirmed by one.
  const targets = (list: string[]): (Unit | undefined)[] => list.length === 1 && list[0] === 'all' ? plan.units.filter(unit => !isSimulated(unit) && devices.has(unit.id))
    : [...new Set(list.map(entry => unitAddress(entry.replace(/^https?:\/\//, '').replace(/\/$/, '')) ?? entry))].map(address => plan.units.find(unit => !isSimulated(unit) && devices.get(unit.id)?.address === address));
  const simulatedAt = (target: string): Unit | undefined => { const address = unitAddress(target.replace(/^https?:\/\//, '').replace(/\/$/, '')); return address ? plan.units.find(unit => isSimulated(unit) && unitAddress(hostOf(unit)) === address) : undefined; };
  const sendRefusal = (unit: Unit): string | null => !canConnect || !started ? 'Device connections are switched off in Hubble.' : unit.values['unit-allow'] !== 'TRUE' ? 'Allow sends is off for ' + unitName(unit, plan.units) + ' in Setup.' : null;
  /** A button press: one transform on one channel of each chosen unit, each confirmed by readback. */
  async function apply(command: Command, signal: AbortSignal): Promise<(WriteResult & { address: string })[]> {
    const requested = targets(command.targets), limit = AbortSignal.any([lifetime.signal, signal, AbortSignal.timeout(23_000)]);
    if (!requested.length) return [{ address: 'All configured units', ok: false, message: plan.units.some(isSimulated) ? 'Every FS-HDR in Setup is simulated, and buttons don’t control simulated units' : 'No units configured' }];
    return await Promise.all(requested.map(async (unit, index) => {
      const running = unit && devices.get(unit.id), address = running?.address ?? command.targets[index] ?? 'FS-HDR';
      const standIn = unit ? undefined : simulatedAt(command.targets[index] ?? '');
      if (standIn) return { address, ok: false, message: unitName(standIn, plan.units) + ' is simulated in Setup, and buttons don’t control simulated units' };
      if (!unit || !running) return { address, ok: false, message: 'Unit is not configured' };
      const refusal = sendRefusal(unit);
      if (refusal) return { address, ok: false, message: refusal };
      if (!running.device.channels.includes(command.processor)) return { address, ok: false, message: 'Processor is unavailable in this mode' };
      const result = await running.device.write('eParamID_Vid' + command.processor + 'ColorHDRTransform', command.transform, AbortSignal.any([limit, running.controller.signal]));
      context.log({ level: result.ok ? 'info' : 'error', stage: 'fshdr-send', message: unitName(unit, plan.units) + ' Video ' + command.processor + ' transform ' + command.transform + ': ' + result.message });
      return { address, ...result };
    }));
  }
  const actions = createActions(apply);

  return {
    async start() {
      if (started || lifetime.signal.aborted) return;
      started = true;
      // Read before the plan, so a simulated unit starts with what was written to it last time.
      try { simulated = validSimulated((await documents.read(SIMULATED, lifetime.signal)).value); } catch { simulated = emptySimulated(); }
      await readPlan(lifetime.signal);
      if (!plan.adopted && !plan.units.length) { carried = await earlierUnits(lifetime.signal); planChanged(withCarried(plan)); }
      if (canConnect) for (const running of devices.values()) running.task ??= running.device.run(AbortSignal.any([lifetime.signal, running.controller.signal]));
      publish();
      void (async () => {
        while (!lifetime.signal.aborted) {
          try { for await (const saved of documents.watch(PLAN, lifetime.signal)) { if (saved.revision === latestRevision) continue; latestRevision = saved.revision; planChanged(withCarried(validateDocument(saved.value))); publish(); } }
          catch { if (lifetime.signal.aborted) return; await delay(1000, undefined, { signal: lifetime.signal }).catch(() => {}); }
        }
      })();
    },
    async call(method: string, raw: ModuleJsonValue | undefined, execution: { signal: AbortSignal }): Promise<ModuleJsonValue> {
      if (method !== 'page.fshdr' || !object(raw) || raw.sectionId !== 'frontend') throw Error('Unknown FS-HDR page command.');
      const { signal } = execution, input = object(raw.value) ? raw.value : {};
      signal.throwIfAborted();
      await saveCarried(signal);
      if (raw.commandId === 'snapshot') { const document = await readPlan(signal); observed = observe(); return reply({ document, revision: latestRevision }); }
      if (raw.commandId === 'save') { const document = await savePlan(input.operation as Mutation, signal); await saveSimulatedQuietly(signal); return reply({ document, revision: latestRevision }); }
      if (raw.commandId === 'changes') {
        // Parks until something changes, so a change at the unit reaches the page straight away.
        const after = Number(input.after ?? 0);
        if (sequence <= after) await new Promise<void>(resolve => {
          const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); waiters.delete(finish); resolve(); };
          const timer = setTimeout(finish, 20000);
          signal.addEventListener('abort', finish, { once: true }); waiters.add(finish);
        });
        return reply();
      }
      if (raw.commandId === 'refresh') {
        // Reads every unit again from scratch: its settings list, its mappings and every value.
        if (!canConnect) throw Error('Device connections are switched off in Hubble.');
        const chosen = Array.isArray(input.unitIds) ? [...devices].filter(([unitId]) => (input.unitIds as unknown[]).includes(unitId)) : [...devices];
        for (const [, running] of chosen) running.device.restart();
        const deadline = Date.now() + 6000;
        await delay(150, undefined, { signal }).catch(() => {});
        while (!signal.aborted && Date.now() < deadline && chosen.some(([, running]) => running.device.connection === 'connecting')) await delay(100, undefined, { signal }).catch(() => {});
        publish();
        return reply({ status: 'read' });
      }
      if (raw.commandId === 'live') {
        // A slider value while it is still being dragged, with Auto send on. Each goes straight to its unit, nothing is
        // staged, and the page sends the next one when this returns. Only the release is logged, then staged and sent as usual.
        const writes = Array.isArray(input.writes) ? input.writes : [];
        if (writes.length > 64 || !writes.every(item => object(item) && typeof item.rowId === 'string' && typeof item.fieldId === 'string' && typeof item.value === 'string' && fieldById.get(item.fieldId)?.slider)) throw Error('Invalid live setting.');
        const outcomes = await Promise.all((writes as { rowId: string; fieldId: string; value: string }[]).map(async ({ rowId, fieldId, value }) => {
          const { unitId, channel } = parseRowId(rowId), unit = plan.units.find(item => item.id === unitId), running = devices.get(unitId);
          if (!unit || !running || channel === null) return { rowId, fieldId, status: 'failed', message: 'Choose an FS-HDR in this workspace.' };
          const refusal = sendRefusal(unit) ?? (running.device.connection !== 'live' ? unitName(unit, plan.units) + ' is offline.' : null), id = parameterId(fieldId, channel, running.device.mode);
          if (refusal || !id) return { rowId, fieldId, status: 'failed', message: refusal ?? 'Not available in this operating mode.' };
          if (running.device.read(id).value === value) return { rowId, fieldId, status: 'verified' };
          const result = await running.device.write(id, value, AbortSignal.any([signal, lifetime.signal, running.controller.signal]));
          return result.ok ? { rowId, fieldId, status: 'verified' } : { rowId, fieldId, status: 'failed', message: unitName(unit, plan.units) + ' channel ' + channel + ': ' + result.message };
        }));
        // The release is logged, so the log says where a drag ended even when the unit already had it and nothing more is sent.
        if (input.final === true) for (const [index, outcome] of outcomes.entries()) {
          const write = writes[index] as { rowId: string; fieldId: string; value: string }, unit = plan.units.find(item => item.id === parseRowId(write.rowId).unitId);
          context.log({ level: outcome.status === 'verified' ? 'info' : 'error', stage: 'fshdr-send', message: ((unit ? unitName(unit, plan.units) : 'FS-HDR') + ' channel ' + parseRowId(write.rowId).channel + ' ' + write.fieldId + ' = ' + write.value + ' (slider): ' + (outcome.status === 'verified' ? 'Confirmed' : outcome.message)).slice(0, 600) });
        }
        // A simulated unit's settings are saved at the release, and at most every two seconds while dragging.
        if (simulatedDirty && (input.final === true || Date.now() - liveSaved > 2000)) { liveSaved = Date.now(); await saveSimulatedQuietly(signal); }
        return { status: 'sent', outcomes } as unknown as ModuleJsonValue;
      }
      const rowId = String(input.rowId ?? ''), { unitId, channel } = parseRowId(rowId), held = transientFor(rowId);
      if (raw.commandId === 'cancel-send') {
        // Whatever is mid-write finishes. Everything behind it comes out of the queue.
        const drop = new Set(Array.isArray(input.fieldIds) ? input.fieldIds as string[] : held.queued);
        held.queued = held.queued.filter(id => !drop.has(id)); publishSoon();
        return { status: 'cancelled' };
      }
      if (raw.commandId !== 'send') throw Error('Unknown FS-HDR operation.');
      const send = async (): Promise<ModuleJsonValue> => {
        const unit = (await readPlan(signal)).units.find(item => item.id === unitId), running = devices.get(unitId);
        if (!unit || !running) throw Error('Choose an FS-HDR in this workspace.');
        if (!Array.isArray(input.fieldIds) || input.fieldIds.length > 64 || input.fieldIds.some(id => typeof id !== 'string' || !fieldById.has(id))) throw Error('Invalid setting selection.');
        const refusal = sendRefusal(unit) ?? (running.device.connection !== 'live' ? unitName(unit, plan.units) + ' is offline.' : !running.device.remoteAllowed ? 'Remote control is switched off on ' + unitName(unit, plan.units) + '.' : null);
        if (refusal) throw Error(refusal);
        const outcomes: { fieldId: string; status: string; message?: string }[] = [];
        // The value each confirmed setting has on the unit now. It comes from the saved plan at the moment of writing, which can be
        // older than what the page has if its latest edit hadn't saved yet, so the page only clears an edit whose value matches.
        const confirmed: Record<string, string> = {};
        // Queued first, so a cancel while an earlier setting is being written still counts. A setting another one in the batch
        // depends on goes first, so Custom Size/Pos is on before Custom Size arrives.
        const asked = [...new Set(input.fieldIds as string[])], backing = (fieldId: string) => { const id = parameterId(fieldId, channel, running.device.mode); return id ? running.device.lookupId(id) : null; };
        const needed = new Set(asked.flatMap(fieldId => { const id = parameterId(fieldId, channel, running.device.mode); return id ? running.device.prerequisites(id) : []; }));
        held.queued = [...asked.filter(fieldId => needed.has(backing(fieldId) ?? '')), ...asked.filter(fieldId => !needed.has(backing(fieldId) ?? ''))]; publishSoon();
        // A setting whose prerequisite is off waits for the rest of the batch, which may switch it on, and is tried once more.
        const later: string[] = [], retried = new Set<string>();
        try {
          for (;;) {
            while (held.queued.length) {
              signal.throwIfAborted();
              const fieldId = held.queued.shift()!;
              // The saved plan decides at the moment of writing, so a change cancelled since Send never goes out.
              const latest = await readPlan(signal), value = valueOf(latest, rowId, fieldId), id = parameterId(fieldId, channel, running.device.mode);
              delete held.errors[fieldId];
              if (!value || hostOf(latest.units.find(item => item.id === unitId) ?? unit) !== hostOf(unit)) continue;
              if (!id) { held.errors[fieldId] = 'Not available in this operating mode.'; outcomes.push({ fieldId, status: 'failed', message: held.errors[fieldId] }); continue; }
              if (running.device.read(id).value === value) { confirmed[fieldId] = value; outcomes.push({ fieldId, status: 'verified' }); continue; }
              held.sending = [fieldId]; publishSoon();
              const result = await running.device.write(id, value, AbortSignal.any([signal, lifetime.signal, running.controller.signal]));
              held.sending = [];
              if (!result.ok && result.message === PREREQUISITE && !retried.has(fieldId)) { retried.add(fieldId); later.push(fieldId); continue; }
              context.log({ level: result.ok ? 'info' : 'error', stage: 'fshdr-send', message: (unitName(unit, plan.units) + (channel === null ? '' : ' channel ' + channel) + ' ' + fieldId + ' = ' + value + ': ' + result.message).slice(0, 600) });
              if (result.ok) { confirmed[fieldId] = value; outcomes.push({ fieldId, status: 'verified' }); } else { held.errors[fieldId] = result.message; outcomes.push({ fieldId, status: 'failed', message: result.message }); }
              publishSoon();
            }
            if (!later.length) break;
            held.queued = later.splice(0);
          }
          // Published at most ten times a second while a send goes on. The reply itself carries the rows as they are now.
          held.sending = []; held.queued = []; observeNow();
          return reply({ status: 'sent', outcomes, confirmed });
        } finally { held.sending = []; held.queued = []; if (isSimulated(unit)) await saveSimulatedQuietly(signal); publishSoon(); }
      };
      // From the moment the command arrives until it is done, a name in this send is on its way to the unit (keptByWorker).
      const asking = Array.isArray(input.fieldIds) ? (input.fieldIds as unknown[]).filter((id): id is string => typeof id === 'string').slice(0, 64) : [];
      take(rowId, asking, 1);
      try { return await send(); } finally { take(rowId, asking, -1); }
    },
    async execute(id, fields, execution) {
      await saveCarried(execution.signal);
      if (id === ACTION && object(fields.values)) return actions.execute(fields.values.enabled === false ? null : readCommand(fields.values, true), execution);
      return actions.generic.execute(id, fields, execution);
    },
    discoverChoices(query, { signal }) {
      signal.throwIfAborted();
      const search = query.search.trim().toLowerCase();
      const choices = query.provider === TARGET_CHOICES ? [{ id: 'all', label: 'All configured units' }, ...plan.units.flatMap(unit => { const address = isSimulated(unit) ? undefined : devices.get(unit.id)?.address; return address ? [{ id: address, label: (unitName(unit, plan.units) + ' · ' + hostOf(unit)).slice(0, 160) }] : []; })].filter(choice => (choice.label + ' ' + choice.id).toLowerCase().includes(search)) : [];
      const offset = query.cursor && /^\d+$/.test(query.cursor) ? Number(query.cursor) : 0, next = offset + query.limit;
      return { revision: 'fshdr-targets', choices: choices.slice(offset, next), nextCursor: next < choices.length ? String(next) : null };
    },
    subscribeFeedback(next, { signal }) { subscriptions = next; subscriptionSignal = signal; publishFeedback(); },
    async dispose() {
      if (lifetime.signal.aborted) return;
      clearTimeout(publishTimer);
      for (const wake of [...waiters]) wake();
      const tasks = [...devices.values()].flatMap(running => running.task ? [running.task] : []);
      lifetime.abort(); subscriptions = [];
      await Promise.allSettled(tasks);
      context.publishFeedback({ id: 'all-online', state: 'unavailable', observedAt: null });
    },
  };
}
