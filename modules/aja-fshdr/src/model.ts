import raw from './fields.json' with { type: 'json' };

export type Scope = 'unit' | 'channel';
/** `slider`: a setting the unit gives in %, shown as Hubble's slider with its number. */
export interface Field { id: string; label: string; group: string; kind: 'text' | 'number' | 'choice'; scope: Scope; width: number; slider?: boolean }
export interface Group { id: string; label: string; scope: Scope; fields: Field[]; collapsed: string[] }
/** The four input labels are the unit's own Channel Name settings, so they are sent like any other setting. */
export const labelFieldIds = ['ChannelName1', 'ChannelName2', 'ChannelName3', 'ChannelName4'] as const;
const labelGroup: Group = { id: 'labels', label: 'Input labels', scope: 'unit', collapsed: [...labelFieldIds], fields: labelFieldIds.map((id, index) => ({ id, label: 'Ch ' + (index + 1), group: 'labels', kind: 'text', scope: 'unit', width: 120 })) };
export const groups: Group[] = [labelGroup, ...(raw.groups as { id: string; label: string; scope: Scope; collapsed: string[]; fields: Omit<Field, 'group' | 'scope'>[] }[]).map(group => ({ ...group, fields: group.fields.map(field => ({ ...field, group: group.id, scope: group.scope }) as Field) }))];
/** The unit's own name. It shows in the FS-HDR name column, not in a column group. */
export const nameField: Field = { id: 'SystemName', label: 'FS-HDR name', group: 'identity', kind: 'text', scope: 'unit', width: 160 };
export const fields = [nameField, ...groups.flatMap(g => g.fields)];
export const fieldById = new Map(fields.map(f => [f.id, f]));
export const groupById = new Map(groups.map(g => [g.id, g]));
export const groupsOf = (scope: Scope) => groups.filter(g => g.scope === scope);
/** `unit-simulated`: a built-in simulated unit stands in for this row. `unit-mode`: the operating mode a unit that isn't live is planned in. */
export const planFields = ['unit-name', 'unit-host', 'unit-allow', 'unit-simulated', 'unit-mode'] as const;
export const modes = [{ value: '1', label: 'HD/SD 4 Ch' }, { value: '2', label: '4K/UHD 1 Ch' }] as const;
export const modeLabel = (mode: string): string => modes.find(item => item.value === mode)?.label ?? '';
export const maxUnits = 40;
export const masterRowId = 'master';

/**
 * `cleared`: beside each name cleared to blank, the unit's own name when it was cleared, by `unit-name` or input label
 * (decision 39, see blankableFields). `followFirst`: the blanks that give way to the first name the row's unit reports,
 * because another unit has been put on the row since they were cleared (decision 45, see anotherUnit). Both are beside
 * `values`, not in it, so an earlier version of this module, which checks every key in `values`, still reads the plan.
 */
export interface Unit { id: string; values: Record<string, string>; channels?: Record<string, Record<string, string>>; cleared?: Record<string, string>; followFirst?: string[] }
export interface View { expanded: Record<string, boolean>; collapsed: Record<string, string[]>; order: string[]; fields: Record<string, string[]>; hidden: string[]; hiddenGroups?: string[]; textSize?: number; widths: Record<string, number>; rowHeights: Record<string, number>; cameraWidths?: Record<string, number>; settingHeights?: Record<string, number>; settingLabelWidth?: number;
  /** The sections whose lane has a Master row on this sheet. A settings sheet only; none is no Master row. */
  master?: string[] }
export type Orientation = 'rows' | 'columns';
/** Setup is the first tab, where the units are added. Every other tab is a settings sheet. Until plan 3 there was also one Master tab (masterToSheet). */
export type SheetKind = 'setup' | 'channels';
/** A tab is a saved way of looking at the units. The open tab's layout is `document.view`. */
export interface Sheet { id: string; name: string; kind: SheetKind; orientation: Orientation; view?: View }
export type FullSheet = Sheet & { view: View };
/**
 * `autoSend`: a committed edit goes to its unit as soon as it saves.
 * The Master selection is the channel rows a sheet's Master rows edit together. Each settings sheet keeps its own, in
 * `masters` by the sheet's ID. With `masterSync` on, every sheet uses the one in `master` instead (owner, December 14, 2026:
 * per sheet, with a setting to sync them).
 */
/** `adopted` is set once units from version 1 have been brought across, so removing them later doesn't bring them back. */
export interface FsDocument { version: 1; units: Unit[]; view: View; sheets: Sheet[]; activeSheetId: string; autoSend?: boolean; master?: string[]; masters?: Record<string, string[]>; masterSync?: boolean; adopted?: boolean }
/** The whole of the Master selection: whether the sheets share one, the shared one, and each sheet's own. */
export interface MasterState { sync: boolean; shared: string[]; sheets: Record<string, string[]> }
/**
 * `blank`: an input label emptied in Hubble, which the plan keeps with no words so it stays blank (owner decision 28; see
 * blankLabel). Without it an empty value takes back what was staged, and the cell shows the unit's own label again.
 * `restore`: on a name kept beside a blank, that Undo or Redo puts the blank back (draft-store.ts, rekept), so the worker
 * keeps the name the step kept over a name typed and still unsent (decision 44, rows.ts restoredName). Without it a kept name
 * is that of a name cleared now, which the worker decides from what it knows (backend.ts, keptByWorker). It is never saved.
 */
export interface CellEdit { rowId: string; columnId: string; value: string; expected: string; blank?: true; restore?: true }
/** `inPlace`: a layout change made in a window that shows that tab alone. It changes the tab where it is, without opening it in the other windows. */
export type Mutation = { kind: 'edit'; edits: CellEdit[] } | { kind: 'view'; view: View; expected: View; sheetId?: string; inPlace?: true } | { kind: 'select-sheet'; sheetId: string } | { kind: 'sheets'; sheets: FullSheet[]; expected: FullSheet[]; activeSheetId?: string } | { kind: 'units'; add: Unit[]; remove: Unit[] } | { kind: 'auto-send'; autoSend: boolean; expected: boolean } | { kind: 'master'; selected: string[]; expected: string[]; sheetId?: string } | { kind: 'master-sync'; next: MasterState; expected: MasterState };

export const clone = <T>(value: T): T => structuredClone(value);
const sortedKeys = (value: unknown): unknown => Array.isArray(value) ? value.map(sortedKeys) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, item]) => [key, sortedKeys(item)])) : value;
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(sortedKeys(a)) === JSON.stringify(sortedKeys(b));

