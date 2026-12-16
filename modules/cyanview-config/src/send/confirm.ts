import type { RecordValue } from '../model.js';
import { hostOf, lanOf } from '../plan/derive.js';
import type { ConfirmedLan, PlanCamera, Removal, ShowPlan, WanSettings } from '../plan/types.js';

// What a controller has confirmed, one thing at a time, and what each leaves on the plan. The worker writes these to its
// journal as they happen and they are put into the saved plan later (journal.ts), so each says everything it means.
// They change only what is confirmed and what is still to be deleted. Nothing here touches what a person set.

export type Confirmation =
  /** The camera is an element on a controller. `partial` until everything it needs is there too. */
  | { kind: 'placed'; camera: string; controller: string; key: string; values: RecordValue; partial?: true; number: string; name: string }
  | { kind: 'settings'; camera: string; controller: string; key: string; values: RecordValue }
  | { kind: 'copied'; camera: string; to: string; from: string; key: string; at: string; number: string; name: string }
  | { kind: 'uncopied'; camera: string; to: string }
  /** Elements that are no longer on a controller, whatever they were. */
  | { kind: 'gone'; controller: string; keys: string[] }
  | { kind: 'cleared'; controller: string }
  /** What became of a camera or copy whose making was never answered: the element it left, or nothing. It is to come off. */
  | { kind: 'looked'; camera: string; controller: string; copy: boolean; key?: string; number: string; name: string }
  | { kind: 'lans'; controller: string; lans: ConfirmedLan[]; wan?: WanSettings }
  /** A project was opened and this controller read for the first time since: what it has is what it confirmed. */
  | { kind: 'compared'; controller: string; cameras: { camera: string; key: string; values: RecordValue }[]; gone: string[]; /** Copies another project left of cameras this one copies here itself. */ stale?: { key: string; number: string; name: string }[] };

const without = (row: Record<string, string> | undefined, key: string) => { const { [key]: gone, ...rest } = row ?? {}; void gone; return rest; };
/**
 * Takes a copy off what is confirmed, with every copy made from it. Those others can't work any more but are still on
 * their controllers, so each is left to be deleted there.
 */
function dropCopy(camera: PlanCamera, to: string, removals: Removal[], gone = true): PlanCamera {
  const confirmed = camera.confirmed!;
  if (!(to in confirmed.links)) return camera;
  if (!gone) removals.push({ controller: to, key: confirmed.copies[to] ?? '', number: String(confirmed.values.number ?? camera.number), name: String(confirmed.values.name ?? camera.name), copies: {} });
  const children = Object.keys(confirmed.links).filter(id => confirmed.links[id] === to);
  let next: PlanCamera = { ...camera, confirmed: { ...confirmed, links: without(confirmed.links, to), copies: without(confirmed.copies, to), ...(confirmed.linkedAt ? { linkedAt: without(confirmed.linkedAt, to) } : {}) } };
  for (const child of children) next = dropCopy(next, child, removals, false);
  return next;
}
const dropAll = (camera: PlanCamera, removals: Removal[]) => Object.keys(camera.confirmed!.links).reduce((row, to) => dropCopy(row, to, removals, false), camera);
/** The removals once an element has gone: one that still has copies elsewhere leaves a removal for each. */
const withoutElement = (removals: Removal[], controller: string, key: string) => removals.flatMap(row => {
  const copies = Object.fromEntries(Object.entries(row.copies).filter(([to, copy]) => to !== controller || copy !== key));
  if (row.controller !== controller || row.key !== key) return [{ ...row, copies }];
  return Object.entries(copies).map(([to, copy]) => ({ controller: to, key: copy, number: row.number, name: row.name, copies: {} }));
});

/** A camera that isn't on its controller any more. Its copies are still on theirs, and are left to be deleted there. */
export function forgotten(camera: PlanCamera, removals: Removal[]): PlanCamera { return camera.confirmed ? { ...dropAll(camera, removals), confirmed: null } : camera; }
/** A copy that isn't where it was any more, with the ones made from it. */
export const copyForgotten = (camera: PlanCamera, to: string, removals: Removal[]) => camera.confirmed ? dropCopy(camera, to, removals) : camera;

