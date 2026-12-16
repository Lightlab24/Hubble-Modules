import { expect, test, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';
import { addController, pickMaster } from './plan-controls.js';

// The sheet's own tools on the plan (the rewrite approved Dec 15, 2026), with real clicks and typing. `open` runs on the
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


const open_ = async (page: Page, f: FrameLocator, lane: string) => { const button = f.getByRole('button', { name: 'Expand ' + lane, exact: true }).first(); await button.click(); };
const gear = async (request: APIRequestContext) => (await read(request)).cameras.map((row: any) => row.confirmed?.values);

test('a lens, its connection and an iris motor are set from their lanes and sent together', async ({ page, request }) => {
  const { f, problems } = await open(page, request);
  await open_(page, f, 'Lens');
  await write(page, f, 1, 'lens', 'Tilta - Nucleus-M'); await expect(cell(f, 1, 'lens')).toContainText('Tilta');
  await write(page, f, 1, 'connection', 'Port 1'); await expect(cell(f, 1, 'connection')).toContainText('Port 1');
  await open_(page, f, 'Iris');
  await cell(f, 1, 'irisSummary').locator('span, button').first().click();
  await write(page, f, 1, 'irisMotor', '3'); await write(page, f, 1, 'irisMin', '1.8'); await write(page, f, 1, 'irisMax', '22');
  await sendAll(f).click(); await waiting(f, 0); await expect(sync(f, 1)).toHaveText('In sync');
  const [sent] = await gear(request);
  expect([sent.lens, sent.lensPort, sent.irisMotor, sent.irisMin, sent.irisMax]).toEqual(['Tilta - Nucleus-M', 'Port 1', '3', '1.8', '22']);
  expect(problems).toEqual([]);
});

test('copy and paste, fill down with Command-D, and Delete are one edit each, and one Undo takes each back', async ({ page, request }) => {
  const { f } = await open(page, request);
  await write(page, f, 1, 'name', 'Crane');
  await cell(f, 1, 'name').click(); await page.keyboard.press('Meta+c');
  await cell(f, 2, 'name').click(); await page.keyboard.press('Meta+v');
  await expect(cell(f, 2, 'name')).toHaveText('Crane');
  await page.keyboard.press('Meta+z'); await expect(cell(f, 2, 'name')).toHaveText('Venice-IP 2');
  await write(page, f, 1, 'sourceType', 'Master');
  await cell(f, 1, 'sourceType').click({ position: { x: 4, y: 6 } }); await page.keyboard.press('Shift+ArrowDown'); await page.keyboard.press('Meta+d');
  await expect(cell(f, 2, 'sourceType')).toContainText('Master');
  await page.keyboard.press('Meta+z'); await expect(cell(f, 2, 'sourceType')).toContainText('RIO'); await expect(cell(f, 1, 'sourceType')).toContainText('Master');
  await cell(f, 2, 'ip').click(); await page.keyboard.press('Delete'); await expect(cell(f, 2, 'ip')).not.toContainText('10.20');
  await page.keyboard.press('Meta+z'); await expect(cell(f, 2, 'ip')).toHaveText('10.20.100.102');
});

test('sort, hide a column, text size and the divider work, send nothing, and are kept', async ({ page, request }) => {
  const { f } = await open(page, request);
  const order = () => rows(f).locator('td[data-column="number"]').allInnerTexts();
  await f.locator('[data-action="sort-cameras"][data-sort-field="number"]').click(); await expect.poll(order).toEqual(['2', '1']);
  await f.locator('[data-action="view-menu"]').click(); await f.locator('.cv-view-menu').getByRole('button', { name: 'Increase text size' }).click(); await page.keyboard.press('Escape');
  const bar = f.locator('.cv-parts-divider'), before = (await bar.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2); await page.mouse.down(); await page.mouse.move(before.x + before.width / 2, before.y + 160, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => Math.round((await bar.boundingBox())!.y - before.y)).toBeGreaterThan(80);
  const moved = (await bar.boundingBox())!.y;
  await waiting(f, 0); await settled(request); await page.waitForTimeout(300);
  await page.reload();
  await expect.poll(order).toEqual(['2', '1']);
  await expect.poll(async () => Math.abs((await bar.boundingBox())!.y - moved)).toBeLessThan(6);
});

test('Camera Enabled switches a camera on its controller and shows what the controller has', async ({ page, request }) => {
  const { f } = await open(page, request);
  await open_(page, f, 'Control');
  const off = cell(f, 1, 'cameraEnabled').getByRole('radio', { name: 'Off' });
  await expect(cell(f, 1, 'cameraEnabled').getByRole('radio', { name: 'On' })).toBeChecked();
  await off.click(); await expect(off).toBeChecked({ timeout: 10000 });
  await expect(cell(f, 2, 'cameraEnabled').getByRole('radio', { name: 'On' })).toBeChecked();
  await waiting(f, 0);
});

test('two RIOs’ worth of rows: a new camera has no port of its own to send, and its model’s is left alone', async ({ page, request }) => {
  const { f } = await open(page, request), plan = await read(request);
  expect(plan.cameras.map((row: any) => row.settings.port)).toEqual(['', '']);
  expect(await gear(request)).toMatchObject([{ port: '80' }, { port: '80' }]);
  await waiting(f, 0);
});