/** A row is a unit (`unitId`) or one of its channels (`unitId#1`…`#4`, or `#0` for the single 4K/UHD channel). */
export const channelRowId = (unitId: string, channel: number) => unitId + '#' + channel;
export function parseRowId(rowId: string): { unitId: string; channel: number | null } {
  const at = rowId.lastIndexOf('#'), channel = at < 0 ? NaN : Number(rowId.slice(at + 1));
  return at >= 0 && Number.isInteger(channel) && channel >= 0 && channel <= 4 ? { unitId: rowId.slice(0, at), channel } : { unitId: rowId, channel: null };
}
export function rowValues(doc: FsDocument, rowId: string): Record<string, string> | undefined {
  const { unitId, channel } = parseRowId(rowId), unit = doc.units.find(u => u.id === unitId);
  if (!unit) return undefined;
  return channel === null ? unit.values : unit.channels?.[String(channel)] ?? {};
}
export function valueOf(doc: FsDocument, rowId: string, columnId: string): string {
  const kept = clearedField(columnId), follows = followField(columnId);
  if (kept === undefined && follows === undefined) return rowValues(doc, rowId)?.[columnId] ?? '';
  const { unitId, channel } = parseRowId(rowId), unit = channel === null ? doc.units.find(u => u.id === unitId) : undefined;
  return kept !== undefined ? unit?.cleared?.[kept] ?? '' : unit?.followFirst?.includes(follows!) ? 'TRUE' : '';
}
/**
 * Owner decision 28: an FS-HDR's name and its channels' names (the input labels, the unit's Channel Names) can be cleared to
 * blank in Hubble, and stay blank. The unit itself can't hold a blank one: its System Name takes 1 to 20 characters and a
 * Channel Name 1 to 9 (firmware 4.3.2.5). So a blank is kept in the plan and shown blank, nothing is sent, and the unit keeps
 * its own name. The FS-HDR name is blank when the plan's own `unit-name` is empty: a unit is always made with a name, so only
 * clearing it leaves it so. An input label is blank when the plan holds it with no words (an edit with `blank`).
 */
export const blankName = (unit: Unit): boolean => unit.values['unit-name'] === '';
export const blankLabel = (unit: Unit, fieldId: string): boolean => (labelFieldIds as readonly string[]).includes(fieldId) && unit.values[fieldId] === '';
/**
 * Owner decision 39: a name cleared here follows the unit when it is renamed outside this plan, on its own front panel or by
 * any other route ("a blank name should be updated if its renamed on its panel"). Beside each blank the plan keeps the unit's
 * own name at the moment it was cleared, its System Name for the FS-HDR name and its Channel Name for an input label, in the
 * unit's `cleared`, which an edit names as the cell `clearedFrom(fieldId)` of the unit's row. While the unit reports that name the blank stays, over reconnects, restarts and
 * imports. A different one from the unit replaces the blank and the kept name goes (rows.ts, reportedEdits). A name Hubble is
 * sending is not a rename: nothing follows while one is on its way. A blank with no kept name (one cleared while its unit was
 * not live or while a name was on its way to it, or one saved before decision 39) keeps the first name the unit reports after
 * that, and follows from there. The kept name is only ever beside a blank: applyMutation drops it when the name is no longer
 * blank, so an edit that types a name, its Undo, and a name that gives way all take it with them; and when the row's address
 * or its Simulated tick changes, since another unit's own name is not a rename.
 */
export const blankableFields = ['unit-name', ...labelFieldIds] as const;
const CLEARED = 'cleared:', FOLLOW = 'followFirst:';
export const clearedFrom = (fieldId: string): string => CLEARED + fieldId;
const blankable = (prefix: string, id: string): string | undefined => {
  const fieldId = id.startsWith(prefix) ? id.slice(prefix.length) : '';
  return (blankableFields as readonly string[]).includes(fieldId) ? fieldId : undefined;
};
/** The field a kept name belongs to, for a `clearedFrom` ID; otherwise undefined. */
export const clearedField = (id: string): string | undefined => blankable(CLEARED, id);
/**
 * Owner decision 45 ("Should a new address, or ticking Simulated, show the new unit's name?" "yes"): a blank whose row has
 * been given another unit, by a new address or the Simulated tick, gives way to the first name that unit reports. The plan
 * marks it in the unit's `followFirst`, which an edit names as the cell `followFrom(fieldId)` of the unit's row, 'TRUE' or ''.
 */
export const followFrom = (fieldId: string): string => FOLLOW + fieldId;
/** The field a `followFrom` ID marks; otherwise undefined. */
export const followField = (id: string): string | undefined => blankable(FOLLOW, id);
/** The name a kept name or a `followFirst` mark belongs to (`unit-name` or an input label); otherwise undefined. */
export const blankNoteField = (id: string): string | undefined => clearedField(id) ?? followField(id);
/** A unit's address as the worker connects to it (backend.ts), or null when it has none it can use. */
export const unitAddress = (host: string): string | null => { try { return host && validHost(host) ? new URL('http://' + host).origin : null; } catch { return null; } };
/**
 * Whether a row of `doc` reaches a unit of its own: a simulated one, or a real one at an address no earlier row has. A row with
 * no address, or with one an earlier row has, reaches none (the worker's `unset` and `duplicate`, backend.ts).
 */
export function reachesUnit(doc: FsDocument, unit: Unit): boolean {
  if (isSimulated(unit)) return true;
  const address = unitAddress(unit.values['unit-host'] ?? ''), at = doc.units.findIndex(item => item.id === unit.id);
  return !!address && !doc.units.slice(0, at < 0 ? doc.units.length : at).some(other => !isSimulated(other) && unitAddress(other.values['unit-host'] ?? '') === address);
}
/**
 * Decision 45: whether the unit at a row of `doc` is another one after an edit: a new address on a real unit, or the Simulated
 * tick turned on or off. A simulated unit's address is only kept for later and reaches no unit, so a new one there is not.
 * Nor is the first unit a row reaches, from no address or one an earlier row has (reachesUnit): a name cleared there waits
 * for that unit (decision 43, rows.ts clearPending), and takes effect when it reports.
 */
export const anotherUnit = (doc: FsDocument, was: Unit, now: Unit): boolean => reachesUnit(doc, was) && (isSimulated(was) !== isSimulated(now) || (!isSimulated(now) && (was.values['unit-host'] ?? '') !== (now.values['unit-host'] ?? '')));
/**
 * Decision 45: the edits a batch takes with it when it puts another unit on a row (anotherUnit). Each name of the row that
 * is blank once the batch is made gives way to the first name the new unit reports: the name kept beside it goes, in place
 * of any kept name the batch asked for (that was the old unit's), and it is marked to follow. Both are named even when they
 * do not change, so the batch's Undo puts back the kept name and the mark as they were, and DraftStore puts the blank back
 * too if the new unit's name has filled it since (draft-store.ts, rekept).
 */