export function confirm(plan: ShowPlan, event: Confirmation): ShowPlan {
  const known = new Set(plan.controllers.map(row => row.id));
  let removals = [...plan.removals];
  const change = (id: string, next: (camera: PlanCamera) => PlanCamera) => plan.cameras.map(camera => camera.id === id ? next(camera) : camera);
  const finish = (cameras: PlanCamera[], controllers = plan.controllers): ShowPlan => ({ ...plan, cameras, controllers, removals: removals.filter(row => known.has(row.controller)) });
  switch (event.kind) {
    case 'placed': {
      // It was deleted from the sheet while it was being made, so what was made is to come off again.
      if (!plan.cameras.some(row => row.id === event.camera)) {
        if (!removals.some(row => row.controller === event.controller && row.key === event.key)) removals.push({ controller: event.controller, key: event.key, number: event.number, name: event.name, copies: {} });
        return finish(plan.cameras);
      }
      return finish(change(event.camera, camera => {
        const before = camera.confirmed, same = before?.controller === event.controller && before.key === event.key;
        if (before && !same) { const dropped = dropAll(camera, removals); removals.push({ controller: before.controller, key: before.key, number: String(before.values.number ?? camera.number), name: String(before.values.name ?? camera.name), copies: {} }); camera = dropped; }
        const { released, ...rest } = camera;
        // Taken off its controller while it was being made there, it never worked there, so it isn't left there.
        const off = !hostOf(plan, camera) && (!before || !!released);
        return { ...rest, ...(off ? { released: true as const } : {}), confirmed: { controller: event.controller, key: event.key, values: event.values, links: same ? before.links : {}, copies: same ? before.copies : {}, ...(same && before.linkedAt ? { linkedAt: before.linkedAt } : {}), ...(event.partial ? { partial: true as const } : {}) } };
      }));
    }
    case 'settings': return finish(change(event.camera, camera => {
      if (camera.confirmed?.controller !== event.controller || camera.confirmed.key !== event.key) return camera;
      // A controller doesn't update a copy it already holds, so one that couldn't be taken off first is made again.
      const next = dropAll(camera, removals);
      return { ...next, confirmed: { ...next.confirmed!, values: { ...next.confirmed!.values, ...event.values } } };
    }));
    case 'copied': {
      const camera = plan.cameras.find(row => row.id === event.camera);
      if (!camera?.confirmed || event.from !== camera.confirmed.controller && !(event.from in camera.confirmed.links)) {
        removals.push({ controller: event.to, key: event.key, number: event.number, name: event.name, copies: {} });
        return finish(plan.cameras);
      }
      return finish(change(event.camera, row => ({ ...row, confirmed: { ...row.confirmed!, links: { ...row.confirmed!.links, [event.to]: event.from }, copies: { ...row.confirmed!.copies, [event.to]: event.key }, linkedAt: { ...row.confirmed!.linkedAt, [event.to]: event.at } } })));
    }
    case 'uncopied': return finish(change(event.camera, camera => camera.confirmed ? dropCopy(camera, event.to, removals) : camera));
    case 'gone': {
      for (const key of event.keys) removals = withoutElement(removals, event.controller, key);
      return finish(plan.cameras.map(camera => {
        if (!camera.confirmed) return camera;
        if (camera.confirmed.controller === event.controller && event.keys.includes(camera.confirmed.key)) {
          const { released, ...rest } = dropAll(camera, removals); void released;
          return { ...rest, confirmed: null };
        }
        const copy = camera.confirmed.copies[event.controller];
        return copy !== undefined && event.keys.includes(copy) ? dropCopy(camera, event.controller, removals) : camera;
      }));
    }
    case 'cleared': {
      removals = removals.filter(row => row.controller !== event.controller).map(row => ({ ...row, copies: without(row.copies, event.controller) }));
      const cameras = plan.cameras.map(camera => {
        if (!camera.confirmed) return camera;
        if (camera.confirmed.controller === event.controller) { const { released, ...rest } = dropAll(camera, removals); void released; return { ...rest, confirmed: null }; }
        return dropCopy(camera, event.controller, removals);
      });
      return finish(cameras, plan.controllers.map(row => { if (row.id !== event.controller) return row; const { clearFirst, ...rest } = row; void clearFirst; return rest; }));
    }
    case 'looked':
      if (event.key && !removals.some(row => row.controller === event.controller && row.key === event.key)) removals.push({ controller: event.controller, key: event.key, number: event.number, name: event.name, copies: {} });
      return finish(plan.cameras);
    case 'compared': {
      for (const row of event.stale ?? []) if (!removals.some(item => item.controller === event.controller && item.key === row.key)) removals.push({ controller: event.controller, key: row.key, number: row.number, name: row.name, copies: {} });
      const found = new Map(event.cameras.map(row => [row.camera, row]));
      const cameras = plan.cameras.map(camera => {
        const row = found.get(camera.id), confirmed = camera.confirmed;
        if (row && (!confirmed || confirmed.controller === event.controller)) return { ...camera, confirmed: { ...(confirmed ?? { links: {}, copies: {} }), controller: event.controller, key: row.key, values: { ...confirmed?.values, ...row.values } } };
        if (confirmed?.controller === event.controller && event.gone.includes(confirmed.key)) return forgotten(camera, removals);
        const copy = confirmed?.copies[event.controller];
        return copy !== undefined && event.gone.includes(copy) ? dropCopy(camera, event.controller, removals) : camera;
      });
      return finish(cameras, plan.controllers.map(row => { if (row.id !== event.controller) return row; const { projectOpened, ...info } = row.info; void projectOpened; return { ...row, info }; }));
    }
    case 'lans': return finish(plan.cameras, plan.controllers.map(row => {
      if (row.id !== event.controller) return row;
      const confirmed = { lans: event.lans, ...(event.wan ? { wan: event.wan } : {}) }, ip = (lan: ConfirmedLan) => lan.address.split('/')[0]!;
      // Reached by a LAN IP of its own that was changed, it is reached by the one it has now.
      const followed = row.hubbleIp && row.confirmed?.lans.some(lan => ip(lan) === row.hubbleIp) && event.lans.length && !event.lans.some(lan => ip(lan) === row.hubbleIp) ? ip(event.lans[0]!) : undefined;
      const next = { ...row, confirmed, ...(followed ? { hubbleIp: followed, ...(row.remiIp === row.hubbleIp ? { remiIp: followed } : {}) } : {}) };
      if (!row.info.lansUnknown) return next;
      const { lansUnknown, ...info } = row.info; void lansUnknown;
      const main = event.lans[0]?.address ?? '';
      return { ...next, info, ...(main === lanOf(plan, row) ? {} : { lanIp: main }), extraLans: event.lans.slice(1).map((lan, index) => ({ id: 'lan-' + (index + 2), address: lan.address })) };
    }));
  }
}
