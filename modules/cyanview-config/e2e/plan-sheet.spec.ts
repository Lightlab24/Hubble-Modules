import { expect, test, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';
import { addController, pickMaster } from './plan-controls.js';

// The Configuration page on the plan (the rewrite approved Dec 15, 2026), with real clicks and typing. `open` runs on the
// module's own Simulated rig: a RIO with cameras 1 and 2, and two RCPs. `rig` runs on the preview's simulated controllers,
// which can be switched off. No physical Cyanview device was used.
const frame = (page: Page) => page.frameLocator('iframe');
const rows = (f: FrameLocator) => f.locator('#hc-setup table[data-camera-device="__camera-setup__"] tbody tr[data-id]');
const cell = (f: FrameLocator, number: number | string, column: string) => rows(f).filter({ has: f.locator('td[data-column="number"]').getByText(String(number), { exact: true }) }).locator('td[data-column="' + column + '"]');
const sync = (f: FrameLocator, number: number | string) => cell(f, number, 'sync');
const notSent = (f: FrameLocator) => f.locator('[data-action="toggle-pending-sends"]');
const waiting = (f: FrameLocator, count: number) => expect(notSent(f)).toHaveAttribute('data-hubble-count', String(count));
const sendAll = (f: FrameLocator) => f.locator('header [data-action="send-all-pending"]');
const read = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan', value: null } })).json()).result.plan;
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
async function start(page: Page, request: APIRequestContext, data: Record<string, unknown>) {
  const problems: string[] = [];
  page.on('pageerror', error => problems.push(error.message));
  await request.post('/__reset', { data: { sample: false, defaults: true, ...data } });
  await page.goto('/');
  const f = frame(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText(/Manual|Auto send/);
  return { f, problems };
}
async function write(page: Page, f: FrameLocator, number: number | string, column: string, text: string) {
  // The sheet takes keys once Hubble has it, which marks the cell in use.
  await expect(async () => { await cell(f, number, column).click({ position: { x: 4, y: 8 } }); await expect(cell(f, number, column)).toHaveAttribute('data-hubble-spreadsheet-active', 'true', { timeout: 300 }); }).toPass();
  await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type(text); await page.keyboard.press('Enter');
}
async function addCameras(page: Page, f: FrameLocator, count: number) {
  const box = f.locator('[data-control="camera-count"]');
  for (let at = 0; at < count; at++) { await box.getByRole('button').last().click(); await expect(rows(f)).toHaveCount(at + 1); }
  for (let number = 1; number <= count; number++) { await write(page, f, number, 'model', 'Venice-IP'); await expect(cell(f, number, 'ip')).toHaveText('10.20.100.10' + number); }
}
/** Camera 1 and 2 on the RIO, the first RCP as Master, sent. */
async function open(page: Page, request: APIRequestContext) {
  const opened = await start(page, request, { simulated: true }), { f } = opened;
  await addCameras(page, f, 2);
  await addController(f, '1-20', 'Clear');
  await addController(f, '1-30', 'Clear');
  await pickMaster(f, /^RCP 1(?!-)/);
  for (const number of [1, 2]) { await write(page, f, number, 'sourceType', 'RIO'); await expect(sync(f, number)).toHaveText('RIO not assigned'); }
  await addController(f, '1-10', 'Clear');
  for (const number of [1, 2]) { await write(page, f, number, 'source', 'RIO 1-10'); await cell(f, number, 'remiMaster').locator('span, button').first().click(); }
  await sendAll(f).click();
  for (const number of [1, 2]) await expect(sync(f, number)).toHaveText('In sync');
  await waiting(f, 0);
  await settled(request);
  return opened;
}

test('a camera is planned before there is a RIO, the RIO takes its number, and one send puts it all on', async ({ page, request }) => {
  const { f, problems } = await open(page, request);
  await expect(cell(f, 1, 'source')).toContainText('RIO 1-10');
  await expect(cell(f, 1, 'source')).toContainText('shared with 2');
  await expect(cell(f, 1, 'lan')).toContainText('10.20.101.101');
  await expect(f.locator('[data-device-row="CY-RIO-1-10"]')).toContainText('Cam 1');
  const plan = await read(request);
  expect(plan.cameras.map((row: any) => [row.number, row.name, row.settings.ip])).toEqual([['1', 'Venice-IP 1', '10.20.100.101'], ['2', 'Venice-IP 2', '10.20.100.102']]);
  expect(problems).toEqual([]);
});

test('the December 15 fault: adding a controller, and moving it to another camera, never changes a camera', async ({ page, request }) => {
  const { f } = await start(page, request, { simulated: true });
  await addCameras(page, f, 3);
  await addController(f, '1-10', 'Keep');
  await write(page, f, 3, 'sourceType', 'RIO');
  await write(page, f, 3, 'source', 'RIO 1-10');
  await expect(cell(f, 3, 'lan')).toContainText('10.20.101.103');
  await expect(f.locator('[data-device-row="CY-RIO-1-10"]')).toContainText('Cam 3');
  for (const number of [1, 2, 3]) { await expect(cell(f, number, 'name')).toHaveText('Venice-IP ' + number); await expect(cell(f, number, 'ip')).toHaveText('10.20.100.10' + number); }
  await expect(rows(f)).toHaveCount(3);
});

test('a value typed back clears Not sent, Undo and Redo go step by step, and a used number is refused in its cell', async ({ page, request }) => {
  const { f } = await open(page, request);
  await write(page, f, 1, 'name', 'Crane'); await waiting(f, 1);
  await expect(sync(f, 1)).toHaveText('Not sent'); await expect(cell(f, 1, 'name')).toHaveClass(/hc-changed/);
  expect((await read(request)).history[0].text).toBe('Camera 1: name set to Crane');
  await write(page, f, 1, 'name', 'Venice-IP 1'); await waiting(f, 0);
  await write(page, f, 1, 'name', 'Crane'); await write(page, f, 2, 'ip', '10.20.100.77'); await waiting(f, 2);
  await cell(f, 1, 'name').click();
  await page.keyboard.press('Meta+z'); await waiting(f, 1);
  await page.keyboard.press('Meta+z'); await waiting(f, 0);
  await page.keyboard.press('Meta+Shift+z'); await waiting(f, 1);
  await expect(cell(f, 1, 'name')).toHaveText('Crane');
  await write(page, f, 1, 'number', '2');
  await expect(f.locator('[role="dialog"], [role="alertdialog"]').last()).toContainText('Camera number 2 is in use');
  await f.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await read(request)).cameras.map((row: any) => row.number)).toEqual(['1', '2']);
});

