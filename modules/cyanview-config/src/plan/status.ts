import type { RecordValue } from '../model.js';
import { camerasByHost, cameraOf, controllerOf, hostOf, lanOf, linksOf, masterOf, nameOf, remiAddress, spoken } from './derive.js';
import type { Links, PlanCamera, PlanController, ShowPlan } from './types.js';

// What isn't sent yet, worked out by comparing the plan with what each controller last confirmed. Nothing marks a change:
// a value typed back to what its controller has is sent, and a step that was confirmed is done, whatever happened to the
// send it was part of.

/** The camera settings a controller is sent, in the order the sheet has them. Camera Enabled and Priority go at once. */
export const sentSettings = ['model', 'ip', 'port', 'login', 'password', 'usb', 'lens', 'lensPort', 'lensIp',
  'irisMotor', 'irisMin', 'irisMax', 'irisTorque', 'irisDirection', 'zoomMotor', 'zoomTorque', 'zoomDirection', 'focusMotor', 'focusTorque', 'focusDirection'] as const;
export const sentFields = ['number', 'name', ...sentSettings] as const;
export type SentField = typeof sentFields[number];
const said = (value: unknown) => value === undefined || value === null ? '' : String(value).trim();
/** Settings a camera has no use for, as its model and lens are now: they are never sent, so they never differ. */
export function settingUsed(settings: RecordValue, field: string): boolean {
  const usb = said(settings.model) === 'Alpha-USB', lens = said(settings.lens) || 'None';
  if (['ip', 'port', 'login', 'password'].includes(field)) return !usb;
  if (field === 'usb') return usb;
  if (field === 'lensPort') return lens !== 'None' && lens !== 'cmotion cGate';
  if (field === 'lensIp') return lens === 'cmotion cGate';
  const axis = /^(iris|zoom|focus)(Motor|Min|Max|Torque|Direction)$/.exec(field);
  if (!axis) return true;
  const tilta = lens === 'Tilta - Nucleus-M', torque = lens === 'ARRI - cforce' || lens === 'cmotion cGate';
  if (settings.lensParamsEditable === false || !tilta && !torque) return false;
  // An axis is off until it is turned on, and goes whole.
  if (Array.isArray(settings.enabledLensAxes) && !settings.enabledLensAxes.includes(axis[1])) return false;
  return axis[2] === 'Motor' ? tilta : axis[2] === 'Torque' || axis[2] === 'Direction' ? torque : true;
}
export const plannedValue = (camera: PlanCamera, field: string) => field === 'number' || field === 'name' ? camera[field] : camera.settings[field];
/** Two values of a setting a controller would read as the same. */
export function sameSetting(field: string, planned: unknown, confirmed: unknown): boolean {
  const a = said(planned), b = said(confirmed);
  if (a === b) return true;
  // A blank port is the one the controller loads with the model, and Hubble never sends one (a Burano's 22).
  if (field === 'port') return a === '';
  if (field === 'lens' || field === 'lensPort') return (a || 'None') === (b || 'None');
  if (field === 'usb') return (a || 'USB · Automatic') === (b || 'USB · Automatic');
  return false;
}
/** The copies that can exist now: a link whose either end isn't here yet is planned, and isn't a change to send. */
export function presentLinks(plan: ShowPlan, links: Links): Links {
  const here = (id: string) => !!controllerOf(plan, id)?.serial, out: Links = {};
  const reachable = (id: string, seen = new Set<string>()): boolean => here(id) && (!(id in links) || !seen.has(id) && reachable(links[id]!, seen.add(id)));
  for (const [to, from] of Object.entries(links)) if (reachable(to) && here(from)) out[to] = from;
  return out;
}

