import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { choose, chosen, deviceList, oneMoreCamera, pickChoice, pickType, typeList } from './guide-controls.js';
import { cameraRow, typeInCell } from './sheet-cells.js';

// Presetting a show before the equipment is there. Type on Configuration gives a camera a RIO numbered after it, and
// Plan an RCP in its Device list an RCP numbered after it: a blank device on the Devices sheet that reads Planned, named
// and addressed from Defaults. A camera on one reads its name in its Device cell, with a quiet note that it is planned. When the real RIO
// arrives it takes the blank one over, by its IP typed on the row or from Discover's list, and gets the name, number,
// LAN IP and camera that were waiting. Everything is done with real clicks and keys on the preview's simulated
// controllers, and what reaches them is read back.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const sourceType = (r: Locator) => cell(r, 'sourceType');
const deviceRow = (f: FrameLocator, id: string) => f.locator('tr[data-device-row="' + id + '"]');
const blankRows = (f: FrameLocator) => f.locator('tr[data-device-blank]');
// A cell of the Devices sheet, which is Hubble's: it holds its value as text, and Hubble's editor opens over it to type in.
// A name's words are its own, apart from the Master tag beside them.
const deviceCell = (row: Locator, field: string) => row.locator('td[data-hubble-column="' + field + '"]');
const deviceText = (row: Locator, field: string) => field === 'name' ? deviceCell(row, field).locator('.hc-device-name') : deviceCell(row, field);
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
const RIO = 'CY-RIO-1-10', RIO_IP = '10.192.1.10', FIRST = 'CY-RCP-1-20';
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> } };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const controller = async (request: APIRequestContext, serial: string) => (await fleet(request)).find(device => device.config.Product.Serial === serial)!;
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await controller(request, serial)).config.Camera).map(camera => camera.Name).sort();
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, defaults: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  return f;
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
const showDevices = (f: FrameLocator) => f.locator('[data-tab="setup"]').click();
async function addCamera(f: FrameLocator) {
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(before + 1);
  return setup(f).locator('tbody tr[data-id="' + await rows.last().getAttribute('data-id') + '"]');
}
// Type is a drop-down in the cell: RIO, RCP, Master and Not set. The cell reads what is chosen.
const litType = (r: Locator) => sourceType(r);
const setType = (f: FrameLocator, r: Locator, type: 'Master RCP' | 'RIO' | 'RCP' | 'Not set') => pickType(f, r, type === 'Master RCP' ? 'Master' : type);
// RCP puts a camera on an RCP that is then chosen in Device, whose list opens by itself. With none to choose, or to
// set a show up ahead, Plan an RCP makes a planned one numbered after the camera.
async function planRcp(f: FrameLocator, r: Locator) {
  await setType(f, r, 'RCP');
  await deviceList(f).getByRole('option', { name: 'Plan an RCP' }).click();
}
async function sendAll(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
}

test('Type RIO gives a camera a blank RIO named and addressed from Defaults, and Master takes it away again', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  await expect(cell(camera, 'source')).toHaveText('Not set');
  // The list has four choices, and a new camera is Not set.
  await expect(litType(camera)).toHaveText('Not set');
  await sourceType(camera).click({ position: { x: 4, y: 6 } });
  await page.keyboard.press('Enter');
  await expect(typeList(f).getByRole('option')).toHaveText(['RIO', 'RCP', 'Master', 'Not set']);
  await typeList(f).getByRole('option', { name: 'RIO', exact: true }).click();
  // The camera is camera 1, so its RIO is RIO 1, with the name and LAN IP the RIO defaults make from that number.
  await expect(litType(camera)).toHaveText('RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  // It isn't here yet, so it has no page to open.
  await expect(cell(camera, 'source').locator('button.hc-controller-open')).toHaveCount(0);
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  const row = blankRows(f).first();
  await expect(deviceText(row, 'name')).toHaveText('Cam 1');
  await expect(deviceText(row, 'row')).toHaveText('1');
  await expect(row.locator('[data-device-column="type"]')).toHaveText('RIO');
  await expect(row.locator('[data-device-column="status"]')).toHaveText('Planned');
  // No serial yet: Hubble draws the empty cell's dash.
  await expect(row.locator('[data-device-column="serial"] [data-hubble-cell-empty]')).toHaveCount(1);
  await expect(deviceCell(row, 'base')).toHaveAttribute('data-hubble-tip', /^Type the IP of the real RIO/);
  await expect(deviceText(row, 'lan1')).toHaveText('10.20.101.101/16');
  await expect(row.locator('[data-device-column="cameras"]')).toHaveText(/^1 · /);
  await expect(f.locator('[data-role="device-sheet"] tfoot')).toContainText('1 planned');
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '0');
  // The line also names the device of the camera that is chosen.
  await expect(f.locator('[data-role="devices-part-summary"]')).toContainText('1 planned');
  // Saved with the plan, and nothing has gone to a controller.
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.kind, blank.number, blank.name, blank.lan])).toEqual([['RIO', 1, 'Cam 1', '10.20.101.101/16']]);
  expect((await savedPlan(request)).devices).toEqual([]);
  expect(await camerasOn(request, RIO)).toEqual([]);
  // Kept across a reload.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(blankRows(f)).toHaveCount(1);
  await showSetup(f);
  const again = setup(f).locator('tbody tr[data-id]').first();
  await expect(cell(again, 'source')).toHaveText('Cam 1');
  await expect(litType(again)).toHaveText('RIO');
  // Master takes it off the RIO: the blank RIO goes and the camera is on the master, which isn't named yet.
  await setType(f, again, 'Master RCP');
  await expect(litType(again)).toHaveText('Master');
  await expect(cell(again, 'source')).toHaveText('No Master RCP');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(0);
  await expect.poll(async () => (await savedPlan(request)).blankDevices).toEqual([]);
});

