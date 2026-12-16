import { modelPort } from '../camera-ports.js';
import type { RecordValue } from '../model.js';
import { cameraOf, camerasByHost, camerasOn, controllerOf, hostOf, lanOf, linksOf, masterOf, nameOf, numberOf, plannedLanOf, receivers, shortSerial, spoken } from '../plan/derive.js';
import * as edit from '../plan/edits.js';
import { cameraDifference, cameraDiffers, cameraStatus, changesOf, lanDifference, lanDiffers, plannedValue, sameSetting, sentFields, type CameraStatus, type Live } from '../plan/status.js';
import { holds, limitOf, liveProblem, planProblem, type CameraProblem, type Seen } from '../plan/problems.js';
import type { PlanCamera, PlanController, ShowPlan } from '../plan/types.js';
import { deviceRow } from '../plan/view.js';

// The plan as the Cameras sheet draws it. The sheet's own scripts change a row and then ask for it to be kept, so a row is
// a copy to write on: `kept` says what was changed on it, as edits of the plan.

/** What a row has beside its camera's own settings. None of it is ever put back into the plan from a row. */
const own = new Set(['id', 'device', 'number', 'name', 'dirty', 'pending', 'result', 'revision', 'jobs', 'deleting', 'online', 'elementKey', 'sourceType', 'marks', 'removeStaged', 'cameraEnabled']);
export interface CameraRow extends RecordValue { id: string; number: string; name: string; device: string; dirty: Set<string>; marks: Set<string> }
export const list = (words: readonly (string | number)[]) => words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words.at(-1);
export const many = (count: number, word: string) => count + ' ' + word + (count === 1 ? '' : 's');

/** The columns of a camera that aren't sent yet. */
export function marksOf(plan: ShowPlan, camera: PlanCamera, host = hostOf(plan, camera)): Set<string> {
  const difference = cameraDifference(plan, camera, host), marks = new Set<string>();
  for (const field of difference.fields) marks.add(field);
  if (difference.place) { marks.add('source'); if (!camera.confirmed || controllerOf(plan, camera.confirmed.controller)?.kind !== host?.kind) marks.add('sourceType'); }
  if (difference.release) marks.add('source');
  // A copy that is only made again because its camera is, isn't a change of its own.
  const links = host?.serial ? linksOf(plan, camera, host) : {}, had = camera.confirmed?.links ?? {}, master = masterOf(plan)?.id;
  for (const to of new Set([...Object.keys(difference.add), ...difference.remove])) if ((to in links) !== (to in had) || difference.add[to] && had[to] !== difference.add[to]) marks.add(to === master ? 'remiMaster' : 'remi:' + to);
  if (host?.kind === 'RIO' && lanDiffers(lanDifference(plan, host))) marks.add('lan');
  return marks;
}
export function cameraRow(plan: ShowPlan, camera: PlanCamera, host = hostOf(plan, camera)): CameraRow {
  const marks = marksOf(plan, camera, host);
  return { ...structuredClone(camera.settings), id: camera.id, number: camera.number, name: camera.name, device: host?.serial ? host.id : '', sourceType: camera.type, elementKey: camera.confirmed?.key ?? '', marks, dirty: marks, pending: marks.size > 0, result: 'In sync', revision: 0, jobs: 0, deleting: false, online: null };
}
export function cameraRows(plan: ShowPlan): CameraRow[] {
  const hosts = new Map([...camerasByHost(plan)].flatMap(([id, rows]) => rows.map(row => [row.id, controllerOf(plan, id)] as const)));
  return plan.cameras.map(camera => cameraRow(plan, camera, hosts.get(camera.id)));
}
export const deviceRows = (plan: ShowPlan) => plan.controllers.filter(row => row.serial).map(row => deviceRow(plan, row));

