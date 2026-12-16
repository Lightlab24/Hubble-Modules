import { modelPort } from '../camera-ports.js';
import { deviceNumber, highestNumber } from '../defaults-model.js';
import type { RecordValue } from '../model.js';
import { cameraOf, camerasOn, controllerOf, hostOf, lanOf, masterOf, nameOf, shortSerial, spoken } from './derive.js';
import { copyForgotten, forgotten } from '../send/confirm.js';
import { plannedValue, sentFields } from './status.js';
import { historyLimit, type CameraType, type ControllerKind, type LanAddress, type PlanCamera, type PlanController, type Removal, type ShowPlan, type WanSettings } from './types.js';

// Every way a person changes the plan, each a pure function from one plan to the next. Nothing else changes a plan: not a
// read, a discovery or a send. No edit of a controller ever touches a camera's number, name or address.

export class EditRefused extends Error {}
const refuse = (why: string): never => { throw new EditRefused(why); };
const find = (plan: ShowPlan, id: string) => cameraOf(plan, id) ?? refuse('That camera is no longer on the sheet');
const findController = (plan: ShowPlan, id: string) => controllerOf(plan, id) ?? refuse('That controller is no longer in Devices');
const without = <T extends object, K extends keyof T>(row: T, ...keys: K[]): T => { const copy = { ...row }; for (const key of keys) delete copy[key]; return copy; };
const setCamera = (plan: ShowPlan, id: string, change: (camera: PlanCamera) => PlanCamera): ShowPlan => ({ ...plan, cameras: plan.cameras.map(row => row.id === id ? change(row) : row) });
const setController = (plan: ShowPlan, id: string, change: (controller: PlanController) => PlanController): ShowPlan => ({ ...plan, controllers: plan.controllers.map(row => row.id === id ? change(row) : row) });

/**
 * Puts right what an edit leaves behind: a camera that shared a RIO is on it once there is one, one whose partner has gone
 * shares nothing, and each RIO remembers the camera it is numbered after. A typed name or LAN IP stays only while the RIO
 * keeps that camera.
 */
export function settle(plan: ShowPlan): ShowPlan {
  const ids = new Set(plan.cameras.map(camera => camera.id)), known = new Set(plan.controllers.map(row => row.id));
  let next: ShowPlan = { ...plan, cameras: plan.cameras.map(camera => {
    let row = camera;
    if (row.controller && !known.has(row.controller)) row = { ...row, controller: '' };
    if (row.shareWith && (row.controller || row.type !== 'RIO' || !ids.has(row.shareWith))) row = without(row, 'shareWith');
    const host = row.shareWith ? hostOf(plan, row) : undefined;
    if (host) row = { ...without(row, 'shareWith'), controller: host.id };
    if (row.released && (row.controller || row.type === 'Master' || !row.confirmed)) row = without(row, 'released');
    if (row.rcps.some(id => !known.has(id))) row = { ...row, rcps: row.rcps.filter(id => known.has(id)) };
    return row;
  }) };
  next = { ...next, controllers: next.controllers.map(row => {
    // Once it has a camera or a place, its LAN IPs are the plan's.
    const controller = row.untouched && (row.clearFirst || (row.kind === 'RIO' ? camerasOn(next, row.id).length > 0 : !row.spare)) ? without(row, 'untouched') : row;
    if (controller.kind !== 'RIO') return controller;
    const on = camerasOn(next, controller.id);
    if (on.some(camera => camera.id === controller.numberedBy)) return controller;
    const first = [...on].sort((a, b) => (deviceNumber(a.number) ?? 1e9) - (deviceNumber(b.number) ?? 1e9))[0];
    if (!first) return controller.numberedBy === undefined ? controller : without(controller, 'numberedBy', 'name', 'lanIp');
    return { ...(controller.numberedBy === undefined ? controller : without(controller, 'name', 'lanIp')), numberedBy: first.id };
  }) };
  const waiting = next.waiting.filter(id => ids.has(id));
  return waiting.length === next.waiting.length ? next : { ...next, waiting };
}
export function remembered(plan: ShowPlan, text: string, by: string = 'person', at = new Date().toISOString()): ShowPlan {
  return { ...plan, history: [{ at, text, by }, ...plan.history].slice(0, historyLimit) };
}