test('typing the real RIO’s IP on the blank row makes it that RIO, with the name, number, LAN IP and camera that were waiting', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f), id = await camera.getAttribute('data-id');
  await setType(f, camera, 'RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  await showDevices(f);
  await typeInCell(deviceCell(blankRows(f).first(), 'base'), RIO_IP);
  // The row is now the real RIO: its serial, Online, and its base address as the link it always is.
  const row = deviceRow(f, RIO);
  await expect(row).toHaveCount(1);
  await expect(blankRows(f)).toHaveCount(0);
  await expect(deviceText(row, 'name')).toHaveText('Cam 1');
  await expect(deviceText(row, 'row')).toHaveText('1');
  await expect(row.locator('[data-device-column="serial"]')).toHaveText(RIO);
  await expect(row.locator('[data-device-column="base"]')).toHaveText(RIO_IP);
  // The LAN IP from the blank row is an address change that waits, like any typed one.
  await expect(deviceText(row, 'lan1')).toHaveText('10.20.101.101/16');
  await expect(f.locator('[data-hubble-toasts]')).toContainText(RIO + ' is now Cam 1.');
  await expect(f.locator('[data-role="device-sheet"] tfoot')).toContainText('1 managed device');
  await expect(f.locator('[data-role="device-sheet"] tfoot')).not.toContainText('planned');
  // The camera has the real RIO as its Device, with its page link, and nothing was sent yet.
  await showSetup(f);
  const moved = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await expect(cell(moved, 'source')).toHaveText('Cam 1');
  await expect(cell(moved, 'source').locator('button.hc-controller-open')).toHaveAccessibleName('Open Cam 1 at ' + RIO_IP + ' in Safari');
  await expect(litType(moved)).toHaveText('RIO');
  expect(await camerasOn(request, RIO)).toEqual([]);
  await expect.poll(async () => (await savedPlan(request)).blankDevices).toEqual([]);
  // Send puts the camera and the address on the RIO.
  const name = await cell(moved, 'name').locator('[data-field]').innerText();
  await cell(moved, 'model').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: /Venice-IP/ }).first().click();
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([await cell(moved, 'name').locator('[data-field]').innerText()]);
  expect(name).toBeTruthy();
  await expect.poll(async () => Object.values((await controller(request, RIO)).config.IP).map(row => row.IP)).toContain('10.20.101.101');
});

test('an address that is the wrong kind, already listed or not an address changes nothing', async ({ page, request }) => {
  const f = await open(page, request, { remi: true, reachAll: true });
  await showSetup(f);
  const camera = await addCamera(f);
  // Camera 2 here: the rig's RIO already has camera 1, so the new camera is numbered after it and gets its own blank RIO.
  await setType(f, camera, 'RIO');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  const blankName = (await deviceText(blankRows(f).first(), 'name').innerText()).trim();
  const type = (text: string) => typeInCell(deviceCell(blankRows(f).first(), 'base'), text);
  // Each refusal stays in Base as typed, red, with why under it, and raises no toast (the owner's rule, Dec 14, 2026).
  const base = () => deviceCell(blankRows(f).first(), 'base');
  const refused = async (text: string, reason: string) => {
    await expect(base()).toHaveText(text);
    await expect(base()).toHaveAttribute('data-hubble-cell-invalid', 'true');
    await expect(base()).toHaveAttribute('title', reason);
    await expect(f.locator('[data-hubble-toast]').filter({ hasText: reason })).toHaveCount(0);
  };
  await type('not an address');
  await refused('not an address', 'Enter an IP address such as 10.192.1.20');
  await type(RIO_IP);
  await refused(RIO_IP, RIO_IP + ' is already in the list as Stage RIO');
  // An RCP that isn't on the list yet answers at its address, and is refused because the row is a RIO.
  await deviceRow(f, FIRST).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, FIRST)).toHaveCount(0);
  await type('10.192.1.20');
  await refused('10.192.1.20', '10.192.1.20 is an RCP, and ' + blankName + ' is a RIO');
  await expect(deviceRow(f, FIRST)).toHaveCount(0);
  await expect(blankRows(f)).toHaveCount(1);
  // Nothing was kept: the planned device still waits for no address.
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.[0]?.expect).toBeUndefined();
});