test('Not sent says what each change was, and Cancel puts back one, a camera, or everything', async ({ page, request }) => {
  const { f } = await open(page, request);
  await write(page, f, 1, 'name', 'Crane'); await write(page, f, 1, 'ip', '10.20.100.50'); await write(page, f, 2, 'name', 'Jib');
  await notSent(f).click();
  const group = f.locator('[data-pending-group]').filter({ hasText: 'Camera 1' });
  await expect(group).toContainText('Venice-IP 1 → Crane');
  await group.getByRole('button', { name: /Cancel Name/ }).click(); await waiting(f, 2);
  await expect(cell(f, 1, 'name')).toHaveText('Venice-IP 1');
  await f.locator('[data-action="cancel-all-pending"]').click(); await waiting(f, 0);
  await expect(cell(f, 2, 'name')).toHaveText('Venice-IP 2');
});

test('Auto send sends a typed value by itself, and leaves a controller change for Send all', async ({ page, request }) => {
  const { f } = await open(page, request);
  await f.getByRole('button', { name: 'Auto send' }).or(f.getByRole('radio', { name: 'Auto send' })).first().click();
  await write(page, f, 1, 'name', 'Crane');
  await waiting(f, 0);
  await expect.poll(async () => (await read(request)).cameras[0].confirmed.values.name).toBe('Crane');
  await write(page, f, 2, 'sourceType', 'Master');
  await expect(sync(f, 2)).toHaveText('Not sent');
  await page.waitForTimeout(400);
  expect((await read(request)).cameras[1].confirmed.controller).toBe('CY-RIO-1-10');
  await sendAll(f).click();
  await expect(sync(f, 2)).toHaveText('In sync');
  expect((await read(request)).cameras[1].confirmed.controller).toBe('CY-RCP-1-20');
});

