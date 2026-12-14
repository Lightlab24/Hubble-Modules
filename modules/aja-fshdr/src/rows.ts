import { blankableFields, blankLabel, blankName, channelRowId, clearedFrom, fieldById, followFrom, isBlankField, isSimulated, masterRowId, masterSelection, nameField, numberedName, parseRowId, plannedChannels, plannedMode, rowValues, type CellEdit, type Field, type FsDocument, type SheetKind, type Unit } from './model.js';
import type { Observed, RowObservation, UnitObservation, WireObserved } from './backend.js';
import type { Choice } from './device.js';
import { unpackNumbers } from './wire.js';

/** The worker's state with each row's values, locks, choices and limits keyed by setting again. Rows with the same shape share its maps. */
export function fromWire(wire: Pick<WireObserved, 'units' | 'rows' | 'choiceSets' | 'columns' | 'strings' | 'cells' | 'shapes'>): Observed {
  const rows: Observed['rows'] = {}, expanded = new Map<string, Pick<RowObservation, 'locked' | 'choices' | 'limits'>>();
  for (const [rowId, { columns: at, values: packed = '', shape, errors = {}, sending = [], queued = [], ...rest }] of Object.entries(wire.rows)) {
    const ids = wire.columns[at] ?? [], key = at + ':' + shape;
    let parts = expanded.get(key);
    if (!parts) {
      const made: Pick<RowObservation, 'locked' | 'choices' | 'limits'> = { locked: {}, choices: {}, limits: {} };
      unpackNumbers(wire.shapes[shape] ?? '', ids.length).forEach((index, i) => {
        const id = ids[i], cell = wire.cells[index];
        if (id === undefined || !cell) return;
        if (cell.locked !== undefined) made.locked[id] = cell.locked;
        if (cell.choices !== undefined) made.choices[id] = cell.choices;
        if (cell.limits !== undefined) made.limits[id] = cell.limits;
      });
      expanded.set(key, parts = made);
    }
    const values: Record<string, string> = {};
    unpackNumbers(packed, ids.length).forEach((number, i) => { const value = number ? wire.strings[number - 1] : undefined; if (value !== undefined && ids[i] !== undefined) values[ids[i]!] = value; });
    rows[rowId] = { ...rest, values, ...parts, errors, sending, queued };
  }
  return { units: wire.units, rows, choiceSets: wire.choiceSets };
}

/** What a sheet row stands for. A unit that isn't live has the channels of the mode it is planned in, so its settings can be preset. */
export interface Row { id: string; unit?: Unit; channel: number | null; kind: 'unit' | 'channel' | 'placeholder' | 'master' }
export const hostOf = (unit: Unit): string => unit.values['unit-host'] ?? '';
/** What the worker last saw of this unit, unless its address or Simulated tick has been changed since. */
export const unitObservation = (observed: Observed, unit: Unit): UnitObservation | undefined => { const seen = observed.units[unit.id]; return seen?.host === hostOf(unit) && !!seen.simulated === isSimulated(unit) ? seen : undefined; };
export const isLive = (observed: Observed, unit: Unit): boolean => unitObservation(observed, unit)?.state === 'live';
/** Whether a send of a unit's setting is under way that `observed` does not say yet: the worker's own count of the sends it has taken (backend.ts, keptByWorker). */
export type NameSending = (unitId: string, fieldId: string) => boolean;
/**
 * Whether Hubble is sending one of a unit's names to it now: its System Name for `unit-name`, or an input label (decision 39).
 * What the unit reports while it is on its way is not a rename at the unit, nor is the name it reports once it lands.
 */
export function nameOnItsWay(observed: Observed, unit: Unit, fieldId: string, sending?: NameSending): boolean {
  const id = fieldId === 'unit-name' ? nameField.id : fieldId, row = observed.rows[unit.id];
  return !!row?.sending.includes(id) || !!row?.queued.includes(id) || !!sending?.(unit.id, id);
}
/**
 * A live unit's own name for `unit-name` (its System Name) or one of its input labels, as it reports it now; '' otherwise. An
 * input label is '' too while the unit runs in another operating mode than the plan has for it, the moment a mode changes on
 * the unit or in Setup: Ch 1's label is then another of its settings (see applyMutation), not a rename.
 */