export function anotherUnitEdits(doc: FsDocument, edits: readonly CellEdit[]): CellEdit[] {
  const out = [...edits], moved = movedUnits(doc, edits);
  // A row given its first unit (anotherUnit) keeps its blanks as they are, waiting for that unit. They are named all the same,
  // so the batch's Undo, which takes the unit away again (another unit to it), puts them back as they were and marks none.
  for (const unit of readdressedUnits(doc, edits)) {
    if (moved.includes(unit)) continue;
    for (const fieldId of blankableFields) {
      if (!isBlankField(unit, fieldId)) continue;
      for (const columnId of [clearedFrom(fieldId), followFrom(fieldId)]) if (!out.some(item => item.rowId === unit.id && (item.columnId === columnId || item.columnId === fieldId))) out.push({ rowId: unit.id, columnId, value: valueOf(doc, unit.id, columnId), expected: valueOf(doc, unit.id, columnId) });
    }
  }
  for (const unit of moved) {
    for (const fieldId of blankableFields) {
      const edit = edits.find(item => item.rowId === unit.id && item.columnId === fieldId);
      if (!(edit ? (fieldId === 'unit-name' ? edit.value === '' : edit.blank === true) : isBlankField(unit, fieldId))) continue;
      for (const [columnId, value] of [[clearedFrom(fieldId), ''], [followFrom(fieldId), 'TRUE']] as const) {
        const at = out.findIndex(item => item.rowId === unit.id && item.columnId === columnId), change: CellEdit = { rowId: unit.id, columnId, value, expected: valueOf(doc, unit.id, columnId) };
        if (at < 0) out.push(change); else out[at] = change;
      }
    }
  }
  return out;
}
/** A unit of `doc` with its address and Simulated tick as `edits` leave them. */
const readdressed = (unit: Unit, edits: readonly CellEdit[]): Unit => {
  const after = (columnId: string) => edits.find(edit => edit.rowId === unit.id && edit.columnId === columnId)?.value ?? unit.values[columnId] ?? '';
  return { ...unit, values: { ...unit.values, 'unit-host': after('unit-host'), 'unit-simulated': after('unit-simulated') } };
};
/** The units of `doc` whose address or Simulated tick `edits` change. */
export function readdressedUnits(doc: FsDocument, edits: readonly CellEdit[]): Unit[] {
  return doc.units.filter(unit => { const now = readdressed(unit, edits); return (now.values['unit-host'] ?? '') !== (unit.values['unit-host'] ?? '') || isSimulated(now) !== isSimulated(unit); });
}
/** The units of `doc` that `edits` put another unit on (anotherUnit), by a new address or the Simulated tick. */
export function movedUnits(doc: FsDocument, edits: readonly CellEdit[]): Unit[] {
  return doc.units.filter(unit => edits.some(edit => edit.rowId === unit.id) && anotherUnit(doc, unit, readdressed(unit, edits)));
}
/** Whether a unit's name (`unit-name`) or one of its input labels is blank. */
export const isBlankField = (unit: Unit, fieldId: string): boolean => fieldId === 'unit-name' ? blankName(unit) : blankLabel(unit, fieldId);
/** Whether a cell holds a blank input label (see blankLabel). */
export function isBlank(doc: FsDocument, rowId: string, columnId: string): boolean {
  const { unitId, channel } = parseRowId(rowId), unit = doc.units.find(u => u.id === unitId);
  return !!unit && channel === null && blankLabel(unit, columnId);
}
/** A unit's place in Setup, from 1, or 0 when it isn't in the list given. */
export const unitNumber = (units: readonly Unit[], unit: Unit): number => units.findIndex(item => item.id === unit.id) + 1;
/** What a unit whose name is blank is called where it has to be named, by its place in Setup: "FS-HDR 2". Never saved. */
export const numberedName = (units: readonly Unit[], unit: Unit): string => { const number = unitNumber(units, unit); return number ? 'FS-HDR ' + number : 'FS-HDR'; };
/** A unit's name in the worker's words: the one staged for it, else the one kept in the plan, else its place in Setup. */
export const unitName = (unit: Unit, units: readonly Unit[] = []): string => unit.values['SystemName'] || unit.values['unit-name'] || numberedName(units, unit);
export const isSimulated = (unit: Unit): boolean => unit.values['unit-simulated'] === 'TRUE';
export const plannedMode = (unit: Unit): '1' | '2' => unit.values['unit-mode'] === '2' ? '2' : '1';
/** The channels a unit has in the mode it is planned in: four in HD/SD, one (channel 0) in 4K/UHD. */
export const plannedChannels = (unit: Unit): number[] => plannedMode(unit) === '2' ? [0] : [1, 2, 3, 4];

export function validHost(value: string): boolean {
  const match = /^([a-zA-Z0-9.-]+)(?::([0-9]{1,5}))?$/.exec(value);
  if (!match || (match[2] && (+match[2] < 1 || +match[2] > 65535))) return false;
  const host = match[1]!;
  if (host.length > 253 || host.includes('..') || host.startsWith('.') || host.endsWith('.')) return false;
  if (/^[0-9.]+$/.test(host)) return host.split('.').length === 4 && host.split('.').every(n => /^\d{1,3}$/.test(n) && +n <= 255);
  return host.split('.').every(n => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(n));
}
/** What the plan can check without the unit. The unit's own limits are checked against its descriptors when the value is typed and again when it is sent. */
export function validateValue(scope: Scope, columnId: string, value: string): string | undefined {
  if (typeof value !== 'string' || value.length > 512) return 'Enter up to 512 characters.';
  if (/[\u0000-\u001f\u007f]/.test(value)) return 'A value cannot contain control characters.';
  if (scope === 'unit') {
    if (columnId === 'unit-name') return value.length <= 96 ? undefined : 'Enter a name of up to 96 characters.';
    if (columnId === 'unit-host') return !value || validHost(value) ? undefined : 'Enter a valid hostname or IPv4 address, with an optional port.';
    if (columnId === 'unit-allow' || columnId === 'unit-simulated') return ['TRUE', 'FALSE', ''].includes(value) ? undefined : 'Choose On or Off.';
    if (columnId === 'unit-mode') return ['1', '2', ''].includes(value) ? undefined : 'Choose HD/SD 4 Ch or 4K/UHD 1 Ch.';
    // The unit's own name kept beside a blank (decision 39): any text the unit could report.
    if (columnId.startsWith(CLEARED)) return clearedField(columnId) ? undefined : 'This field is not editable.';
    // A blank that gives way to the first name its new unit reports (decision 45).
    if (columnId.startsWith(FOLLOW)) return !followField(columnId) ? 'This field is not editable.' : value === 'TRUE' || value === '' ? undefined : 'Choose On or Off.';
  }
  const field = fieldById.get(columnId);
  if (!field || field.scope !== scope) return 'This field is not editable.';
  if (!value) return undefined;
  if (field.kind === 'number' && (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || !Number.isFinite(Number(value)))) return 'Enter a number.';
  return undefined;
}

const everyGroup = (scope: Scope, value: (group: Group) => unknown) => Object.fromEntries(groupsOf(scope).map(g => [g.id, value(g)]));
export function defaultView(scope: Scope, shown: string[]): View {
  return { expanded: {}, collapsed: everyGroup(scope, g => [...g.collapsed]) as Record<string, string[]>, order: groupsOf(scope).map(g => g.id), fields: {}, hidden: [], hiddenGroups: groupsOf(scope).map(g => g.id).filter(id => !shown.includes(id)), widths: {}, rowHeights: {} };
}
export const scopeOf = (kind: SheetKind): Scope => kind === 'setup' ? 'unit' : 'channel';
const channelDefault = () => defaultView('channel', ['hdr', 'input', 'format']);
export function defaultDocument(): FsDocument {
  return { version: 1, units: [], view: defaultView('unit', ['labels']), activeSheetId: 'setup', sheets: [
    { id: 'setup', name: 'Setup', kind: 'setup', orientation: 'rows' },
    { id: 'hdr', name: 'HDR', kind: 'channels', orientation: 'rows', view: channelDefault() },
  ] };
}
/** Adds blank rows or takes them off the end, as one undo step. */
export function setUnitCount(doc: FsDocument, count: number, newId: () => string): Extract<Mutation, { kind: 'units' }> | null {
  if (!Number.isInteger(count) || count < 0 || count > maxUnits) throw Error('Use from 0 to ' + maxUnits + ' FS-HDRs.');
  const have = doc.units.length;
  if (count === have) return null;
  if (count < have) return { kind: 'units', add: [], remove: clone(doc.units.slice(count)) };
  return { kind: 'units', remove: [], add: Array.from({ length: count - have }, (_, index) => newUnit(newId(), 'FS-HDR ' + (have + index + 1), '')) };
}
export const newUnit = (id: string, name: string, host: string): Unit => ({ id, values: { 'unit-name': name, 'unit-host': host, 'unit-allow': 'TRUE' } });
/** A row someone has only counted, not filled in, can go without asking. */
export const unitHasData = (unit: Unit): boolean => Object.entries(unit.values).some(([id, value]) => !!value && id !== 'unit-allow' && id !== 'unit-mode' && (id !== 'unit-simulated' || value === 'TRUE') && (id !== 'unit-name' || !/^FS-HDR \d+$/.test(value))) || Object.values(unit.channels ?? {}).some(values => Object.values(values).some(Boolean));