test('a RIO that already holds cameras asks: Cancel changes nothing, Keep lists them as not set up by Hubble, and Clear deletes them', async ({ page, request }) => {
  const f = await open(page, request, { remi: true });
  // The rig's RIO, with its camera Wide, is taken off the list, so it is a controller Hubble doesn't have yet.
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, RIO)).toHaveCount(0);
  await showSetup(f);
  const camera = await addCamera(f), id = await camera.getAttribute('data-id');
  await setType(f, camera, 'RIO');
  await showDevices(f);
  const blankName = (await deviceText(blankRows(f).first(), 'name').innerText()).trim();
  const type = () => typeInCell(deviceCell(blankRows(f).first(), 'base'), RIO_IP);
  const dialog = f.getByRole('dialog', { name: /^This RIO already has/ });
  await type();
  await expect(dialog).toContainText('This RIO already has 1 camera on it');
  await expect(dialog).toContainText(RIO + ' at ' + RIO_IP + ' is about to become ' + blankName + '.');
  await expect(dialog.locator('.hc-takeover-cameras > div')).toHaveCount(1);
  await expect(dialog.locator('.hc-takeover-cameras')).toContainText('Wide');
  // Cancel: the RIO is off the list again, the blank row still waits, and the RIO still has its camera.
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(deviceRow(f, RIO)).toHaveCount(0);
  await expect(blankRows(f)).toHaveCount(1);
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  // Keep: it becomes the blank row's device, and Wide stays on it, listed as not set up by Hubble.
  await type();
  await dialog.getByRole('button', { name: 'Keep them', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(deviceRow(f, RIO)).toHaveCount(1);
  await expect(deviceText(deviceRow(f, RIO), 'name')).toHaveText(blankName);
  await expect(blankRows(f)).toHaveCount(0);
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  await showSetup(f);
  await expect(cell(setup(f).locator('tbody tr[data-id="' + id + '"]'), 'source')).toHaveText(blankName);
  // It is in the page's own Not set up by Hubble section, where it can be moved in or cleared later.
  await expect(f.locator('.hc-panel:not([hidden])')).toContainText('Not set up by Hubble');
  await expect(f.locator('.hc-panel:not([hidden])')).toContainText('Wide');
});

test('Clear them deletes the cameras the RIO held before it takes the blank row’s place', async ({ page, request }) => {
  const f = await open(page, request, { remi: true });
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await showSetup(f);
  const camera = await addCamera(f);
  await setType(f, camera, 'RIO');
  await showDevices(f);
  const blankName = (await deviceText(blankRows(f).first(), 'name').innerText()).trim();
  await typeInCell(deviceCell(blankRows(f).first(), 'base'), RIO_IP);
  const dialog = f.getByRole('dialog', { name: /^This RIO already has/ });
  await dialog.getByRole('button', { name: 'Clear them', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect(deviceText(deviceRow(f, RIO), 'name')).toHaveText(blankName);
  await expect(blankRows(f)).toHaveCount(0);
});

test('after Discover, Use as lists the blank RIOs still waiting and makes the found RIO the one picked', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const first = await addCamera(f), second = await addCamera(f);
  await setType(f, first, 'RIO');
  await setType(f, second, 'RIO');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(2);
  await choose(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  const found = f.locator('tr.hc-device-found[data-device-found="' + RIO + '"]');
  await expect(found).toHaveCount(1);
  // Add is still there, and Use as offers each blank RIO with its camera. Nothing is picked for you.
  await expect(found.getByRole('button', { name: 'Add ' + RIO, exact: true })).toBeVisible();
  const useAs = found.getByRole('combobox', { name: 'Use ' + RIO + ' as', exact: true });
  await expect(chosen(useAs)).toHaveText('Use as…');
  await expect(useAs.locator('option')).toHaveText(['Use as…', 'Cam 1 · 1 camera', 'Cam 2 · 1 camera']);
  await useAs.selectOption({ label: 'Cam 2 · 1 camera' });
  await expect(deviceRow(f, RIO)).toHaveCount(1);
  await expect(deviceText(deviceRow(f, RIO), 'name')).toHaveText('Cam 2');
  await expect(deviceText(deviceRow(f, RIO), 'row')).toHaveText('2');
  await expect(deviceText(deviceRow(f, RIO), 'lan1')).toHaveText('10.20.101.102/16');
  // The other blank RIO still waits.
  await expect(blankRows(f)).toHaveCount(1);
  await expect(deviceText(blankRows(f).first(), 'name')).toHaveText('Cam 1');
  await showSetup(f);
  await expect(cell(second, 'source')).toHaveText('Cam 2');
  await expect(cell(first, 'source')).toHaveText('Cam 1');
  await expect(cell(second, 'source').locator('button.hc-controller-open')).toHaveCount(1);
  await expect(cell(first, 'source').locator('button.hc-controller-open')).toHaveCount(0);
});

test('a blank device’s name, number and LAN IP can be typed, and its bin sends its camera back to the master', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  await setType(f, camera, 'RIO');
  await showDevices(f);
  const row = blankRows(f).first();
  // A new number brings the name and LAN IP that Defaults make from it.
  await typeInCell(deviceCell(row, 'row'), '7');
  await expect(deviceText(blankRows(f).first(), 'name')).toHaveText('Cam 7');
  await expect(deviceText(blankRows(f).first(), 'lan1')).toHaveText('10.20.101.107/16');
  // A typed name and address stay as typed.
  await typeInCell(deviceCell(blankRows(f).first(), 'name'), 'Jib RIO');
  await typeInCell(deviceCell(blankRows(f).first(), 'lan1'), '10.20.50.9');
  await expect(deviceText(blankRows(f).first(), 'name')).toHaveText('Jib RIO');
  await expect(deviceText(blankRows(f).first(), 'lan1')).toHaveText('10.20.50.9/16');
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.number, blank.name, blank.lan])).toEqual([[7, 'Jib RIO', '10.20.50.9/16']]);
  await showSetup(f);
  await expect(cell(camera, 'source')).toHaveText('Jib RIO');
  await showDevices(f);
  await blankRows(f).first().locator('[data-action="remove-blank-device"]').click();
  await expect(blankRows(f)).toHaveCount(0);
  await showSetup(f);
  await expect(cell(camera, 'source')).toHaveText('No Master RCP');
  await expect(litType(camera)).toHaveText('Master');
});

