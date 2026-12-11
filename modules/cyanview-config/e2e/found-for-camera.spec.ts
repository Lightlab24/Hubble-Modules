import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';

// A found box for one camera (asked Dec 6, 2026): "if a rio isn't assigned i should be able to do use as or even replace
// a cameras rio from that page", and "discover a new device directly from the source select button too so it discovers
// then i see the serial/ip and I can add it from that menu". Use as… beside a found RIO, a saved one included, lists the
// cameras with no RIO and the RIOs here by their cameras; a camera's Source lists what Discover found, and Discover.
// The preview's rig: Stage RIO (CY-RIO-1-10) with camera Wide, two RCPs, and a spare RIO, CY-RIO-1-60, not in the project.
const ui = (page: Page) => page.frameLocator('iframe');
const RIO = 'CY-RIO-1-10', SPARE = 'CY-RIO-1-60';
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const named = (f: FrameLocator, name: string) => setup(f).locator('tbody tr[data-id]:has(input[data-field="name"][value="' + name + '"])');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const deviceRow = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
const found = (f: FrameLocator, serial: string) => sheet(f).locator('tr[data-device-found]').filter({ hasText: serial });
// Hubble's toasts stack, a failure card above the pill, so a message is found by its words.
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast-title]');
const dialog = (f: FrameLocator) => f.locator('[role="dialog"]:has(.hc-reassign-review)');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>> } };
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values(((await (await request.get('/__inspect')).json()).fleet as Device[])
  .find(device => device.config.Product.Serial === serial)!.config.Camera).map(camera => camera.Name).sort();

async function open(page: Page, request: APIRequestContext, reset: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, spareRio: true, ...reset } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await f.locator('[data-tab="devices"]').click();
  await expect(deviceRow(f, RIO)).toBeVisible();
  return f;
}
// As on the show: the camera's RIO taken off Devices, so the camera has none.
async function removeStageRio(f: FrameLocator) {
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, RIO)).toHaveCount(0);
}
async function findSpare(f: FrameLocator) {
  await f.locator('.hc-panel:not([hidden]) [data-action="refresh-all"]').click();
  await expect(found(f, SPARE)).toHaveCount(1);
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
async function openSource(f: FrameLocator, camera: string) {
  const r = named(f, camera);
  await cell(r, 'source').click({ position: { x: 6, y: 6 } });
  await r.locator('xpath=ancestor::table[1]').press('Enter');
  await expect(f.getByRole('dialog', { name: 'Select Source' })).toBeVisible();
  return f.getByRole('dialog', { name: 'Select Source' });
}
async function sendAll(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await panel(f).locator('[data-action="send-all-pending"]').click();
}

test('Use as on a found RIO puts it on a camera with no RIO, named after the camera, and Send puts the camera there', async ({ page, request }) => {
  const f = await open(page, request);
  await removeStageRio(f);
  await findSpare(f);
  const useAs = found(f, SPARE).locator('select[data-use-as]');
  await expect(useAs.locator('option')).toHaveText(['Use as…', '1 · Wide · last on Stage RIO']);
  await expect(useAs.locator('optgroup')).toHaveAttribute('label', 'For a camera with no RIO');
  await useAs.selectOption({ label: '1 · Wide · last on Stage RIO' });
  await expect(dialog(f)).toContainText('Use ' + SPARE + ' for Camera 1 Wide?');
  await expect(dialog(f)).toContainText('Camera 1 has no RIO. Its last one was Stage RIO (' + RIO + ').');
  await expect(dialog(f)).toContainText(new RegExp(SPARE + ' is added to Devices as RIO 1, number 1, the camera’s number'));
  await expect(dialog(f)).toContainText('Camera 1 Wide goes on it, with its settings and REMI.');
  await dialog(f).getByRole('button', { name: 'Use for Camera 1' }).click();
  await expect(toast(f).filter({ hasText: SPARE + ' is RIO 1 · Camera 1 goes on it when you send it' }).last()).toContainText(SPARE + ' is RIO 1 · Camera 1 goes on it when you send it');
  await expect(deviceRow(f, SPARE).locator('[data-device-cell="' + SPARE + ':name"]')).toHaveValue('RIO 1');
  await expect(deviceRow(f, SPARE).locator('[data-device-column="row"] input')).toHaveValue('1');
  await expect(found(f, SPARE)).toHaveCount(0);
  await showSetup(f);
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('RIO 1');
  // Manual: nothing went until Send.
  expect(await camerasOn(request, SPARE)).toEqual([]);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
});

test('Cancel leaves everything as it was, and Use as lists a camera’s RIO to replace when the camera has one', async ({ page, request }) => {
  const f = await open(page, request);
  await findSpare(f);
  const useAs = found(f, SPARE).locator('select[data-use-as]');
  await expect(useAs.locator('option')).toHaveText(['Use as…', '1 · Wide · on Stage RIO · ' + RIO]);
  await useAs.selectOption({ label: '1 · Wide · on Stage RIO · ' + RIO });
  await expect(dialog(f)).toContainText('Use ' + SPARE + ' in place of Stage RIO?');
  await dialog(f).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(f)).toBeHidden();
  await expect(deviceRow(f, SPARE)).toHaveCount(0);
  await expect(found(f, SPARE)).toHaveCount(1);

  // For a camera with no RIO too: Cancel adds nothing.
  await removeStageRio(f);
  await found(f, SPARE).locator('select[data-use-as]').selectOption({ label: '1 · Wide · last on Stage RIO' });
  await dialog(f).getByRole('button', { name: 'Cancel' }).click();
  await expect(deviceRow(f, SPARE)).toHaveCount(0);
  await showSetup(f);
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('Unassigned');
});