export function validateView(view: View, scope: Scope): void {
  if (!view || !Array.isArray(view.order) || !Array.isArray(view.hidden)) throw Error('Invalid column layout.');
  if (view.master !== undefined && (scope !== 'channel' || !Array.isArray(view.master) || new Set(view.master).size !== view.master.length || view.master.some(id => groupById.get(id)?.scope !== 'channel'))) throw Error('Unknown Master section.');
  if (view.textSize !== undefined && (!Number.isInteger(view.textSize) || view.textSize < 9 || view.textSize > 24)) throw Error('Use a text size from 9 to 24.');
  const groupIds = new Set(groupsOf(scope).map(g => g.id));
  if (view.hiddenGroups !== undefined && (!Array.isArray(view.hiddenGroups) || new Set(view.hiddenGroups).size !== view.hiddenGroups.length || view.hiddenGroups.some(id => !groupIds.has(id)))) throw Error('Unknown hidden column group.');
  if (new Set(view.order).size !== view.order.length || view.order.some(id => !groupIds.has(id))) throw Error('Unknown column group.');
  for (const id of view.hidden) if (fieldById.get(id)?.scope !== scope) throw Error('Unknown hidden column.');
  const size = (value: unknown, least: number, most: number) => typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most;
  for (const width of Object.values(view.widths)) if (!size(width, 44, 800)) throw Error('Invalid column width.');
  for (const height of Object.values(view.rowHeights)) if (!size(height, 28, 200)) throw Error('Invalid row height.');
  for (const width of Object.values(view.cameraWidths ?? {})) if (!size(width, 72, 800)) throw Error('Invalid channel width.');
  for (const height of Object.values(view.settingHeights ?? {})) if (!size(height, 28, 200)) throw Error('Invalid setting height.');
  if (view.settingLabelWidth !== undefined && !size(view.settingLabelWidth, 120, 800)) throw Error('Invalid setting name width.');
  for (const group of groupsOf(scope)) {
    const ids = group.fields.map(f => f.id), compact = view.collapsed[group.id] ?? group.collapsed, order = view.fields[group.id] ?? ids;
    if (new Set(compact).size !== compact.length || compact.some(id => !ids.includes(id))) throw Error('Invalid collapsed fields.');
    if (new Set(order).size !== order.length || order.some(id => !ids.includes(id))) throw Error('Invalid field order.');
  }
}
const maxSheets = 32;
export const activeSheet = (doc: FsDocument): Sheet => doc.sheets.find(sheet => sheet.id === doc.activeSheetId) ?? doc.sheets[0]!;
export const activeSheetId = (doc: FsDocument): string => activeSheet(doc).id;
export const activeKind = (doc: FsDocument): SheetKind => activeSheet(doc).kind;
/** Every tab with its layout, whichever one happens to be open. */
export function sheetList(doc: FsDocument): FullSheet[] {
  const open = activeSheetId(doc);
  return doc.sheets.map(sheet => sheet.id === open ? { ...sheet, view: doc.view } : sheet as FullSheet);
}
/** Only a settings tab can be turned on its side. Setup always keeps one row per unit. */
export const isFlipped = (doc: FsDocument): boolean => activeSheet(doc).kind === 'channels' && activeSheet(doc).orientation === 'columns';
export const isFixed = (sheet: { kind: SheetKind }): boolean => sheet.kind !== 'channels';
/**
 * The sections of a settings sheet whose lane has a Master row. With channels in columns there are no lanes, so none.
 * Owner, December 14, 2026: "the master row should follow each lane".
 */
export const masterGroups = (doc: FsDocument): string[] => activeSheet(doc).kind === 'channels' && !isFlipped(doc) ? doc.view.master ?? [] : [];
/** A sheet's layout with one section's Master row switched on or off. */
export function withMasterGroup(view: View, groupId: string, on: boolean): View {
  const next = clone(view), rest = (next.master ?? []).filter(id => id !== groupId);
  next.master = on ? [...rest, groupId] : rest;
  if (!next.master.length) delete next.master;
  return next;
}
function putSheets(doc: FsDocument, sheets: FullSheet[], open: string): void {
  const active = sheets.find(sheet => sheet.id === open) ?? sheets.find(sheet => sheet.id === activeSheetId(doc)) ?? sheets[0]!;
  doc.view = clone(active.view); doc.activeSheetId = active.id;
  doc.sheets = sheets.map(({ view, ...sheet }) => sheet.id === active.id ? sheet : { ...sheet, view });
}
function openSheet(doc: FsDocument, sheetId: string): void {
  if (!doc.sheets.some(sheet => sheet.id === sheetId)) throw Error('This tab was removed before the change saved.');
  if (sheetId !== activeSheetId(doc)) putSheets(doc, sheetList(doc), sheetId);
}
export const viewChange = (doc: FsDocument, view: View, inPlace = false): Mutation => ({ kind: 'view', sheetId: activeSheetId(doc), view, expected: clone(doc.view), ...(inPlace ? { inPlace } : {}) });
/**
 * The plan as a window that shows one tab draws it: that tab open, whichever one the plan has open, and nothing else changed.
 * A tab that is gone leaves the plan as it is, and the window says so.
 */
export function showSheet(doc: FsDocument, sheetId: string): FsDocument {
  if (sheetId === activeSheetId(doc) || !doc.sheets.some(sheet => sheet.id === sheetId)) return doc;
  const list = sheetList(doc), shown = list.find(sheet => sheet.id === sheetId)!;
  return { ...doc, activeSheetId: sheetId, view: shown.view, sheets: list.map(({ view, ...sheet }) => sheet.id === sheetId ? sheet : { ...sheet, view }) };
}
/** The most tabs HubDash's sidebar lists as parts of the page. */
export const maxWindowParts = 24;
/**
 * Each tab as a part of the page HubDash's sidebar can open in a window of its own: its ID, which never changes, and its name
 * on one line. Only the first 24, as many as the sidebar lists.
 */
