import { camerasOn, cameraOf, controllerOf, hostOf, lanOf, linksOf, masterOf, remiAddress, spoken } from '../plan/derive.js';
import { cameraDifference, lanDifference, presentLinks, type SentField } from '../plan/status.js';
import type { Links, PlanCamera, PlanController, ShowPlan } from '../plan/types.js';
import { confirm } from './confirm.js';

// What is left to do, worked out from the plan and what is confirmed, with what each step waits for. Nothing remembers a
// list of steps: after each confirmation this is asked again. A step that is done isn't in the answer, so carrying on
// after Stop, Retry, a lost controller or a restart is all the same thing as starting.

export type StepKind = 'clear' | 'release' | 'removal' | 'uncopy' | 'lift' | 'lan' | 'wan' | 'settings' | 'place' | 'copy';
/**
 * The order on one controller. What comes off goes first: Hubble refuses a number or an IP that is already there, and a
 * controller doesn't (the test RIO took a second camera 11 on Dec 15, 2026).
 */
const order: StepKind[] = ['clear', 'release', 'removal', 'uncopy', 'lift', 'lan', 'wan', 'settings', 'place', 'copy'];
export interface Step {
  id: string; kind: StepKind;
  /** The controller it is written to. Each takes one at a time. */
  controller: string;
  /** The controllers that have to answer before it can go. */
  needs: string[];
  /** The one it is waiting for, when that one doesn't answer. */
  waits?: string;
  /** Steps in the same answer that go first. */
  after: string[];
  text: string;
  camera?: string;
  key?: string;
  number?: string;
  from?: string;
  fields?: SentField[];
  address?: string;
  /** An address changed in place, which is one write instead of two. */
  replaces?: string;
}
/** What is being sent. Without one it is everything. */
export interface Scope {
  cameras: Set<string>; controllers: Set<string>; removals: Set<string>;
  /** Cameras of which only settings are sent, as Auto send does, with where each was when that began. It stays there. */
  held: Map<string, { controller: string; links: Links }>;
}
export const removalId = (row: { controller: string; key: string; number: string }) => row.controller + ':' + (row.key || '#' + row.number);
const bare = (address: string) => address.split('/')[0]!;

export const everything = (plan: ShowPlan): Scope => ({ cameras: new Set(plan.cameras.map(row => row.id)), controllers: new Set(plan.controllers.map(row => row.id)), removals: new Set(plan.removals.map(removalId)), held: new Map() });
/** Some cameras, each with the RIO it is on. With `settings`, nothing but their settings: Type, controller, Master and clear changes wait for Send all. */
export function only(plan: ShowPlan, cameras: Iterable<string>, settings = false, controllers: Iterable<string> = []): Scope {
  const scope: Scope = { cameras: new Set(), controllers: new Set(), removals: new Set(), held: new Map() };
  for (const id of cameras) {
    const camera = cameraOf(plan, id), host = camera && hostOf(plan, camera);
    if (!camera) continue;
    if (!settings) { scope.cameras.add(id); if (host?.kind === 'RIO') scope.controllers.add(host.id); }
    else if (camera.confirmed && !camera.confirmed.partial) { scope.cameras.add(id); scope.held.set(id, { controller: camera.confirmed.controller, links: camera.confirmed.links }); }
  }
  // What is left of a camera with the same number, its own from before as a rule, comes off before it goes on there again.
  if (!settings) for (const id of scope.cameras) { const number = cameraOf(plan, id)?.number; for (const row of plan.removals) if (row.number === number) scope.removals.add(removalId(row)); }
  for (const id of controllers) { scope.controllers.add(id); for (const row of plan.removals) if (row.controller === id) scope.removals.add(removalId(row)); }
  // An address one of them is to have comes off the controller it was on, or it would be refused: camera 12 went from RIO
  // 32-20 to RIO 33-156 with its LAN IP still on the first (Dec 16, 2026).
  const wants = (row: PlanController) => [lanOf(plan, row), ...row.extraLans.map(lan => lan.address)].filter(Boolean).map(bare);
  const wanted = new Set([...scope.controllers].flatMap(id => { const row = controllerOf(plan, id); return row ? wants(row) : []; }));
  for (const row of plan.controllers) if (!scope.controllers.has(row.id) && row.serial && lanDifference(plan, row).remove.some(address => wanted.has(bare(address)))) scope.controllers.add(row.id);
  return scope;
}
/** A camera whose settings alone are sent, as if it were planned where it is. */
function heldAt(plan: ShowPlan, camera: PlanCamera, at: { controller: string; links: Links }): PlanCamera {
  const { shareWith, released, customLinks, ...rest } = camera; void shareWith; void released; void customLinks;
  return { ...rest, type: controllerOf(plan, at.controller)?.kind === 'RIO' ? 'RIO' : 'RCP', controller: at.controller, customLinks: at.links };
}

