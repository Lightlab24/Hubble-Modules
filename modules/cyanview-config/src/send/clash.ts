import { baseFromSerial, validIp, type RecordValue } from '../model.js';
import { normalizeSnapshot } from '../normalize.js';
import type { ClientFactory } from '../operations.js';
import { controllerOf, lanOf } from '../plan/derive.js';
import type { PlanController, ShowPlan } from '../plan/types.js';
import { readLans } from './device.js';

// Two controllers with one LAN IP (asked Dec 16, 2026). RIO 32-20 was taken out of Hubble with 10.20.101.112 still on it, so
// RIO 33-156 couldn't have it, and nothing said why until a send failed. With both on the network, cameras on either can drop.
// Everything here only looks. What a controller keeps or gives up is the owner's to say.

export interface LanClash { address: string; /** Those in Devices that have it, or are to. */ controllers: string[]; /** One that isn't in Devices, and the cameras on it. */ outside?: string; cameras?: string[] }
export interface Outside { lans: string[]; cameras: string[]; /** How many looks in a row didn't find it. */ missed: number }
const bare = (address: string) => address.split('/')[0]!;
export const plannedLans = (plan: ShowPlan, row: PlanController) => row.untouched ? [] : [lanOf(plan, row), ...row.extraLans.map(lan => lan.address)].filter(Boolean).map(bare);
const inPlan = (plan: ShowPlan, serial: string) => plan.controllers.some(row => row.serial.toUpperCase() === serial.toUpperCase());

/** `have` is what a controller in Devices says it has now, or nothing while it hasn't been read. */
export function lanClashes(plan: ShowPlan, have: (id: string) => string[] | undefined, outside: ReadonlyMap<string, Outside>): LanClash[] {
  const on = new Map<string, Set<string>>(), wanted = new Map<string, Set<string>>(), put = (map: Map<string, Set<string>>, address: string, id: string) => { map.set(address, (map.get(address) ?? new Set()).add(id)); };
  for (const row of plan.controllers) { if (!row.serial) continue; for (const address of have(row.id) ?? []) { put(on, address, row.id); put(wanted, address, row.id); } for (const address of plannedLans(plan, row)) put(wanted, address, row.id); }
  const out: LanClash[] = [...on].filter(([, ids]) => ids.size > 1).map(([address, ids]) => ({ address, controllers: [...ids].sort() }));
  // One outside Devices clashes with an address as soon as it is wanted: sending it would be refused.
  for (const [serial, row] of outside) if (!inPlan(plan, serial)) for (const address of row.lans) { const ids = wanted.get(address); if (ids) out.push({ address, controllers: [...ids].sort(), outside: serial, cameras: row.cameras }); }
  return out.sort((a, b) => (a.address + (a.outside ?? '')).localeCompare(b.address + (b.outside ?? '')));
}

/** Looks for controllers outside Devices that have an address this project uses. */
export class OutsideLook {
  found = new Map<string, Outside>();
  private looks = 0;
  constructor(private client: ClientFactory, private openMs = 1500) {}
  /**
   * Those that were in Devices before are asked at the address their serial gives, which no other controller has. Where two
   * share an address only one of them answers on it, so that finds one the address alone can miss. The addresses
   * themselves are tried on every fifth look, for a controller that Hubble never had.
   */
  async look(plan: ShowPlan, signal: AbortSignal): Promise<void> {
    const saved = [...new Set([...(plan.savedDevices ?? []).map(row => String(row.serial ?? '')), ...this.found.keys()])].filter(serial => serial && !inPlan(plan, serial)).slice(0, 64), seen = new Map<string, Outside>();
    const ask = async (address: string, serial?: string) => {
      const client = this.client(address);
      try {
        await client.connect(AbortSignal.any([signal, AbortSignal.timeout(this.openMs)]));
        if (!client.serial || serial && client.serial.toUpperCase() !== serial.toUpperCase() || inPlan(plan, client.serial)) return;
        const { lans } = readLans(client.config, address), cameras = (normalizeSnapshot(client.config, address).cameras as RecordValue[]).filter(row => !row.remi).map(row => row.number + ' · ' + row.name);
        seen.set(client.serial.toUpperCase(), { lans: lans.map(row => bare(row.address)), cameras: cameras.slice(0, 32), missed: 0 });
      } catch { /* Nothing answered there. */ } finally { client.close(); }
    };
    const jobs = saved.flatMap(serial => { const base = baseFromSerial(serial); return base ? [() => ask(base, serial)] : []; });
    if (this.looks++ % 5 === 0) for (const address of [...new Set(plan.controllers.flatMap(row => row.serial ? plannedLans(plan, row) : []))].filter(validIp).slice(0, 128)) jobs.push(() => ask(address));
    const next = jobs[Symbol.iterator]();
    await Promise.all(Array.from({ length: 6 }, async () => { for (const job of next) { if (signal.aborted) return; await job(); } }));
    if (signal.aborted) return;
    // One that didn't answer this once may only have been busy.
    for (const [serial, row] of this.found) if (!seen.has(serial) && row.missed < 2) seen.set(serial, { ...row, missed: row.missed + 1 });
    this.found = seen;
  }
}
export const controllerSaid = (plan: ShowPlan, id: string, config: RecordValue | undefined) => config && controllerOf(plan, id) ? readLans(config, '').lans.map(row => bare(row.address)) : undefined;