export function windowParts(doc: FsDocument): { view: string; title: string }[] {
  return doc.sheets.flatMap(sheet => {
    const title = sheet.name.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80);
    return title && sheet.id.length <= 128 ? [{ view: sheet.id, title }] : [];
  }).slice(0, maxWindowParts);
}
type SheetsChange = Extract<Mutation, { kind: 'sheets' }>;
const sheetsChange = (doc: FsDocument, sheets: FullSheet[], open = activeSheetId(doc)): SheetsChange => ({ kind: 'sheets', sheets, expected: clone(sheetList(doc)), activeSheetId: open });
/** A new tab is a settings sheet, and blank: no column, no Master row (owner, December 14, 2026: "new sheets should be blank"). */
export function addSheet(doc: FsDocument, id: string, name: string): SheetsChange {
  return sheetsChange(doc, [...clone(sheetList(doc)), { id, name: name.trim(), kind: 'channels', orientation: 'rows', view: withNoColumns(channelDefault(), 'channel') }], id);
}
export function renameSheet(doc: FsDocument, sheetId: string, name: string): SheetsChange | null {
  const list = clone(sheetList(doc)), sheet = list.find(item => item.id === sheetId);
  if (!sheet || isFixed(sheet)) return null;
  sheet.name = name.trim();
  return sheetsChange(doc, list);
}
export const setOrientation = (doc: FsDocument, sheetId: string, orientation: Orientation): SheetsChange => sheetsChange(doc, clone(sheetList(doc)).map(sheet => sheet.id === sheetId ? { ...sheet, orientation } : sheet));
export function removeSheet(doc: FsDocument, sheetId: string): SheetsChange | null {
  const list = clone(sheetList(doc)), index = list.findIndex(sheet => sheet.id === sheetId);
  if (index < 0 || isFixed(list[index]!)) return null;
  const open = activeSheetId(doc);
  return sheetsChange(doc, list.filter(sheet => sheet.id !== sheetId), open === sheetId ? (list[index + 1] ?? list[index - 1])!.id : open);
}
/** Setup stays first. Settings sheets can be put in any order after it. */
export function moveSheet(doc: FsDocument, sheetId: string, beforeId: string | null): SheetsChange | null {
  const list = clone(sheetList(doc)), sheet = list.find(item => item.id === sheetId);
  if (!sheet || isFixed(sheet) || sheetId === beforeId) return null;
  const rest = list.filter(item => item !== sheet), fixed = rest.filter(isFixed).length;
  const index = beforeId ? rest.findIndex(item => item.id === beforeId) : -1;
  rest.splice(index < 0 ? rest.length : Math.max(index, fixed), 0, sheet);
  return same(rest.map(item => item.id), list.map(item => item.id)) ? null : sheetsChange(doc, rest);
}
function validateSheets(doc: FsDocument): void {
  if (!Array.isArray(doc.sheets) || doc.sheets.length < 1 || doc.sheets.length > maxSheets) throw Error('Use up to ' + maxSheets + ' tabs.');
  const ids = new Set<string>(), names = new Set<string>();
  for (const sheet of doc.sheets) {
    if (!sheet || typeof sheet.id !== 'string' || !sheet.id || ids.has(sheet.id)) throw Error('Invalid tab identity.');
    const name = typeof sheet.name === 'string' ? sheet.name.trim() : '';
    if (!name || name.length > 64 || names.has(name.toLowerCase())) throw Error('Each tab needs its own name of up to 64 characters.');
    if (!['rows', 'columns'].includes(sheet.orientation) || !['setup', 'channels'].includes(sheet.kind)) throw Error('Invalid tab layout.');
    ids.add(sheet.id); names.add(name.toLowerCase());
  }
  if (doc.sheets[0]!.kind !== 'setup' || doc.sheets.slice(1).some(isFixed)) throw Error('Setup is the first tab.');
  if (!ids.has(doc.activeSheetId)) throw Error('The open tab is missing.');
  for (const sheet of doc.sheets) validateView(sheet.id === doc.activeSheetId ? doc.view : sheet.view!, scopeOf(sheet.kind));
}
export const autoSendOn = (doc?: { autoSend?: boolean }): boolean => doc?.autoSend === true;
export const masterSynced = (doc?: { masterSync?: boolean }): boolean => doc?.masterSync === true;
/** The channel rows a sheet's Master rows edit: the open sheet's own, or the shared one while the sheets are synced. */
export const masterSelection = (doc?: FsDocument, sheetId?: string): string[] => !doc ? [] : masterSynced(doc) ? doc.master ?? [] : doc.masters?.[sheetId ?? activeSheetId(doc)] ?? [];
export const masterState = (doc: FsDocument): MasterState => ({ sync: masterSynced(doc), shared: [...(doc.master ?? [])], sheets: clone(doc.masters ?? {}) });
/** A new Master selection for a sheet, or for every sheet while they are synced. */
export const masterChange = (doc: FsDocument, selected: string[], sheetId = activeSheetId(doc)): Extract<Mutation, { kind: 'master' }> => ({ kind: 'master', selected, expected: masterSelection(doc, sheetId), sheetId });
/**
 * Sync Master selection, on or off, as one undo step. On: every sheet takes the selection of the sheet it was switched on
 * from. Off: each settings sheet keeps the shared selection as its own, and they go their own ways from there.
 */
export function masterSyncChange(doc: FsDocument, sync: boolean, sheetId = activeSheetId(doc)): Extract<Mutation, { kind: 'master-sync' }> | null {
  const expected = masterState(doc);
  if (sync === expected.sync) return null;
  const next: MasterState = sync ? { sync, shared: masterSelection(doc, sheetId), sheets: expected.sheets } : { sync, shared: [], sheets: Object.fromEntries(doc.sheets.filter(sheet => !isFixed(sheet)).map(sheet => [sheet.id, [...expected.shared]])) };
  return { kind: 'master-sync', next, expected };
}

/**
 * The plan's schema version, as the manifest declares it. Version 1 (the installed module, before the page kit) drew a tab's
 * saved text size s as s pixel text, and 13 when none was saved; it drew saved widths and heights at their own pixels.
 * Version 2 gives the size to Hubble, which draws the cells at it in whole pixels, and at Hubble's own 12 when there is none.
 * Widths and heights mean the same in both.
 */
export const PLAN_VERSION = 3;
/**
 * Plan 2 to 3 (owner, December 14, 2026): there is no Master tab. Every settings sheet can have a Master row over any of its
 * sections, and keeps its own Master selection. The Master tab becomes a settings sheet named "Sheet 1" (the owner's name for
 * it; the next free number if a sheet has that name) with its columns as they were, a Master row over every section, as the
 * tab had, and the plan's selection as its own. The other sheets start with no Master row. Nothing else changes.
 */
export function masterToSheet(doc: FsDocument): FsDocument {
  const sheets = doc.sheets as (Omit<Sheet, 'kind'> & { kind: string })[], at = sheets.findIndex(sheet => sheet.kind === 'master');
  if (at < 0) return doc;
  const taken = new Set(sheets.filter((_, index) => index !== at).map(sheet => String(sheet.name).trim().toLowerCase()));
  let number = 1; while (taken.has('sheet ' + number)) number++;
  const tab = sheets[at]!, open = doc.activeSheetId === tab.id, every = groupsOf('channel').map(group => group.id);
  const { master: selected, ...rest } = doc;
  return {
    ...rest, view: open ? { ...doc.view, master: every } : doc.view,
    sheets: sheets.map((sheet, index) => (index !== at ? sheet : { ...sheet, kind: 'channels', name: 'Sheet ' + number, ...(open || !sheet.view ? {} : { view: { ...sheet.view, master: every } }) }) as Sheet),
    ...(Array.isArray(selected) && selected.length ? { masters: { [tab.id]: [...selected] } } : {}),
  };
}
/** The text size version 1 drew when a tab had none saved. */
export const VERSION_1_TEXT_SIZE = 13;
/**
 * One tab's layout from version 1 to 2, so it draws as it did: a saved size stays that size, kept from 9 to 24, and a tab with
 * none saved takes 13, the size version 1 drew for it. Saved widths and heights stay as they are, kept inside the sizes a
 * layout accepts (validateView). Widths and heights the operator never set stay Hubble's and the setting's own.
 */