// Typing in a camera sheet cell: select it, type, Enter.
async function typeCell(f: FrameLocator, page: Page, r: Locator, column: string, text: string) {
  await cell(r, column).click({ position: { x: 6, y: 6 } });
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test('renumbering a camera asks before its RIO follows: Leave it keeps the RIO, Renumber gives it the new number, name and LAN IP', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  await setType(f, camera, 'RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  const dialog = f.getByRole('dialog', { name: /^Renumber (its|their) RIOs? too\?$/ });
  await typeCell(f, page, camera, 'number', '5');
  await expect(dialog).toContainText('Renumber its RIO too?');
  await expect(dialog.locator('.hc-rio-renumbers')).toContainText('1 → 5');
  await expect(dialog.locator('.hc-rio-renumbers')).toContainText('Cam 1 becomes Cam 5');
  await expect(dialog.locator('.hc-rio-renumbers')).toContainText('10.20.101.101 → 10.20.101.105');
  await expect(dialog).toContainText('Nothing is sent: this RIO isn’t here yet.');
  // Leave it: the camera is 5 and its RIO is still RIO 1.
  await dialog.getByRole('button', { name: 'Leave it', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(cell(camera, 'number').locator('[data-field]')).toHaveText('5');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  // The RIO is no longer numbered after the camera, so another renumber doesn't ask.
  await typeCell(f, page, camera, 'number', '1');
  await expect(dialog).toBeHidden();
  // Numbered after it again, it asks again, and Renumber moves the RIO.
  await typeCell(f, page, camera, 'number', '6');
  await expect(dialog).toContainText('Cam 1 becomes Cam 6');
  await dialog.getByRole('button', { name: 'Renumber', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(cell(camera, 'source')).toHaveText('Cam 6');
  await showDevices(f);
  await expect(deviceText(blankRows(f).first(), 'row')).toHaveText('6');
  await expect(deviceText(blankRows(f).first(), 'lan1')).toHaveText('10.20.101.106/16');
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.number, blank.name, blank.lan])).toEqual([[6, 'Cam 6', '10.20.101.106/16']]);
});

test('a Type shows before its save lands, a second edit is taken while the first is held, and a second window follows', async ({ page, request, context }) => {
  const f = await open(page, request);
  await showSetup(f);
  const first = await addCamera(f), second = await addCamera(f);
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await setType(f, first, 'RIO');
  await expect(litType(first)).toHaveText('RIO');
  await expect(cell(first, 'source')).toHaveText('Cam 1');
  // The first save is still held; the second choice lands on screen all the same.
  await setType(f, second, 'RIO');
  await expect(cell(second, 'source')).toHaveText('Cam 2');
  expect((await savedPlan(request)).blankDevices ?? []).toEqual([]);
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => blank.name)).toEqual(['Cam 1', 'Cam 2']);
  // Another window opens on the saved plan and then follows a change made here.
  const other = await context.newPage();
  await other.goto('/');
  const g = ui(other);
  await expect(g.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(blankRows(g)).toHaveCount(2);
  await setType(f, second, 'Master RCP');
  await expect(cell(second, 'source')).toHaveText('No Master RCP');
  await expect(blankRows(g)).toHaveCount(1);
  await other.close();
});

test('Type RCP then Plan an RCP gives a camera its own RCP the same way, and changing the type swaps the blank device', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  // RCP makes no RCP by itself: with none in Devices the camera waits for one, and its Device list opens to choose.
  await setType(f, camera, 'RCP');
  await expect(litType(camera)).toHaveText('RCP');
  await expect(cell(camera, 'source')).toHaveText('Choose an RCP');
  await expect(blankRows(f)).toHaveCount(0);
  await deviceList(f).getByRole('option', { name: 'Plan an RCP' }).click();
  await expect(litType(camera)).toHaveText('RCP');
  // Named and addressed by the RCP defaults: RCP %number% at 10.20.101.2%number%.
  await expect(cell(camera, 'source')).toHaveText('RCP 1');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  await expect(blankRows(f).first()).toHaveAttribute('data-device-blank', 'RCP');
  await expect(deviceText(blankRows(f).first(), 'name')).toHaveText('RCP 1');
  await expect(deviceText(blankRows(f).first(), 'lan1')).toHaveText('10.20.101.201/16');
  // RIO instead: the blank RCP made for the camera goes, and a blank RIO takes its place.
  await showSetup(f);
  await setType(f, camera, 'RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  await expect(blankRows(f).first()).toHaveAttribute('data-device-blank', 'RIO');
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.kind, blank.number, blank.name])).toEqual([['RIO', 1, 'Cam 1']]);
});

test('a camera on a RIO that is here is asked about before Master RCP takes it off', async ({ page, request }) => {
  const f = await open(page, request, { remi: true });
  await showSetup(f);
  const wide = cameraRow(setup(f), 'Wide');
  await expect(litType(wide)).toHaveText('RIO');
  // With no Master RCP chosen it asks the same, and says the camera has no controller until one is: a camera can come
  // off its device now (Dec 14, 2026, e2e/take-off-controller.spec.ts). From Dec 12 a toast refused it and asked nothing.
  await setType(f, wide, 'Master RCP');
  const dialog = f.getByRole('dialog', { name: /^Take camera .* off / });
  await expect(f.getByText('Pick a Master RCP first')).toHaveCount(0);
  await expect(dialog).toContainText('which isn’t chosen yet: the camera has no controller until it is');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(litType(wide)).toHaveText('RIO');
  await f.getByRole('combobox', { name: 'Master RCP', exact: true }).selectOption({ label: 'Master RCP' });
  await setType(f, wide, 'Master RCP');
  await expect(dialog).toContainText('Stage RIO is a RIO that is here.');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(litType(wide)).toHaveText('RIO');
  await expect(cell(wide, 'source')).toHaveText('Stage RIO');
});

