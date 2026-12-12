import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { press } from './guide-controls.js';

// Naming a box (asked Dec 11, 2026): "i want to be able to add RCPs on here with out auto assignign them a name when it
// adds, then we need to deal with the fact that when we have a camera and its assigned to RCP 1 and we name an RCP that
// name how do we add the camera to the RCP, also, which one starts first?" and "discovering from the camera page drop
// down closes the drop down, discover should discover the new thing then you add the RCP there once its discovered and
// then it auto names based off of that. If tehres a camera on there we should ask if it wants to clear that first".
// The preview's rig: Stage RIO (CY-RIO-1-10) with camera Wide, two RCPs, and a spare RIO, CY-RIO-1-60, not in the project.
const ui = (page: Page) => page.frameLocator('iframe');
const RIO = 'CY-RIO-1-10', SPARE = 'CY-RIO-1-60';
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const deviceRow = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
const deviceCell = (f: FrameLocator, id: string, field: string) => sheet(f).locator('[data-device-cell="' + id + ':' + field + '"]');
const column = (f: FrameLocator, id: string, name: string) => deviceRow(f, id).locator('[data-device-column="' + name + '"]');
const blankRows = (f: FrameLocator) => sheet(f).locator('tr[data-device-blank]');
const found = (f: FrameLocator, serial: string) => sheet(f).locator('tr[data-device-found]').filter({ hasText: serial });
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const named = (f: FrameLocator, name: string) => setup(f).locator('tbody tr[data-id]:has(input[data-field="name"][value="' + name + '"])');
const cell = (r: Locator, name: string) => r.locator('[data-column="' + name + '"]');
const toast = (f: FrameLocator) => f.locator('[data-role="toast"]');
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> } };
const box = async (request: APIRequestContext, serial: string) => ((await (await request.get('/__inspect')).json()).fleet as Device[]).find(device => device.config.Product.Serial === serial)!;
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await box(request, serial)).config.Camera).map(camera => camera.Name).sort();
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, defaults: true, spareRio: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await f.locator('[data-tab="devices"]').click();
  await expect(deviceRow(f, RIO)).toBeVisible();
  return f;
}
async function findSpare(f: FrameLocator) {
  await f.locator('.hc-panel:not([hidden]) [data-action="refresh-all"]').click();
  await expect(found(f, SPARE)).toHaveCount(1, { timeout: 15000 });
}
async function type(input: Locator, value: string) {
  await input.fill(value);
  await input.press('Enter');
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}

test('a box added from Found keeps its serial as its name, and its number typed in # names it from Defaults', async ({ page, request }) => {
  const f = await open(page, request);
  await findSpare(f);
  const lanBefore = Object.values((await box(request, SPARE)).config.IP).map(row => row.IP).sort();
  await found(f, SPARE).locator('[data-action="add-found-device"]').click();
  await expect(deviceRow(f, SPARE)).toHaveCount(1, { timeout: 15000 });
  // No name and no LAN IP from Defaults: it is as it was found, with nothing waiting to be sent.
  await expect(deviceCell(f, SPARE, 'name')).toHaveValue(SPARE);
  await expect(column(f, SPARE, 'sync')).toHaveText('In sync');
  const number = await deviceCell(f, SPARE, 'row').inputValue();
  expect((await savedPlan(request)).devices.find((d: { id: string }) => d.id === SPARE).name).toBe(SPARE);

  // Its own number typed in # is its first naming: the name and the LAN IP that number makes.
  await type(deviceCell(f, SPARE, 'row'), number);
  await expect(deviceCell(f, SPARE, 'name')).toHaveValue('Cam ' + number);
  await expect(deviceCell(f, SPARE, 'lan1')).toHaveValue('10.20.101.10' + number + '/16');
  await expect(column(f, SPARE, 'sync')).toHaveText('Not sent');
  // Nothing has gone to the box.
  expect(Object.values((await box(request, SPARE)).config.IP).map(row => row.IP).sort()).toEqual(lanBefore);
});

test('a box given the name of a device that isn’t here yet takes it over, with the camera that was waiting on it', async ({ page, request }) => {
  const f = await open(page, request);
  // The camera first: a new camera whose Source type is RIO gets a RIO of its own that isn't here yet.
  await showSetup(f);
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await press(setup(f).locator('[data-count-step="1"]'));
  await expect(rows).toHaveCount(before + 1);
  const camera = setup(f).locator('tbody tr[data-id="' + await rows.last().getAttribute('data-id') + '"]');
  const cameraId = await camera.getAttribute('data-id');
  await cell(camera, 'sourceType').getByRole('button', { name: 'RIO', exact: true }).click();
  await f.locator('[data-tab="devices"]').click();
  await expect(blankRows(f)).toHaveCount(1);
  const waitingName = await blankRows(f).locator('[data-device-cell$=":name"]').inputValue();

  // Then the box: added as it is, and named what the camera is waiting for.
  await findSpare(f);
  await found(f, SPARE).locator('[data-action="add-found-device"]').click();
  await expect(deviceRow(f, SPARE)).toHaveCount(1, { timeout: 15000 });
  await expect(deviceCell(f, SPARE, 'name')).toHaveValue(SPARE);
  await type(deviceCell(f, SPARE, 'name'), waitingName.toLowerCase());
  await expect(toast(f)).toContainText(SPARE + ' is now ' + waitingName);
  await expect(blankRows(f)).toHaveCount(0);
  await expect(deviceCell(f, SPARE, 'name')).toHaveValue(waitingName);
  const plan = await savedPlan(request);
  expect(plan.blankDevices ?? []).toHaveLength(0);
  expect(plan.cameras.find((row: { id: string }) => row.id === cameraId)).toMatchObject({ device: SPARE });
});