export function reportedName(observed: Observed, unit: Unit, fieldId: string): string {
  const seen = isLive(observed, unit) ? unitObservation(observed, unit)! : undefined;
  if (!seen) return '';
  if (fieldId === 'unit-name') return seen.name;
  return seen.modeValue !== undefined && seen.modeValue !== plannedMode(unit) ? '' : rowObservation(observed, unit, unit.id)?.values[fieldId] ?? '';
}
/**
 * The name to keep beside a name being cleared now (decision 39): the unit's own as it reports it, or nothing when it is not
 * live or a name is on its way to it, whose arrival would otherwise read as a rename. With nothing kept, the first name the
 * unit reports from then on is kept (reportedEdits). A page asks with what it has heard; the worker puts in what it knows
 * when the save reaches it (backend.ts, keptByWorker), so a window that has not heard of a send keeps no stale name.
 */
export const clearedName = (observed: Observed, unit: Unit, fieldId: string, sending?: NameSending): string => nameOnItsWay(observed, unit, fieldId, sending) ? '' : reportedName(observed, unit, fieldId);
/** The name typed here for `unit-name` (its staged System Name) or an input label, waiting to be sent; '' when there is none. */
const typedName = (unit: Unit, fieldId: string): string => isBlankField(unit, fieldId) ? '' : unit.values[fieldId === 'unit-name' ? nameField.id : fieldId] ?? '';
/**
 * The name to keep beside a blank that a save puts back over a name typed here (owner decision 44: Undo or Redo back to the
 * blank), or makes of one: `asked` is what the window asks to keep, for Undo the name the step kept, the unit's when it was
 * cleared. While the typed name is still waiting to be sent, the unit has taken no name from Hubble since the blank was
 * there, so any other name it reports is a rename made outside this page while the typed name was unsent: `asked` is kept,
 * and the blank follows that rename ("sure"). Otherwise it is as for a name cleared now (clearedName): the unit's own, or
 * nothing while a name is on its way, so a name Hubble sent, or the unit has as Hubble is sending it, is never followed.
 * The worker uses it, with what it knows, only for a blank that Undo or Redo puts back (`restore`, backend.ts keptByWorker):
 * any other save that keeps a name, Delete on a name typed and unsent among them, is a name cleared now (clearedName).
 */
export function restoredName(observed: Observed, unit: Unit, fieldId: string, asked: string, sending?: NameSending): string {
  const typed = typedName(unit, fieldId);
  if (!asked || !typed || nameOnItsWay(observed, unit, fieldId, sending)) return clearedName(observed, unit, fieldId, sending);
  return reportedName(observed, unit, fieldId) === typed ? typed : asked;
}
/**
 * Owner decision 43 ("It should just stay pending. The router, when it gets back online, that's when you can send it."): a
 * name cleared while its unit is not live keeps nothing beside it, and takes effect when the unit is back: the first name it
 * reports is kept (reportedEdits), so the blank stays, and a rename made while it was away is not followed. Until then the
 * blank waits as any setting staged for a unit that is not live does: Hubble's Pending state (ui-grid.ts, stated), and a
 * change Not sent counts and lists, which its Discard takes back (waitingClears, clearTakenBack; frontend.ts). A blank
 * marked to follow a new unit's first name (decision 45) is not waiting: it is no clear of the unit's name.
 */
export function clearPending(observed: Observed, unit: Unit, fieldId: string): boolean {
  return isBlankField(unit, fieldId) && !unit.cleared?.[fieldId] && !unit.followFirst?.includes(fieldId) && !isLive(observed, unit) && !!rowObservation(observed, unit, unit.id)?.planned;
}
/**
 * A unit's names that wait for it (clearPending). They are changes not sent, like the settings staged for it: Not sent lists
 * and counts them with those, and its Discard takes them back (clearTakenBack). Nothing is sent for them, with Send or after.
 */