export function migrateView(view: View): View {
  const keep = (value: number, least: number, most: number) => Math.min(most, Math.max(least, Math.round(value)));
  const each = (sizes: Record<string, number> | undefined, least: number, most: number) => Object.fromEntries(Object.entries(sizes ?? {}).map(([id, size]) => [id, keep(size, least, most)]));
  const saved = typeof view.textSize === 'number' && Number.isFinite(view.textSize) ? view.textSize : VERSION_1_TEXT_SIZE;
  return {
    ...view, textSize: keep(saved, 9, 24),
    widths: each(view.widths, 44, 800), rowHeights: each(view.rowHeights, 28, 200),
    ...(view.cameraWidths ? { cameraWidths: each(view.cameraWidths, 72, 800) } : {}),
    ...(view.settingHeights ? { settingHeights: each(view.settingHeights, 28, 200) } : {}),
    ...(view.settingLabelWidth !== undefined ? { settingLabelWidth: keep(view.settingLabelWidth, 120, 800) } : {}),
  };
}
/** The pure document migration Hubble runs when this package is chosen over an older one: every tab's layout, open or not. */
export function migratePlan(input: { id: string; fromVersion: number; toVersion: number; value: unknown }): FsDocument {
  if (input.id !== 'fshdr-plan' || ![1, 2].includes(input.fromVersion) || input.toVersion !== PLAN_VERSION) throw Error('The FS-HDR plan can’t be moved from version ' + input.fromVersion + ' to ' + input.toVersion + '.');
  const doc = input.value as FsDocument;
  if (!doc || typeof doc !== 'object' || !doc.view || !Array.isArray(doc.sheets)) throw Error('The FS-HDR plan can’t be read.');
  const sized = input.fromVersion > 1 ? doc : { ...doc, view: migrateView(doc.view), sheets: doc.sheets.map(sheet => sheet.view ? { ...sheet, view: migrateView(sheet.view) } : sheet) };
  return validateDocument(masterToSheet(sized));
}

export function validateDocument(value: unknown): FsDocument {
  const doc = value as FsDocument;
  if (!doc || doc.version !== 1 || !Array.isArray(doc.units) || doc.units.length > maxUnits) throw Error('Use up to ' + maxUnits + ' FS-HDRs.');
  const ids = new Set<string>();
  for (const unit of doc.units) {
    if (!unit || typeof unit.id !== 'string' || !unit.id || unit.id.includes('#') || unit.id === masterRowId || ids.has(unit.id) || !unit.values || typeof unit.values !== 'object') throw Error('Invalid FS-HDR identity.');
    ids.add(unit.id);
    for (const [id, text] of Object.entries(unit.values)) { const issue = validateValue('unit', id, text); if (issue) throw Error(issue); }
    if (unit.cleared !== undefined) {
      if (!unit.cleared || typeof unit.cleared !== 'object' || Array.isArray(unit.cleared)) throw Error('Invalid kept name.');
      for (const [fieldId, text] of Object.entries(unit.cleared)) { const issue = typeof text !== 'string' || !text ? 'Invalid kept name.' : validateValue('unit', clearedFrom(fieldId), text); if (issue) throw Error(issue); }
    }
    if (unit.followFirst !== undefined && (!Array.isArray(unit.followFirst) || new Set(unit.followFirst).size !== unit.followFirst.length || unit.followFirst.some(fieldId => typeof fieldId !== 'string' || followField(followFrom(fieldId)) === undefined))) throw Error('Invalid name to follow.');
    for (const [channel, values] of Object.entries(unit.channels ?? {})) {
      if (!/^[0-4]$/.test(channel) || !values || typeof values !== 'object') throw Error('Invalid channel.');
      for (const [id, text] of Object.entries(values)) { const issue = validateValue('channel', id, text); if (issue) throw Error(issue); }
    }
  }
  validateSheets(doc);
  if (doc.autoSend !== undefined && typeof doc.autoSend !== 'boolean') throw Error('Invalid send mode.');
  if (doc.adopted !== undefined && typeof doc.adopted !== 'boolean') throw Error('Invalid plan.');
  const selection = (value: unknown) => Array.isArray(value) && value.length <= maxUnits * 4 && value.every(id => typeof id === 'string');
  if (doc.master !== undefined && !selection(doc.master)) throw Error('Invalid Master selection.');
  if (doc.masterSync !== undefined && typeof doc.masterSync !== 'boolean') throw Error('Invalid Master selection.');
  if (doc.masters !== undefined && (!doc.masters || typeof doc.masters !== 'object' || Array.isArray(doc.masters) || Object.keys(doc.masters).length > maxSheets || !Object.values(doc.masters).every(selection))) throw Error('Invalid Master selection.');
  if (JSON.stringify(doc).length > 220000) throw Error('This FS-HDR plan exceeds the workspace document limit.');
  return withoutStrayKept(doc);
}
/**
 * A kept name is only ever beside its blank (decision 39), and applyMutation keeps it so. The plan's version did not change
 * with it, so a 2.6.0 without decision 39 (Hubble-Modules 3be0104) opens the plan, keeps the field through its own edits and
 * never looks after it: a name typed over a blank there leaves the name kept at the clear beside a name that is not blank.
 * Such a kept name is dropped when the plan is read, so it never travels on in an export or comes back with a later blank.
 * A `followFirst` mark (decision 45) is likewise dropped beside a name that is not blank, and beside a kept name, which that
 * version, or the last one, may have put there since: the name kept is the later word on that blank.
 * The plan it was read from is not changed.
 */