// ----- Cameras -----
export interface NewCamera { id: string; number: string; name: string; settings: RecordValue; type?: CameraType }
export function addCamera(plan: ShowPlan, camera: NewCamera): ShowPlan {
  if (cameraOf(plan, camera.id)) refuse('That camera is already on the sheet');
  if (plan.cameras.some(row => row.number === camera.number)) refuse('Camera number ' + camera.number + ' is in use');
  return settle({ ...plan, cameras: [...plan.cameras, { id: camera.id, number: camera.number, name: camera.name, settings: camera.settings, type: camera.type ?? '', controller: '', master: plan.master.autoAdd, rcps: [], confirmed: null }] });
}
/** Takes a camera off the sheet. What a controller still has of it waits to be deleted there. */
export function deleteCamera(plan: ShowPlan, id: string): ShowPlan {
  const camera = find(plan, id), confirmed = camera.confirmed;
  const removals = confirmed ? [...plan.removals, { controller: confirmed.controller, key: confirmed.key, number: camera.number, name: camera.name, copies: confirmed.copies }] : plan.removals;
  // Another camera that was to share this one's RIO still needs one of its own, with the address that was typed for it.
  const cameras = plan.cameras.filter(row => row.id !== id);
  return settle({ ...plan, cameras, removals });
}
export function setSetting(plan: ShowPlan, id: string, field: string, value: unknown): ShowPlan {
  find(plan, id);
  if (field === 'number') return setNumber(plan, id, String(value ?? ''));
  if (field === 'name') return setCamera(plan, id, camera => ({ ...camera, name: String(value ?? '') }));
  return setCamera(plan, id, camera => {
    // A port that is only the old model's own goes with that model: a Burano's 22 is not a Venice's.
    const stale = field === 'model' && value !== camera.settings.model && !!camera.settings.port && String(camera.settings.port) === modelPort(camera.settings.model);
    return { ...camera, settings: { ...camera.settings, [field]: value, ...(stale ? { port: '' } : {}) } };
  });
}
export function setNumber(plan: ShowPlan, id: string, number: string): ShowPlan {
  const value = deviceNumber(number.trim());
  if (value === null) return refuse('Enter a number from 1 to ' + highestNumber);
  const other = plan.cameras.find(row => row.id !== id && deviceNumber(row.number) === value);
  if (other) refuse('Camera number ' + value + ' is in use');
  find(plan, id);
  return settle(setCamera(plan, id, camera => ({ ...camera, number: String(value) })));
}
export function swapNumbers(plan: ShowPlan, a: string, b: string): ShowPlan {
  const first = find(plan, a), second = find(plan, b);
  return settle({ ...plan, cameras: plan.cameras.map(row => row.id === a ? { ...row, number: second.number } : row.id === b ? { ...row, number: first.number } : row) });
}
/**
 * What a camera is to be on. It leaves the controller it is planned on, and works on where it is until it has another:
 * nothing comes off a controller here.
 */
