import { findLensChoice } from '../lens-connection.js';
import { addressParts, baseFromSerial, lensParameters, normalizedLabel, object, validIp, type RecordValue } from '../model.js';
import { normalizeSnapshot, optionEntries, wanRow } from '../normalize.js';
import { dhcpCommand } from '../operations.js';
import { settingUsed, sentFields } from '../plan/status.js';
import type { ConfirmedLan, WanSettings } from '../plan/types.js';
import { isRemiModel, remiEntries, remiLabel, samePeer, type RemiEntry } from '../remi-model.js';
import type { CyanviewClient } from '../transport.js';

// The writes a send makes on a controller. Each looks at what the controller has first and finishes only what isn't there,
// so doing one again is safe, and each ends with the controller's own report of it.
//
// Settings of one element go in one write, and several elements go in one request. On the test RIO (Dec 15, 2026) a write
// is answered in about 25 ms and reported about 400 ms later, so a camera takes 0.5 s this way and took 1.4 s with a wait
// between settings, and a LAN IP takes 1.3 s and took 2.6. One `delete` naming several elements is refused there; a list
// of deletes isn't.

export interface Timing { /** How long a controller may take to report a change. */ reportMs: number; /** And to connect to another for REMI. */ remiMs: number }
/** The controller went away in the middle. What it did is unknown until it answers again. */
export class Lost extends Error {}