function withoutStrayKept(doc: FsDocument): FsDocument {
  const follows = (unit: Unit, fieldId: string) => isBlankField(unit, fieldId) && !unit.cleared?.[fieldId];
  const stray = (unit: Unit) => (!!unit.cleared && Object.keys(unit.cleared).some(fieldId => !isBlankField(unit, fieldId))) || (!!unit.followFirst && (!unit.followFirst.length || unit.followFirst.some(fieldId => !follows(unit, fieldId))));
  if (!doc.units.some(stray)) return doc;
  return { ...doc, units: doc.units.map(unit => {
    if (!stray(unit)) return unit;
    const { cleared, followFirst, ...rest } = unit, kept = Object.fromEntries(Object.entries(cleared ?? {}).filter(([fieldId]) => isBlankField(unit, fieldId)));
    const following = (followFirst ?? []).filter(fieldId => follows(unit, fieldId));
    return { ...rest, ...(Object.keys(kept).length ? { cleared: kept } : {}), ...(following.length ? { followFirst: following } : {}) };
  }) };
}
export function applyMutation(before: FsDocument, operation: Mutation): FsDocument {
  const next = clone(before);
  if (operation.kind === 'edit') {
    if (!Array.isArray(operation.edits) || !operation.edits.length || operation.edits.length > 10000) throw Error('Invalid edit batch.');
    const addresses = new Set<string>();
    for (const edit of operation.edits) {
      const { unitId, channel } = parseRowId(edit.rowId), unit = next.units.find(u => u.id === unitId);
      if (!unit) throw Error('The FS-HDR was removed before this edit saved.');
      const key = edit.rowId + '/' + edit.columnId;
      if (addresses.has(key)) throw Error('A batch contains the same cell twice.');
      addresses.add(key);
      // Another window may have saved this very value already, which is no conflict.
      const current = valueOf(next, edit.rowId, edit.columnId);
      if (current !== edit.expected && current !== edit.value) throw Error('This cell changed in another editor. Your draft is retained.');
      const issue = validateValue(channel === null ? 'unit' : 'channel', edit.columnId, edit.value); if (issue) throw Error(issue);
      const blank = edit.blank === true && channel === null && (labelFieldIds as readonly string[]).includes(edit.columnId);
      if (edit.blank !== undefined && (!blank || edit.value)) throw Error('Only an input label can be kept blank.');
      // A name kept beside a blank (decision 39) is in the unit's `cleared`, not its values.
      const kept = channel === null ? clearedField(edit.columnId) : undefined;
      if (kept !== undefined) { if (edit.value) (unit.cleared ??= {})[kept] = edit.value; else if (unit.cleared) delete unit.cleared[kept]; continue; }
      // So is a blank that gives way to the first name a new unit reports (decision 45), in its `followFirst`.
      const follows = channel === null ? followField(edit.columnId) : undefined;
      if (follows !== undefined) { unit.followFirst = blankableFields.filter(fieldId => fieldId === follows ? !!edit.value : unit.followFirst?.includes(fieldId)); continue; }
      const values = channel === null ? unit.values : ((unit.channels ??= {})[String(channel)] ??= {});
      if (edit.value || blank || (channel === null && (planFields as readonly string[]).includes(edit.columnId))) values[edit.columnId] = edit.value; else delete values[edit.columnId];
      if (channel !== null && !Object.keys(values).length) { delete unit.channels![String(channel)]; if (!Object.keys(unit.channels!).length) delete unit.channels; }
    }
    // A name kept beside a blank, and a blank's `followFirst` mark, go when the name is no longer blank (decisions 39 and 45).
    // A kept name is the name of the unit at the row, so a new address on a real unit, or a switch between a simulated unit
    // and a real one, is another unit (anotherUnit), unless the row reached none before (no address, or one an earlier row
    // has), whose names its blanks wait for (decision 43). Another unit's own name is not a rename: each blank of the row gives way
    // to the first name the new unit reports (decision 45), so its kept name goes and it is marked to follow. The page names
    // both in the edit that puts the other unit there (anotherUnitEdits), so its Undo puts them back; a blank an edit names
    // either of is left as the edit has it. A new operating mode, from the unit or chosen in Setup, makes Ch 1's label another
    // of the unit's settings (Vid1's Channel Name in HD/SD 4 Ch, Vid0's in 4K/UHD 1 Ch), so the input labels kept for the row
    // go too, and the FS-HDR name's stays; a label marked to follow stays marked.
    for (const unitId of new Set(operation.edits.map(edit => parseRowId(edit.rowId).unitId))) {
      const unit = next.units.find(u => u.id === unitId)!, was = before.units.find(u => u.id === unitId)!;
      const remoded = plannedMode(unit) !== plannedMode(was), moved = anotherUnit(before, was, unit);
      const named = new Set(operation.edits.filter(edit => edit.rowId === unitId).map(edit => blankNoteField(edit.columnId)));
      for (const fieldId of blankableFields) {
        const blank = isBlankField(unit, fieldId), follow = moved && blank && !named.has(fieldId);
        if (unit.cleared && (follow || (remoded && fieldId !== 'unit-name') || !blank)) delete unit.cleared[fieldId];
        if ((follow || !blank) && (follow !== !!unit.followFirst?.includes(fieldId))) unit.followFirst = blankableFields.filter(item => item === fieldId ? follow : unit.followFirst?.includes(item));
      }
      if (unit.cleared && !Object.keys(unit.cleared).length) delete unit.cleared;
      if (unit.followFirst && !unit.followFirst.length) delete unit.followFirst;
    }
  } else if (operation.kind === 'view') {
    const sheetId = operation.sheetId ?? activeSheetId(next);
    if (operation.inPlace && sheetId !== activeSheetId(next)) {
      const sheet = next.sheets.find(item => item.id === sheetId);
      if (!sheet) throw Error('This tab was removed before the change saved.');
      if (!same(sheet.view, operation.expected)) throw Error('The column layout changed in another editor.');
      sheet.view = clone(operation.view);
    } else {
      openSheet(next, sheetId);
      if (!same(next.view, operation.expected)) throw Error('The column layout changed in another editor.');
      next.view = clone(operation.view);
    }
  } else if (operation.kind === 'select-sheet') {
    openSheet(next, operation.sheetId);
  } else if (operation.kind === 'sheets') {
    if (!same(sheetList(next), operation.expected)) throw Error('The tabs changed in another editor.');
    putSheets(next, clone(operation.sheets), operation.activeSheetId ?? activeSheetId(next));
    // A sheet that is gone takes its Master selection with it. Undo brings the sheet back with none selected.
    if (next.masters) { for (const sheetId of Object.keys(next.masters)) if (!next.sheets.some(sheet => sheet.id === sheetId)) delete next.masters[sheetId]; if (!Object.keys(next.masters).length) delete next.masters; }
  } else if (operation.kind === 'units') {
    for (const unit of operation.remove) { const row = next.units.find(u => u.id === unit.id); if (!row || !same(row, unit)) throw Error('An FS-HDR changed before it could be removed.'); }
    const gone = new Set(operation.remove.map(unit => unit.id));
    next.units = next.units.filter(unit => !gone.has(unit.id));
    for (const unit of operation.add) { if (next.units.some(row => row.id === unit.id)) throw Error('This FS-HDR is already in the plan.'); next.units.push(clone(unit)); }
    if (next.master) next.master = next.master.filter(id => !gone.has(parseRowId(id).unitId));
    for (const [sheetId, selected] of Object.entries(next.masters ?? {})) next.masters![sheetId] = selected.filter(id => !gone.has(parseRowId(id).unitId));
  } else if (operation.kind === 'auto-send') {
    if (typeof operation.autoSend !== 'boolean' || typeof operation.expected !== 'boolean') throw Error('Invalid send mode.');
    if (autoSendOn(next) !== operation.expected) throw Error('The send mode was changed in another editor.');
    next.autoSend = operation.autoSend;
  } else if (operation.kind === 'master') {
    const sheetId = operation.sheetId ?? activeSheetId(next);
    if (!next.sheets.some(sheet => sheet.id === sheetId && !isFixed(sheet))) throw Error('This tab was removed before the change saved.');
    if (!same(masterSelection(next, sheetId), operation.expected)) throw Error('The Master selection changed in another editor.');
    if (masterSynced(next)) next.master = [...new Set(operation.selected)]; else (next.masters ??= {})[sheetId] = [...new Set(operation.selected)];
  } else if (operation.kind === 'master-sync') {
    if (!same(masterState(next), operation.expected)) throw Error('The Master selection changed in another editor.');
    const live = new Set(next.sheets.filter(sheet => !isFixed(sheet)).map(sheet => sheet.id)), state = operation.next;
    if (!state || typeof state.sync !== 'boolean' || !Array.isArray(state.shared) || !state.sheets || typeof state.sheets !== 'object') throw Error('Invalid Master selection.');
    next.masterSync = state.sync; next.master = [...new Set(state.shared)];
    next.masters = Object.fromEntries(Object.entries(state.sheets).filter(([sheetId]) => live.has(sheetId)).map(([sheetId, selected]) => [sheetId, [...new Set(selected)]]));
    if (!next.master.length) delete next.master;
    if (!Object.keys(next.masters).length) delete next.masters;
  } else throw Error('Unknown edit operation.');
  return validateDocument(next);
}
export function visibleFields(view: View, scope: Scope): Field[] {
  const all = groupsOf(scope);
  return [...view.order, ...all.map(g => g.id).filter(id => !view.order.includes(id))].filter(id => !view.hiddenGroups?.includes(id)).flatMap(id => {
    const group = groupById.get(id)!;
    const order = [...(view.fields[id] ?? []), ...group.fields.map(f => f.id).filter(f => !view.fields[id]?.includes(f))];
    return order.filter(f => !view.hidden.includes(f) && (view.expanded[id] || (view.collapsed[id] ?? group.collapsed).includes(f))).map(f => fieldById.get(f)!);
  });
}
/** The settings any tab can show without another read: every section on a tab, whole, so expanding one needs nothing more. */
export function watchedFieldIds(doc: FsDocument): { unit: string[]; channel: string[] } {
  const found = { unit: new Set<string>([nameField.id, ...labelFieldIds]), channel: new Set<string>() };
  for (const sheet of sheetList(doc)) {
    const scope = scopeOf(sheet.kind);
    for (const field of visibleFields({ ...sheet.view, expanded: Object.fromEntries(groupsOf(scope).map(g => [g.id, true])) }, scope)) found[scope].add(field.id);
  }
  for (const unit of doc.units) {
    for (const id of Object.keys(unit.values)) if (fieldById.has(id)) found.unit.add(id);
    for (const values of Object.values(unit.channels ?? {})) for (const id of Object.keys(values)) found.channel.add(id);
  }
  return { unit: [...found.unit], channel: [...found.channel] };
}
/** One pointer gesture changes only its field/section preferences, in one layout transaction. */
export function withColumnVisibility(view: View, changes: readonly { id: string; visible: boolean }[]): View {
  const next = clone(view);
  for (const { id, visible } of changes) {
    if (groupById.has(id)) {
      next.hiddenGroups = (next.hiddenGroups ?? []).filter(group => group !== id);
      if (!visible) next.hiddenGroups.push(id);
      continue;
    }
    const field = fieldById.get(id); if (!field) throw Error('Unknown column.');
    const group = groupById.get(field.group)!;
    next.hidden = next.hidden.filter(item => item !== id);
    // A section that is off shows none of its settings, so ticking one brings the section back with just that setting.
    if (next.hiddenGroups?.includes(group.id)) {
      if (!visible) continue;
      next.collapsed[group.id] = [id]; next.expanded[group.id] = false;
      next.hiddenGroups = next.hiddenGroups.filter(item => item !== group.id);
      continue;
    }
    if (!next.expanded[group.id]) {
      const compact = next.collapsed[group.id] ?? group.collapsed;
      next.collapsed[group.id] = visible ? [...new Set([...compact, id])] : compact.filter(item => item !== id);
    } else if (!visible) next.hidden.push(id);
    if (visible) next.hiddenGroups = next.hiddenGroups?.filter(item => item !== group.id);
  }
  return next;
}
/**
 * Column sections: each change is a column's own Show tick, whatever its section's collapse.
 * A section with every column off is switched off, so its values aren't read from the units;
 * ticking one of its columns brings it back with just the ticked ones.
 */
