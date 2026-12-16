import { validateDefaults } from '../defaults-model.js';
import { json, object, validatePlan, validIp, type RecordValue } from '../model.js';
import type { ShowPlan } from './types.js';

// A saved plan is read by every part of the module and may come from a file, so it is checked whole before it is used.
export const planCapacity = { cameras: 512, controllers: 128, removals: 512, extraLans: 7 } as const;
const id = /^[A-Za-z0-9_.:-]{1,160}$/;
const fail = (why: string): never => { throw new Error('Invalid configuration: ' + why); };
const short = (value: unknown, limit = 160) => typeof value === 'string' && value.length <= limit;
const prefixed = (value: unknown) => { const [ip = '', prefix = ''] = String(value ?? '').split('/'); return validIp(ip) && /^\d{1,2}$/.test(prefix) && Number(prefix) <= 32; };
const textMap = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, text]) => id.test(key) && short(text));
/** Copies that lead back to themselves would never be made, and never end. */
function loops(links: Record<string, string>) {
  return Object.keys(links).some(start => { const seen = new Set<string>(); for (let at: string | undefined = start; at !== undefined; at = links[at]) { if (seen.has(at)) return true; seen.add(at); } return false; });
}
export function validateShow(value: unknown): ShowPlan {
  const data = object(value);
  if (data.formatVersion !== 2) fail('it was saved by another version of this module');
  for (const list of ['cameras', 'controllers', 'removals', 'waiting', 'history'] as const) if (!Array.isArray(data[list])) fail(list + ' is missing');
  const { cameras, controllers, removals } = data as { cameras: RecordValue[]; controllers: RecordValue[]; removals: RecordValue[] };
  if (cameras.length > planCapacity.cameras || controllers.length > planCapacity.controllers || removals.length > planCapacity.removals) fail('there are too many rows');
  for (const rows of [cameras, controllers]) if (rows.some(row => !row || !id.test(String(row.id))) || new Set(rows.map(row => row.id)).size !== rows.length) fail('two rows have one id');
  const known = new Set(controllers.map(row => row.id)), sheet = new Map(cameras.map(row => [row.id, row]));
  for (const row of controllers) {
    if (!['RIO', 'RCP', 'Gateway'].includes(row.kind) || typeof row.serial !== 'string' || row.serial.length > 160) fail('a controller has no kind or serial');
    if (row.kind === 'RIO' && !row.serial) fail('a RIO has no serial');
    if (row.name !== undefined && !short(row.name) || row.number !== undefined && (!Number.isInteger(row.number) || row.number < 1 || row.number > 999)) fail('a controller’s name or number');
    if (row.lanIp !== undefined && !short(row.lanIp) || !Array.isArray(row.extraLans) || row.extraLans.length > planCapacity.extraLans || row.extraLans.some((lan: RecordValue) => !short(lan?.id) || !short(lan?.address))) fail('a controller’s LAN IPs');
    for (const field of ['hubbleIp', 'remiIp']) if (row[field] !== undefined && !validIp(String(row[field]))) fail('a controller’s connection IP');
    if (row.confirmed !== null && (!Array.isArray(object(row.confirmed).lans) || row.confirmed.lans.some((lan: RecordValue) => !short(lan?.key) || !prefixed(lan?.address)))) fail('what a controller confirmed');
  }
  if (new Set(controllers.filter(row => row.serial).map(row => row.serial.toUpperCase())).size !== controllers.filter(row => row.serial).length) fail('one controller is listed twice');
  for (const row of cameras) {
    if (!short(row.number, 8) || !short(row.name) || !['RIO', 'RCP', 'Master', ''].includes(row.type) || typeof row.controller !== 'string' || typeof row.master !== 'boolean' || !Array.isArray(row.rcps) || !row.settings || typeof row.settings !== 'object') fail('a camera row');
    if (row.controller && !known.has(row.controller)) fail('a camera is on a controller that isn’t there');
    if (row.controller && (controllers.find(item => item.id === row.controller)!.kind === 'RIO') !== (row.type === 'RIO')) fail('a camera’s Type and controller don’t agree');
    if (row.rcps.some((item: unknown) => typeof item !== 'string' || !known.has(item))) fail('a camera is copied to a controller that isn’t there');
    if (row.customLinks !== undefined && (!textMap(row.customLinks) || loops(row.customLinks))) fail('a camera’s copies');
    if (row.shareWith !== undefined) for (const seen = new Set([row.id]), at = { row: row as RecordValue | undefined }; at.row?.shareWith; at.row = sheet.get(at.row.shareWith)) { if (seen.has(at.row.shareWith)) fail('cameras share in a circle'); seen.add(at.row.shareWith); }
    if (row.confirmed !== null) {
      const confirmed = object(row.confirmed);
      if (!short(confirmed.controller) || !short(confirmed.key) || !confirmed.values || typeof confirmed.values !== 'object' || !textMap(confirmed.links) || !textMap(confirmed.copies) || loops(confirmed.links)) fail('what was confirmed of a camera');
    }
  }
  const master = object(data.master);
  if (typeof master.id !== 'string' || typeof master.autoAdd !== 'boolean') fail('the Master');
  if (removals.some(row => !short(row?.controller) || !short(row?.key) || !textMap(row?.copies))) fail('what is to be deleted');
  if (data.waiting.some((item: unknown) => !short(item)) || data.history.length > 1000 || data.history.some((row: RecordValue) => !short(row?.at, 40) || !short(row?.text, 400) || !short(row?.by))) fail('the history');
  if (!textMap(object(data.aliases)) || Object.keys(object(data.aliases)).length > 512) fail('the aliases');
  if (JSON.stringify(data).length > 2_000_000) fail('it is too large');
  // The parts that are as they were before format 2 are checked by what checked them then.
  const rest = validatePlan({ formatVersion: 1, devices: [], cameras: [], lans: [], uiState: data.uiState ?? null, cameraLogins: data.cameraLogins, savedDevices: data.savedDevices, panelPresets: data.panelPresets });
  const defaults = validateDefaults(data.defaults);
  return json({ ...data, master: { id: known.has(master.id) ? master.id : '', autoAdd: master.autoAdd }, aliases: object(data.aliases), uiState: rest.uiState, defaults, cameraLogins: rest.cameraLogins, savedDevices: rest.savedDevices, panelPresets: rest.panelPresets }) as unknown as ShowPlan;
}
