import type { RecordValue } from '../model.js';
import { settle } from './edits.js';
import { historyLimit, type PlanCamera, type PlanController, type Removal, type ShowPlan } from './types.js';

// The page can be open in two places. A copy that saves after the other did puts what it changed onto the saved plan:
// - a field only one of them changed takes that change, and one both changed keeps this copy's, which is told;
// - a row either removed stays removed;
// - what a controller confirmed is taken from the saved plan, which the worker wrote.
// Before format 2 a value that was empty and one that wasn't there were one and the same, which lost a REMI circle turned
// off (Dec 15, 2026). Here only a field left out and one that is undefined are.
export interface MergeConflict { id: string; fields: string[]; removed: boolean }
function text(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(text).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => JSON.stringify(key) + ':' + text(item)).join(',') + '}';
  return JSON.stringify(value) ?? 'undefined';
}
export const samePlans = (a: unknown, b: unknown) => text(a) === text(b);
const receipts = new Set(['confirmed', 'info', 'journal']);
const isRecord = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value);
/** The page's look: each setting on its own, however deep, and this copy's where both changed one. */
function layouts(base: RecordValue, mine: RecordValue, theirs: RecordValue): RecordValue {
  const out: RecordValue = {};
  for (const field of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const b = base[field], m = mine[field], t = theirs[field], value = samePlans(m, b) ? t : samePlans(t, b) ? m : isRecord(m) && isRecord(t) ? layouts(isRecord(b) ? b : {}, m, t) : m;
    if (value !== undefined) out[field] = value;
  }
  return out;
}
/** Lists of rows that name themselves: what each copy added, changed or removed is kept. */
const lists: Record<string, string> = { cameraLogins: 'model', savedDevices: 'serial', panelPresets: 'id' };
function listByKey(base: unknown, mine: unknown, theirs: unknown, key: string): RecordValue[] {
  const rows = (value: unknown) => Array.isArray(value) ? value as RecordValue[] : [], by = (value: unknown) => new Map(rows(value).map(row => [String(row[key]), row])), was = by(base), own = by(mine), saved = by(theirs), out: RecordValue[] = [];
  for (const [id, row] of saved) { const held = own.get(id), before = was.get(id); if (held) out.push(samePlans(held, before) ? row : held); else if (!before) out.push(row); }
  for (const [id, row] of own) if (!saved.has(id) && !was.has(id)) out.push(row);
  return out;
}
function fieldsOf(base: RecordValue, mine: RecordValue, theirs: RecordValue, path: string, both: string[]): RecordValue {
  const out: RecordValue = {}, deep = (value: unknown) => isRecord(value) ? value : {};
  for (const field of new Set([...Object.keys(theirs), ...Object.keys(mine), ...Object.keys(base)])) {
    const b = base[field], m = mine[field], t = theirs[field], name = path ? path + '.' + field : field;
    const value = samePlans(m, b) ? t : samePlans(t, b) || samePlans(m, t) ? m : receipts.has(field) ? t : field === 'settings' && isRecord(m) && isRecord(t) ? fieldsOf(isRecord(b) ? b : {}, m, t, 'settings', both) : path === '' && field === 'uiState' && isRecord(m) && isRecord(t) ? layouts(deep(b), m, t) : path === '' && field in lists ? listByKey(b, m, t, lists[field]!) : (both.push(name), m);
    if (value !== undefined) out[field] = value;
  }
  return out;
}
function rowsOf<T extends { id: string }>(base: T[], mine: T[], theirs: T[], conflicts: MergeConflict[]): T[] {
  const was = new Map(base.map(row => [row.id, row])), own = new Map(mine.map(row => [row.id, row])), saved = new Set(theirs.map(row => row.id)), out: T[] = [];
  for (const row of theirs) {
    const held = own.get(row.id), before = was.get(row.id);
    if (held) { const both: string[] = []; out.push(fieldsOf(before ?? {}, held, row, '', both) as T); if (both.length) conflicts.push({ id: row.id, fields: both, removed: false }); }
    else if (!before) out.push(row);
  }
  for (const row of mine) if (!saved.has(row.id)) { const before = was.get(row.id); if (!before) out.push(row); else if (!samePlans({ ...row, confirmed: null, info: null }, { ...before, confirmed: null, info: null })) conflicts.push({ id: row.id, fields: [], removed: true }); }
  return out;
}
const removalId = (row: Removal) => row.controller + '\n' + row.key;
const listOf = <T>(base: T[], mine: T[], theirs: T[], key: (row: T) => string): T[] => {
  const was = new Set(base.map(key)), own = new Set(mine.map(key)), saved = new Set(theirs.map(key));
  return [...theirs.filter(row => own.has(key(row)) || !was.has(key(row))), ...mine.filter(row => !saved.has(key(row)) && !was.has(key(row)))];
};
export function mergeShows(base: ShowPlan, mine: ShowPlan, theirs: ShowPlan): { plan: ShowPlan; conflicts: MergeConflict[] } {
  const conflicts: MergeConflict[] = [], { cameras, controllers, removals, waiting, history, ...rest } = mine, plain = ({ cameras: a, controllers: b, removals: c, waiting: d, history: e, ...kept }: ShowPlan) => { void a; void b; void c; void d; void e; return kept; };
  const both: string[] = [], merged = fieldsOf(plain(base), rest, plain(theirs), '', both);
  if (both.some(field => field !== 'uiState')) conflicts.push({ id: 'plan', fields: both.filter(field => field !== 'uiState'), removed: false });
  let sheet = rowsOf<PlanCamera>(base.cameras, cameras, theirs.cameras, conflicts);
  // Each copy gave a different camera one number: the saved one keeps it, and this copy's takes the next that is free.
  const used = new Set<string>(), saved = new Set(theirs.cameras.map(row => row.id));
  for (const row of [...sheet].sort((a, b) => Number(saved.has(b.id)) - Number(saved.has(a.id)))) {
    if (row.number && used.has(row.number)) { let number = 1; while (used.has(String(number)) || sheet.some(other => other.number === String(number))) number++; conflicts.push({ id: row.id, fields: ['number'], removed: false }); sheet = sheet.map(other => other.id === row.id ? { ...other, number: String(number) } : other); used.add(String(number)); }
    else used.add(row.number);
  }
  const events = new Map([...theirs.history, ...history].map(row => [row.at + '\n' + row.text, row]));
  return { conflicts, plan: settle({ ...merged, formatVersion: 2, cameras: sheet, controllers: rowsOf<PlanController>(base.controllers, controllers, theirs.controllers, conflicts),
    removals: listOf(base.removals, removals, theirs.removals, removalId), waiting: listOf(base.waiting, waiting, theirs.waiting, String), history: [...events.values()].sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0).slice(0, historyLimit) } as ShowPlan) };
}