test('closing the page in the middle of a send stops nothing', async ({ page, request }) => {
  const { f } = await open(page, request);
  await write(page, f, 1, 'number', '8'); await write(page, f, 2, 'sourceType', 'Master');
  await settled(request);
  await sendAll(f).click();
  await expect(f.locator('[data-role="send-progress"]')).not.toBeEmpty();
  await page.goto('about:blank');
  await expect.poll(async () => { const plan = await read(request); return [plan.cameras[0].confirmed?.values.number, plan.cameras[1].confirmed?.controller]; }).toEqual(['8', 'CY-RCP-1-20']);
  await page.goto('/');
  await expect(sync(frame(page), 8)).toHaveText('In sync');
});

test('a deleted camera goes from the sheet at once, comes back with Undo, and comes off its controller on the next send', async ({ page, request }) => {
  const { f } = await open(page, request);
  await cell(f, 2, 'name').hover();
  await cell(f, 2, 'name').hover();
  await cell(f, 2, 'name').getByRole('button', { name: 'Delete camera 2' }).click();
  await f.locator('[role="dialog"], [role="alertdialog"]').last().getByRole('button', { name: 'Delete camera 2' }).click();
  await expect(rows(f)).toHaveCount(1); await waiting(f, 1);
  await f.getByRole('button', { name: 'Undo' }).last().click();
  await expect(rows(f)).toHaveCount(2); await waiting(f, 0);
  await cell(f, 2, 'name').hover();
  await cell(f, 2, 'name').hover();
  await cell(f, 2, 'name').getByRole('button', { name: 'Delete camera 2' }).click();
  await f.locator('[role="dialog"], [role="alertdialog"]').last().getByRole('button', { name: 'Delete camera 2' }).click();
  await sendAll(f).click(); await waiting(f, 0);
  expect((await read(request)).removals).toEqual([]);
});

test('two windows keep each other’s edits', async ({ page, request, context }) => {
  const { f } = await open(page, request), other = await context.newPage();
  await other.goto('/');
  const g = frame(other);
  await expect(sync(g, 1)).toHaveText('In sync');
  await write(page, f, 1, 'name', 'Crane');
  await write(other, g, 2, 'name', 'Jib');
  for (const at of [f, g]) { await expect(cell(at, 1, 'name')).toHaveText('Crane'); await expect(cell(at, 2, 'name')).toHaveText('Jib'); }
  await settled(request);
  expect((await read(request)).cameras.map((row: any) => row.name)).toEqual(['Crane', 'Jib']);
});

/** The preview's own simulated controllers: a RIO, the Master RCP and another RCP, each of which can be switched off. */
const power = (request: APIRequestContext, device: number, on: boolean) => request.post('/__simulate', { data: { power: { device, on } } });
async function rig(page: Page, request: APIRequestContext) { return start(page, request, { remi: true, direct: true, reachAll: true, live: true }); }

test('a plan from before the rewrite opens with the same cameras, and nothing is waiting to be sent', async ({ page, request }) => {
  const { f, problems } = await rig(page, request);
  await expect(rows(f).first()).toBeVisible();
  const plan = await read(request);
  expect(plan.formatVersion).toBe(2);
  await expect(rows(f)).toHaveCount(plan.cameras.length);
  for (const row of plan.cameras) await expect(cell(f, row.number, 'name')).toHaveText(row.name);
  await waiting(f, 0);
  expect(problems).toEqual([]);
});

test('with its controller off a change waits, says for which, and goes by itself when it is back', async ({ page, request }) => {
  const { f } = await rig(page, request), before = await read(request), camera = before.cameras[0], at = before.controllers.findIndex((row: any) => row.id === camera.confirmed.controller);
  const device = ['CY-RIO-1-10', 'CY-RCP-1-20', 'CY-RCP-1-30'].indexOf(before.controllers[at].serial);
  await expect(f.locator('[data-device-row="' + camera.confirmed.controller + '"]')).toContainText('Online');
  await power(request, device, false);
  await expect(f.locator('[data-device-row="' + camera.confirmed.controller + '"]')).toContainText('Offline');
  await write(page, f, camera.number, 'name', 'Renamed A');
  await expect(sync(f, camera.number)).toContainText('Waiting for');
  await sendAll(f).click();
  await expect(f.locator('[data-role="send-progress"]')).toContainText('Waiting for');
  expect((await read(request)).cameras[0].confirmed.values.name).not.toBe('Renamed A');
  await power(request, device, true);
  await expect(sync(f, camera.number)).toHaveText('In sync', { timeout: 15000 });
  await waiting(f, 0);
});
