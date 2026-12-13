import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { cameraRow, typeInCell } from './sheet-cells.js';

// The project's cameras are its own, not the boxes' (asked Dec 4, 2026): a device removed from Devices leaves its cameras
// in Camera Configuration, and a box that stops working can be swapped for another, which takes its name, number, LAN IP
// and cameras while the old one stays as Unassigned RIO 1. Controllers a read turns up are listed, not added.
// The preview's rig: Stage RIO (CY-RIO-1-10) with camera Wide, Master RCP and Downstream RCP, and a spare RIO,
// CY-RIO-1-60, that isn't in the project. Real clicks and keys throughout; what reaches the controllers is read back.
const ui = (page: Page) => page.frameLocator('iframe');
const RIO = 'CY-RIO-1-10', SPARE = 'CY-RIO-1-60', FIRST = 'CY-RCP-1-20';
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const setupRows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
const named = (f: FrameLocator, name: string) => cameraRow(setup(f), name);
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const deviceRow = (f: FrameLocator, id: string) => f.locator('[data-role="device-sheet"] tr[data-device-row="' + id + '"]');
const deviceRows = (f: FrameLocator) => f.locator('[data-role="device-sheet"] tr[data-device-row]');
const found = (f: FrameLocator) => f.locator('[data-role="device-sheet"] tr[data-device-found]');
// The Devices sheet is Hubble's: a cell holds its value as text (a name's words are its own, apart from the Master tag).
const deviceCell = (f: FrameLocator, id: string, field: string) => deviceRow(f, id).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
const deviceName = (f: FrameLocator, id: string) => deviceCell(f, id, 'name').locator('.hc-device-name');
// Hubble's toasts stack, a failure card above the pill, so a message is found by its words.
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast-title]');
const dialog = (f: FrameLocator) => f.locator('[role="dialog"]:has(.hc-reassign-review)');
const outsideRows = (f: FrameLocator) => f.locator('[data-role="outside"] tbody tr');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> } };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const on = async (request: APIRequestContext, serial: string) => (await fleet(request)).find(device => device.config.Product.Serial === serial)!;
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await on(request, serial)).config.Camera).map(camera => camera.Name).sort();
const addressesOn = async (request: APIRequestContext, serial: string) => Object.values((await on(request, serial)).config.IP).map(row => row.IP);

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, spareRio: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  return f;
}
async function showDevices(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(deviceRow(f, RIO)).toBeVisible();
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
async function choose(f: FrameLocator, r: Locator, column: string, label: string) {
  await cell(r, column).click({ position: { x: 6, y: 6 } });
  await r.locator('xpath=ancestor::table[1]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: label, exact: true }).click();
}
async function sendAll(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await panel(f).locator('[data-action="send-all-pending"]').click();
}
// Refresh all lists the spare under the devices, as Found, and adds nothing.
async function findSpare(f: FrameLocator) {
  await f.locator('.hc-panel:not([hidden]) [data-action="refresh-all"]').click();
  await expect(found(f).filter({ hasText: SPARE })).toHaveCount(1);
}
// Stage RIO gets a LAN IP of its own, sent to it, so there is one to hand on.
async function giveStageLan(f: FrameLocator, request: APIRequestContext) {
  await typeInCell(deviceCell(f, RIO, 'lan1'), '10.20.101.101/16');
  await sendAll(f);
  await expect.poll(() => addressesOn(request, RIO)).toContain('10.20.101.101');
}

test('Refresh all lists a controller that isn’t in the project under the devices, and doesn’t add it', async ({ page, request }) => {
  const f = await open(page, request);
  await showDevices(f);
  await expect(deviceRows(f)).toHaveCount(3);
  await f.locator('[data-action="refresh-all"]').first().click();
  await expect(toast(f).filter({ hasText: 'Found 1 controller not in this project: ' + SPARE }).last()).toContainText('Found 1 controller not in this project: ' + SPARE);
  await expect(found(f).filter({ hasText: SPARE })).toContainText('Found');
  await expect(deviceRows(f)).toHaveCount(3);
  // Added by hand, it is one of the project's.
  await found(f).filter({ hasText: SPARE }).getByRole('button', { name: 'Add ' + SPARE }).click();
  await expect(deviceRows(f)).toHaveCount(4);
  await expect(found(f)).toHaveCount(0);
});

test('a RIO that turns up takes the place of one that stopped working, with Use as', async ({ page, request }) => {
  const f = await open(page, request);
  await showDevices(f);
  await giveStageLan(f, request);
  // Stage RIO stops answering.
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await findSpare(f);
  const useAs = found(f).filter({ hasText: SPARE }).locator('select[data-use-as]');
  // A found RIO lists the RIOs here by the cameras they carry (0.6.16).
  await expect(useAs.locator('option')).toHaveText(['Use as…', '1 · Wide · on Stage RIO · CY-RIO-1-10 · offline']);
  await expect(useAs.locator('optgroup')).toHaveAttribute('label', 'Replace a camera’s RIO');
  await useAs.selectOption({ label: '1 · Wide · on Stage RIO · CY-RIO-1-10 · offline' });
  await expect(dialog(f)).toContainText('Use ' + SPARE + ' in place of Stage RIO?');
  await expect(dialog(f)).toContainText('added to Devices as Stage RIO, number 1, LAN IP 10.20.101.101');
  await expect(dialog(f)).toContainText('Camera 1 is removed from ' + RIO + ' and added to ' + SPARE);
  await expect(dialog(f)).toContainText('stays on Devices as Unassigned RIO 1 and gives up 10.20.101.101');
  await dialog(f).getByRole('button', { name: 'Use in place of Stage RIO' }).click();
  await expect(toast(f).filter({ hasText: SPARE + ' is now Stage RIO · ' + RIO + ' is Unassigned RIO 1' }).last()).toContainText(SPARE + ' is now Stage RIO · ' + RIO + ' is Unassigned RIO 1');
  await expect(deviceName(f, SPARE)).toHaveText('Stage RIO');
  await expect(deviceCell(f, SPARE, 'row')).toHaveText('1');
  await expect(deviceName(f, RIO)).toHaveText('Unassigned RIO 1');
  // Nothing was sent yet: Send mode is Manual.
  expect(await camerasOn(request, SPARE)).toEqual([]);
  await showSetup(f);
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('Stage RIO');
  // Beside the name, the box it is: CY-RIO-1-60 now.
  await expect(cell(named(f, 'Wide'), 'source').locator('[data-serial]')).toHaveAttribute('data-serial', '1-60');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
  await expect.poll(() => addressesOn(request, SPARE)).toContain('10.20.101.101');
  // The old RIO is off, so deleting Wide there waits until it is back.
  await expect(panel(f)).toContainText('Unassigned RIO 1');
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  // Back on, it reads Online by itself (Refresh all would start again from the controllers and drop what waits), and Send
  // deletes Wide there and takes the LAN IP off it.
  await request.post('/__simulate', { data: { power: { device: 0, on: true } } });
  await showDevices(f);
  await expect(deviceRow(f, RIO).locator('[data-device-column="status"]')).toContainText('Online', { timeout: 15000 });
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect.poll(() => addressesOn(request, RIO)).not.toContain('10.20.101.101');
  await showSetup(f);
  await expect(setupRows(f)).toHaveCount(1);
});

test('choosing a spare RIO as a camera’s Device asks, and the spare takes the old RIO’s place', async ({ page, request }) => {
  const f = await open(page, request);
  await showDevices(f);
  await giveStageLan(f, request);
  await findSpare(f);
  await found(f).filter({ hasText: SPARE }).getByRole('button', { name: 'Add ' + SPARE }).click();
  await expect(deviceRow(f, SPARE)).toBeVisible();
  const spareName = (await deviceName(f, SPARE).innerText()).trim();
  await showSetup(f);
  const wide = named(f, 'Wide');
  // Cancel leaves everything as it was.
  await choose(f, wide, 'source', spareName);
  await expect(dialog(f)).toContainText('Move camera 1 to ' + spareName + '?');
  await expect(dialog(f).getByRole('radio', { name: /Give .* Stage RIO’s place/ })).toBeChecked();
  await dialog(f).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(f)).toBeHidden();
  await expect(cell(wide, 'source')).toContainText('Stage RIO');
  await showDevices(f);
  await expect(deviceName(f, RIO)).toHaveText('Stage RIO');
  await expect(deviceName(f, SPARE)).toHaveText(spareName);
  // Confirmed, the spare is Stage RIO and the old box is a spare.
  await showSetup(f);
  await choose(f, wide, 'source', spareName);
  await dialog(f).getByRole('button', { name: 'Move camera 1' }).click();
  await expect(cell(wide, 'source')).toContainText('Stage RIO');
  await showDevices(f);
  await expect(deviceName(f, SPARE)).toHaveText('Stage RIO');
  await expect(deviceName(f, RIO)).toHaveText('Unassigned RIO 1');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect.poll(() => addressesOn(request, SPARE)).toContain('10.20.101.101');
  await expect.poll(() => addressesOn(request, RIO)).not.toContain('10.20.101.101');
  // Wide's copy on Master RCP comes from its new RIO.
  const copies = Object.values((await on(request, FIRST)).config.Camera).filter(camera => /imported/i.test(String(camera.Model ?? '')));
  for (const copy of copies) expect(JSON.stringify(copy)).not.toContain(RIO.toLowerCase());
});

test('a spare RIO’s Cameras cell picks nothing: the camera is given the spare in its own row, which asks the same, and Move only camera keeps both names', async ({ page, request }) => {
  const f = await open(page, request);
  await showDevices(f);
  await findSpare(f);
  await found(f).filter({ hasText: SPARE }).getByRole('button', { name: 'Add ' + SPARE }).click();
  const spareName = (await deviceName(f, SPARE).innerText()).trim();
  // Its Cameras cell only says what the device carries, read-only: Enter on it opens no list of check circles.
  await expect(deviceCell(f, SPARE, 'cameras')).toHaveAttribute('data-hubble-cell-read-only', 'true');
  await expect(deviceCell(f, SPARE, 'cameras')).toHaveAttribute('data-hubble-tip', 'A camera is given its device in its own row, under Controller.');
  await deviceCell(f, SPARE, 'cameras').click();
  await page.keyboard.press('Enter');
  await expect(f.locator('.hubble-multi-choice-editor')).toHaveCount(0);
  await expect(deviceCell(f, SPARE, 'cameras')).toHaveText('');
  // The camera is given the spare as its Device in its own row, which asks as any move to a spare RIO does.
  await choose(f, named(f, 'Wide'), 'source', spareName);
  await expect(dialog(f)).toContainText('Move camera 1 to ' + spareName + '?');
  await dialog(f).getByRole('radio', { name: /Move only camera 1/ }).check();
  await dialog(f).getByRole('button', { name: 'Move camera 1' }).click();
  await expect(deviceName(f, RIO)).toHaveText('Stage RIO');
  await expect(deviceName(f, SPARE)).toHaveText(spareName);
  // The spare's Cameras cell says it carries Wide now, and Stage RIO's that it carries none.
  await expect(deviceCell(f, SPARE, 'cameras')).toHaveText('1 · Wide');
  await expect(deviceCell(f, RIO, 'cameras')).toHaveText('');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
});

test('removing a device keeps its cameras in the project, and lists its copies apart', async ({ page, request }) => {
  // Wide is REMI'd on to Master RCP first, so there is a copy of it there.
  await request.post('/__reset', { data: { sample: false, remi: true, spareRio: true } });
  const rpc = async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
  const key = (await rpc('read-plan')).plan.cameras.find((camera: any) => camera.device === RIO).elementKey;
  expect((await rpc('remi-route', { items: [{ id: 'x', camera: RIO, key, tree: { [FIRST]: RIO }, expected: {} }] })).results[0].verified).toBe(true);
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // The copy was made outside Hubble, so a read lists it apart until it is moved in. Moved in, it is Wide's.
  await f.locator('.hc-panel:not([hidden]) [data-action="refresh-all"]').click();
  await showSetup(f);
  await expect(outsideRows(f)).toHaveCount(1);
  await f.locator('[data-role="outside"]').getByRole('button', { name: 'Move all to my cameras' }).click();
  await expect(f.locator('[data-role="outside"]')).toBeHidden();
  await showDevices(f);
  const written = async () => (await fleet(request)).map(device => device.config.Camera), before = await written();
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(toast(f).filter({ hasText: 'Stage RIO removed from managed list · Camera 1 stays in the project with no controller' }).last()).toContainText('Stage RIO removed from managed list · Camera 1 stays in the project with no controller');
  await showSetup(f);
  await expect(setupRows(f)).toHaveCount(1);
  const wide = named(f, 'Wide');
  await expect(cell(wide, 'ip').locator('[data-field]')).toHaveText('10.20.20.1');
  // Its Device says it has none now, and which device it was on.
  await expect(cell(wide, 'source')).toHaveText('Not set · was Stage RIO (1-10)');
  // Its REMI copies on the RCPs come from a RIO that isn't in the project, so they wait apart, to clear.
  await expect(outsideRows(f)).toHaveCount(1);
  await expect(outsideRows(f).first()).toContainText('Copy on Master RCP · from ' + RIO);
  await expect(outsideRows(f).first().getByRole('button', { name: /^Move/ })).toBeDisabled();
  await expect(outsideRows(f).first().getByRole('button', { name: /^Clear/ })).toBeEnabled();
  // It stays through a reload.
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await showSetup(f);
  await expect(named(f, 'Wide')).toHaveCount(1);
  // Nothing was sent anywhere.
  expect(await written()).toEqual(before);
});

test('the same box added back brings back the camera that was kept from it, as the project’s, not listed apart', async ({ page, request }) => {
  const f = await open(page, request);
  await showDevices(f);
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, RIO)).toHaveCount(0);
  const add = f.locator('[data-role="device-sheet"] [data-device-add]');
  await add.fill('10.192.1.10');
  await add.press('Enter');
  await expect(deviceRow(f, RIO)).toBeVisible();
  await showSetup(f);
  await expect(setupRows(f)).toHaveCount(1);
  await expect(cell(named(f, 'Wide'), 'source')).not.toContainText('Unassigned');
  await expect(f.locator('[data-role="outside"]')).toBeHidden();
});

