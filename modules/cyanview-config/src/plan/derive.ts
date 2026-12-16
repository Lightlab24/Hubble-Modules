import { deviceNumber, fillAddress, fillName, initialDefaults, type CyanviewDefaults } from '../defaults-model.js';
import { baseFromSerial } from '../model.js';
import type { CameraType, Links, PlanCamera, PlanController, ShowPlan } from './types.js';

// What follows from the plan and isn't kept in it.

const defaultsOf = (plan: ShowPlan): CyanviewDefaults => plan.defaults ?? initialDefaults();
export const controllerOf = (plan: ShowPlan, id: string) => plan.controllers.find(row => row.id === id);
export const cameraOf = (plan: ShowPlan, id: string) => plan.cameras.find(row => row.id === id);
export const masterOf = (plan: ShowPlan) => controllerOf(plan, plan.master.id);
/** The show's RCPs and Gateways in number order, here or planned. */
export const receivers = (plan: ShowPlan) => plan.controllers.filter(row => row.kind !== 'RIO' && !row.spare).sort((a, b) => (a.number ?? 0) - (b.number ?? 0));

/**
 * The controller a camera is on. One on the Master is wherever the Master is, and one that shares a RIO another camera
 * doesn't have yet is wherever that camera goes.
 */
export function hostOf(plan: ShowPlan, camera: PlanCamera, seen = new Set<string>()): PlanController | undefined {
  if (seen.has(camera.id)) return undefined;
  if (camera.type === 'Master') return masterOf(plan);
  if (camera.controller) return controllerOf(plan, camera.controller);
  const other = camera.shareWith ? cameraOf(plan, camera.shareWith) : undefined;
  return other ? hostOf(plan, other, seen.add(camera.id)) : undefined;
}
/** Every camera by the controller it is on, worked out once for a whole sheet. */
export function camerasByHost(plan: ShowPlan): Map<string, PlanCamera[]> {
  const rows = new Map<string, PlanCamera[]>();
  for (const camera of plan.cameras) {
    const host = hostOf(plan, camera);
    if (host) rows.set(host.id, [...(rows.get(host.id) ?? []), camera]);
  }
  return rows;
}
export const camerasOn = (plan: ShowPlan, id: string) => plan.cameras.filter(camera => hostOf(plan, camera)?.id === id);

/**
 * A RIO's number is a camera's that is on it: the one it was first numbered after while that camera is still there,
 * otherwise the lowest. Every camera is on one controller and has its own number, so two RIOs can't share one, and a
 * RIO never gives a camera a number (Dec 15, 2026: RIO 7 made camera 3 into a second camera 7).
 */
export function numberOf(plan: ShowPlan, controller: PlanController, on = camerasOn(plan, controller.id)): number | null {
  if (controller.kind !== 'RIO') return deviceNumber(controller.number);
  const kept = on.find(camera => camera.id === controller.numberedBy), numbers = on.map(camera => deviceNumber(camera.number)).filter(value => value !== null);
  return (kept && deviceNumber(kept.number)) ?? (numbers.length ? Math.min(...numbers) : null);
}
export const automaticName = (plan: ShowPlan, controller: PlanController, number = numberOf(plan, controller)) =>
  number === null ? '' : fillName(defaultsOf(plan).devices[controller.kind].name, { number });
export const nameOf = (plan: ShowPlan, controller: PlanController, number = numberOf(plan, controller)) => controller.name || automaticName(plan, controller, number) || controller.serial || controller.kind;
/** An address from Defaults with its prefix, or '' when Defaults has none for this kind or the number doesn't fit. */
export function automaticLan(plan: ShowPlan, kind: PlanController['kind'], number: number | null): string {
  if (number === null) return '';
  const row = defaultsOf(plan).devices[kind], { address } = fillAddress(row.lan, number);
  return address ? address + '/' + (row.mask || '16') : '';
}
export const withPrefix = (address: string, prefix = '16') => !address || address.includes('/') ? address : address + '/' + prefix;
/** The main LAN IP a controller is to have. */
export function lanOf(plan: ShowPlan, controller: PlanController, number = numberOf(plan, controller)): string {
  if (controller.lanIp !== undefined) return withPrefix(controller.lanIp, defaultsOf(plan).devices[controller.kind].mask || '16');
  return controller.spare ? '' : automaticLan(plan, controller.kind, number);
}
/** The LAN IP a camera's RIO has, or will have once there is one. */
export function plannedLanOf(plan: ShowPlan, camera: PlanCamera): string {
  const host = hostOf(plan, camera);
  if (host) return lanOf(plan, host);
  if (camera.type !== 'RIO') return '';
  const first = camera.shareWith ? cameraOf(plan, camera.shareWith) ?? camera : camera;
  return first.lanIp ? withPrefix(first.lanIp) : automaticLan(plan, 'RIO', deviceNumber(first.number));
}
export const shortSerial = (serial: string) => serial.replace(/^CY-[A-Z]+-/i, '');
/** A controller as it is said beside a camera: RIO 34-143, or RCP 1. */
export const spoken = (plan: ShowPlan, controller: PlanController) => controller.kind === 'RIO' ? 'RIO ' + shortSerial(controller.serial) : nameOf(plan, controller);
export const hubbleAddress = (controller: PlanController) => controller.hubbleIp || String(controller.info.address ?? '') || baseFromSerial(controller.serial) || String(controller.info.base ?? '');
export const remiAddress = (controller: PlanController) => controller.remiIp || controller.hubbleIp || baseFromSerial(controller.serial) || '';

/**
 * Where each copy of a camera is to come from: the Master from the camera's own controller, and every other RCP from the
 * Master. With Master off each RCP copies straight from the camera's own controller.
 */
export function linksOf(plan: ShowPlan, camera: PlanCamera, host = hostOf(plan, camera)): Links {
  const links: Links = {};
  if (!host) return links;
  if (camera.customLinks) return camera.customLinks;
  const hub = camera.master ? masterOf(plan) : undefined;
  if (hub && hub.id !== host.id) links[hub.id] = host.id;
  const from = hub?.id ?? host.id;
  for (const id of camera.rcps) {
    const receiver = controllerOf(plan, id);
    if (receiver && receiver.kind !== 'RIO' && !receiver.spare && id !== host.id && id !== hub?.id) links[id] = from;
  }
  return links;
}
export const typeOfKind = (kind: PlanController['kind']): CameraType => kind === 'RIO' ? 'RIO' : 'RCP';
