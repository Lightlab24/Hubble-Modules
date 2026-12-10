import type { ModuleJsonValue } from '@hubble/module-sdk';
import { deviceNumber, validateDefaults, type CyanviewDefaults } from './defaults-model.js';
export type RecordValue = Record<string, any>;
/**
 * cameraLogins: one row per camera model on the Defaults tab: its Username and Password, and since 0.1.105 the
 * type %type% puts in a camera's name and its own camera IP pattern. They are filled into a camera when it
 * is added or its model changes. The two newer fields are optional, so an older version reads the rows and
 * drops them.
 * defaults: the name and LAN IP patterns for RCPs, RIOs and Gateways, and the camera name, IP and
 * username patterns (0.1.105, see defaults-model.ts).
 * savedDevices: every controller ever added, kept after it leaves the list, which Discover checks first.
 * They are kept by serial with their addresses. A name saved by 0.1.74 is read and dropped, because a
 * device is named for the job it is on.
 * Both are optional so a workspace saved before they existed still reads.
 * master: the project's Master RCP, the one RCP or Gateway that keys set to Master RCP go to, and whether cameras
 * are added to it automatically. Optional too, and an id that names no controller here reads as not set.
 * blankDevices: RCPs and RIOs planned for a show before the equipment is there. Each has a kind, a number, a name
 * and the LAN IP it will get, and no serial or address. Only the page uses them: nothing here connects to one, and a
 * camera waiting on one is kept with the cameras that have no controller. A real controller takes one over later.
 * One may also hold `expect`, the address its box was said to be at before it answered (0.5.4), so the box can take it
 * over as soon as it is found there.
 * aliases: the controller each blank device became, by the blank device's id. A key set up on a blank device keeps
 * that id, so this is how it finds the controller afterwards.
 * panelPresets: RCP panel settings saved by name (0.6.11, Dec 4, 2026), each setting by its id and what it is (a
 * button by its function, not its number), with the RCP and panel software it was saved from. They belong to every
 * project, as saved devices do, and an older version reads the plan and drops them.
 */