/** Two RIOs trading cameras, as "a b" both ways. Neither is started until both answer. */
function trades(plan: ShowPlan) {
  const moves = new Set<string>(), both = new Set<string>();
  for (const camera of plan.cameras) {
    const host = hostOf(plan, camera), old = camera.confirmed && controllerOf(plan, camera.confirmed.controller);
    if (host?.serial && old && host.kind === 'RIO' && old.kind === 'RIO' && host.id !== old.id) moves.add(old.id + ' ' + host.id);
  }
  for (const move of moves) if (moves.has(move.split(' ').reverse().join(' '))) both.add(move);
  return both;
}

export function stepsOf(saved: ShowPlan, online: (controller: string) => boolean, scope: Scope = everything(saved)): Step[] {
  // A controller that is to be cleared has nothing on it as far as everything after that goes.
  const clearing = saved.controllers.filter(row => row.clearFirst && row.serial && scope.controllers.has(row.id));
  const placed = scope.held.size ? { ...saved, cameras: saved.cameras.map(row => scope.held.has(row.id) ? heldAt(saved, row, scope.held.get(row.id)!) : row) } : saved;
  const plan = clearing.reduce((next, row) => confirm(next, { kind: 'cleared', controller: row.id }), placed);
  const steps: Step[] = [], swap = trades(plan), here = (id: string) => !!controllerOf(plan, id)?.serial;
  const say = (id: string) => { const row = controllerOf(plan, id); return row ? row.id === plan.master.id ? 'Master' : spoken(plan, row) : 'a removed controller'; };
  const add = (step: Omit<Step, 'after' | 'text' | 'needs'> & { needs?: string[]; after?: string[]; text: string }) => { const row: Step = { ...step, needs: [...new Set([step.controller, ...(step.needs ?? [])])], after: step.after ?? [] }; steps.push(row); return row; };
  for (const row of clearing) add({ id: row.id + ':clear', kind: 'clear', controller: row.id, text: 'Clearing ' + say(row.id) });

  // ----- LAN IPs and WAN -----
  const wantedOn = new Map<string, string[]>(), network: PlanController[] = [];
  for (const row of plan.controllers) {
    if (!row.serial) continue;
    for (const address of [lanOf(plan, row), ...row.extraLans.map(lan => lan.address)].filter(Boolean)) wantedOn.set(bare(address), [...(wantedOn.get(bare(address)) ?? []), row.id]);
    if (scope.controllers.has(row.id) && !row.info.lansUnknown) network.push(row);
  }
  const tradesWith = (id: string, others: string[]) => others.filter(other => swap.has(id + ' ' + other));
  for (const row of network) {
    // One that was never read is taken to have none. It is read before anything is set on it.
    const difference = lanDifference(plan, row.confirmed ? row : { ...row, confirmed: { lans: [] } }), contested = (address: string) => (wantedOn.get(bare(address)) ?? []).filter(id => id !== row.id);
    const holders = (address: string) => plan.controllers.filter(other => other.id !== row.id && other.serial && other.confirmed?.lans.some(lan => bare(lan.address) === bare(address))).map(other => other.id);
    const removing = [...difference.remove], adding = [...difference.add];
    const changes = adding.map(address => {
      // Another controller has this address and is to keep it, so it will be refused. What this one has stays until then.
      if (holders(address).some(id => wantedOn.get(bare(address))?.includes(id))) { removing.shift(); return { address, replaces: undefined }; }
      // The same address with another prefix can only be changed in place.
      let from = removing.findIndex(old => bare(old) === bare(address));
      if (from < 0 && !holders(address).length) from = removing.findIndex(old => !contested(old).length);
      return { address, replaces: from < 0 ? undefined : removing.splice(from, 1)[0] };
    });
    for (const address of removing) add({ id: row.id + ':release:' + address, kind: 'release', controller: row.id, address, needs: tradesWith(row.id, contested(address)), text: 'Removing LAN IP ' + bare(address) });
    for (const { address, replaces } of changes) add({ id: row.id + ':lan:' + address, kind: 'lan', controller: row.id, address, ...(replaces ? { replaces } : {}), needs: tradesWith(row.id, holders(address)), text: 'Setting LAN IP ' + bare(address) });
    if (difference.wan) add({ id: row.id + ':wan', kind: 'wan', controller: row.id, text: 'Setting WAN' });
  }
  const frees = steps.filter(step => step.kind === 'release' || step.kind === 'lan' && step.replaces);
  for (const step of steps) if (step.kind === 'lan') for (const other of frees) if (other.id !== step.id && bare(other.kind === 'release' ? other.address! : other.replaces!) === bare(step.address!)) step.after.push(other.id);

  // ----- What is left on controllers from before -----
  const before = new Set(saved.removals.map(removalId));
  for (const row of plan.removals) {
    // What clearing a controller leaves on others goes with it.
    if (!scope.removals.has(removalId(row)) && before.has(removalId(row))) continue;
    for (const [controller, key] of [...Object.entries(row.copies), ...(row.controller ? [[row.controller, row.key] as const] : [])]) if (here(controller)) add({ id: 'removal:' + removalId({ controller, key, number: row.number }), kind: 'removal', controller, key, number: row.number, text: 'Deleting camera ' + row.number + ' from ' + say(controller) });
  }

  // ----- Cameras -----
  for (const camera of plan.cameras) {
    if (scope.cameras.has(camera.id)) cameraSteps(plan, camera, swap, online, add, say);
  }
  // A copy waits for another camera's to come off when the two have one number.
  for (const step of steps) if (['copy', 'place', 'settings'].includes(step.kind)) for (const other of steps) if (other.controller === step.controller && ['removal', 'uncopy', 'lift'].includes(other.kind) && other.number === step.number && !step.after.includes(other.id)) step.after.push(other.id);

  const byId = new Map(steps.map(step => [step.id, step]));
  for (const step of steps) {
    const off = step.needs.find(id => !online(id));
    if (off) step.waits = off;
    if (step.kind !== 'clear') for (const id of step.needs) if (byId.has(id + ':clear') && !step.after.includes(id + ':clear')) step.after.push(id + ':clear');
  }
  // What can't be reached doesn't hold up the rest. It is done when that controller is back.
  for (const step of steps) step.after = step.after.filter(id => { const other = byId.get(id); return other && (!other.waits || !!step.waits || other.camera === step.camera && ['place', 'settings', 'copy'].includes(other.kind)); });
  return steps.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

function cameraSteps(plan: ShowPlan, camera: PlanCamera, swap: Set<string>, online: (id: string) => boolean, add: (step: Omit<Step, 'after' | 'text' | 'needs'> & { needs?: string[]; after?: string[]; text: string }) => Step, say: (id: string) => string) {
  const host = hostOf(plan, camera), difference = cameraDifference(plan, camera, host), confirmed = camera.confirmed, id = camera.id, was = String(confirmed?.values.number ?? camera.number);
  const links = confirmed?.links ?? {}, whole = difference.place || difference.release || difference.fields.length > 0;
  // Any change to a camera makes its copies again, and a copy that goes takes the ones made from it along.
  const going = new Set(whole ? Object.keys(links) : difference.remove);
  for (let more = true; more;) { more = false; for (const [to, from] of Object.entries(links)) if (!going.has(to) && going.has(from)) { going.add(to); more = true; } }
  const wanted = host?.serial ? presentLinks(plan, linksOf(plan, camera, host)) : {};
  const coming = Object.entries(wanted).filter(([to]) => difference.place || going.has(to) || to in difference.add);
  const moving = difference.place && confirmed && confirmed.controller !== host!.id ? confirmed.controller : '';
  // Nothing comes off where a camera works until its new controller answers.
  const ready = difference.place ? [host!.id] : [];
  const oldHere = moving && !!controllerOf(plan, moving)?.serial, trading = moving && swap.has(moving + ' ' + host!.id);
  const uncopies = [...going].map(to => add({ id: id + ':uncopy:' + to, kind: 'uncopy', controller: to, camera: id, key: confirmed!.copies[to] ?? '', from: links[to]!, number: was, needs: [...ready, ...(trading ? [moving] : [])], after: [...going].filter(child => links[child] === to).map(child => id + ':uncopy:' + child), text: 'Removing from ' + say(to) }).id);
  const last = [...uncopies];
  if (difference.release || oldHere && (online(moving) || trading)) last.push(add({ id: id + ':lift', kind: 'lift', controller: confirmed!.controller, camera: id, key: confirmed!.key, number: was, needs: ready, after: uncopies, text: 'Removing from ' + say(confirmed!.controller) }).id);
  if (difference.place) last.push(add({ id: id + ':place', kind: 'place', controller: host!.id, camera: id, number: camera.number, after: [...last], needs: trading ? [moving] : [], text: 'Configuring ' + say(host!.id) }).id);
  else if (difference.fields.length) last.push(add({ id: id + ':settings', kind: 'settings', controller: host!.id, camera: id, number: camera.number, fields: difference.fields, after: [...last], text: 'Sending settings to ' + say(host!.id) }).id);
  for (const [to, from] of coming) {
    const parent = from !== host!.id && coming.some(([other]) => other === from) ? [id + ':copy:' + from] : [];
    add({ id: id + ':copy:' + to, kind: 'copy', controller: to, camera: id, from, number: camera.number, address: remiAddress(controllerOf(plan, from)!), needs: [from], after: [...last, ...parent], text: to === masterOf(plan)?.id ? 'Adding to Master' : 'Adding to ' + say(to) });
  }
}

/** Cameras a send would take away from a controller or an RCP for a moment, so one that is recording can be asked about. */
export const interrupts = (plan: ShowPlan, scope?: Scope) => [...new Set(stepsOf(plan, () => true, scope).flatMap(step => {
  if (step.kind === 'clear') return [...camerasOn(plan, step.controller), ...plan.cameras.filter(row => row.confirmed?.controller === step.controller || row.confirmed?.links[step.controller])].map(row => row.id);
  return step.camera && ['uncopy', 'lift', 'settings'].includes(step.kind) ? [step.camera] : [];
}))];