test('Discover in a camera’s Source opens what it found on that camera, and the box picked is named after the camera', async ({ page, request }) => {
  const f = await open(page, request);
  // As on the show: the camera's RIO is taken off Devices, so the camera has none.
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, RIO)).toHaveCount(0);
  await f.locator('[data-role="scan-range"]').selectOption('10.192.0.0/16');
  await showSetup(f);
  const wide = named(f, 'Wide');
  await cell(wide, 'source').click({ position: { x: 6, y: 6 } });
  await wide.locator('xpath=ancestor::table[1]').press('Enter');
  const list = f.getByRole('dialog', { name: 'Select Source' });
  await expect(list).toBeVisible();
  await list.getByRole('option', { name: 'Discover · 10.192.0.0/16' }).click();
  await expect(toast(f)).toContainText('Discovering on 10.192.0.0/16 · what it finds opens here when it is done');

  // When the search is done its finds open by themselves, on the camera that asked.
  const menu = f.locator('.hc-pick-menu');
  await expect(menu).toBeVisible({ timeout: 20000 });
  await expect(menu).toContainText('Found · for Camera 1');
  // The search finds the RIO that was taken off Devices.
  await expect(menu.getByRole('option', { name: 'RIO · ' + RIO + ' · 10.192.1.10' })).toBeVisible();
  await expect(menu.getByRole('option', { name: 'Discover again' })).toBeVisible();
  await menu.getByRole('option', { name: 'RIO · ' + RIO + ' · 10.192.1.10' }).click();
  await expect(menu).toHaveCount(0);
  const review = f.locator('.hc-use-for-camera');
  await expect(review).toBeVisible();
  await expect(review.locator('h3')).toHaveText('Use ' + RIO + ' for Camera 1 Wide?');
  await expect(review).toContainText('If ' + RIO + ' has cameras on it from another job, Hubble asks whether to clear them');
  await review.getByRole('button', { name: 'Use for Camera 1' }).click();
  await expect(review).toBeHidden();
  await expect(cell(wide, 'source')).not.toContainText('Unassigned', { timeout: 15000 });
  await f.locator('[data-tab="devices"]').click();
  await expect(deviceRow(f, RIO)).toHaveCount(1);
  await expect(deviceCell(f, RIO, 'row')).toHaveValue('1');
});

const OLD_CAMERA = { Number: '1', Name: 'Old job', Model: 'Sony - Venice-IP', IP: '10.20.20.99', Port: '80', Login: '', Password: '', Enabled: '1', LensModel: '', LensParams: '', Interface: { device: 'SN', port: '*' } };
async function pickSpareForWide(f: FrameLocator, request: APIRequestContext) {
  await request.post('/__simulate', { data: { addCamera: { device: 3, key: 'old-job', row: OLD_CAMERA } } });
  expect(await camerasOn(request, SPARE)).toEqual(['Old job']);
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, RIO)).toHaveCount(0);
  await findSpare(f);
  await found(f, SPARE).locator('select[data-use-as]').selectOption({ label: '1 · Wide · last on Stage RIO' });
  await f.locator('.hc-use-for-camera').getByRole('button', { name: 'Use for Camera 1' }).click();
  const ask = f.locator('.hc-held-ask');
  await expect(ask).toBeVisible({ timeout: 15000 });
  await expect(ask.locator('h3')).toHaveText(SPARE + ' already has 1 camera on it');
  await expect(ask).toContainText('Old job');
  // The camera going on has the number the old one holds, which the dialog says.
  await expect(ask).toContainText('Camera 1 of the project has a number already used on ' + SPARE);
  // Nothing is cleared until it is answered.
  expect(await camerasOn(request, SPARE)).toEqual(['Old job']);
  return ask;
}

test('a found box with a camera from another job asks before it is cleared, and Clear it clears it', async ({ page, request }) => {
  const f = await open(page, request);
  const ask = await pickSpareForWide(f, request);
  await ask.getByRole('button', { name: 'Clear it' }).click();
  await expect(toast(f)).toContainText('1 camera it had before was cleared from it');
  await expect.poll(() => camerasOn(request, SPARE)).toEqual([]);
  await expect(deviceRow(f, SPARE)).toHaveCount(1);
});

test('Keep it leaves the other job’s camera on the box, listed apart', async ({ page, request }) => {
  const f = await open(page, request);
  const ask = await pickSpareForWide(f, request);
  await ask.getByRole('button', { name: 'Keep it' }).click();
  await expect(ask).toBeHidden();
  await expect(toast(f)).not.toContainText('cleared from it');
  expect(await camerasOn(request, SPARE)).toEqual(['Old job']);
  await expect(deviceRow(f, SPARE)).toHaveCount(1);
  expect((await savedPlan(request)).cameras.some((row: { name: string; device: string; foreign?: boolean }) => row.name === 'Old job' && row.device === SPARE && row.foreign)).toBe(true);
});