export type Plan = { formatVersion: 1; devices: RecordValue[]; cameras: RecordValue[]; lans: RecordValue[]; uiState: RecordValue | null; cameraLogins?: RecordValue[]; savedDevices?: RecordValue[]; defaults?: CyanviewDefaults; master?: MasterRcp; blankDevices?: BlankDevice[]; aliases?: Record<string, string>; panelPresets?: PanelPreset[] };
export type PanelPreset = { id: string; name: string; values: Record<string, string | number | boolean>; from?: string; version?: string; savedAt?: string };
export const panelPresetCapacity = 64;
export type BlankDevice = { id: string; kind: 'RCP' | 'RIO' | 'Gateway'; number: number; name: string; lan: string; expect?: string };
export const blankDeviceCapacity = 128;
export type MasterRcp = { id: string; autoAdd: boolean };
/** What a key's Cyanview Controller holds when it follows the project's Master RCP instead of naming a controller. No controller has this id: theirs are serials. */
export const MASTER_RCP = 'master-rcp';
export const savedDeviceCapacity = 256, cameraLoginCapacity = 128;
const shortText = (value: unknown, limit = 160) => typeof value === 'string' && value.length <= limit;
function validateCameraLogins(value: unknown) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > cameraLoginCapacity) throw new Error('Invalid camera logins');
  return value.map(item => {
    const row = object(item);
    if (!shortText(row.model) || !shortText(row.login) || !shortText(row.password) || !shortText(row.type ?? '') || !shortText(row.ip ?? '')) throw new Error('Invalid camera logins');
    return { model: row.model, login: row.login, password: row.password, ...(row.type ? { type: row.type } : {}), ...(row.ip ? { ip: row.ip } : {}) };
  });
}
/** Presets as saved: a known shape, at most 64, each name unique. A setting id this version doesn't know is kept, for a newer one. */
function validatePanelPresets(value: unknown): PanelPreset[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > panelPresetCapacity) throw new Error('Invalid panel presets');
  const rows = value.map(item => {
    const row = object(item), values = object(row.values);
    if (typeof row.id !== 'string' || !/^preset-[A-Za-z0-9-]{1,48}$/.test(row.id) || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 64) throw new Error('Invalid panel presets');
    const entries = Object.entries(values);
    if (entries.length > 64 || entries.some(([id, setting]) => !/^[a-z0-9_]{1,40}$/.test(id) || !(typeof setting === 'boolean' || (typeof setting === 'number' && Number.isFinite(setting)) || (typeof setting === 'string' && setting.length <= 160)))) throw new Error('Invalid panel presets');
    if (!shortText(row.from ?? '') || !shortText(row.version ?? '', 64) || !shortText(row.savedAt ?? '', 40)) throw new Error('Invalid panel presets');
    return { id: row.id, name: row.name.trim(), values: Object.fromEntries(entries) as PanelPreset['values'], ...(row.from ? { from: row.from as string } : {}), ...(row.version ? { version: row.version as string } : {}), ...(row.savedAt ? { savedAt: row.savedAt as string } : {}) };
  });
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Invalid panel presets');
  return rows;
}
function validateSavedDevices(value: unknown) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > savedDeviceCapacity) throw new Error('Invalid saved devices');
  const rows = value.map(item => {
    const row = object(item);
    if (!shortText(row.serial, 64) || !/^CY-[A-Z0-9-]+$/i.test(row.serial) || !shortText(row.kind ?? '', 32)) throw new Error('Invalid saved devices');
    const addresses = [row.address, row.base].map(address => String(address ?? ''));
    if (addresses.some(address => address && !validIp(address)) || !addresses.some(Boolean)) throw new Error('Invalid saved devices');
    return { serial: row.serial, kind: String(row.kind ?? ''), base: addresses[1], address: addresses[0] };
  });
  if (new Set(rows.map(row => row.serial.toUpperCase())).size !== rows.length) throw new Error('Invalid saved devices');
  return rows;
}
/** The addresses a saved device was last known by, its connection address first. */
export const savedDeviceAddresses = (row: RecordValue) => [...new Set([row.address, row.base].map(address => String(address ?? '')).filter(validIp))];
function validateMaster(value: unknown): MasterRcp | undefined {
  if (value === undefined || value === null) return undefined;
  const row = object(value), id = row.id ?? '';
  if (typeof id !== 'string' || (id !== '' && !/^[A-Za-z0-9_.:-]{1,160}$/.test(id)) || typeof (row.autoAdd ?? false) !== 'boolean') throw new Error('Invalid Master RCP');
  return { id, autoAdd: row.autoAdd === true };
}
function validateBlankDevices(value: unknown): BlankDevice[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > blankDeviceCapacity) throw new Error('Invalid blank devices');
  const rows = value.map(item => {
    const row = object(item), lan = row.lan ?? '', expect = row.expect ?? '';
    if (typeof row.id !== 'string' || !/^blank-[A-Za-z0-9-]{1,80}$/.test(row.id) || !['RCP', 'RIO', 'Gateway'].includes(row.kind) || !Number.isInteger(row.number) || row.number < 1 || row.number > 999 ||
      !shortText(row.name) || !row.name.trim() || typeof lan !== 'string' || (lan !== '' && !(/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(lan) && validIp(lan.split('/')[0]!) && Number(lan.split('/')[1]) <= 32)) ||
      typeof expect !== 'string' || (expect !== '' && !validIp(expect))) throw new Error('Invalid blank devices');
    return { id: row.id, kind: row.kind, number: row.number, name: row.name, lan, ...(expect ? { expect } : {}) } as BlankDevice;
  });
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error('Invalid blank devices');
  return rows;
}
function validateAliases(value: unknown): Record<string, string> | undefined {
  if (value === undefined || value === null) return undefined;
  const entries = Object.entries(object(value));
  if (Array.isArray(value) || entries.length > 512 || entries.some(([from, to]) => !/^blank-[A-Za-z0-9-]{1,80}$/.test(from) || typeof to !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(to))) throw new Error('Invalid device aliases');
  return Object.fromEntries(entries) as Record<string, string>;
}
/** The id a key's controller means now: the controller a blank device became, or the id itself. */
export const aliased = (plan: Pick<Plan, 'aliases'>, id: unknown) => typeof id === 'string' && plan.aliases?.[id] ? plan.aliases[id]! : id;
/** A device that isn't here yet, by its id. */
export const blankDeviceOf = (plan: Pick<Plan, 'blankDevices'>, id: unknown) => typeof id === 'string' ? plan.blankDevices?.find(blank => blank.id === id) : undefined;
export const emptyPlan = (): Plan => ({ formatVersion: 1, devices: [], cameras: [], lans: [], uiState: null });
export const object = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
export const json = (value: unknown): ModuleJsonValue => JSON.parse(JSON.stringify(value));
/** Each of these runs its own MQTT broker, which is watched and takes camera commands. A Gateway works like an RCP. */
export const controlDevice = (device: RecordValue) => ['RCP', 'RIO', 'Gateway'].includes(device.kind);
/** Select camera changes the active camera on an RCP panel, which an RCP or a Gateway reports. */
export const selectsCamera = (device: RecordValue) => ['RCP', 'Gateway'].includes(device.kind);
/** The controller the project's Master RCP names, when it is still in the list and is an RCP or Gateway. */
export const masterDevice = (plan: Pick<Plan, 'devices' | 'master' | 'aliases'>) => plan.master?.id ? plan.devices.find(device => device.id === aliased(plan, plan.master!.id) && selectsCamera(device)) : undefined;
/** A controller's name and serial, as the Cyanview Controller list and cell read until 0.8.2. A key that holds it still reaches that box. */
export const controllerLabel = (device: RecordValue) => {
  const serial = String(device.serial ?? ''), name = String(device.name ?? '').trim();
  return name && name !== serial ? `${name} · ${serial}` : serial;
};
/**
 * A controller's name on Devices, or its serial while the name is still the serial it was added with. It is all a key's
 * Cyanview Controller cell reads (0.8.2), however the key names its controller: the user asked on Dec 10, 2026 for the
 * cell to "just be RCP 1 not whatever it autofills to", where it had read `RCP 1 · CY-RCP-76-108`.
 */
