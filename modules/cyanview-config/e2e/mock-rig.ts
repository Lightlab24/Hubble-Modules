import { expect, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';
import { emptyShow, type ShowPlan } from '../src/plan/types.js';
import * as edit from '../src/plan/edits.js';
import { initialDefaults } from '../src/defaults-model.js';

// The rig the approved mock-up shows (docs/modules/cyanview-camera-plan.md in Hubble): 11 Buranos, a Gateway as Master, two
// RCPs and RIOs on cameras 1, 2, 4 and 6, with cameras 3 and 9 waiting for theirs, or on RIOs of their own with `full`.
// Every controller is simulated.
export const serials = { gateway: 'CY-GATEWAY-20-54', rcp1: 'CY-RCP-21-199', rcp2: 'CY-RCP-22-108', rio1: 'CY-RIO-31-146', rio2: 'CY-RIO-32-19', rio4: 'CY-RIO-35-87', rio6: 'CY-RIO-33-153', rio3: 'CY-RIO-34-143', rio9: 'CY-RIO-36-192', spare: 'CY-RIO-61-20', rcp3: 'CY-RCP-46-197' } as const;
export const frame = (page: Page) => page.frameLocator('iframe');
export const rows = (f: FrameLocator) => f.locator('#hc-setup table[data-camera-device="__camera-setup__"] tbody tr[data-id]');
export const cell = (f: FrameLocator, number: number | string, column: string) => rows(f).filter({ has: f.locator('td[data-column="number"]').getByText(String(number), { exact: true }) }).locator('td[data-column="' + column + '"]');
export const deviceCell = (f: FrameLocator, serial: string, column: string) => f.locator('tr[data-device-row="' + serial + '"] td[data-hubble-column="' + column + '"]');
export const rpc = async (request: APIRequestContext, commandId: string, value: unknown = null) => { const reply = await (await request.post('/__rpc', { data: { commandId, value } })).json(); if (reply.error) throw new Error(commandId + ': ' + JSON.stringify(reply.error)); return reply.result; };
export const read = async (request: APIRequestContext): Promise<ShowPlan> => (await rpc(request, 'read-plan')).plan;
export const power = async (request: APIRequestContext, serial: string, on: boolean) => { await request.post('/__simulate', { data: { power: { device: online.indexOf(serial), on } } }); };
export const simulate = (request: APIRequestContext, data: Record<string, unknown>) => request.post('/__simulate', { data });
/** Which of the simulated controllers one is, for `simulate`. */
export const at = (serial: string) => online.indexOf(serial);
let online: string[] = [];
/** Defaults as the show in the mock-up has them. */
const showDefaults = () => { const defaults = initialDefaults(); defaults.devices.RIO.name = 'Rio C%number%'; defaults.devices.Gateway.lan = '10.20.101.200'; return defaults; };

export interface RigOptions { full?: boolean; cameras?: number; controllers?: boolean; sent?: boolean; extra?: string[]; /** Controllers with a WAN port. */ wan?: string[]; change?: (plan: ShowPlan) => ShowPlan }
/** Puts the rig in the preview and opens the page on it, with everything sent unless told otherwise. */
export async function openRig(page: Page, request: APIRequestContext, options: RigOptions = {}) {
  const { full = false, cameras = 11, controllers = true, sent = true, extra = [], wan = [], change } = options, s = serials, problems: string[] = [];
  page.on('pageerror', error => problems.push(error.message + (process.env.STACK ? error.stack : '')));
  const own = controllers ? [s.gateway, s.rcp1, s.rcp2, s.rio1, s.rio2, s.rio4, s.rio6, ...(full ? [s.rio3, s.rio9] : [])] : [];
  online = [...own, ...extra];
  await request.post('/__reset', { data: { sample: false, defaults: true, reachAll: true, live: true, rig: online, rigWan: wan } });
  let plan: ShowPlan = { ...emptyShow(), defaults: showDefaults(), master: { id: '', autoAdd: true } };
  for (let n = 1; n <= cameras; n++) plan = edit.addCamera(plan, { id: 'c' + n, number: String(n), name: n + '-BUR', settings: { model: 'Venice-IP', ip: '10.20.100.1' + String(n).padStart(2, '0'), port: '80', login: 'admin', password: 'test', lens: 'None', lensPort: 'None' }, type: 'RIO' });
  for (const serial of own) { const { found } = await rpc(request, 'probe', { address: '10.192.' + serial.split('-').slice(-2).join('.') }); plan = edit.addController(plan, found); if (found.kind !== 'RIO') plan = edit.useSpare(plan, found.id); }
  if (controllers) {
    const id = (serial: string) => plan.controllers.find(row => row.serial === serial)!.id;
    plan = edit.setMaster(plan, id(s.gateway));
    const rio: Record<number, string | undefined> = { 1: s.rio1, 2: s.rio2, 4: s.rio4, 6: s.rio6, ...(full ? { 3: s.rio3, 9: s.rio9 } : {}) };
    for (let n = 1; n <= cameras; n++) {
      if (rio[n]) plan = edit.assign(plan, 'c' + n, id(rio[n]!)); else if (n !== 3 && n !== 9) plan = edit.setType(plan, 'c' + n, 'Master');
      plan = edit.setCopy(plan, 'c' + n, id(s.rcp1), true); plan = edit.setCopy(plan, 'c' + n, id(s.rcp2), n < 5);
    }
  }
  if (change && !sent) plan = change(plan);
  const held = await rpc(request, 'read-plan');
  await rpc(request, 'save-plan', { revision: held.revision, plan, load: held.projectLoad });
  await page.goto('/');
  const f = frame(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText(/Manual|Auto send/);
  if (controllers && sent) { await f.locator('header [data-action="send-all-pending"]').click(); await expect(f.locator('[data-action="toggle-pending-sends"]')).toHaveAttribute('data-hubble-count', '0', { timeout: 25000 }); }
  // The sheet draws itself again once or twice in the first moments, as what it waited for arrives. A test that took hold
  // of a cell just then lost it.
  await f.locator('body').evaluate(async body => {
    const head = () => body.ownerDocument.querySelector('th[data-camera-lane]'); let last = head(), since = performance.now();
    for (const limit = since + 5000; performance.now() - since < 350 && performance.now() < limit;) { await new Promise(resolve => setTimeout(resolve, 25)); if (head() !== last) { last = head(); since = performance.now(); } }
  });
  return { f, problems };
}