test('a saved device a search finds again has Use as too', async ({ page, request }) => {
  const f = await open(page, request);
  await removeStageRio(f);
  await f.locator('[data-role="scan-range"]').selectOption('10.192.0.0/16');
  await f.locator('[data-role="scan-bar"] [data-action="scan"]').click();
  await expect(f.locator('[data-role="scan-label"]')).toContainText('Discovery complete', { timeout: 20000 });
  const saved = sheet(f).locator('tr[data-device-saved="' + RIO + '"]');
  await expect(saved.getByRole('button', { name: /^Add / })).toBeVisible();
  await expect(saved.locator('select[data-use-as] option')).toHaveText(['Use as…', '1 · Wide · last on Stage RIO']);
});

test('a camera’s Source lists the devices Discover found and Discover; a found one asks first', async ({ page, request }) => {
  const f = await open(page, request);
  await findSpare(f);
  await showSetup(f);
  // On Stage RIO: a found RIO takes Stage RIO's place.
  let list = await openSource(f, 'Wide');
  await expect(list.getByRole('group', { name: 'Found · not on Devices' }).getByRole('option')).toHaveText(['RIO · ' + SPARE + ' · 10.192.1.60', 'Discover again · choose a network on Devices']);
  await list.getByRole('option', { name: 'RIO · ' + SPARE + ' · 10.192.1.60' }).click();
  await expect(dialog(f)).toContainText('Use ' + SPARE + ' in place of Stage RIO?');
  await dialog(f).getByRole('button', { name: 'Cancel' }).click();
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('Stage RIO');

  // With no RIO: the camera goes on it.
  await f.locator('[data-tab="devices"]').click();
  await removeStageRio(f);
  await showSetup(f);
  list = await openSource(f, 'Wide');
  await list.getByRole('option', { name: 'RIO · ' + SPARE + ' · 10.192.1.60' }).click();
  await expect(dialog(f)).toContainText('Use ' + SPARE + ' for Camera 1 Wide?');
  await dialog(f).getByRole('button', { name: 'Use for Camera 1' }).click();
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('RIO 1');
  await f.locator('[data-tab="devices"]').click();
  await expect(deviceRow(f, SPARE)).toBeVisible();
});