export const controllerName = (device: RecordValue) => {
  const serial = String(device.serial ?? ''), name = String(device.name ?? '').trim();
  return name && name !== serial ? name : serial;
};
/** A box's serial as it is said, without `CY-RCP-`: CY-RCP-54-25 is 54-25. Source on Camera Configuration names a box the same way. */
export const shortSerial = (serial: unknown) => String(serial ?? '').replace(/^cy-[a-z0-9]+-/i, '');
/** A controller as one box and no other: its serial with the name it has now in brackets, `CY-RCP-54-25 (RCP 1)`, or its serial while it has no name. */
export const boxLabel = (device: RecordValue) => {
  const serial = String(device.serial ?? ''), name = controllerName(device);
  return name === serial ? serial : `${serial} (${name})`;
};
/** Every address a controller has on Devices: the one Hubble reaches it at, its base address, and each LAN and WAN address. */
export const controllerAddresses = (plan: Partial<Pick<Plan, 'lans'>>, device: RecordValue) => [...new Set([device.address, device.base, device.alias,
  ...(plan.lans ?? []).filter(row => row.device === device.id).map(row => row.current)].map(address => String(address ?? '').split('/')[0]!).filter(validIp))];
/** How a device that isn't here yet is named in the Cyanview Controller list and cell. */
export const notHereLabel = (blank: { name: string }) => blank.name + ' · not here yet';
/** Text compared without case or spaces, so "RCP 1", "rcp1" and " RCP  1 " are the same. */
const squash = (value: unknown) => String(value ?? '').toLowerCase().replace(/\s+/g, '');
type KeyPlan = Pick<Plan, 'devices' | 'blankDevices' | 'aliases'> & Partial<Pick<Plan, 'lans'>>;
/**
 * Every controller a key's Cyanview Controller cell could mean now (0.6.13): one for a key that names one, none or several
 * for one that doesn't. The list puts text in the cell: Master RCP, a controller's name, a box's serial or a blank device's
 * id. Text is read by what it says each time the key is used, so "Master" is the project's Master RCP and "RCP 1" is
 * whichever RCP is number 1 on Devices then. Asked Dec 4, 2026: keys typed as Master before the master was picked failed
 * with "Choose a named Cyanview controller" until their cells were typed again.
 * Text is matched, ignoring case and spaces, to Master RCP (`Master`, `Master RCP`, or the list's `Master RCP · …`); then a
 * controller's name, serial or older list label (`Truck · CY-RCP-1-20`); then one box by its serial as it is said (`54-25`,
 * `RCP 54-25`, or the list's `CY-RCP-54-25 (Truck)`) or by an IP address it has on Devices (0.8.2, asked Dec 10, 2026:
 * "either enter the name, or the controller by serial 54-25, or we can type in the direct IP of the device"); then a kind
 * and the number on Devices (`RCP 1`, `RIO 2`, `Gateway 1`). Controllers here come before devices that aren't here yet,
 * and a device that isn't here yet that a controller took over means that controller.
 */