test('a blank RCP, RIO or Gateway is added from the New device row, with the next number of its kind and its defaults', async ({ page, request }) => {
  const f = await open(page, request, { remi: true });
  const add = f.getByRole('combobox', { name: 'Plan a device', exact: true });
  await expect(chosen(add)).toHaveText('Plan a device…');
  await expect(add.locator('option')).toHaveText(['Plan a device…', 'RCP', 'RIO', 'Gateway']);
  await add.selectOption({ label: 'RCP' });
  // A dialog asks which camera it is for (0.5.4). The rig's one camera is on its RIO, so none is picked. The rig already
  // has two RCPs, so this is RCP 3, and its name can be typed over there.
  const dialog = f.getByRole('dialog', { name: 'Plan an RCP' });
  await expect(chosen(dialog.getByRole('combobox', { name: 'For camera' }))).toHaveText('No camera yet');
  // Hubble's wide dialog: in its normal 380px the Name and LAN IP fields were 105px, and their one-line messages
  // ("Defaults: Cam %number%", "Already Stage RIO’s LAN IP") were cut short (Dec 12, 2026).
  await expect.poll(async () => Math.round((await dialog.boundingBox())!.width)).toBe(760);
  for (const line of await dialog.locator('.hc-field-line').all()) expect(await line.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expect(dialog.locator('[data-blank-add-field="number"]')).toHaveValue('3');
  await dialog.locator('[data-blank-add-field="name"]').fill('Truck RCP');
  await dialog.locator('[data-blank-add-field="name"]').press('Enter');
  await expect(dialog).toBeHidden();
  await expect(blankRows(f)).toHaveCount(1);
  const row = blankRows(f).first();
  await expect(row).toHaveAttribute('data-device-blank', 'RCP');
  await expect(deviceText(row, 'row')).toHaveText('3');
  await expect(deviceText(blankRows(f).first(), 'name')).toHaveText('Truck RCP');
  // The picker is ready for another, and a RIO takes the next RIO number.
  await expect(chosen(add)).toHaveText('Plan a device…');
  await add.selectOption({ label: 'RIO' });
  await f.getByRole('dialog', { name: 'Plan a RIO' }).getByRole('button', { name: 'Add Cam 2', exact: true }).click();
  await expect(blankRows(f)).toHaveCount(2);
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.kind, blank.number, blank.name])).toEqual([['RCP', 3, 'Truck RCP'], ['RIO', 2, 'Cam 2']]);
  // A camera can be given the blank RCP from its Device list, under Planned.
  await showSetup(f);
  const camera = await addCamera(f);
  await cell(camera, 'source').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await deviceList(f).getByRole('option', { name: 'Truck RCP', exact: true }).click();
  await expect(cell(camera, 'source')).toHaveText('Truck RCP');
  await expect(litType(camera)).toHaveText('RCP');
});

test('the Master RCP can be one that isn’t here yet: cameras on the master wait for it, and it is the master once the real RCP takes it over', async ({ page, request }) => {
  const f = await open(page, request, { remi: true, reachAll: true });
  // The rig's first RCP is taken off the list, so it is an RCP Hubble doesn't have yet, and a blank RCP stands in for it.
  await deviceRow(f, FIRST).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, FIRST)).toHaveCount(0);
  await choose(f, 'Plan a device', 'RCP');
  const named = f.getByRole('dialog', { name: 'Plan an RCP' }).locator('[data-blank-add-field="name"]');
  await named.fill('Show Master');
  await named.press('Enter');
  await expect(deviceText(blankRows(f).first(), 'name')).toHaveText('Show Master');
  // It is offered as the master under Planned, and its row says Master.
  const picker = f.getByRole('combobox', { name: 'Master RCP', exact: true });
  await expect(picker.locator('option')).toHaveText(['Not set', 'Downstream RCP', 'Show Master']);
  await picker.selectOption({ label: 'Show Master' });
  await expect(chosen(picker)).toHaveText('Show Master');
  await expect(blankRows(f).first().locator('[data-master-mark]')).toHaveText('Master');
  const blankId = await blankRows(f).first().getAttribute('data-device-row');
  await expect.poll(async () => (await savedPlan(request)).master).toEqual({ id: blankId, autoAdd: false });
  // A camera on Master RCP waits for it, naming it.
  await showSetup(f);
  const camera = await addCamera(f), id = await camera.getAttribute('data-id');
  await setType(f, camera, 'Master RCP');
  await expect(cell(camera, 'source')).toHaveText('Show Master');
  expect(await camerasOn(request, FIRST)).toEqual([]);
  // The real RCP arrives and takes the blank one over: it is the master, and the camera has it as its Device.
  await showDevices(f);
  await typeInCell(deviceCell(blankRows(f).first(), 'base'), '10.192.1.20');
  await expect(deviceRow(f, FIRST)).toHaveCount(1);
  await expect(deviceText(deviceRow(f, FIRST), 'name')).toHaveText('Show Master');
  await expect(chosen(picker)).toHaveText('Show Master');
  await expect(deviceRow(f, FIRST).locator('[data-master-mark]')).toHaveText('Master');
  await expect.poll(async () => (await savedPlan(request)).master).toEqual({ id: FIRST, autoAdd: false });
  // A key set up on the blank RCP still finds it.
  await expect.poll(async () => (await savedPlan(request)).aliases).toEqual({ [blankId!]: FIRST });
  await showSetup(f);
  const moved = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await expect(cell(moved, 'source')).toHaveText('Show Master');
  await expect(cell(moved, 'source').locator('button.hc-controller-open')).toHaveCount(1);
});