const settingsOf = (row: RecordValue) => Object.fromEntries(Object.entries(row).filter(([field, value]) => !own.has(field) && value !== undefined));
/** A setting left blank and one that was never there are the same: nothing was changed. */
const text = (value: unknown) => JSON.stringify(value ?? '');
/**
 * The plan with what was changed on the rows: settings, numbers and names, and rows added or taken away. A number that is
 * in use is refused and named in `refused`, and everything else is kept. Two rows that took each other's number trade.
 */
export function kept(plan: ShowPlan, rows: readonly CameraRow[], add: (row: CameraRow) => Partial<PlanCamera> = () => ({})): { plan: ShowPlan; changed: string[]; refused: { id: string; field: string; value: string; why: string }[] } {
  let next = plan;
  const changed = new Set<string>(), refused: { id: string; field: string; value: string; why: string }[] = [], byId = new Map(rows.map(row => [row.id, row]));
  for (const camera of plan.cameras) if (!byId.has(camera.id)) { next = edit.deleteCamera(next, camera.id); changed.add(camera.id); }
  for (const row of rows) {
    const camera = cameraOf(next, row.id);
    if (!camera) {
      const extra = add(row);
      next = edit.addCamera(next, { id: row.id, number: String(row.number), name: String(row.name), settings: settingsOf(row), type: extra.type ?? '' });
      next = { ...next, cameras: next.cameras.map(item => item.id === row.id ? { ...item, ...extra } : item) };
      changed.add(row.id); continue;
    }
    const was = camera.settings, now = settingsOf(row);
    for (const field of new Set([...Object.keys(was), ...Object.keys(now)])) if (!own.has(field) && text(was[field]) !== text(now[field])) { next = edit.setSetting(next, row.id, field, now[field] ?? ''); changed.add(row.id); }
    if (camera.name !== String(row.name)) { next = edit.setSetting(next, row.id, 'name', row.name); changed.add(row.id); }
  }
  const numbers = rows.filter(row => cameraOf(next, row.id) && cameraOf(next, row.id)!.number !== String(row.number)), wanted = new Map(numbers.map(row => [row.id, String(row.number).trim()]));
  // Several at once, as a fill or a paste makes: they are put on together, so one may take what another is leaving.
  const taken = new Map(next.cameras.filter(camera => !wanted.has(camera.id)).map(camera => [camera.number, camera])), used = new Set<string>();
  const good = numbers.filter(row => {
    const number = wanted.get(row.id)!, other = taken.get(String(Number(number)));
    const why = !/^\d+$/.test(number) || Number(number) < 1 || Number(number) > 999 ? 'Enter a number from 1 to 999' : other ? 'Camera number ' + Number(number) + ' is in use by ' + (other.name || 'another camera') : used.has(String(Number(number))) ? 'Two cameras can’t both be ' + Number(number) : '';
    if (why) refused.push({ id: row.id, field: 'number', value: number, why }); else used.add(String(Number(number)));
    return !why;
  });
  if (good.length) {
    const to = new Map(good.map(row => [row.id, String(Number(row.number))]));
    // One that keeps its number because its own was refused can still hold the one another was given.
    const held = new Set(next.cameras.filter(camera => !to.has(camera.id)).map(camera => camera.number));
    for (const [id, number] of [...to]) if (held.has(number)) { to.delete(id); refused.push({ id, field: 'number', value: number, why: 'Camera number ' + number + ' is in use' }); }
    next = edit.settle({ ...next, cameras: next.cameras.map(camera => to.has(camera.id) ? { ...camera, number: to.get(camera.id)! } : camera) });
    for (const id of to.keys()) changed.add(id);
  }
  return { plan: next, changed: [...changed], refused };
}