export function keyControllers(plan: KeyPlan, value: unknown): string[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  if (value === MASTER_RCP) return [MASTER_RCP];
  const id = aliased(plan, value) as string;
  if (plan.devices.some(device => device.id === id) || blankDeviceOf(plan, id)) return [id];
  const said = squash(value);
  if (/^master(rcp)?(·.*)?$/.test(said)) return [MASTER_RCP];
  const devices = plan.devices.filter(controlDevice), blanks = plan.blankDevices ?? [];
  const unique = (ids: string[]) => [...new Set(ids)];
  const ids = (rows: RecordValue[]) => unique(rows.map(device => String(device.id)));
  const waitingIds = (rows: BlankDevice[]) => unique(rows.map(blank => aliased(plan, blank.id) as string));
  const says = (...texts: unknown[]) => texts.some(text => text && squash(text) === said);
  const named = devices.filter(device => says(device.name, device.serial, controllerLabel(device)));
  if (named.length) return ids(named);
  const boxes = devices.filter(device => { const short = shortSerial(device.serial); return says(short, String(device.kind ?? '') + short, String(device.serial ?? '').replace(/^cy-/i, ''), boxLabel(device)); });
  if (boxes.length) return ids(boxes);
  const address = validIp(said) ? said : '';
  const addressed = address ? devices.filter(device => controllerAddresses(plan, device).includes(address)) : [];
  if (addressed.length) return ids(addressed);
  const waiting = blanks.filter(blank => says(blank.name, notHereLabel(blank)));
  if (waiting.length) return waitingIds(waiting);
  const expected = address ? blanks.filter(blank => [blank.expect, blank.lan.split('/')[0]].includes(address)) : [];
  if (expected.length) return waitingIds(expected);
  const numbered = /^(rcp|rio|gateway)#?(\d{1,3})$/.exec(said);
  if (!numbered) return [];
  const [, kind, digits] = numbered, at = (row: RecordValue) => squash(row.kind) === kind && deviceNumber(row.number) === Number(digits);
  const here = ids(devices.filter(at));
  return here.length ? here : waitingIds(blanks.filter(at));
}
/**
 * The controller a key's cell means now: the master's id for Master RCP, or Master RCP itself while none is picked; the one
 * controller or device that isn't here yet its text names; or what the cell holds, when it names none or more than one.
 */
export function keyController(plan: KeyPlan & Pick<Plan, 'master'>, value: unknown): unknown {
  const [only, ...more] = keyControllers(plan, value), id = only !== undefined && !more.length ? only : value;
  return id === MASTER_RCP ? masterDevice(plan)?.id ?? MASTER_RCP : id;
}
/**
 * What the Cyanview Controller list saves for a controller or a device that isn't here yet (0.6.14): its label on Devices,
 * its name (`RCP 5`), or else its kind and number, so a key follows the label to whichever box has it when pressed. The
 * user asked on Dec 4, 2026: "if RCP 55-125 is connected and it's labeled RCP 5 and I have RCP 5 in the Button Matrix it
 * should route to RCP 55-125". Until 0.6.14 the list saved the box's serial, which kept the key on that box. A label is
 * saved only when it reads back as this device alone now; a device with neither gets its id, as before.
 */