export function setType(plan: ShowPlan, id: string, type: CameraType): ShowPlan {
  const camera = find(plan, id);
  if (camera.type === type) return plan;
  return settle(setCamera(plan, id, row => ({ ...without(row, 'shareWith', 'released', 'customLinks'), type, controller: '', ...(type && plan.master.autoAdd ? { master: true } : {}), ...(type === '' && row.confirmed ? { released: true as const } : {}) })));
}
/** Puts a camera on a controller that is in Devices. Others on it stay: a RIO can hold several. */
export function assign(plan: ShowPlan, id: string, controller: string): ShowPlan {
  const camera = find(plan, id), target = findController(plan, controller);
  if (hostOf(plan, camera)?.id === target.id && camera.type !== 'Master') return plan;
  const type: CameraType = target.kind === 'RIO' ? 'RIO' : 'RCP', lanIp = target.kind === 'RIO' && target.lanIp === undefined && !camerasOn(plan, target.id).length ? camera.lanIp : undefined;
  let next = setCamera(plan, id, row => ({ ...without(row, 'shareWith', 'released', 'lanIp', 'customLinks'), type, controller: target.id, ...(plan.master.autoAdd ? { master: true } : {}) }));
  next = setController(target.kind === 'RIO' ? next : useSpare(next, target.id), target.id, row => ({ ...without(row, 'spare'), ...(lanIp !== undefined ? { lanIp } : {}),
    // A RIO nobody is on is numbered after the camera it is given to, not the lowest of those that come along with it.
    ...(row.kind === 'RIO' && row.numberedBy === undefined ? { numberedBy: id } : {}) }));
  return settle(next);
}
/** The camera will be on whichever RIO another camera gets. */
export function share(plan: ShowPlan, id: string, withCamera: string): ShowPlan {
  const camera = find(plan, id), other = find(plan, withCamera);
  if (id === withCamera) return refuse('A camera can’t share with itself');
  const host = hostOf(plan, other);
  if (host) return host.kind === 'RIO' ? assign(plan, camera.id, host.id) : refuse('Camera ' + other.number + ' isn’t on a RIO');
  for (let next: PlanCamera | undefined = other; next?.shareWith; next = cameraOf(plan, next.shareWith)) if (next.shareWith === id) return refuse('Camera ' + other.number + ' already shares camera ' + camera.number + '’s RIO');
  let next = setCamera(plan, id, row => ({ ...without(row, 'released', 'customLinks'), type: 'RIO', controller: '', shareWith: withCamera }));
  next = setCamera(next, withCamera, row => ({ ...row, type: 'RIO' }));
  return settle(next);
}
/** Takes a controller off a camera. It keeps its Type and is on nothing: it never goes to the Master by itself. */
export function unassign(plan: ShowPlan, id: string): ShowPlan {
  const camera = find(plan, id), host = hostOf(plan, camera);
  const type = camera.type === 'Master' ? '' : host ? host.kind === 'RIO' ? 'RIO' : 'RCP' : camera.type;
  return settle(setCamera(plan, id, row => ({ ...without(row, 'shareWith', 'customLinks'), type, controller: '', ...(row.confirmed ? { released: true as const } : {}) })));
}
/** Gives a camera a RIO others are on, and leaves them without one. */
export function take(plan: ShowPlan, id: string, controller: string): ShowPlan {
  let next = plan;
  for (const other of camerasOn(plan, controller)) if (other.id !== id) next = unassign(next, other.id);
  return assign(next, id, controller);
}
export const setCopy = (plan: ShowPlan, id: string, receiver: string, on: boolean): ShowPlan => {
  find(plan, id);
  if (receiver === 'master') return setCamera(plan, id, camera => ({ ...without(camera, 'customLinks'), master: on }));
  findController(plan, receiver);
  return setCamera(plan, id, camera => ({ ...without(camera, 'customLinks'), rcps: on ? [...new Set([...camera.rcps, receiver])] : camera.rcps.filter(row => row !== receiver) }));
};
/** The LAN IP of the RIO a camera is on, or will be on. Blank goes back to the one Defaults makes. */
export function setCameraLan(plan: ShowPlan, id: string, address: string): ShowPlan {
  const camera = find(plan, id), host = hostOf(plan, camera);
  if (host) return setLan(plan, host.id, address);
  if (camera.shareWith) return setCameraLan(plan, camera.shareWith, address);
  return setCamera(plan, id, row => address ? { ...row, lanIp: address } : without(row, 'lanIp'));
}

// ----- Controllers -----
export interface FoundController { id: string; kind: ControllerKind; serial: string; info: RecordValue; hubbleIp?: string; confirmed?: PlanController['confirmed'] }
const nextNumber = (plan: ShowPlan, kind: ControllerKind) => { let number = 1; while (plan.controllers.some(row => row.kind === kind && !row.spare && row.number === number)) number++; return number; };
const fresh = (found: FoundController): PlanController => ({ id: found.id, kind: found.kind, serial: found.serial, extraLans: [], ...(found.hubbleIp ? { hubbleIp: found.hubbleIp, remiIp: found.hubbleIp } : {}), confirmed: found.confirmed ?? null, info: found.info });
/** Adds a controller that was found, as a spare. Nothing on the sheet changes until it is given to a camera or an RCP. */
export function addController(plan: ShowPlan, found: FoundController, options: { clear?: boolean } = {}): ShowPlan {
  const known = plan.controllers.find(row => row.serial && row.serial.toUpperCase() === found.serial.toUpperCase());
  if (known) return refuse(shortSerial(found.serial) + ' is already in Devices');
  return { ...plan, controllers: [...plan.controllers, { ...fresh(found), spare: true, ...(options.clear ? { clearFirst: true as const } : { untouched: true as const }) }] };
}
/** A planned RCP, which has its cameras and its copies before there is one. */
export function addRcp(plan: ShowPlan, id: string, number = nextNumber(plan, 'RCP')): ShowPlan {
  if (plan.controllers.some(row => row.kind === 'RCP' && !row.spare && row.number === number)) refuse('RCP ' + number + ' is in use');
  return { ...plan, controllers: [...plan.controllers, { id, kind: 'RCP', serial: '', number, extraLans: [], confirmed: null, info: {} }] };
}
/** A spare RCP or Gateway becomes one of the show's, with the next number. */
export function useSpare(plan: ShowPlan, id: string): ShowPlan {
  const row = findController(plan, id);
  return row.kind === 'RIO' || !row.spare ? plan : setController(plan, id, controller => ({ ...without(controller, 'spare', 'untouched'), number: nextNumber(plan, row.kind) }));
}
/**
 * One controller takes another's place, or a planned RCP's. The newcomer takes its number, name, LAN IPs, cameras and
 * copies, and the old one becomes a spare with nothing on it. Keys that named the old one by id mean the new one.
 */