export interface CameraDifference {
  /** It isn't on the controller it is to be on: it is made there, and comes off the one it is on after. */
  place: boolean;
  fields: SentField[];
  add: Links;
  remove: string[];
  /** It comes off its controller and goes on nothing. */
  release: boolean;
}
const none: CameraDifference = { place: false, fields: [], add: {}, remove: [], release: false };
export function cameraDifference(plan: ShowPlan, camera: PlanCamera, host = hostOf(plan, camera)): CameraDifference {
  const confirmed = camera.confirmed;
  // With nothing to be on yet, a camera works on where it is, unless it was removed from there on purpose. One that was
  // only half made there never worked, so it isn't left there.
  if (!host?.serial) return confirmed && (camera.released || confirmed.partial) ? { ...none, release: true, remove: Object.keys(confirmed.links) } : none;
  const place = !confirmed || confirmed.controller !== host.id, wanted = presentLinks(plan, linksOf(plan, camera, host));
  // A setting the camera had no use for when it was confirmed, as a motor is with no lens, counts as blank there. One whose
  // values were never confirmed at all has nothing said of it.
  const known = !!confirmed && Object.keys(confirmed.values).length > 0;
  const fields = place || confirmed.partial || !known ? [] : sentFields.filter(field => (field === 'number' || field === 'name' || settingUsed(camera.settings, field)) &&
    (field in confirmed.values || said(plannedValue(camera, field)) !== '') && !sameSetting(field, plannedValue(camera, field), confirmed.values[field]));
  const moved = (to: string, from: string) => { const at = confirmed?.linkedAt?.[to], parent = controllerOf(plan, from); return !!at && !!parent && remiAddress(parent) !== at; };
  const add: Links = {}, remove: string[] = [];
  for (const [to, from] of Object.entries(wanted)) if (place || confirmed!.links[to] !== from || moved(to, from)) add[to] = from;
  if (confirmed) for (const to of Object.keys(confirmed.links)) if (!(to in wanted) || to in add) remove.push(to);
  return { place: place || !!confirmed?.partial, fields, add, remove, release: false };
}
export const cameraDiffers = (difference: CameraDifference) => difference.place || difference.release || difference.fields.length > 0 || Object.keys(difference.add).length > 0 || difference.remove.length > 0;

export interface LanDifference { main: boolean; add: string[]; remove: string[]; wan: boolean }
export function lanDifference(plan: ShowPlan, controller: PlanController, wantedMain = lanOf(plan, controller)): LanDifference {
  const confirmed = controller.confirmed;
  if (!controller.serial || !confirmed || controller.untouched) return { main: false, add: [], remove: [], wan: false };
  const wanted = [wantedMain, ...controller.extraLans.map(row => row.address)].filter(Boolean), have = confirmed.lans.map(row => row.address);
  const a = controller.wan, b = confirmed.wan;
  return {
    main: wantedMain ? !have.includes(wantedMain) : false,
    add: wanted.filter(address => !have.includes(address)), remove: have.filter(address => !wanted.includes(address)),
    wan: !!a && (a.dhcp !== !!b?.dhcp || !a.dhcp && (['address', 'gateway', 'dns1', 'dns2'] as const).some(field => said(a[field]) !== said(b?.[field]))),
  };
}
export const lanDiffers = (difference: LanDifference) => difference.add.length > 0 || difference.remove.length > 0 || difference.wan;

export interface Change { id: string; camera?: string; controller?: string; kind: 'place' | 'setting' | 'copy' | 'remove' | 'lan' | 'wan' | 'clear'; text: string; needs: string[] }
/** Everything not sent, one line for each, with the controllers each needs online. */
export function changesOf(plan: ShowPlan): Change[] {
  const out: Change[] = [], name = (id: string) => { const row = controllerOf(plan, id); return row ? spoken(plan, row) : 'a removed controller'; }, hosts = camerasByHost(plan);
  for (const controller of plan.controllers) {
    if (!controller.serial) continue;
    const difference = lanDifference(plan, controller);
    if (controller.clearFirst) out.push({ id: controller.id + ':clear', controller: controller.id, kind: 'clear', text: 'Clear existing configuration', needs: [controller.id] });
    for (const address of difference.remove) out.push({ id: controller.id + ':lan-:' + address, controller: controller.id, kind: 'lan', text: 'Remove LAN IP ' + address.split('/')[0], needs: [controller.id] });
    for (const address of difference.add) out.push({ id: controller.id + ':lan+:' + address, controller: controller.id, kind: 'lan', text: 'LAN IP ' + address.split('/')[0], needs: [controller.id] });
    if (difference.wan) out.push({ id: controller.id + ':wan', controller: controller.id, kind: 'wan', text: 'WAN settings', needs: [controller.id] });
  }
  for (const [host, rows] of [...hosts, ['', plan.cameras.filter(camera => !hostOf(plan, camera))] as const]) for (const camera of rows) {
    const difference = cameraDifference(plan, camera), id = camera.id;
    if (difference.release) out.push({ id: id + ':release', camera: id, kind: 'remove', text: 'Remove from ' + name(camera.confirmed!.controller), needs: [camera.confirmed!.controller] });
    if (difference.place) out.push({ id: id + ':place', camera: id, kind: 'place', text: 'Controller ' + name(host), needs: [host] });
    for (const field of difference.fields) out.push({ id: id + ':setting:' + field, camera: id, kind: 'setting', text: field, needs: [host] });
    for (const [to, from] of Object.entries(difference.add)) out.push({ id: id + ':copy+:' + to, camera: id, kind: 'copy', text: to === masterOf(plan)?.id ? 'Master' : name(to), needs: [to, from] });
    if (!difference.place && !difference.release) for (const to of difference.remove) if (!(to in difference.add)) out.push({ id: id + ':copy-:' + to, camera: id, kind: 'copy', text: 'Remove from ' + name(to), needs: [to] });
  }
  plan.removals.forEach((row, index) => out.push({ id: 'removal:' + index, controller: row.controller, kind: 'remove', text: 'Delete camera ' + row.number + ' from ' + name(row.controller), needs: [row.controller] }));
  return out;
}