export function controllerKeyText(plan: KeyPlan, row: RecordValue): string {
  const id = String(row.id), number = deviceNumber(row.number), name = String(row.name ?? '').trim();
  for (const text of [name, number === null ? '' : `${row.kind} ${number}`]) {
    if (!text || text === row.serial) continue;
    const named = keyControllers(plan, text);
    if (named.length === 1 && named[0] === aliased(plan, id)) return text;
  }
  return id;
}
export const validIp = (address: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(address) && address.split('.').every(part => Number(part) <= 255);
/** A Cyanview serial carries its own base address: CY-RCP-1-20 is 10.192.1.20. */
export const baseFromSerial = (serial: string) => {
  const parts = /^cy-[a-z0-9]+-(\d{1,3})-(\d{1,3})$/i.exec(serial.trim());
  const address = parts ? '10.192.' + Number(parts[1]) + '.' + Number(parts[2]) : '';
  return validIp(address) ? address : '';
};
export function addressParts(value: string) {
  const parts = value.split('/'), [ip, prefix] = parts;
  if (parts.length !== 2 || !validIp(ip ?? '') || !/^\d{1,2}$/.test(prefix ?? '') || Number(prefix) > 32) throw new Error('Enter a valid address and prefix, such as 10.20.101.200/16');
  return { ip: ip!, mask: String(Number(prefix)) };
}
export function validatePlan(value: unknown): Plan {
  const data = object(value);
  if (data.formatVersion !== 1 || !Array.isArray(data.devices) || !Array.isArray(data.cameras) || !Array.isArray(data.lans)) throw new Error('Invalid configuration format');
  if (data.devices.length > 128 || data.cameras.length > 512 || data.lans.length > 1024) throw new Error('Configuration capacity exceeded');
  const unique = (rows: RecordValue[], label: string) => {
    if (rows.some(row => !row || typeof row.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(row.id)) || new Set(rows.map(row => row.id)).size !== rows.length) throw new Error(`Invalid ${label} identities`);
  };
  unique(data.devices, 'controller'); unique(data.cameras, 'camera'); unique(data.lans, 'network row');
  const ids = new Set(data.devices.map((device: RecordValue) => device.id));
  if ([...data.cameras, ...data.lans].some(row => !ids.has(row.device))) throw new Error('A row refers to an unknown controller');
  for (const device of data.devices) if (!validIp(device.address || device.base || '')) throw new Error('A controller has an invalid address');
  if (JSON.stringify(data).length > 2_000_000) throw new Error('Configuration exceeds the module storage budget');
  const cameraLogins = validateCameraLogins(data.cameraLogins), savedDevices = validateSavedDevices(data.savedDevices), defaults = validateDefaults(data.defaults), master = validateMaster(data.master), blankDevices = validateBlankDevices(data.blankDevices), aliases = validateAliases(data.aliases), panelPresets = validatePanelPresets(data.panelPresets);
  // json() drops a key left undefined, so defaults that weren't given stay out.
  return json({ ...data, uiState: data.uiState ?? null, ...(cameraLogins ? { cameraLogins } : {}), ...(savedDevices ? { savedDevices } : {}), defaults, master, blankDevices, aliases, ...(panelPresets ? { panelPresets } : {}) }) as unknown as Plan;
}
export function stripEphemeral(row: RecordValue): RecordValue {
  const { jobs, ...saved } = row;
  return json(saved) as RecordValue;
}
export function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable((value as RecordValue)[key])).join(',') + '}';
  return JSON.stringify(value);
}
export const normalizedLabel = (label: unknown) => String(label ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const lensAxes = ['iris', 'zoom', 'focus'] as const;
type LensAxis = typeof lensAxes[number];
const tiltaCodes = { iris: 'I', zoom: 'Z', focus: 'F' };
const positiveMotorId = (value: unknown) => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
// Open is below Closed. A Tilta motor has no direction setting, so its iris is reversed by entering
// them the other way round, and for it either order is a range.
const validIrisRange = (values: RecordValue, eitherWay = false) => {
  const open = Number(values.irisMin), closed = Number(values.irisMax);
  if (!(open > 0) || !Number.isFinite(open) || !Number.isFinite(closed)) return false;
  return eitherWay ? closed > 0 && closed !== open : closed > open;
};
const validMotorSettings = (axis: LensAxis, values: RecordValue) =>
  ['1', '2', '3', '4'].includes(String(values[axis + 'Torque'])) && ['left', 'right'].includes(values[axis + 'Direction']);
export const supportsLensParameters = (lens: string) => lens === 'Tilta - Nucleus-M' || lens === 'ARRI - cforce';

function parseLensParameters(lens: string, parameters: string) {
  const blocks = new Map<LensAxis, { text: string; values: RecordValue }>();
  const tilta = lens === 'Tilta - Nucleus-M';
  for (const text of parameters ? parameters.split(',') : []) {
    const parts = text.split(':');
    const axis = lensAxes.find(axis => tilta ? parts[1] === tiltaCodes[axis] : parts[axis === 'iris' ? 2 : 0] === axis);
    if (!axis || blocks.has(axis)) return null;
    const iris = axis === 'iris', values: RecordValue = {};
    if (tilta) {
      if (!positiveMotorId(parts[0]) || !(parts.length === 2 || iris && parts.length === 4)) return null;
      values[axis + 'Motor'] = parts[0];
      if (iris) [values.irisMin, values.irisMax] = parts.length === 2 ? ['1.6', '32'] : parts.slice(2);
    } else {
      if (parts.length !== (iris ? 5 : 3)) return null;
      [values[axis + 'Torque'], values[axis + 'Direction']] = parts.slice(iris ? 3 : 1);
      if (!validMotorSettings(axis, values)) return null;
      if (iris) [values.irisMin, values.irisMax] = parts;
    }
    if (iris && !validIrisRange(values, tilta)) return null;
    blocks.set(axis, { text, values });
  }
  return blocks;
}

export function decodeLensParameters(lens: string, parameters: string): RecordValue {
  if (!supportsLensParameters(lens)) return {};
  const blocks = parseLensParameters(lens, parameters);
  if (!blocks) return { lensParamsEditable: false };
  return Object.assign({ lensParamsEditable: true }, ...Array.from(blocks.values(), block => block.values));
}

export function lensParameters(camera: RecordValue, fields: readonly string[], current: string): string | undefined {
  if (!supportsLensParameters(camera.lens)) return undefined;
  const tilta = camera.lens === 'Tilta - Nucleus-M';
  const edits = lensAxes.map(axis => ({
    axis,
    settings: [...(tilta ? [axis + 'Motor'] : [axis + 'Torque', axis + 'Direction']), ...(axis === 'iris' ? ['irisMin', 'irisMax'] : [])],
  })).filter(({ settings }) => settings.some(field => fields.includes(field)));
  if (!edits.length) return undefined;
  const blocks = parseLensParameters(camera.lens, current);
  if (!blocks) throw new Error('Existing advanced lens parameters need a separate capture before editing');
  for (const { axis, settings } of edits) {
    // The controller can't hold part of an entry, so a deleted setting takes the entry with it.
    // A Tilta iris is the exception: its limits are optional, so it can keep the motor.
    if (settings.some(field => fields.includes(field) && !camera[field])) {
      if (tilta && axis === 'iris' && positiveMotorId(camera.irisMotor)) blocks.set(axis, { text: `${camera.irisMotor}:${tiltaCodes.iris}`, values: { irisMotor: camera.irisMotor } });
      else blocks.delete(axis);
      continue;
    }
    const observed = blocks.get(axis)?.values;
    const values = Object.fromEntries(settings.map(field => [field, !observed || fields.includes(field) ? camera[field] : observed[field]]));
    if (axis === 'iris' && !validIrisRange(values, tilta)) throw new Error('Enter valid iris limits');
    const range = axis === 'iris' ? `${values.irisMin}:${values.irisMax}` : '';
    let text;
    if (tilta) {
      if (!positiveMotorId(values[axis + 'Motor'])) throw new Error('Use a positive motor ID');
      text = `${values[axis + 'Motor']}:${tiltaCodes[axis]}${range ? ':' + range : ''}`;
    } else {
      if (!validMotorSettings(axis, values)) throw new Error('Choose valid torque and direction values');
      text = `${range ? range + ':' : ''}${axis}:${values[axis + 'Torque']}:${values[axis + 'Direction']}`;
    }
    blocks.set(axis, { text, values });
  }
  if (tilta && new Set(Array.from(blocks, ([axis, block]) => Number(block.values[axis + 'Motor']))).size !== blocks.size) throw new Error('Use distinct motor IDs for the configured axes');
  return Array.from(blocks.values(), block => block.text).join(',');
}