export const waitingClears = (observed: Observed, unit: Unit): string[] => blankableFields.filter(fieldId => clearPending(observed, unit, fieldId));
/**
 * The edits that take back a name waiting for its unit (Discard in Not sent): it is no longer blank, and is the unit's own
 * again. An input label shows the unit's own once it reports it. The FS-HDR name, whose name before the clear the plan no
 * longer has, is called by its place in Setup ("FS-HDR 2", as a row added in Setup is) until the unit reports its own,
 * which takes its place as for any name with nothing staged (reportedEdits). Undo puts the blank back.
 */
export function clearTakenBack(doc: FsDocument, unit: Unit, fieldId: string): CellEdit[] {
  if (!isBlankField(unit, fieldId)) return [];
  return [fieldId === 'unit-name' ? { rowId: unit.id, columnId: fieldId, value: numberedName(doc.units, unit), expected: '' } : { rowId: unit.id, columnId: fieldId, value: '', expected: '' }];
}
/**
 * The plan keeps the last name and mode each unit reported, so the row still has them when the unit is offline, and presets
 * for it go on the channels it really has. These edits bring the plan up to what the live units report now. A name cleared
 * in Hubble stays blank while the unit keeps its own name (owner decision 28), and follows the unit once it reports another
 * one (decision 39): the blank gives way to that name and the name kept beside it goes. A blank with nothing kept keeps the
 * name the unit reports now. Nothing about a name is taken while Hubble is sending one to the unit (`sending`, nameOnItsWay).
 */
export function reportedEdits(doc: FsDocument, observed: Observed, sending?: NameSending): CellEdit[] {
  return doc.units.flatMap(unit => {
    const seen = isLive(observed, unit) ? unitObservation(observed, unit)! : undefined, name = seen?.name ?? '', kept = unit.values['unit-name'] ?? '';
    const mode = seen && !seen.simulated ? seen.modeValue ?? '' : '', keptMode = unit.values['unit-mode'] ?? '';
    return [
      ...(name && name !== kept && !unit.values[nameField.id] && !blankName(unit) ? [{ rowId: unit.id, columnId: 'unit-name', value: name, expected: kept }] : []),
      ...(seen ? blankableFields.flatMap(fieldId => followedBlank(observed, unit, fieldId, sending)) : []),
      ...(/^[12]$/.test(mode) && mode !== (keptMode || '1') ? [{ rowId: unit.id, columnId: 'unit-mode', value: mode, expected: keptMode }] : []),
    ];
  });
}
/**
 * A blank name's edits from what its live unit reports (decision 39): keep the name, or give way to a new one. A blank marked
 * to follow (decision 45: another unit is at the row) gives way to the first name the unit reports: the name takes it, or an
 * input label shows the unit's own again, and the mark goes. That is no rename, so it leaves Undo as it is (takeReported):
 * Undo of the new address puts the blank back (draft-store.ts, rekept).
 */