export interface Live {
  online(controller: string): boolean | null;
  /** What a controller's last read said that differs from what it confirmed, by camera. */
  observed?(camera: string): { kind: 'differs' | 'missing' | 'unlinked'; controller: string; values?: RecordValue } | undefined;
  /** How a camera's last send ended, while it stands. */
  failed?(camera: string): string | undefined;
}
export type CameraStatus = { state: 'sync' | 'not-sent' | 'pending' | 'unassigned' | 'elsewhere' | 'differs' | 'missing' | 'unlinked' | 'failed' | 'unchecked'; text: string; controller?: string };
/** What Sync says of a camera that isn't in a running send. */
export function cameraStatus(plan: ShowPlan, camera: PlanCamera, live: Live): CameraStatus {
  const failed = live.failed?.(camera.id), host = hostOf(plan, camera), observed = live.observed?.(camera.id), difference = cameraDifference(plan, camera, host);
  if (failed) return { state: 'failed', text: failed };
  if (observed) {
    const at = controllerOf(plan, observed.controller), where = at ? spoken(plan, at) : 'its controller';
    return observed.kind === 'differs' ? { state: 'differs', text: 'Differs on ' + where, controller: observed.controller } : observed.kind === 'missing' ? { state: 'missing', text: 'Missing on ' + where, controller: observed.controller } : { state: 'unlinked', text: 'Not connected to Master', controller: observed.controller };
  }
  if (!host?.serial) {
    const now = camera.confirmed && !camera.released && !camera.confirmed.partial ? controllerOf(plan, camera.confirmed.controller) : undefined;
    if (now) return { state: 'elsewhere', text: 'Active on ' + (now.id === plan.master.id ? 'Master' : spoken(plan, now)), controller: now.id };
    if (camera.shareWith && !host) return { state: 'unassigned', text: 'Waiting for camera ' + (cameraOf(plan, camera.shareWith)?.number ?? '') + '’s RIO' };
    return { state: 'unassigned', text: host ? nameOf(plan, host) + ' not assigned' : camera.type ? camera.type + ' not assigned' : 'Type not set' };
  }
  const lan = lanDifference(plan, host), differs = cameraDiffers(difference) || host.kind === 'RIO' && lanDiffers(lan);
  if (!differs) return camera.confirmed && Object.keys(camera.confirmed.values).length ? { state: 'sync', text: live.online(host.id) === false ? 'In sync · ' + spoken(plan, host) + ' offline' : 'In sync' } : { state: 'unchecked', text: 'Not checked' };
  const needs = [host.id, ...Object.keys(difference.add), ...Object.values(difference.add)], off = needs.find(id => live.online(id) === false), offline = off && controllerOf(plan, off);
  return offline ? { state: 'pending', text: 'Waiting for ' + spoken(plan, offline), controller: offline.id } : { state: 'not-sent', text: 'Not sent' };
}