const matrix = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
async function showMatrix(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list');
  await expect(matrix(f).locator('table[role="grid"]')).toBeVisible();
}
async function addBlank(f: FrameLocator, page: Page, kind: 'RCP' | 'RIO' | 'Gateway', name: string) {
  await choose(f, 'Plan a device', kind);
  // Plan a device asks which camera it is for (0.5.4); these are added with none and named in the dialog.
  const dialog = f.getByRole('dialog', { name: /^Plan an? (RCP|RIO|Gateway)$/ });
  await dialog.getByRole('combobox', { name: 'For camera', exact: true }).selectOption({ label: 'No camera yet' });
  await dialog.locator('[data-blank-add-field="name"]').fill(name);
  await dialog.locator('[data-blank-add-field="name"]').press('Enter');
  void page;
  const row = blankRows(f).filter({ has: f.locator('.hc-device-name', { hasText: new RegExp('^' + name + '$') }) });
  await expect(row).toHaveCount(1);
  return (await row.getAttribute('data-device-row'))!;
}
async function arrive(f: FrameLocator, blankId: string, address: string) {
  await typeInCell(deviceCell(deviceRow(f, blankId), 'base'), address);
}

// Asked Dec 14, 2026: "it sent all of the things that even had RIOs planned directly to the master RCP. That should not
// be the case. If you have RIOs planned on cameras and you turn that on, it shouldn't reconfigure that. It should set up
// the REMI as the master RCP so that it adds it to the master RCP automatically on connection."
test('turning Auto add on leaves a camera on its planned RIO and sets the master ahead for it', async ({ page, request }) => {
  const f = await open(page, request, { remi: true, reachAll: true });
  await showDevices(f);
  await addBlank(f, page, 'RCP', 'Show Master');
  await choose(f, 'Master RCP', 'Show Master');
  // Two cameras planned on RIOs of their own, and one with no controller, while Auto add is off.
  await showSetup(f);
  const planned = [await addCamera(f), await addCamera(f)], loose = await addCamera(f);
  const rios: string[] = [];
  for (const camera of planned) {
    await setType(f, camera, 'RIO');
    await expect(cell(camera, 'source')).not.toHaveText('');
    rios.push((await cell(camera, 'source').innerText()).trim());
    expect(rios.at(-1)).not.toBe('Show Master');
  }
  await f.getByRole('switch', { name: 'Auto add' }).check();
  // Each keeps its RIO, with the master set ahead in its Master RCP column, for when the devices connect.
  for (const [index, camera] of planned.entries()) {
    await expect(cell(camera, 'source')).toHaveText(rios[index]!);
    await expect(cell(camera, 'sourceType')).toHaveText('RIO');
    await expect(cell(camera, 'remiMaster')).toHaveText('Show Master');
  }
  // The camera with no controller is what Auto add gives the master as its Device.
  await expect(cell(loose, 'source')).toHaveText('Show Master');
  // It is the same after a reload.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await showSetup(f);
  for (const [index, camera] of planned.entries()) { await expect(cell(camera, 'source')).toHaveText(rios[index]!); await expect(cell(camera, 'remiMaster')).toHaveText('Show Master'); }
});