function followedBlank(observed: Observed, unit: Unit, fieldId: string, sending?: NameSending): CellEdit[] {
  if (!isBlankField(unit, fieldId) || nameOnItsWay(observed, unit, fieldId, sending)) return [];
  const now = reportedName(observed, unit, fieldId), key = clearedFrom(fieldId), kept = unit.cleared?.[fieldId] ?? '';
  if (!now || now === kept) return [];
  if (unit.followFirst?.includes(fieldId)) return [fieldId === 'unit-name' ? { rowId: unit.id, columnId: 'unit-name', value: now, expected: '' } : { rowId: unit.id, columnId: fieldId, value: '', expected: '' }, { rowId: unit.id, columnId: followFrom(fieldId), value: '', expected: 'TRUE' }];
  if (!kept) return [{ rowId: unit.id, columnId: key, value: now, expected: '' }];
  // Renamed outside this plan. The name takes the unit's; an input label goes back to showing the unit's own. The FS-HDR
  // name's staged System Name, empty while it is blank, is named too, so Undo cannot stage the name that was there before.
  return fieldId === 'unit-name'
    ? [{ rowId: unit.id, columnId: 'unit-name', value: now, expected: '' }, { rowId: unit.id, columnId: nameField.id, value: '', expected: '' }, { rowId: unit.id, columnId: key, value: '', expected: kept }]
    : [{ rowId: unit.id, columnId: fieldId, value: '', expected: '' }, { rowId: unit.id, columnId: key, value: '', expected: kept }];
}
export const isSimulatedLive = (observed: Observed, unit: Unit): boolean => isLive(observed, unit) && !!unitObservation(observed, unit)?.simulated;
/** A live row is read from its unit. A planned one has no values, only the choices and ranges its unit will offer. */
export const rowObservation = (observed: Observed, unit: Unit | undefined, rowId: string): RowObservation | undefined => unit && unitObservation(observed, unit) ? observed.rows[rowId] : undefined;
/** A row its unit can take a send for now: the unit is live and has that channel in the mode it is in. */
export function rowReady(observed: Observed, doc: FsDocument, rowId: string): boolean {
  const { unitId, channel } = parseRowId(rowId), unit = doc.units.find(item => item.id === unitId);
  return !!unit && isLive(observed, unit) && (channel === null || !!unitObservation(observed, unit)?.channels.includes(channel));
}
/** What a unit that isn't live is doing, in a word or two. */
export function waitingLabel(observed: Observed, unit: Unit): string {
  const state = unitObservation(observed, unit)?.state ?? (isSimulated(unit) || hostOf(unit) ? 'connecting' : 'unset');
  return ({ unset: 'Not connected', duplicate: 'Duplicate address', disabled: 'Switched off', connecting: 'Connecting', offline: 'Offline', live: isSimulated(unit) ? 'Simulated' : 'Live' } as const)[state];
}
export const sendsAfter = (doc: FsDocument, observed: Observed, unit: Unit): string => 'Sends after ' + unitTitle(doc, observed, unit) + ' connects';
/**
 * The name to show: one waiting to be sent, else the unit's own, else the one kept in the plan for when it is offline. A name
 * cleared in Hubble is blank, whatever the unit calls itself (owner decision 28).
 */
