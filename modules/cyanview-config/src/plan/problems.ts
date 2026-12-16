import { modelPort } from '../camera-ports.js';
import { lensConnectionTarget, sameLensConnection } from '../lens-connection.js';
import { baseFromSerial } from '../model.js';
import { camerasOn, hostOf, lanOf, linksOf, spoken } from './derive.js';
import type { PlanCamera, PlanController, ShowPlan } from './types.js';

// What is wrong with a camera that its controller took without a word (asked Dec 16, 2026: "make sure everything is correct
// and shows the correct problem"). In sync only says a controller has the settings. These say why a camera still won't work:
// first what the sheet itself shows, so it is seen before anything is sent, then what the controller reports live.

/** What the controllers report about the cameras on them. */
export interface Seen {
  controllerOnline(id: string): boolean | null;
  /** Whether a camera and its external lens answer its controller, and Cyanview's own Enabled. Null or nothing while not reported. */
  camera(id: string): { online?: boolean | null; lens?: boolean | null; enabled?: boolean | null } | undefined;
  /** How many cameras a controller has that aren't on the sheet. */
  existing?(controller: string): number;
  /** An address this controller shares, with who else has it, as it is said. */
  clash?(controller: string): { address: string; other: string } | undefined;
}
export interface CameraProblem {
  kind: 'same-ip' | 'lan-clash' | 'network' | 'lens-port' | 'full' | 'camera-offline' | 'lens-offline';
  /** For the Sync cell. */
  text: string;
  /** The whole of it, and what to look at. */
  detail: string; check: string[];
  /** The cell it is about. */
  field?: 'ip' | 'lensPort' | 'source';
}
const said = (value: unknown) => String(value ?? '').trim();
const number = (address: string) => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
const isAddress = (value: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(value) && value.split('.').every(part => Number(part) <= 255);
const onNetwork = (address: string, net: string) => { const [ip = '', bits = '16'] = net.split('/'), size = 2 ** (32 - Number(bits)); return isAddress(ip) && Math.floor(number(address) / size) === Math.floor(number(ip) / size); };
const usb = (camera: PlanCamera) => said(camera.settings.model) === 'Alpha-USB';
const ipOf = (camera: PlanCamera) => { const ip = said(camera.settings.ip); return !usb(camera) && isAddress(ip) ? ip : ''; };
const portOf = (camera: PlanCamera) => said(camera.settings.port) || modelPort(camera.settings.model);
const lensPort = (camera: PlanCamera) => { const lens = said(camera.settings.lens), port = said(camera.settings.lensPort); return lens && lens !== 'None' && port && port !== 'None' ? port : ''; };
/** "Port 1", for a connection on the controller itself, or the whole of it. */
const portWords = (host: PlanController, port: string) => { const target = lensConnectionTarget(host.serial, port); return target && host.serial.toUpperCase().endsWith(target.device.toUpperCase()) ? 'Port ' + target.port : port; };

/** Every network a controller has an address on: those it has, and those it will be given. */
export const networksOf = (plan: ShowPlan, host: PlanController) => [...new Set([lanOf(plan, host), ...host.extraLans.map(lan => lan.address), ...(host.confirmed?.lans.map(lan => lan.address) ?? []), host.hubbleIp ? host.hubbleIp + '/16' : '', baseFromSerial(host.serial) ? baseFromSerial(host.serial) + '/16' : ''].filter(Boolean))];
/** How many cameras a controller can hold, or nothing where it says unlimited or hasn't said. */
export const limitOf = (host: PlanController) => /^\d+$/.test(said(host.info.capacity)) ? Number(host.info.capacity) : undefined;
/** The cameras a controller holds once the plan is sent, its own and copies, with those that aren't on the sheet. */
export function holds(plan: ShowPlan, host: PlanController, existing = 0): number {
  const copies = plan.cameras.filter(camera => host.id in linksOf(plan, camera)).length;
  return camerasOn(plan, host.id).length + copies + (host.clearFirst ? 0 : existing);
}

/** Another controller the plan gives the same LAN IP. */
export function typedTwice(plan: ShowPlan, host: PlanController): { address: string; other: string; id: string } | undefined {
  const lans = (row: PlanController) => row.untouched ? [] : [lanOf(plan, row), ...row.extraLans.map(lan => lan.address)].filter(Boolean).map(lan => lan.split('/')[0]!), mine = lans(host);
  for (const row of plan.controllers) if (row.id !== host.id && row.serial) { const address = lans(row).find(lan => mine.includes(lan)); if (address) return { address, other: spoken(plan, row), id: row.id }; }
  return undefined;
}

/** What is wrong with the plan itself, whether or not it was sent. */
export function planProblem(plan: ShowPlan, camera: PlanCamera, seen: Pick<Seen, 'existing' | 'clash'> = {}): CameraProblem | null {
  const ip = ipOf(camera), host = hostOf(plan, camera);
  if (ip) {
    // Several cameras can stand behind one address on ports of their own.
    const twin = plan.cameras.find(other => other.id !== camera.id && ipOf(other) === ip && portOf(other) === portOf(camera));
    if (twin) return { kind: 'same-ip', field: 'ip', text: 'Same IP as camera ' + twin.number, detail: 'Cameras ' + [camera, twin].map(row => row.number).sort((a, b) => Number(a) - Number(b)).join(' and ') + ' both have ' + ip, check: ['Give one of them its own camera IP'] };
    const holder = plan.controllers.find(row => row.serial && [lanOf(plan, row), ...row.extraLans.map(lan => lan.address)].some(lan => lan.split('/')[0] === ip));
    if (holder) return { kind: 'same-ip', field: 'ip', text: 'Same IP as ' + spoken(plan, holder), detail: ip + ' is the LAN IP of ' + spoken(plan, holder), check: ['Change the camera IP or the LAN IP'] };
  }
  if (!host?.serial) return null;
  const name = spoken(plan, host), wan = host.wan ?? host.confirmed?.wan;
  const clash = seen.clash?.(host.id) ?? typedTwice(plan, host);
  if (clash) return { kind: 'lan-clash', text: 'Same LAN IP as ' + clash.other, detail: clash.address + ' is the LAN IP of both ' + name + ' and ' + clash.other, check: ['Cameras on both can drop while they share it', 'Only one of them can keep it'] };
  // A controller with a gateway can reach other networks through it, so nothing can be said of those.
  if (ip && !wan?.dhcp && !said(wan?.gateway) && (host.kind === 'RIO' || host.confirmed)) {
    const networks = networksOf(plan, host);
    if (!networks.some(net => onNetwork(ip, net))) return { kind: 'network', field: 'ip', text: 'Not on ' + name + '’s network', detail: name + ' can’t reach ' + ip, check: ['Its addresses are ' + networks.map(net => net.split('/')[0]).join(', '), 'Change the camera IP, or give ' + name + ' a LAN IP on the camera’s network'] };
  }
  const port = lensPort(camera), other = port && camerasOn(plan, host.id).find(row => row.id !== camera.id && lensPort(row) && sameLensConnection(host.serial, port, lensPort(row)));
  if (other) return { kind: 'lens-port', field: 'lensPort', text: 'Lens ' + portWords(host, port) + ' is camera ' + other.number + '’s', detail: 'Cameras ' + camera.number + ' and ' + other.number + ' both use lens ' + portWords(host, port) + ' on ' + name, check: ['Change the lens connection of one of them'] };
  const limit = limitOf(host);
  if (limit !== undefined && camera.confirmed?.controller !== host.id) {
    const existing = seen.existing?.(host.id) ?? 0, total = holds(plan, host, existing);
    if (total > limit) return { kind: 'full', field: 'source', text: name + ' is full', detail: name + ' holds ' + limit + (limit === 1 ? ' camera' : ' cameras') + ', and would have ' + total, check: [...(existing && !host.clearFirst ? [existing + (existing === 1 ? ' camera' : ' cameras') + ' on it ' + (existing === 1 ? 'is' : 'are') + ' not on the sheet. Delete or add ' + (existing === 1 ? 'it' : 'them') + ' in its settings'] : []), 'Put this camera on another controller'] };
  }
  return null;
}
/** What the controller reports of a camera it has. Only for one that is sent, switched on, and on a controller that answers. */
export function liveProblem(plan: ShowPlan, camera: PlanCamera, seen: Seen): CameraProblem | null {
  const host = hostOf(plan, camera), live = seen.camera(camera.id);
  if (!host?.serial || !live || live.enabled === false || seen.controllerOnline(host.id) === false || camera.confirmed?.controller !== host.id) return null;
  const name = spoken(plan, host), port = lensPort(camera), lensOff = live.lens === false && !!port, at = port ? portWords(host, port) : '', ip = ipOf(camera);
  if (live.online === false) return { kind: 'camera-offline', text: 'Camera not answering', detail: name + ' has the settings, and camera ' + camera.number + ' doesn’t answer it',
    check: ['Power and network cable at the camera', ...(ip ? ['IP ' + ip + (portOf(camera) ? ', port ' + portOf(camera) : '') + ', and the username and password on the camera'] : usb(camera) ? ['The USB cable to ' + name] : []), ...(lensOff ? ['Its lens on ' + at + ' isn’t responding either'] : [])] };
  if (lensOff) return { kind: 'lens-offline', field: 'lensPort', text: 'Lens not responding on ' + at, detail: 'Camera ' + camera.number + ' is online, and its lens isn’t', check: ['The lens cable on ' + at + ' of ' + name, 'Lens power, and that the lens model is ' + said(camera.settings.lens)] };
  return null;
}
export const cameraProblem = (plan: ShowPlan, camera: PlanCamera, seen: Seen) => planProblem(plan, camera, seen) ?? liveProblem(plan, camera, seen);