test('a whole show is set ahead: a camera on a blank RIO, through a blank master, to a second blank RCP, and it all lands when they arrive', async ({ page, request }) => {
  const f = await open(page, request, { remi: true, reachAll: true });
  // The rig's three controllers are taken off the list, so nothing is here yet.
  for (const serial of [RIO, FIRST, 'CY-RCP-1-30']) { await deviceRow(f, serial).locator('[data-action="remove-device"]').click(); await expect(deviceRow(f, serial)).toHaveCount(0); }
  // Removing the RIO keeps its camera, Wide, with no Device (0.6.12). It is deleted from Hubble too with the bin on its
  // row, which asks nothing since Wide is on no device in the list, so the show starts with nothing.
  await showSetup(f);
  await cameraRow(setup(f), 'Wide').locator('[data-action="delete-camera-row"]').click();
  await expect(f.locator('[data-hubble-toasts]')).toContainText('Camera 1 deleted from Hubble. Nothing on the devices changed');
  await expect(setup(f).locator('tbody tr[data-id]')).toHaveCount(0);
  await showDevices(f);
  const master = await addBlank(f, page, 'RCP', 'Show Master'), truck = await addBlank(f, page, 'RCP', 'Truck RCP');
  await choose(f, 'Master RCP', 'Show Master');
  await f.getByRole('switch', { name: 'Auto add' }).check();
  await showSetup(f);
  const camera = await addCamera(f), id = (await camera.getAttribute('data-id'))!;
  // With Auto add on, a new camera starts on the master. It gets a RIO of its own.
  await expect(cell(camera, 'source')).toHaveText('Show Master');
  await setType(f, camera, 'RIO');
  // Its Device cell reads the planned RIO's name.
  await expect(cell(camera, 'source')).not.toHaveText('Show Master');
  const rioName = (await cell(camera, 'source').innerText()).trim();
  const name = await cell(camera, 'name').locator('[data-field]').innerText();
  // The sheet's REMI lane has the camera, waiting on its RIO, and a column for each RCP that isn't here yet.
  await showMatrix(f);
  const row = matrix(f).locator('tbody tr[data-id="' + id + '"]');
  await expect(row).toHaveCount(1);
  await expect(cell(row, 'source')).toHaveText(rioName);
  // The project's master has no column of its own (Dec 14, 2026): the Master RCP column says it.
  await expect(matrix(f).locator('th[data-field-header="remi:' + master + '"]')).toHaveCount(0);
  await expect(matrix(f).locator('th[data-field-header="remi:' + truck + '"]')).toHaveText('Truck RCP');
  // Auto add set it to go through the master, ahead of time.
  await expect(cell(row, 'remiMaster')).toHaveText('Show Master');
  // Nothing of it is on an RCP yet, so it is Not sent, in yellow ("the ones that aren't on the gateway aren't yellow").
  await expect(cell(row, 'remiMaster')).toHaveClass(/hc-changed/);
  await expect(cell(row, 'remi:' + truck)).not.toHaveClass(/hc-changed/);
  // A circle on the second RCP is kept for when it arrives.
  const circle = cell(row, 'remi:' + truck).locator('[role="checkbox"]');
  await expect(circle).toHaveAttribute('aria-checked', 'false');
  await circle.click();
  await expect(circle).toHaveAttribute('aria-checked', 'true');
  await expect(cell(row, 'remi:' + truck)).toHaveClass(/hc-changed/);
  await expect(cell(row, 'sync')).toHaveText('Waiting');
  // Nothing is staged and nothing has reached a controller.
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  expect(await camerasOn(request, FIRST)).toEqual([]);
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await showMatrix(f);
  await expect(cell(row, 'remiMaster')).toHaveText('Show Master');
  await expect(cell(row, 'remi:' + truck).locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'true');

  // The three real controllers arrive, each typed into its blank row.
  await showDevices(f);
  await arrive(f, (await blankRows(f).filter({ has: page.frameLocator('iframe').locator('.hc-device-name', { hasText: new RegExp('^' + rioName + '$') }) }).first().getAttribute('data-device-row'))!, RIO_IP);
  await f.getByRole('dialog', { name: /^This RIO already has/ }).getByRole('button', { name: 'Clear them', exact: true }).click();
  await expect(deviceRow(f, RIO)).toHaveCount(1);
  await arrive(f, master, '10.192.1.20');
  await expect(deviceRow(f, FIRST)).toHaveCount(1);
  await arrive(f, truck, '10.192.1.30');
  await expect(deviceRow(f, 'CY-RCP-1-30')).toHaveCount(1);
  await expect(blankRows(f)).toHaveCount(0);
  await expect(chosen(f.getByRole('combobox', { name: 'Master RCP', exact: true }))).toHaveText('Show Master');
  // What was set ahead is now ordinary REMI on real controllers, waiting to be sent.
  await showMatrix(f);
  await expect(cell(row, 'source')).toHaveText(rioName);
  await expect(cell(row, 'remiMaster')).toHaveText('Show Master');
  await expect(cell(row, 'remiMaster')).toHaveClass(/hc-changed/);
  await expect(cell(row, 'remi:' + FIRST)).toHaveCount(0);
  await expect(cell(row, 'remi:CY-RCP-1-30').locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'true');
  await showSetup(f);
  const real = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await cell(real, 'model').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: /Venice-IP/ }).first().click();
  await sendAll(f);
  const sent = await cell(real, 'name').locator('[data-field]').innerText();
  await expect.poll(() => camerasOn(request, RIO)).toEqual([sent]);
  await expect.poll(() => camerasOn(request, FIRST)).toEqual([sent]);
  await expect.poll(() => camerasOn(request, 'CY-RCP-1-30')).toEqual([sent]);
  // Sent, it is on the master, and no longer yellow.
  await expect(cell(real, 'remiMaster')).not.toHaveClass(/hc-changed/);
  expect(name).toBeTruthy();
});

test('the Type drop-down is Hubble’s to the keyboard, and emptying its cell makes the camera Not set', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  // Selecting the cell leaves it alone: no list opens and nothing is chosen.
  await sourceType(camera).click({ position: { x: 2, y: 2 } });
  await expect(litType(camera)).toHaveText('Not set');
  await expect(typeList(f)).toHaveCount(0);
  // To the keyboard it is Hubble's list: Enter opens it.
  await setup(f).locator('table[role="grid"]').press('Enter');
  await expect(typeList(f)).toBeVisible();
  // The list says what it is to a screen reader, and which choice the camera has.
  await expect(typeList(f).getByRole('option', { selected: true })).toHaveText('Not set');
  // Each Down highlights the next choice from the top, Up the one before, and Enter takes the highlighted one.
  const highlighted = typeList(f).locator('[role="option"][data-highlighted="true"]');
  await page.keyboard.press('ArrowDown');
  await expect(highlighted).toHaveText('RIO');
  await page.keyboard.press('ArrowDown');
  await expect(highlighted).toHaveText('RCP');
  await page.keyboard.press('ArrowUp');
  await expect(highlighted).toHaveText('RIO');
  await page.keyboard.press('Enter');
  await expect(typeList(f)).toHaveCount(0);
  await expect(litType(camera)).toHaveText('RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  await expect(blankRows(f)).toHaveCount(1);
  // Emptying the cell is Not set: the camera has no device, and the planned RIO made for it goes.
  await sourceType(camera).click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('Delete');
  await expect(litType(camera)).toHaveText('Not set');
  await expect(cell(camera, 'source')).toHaveText('Not set');
  await expect(blankRows(f)).toHaveCount(0);
  if (process.env.CYANVIEW_SHOTS) {
    await setType(f, camera, 'RIO');
    const second = await addCamera(f);
    await planRcp(f, second);
    const third = await addCamera(f);
    await setType(f, third, 'Master RCP');
    await addCamera(f);
    await sourceType(second).click({ position: { x: 2, y: 2 } });
    await page.mouse.move(700, 700);
    await page.screenshot({ path: process.env.CYANVIEW_SHOTS + '/7-source-type-switch.png', clip: { x: 0, y: 110, width: 1600, height: 330 } });
  }
});