export function replace(plan: ShowPlan, old: string, by: string): ShowPlan {
  const from = findController(plan, old), to = findController(plan, by);
  if (from.id === to.id) return plan;
  if ((from.kind === 'RIO') !== (to.kind === 'RIO')) return refuse(spoken(plan, from) + ' can only be replaced by ' + (from.kind === 'RIO' ? 'a RIO' : 'an RCP or a Gateway'));
  if (camerasOn(plan, by).length) return refuse(spoken(plan, to) + ' is assigned to a camera. Swap them instead');
  const place = { ...(from.number !== undefined ? { number: from.number } : {}), ...(from.numberedBy !== undefined ? { numberedBy: from.numberedBy } : {}), ...(from.name !== undefined ? { name: from.name } : {}), ...(from.lanIp !== undefined ? { lanIp: from.lanIp } : {}) };
  const clean = (row: PlanController) => without(row, 'number', 'numberedBy', 'name', 'lanIp', 'spare', 'untouched');
  const controllers = plan.controllers.flatMap(row => row.id === by ? [{ ...clean(row), ...place, extraLans: from.extraLans, ...(from.wan && !to.wan ? { wan: from.wan } : {}) }] : row.id === old ? from.serial ? [{ ...without(clean(row), 'wan'), extraLans: [], spare: true as const }] : [] : [row]);
  const cameras = plan.cameras.map(row => ({ ...row, controller: row.controller === old ? by : row.controller, rcps: row.rcps.map(id => id === old ? by : id), ...(row.customLinks ? { customLinks: Object.fromEntries(Object.entries(row.customLinks).map(([to, from]) => [to === old ? by : to, from === old ? by : from])) } : {}) }));
  const aliases = from.serial ? plan.aliases : { ...Object.fromEntries(Object.entries(plan.aliases).map(([id, means]) => [id, means === old ? by : means])), [old]: by };
  return settle({ ...plan, controllers, cameras, aliases, master: plan.master.id === old ? { ...plan.master, id: by } : plan.master });
}
/** Two RIOs trade places: cameras, number, typed name and LAN IPs. No camera changes. */
export function swap(plan: ShowPlan, a: string, b: string): ShowPlan {
  const first = findController(plan, a), second = findController(plan, b);
  if (first.kind !== 'RIO' || second.kind !== 'RIO') return refuse('Only two RIOs can be swapped');
  if (a === b) return plan;
  const take = (row: PlanController, other: PlanController): PlanController => ({ ...without(row, 'numberedBy', 'name', 'lanIp', 'spare', 'untouched'), extraLans: other.extraLans, ...(other.numberedBy !== undefined ? { numberedBy: other.numberedBy } : {}), ...(other.name !== undefined ? { name: other.name } : {}), ...(other.lanIp !== undefined ? { lanIp: other.lanIp } : {}) });
  return settle({ ...plan, controllers: plan.controllers.map(row => row.id === a ? take(row, second) : row.id === b ? take(row, first) : row),
    cameras: plan.cameras.map(row => row.controller === a ? { ...without(row, 'customLinks'), controller: b } : row.controller === b ? { ...without(row, 'customLinks'), controller: a } : row) });
}
/** Takes a controller out of Devices. Its cameras stay on the sheet with no controller, and nothing is sent to it. */
export function removeController(plan: ShowPlan, id: string): ShowPlan {
  const target = findController(plan, id), on = new Set(camerasOn(plan, id).map(camera => camera.id)), wasMaster = plan.master.id === id;
  const planned = target.kind === 'RCP' && !!target.serial && !target.spare;
  // What other controllers copied from it stays on them until it is deleted there.
  const left: Removal[] = [];
  const cameras = plan.cameras.map(row => {
    let camera = row;
    if (on.has(row.id)) camera = { ...without(camera, 'shareWith', 'released'), controller: planned && row.controller === id ? id : '', type: camera.type === 'Master' ? 'Master' : target.kind === 'RIO' ? 'RIO' : 'RCP' };
    camera = camera.confirmed?.controller === id ? forgotten(camera, left) : copyForgotten(camera, id, left);
    return camera;
  });
  // An RCP of the show stays planned under its number, so its cameras and copies aren't lost with it.
  const controllers = planned ? plan.controllers.map(row => row.id === id ? { ...without(row, 'hubbleIp', 'remiIp', 'clearFirst', 'wan'), serial: '', confirmed: null, info: {} } : row) : plan.controllers.filter(row => row.id !== id);
  return settle({ ...plan, controllers, cameras, removals: [...plan.removals, ...left].filter(row => row.controller !== id).map(row => { const { [id]: gone, ...copies } = row.copies; void gone; return { ...row, copies }; }), master: wasMaster && !planned ? { ...plan.master, id: '' } : plan.master });
}
/** Everything on a controller is to be cleared. Its cameras stay on the sheet with no controller. */
export function clearController(plan: ShowPlan, id: string): ShowPlan {
  findController(plan, id);
  let next = plan;
  const left: Removal[] = [];
  for (const camera of camerasOn(plan, id)) next = setCamera(unassign(next, camera.id), camera.id, row => row.confirmed?.controller === id ? without(forgotten(row, left), 'released') : row);
  return settle(setController({ ...next, removals: [...next.removals, ...left].filter(row => row.controller !== id) }, id, row => ({ ...without(row, 'lanIp'), extraLans: [], clearFirst: true })));
}
export function renameController(plan: ShowPlan, id: string, name: string): ShowPlan {
  const automatic = nameOf(plan, without(findController(plan, id), 'name')), text = name.trim().slice(0, 160);
  return setController(plan, id, row => text && text !== automatic ? { ...row, name: text } : without(row, 'name'));
}
/** An RCP's or a Gateway's number. A RIO's follows its camera. */
export function numberController(plan: ShowPlan, id: string, number: number): ShowPlan {
  const target = findController(plan, id), value = deviceNumber(number);
  if (target.kind === 'RIO') return refuse('A RIO takes its camera’s number');
  if (value === null) return refuse('Enter a number from 1 to ' + highestNumber);
  if (plan.controllers.some(row => row.id !== id && row.kind === target.kind && !row.spare && row.number === value)) refuse(target.kind + ' ' + value + ' is in use');
  return setController(plan, id, row => ({ ...row, number: value }));
}
export const setLan = (plan: ShowPlan, id: string, address: string): ShowPlan => { findController(plan, id); return setController(plan, id, row => address ? { ...without(row, 'untouched'), lanIp: address } : without(row, 'lanIp', 'untouched')); };
export const noLan = (plan: ShowPlan, id: string): ShowPlan => { findController(plan, id); return setController(plan, id, row => ({ ...without(row, 'untouched'), lanIp: '' })); };
export const setExtraLans = (plan: ShowPlan, id: string, extraLans: LanAddress[]): ShowPlan => { findController(plan, id); return setController(plan, id, row => ({ ...without(row, 'untouched'), extraLans })); };
/** Takes one LAN IP off a controller. Its other addresses and its cameras stay. */
export function dropLan(plan: ShowPlan, id: string, address: string): ShowPlan {
  const row = findController(plan, id), is = (lan: string) => lan.split('/')[0] === address, extra = (lans: string[]) => lans.map((lan, index) => ({ id: 'lan-' + (index + 2), address: lan }));
  // Nothing was ever set on one that was only added, so what it has now is what it is to keep.
  if (row.untouched) { const [first, ...rest] = (row.confirmed?.lans ?? []).map(lan => lan.address).filter(lan => !is(lan)); return setExtraLans(first ? setLan(plan, id, first) : noLan(plan, id), id, extra(rest)); }
  const others = row.extraLans.filter(lan => !is(lan.address));
  if (!is(lanOf(plan, row))) return others.length === row.extraLans.length ? plan : setExtraLans(plan, id, others);
  const [first, ...rest] = others.map(lan => lan.address);
  return setExtraLans(first ? setLan(plan, id, first) : noLan(plan, id), id, extra(rest));
}
export const setWan = (plan: ShowPlan, id: string, wan: WanSettings | undefined): ShowPlan => { findController(plan, id); return setController(plan, id, row => wan ? { ...without(row, 'untouched'), wan } : without(row, 'wan')); };
export const setAddresses = (plan: ShowPlan, id: string, hubbleIp: string, remiIp: string): ShowPlan => { findController(plan, id); return setController(plan, id, row => ({ ...without(row, 'hubbleIp', 'remiIp'), ...(hubbleIp ? { hubbleIp } : {}), ...(remiIp ? { remiIp } : {}) })); };
/** The project's Master. Cameras on the old one stay on it, and go to the new one by REMI. */
export function setMaster(plan: ShowPlan, id: string): ShowPlan {
  if (id === plan.master.id) return plan;
  if (id && findController(plan, id).kind === 'RIO') return refuse('A RIO can’t be the Master');
  const old = masterOf(plan), cameras = plan.cameras.map(camera => {
    if (camera.type === 'Master' && old) return { ...camera, type: 'RCP' as const, controller: old.id, master: !!id };
    return camera.rcps.includes(id) ? { ...camera, master: true, rcps: camera.rcps.filter(row => row !== id) } : camera;
  });
  return settle({ ...plan, cameras, master: { ...plan.master, id } });
}
export const setAutoMaster = (plan: ShowPlan, autoAdd: boolean): ShowPlan => ({ ...plan, master: { ...plan.master, autoAdd } });