test('Undo removal puts the device back with its camera where it was', async ({ page, request }) => {
  const f = await open(page, request);
  await showDevices(f);
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, RIO)).toHaveCount(0);
  await f.locator('.hc-panel:not([hidden]) [data-action="undo-remove-device"]').click();
  await expect(deviceRow(f, RIO)).toBeVisible();
  await showSetup(f);
  await expect(setupRows(f)).toHaveCount(1);
  await expect(cell(named(f, 'Wide'), 'source')).toContainText('Stage RIO');
  await expect(f.locator('[data-role="outside"]')).toBeHidden();
});

// Each sheet's zoom is Hubble's control in its toolbar (owner decision 17): −, the percentage, which puts it back to 100%,
// and +, stepping through the stops a browser zooms by. Hubble keeps each sheet's zoom on this Mac under the sheet's
// name, as HubDash does through the preview's wrapper, so the page opens again at it.
test('each sheet zooms out and in from Hubble’s control in its toolbar, and keeps its zoom when the page opens again', async ({ page, request }) => {
  const f = await open(page, request);
  await showDevices(f);
  const devicesZoom = f.locator('#hc-setup [data-sheet-zoom="devices"]'), table = f.locator('[data-role="device-sheet"] table[data-device-sheet]');
  const figure = (zoom: Locator) => zoom.locator('[data-hubble-sheet-zoom-reset]');
  await expect(devicesZoom).toHaveAttribute('data-hubble-sheet-zoom', '');
  const width = async () => (await table.boundingBox())!.width, wide = await width();
  await devicesZoom.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await devicesZoom.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(figure(devicesZoom)).toHaveText('75%');
  await expect.poll(width).toBeLessThan(wide * 0.8);
  await showSetup(f);
  // Camera Configuration's zoom is in the tab's toolbar, beside the page's text size.
  const cameraZoom = f.locator('#hc-setup [data-sheet-zoom="__camera-setup__"]');
  for (let step = 0; step < 3; step++) await cameraZoom.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(figure(cameraZoom)).toHaveText('67%');
  await expect.poll(() => setup(f).locator('table[role="grid"]').evaluate(element => (element as HTMLElement).style.zoom)).toBe('0.67');
  // Hubble keeps a zoom 250ms after it last changed.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await showSetup(f);
  await expect(figure(cameraZoom)).toHaveText('67%');
  await expect.poll(() => setup(f).locator('table[role="grid"]').evaluate(element => (element as HTMLElement).style.zoom)).toBe('0.67');
  await figure(cameraZoom).click();
  await expect(figure(cameraZoom)).toHaveText('100%');
  await showDevices(f);
  await expect(figure(devicesZoom)).toHaveText('75%');
  // None of it is in the page's saved place, where the page kept its own zoom before.
  const place = (await (await request.post('/__rpc', { data: { commandId: 'page-view', value: null } })).json()).result.view;
  expect(place?.remiView?.devices ?? {}).not.toHaveProperty('zoom');
  expect(place?.remiView?.devices ?? {}).not.toHaveProperty('cameraZoom');
});