/** Waits for the controller to report something. False when it doesn't in time. */
export async function until(client: CyanviewClient, test: (config: RecordValue) => boolean, ms: number, signal: AbortSignal): Promise<boolean> {
  signal.throwIfAborted();
  if (test(client.config)) return true;
  if (!client.connected) throw new Lost('The controller disconnected');
  return new Promise((resolve, reject) => {
    const finish = (end: () => void) => { clearTimeout(timer); stopConfig(); stopDisconnect(); signal.removeEventListener('abort', abort); end(); };
    const abort = () => finish(() => reject(new Error('Operation cancelled')));
    const stopConfig = client.onConfig(config => { if (test(config)) finish(() => resolve(true)); });
    const stopDisconnect = client.onDisconnect(() => finish(() => reject(new Lost('The controller disconnected'))));
    const timer = setTimeout(() => finish(() => resolve(false)), ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}
/** Several requests as one. Each has its own answer. */
export async function together(client: CyanviewClient, requests: RecordValue[], signal: AbortSignal): Promise<{ ok: boolean; value: string }[]> {
  if (!requests.length) return [];
  const reply = await client.request('action', requests.length === 1 ? requests[0] : requests, signal);
  const rows = requests.length === 1 ? [reply] : Array.isArray(reply) ? reply : [];
  return requests.map((_, index) => { const row = rows[index]; return { ok: Array.isArray(row) && row[0] === 'ok', value: Array.isArray(row) ? String(row[1] ?? '') : '' }; });
}
const cameras = (config: RecordValue) => object(config.Camera);
const addresses = (config: RecordValue) => object(config.IP);
const on = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true';

// ----- Cameras -----
/**
 * An element made by an earlier send whose answer never came: one that wasn't there before and nothing knows, that is
 * still blank or is that camera. For a copy, one from the same controller.
 */
export function madeEarlier(config: RecordValue, before: readonly string[], known: ReadonlySet<string>, camera: { number: string; name: string; from?: string }): string | undefined {
  return Object.entries(cameras(config)).find(([key, raw]) => {
    const row = object(raw);
    if (before.includes(key) || known.has(key) || isRemiModel(row.Model) !== !!camera.from) return false;
    const same = String(row.Number) === camera.number && String(row.Name) === camera.name, device = String(object(row.Interface).device ?? '').toLowerCase();
    return camera.from ? same && (!device || device === '(d)' + camera.from.toLowerCase()) : same || !String(row.Name ?? '').trim() && !String(row.Model ?? '').trim();
  })?.[0];
}
export async function createCamera(client: CyanviewClient, signal: AbortSignal): Promise<string> {
  const [made] = await together(client, [{ new: ['CyElement.Camera', ''] }], signal);
  if (!made?.ok || !made.value) throw new Error('did not accept a new camera');
  return made.value;
}
/**
 * Puts a camera's settings on its element and returns them as confirmed. `planned` is the whole camera as the sheet has
 * it. `whole` sends everything it uses. One `made` a moment ago takes its settings before the controller reports it, and
 * waiting for that report first took 0.4 s of every new camera on the test RIO.
 */
export async function setCamera(client: CyanviewClient, serial: string, key: string, planned: RecordValue, fields: readonly string[], whole: boolean, made: boolean, timing: Timing, signal: AbortSignal, so: (part: number) => void = () => undefined): Promise<RecordValue> {
  if (!made && !await until(client, config => !!cameras(config)[key], timing.reportMs, signal)) throw new Error('no longer has this camera');
  const row = () => object(cameras(client.config)[key]), before = structuredClone(row());
  if (isRemiModel(before.Model)) throw new Error('has this camera as a REMI copy');
  const item: RecordValue = { ...planned, lens: String(planned.lens ?? '') || 'None' }, usb = item.model === 'Alpha-USB' || normalizedLabel(item.model) === 'sonyalphausb';
  const sent = whole ? sentFields.filter(field => field === 'number' || field === 'name' || settingUsed(item, field)) : fields, has = (field: string) => (sent as readonly string[]).includes(field);
  if (!String(item.name ?? '').trim()) throw new Error('needs a camera name');
  if (!/^\d+$/.test(String(item.number)) || Number(item.number) < 1) throw new Error('needs a camera number');
  // What a cGate needs was never captured from a real one, so nothing is guessed.
  if (item.lens === 'cmotion cGate' && sent.some(field => field === 'lens' || field === 'lensPort' || field === 'lensIp' || /^(iris|zoom|focus)/.test(field))) throw new Error('can’t be given a cmotion cGate yet');
  const address = String(item.ip ?? '').trim(), port = String(item.port ?? '').trim();
  if (!usb && address && !validIp(address)) throw new Error('needs a valid camera IP');
  if (!usb && port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) throw new Error('needs a camera port from 1 to 65535');
  const expected = new Map<string, { what: string; seen: () => boolean }>();

  // ----- The camera itself -----
  const own: RecordValue = {};
  if (has('model')) {
    const choices = optionEntries(await client.option(key, 'Model', signal)).filter(entry => [entry.label, entry.label.replace(/^Sony\s*-\s*/, '')].some(label => normalizedLabel(label) === normalizedLabel(item.model)));
    const update = object(object(choices[0]?.request).update);
    if (choices.length !== 1 || update.key !== key || typeof object(update.changes).model !== 'string') throw new Error('does not offer ' + (item.model || 'a camera with no model'));
    const label = choices[0]!.label;
    if (normalizedLabel(before.Model) !== normalizedLabel(label)) own.model = update.changes.model;
    expected.set('model', { what: 'Camera type', seen: () => normalizedLabel(row().Model) === normalizedLabel(label) });
  }
  for (const [field, label] of [['number', 'Number'], ['name', 'Name']] as const) if (has(field)) { own[field] = String(item[field]); expected.set(field, { what: label, seen: () => String(row()[label] ?? '') === String(item[field]) }); }
  if (Object.keys(own).length) await client.update(key, own, signal);
  so(.4);

  // ----- Its address and sign-in, on an element of their own that a new model replaces -----
  const network = async () => {
    const writes = new Map<string, RecordValue>();
    for (const [field, label, what] of [['ip', 'IP', 'Camera IP'], ['port', 'Port', 'Port'], ['login', 'Login', 'User name'], ['password', 'Password', 'Password']] as const) {
      if (!has(field) && !(own.model !== undefined && field !== 'port')) continue;
      const value = String(item[field] ?? '').trim();
      // The port a controller loads with a model stands unless someone types one: a blank one took the control off a
      // Burano (Nov 17, 2026).
      if (field === 'port' && !value) continue;
      let mapping: { key: string; property: string };
      try { mapping = await client.mapping(key, label, signal); }
      // A setting this model doesn't have is only a problem when there is something to put in it.
      catch (error) { if (!value && client.connected) continue; throw error; }
      writes.set(mapping.key, { ...writes.get(mapping.key), [mapping.property]: value });
      // A model can take a setting and never list it on the camera, as a Burano does its port. That can't be checked.
      expected.set(field, { what, seen: () => !(label in row()) || String(row()[label] ?? '') === value });
    }
    for (const [element, changes] of writes) await client.update(element, changes, signal);
  };
  if (!usb) await network();
  else if (has('usb')) {
    const wanted = !item.usb || item.usb === 'USB · Automatic' ? '*' : item.usb, choice = optionEntries(await client.option(key, 'Interface', signal)).find(entry => entry.description?.port === wanted);
    if (choice && choice.description?.status !== 'current') await client.action(choice.request, signal);
    if (!choice && wanted !== '*') throw new Error('does not have the USB camera ' + wanted);
    if (choice) expected.set('usb', { what: 'USB', seen: () => String(object(row().Interface).port) === wanted });
  }

  so(.6);

  // ----- Its lens -----
  let lensChanged = false;
  if (has('lens')) {
    const none = item.lens === 'None', label = String(before.LensModel ?? '');
    if (none ? !!label : normalizedLabel(label) !== normalizedLabel(item.lens)) {
      const choice = optionEntries(await client.option(key, 'LensModel', signal)).find(entry => none ? !entry.label || normalizedLabel(entry.label) === 'none' : normalizedLabel(entry.label) === normalizedLabel(item.lens));
      if (choice) { await client.action(choice.request, signal); lensChanged = true; } else if (!none) throw new Error('does not offer the lens ' + item.lens);
    }
    if (!none || lensChanged) expected.set('lens', { what: 'Lens', seen: () => none ? !row().LensModel || normalizedLabel(row().LensModel) === 'none' : normalizedLabel(row().LensModel) === normalizedLabel(item.lens) });
  }
  if (has('lensPort') && item.lens !== 'None' && (!whole || item.lensPort && item.lensPort !== 'None')) {
    const wanted = String(item.lensPort || 'None');
    // The connections are the new lens's own, and a RIO that is still setting a lens up can drop one made meanwhile.
    if (lensChanged) { await until(client, () => expected.get('lens')!.seen(), timing.reportMs, signal); await client.settle(Math.min(300, timing.reportMs), Math.min(1500, timing.reportMs), signal); }
    let connection: RecordValue | undefined;
    const connected = () => connection ? ['device', 'port'].every(part => String(object(row().LensInterface)[part]) === String(connection![part])) : !object(row().LensInterface).port;
    for (let attempt = 0; attempt < 3; attempt++) {
      const choices = optionEntries(await client.option(key, 'LensInterface', signal)), none = wanted === 'None';
      if (none && connected()) break;
      const choice = none ? choices.find(entry => !entry.label || normalizedLabel(entry.label) === 'none') : findLensChoice(serial, wanted, choices);
      if (choice) { connection = none ? undefined : choice.description; if (choice.description?.status !== 'current') await client.action(choice.request, signal); 
        if (await until(client, connected, lensChanged ? Math.min(1500, timing.reportMs) : timing.reportMs, signal)) {
          if (!lensChanged) break;
          // Reported, and still there once the controller has gone quiet.
          await client.settle(Math.min(300, timing.reportMs), Math.min(1500, timing.reportMs), signal);
          if (connected()) break;
        }
      }
      else if (attempt === 2 || !lensChanged) throw new Error('does not offer ' + wanted + ' for this lens');
      else await client.settle(Math.min(300, timing.reportMs), Math.min(1500, timing.reportMs), signal);
    }
    expected.set('lensPort', { what: 'Lens connection', seen: connected });
  }
  const current = lensChanged ? '' : String(before.LensParams ?? ''), parameters = lensParameters(item, sent, current);
  if (parameters !== undefined && (parameters || current)) {
    if (lensChanged) await until(client, () => expected.get('lens')!.seen(), timing.reportMs, signal);
    const mapping = await client.mapping(key, 'LensParams', signal);
    await client.update(mapping.key, { [mapping.property]: parameters }, signal);
    expected.set('lensParams', { what: 'Lens settings', seen: () => String(row().LensParams ?? '') === parameters });
  }

  so(.8);

  // ----- The controller says it has them -----
  const wrong = () => [...expected.values()].filter(entry => !entry.seen()).map(entry => entry.what);
  // A model set with the rest can still be replacing the address element when the address is written. It is written again.
  if (!await until(client, () => !wrong().length, timing.reportMs, signal) && !usb && own.model !== undefined && cameras(client.config)[key]) { await network(); await until(client, () => !wrong().length, timing.reportMs, signal); }
  if (!cameras(client.config)[key]) throw new Error('no longer has this camera');
  if (wrong().length) throw new Error('did not confirm ' + wrong().join(', '));
  const values: RecordValue = {};
  for (const field of sent) values[field] = planned[field] ?? '';
  if (!usb && (whole || has('model')) && !port) { const loaded = 'Port' in row() ? row().Port : (await client.readEndpointPorts(signal)).get(key); values.port = String(loaded ?? ''); }
  return values;
}

// ----- What comes off -----
/**
 * Deletes cameras and copies. A copy's import is switched off first, and a controller can make a copy again under another
 * key meanwhile, so whatever that import feeds goes too. One that isn't there is already deleted.
 */
export async function removeElements(client: CyanviewClient, keys: string[], timing: Timing, signal: AbortSignal): Promise<void> {
  const wanted = new Set(keys.filter(Boolean)), feeds = remiEntries(client.config).filter(entry => entry.enabled && entry.localKey && wanted.has(entry.localKey));
  const imports = [...new Map(feeds.map(entry => [entry.selector, entry])).values()], same = (entry: RemiEntry) => imports.some(row => row.selector === entry.selector);
  await together(client, imports.map(entry => ({ update: { key: entry.selector, changes: { auto_camera: '0' } } })), signal);
  if (imports.length) await until(client, config => !remiEntries(config).some(entry => same(entry) && entry.enabled), timing.reportMs, signal);
  for (const entry of remiEntries(client.config)) if (same(entry) && entry.localKey && isRemiModel(object(cameras(client.config)[entry.localKey]).Model)) wanted.add(entry.localKey);
  const left = () => [...wanted].filter(key => cameras(client.config)[key]);
  await together(client, left().map(key => ({ delete: [key] })), signal);
  if (!await until(client, () => !left().length, timing.reportMs, signal)) throw new Error('did not delete the camera');
}
/** Every camera and copy on a controller. Its LAN IPs are steps of their own, and its base address always stays. */
export const clearCameras = (client: CyanviewClient, timing: Timing, signal: AbortSignal) => removeElements(client, Object.keys(cameras(client.config)), timing, signal);

// ----- REMI copies -----
export interface CopySource { serial: string; client: CyanviewClient; key: string; address: string }
/** The key of a copy on a controller, for one whose key was never recorded or has changed. Nothing when it isn't there. */
export async function findCopy(client: CyanviewClient, key: string, source: { serial: string; key: string } | undefined, number: string, signal: AbortSignal): Promise<string | undefined> {
  // Only a copy is ever taken off as one: a camera set up on that controller itself is never what is meant.
  if (key && isRemiModel(object(cameras(client.config)[key]).Model)) return key;
  const entries = remiEntries(client.config).filter(entry => entry.enabled && entry.localKey && (!source || samePeer(entry.peer, source)));
  if (source?.key && entries.length) {
    const selectors = await client.readRemiSelectors(signal).catch(() => new Map<string, { connection: string; deviceId: string }>());
    const exact = entries.find(entry => selectors.get(entry.selector)?.deviceId === entry.peer + '.' + source.key);
    if (exact) return exact.localKey!;
    if (entries.every(entry => selectors.has(entry.selector))) return undefined;
  }
  const same = Object.entries(cameras(client.config)).filter(([, row]) => isRemiModel(object(row).Model) && String(object(row).Number) === number && (!source || [undefined, '', '(d)' + source.serial.toLowerCase()].includes(object(object(row).Interface).device?.toLowerCase())));
  return same.length === 1 ? same[0]![0] : undefined;
}
/**
 * Adds copies of cameras from other controllers, all in one go. Each comes out with the element it is, or why it isn't.
 * A copy that is already there and up to date is taken as it is.
 */
export async function addCopies(client: CyanviewClient, sources: CopySource[], timing: Timing, signal: AbortSignal): Promise<(string | Error)[]> {
  const out: (string | Error | undefined)[] = sources.map(source => cameras(source.client.config)[source.key] ? undefined : new Error('is waiting for a camera that is no longer on its controller'));
  const described = sources.map(source => { const row = object(cameras(source.client.config)[source.key]); return { key: source.key, number: String(row.Number ?? ''), name: String(row.Name ?? '') }; });
  if (!Object.hasOwn(client.config, 'Remi')) return sources.map(() => new Error('does not have REMI'));
  const limit = String(client.config.Product?.MaxCam ?? ''), none = () => new Error('has room for only ' + limit + ' cameras');
  const full = (more: number) => /^\d+$/.test(limit) && Object.keys(cameras(client.config)).length + more > Number(limit);

  // ----- A connection to each controller the cameras are on -----
  const importers = new Map<string, string>(), importerAt = (address: string) => Object.entries(object(client.config.Remi)).find(([, row]) => object(row).Type === 'LAN_manual' && object(row).IP === address)?.[0];
  const missing = [...new Set(sources.filter((_, index) => !out[index]).map(source => source.address))].filter(address => !importerAt(address));
  // Nothing from a controller it isn't connected to can be on it already, so those need room before they are connected.
  if (full(sources.filter((row, index) => !out[index] && missing.includes(row.address)).length)) sources.forEach((row, index) => { if (missing.includes(row.address)) out[index] ??= none(); });
  if (sources.every((_, index) => out[index])) return out as Error[];
  for (let at = missing.length; at--;) if (!sources.some((row, index) => !out[index] && row.address === missing[at])) missing.splice(at, 1);
  if (missing.some(address => !validIp(address))) return sources.map(() => new Error('needs a REMI IP for the camera’s controller'));
  const made = await together(client, missing.map(address => ({ new: ['CyElement.SessionImporter', address] })), signal);
  missing.forEach((address, index) => { if (made[index]?.ok) importers.set(address, made[index]!.value); });
  for (const source of sources) { const key = importerAt(source.address); if (key) importers.set(source.address, key); }

  // ----- Which camera there is which -----
  const offered = (source: CopySource) => remiEntries(client.config).filter(entry => entry.importer === importers.get(source.address) && entry.connected && samePeer(entry.peer, { serial: source.serial }));
  const listed = (index: number) => !!out[index] || offered(sources[index]!).some(entry => entry.label === remiLabel(described[index]!));
  await until(client, () => sources.every((_, index) => listed(index)), timing.remiMs, signal);
  const selectors = await client.readRemiSelectors(signal).catch(() => { signal.throwIfAborted(); return new Map<string, { connection: string; deviceId: string }>(); });
  const entries = sources.map((source, index) => {
    if (out[index]) return undefined;
    const all = offered(source), exact = all.filter(entry => selectors.get(entry.selector)?.deviceId === entry.peer + '.' + source.key);
    // Some firmware lists only a number and a name. That is enough when it fits one camera and isn't known to be another.
    const named = exact.length ? exact : all.filter(entry => entry.label === remiLabel(described[index]!) && !selectors.has(entry.selector));
    if (named.length !== 1) out[index] = new Error(all.length ? named.length ? 'lists this camera more than once' : 'does not list this camera yet' : 'is not connected to the camera’s controller');
    return named.length === 1 ? named[0] : undefined;
  });

  // ----- On -----
  const now = (entry: RemiEntry) => remiEntries(client.config).find(row => row.selector === entry.selector), copyRow = (entry: RemiEntry) => { const live = now(entry); return live?.enabled && live.localKey ? object(cameras(client.config)[live.localKey]) : undefined; };
  const right = (index: number) => { const row = copyRow(entries[index]!); return !!row && isRemiModel(row.Model) && String(row.Name ?? '') === described[index]!.name && String(row.Number ?? '') === described[index]!.number; };
  // A controller never updates a copy it holds, so one with an old number or name is made again.
  const old = entries.flatMap((entry, index) => entry && now(entry)?.enabled && now(entry)!.localKey && !right(index) ? [now(entry)!.localKey!] : []);
  if (old.length) await removeElements(client, old, timing, signal);
  const wanting = entries.flatMap((entry, index) => entry && !right(index) ? [index] : []);
  // One that is on and has no camera yet was asked for before the connection was lost. It is still being made, and takes room.
  const coming = wanting.filter(index => now(entries[index]!)?.enabled), fresh = wanting.filter(index => !coming.includes(index));
  if (fresh.length && full(wanting.length)) for (const index of fresh) out[index] = none();
  const adding = wanting.filter(index => !out[index]);
  const answers = await together(client, adding.map(index => ({ update: { key: entries[index]!.selector, changes: { auto_camera: '1' } } })), signal);
  adding.forEach((index, at) => { if (!answers[at]?.ok) out[index] = new Error('did not accept the camera'); });
  await until(client, () => entries.every((entry, index) => !entry || !!out[index] || right(index)), timing.reportMs, signal);
  return sources.map((_, index) => out[index] ?? (right(index) ? now(entries[index]!)!.localKey! : new Error('did not confirm the camera')));
}

// ----- LAN IPs and WAN -----
const wanValues = (row: RecordValue): WanSettings => ({ dhcp: on(row.DHCP), address: validIp(String(row.IP ?? '')) ? row.IP + '/' + (row.mask || '16') : '', gateway: String(row.Gateway ?? ''), dns1: String(row.DNS1 ?? ''), dns2: String(row.DNS2 ?? '') });
/** The LAN IPs and WAN a controller has. Its base address isn't one of them: it is the controller's own. */
export function readLans(config: RecordValue, address: string): { lans: ConfirmedLan[]; wan?: WanSettings } {
  const lans = normalizeSnapshot(config, address).lans.filter(row => row.type === 'LAN' && !row.readOnly && !row.blank && row.current.includes('/')).map(row => ({ key: String(row.elementKey), address: row.current, iface: row.iface })), wan = Object.values(addresses(config)).map(object).find(wanRow);
  return { lans, ...(wan ? { wan: wanValues(wan) } : {}) };
}
const lanKey = (config: RecordValue, ip: string) => Object.entries(addresses(config)).find(([, row]) => object(row).IP === ip)?.[0];
/** Takes off a LAN IP element that was made by an earlier send whose answer never came, and has no address yet. */
export async function removeBlankLans(client: CyanviewClient, before: readonly string[], timing: Timing, signal: AbortSignal): Promise<void> {
  const blank = () => Object.entries(addresses(client.config)).filter(([key, raw]) => { const row = object(raw); return !before.includes(key) && !row.IP && !on(row.ReadOnly) && !on(row.NoDelete); }).map(([key]) => key);
  const keys = blank(), answers = await together(client, keys.map(key => ({ delete: [key] })), signal);
  // A controller answers this delete and doesn't report it, since nothing it had saved has changed (RIO 33-156, Dec 16,
  // 2026). Waiting for the report cost 13 s, so its answer is taken.
  const refused = keys.filter((_, index) => !answers[index]?.ok);
  if (refused.length && !await until(client, () => !blank().some(key => refused.includes(key)), timing.reportMs, signal)) throw new Error('did not remove an unfinished LAN IP');
}
export async function removeLan(client: CyanviewClient, address: string, timing: Timing, signal: AbortSignal): Promise<void> {
  const ip = address.split('/')[0]!, key = lanKey(client.config, ip), row = object(addresses(client.config)[key ?? '']);
  if (!key) return;
  if (on(row.ReadOnly) || on(row.NoDelete) || wanRow(row) || ip === baseFromSerial(client.serial)) throw new Error('keeps ' + ip + ', which is its own address');
  if (client.address === ip) throw new Error('is reached through ' + ip + ', so it was left in place');
  await together(client, [{ delete: [key] }], signal);
  if (!await until(client, config => !addresses(config)[key], timing.reportMs, signal)) throw new Error('did not remove ' + ip);
}
/** Sets a LAN IP, in place of another when one is given. All of it goes in one write with the save, so it survives a power loss whole. */
export async function setLan(client: CyanviewClient, address: string, replaces: string | undefined, making: () => Promise<void>, timing: Timing, signal: AbortSignal): Promise<void> {
  const { ip, mask } = addressParts(address), old = replaces ? lanKey(client.config, replaces.split('/')[0]!) : undefined;
  const there = (config: RecordValue) => { const row = object(addresses(config)[lanKey(config, ip) ?? '']); return row.IP === ip && String(row.mask) === mask; };
  if (there(client.config) && !old) return;
  if (old && (on(object(addresses(client.config)[old]).ReadOnly) || on(object(addresses(client.config)[old]).NoDelete))) throw new Error('keeps ' + replaces!.split('/')[0] + ', which is its own address');
  let key = old ?? lanKey(client.config, ip);
  const made = !key;
  if (!key) {
    await making();
    const [reply] = await together(client, [{ new: ['CyElement.LanIp'] }], signal);
    if (!reply?.ok || !reply.value) throw new Error('did not accept a new LAN IP');
    key = reply.value;
  }
  const base = Object.values(addresses(client.config)).map(object).find(row => row.IP === baseFromSerial(client.serial)), iface = String(object(addresses(client.config)[key]).Interface || base?.Interface || 'LAN1');
  try {
    await client.update(key, { interface: iface, mask, ip, where: 'etc' }, signal);
    if (!await until(client, there, timing.reportMs, signal)) throw new Error('did not confirm ' + ip);
  } catch (error) {
    // One made for this and never finished isn't left there half made.
    if (made && client.connected && !signal.aborted) await together(client, [{ delete: [key] }], signal).catch(() => undefined);
    throw error;
  }
}
/** A WAN's settings the way Cyanview's own page writes them: DHCP by the controller's own command, then the address. */
export async function setWan(client: CyanviewClient, wan: WanSettings, timing: Timing, signal: AbortSignal): Promise<void> {
  const found = Object.entries(addresses(client.config)).map(([key, row]) => [key, object(row)] as const).filter(([, row]) => wanRow(row) && !on(row.ReadOnly)), [key, row] = found.find(([, item]) => on(item.NoDelete)) ?? found[0] ?? [];
  if (!key || !row) throw new Error('has no WAN');
  // Everything is checked before anything is written.
  const blank = !wan.address, { ip, mask } = blank || wan.dhcp ? { ip: '', mask: '0' } : addressParts(wan.address), was = on(row.DHCP), now = (label: string) => was ? '' : String(row[label] ?? '');
  if (!wan.dhcp) for (const value of [wan.gateway, wan.dns1, wan.dns2]) if (value && !validIp(value)) throw new Error('needs a valid gateway and DNS address');
  if (wan.dhcp !== was) await client.action(await dhcpCommand(client, key, wan.dhcp, signal), signal);
  if (!wan.dhcp) {
    // Only what differs is written. DHCP leaves the rest blank as it goes off.
    if (blank ? now('IP') !== '' : was || now('IP') !== ip) await client.update(key, { ip }, signal);
    const masked = blank ? !['', '0'].includes(now('mask')) : was || now('mask') !== mask;
    for (const [label, value, changed] of [['mask', mask, masked], ['Gateway', wan.gateway, now('Gateway') !== wan.gateway], ['DNS1', wan.dns1, now('DNS1') !== wan.dns1], ['DNS2', wan.dns2, now('DNS2') !== wan.dns2]] as const) {
      if (!changed) continue;
      const mapping = await client.mapping(key, label, signal);
      await client.update(mapping.key, { [mapping.property]: value }, signal);
    }
  }
  const done = (config: RecordValue) => { const now = wanValues(object(addresses(config)[key])); return wan.dhcp ? now.dhcp : !now.dhcp && (['address', 'gateway', 'dns1', 'dns2'] as const).every(field => now[field] === wan[field]); };
  if (!await until(client, done, timing.reportMs, signal)) throw new Error('did not confirm the WAN');
}