// ----- What the Controller and REMI cells say -----
export const typeLabels = { RIO: 'RIO', RCP: 'RCP', Master: 'Master', '': '' } as const;
export interface CellText { text: string; note?: string; /** Nothing is chosen, and the text asks for it. */ ask?: boolean; tip?: string; locked?: boolean; /** Worked out for a controller that isn't there yet. */ planned?: boolean }
export function controllerText(plan: ShowPlan, camera: PlanCamera): CellText {
  const host = hostOf(plan, camera);
  if (!host) {
    if (camera.shareWith) return { text: 'Shared with camera ' + (cameraOf(plan, camera.shareWith)?.number ?? '') };
    return { text: camera.type === 'RIO' ? 'Add RIO' : camera.type === 'RCP' ? 'Select RCP' : camera.type === 'Master' ? 'Select Master' : 'Add controller', ask: true };
  }
  const others = host.kind === 'RIO' ? camerasOn(plan, host.id).filter(row => row.id !== camera.id) : [];
  if (host.kind === 'RIO') return { text: spoken(plan, host), ...(others.length ? { note: 'shared with ' + list(others.map(row => row.number)) } : {}), tip: host.serial };
  if (host.kind === 'Gateway') return { text: host.serial ? 'Gateway ' + shortSerial(host.serial) : nameOf(plan, host), ...(host.serial ? {} : { note: 'not assigned' }), tip: nameOf(plan, host) + (host.serial ? ' · ' + host.serial : ' has no controller yet') };
  return { text: nameOf(plan, host), note: host.serial ? shortSerial(host.serial) : 'not assigned', tip: host.serial || nameOf(plan, host) + ' has no controller yet' };
}
const ip = (address: string) => address.split('/')[0] ?? '';
export const isAddress = (value: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(value) && value.split('.').every(part => Number(part) <= 255);
/** Who has an address already, other than the one asking. */
export function addressHolder(plan: ShowPlan, address: string, self: { camera?: string; controller?: string }): string {
  const controller = plan.controllers.find(row => row.id !== self.controller && row.serial && [lanOf(plan, row), ...row.extraLans.map(lan => lan.address)].some(lan => ip(lan) === address));
  if (controller) return controller.kind === 'RIO' ? spoken(plan, controller) + (camerasOn(plan, controller.id).length ? ' (camera ' + list(camerasOn(plan, controller.id).map(row => row.number)) + ')' : '') : nameOf(plan, controller);
  const camera = plan.cameras.find(row => row.id !== self.camera && String(row.settings.ip ?? '').trim() === address);
  return camera ? 'camera ' + camera.number : '';
}
export function lanText(plan: ShowPlan, camera: PlanCamera): CellText & { invalid?: string } {
  const host = hostOf(plan, camera), address = ip(plannedLanOf(plan, camera));
  if (camera.type !== 'RIO') return { text: host ? ip(lanOf(plan, host)) : '', locked: true, ...(host ? { tip: 'Set in Devices' } : {}) };
  const extra = host?.extraLans.length ?? 0, holder = address && addressHolder(plan, address, { camera: camera.id, ...(host ? { controller: host.id } : {}) });
  return { text: address, ...(extra ? { note: '+' + extra } : {}), ...(address && !isAddress(address) ? { invalid: 'Not an IP address' } : holder ? { invalid: address + ' is already assigned to ' + holder } : {}), ...(!host ? { planned: true } : {}), ...(!host && !camera.lanIp ? { tip: 'From Defaults. Applied when a controller is assigned' } : {}) };
}
export interface RemiCell { on: boolean; source?: boolean; locked?: string; tip?: string }
export function remiCell(plan: ShowPlan, camera: PlanCamera, column: 'master' | string): RemiCell {
  const host = hostOf(plan, camera), master = masterOf(plan), receiver = column === 'master' ? master : controllerOf(plan, column), name = column === 'master' ? 'the Master' : receiver ? nameOf(plan, receiver) : '';
  if (receiver && host?.id === receiver.id || column === 'master' && camera.type === 'Master') return { on: true, source: true, tip: 'Camera ' + camera.number + ' is configured directly on ' + name };
  if (column === 'master' && !master) return { on: camera.master, tip: 'Select the Master in the Controller heading' };
  const on = column === 'master' ? camera.master : camera.customLinks ? column in camera.customLinks : camera.rcps.includes(column);
  return { on, ...(receiver && !receiver.serial ? { tip: 'Applied when a controller is assigned to ' + name } : {}) };
}
/** The REMI lane's circles: every RCP and Gateway of the show but the Master, which has a column of its own. */
export const remiColumns = (plan: ShowPlan): PlanController[] => receivers(plan).filter(row => row.id !== plan.master.id);

// ----- The list of controllers for a camera -----
export interface ControllerChoice { value: string; label: string; group: string; search?: string; /** The controller it is about, so a list can say whether that is online. */ controller?: string }
const on = (plan: ShowPlan, controller: PlanController) => { const rows = camerasOn(plan, controller.id); return rows.length ? 'camera ' + list(rows.map(row => row.number)) : 'no camera'; };
export function controllerChoices(plan: ShowPlan, camera: PlanCamera, found: readonly { serial: string; id: string }[] = []): ControllerChoice[] {
  const host = hostOf(plan, camera), rows: ControllerChoice[] = [], rios = plan.controllers.filter(row => row.kind === 'RIO');
  const wants = camera.type === 'RIO' || camera.type === '', room = (row: PlanController) => { const limit = limitOf(row); return limit !== undefined && holds(plan, row) >= limit ? ' · full' : ''; }, add = (group: string, controller: PlanController, note: string) => rows.push({ value: 'assign:' + controller.id, label: spoken(plan, controller) + ' · ' + note + room(controller), group, search: controller.serial, ...(controller.serial ? { controller: controller.id } : {}) });
  if (wants) {
    for (const row of found) if (/^CY-RIO-/i.test(row.serial) && !plan.controllers.some(item => item.serial.toUpperCase() === row.serial.toUpperCase())) rows.push({ value: 'found:' + row.id, label: 'RIO ' + shortSerial(row.serial), group: 'Found on the network', search: row.serial });
    for (const row of rios.filter(item => !camerasOn(plan, item.id).length)) add('Spare RIOs', row, 'spare');
    // Sharing is first: it takes a RIO from nobody, so it is what a RIO's name typed or pasted in the cell means.
    const used = rios.filter(item => item.id !== host?.id && camerasOn(plan, item.id).length);
    for (const row of used) add('Share', row, on(plan, row));
    for (const row of used) rows.push(host?.kind === 'RIO' ? { value: 'swap:' + row.id, label: 'Swap with ' + spoken(plan, row) + ' · ' + on(plan, row), group: 'Swap', search: row.serial, controller: row.id } : { value: 'take:' + row.id, label: 'Reassign ' + spoken(plan, row) + ' · ' + on(plan, row), group: 'Reassign', search: row.serial, controller: row.id });
    for (const other of plan.cameras) if (other.id !== camera.id && other.type === 'RIO' && !hostOf(plan, other) && other.shareWith !== camera.id) rows.push({ value: 'share:' + other.id, label: 'Share camera ' + other.number + '’s RIO', group: 'Share' });
  }
  if (camera.type !== 'RIO') for (const row of receivers(plan)) if (row.id !== plan.master.id && row.id !== host?.id) rows.push({ value: 'assign:' + row.id, label: nameOf(plan, row) + (row.serial ? ' · ' + shortSerial(row.serial) : ' · not assigned'), group: 'RCPs', ...(row.serial ? { controller: row.id } : {}) });
  rows.push({ value: 'add', label: 'Add a controller…', group: 'More' });
  if (host?.serial) rows.push({ value: 'settings:' + host.id, label: 'Settings for ' + spoken(plan, host) + '…', group: 'More' });
  if (host || camera.shareWith) rows.push({ value: 'remove', label: host?.kind === 'RIO' ? 'Remove ' + spoken(plan, host) : 'Remove controller', group: 'More' });
  return rows;
}

// ----- Sync, and what is not sent -----
export interface Sending { state: string; done: number; total: number; cameras: Record<string, { text: string; done: number; total: number; waits?: string; active?: boolean; joining?: boolean }>; controllers: Record<string, { text: string; active?: boolean; waits?: string }>; failed: Record<string, string> }
/**
 * The port a camera has or will get. One nobody typed is the controller's own: what it confirmed for this model, or the one
 * it loads with it, so the sheet says it before anything is sent.
 */
export function portText(camera: PlanCamera): { text: string; own?: true } {
  const typed = String(camera.settings.port ?? '').trim(), confirmed = camera.confirmed?.values;
  if (typed || camera.settings.model === 'Alpha-USB') return { text: typed };
  return { text: confirmed && confirmed.model === camera.settings.model && String(confirmed.port ?? '') || modelPort(camera.settings.model), own: true };
}
export interface SyncText { text: string; state: CameraStatus['state'] | 'sending' | 'queued' | 'problem' | 'not-working'; tip?: string; controller?: string; problem?: CameraProblem }
export function syncText(plan: ShowPlan, camera: PlanCamera, live: Live & { seen?: Seen }, sending?: Sending): SyncText {
  const step = sending && sending.state !== 'idle' ? sending.cameras[camera.id] : undefined;
  if (step?.waits) { const row = controllerOf(plan, step.waits); return { state: 'pending', text: 'Waiting for ' + (row ? spoken(plan, row) : 'its controller'), controller: step.waits }; }
  if (step?.joining) return { state: 'sending', text: step.text };
  if (step?.active) return { state: 'sending', text: step.text + ' · ' + Math.min(step.done + 1, step.total) + ' of ' + step.total };
  if (step) return { state: 'queued', text: 'Next: ' + step.text };
  const status = cameraStatus(plan, camera, { ...live, failed: id => { const host = hostOf(plan, camera); return sending?.failed[id] ?? (host?.kind === 'RIO' ? sending?.failed[host.id] : undefined); } });
  if (status.state === 'failed') status.text = status.text.replace(/CY-([A-Z]+)-(\d+-\d+)/g, (_, kind: string, rest: string) => (kind === 'GATEWAY' || kind === 'GWY' ? 'Gateway' : kind) + ' ' + rest);
  if (!live.seen || !['sync', 'not-sent', 'unchecked', 'pending'].includes(status.state)) return status;
  // What is wrong with the sheet comes before whether it was sent. What the controller reports counts once it was.
  const wrong = planProblem(plan, camera, live.seen);
  if (wrong) return { state: 'problem', text: wrong.text, problem: wrong };
  const still = status.state === 'sync' ? liveProblem(plan, camera, live.seen) : null;
  return still ? { state: 'not-working', text: still.text, problem: still } : status;
}
const words: Record<string, string> = { number: 'Number', name: 'Name', model: 'Model', ip: 'Camera IP', port: 'Port', login: 'Username', password: 'Password', usb: 'USB', lens: 'Lens model', lensPort: 'Lens connection', lensIp: 'Lens IP' };
export const settingWord = (field: string) => words[field] ?? field.replace(/^(iris|zoom|focus)/, axis => axis[0]!.toUpperCase() + axis.slice(1) + ' ').replace(/Min$/, 'open').replace(/Max$/, 'closed').replace(/(Motor|Torque|Direction)$/, part => part.toLowerCase());
export interface ChangeLine { id: string; text: string; was?: string; now?: string; /** What Cancel puts back, or nothing when it can't be put back on its own. */ cancel?: 'settings' | 'place' | 'copies' | 'lan' | 'wan' | 'clear' | 'removal'; field?: string }
export interface ChangeGroup { id: string; kind: 'camera' | 'controller'; title: string; lines: ChangeLine[]; waits?: string }
const shown = (field: string, value: unknown) => field === 'password' ? '••••' : String(value ?? '') || 'blank';
/** Everything not sent, under the camera or the controller it is about. */
export function changeGroups(plan: ShowPlan, live: Live): ChangeGroup[] {
  const groups = new Map<string, ChangeGroup>();
  for (const change of changesOf(plan)) {
    const camera = change.camera ? cameraOf(plan, change.camera) : undefined, controller = change.controller ? controllerOf(plan, change.controller) : undefined, key = camera ? camera.id : 'controller:' + change.controller;
    const group = groups.get(key) ?? { id: key, kind: camera ? 'camera' as const : 'controller' as const, title: camera ? 'Camera ' + camera.number + (camera.name ? ' · ' + camera.name : '') : controller ? spoken(plan, controller) + (controller.kind === 'RIO' && numberOf(plan, controller) !== null ? ' · ' + nameOf(plan, controller) : '') : 'A controller', lines: [] };
    groups.set(key, group);
    const off = change.needs.find(id => live.online(id) === false), offline = off && controllerOf(plan, off);
    if (offline) group.waits ??= spoken(plan, offline);
    if (change.kind === 'setting' && camera) { const field = change.text; group.lines.push({ id: change.id, text: settingWord(field), was: shown(field, camera.confirmed?.values[field]), now: shown(field, plannedValue(camera, field)), cancel: 'settings', field }); }
    else group.lines.push({ id: change.id, text: change.text, ...(change.kind === 'copy' && !cameraDifference(plan, camera!).place ? { cancel: 'copies' as const } : change.kind === 'place' && camera?.confirmed || change.id.endsWith(':release') ? { cancel: 'place' as const } : change.kind === 'lan' ? { cancel: 'lan' as const } : change.kind === 'wan' ? { cancel: 'wan' as const } : change.kind === 'clear' ? { cancel: 'clear' as const } : {}) });
  }
  return [...groups.values()].sort((a, b) => Number(a.kind === 'controller') - Number(b.kind === 'controller'));
}
/** Puts one change back to what is confirmed. */
export function cancelled(plan: ShowPlan, group: ChangeGroup, line?: ChangeLine): ShowPlan {
  const lines = line ? [line] : group.lines;
  let next = plan;
  for (const row of lines) {
    if (group.kind === 'camera') {
      const camera = cameraOf(next, group.id), confirmed = camera?.confirmed;
      if (!camera || !confirmed) continue;
      if (row.cancel === 'settings' && row.field) next = edit.revertSettings(next, camera.id, [row.field]);
      else if (row.cancel === 'place' && controllerOf(next, confirmed.controller)) next = confirmed.controller === next.master.id ? edit.setType(next, camera.id, 'Master') : edit.assign(next, camera.id, confirmed.controller);
      if (row.cancel === 'copies' || row.cancel === 'place') {
        const master = next.master.id;
        next = { ...next, cameras: next.cameras.map(item => { if (item.id !== camera.id) return item; const { customLinks, ...rest } = item; void customLinks; return { ...rest, master: master in confirmed.links || confirmed.controller === master && item.master, rcps: Object.keys(confirmed.links).filter(id => id !== master && controllerOf(next, id)) }; }) };
      }
    } else {
      const id = group.id.slice('controller:'.length), controller = controllerOf(next, id);
      if (!controller) continue;
      const lans = controller.confirmed?.lans.map(lan => lan.address) ?? [];
      if (row.cancel === 'lan') next = edit.setExtraLans(lans[0] ? edit.setLan(next, id, lans[0]) : edit.noLan(next, id), id, lans.slice(1).map((address, index) => ({ id: 'lan-' + (index + 2), address })));
      else if (row.cancel === 'wan') next = edit.setWan(next, id, controller.confirmed?.wan);
      else if (row.cancel === 'clear') next = { ...next, controllers: next.controllers.map(item => { if (item.id !== id) return item; const { clearFirst, ...rest } = item; void clearFirst; return rest; }) };
    }
  }
  return edit.settle(next);
}
/** The counts on the Cameras line. */
export function needsController(plan: ShowPlan): PlanCamera[] { return plan.cameras.filter(camera => { const host = hostOf(plan, camera); return !host?.serial; }); }
/** Whether anything a camera has is different from what its controller confirmed. */
export const cameraNotSent = (plan: ShowPlan, camera: PlanCamera) => cameraDiffers(cameraDifference(plan, camera));
export { sameSetting, sentFields };