test('Discover in a camera’s Source searches the network chosen on Devices, and lists what it finds next time', async ({ page, request }) => {
  const f = await open(page, request);
  await removeStageRio(f);
  // With no network chosen, it takes you to Devices to choose one.
  await showSetup(f);
  let list = await openSource(f, 'Wide');
  await list.getByRole('option', { name: 'Discover · choose a network on Devices' }).click();
  await expect(toast(f).filter({ hasText: 'Choose a network to discover on, then press Discover' }).last()).toContainText('Choose a network to discover on, then press Discover');
  await expect(f.locator('[data-role="scan-range"]')).toBeVisible();
  await f.locator('[data-role="scan-range"]').selectOption('10.192.0.0/16');
  await showSetup(f);
  list = await openSource(f, 'Wide');
  await list.getByRole('option', { name: 'Discover · 10.192.0.0/16' }).click();
  await expect(toast(f).filter({ hasText: 'Discovering on 10.192.0.0/16' }).last()).toContainText('Discovering on 10.192.0.0/16');
  await expect(f.locator('[data-role="scan-label"]')).toContainText('Discovery complete', { timeout: 20000 });
  // The cell still reads what it did, and the next look at the list has the box the search found.
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('Unassigned');
  list = await openSource(f, 'Wide');
  await expect(list.getByRole('option', { name: 'RIO · ' + RIO + ' · 10.192.1.10' })).toBeVisible();
  await expect(list.getByRole('option', { name: 'Discover again · 10.192.0.0/16' })).toBeVisible();
});

// Asked Dec 7, 2026: "it was adding in a second camera instead of just replacing the rio on the camera", and "what i
// wanted it to auto rename it Rio C3 but it was making it unassigned". A box found on the network often still has a
// camera set up on it from another job, with the same number, which made the controller refuse the project's camera.
const OLD_CAMERA = { Number: '1', Name: 'Old job', Model: 'Sony - Venice-IP', IP: '10.20.20.99', Port: '80', Login: '', Password: '', Enabled: '1', LensModel: '', LensParams: '', Interface: { device: 'SN', port: '*' } };
async function giveSpareOldCamera(request: APIRequestContext) {
  await request.post('/__simulate', { data: { addCamera: { device: 3, key: 'old-job', row: OLD_CAMERA } } });
  expect(await camerasOn(request, SPARE)).toEqual(['Old job']);
}

test('a found RIO picked for a camera is cleared of the cameras it had, so the camera goes on it alone', async ({ page, request }) => {
  const f = await open(page, request);
  await giveSpareOldCamera(request);
  await removeStageRio(f);
  await findSpare(f);
  await found(f, SPARE).locator('select[data-use-as]').selectOption({ label: '1 · Wide · last on Stage RIO' });
  await expect(dialog(f)).toContainText('Any cameras already set up on ' + SPARE + ' are cleared from it first, so it carries only the project’s.');
  await expect(dialog(f)).toContainText(SPARE + ' is added to Devices as RIO 1, number 1, the camera’s number');
  await dialog(f).getByRole('button', { name: 'Use for Camera 1' }).click();
  await expect(toast(f).filter({ hasText: SPARE + ' is RIO 1 · Camera 1 goes on it when you send it · 1 camera it had before was cleared from it' }).last()).toContainText(SPARE + ' is RIO 1 · Camera 1 goes on it when you send it · 1 camera it had before was cleared from it');
  await expect.poll(() => camerasOn(request, SPARE)).toEqual([]);
  await expect(deviceRow(f, SPARE).locator('[data-device-cell="' + SPARE + ':name"]')).toHaveValue('RIO 1');
  await showSetup(f);
  await expect(named(f, 'Old job')).toHaveCount(0);
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('RIO 1');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
  await expect(panel(f)).not.toContainText('already used');
});