test('Type RIO adds a device that isn’t here yet, and Plan a device asks which camera it is for, with no mode to turn on', async ({ page, request }) => {
  // Asked for Dec 4, 2026: tying a RIO to a camera shouldn't need Prep mode on. Until 0.6.7 it did, and 0.9.0 took the mode away.
  const f = await open(page, request);
  await expect(f.getByRole('switch', { name: 'Prep mode' })).toHaveCount(0);
  await showSetup(f);
  const camera = await addCamera(f);
  await setType(f, camera, 'RIO');
  await expect(litType(camera)).toHaveText('RIO');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  // The list on the New device row works, and the row doesn't point to Prep mode.
  const add = f.getByRole('combobox', { name: 'Plan a device', exact: true });
  await expect(add).toBeEnabled();
  await expect(f.locator('[data-role="device-add-note"]')).toContainText('Plan a device adds one to set up ahead.');
  await expect(f.locator('[data-role="device-add-note"]')).not.toContainText('Prep mode');
  await choose(f, 'Plan a device', 'RCP');
  await expect(f.getByRole('dialog', { name: 'Plan an RCP' })).toBeVisible();
  await expect(f.getByRole('dialog', { name: 'Plan an RCP' }).getByRole('combobox', { name: 'For camera', exact: true })).toBeVisible();
  await f.getByRole('dialog', { name: 'Plan an RCP' }).getByRole('button', { name: 'Cancel' }).click();
  expect((await savedPlan(request)).blankDevices ?? []).toHaveLength(1);
  await expect(f.locator('[data-role="setup-band"]')).toHaveCount(0);
});

test('a Type is copied and pasted onto other cameras', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const first = await addCamera(f), second = await addCamera(f), third = await addCamera(f), fourth = await addCamera(f);
  const grid = setup(f).locator('table[role="grid"]');
  // The near end of the cell, clear of the fill handles under the cell above.
  const pickCell = (r: Locator, extend = false) => sourceType(r).click({ position: { x: 4, y: 10 }, ...(extend ? { modifiers: ['Shift' as const] } : {}) });
  await planRcp(f, first);
  await expect(litType(first)).toHaveText('RCP');
  await expect(cell(first, 'source')).toHaveText('RCP 1');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  // Copy the cell, select the next two cameras' cells, paste.
  await pickCell(first);
  await grid.press('Meta+c');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('RCP');
  await pickCell(second);
  await pickCell(third, true);
  await grid.press('Meta+v');
  await expect(litType(second)).toHaveText('RCP');
  await expect(litType(third)).toHaveText('RCP');
  await expect(litType(fourth)).toHaveText('Not set');
  // RCP makes no RCP by itself: each waits for its RCP to be chosen in Device, and with two cells changed no list opens.
  await expect(cell(second, 'source')).toHaveText('Choose an RCP');
  await expect(cell(third, 'source')).toHaveText('Choose an RCP');
  await expect(deviceList(f)).toHaveCount(0);
  // Text from anywhere pastes too: the words in the list, in any case.
  await pickCell(fourth);
  await page.evaluate(() => navigator.clipboard.writeText('master'));
  await grid.press('Meta+v');
  await expect(litType(fourth)).toHaveText('Master');
  await grid.press('Meta+c');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Master');
  await page.evaluate(() => navigator.clipboard.writeText('RIO\nRIO'));
  await pickCell(third);
  await grid.press('Meta+v');
  await expect(litType(third)).toHaveText('RIO');
  await expect(litType(fourth)).toHaveText('RIO');
  // The first camera's planned RCP, and a planned RIO each for the third and fourth. The second still waits for its RCP.
  await expect(cell(second, 'source')).toHaveText('Choose an RCP');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(3);
});

test('a Type is filled down with the copy handle', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const first = await addCamera(f), second = await addCamera(f), third = await addCamera(f);
  await setType(f, first, 'RIO');
  await sourceType(first).click({ position: { x: 4, y: 10 } });
  const handle = f.locator('.hubble-spreadsheet-fill-handle[data-fill-mode="copy"]:visible');
  await expect(handle).toBeVisible();
  const from = (await handle.boundingBox())!, to = (await sourceType(third).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(litType(second)).toHaveText('RIO');
  await expect(litType(third)).toHaveText('RIO');
  await expect(cell(third, 'source')).toHaveText('Cam 3');
});