export const shownName = (observed: Observed, unit: Unit): string => unit.values[nameField.id] || (blankName(unit) ? '' : (isLive(observed, unit) && unitObservation(observed, unit)!.name) || unit.values['unit-name'] || '');
/** What to call a unit where it has to be named: its name, or with its name blank, its place in Setup ("FS-HDR 2"). */
export const unitTitle = (doc: FsDocument, observed: Observed, unit: Unit): string => shownName(observed, unit) || numberedName(doc.units, unit);
/** The 4K/UHD channel uses the first input label. */
export const labelFieldOf = (channel: number): string => 'ChannelName' + (channel === 0 ? 1 : channel);
/** A channel's name: one staged, else the unit's own. One cleared in Hubble is blank (owner decision 28). */
export const shownLabel = (observed: Observed, unit: Unit, channel: number): string => unit.values[labelFieldOf(channel)] || (blankLabel(unit, labelFieldOf(channel)) ? '' : rowObservation(observed, unit, unit.id)?.values[labelFieldOf(channel)] || '');
/** What to call a channel where it has to be named: its name, or with its name blank, its input ("Video 2", or 4K/UHD). */
export const labelTitle = (observed: Observed, unit: Unit, channel: number): string => shownLabel(observed, unit, channel) || (channel === 0 ? '4K/UHD' : 'Video ' + channel);
export function rowsFor(doc: FsDocument, observed: Observed, kind: SheetKind): Row[] {
  if (kind === 'setup') return doc.units.map(unit => ({ id: unit.id, unit, channel: null, kind: 'unit' as const }));
  const rows = doc.units.flatMap((unit): Row[] => {
    // Rows of a unit that isn't live follow its planned mode straight from the plan, so changing Mode redraws them at once.
    const channels = isLive(observed, unit) ? unitObservation(observed, unit)!.channels : plannedChannels(unit);
    return channels.length ? channels.map(channel => ({ id: channelRowId(unit.id, channel), unit, channel, kind: 'channel' as const })) : [{ id: unit.id + '#-', unit, channel: null, kind: 'placeholder' as const }];
  });
  return kind === 'master' ? [{ id: masterRowId, channel: null, kind: 'master' }, ...rows] : rows;
}
/** The channel rows the Master tab is editing: ticked, and on a unit that is live now. */
export const masterRows = (doc: FsDocument, observed: Observed): Row[] => { const ticked = new Set(masterSelection(doc)); return rowsFor(doc, observed, 'channels').filter(row => row.kind === 'channel' && ticked.has(row.id)); };
export const stagedFields = (doc: FsDocument, rowId: string): Field[] => Object.entries(rowValues(doc, rowId) ?? {}).flatMap(([id, value]) => value && fieldById.has(id) ? [fieldById.get(id)!] : []);
/** Staged settings the unit doesn't already have. */
export function pendingFields(doc: FsDocument, observed: Observed, rowId: string): Field[] {
  const unit = doc.units.find(item => item.id === parseRowId(rowId).unitId), values = rowValues(doc, rowId) ?? {}, seen = rowObservation(observed, unit, rowId);
  return stagedFields(doc, rowId).filter(field => values[field.id] !== seen?.values[field.id]);
}
/** Every row that can hold staged settings, units first within each FS-HDR. */
export const stagedRowIds = (doc: FsDocument): string[] => doc.units.flatMap(unit => [unit.id, ...Object.keys(unit.channels ?? {}).sort().map(channel => channelRowId(unit.id, Number(channel)))]);
export function rowTitle(doc: FsDocument, observed: Observed, rowId: string): string {
  const { unitId, channel } = parseRowId(rowId), unit = doc.units.find(item => item.id === unitId);
  if (!unit) return 'FS-HDR';
  const name = unitTitle(doc, observed, unit);
  return channel === null ? name : name + ' · ' + labelTitle(observed, unit, channel);
}
export const choicesOf = (observed: Observed, seen: RowObservation | undefined, fieldId: string): Choice[] => { const index = seen?.choices[fieldId]; return index === undefined ? [] : observed.choiceSets[index] ?? []; };
/** A value as the sheet shows it: the choice's name, or a number with its unit. */
export function displayValue(observed: Observed, seen: RowObservation | undefined, field: Field, value: string): string {
  if (!value) return '';
  if (field.kind === 'choice') return choicesOf(observed, seen, field.id).find(choice => choice.value === value)?.label ?? value;
  const units = field.kind === 'number' ? seen?.limits[field.id]?.units : undefined;
  return units ? value + ' ' + units : value;
}
/** Checks a typed value against what the unit allows, and writes numbers the way the unit shows them. */
export function normalize(seen: RowObservation | undefined, field: Field, value: string): { value: string } | { error: string } {
  const limits = seen?.limits[field.id];
  if (!value || !limits) return { value };
  if (field.kind === 'number') {
    const typed = value.trim().replace(/\s*[%a-zA-Z°]+$/, '');
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(typed)) return { error: 'Enter a number.' };
    const number = Number(typed);
    if (limits.min !== undefined && number < limits.min || limits.max !== undefined && number > limits.max) return { error: 'Use a value from ' + limits.min + ' to ' + limits.max + (limits.units ? ' ' + limits.units : '') + '.' };
    if (limits.step) { const count = (number - (limits.min ?? 0)) / limits.step; if (Math.abs(count - Math.round(count)) > 1e-6) return { error: 'Use steps of ' + limits.step + '.' }; }
    return { value: number.toFixed(limits.precision ?? 0) };
  }
  if (field.kind === 'text') { const length = [...value].length; if (length < (limits.minLength ?? 0) || length > (limits.maxLength ?? 1024)) return { error: 'Use ' + (limits.minLength ?? 0) + ' to ' + (limits.maxLength ?? 1024) + ' characters.' }; }
  return { value };
}