// ----- What a controller says that the plan doesn't -----
/** The owner keeps the controller's values: the plan takes them, and they are confirmed. */
export function useControllerValues(plan: ShowPlan, id: string, values: RecordValue): ShowPlan {
  const camera = find(plan, id);
  if (!camera.confirmed) return refuse('That camera isn’t on a controller');
  let next = plan;
  for (const field of sentFields) if (field in values) next = setSetting(next, id, field, values[field]);
  return setCamera(next, id, row => ({ ...row, confirmed: { ...row.confirmed!, values: { ...row.confirmed!.values, ...values } } }));
}
/** The owner keeps the sheet's values: what the controller said is what it has now, so the sheet's are sent again. */
export const keepSheetValues = (plan: ShowPlan, id: string, values: RecordValue): ShowPlan => { find(plan, id); return setCamera(plan, id, row => row.confirmed ? { ...row, confirmed: { ...row.confirmed, values: { ...row.confirmed.values, ...values } } } : row); };
/** A camera found on a controller comes onto the sheet as it is there, so there is nothing to send. */
export function adoptCamera(plan: ShowPlan, id: string, controller: string, found: { key: string; number: string; name: string; values: RecordValue }): ShowPlan {
  const host = findController(plan, controller), taken = new Set(plan.cameras.map(row => row.number)), number = deviceNumber(found.number);
  if (plan.cameras.some(row => row.confirmed?.controller === controller && row.confirmed.key === found.key)) return refuse('That camera is already on the sheet');
  let free = number ?? 1;
  while (taken.has(String(free))) free++;
  const { number: was, name, ...settings } = found.values;
  void was; void name;
  return settle({ ...useSpare(plan, controller), cameras: [...plan.cameras, { id, number: String(free), name: found.name, settings, type: host.id === plan.master.id ? 'Master' : host.kind === 'RIO' ? 'RIO' : 'RCP', controller: host.id === plan.master.id ? '' : host.id, master: false, rcps: [], confirmed: { controller, key: found.key, values: { ...settings, number: found.number, name: found.name }, links: {}, copies: {} } }] });
}
/** The camera has gone from its controller, so it is made there again. */
export function restoreToController(plan: ShowPlan, id: string): ShowPlan {
  const left: Removal[] = [], camera = forgotten(find(plan, id), left);
  return { ...setCamera(plan, id, () => camera), removals: [...plan.removals, ...left] };
}
/** Puts a camera's settings back to what its controller confirmed. */
export function revertSettings(plan: ShowPlan, id: string, fields: readonly string[] = sentFields): ShowPlan {
  const camera = find(plan, id);
  let next = plan;
  for (const field of fields) if (camera.confirmed && field in camera.confirmed.values && plannedValue(camera, field) !== camera.confirmed.values[field]) next = setSetting(next, id, field, camera.confirmed.values[field]);
  return next;
}
