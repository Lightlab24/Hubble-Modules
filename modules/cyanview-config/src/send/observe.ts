import { normalizedLabel, object, type RecordValue } from '../model.js';
import { normalizeSnapshot } from '../normalize.js';
import { sameLensConnection } from '../lens-connection.js';
import { controllerOf } from '../plan/derive.js';
import { sameSetting, sentFields } from '../plan/status.js';
import type { PlanController, ShowPlan } from '../plan/types.js';
import { isRemiModel } from '../remi-model.js';
import { readLans } from './device.js';

// What a controller says, next to what it confirmed. A difference is only told: nothing here changes the plan, and the
// owner keeps the sheet's value or takes the controller's.

export interface ObservedCamera { kind: 'differs' | 'missing' | 'unlinked'; controller: string; values?: RecordValue }
export interface ExistingCamera { key: string; number: string; name: string; model: string; ip: string; copy: boolean }
export interface Observed {
  cameras: Map<string, ObservedCamera>;
  /** Cameras on the controller that no camera on the sheet knows. */
  existing: ExistingCamera[];
  /** LAN IPs it has and didn't confirm, and the other way round. */
  lans: { added: string[]; missing: string[] };
}
/** Whether a controller's own setting is what it confirmed, after the same clean-up it was written with. */
function same(field: string, serial: string, confirmed: unknown, read: unknown) {
  if (field === 'model') return normalizedLabel(confirmed) === normalizedLabel(read);
  if (field === 'lens') return normalizedLabel(confirmed || 'None') === normalizedLabel(read || 'None');
  if (field === 'lensPort') return sameLensConnection(serial, confirmed, read);
  return sameSetting(field, confirmed, read);
}
export function observe(plan: ShowPlan, controller: PlanController, config: RecordValue): Observed {
  const snapshot = normalizeSnapshot(config, String(controller.info.address ?? '')), rows = new Map(snapshot.cameras.map(row => [String(row.elementKey), row as RecordValue])), raw = object(config.Camera);
  const cameras = new Map<string, ObservedCamera>(), known = new Set<string>();
  for (const camera of plan.cameras) {
    const confirmed = camera.confirmed;
    if (!confirmed) continue;
    const copy = confirmed.copies[controller.id];
    if (copy) { known.add(copy); if (!rows.has(copy) && !cameras.has(camera.id)) cameras.set(camera.id, controller.id === plan.master.id ? { kind: 'unlinked', controller: controller.id } : { kind: 'missing', controller: controller.id }); }
    if (confirmed.controller !== controller.id) continue;
    known.add(confirmed.key);
    const row = rows.get(confirmed.key);
    if (!row) { cameras.set(camera.id, { kind: 'missing', controller: controller.id }); continue; }
    if (confirmed.partial) continue;
    const values: RecordValue = {}, listed = object(raw[confirmed.key]);
    for (const field of sentFields) {
      if (!(field in confirmed.values)) continue;
      // A Burano takes a port and never lists one, so nothing is said of what isn't listed.
      const label = ({ ip: 'IP', port: 'Port', login: 'Login', password: 'Password' } as Record<string, string>)[field];
      if (label && !(label in listed) || !(field in row) && field !== 'lens') continue;
      if (!same(field, controller.serial, confirmed.values[field], row[field])) values[field] = row[field];
    }
    if (Object.keys(values).length) cameras.set(camera.id, { kind: 'differs', controller: controller.id, values });
  }
  for (const row of plan.removals) { if (row.controller === controller.id) known.add(row.key); const copy = row.copies[controller.id]; if (copy) known.add(copy); }
  const existing = snapshot.cameras.filter(row => !known.has(String(row.elementKey))).map(row => ({ key: String(row.elementKey), number: row.number, name: row.name, model: row.model, ip: row.ip, copy: isRemiModel(row.modelLabel) }));
  const have = readLans(config, String(controller.info.address ?? '')).lans.map(row => row.address), had = controllerOf(plan, controller.id)?.confirmed?.lans.map(row => row.address) ?? have;
  return { cameras, existing, lans: { added: have.filter(address => !had.includes(address)), missing: had.filter(address => !have.includes(address)) } };
}
