import { baseFromSerial, type BlankDevice, type Plan, type RecordValue } from '../model.js';
import { controllerOf, hostOf, hubbleAddress, lanOf, nameOf, numberOf } from './derive.js';
import type { PlanController, ShowPlan } from './types.js';

// The plan as the rest of the module reads it: the keys, live status, Panel settings, Firmware, Support capture and Camera
// Enabled. They ask which controllers there are and which camera is which element on each, so this says what is on the
// gear, which is what was last confirmed. Nothing writes to it.

/** A copy's row, under an id that stays when the copy is made again. Before format 2 it had the element in it. */
export const copyRowId = (controller: string, camera: string) => controller + ':copy:' + camera;
export const deviceRow = (plan: ShowPlan, controller: PlanController, number = numberOf(plan, controller)): RecordValue => ({
  ...controller.info, ...(number === null ? {} : { number }), id: controller.id, serial: controller.serial, kind: controller.kind, name: nameOf(plan, controller, number), base: baseFromSerial(controller.serial) || String(controller.info.base ?? ''),
  address: hubbleAddress(controller), alias: (controller.confirmed?.lans[0]?.address ?? lanOf(plan, controller)).split('/')[0] ?? '', online: null,
});
const imported = 'Cyan - Imported';
export function planView(plan: ShowPlan): Plan {
  const here = plan.controllers.filter(row => row.serial), devices = here.map(row => deviceRow(plan, row)), cameras: RecordValue[] = [];
  for (const camera of plan.cameras) {
    const confirmed = camera.confirmed, at = confirmed && controllerOf(plan, confirmed.controller), host = hostOf(plan, camera);
    if (!confirmed || !at?.serial) { if (host?.serial) cameras.push({ ...camera.settings, id: camera.id, device: host.id, number: camera.number, name: camera.name, dirty: ['number'], isNew: true }); continue; }
    // A number that isn't on the controller yet is said by `dirty`, as it always was, so a key doesn't reach the wrong camera.
    const sent = !confirmed.partial && String(confirmed.values.number ?? '') === camera.number, number = String(confirmed.values.number ?? camera.number), name = String(confirmed.values.name ?? camera.name);
    cameras.push({ ...camera.settings, id: camera.id, device: at.id, elementKey: confirmed.key, number: camera.number, name: camera.name, dirty: sent ? [] : ['number'], isNew: !!confirmed.partial });
    for (const [to, from] of Object.entries(confirmed.links)) {
      const on = controllerOf(plan, to), source = controllerOf(plan, from), key = confirmed.copies[to];
      if (!on?.serial || !source?.serial || !key) continue;
      cameras.push({ id: copyRowId(to, camera.id), formerId: to + ':camera:' + key, device: to, elementKey: key, number, name, model: imported, modelLabel: imported, dirty: [],
        remi: { peer: source.serial.toLowerCase(), selector: '', connection: '', sourceKey: from === at.id ? confirmed.key : confirmed.copies[from] ?? '', origin: { serial: at.serial, model: String(camera.settings.model ?? '') } } });
    }
  }
  const lans = here.flatMap(row => (row.confirmed?.lans ?? []).map((lan): RecordValue => ({ id: row.id + ':lan:' + lan.key, device: row.id, elementKey: lan.key, type: 'LAN', iface: lan.iface, current: lan.address, planned: lan.address, operation: 'Keep', dirty: [] })));
  const blankDevices = plan.controllers.filter(row => !row.serial).map((row): BlankDevice => ({ id: row.id, kind: row.kind, number: row.number ?? 0, name: nameOf(plan, row), lan: lanOf(plan, row).split('/')[0] ?? '' }));
  return { formatVersion: 1, devices, cameras, lans, uiState: plan.uiState, aliases: plan.aliases, blankDevices, ...(plan.master.id ? { master: plan.master } : {}), ...(plan.defaults ? { defaults: plan.defaults } : {}),
    ...(plan.cameraLogins ? { cameraLogins: plan.cameraLogins } : {}), ...(plan.savedDevices ? { savedDevices: plan.savedDevices } : {}), ...(plan.panelPresets ? { panelPresets: plan.panelPresets } : {}) };
}