test('a found RIO replacing a spare that carries a camera is named after the camera, never Unassigned', async ({ page, request }) => {
  const f = await open(page, request);
  await giveSpareOldCamera(request);
  // Wide is on a box left with a spare's name, as after an earlier swap.
  const name = deviceRow(f, RIO).locator('[data-device-cell="' + RIO + ':name"]');
  await name.fill('Unassigned RIO 1');
  await name.press('Enter');
  await expect(name).toHaveValue('Unassigned RIO 1');
  await findSpare(f);
  await found(f, SPARE).locator('select[data-use-as]').selectOption({ label: '1 · Wide · on Unassigned RIO 1 · ' + RIO });
  await expect(dialog(f)).toContainText('Use ' + SPARE + ' in place of Unassigned RIO 1?');
  await expect(dialog(f)).toContainText(SPARE + ' is added to Devices as RIO 1, number 1, the camera’s number');
  await expect(dialog(f)).toContainText('Any cameras already set up on ' + SPARE + ' are cleared from it first');
  await dialog(f).getByRole('button', { name: 'Use in place of Unassigned RIO 1' }).click();
  await expect(toast(f).filter({ hasText: SPARE + ' is now RIO 1 · ' + RIO + ' is Unassigned RIO 2 · 1 camera it had before was cleared from it' }).last()).toContainText(SPARE + ' is now RIO 1 · ' + RIO + ' is Unassigned RIO 2 · 1 camera it had before was cleared from it');
  await expect(deviceRow(f, SPARE).locator('[data-device-cell="' + SPARE + ':name"]')).toHaveValue('RIO 1');
  await expect(deviceRow(f, SPARE).locator('[data-device-column="row"] input')).toHaveValue('1');
  await expect.poll(() => camerasOn(request, SPARE)).toEqual([]);
  await showSetup(f);
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('RIO 1');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
});

test('a camera’s Source picking a found RIO in place of its RIO named from Defaults renames the box after the camera', async ({ page, request }) => {
  // Defaults name a RIO Cam 1, Cam 2… The box Wide is on was named from them for another number, as after a swap.
  const f = await open(page, request, { defaults: true });
  const row = deviceRow(f, RIO), name = row.locator('[data-device-cell="' + RIO + ':name"]'), number = row.locator('[data-device-column="row"] input');
  await number.fill('5');
  await number.press('Enter');
  await name.fill('Cam 5');
  await name.press('Enter');
  await expect(name).toHaveValue('Cam 5');
  await giveSpareOldCamera(request);
  await findSpare(f);
  await showSetup(f);
  const list = await openSource(f, 'Wide');
  await list.getByRole('option', { name: 'RIO · ' + SPARE + ' · 10.192.1.60' }).click();
  await expect(dialog(f)).toContainText('Use ' + SPARE + ' in place of Cam 5?');
  await expect(dialog(f)).toContainText(SPARE + ' is added to Devices as Cam 1, number 1, the camera’s number');
  await dialog(f).getByRole('button', { name: 'Use in place of Cam 5' }).click();
  await expect(toast(f).filter({ hasText: SPARE + ' is now Cam 1 · ' + RIO + ' is Unassigned RIO 1 · 1 camera it had before was cleared from it' }).last()).toContainText(SPARE + ' is now Cam 1 · ' + RIO + ' is Unassigned RIO 1 · 1 camera it had before was cleared from it');
  await f.locator('[data-tab="devices"]').click();
  await expect(deviceRow(f, SPARE).locator('[data-device-cell="' + SPARE + ':name"]')).toHaveValue('Cam 1');
  await expect(deviceRow(f, SPARE).locator('[data-device-column="row"] input')).toHaveValue('1');
  await expect.poll(() => camerasOn(request, SPARE)).toEqual([]);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
});