export function withSectionVisibility(view: View, changes: readonly { id: string; visible: boolean }[]): View {
  const next = clone(view);
  let off = [...(next.hiddenGroups ?? [])];
  const touched = new Set<string>();
  for (const { id, visible } of changes) {
    const field = fieldById.get(id); if (!field) throw Error('Unknown column.');
    const group = groupById.get(field.group)!; touched.add(group.id);
    if (off.includes(group.id)) {
      if (!visible) continue;
      off = off.filter(item => item !== group.id);
      next.hidden = [...new Set([...next.hidden, ...group.fields.map(f => f.id).filter(f => f !== id)])];
      continue;
    }
    next.hidden = next.hidden.filter(item => item !== id);
    if (!visible) next.hidden.push(id);
  }
  for (const id of touched) {
    const group = groupById.get(id)!;
    if (off.includes(id) || !group.fields.every(f => next.hidden.includes(f.id))) continue;
    off.push(id);
    next.hidden = next.hidden.filter(item => fieldById.get(item)?.group !== id);
  }
  next.hiddenGroups = off;
  return next;
}
/** Column sections: When collapsed ticks, which columns a collapsed section keeps on screen. */
export function withShownWhenCollapsed(view: View, changes: readonly { id: string; shownWhenCollapsed: boolean }[]): View {
  const next = clone(view);
  for (const { id, shownWhenCollapsed } of changes) {
    const field = fieldById.get(id); if (!field) throw Error('Unknown column.');
    const kept = next.collapsed[field.group] ?? [...groupById.get(field.group)!.collapsed];
    next.collapsed[field.group] = shownWhenCollapsed ? [...new Set([...kept, id])] : kept.filter(item => item !== id);
  }
  return next;
}
/** Takes every optional column off a tab. Anything ticked afterwards shows on its own. */
export function withNoColumns(view: View, scope: Scope): View {
  const next = clone(view);
  next.hiddenGroups = groupsOf(scope).map(group => group.id);
  next.collapsed = everyGroup(scope, () => []) as Record<string, string[]>;
  next.expanded = everyGroup(scope, () => false) as Record<string, boolean>;
  return next;
}
/** The Master selection as a sync change leaves it, which its Undo expects to find. */
const masterStateAfter = (before: FsDocument, operation: Extract<Mutation, { kind: 'master-sync' }>): MasterState => masterState(applyMutation(before, operation));
export function inverse(before: FsDocument, operation: Mutation): Mutation {
  // A blank input label and one with nothing staged both read as empty: `blank` says which one Undo puts back.
  if (operation.kind === 'edit') return { kind: 'edit', edits: operation.edits.map(({ blank: _blank, restore: _restore, ...e }) => ({ ...e, expected: e.value, value: valueOf(before, e.rowId, e.columnId), ...(isBlank(before, e.rowId, e.columnId) ? { blank: true as const } : {}) })) };
  if (operation.kind === 'view') return { kind: 'view', sheetId: operation.sheetId ?? activeSheetId(before), view: clone(operation.expected), expected: clone(operation.view), ...(operation.inPlace ? { inPlace: true as const } : {}) };
  if (operation.kind === 'select-sheet') return { kind: 'select-sheet', sheetId: activeSheetId(before) };
  // A change from a tab's own window leaves the open tab alone, and so does undoing it.
  if (operation.kind === 'sheets') return { kind: 'sheets', sheets: clone(operation.expected), expected: clone(operation.sheets), ...(operation.activeSheetId === undefined ? {} : { activeSheetId: activeSheetId(before) }) };
  if (operation.kind === 'units') return { kind: 'units', add: clone(operation.remove), remove: clone(operation.add) };
  if (operation.kind === 'auto-send') return { kind: 'auto-send', autoSend: operation.expected, expected: operation.autoSend };
  if (operation.kind === 'master-sync') return { kind: 'master-sync', next: clone(operation.expected), expected: masterStateAfter(before, operation) };
  return { kind: 'master', selected: [...operation.expected], expected: [...operation.selected], sheetId: operation.sheetId ?? activeSheetId(before) };
}
