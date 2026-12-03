import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';

// Presetting a show before the equipment is there. Source type on Camera Configuration gives a camera a RIO or RCP
// numbered after it: a blank device on the Devices sheet that reads Not here yet, named and addressed from Defaults. When the real RIO
// arrives it takes the blank one over, by its IP typed on the row or from Discover's list, and gets the name, number,
// LAN IP and camera that were waiting. Everything is done with real clicks and keys on the preview's simulated
// controllers, and what reaches them is read back.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const sourceType = (r: Locator) => cell(r, 'sourceType');
const deviceRow = (f: FrameLocator, id: string) => f.locator('tr[data-device-row="' + id + '"]');
const blankRows = (f: FrameLocator) => f.locator('tr[data-device-blank]');
const deviceCell = (row: Locator, field: string) => row.locator('[data-device-cell$=":' + field + '"]');
const panel = (f: FrameLocator) => f.locator('[data-role="pending-sends"]');
const RIO = 'CY-RIO-1-10', RIO_IP = '10.192.1.10', FIRST = 'CY-RCP-1-20';
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> } };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const controller = async (request: APIRequestContext, serial: string) => (await fleet(request)).find(device => device.config.Product.Serial === serial)!;
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await controller(request, serial)).config.Camera).map(camera => camera.Name).sort();
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  const { prep, ...reset } = data;
  void prep;
  await request.post('/__reset', { data: { sample: false, defaults: true, ...reset } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  // Devices that aren't here yet are only made in Prep mode, which starts off each time the page opens.
  if (data.prep !== false) await prepMode(f, true);
  return f;
}
async function prepMode(f: FrameLocator, on: boolean) {
  await f.locator('[data-action="setup-mode"][data-mode="' + (on ? 'on' : 'off') + '"]').click();
  await expect(f.locator('[data-action="setup-mode"][data-mode="on"]')).toHaveAttribute('aria-pressed', String(on));
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
const showDevices = (f: FrameLocator) => f.locator('[data-tab="devices"]').click();
async function addCamera(f: FrameLocator) {
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await setup(f).locator('[data-count-step="1"]').click();
  await expect(rows).toHaveCount(before + 1);
  return setup(f).locator('tbody tr[data-id="' + await rows.last().getAttribute('data-id') + '"]');
}
// Source type is a switch with three sides: Master, RCP and RIO.
const litType = (r: Locator) => sourceType(r).locator('button[aria-pressed="true"]');
async function setType(f: FrameLocator, r: Locator, type: 'Master RCP' | 'RIO' | 'RCP') {
  await sourceType(r).getByRole('button', { name: type === 'Master RCP' ? 'Master' : type, exact: true }).click();
}
async function sendAll(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) .hc-toolbar [data-action="toggle-pending-sends"]').click();
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
}

test('Source type RIO gives a camera a blank RIO named and addressed from Defaults, and Master takes it away again', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  await expect(cell(camera, 'source')).toHaveText('Choose source');
  // The switch has three sides, and none is lit on a new camera.
  await expect(sourceType(camera).getByRole('button')).toHaveText(['Master', 'RCP', 'RIO']);
  await expect(litType(camera)).toHaveCount(0);
  await sourceType(camera).getByRole('button', { name: 'RIO', exact: true }).click();
  // The camera is camera 1, so its RIO is RIO 1, with the name and LAN IP the RIO defaults make from that number.
  await expect(litType(camera)).toHaveText('RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  // It isn't here yet, so it has no page to open.
  await expect(cell(camera, 'source').locator('button.hc-controller-open')).toHaveCount(0);
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  const row = blankRows(f).first();
  await expect(deviceCell(row, 'name')).toHaveValue('Cam 1');
  await expect(deviceCell(row, 'row')).toHaveValue('1');
  await expect(row.locator('[data-device-column="type"]')).toHaveText('RIO');
  await expect(row.locator('[data-device-column="status"]')).toHaveText('Not here yet');
  await expect(row.locator('[data-device-column="serial"]')).toHaveText('—');
  await expect(deviceCell(row, 'base')).toHaveAttribute('placeholder', 'Type its IP');
  await expect(deviceCell(row, 'lan1')).toHaveValue('10.20.101.101/16');
  await expect(row.locator('[data-device-column="cameras"]')).toHaveText(/^1 · /);
  await expect(f.locator('[data-role="device-summary"]')).toHaveText('1 device · 0 online · 1 not here yet');
  await expect(f.locator('[data-role="device-count"]')).toHaveText('1');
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
  await expect(cell(again, 'source')).toHaveText('Master RCP · not set');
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
  const base = deviceCell(blankRows(f).first(), 'base');
  await base.fill(RIO_IP);
  await base.press('Enter');
  // The row is now the real RIO: its serial, Online, and its base address as the link it always is.
  const row = deviceRow(f, RIO);
  await expect(row).toHaveCount(1);
  await expect(blankRows(f)).toHaveCount(0);
  await expect(deviceCell(row, 'name')).toHaveValue('Cam 1');
  await expect(deviceCell(row, 'row')).toHaveValue('1');
  await expect(row.locator('[data-device-column="serial"]')).toHaveText(RIO);
  await expect(row.locator('[data-device-column="base"]')).toHaveText(RIO_IP);
  // The LAN IP from the blank row is an address change that waits, like any typed one.
  await expect(deviceCell(row, 'lan1')).toHaveValue('10.20.101.101/16');
  await expect(f.locator('[data-role="toast"]')).toContainText(RIO + ' is now Cam 1.');
  await expect(f.locator('[data-role="device-summary"]')).toContainText('1 device');
  await expect(f.locator('[data-role="device-summary"]')).not.toContainText('not here yet');
  // The camera has the real RIO as its Source, with its page link, and nothing was sent yet.
  await showSetup(f);
  const moved = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await expect(cell(moved, 'source')).toHaveText('Cam 1');
  await expect(cell(moved, 'source').locator('button.hc-controller-open')).toHaveAccessibleName('Open Cam 1 at ' + RIO_IP + ' in Safari');
  await expect(litType(moved)).toHaveText('RIO');
  expect(await camerasOn(request, RIO)).toEqual([]);
  await expect.poll(async () => (await savedPlan(request)).blankDevices).toEqual([]);
  // Send puts the camera and the address on the RIO.
  const name = await cell(moved, 'name').locator('input').inputValue();
  await cell(moved, 'model').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: /Venice-IP/ }).first().click();
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([await cell(moved, 'name').locator('input').inputValue()]);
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
  const blankName = await deviceCell(blankRows(f).first(), 'name').inputValue();
  const type = async (text: string) => { const box = deviceCell(blankRows(f).first(), 'base'); await box.fill(text); await box.press('Enter'); };
  await type('not an address');
  await expect(f.locator('[data-role="toast"]')).toContainText('not an address is not a valid IP address');
  await type(RIO_IP);
  await expect(f.locator('[data-role="toast"]')).toContainText(RIO_IP + ' is already in the list as Stage RIO.');
  // An RCP that isn't on the list yet answers at its address, and is refused because the row is a RIO.
  await deviceRow(f, FIRST).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, FIRST)).toHaveCount(0);
  await type('10.192.1.20');
  await expect(f.locator('[data-role="toast"]')).toContainText('10.192.1.20 is an RCP, and ' + blankName + ' is a RIO. Nothing was changed.');
  await expect(deviceRow(f, FIRST)).toHaveCount(0);
  await expect(blankRows(f)).toHaveCount(1);
  await expect(deviceCell(blankRows(f).first(), 'base')).toHaveValue('');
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
  const blankName = await deviceCell(blankRows(f).first(), 'name').inputValue();
  const type = async () => { const box = deviceCell(blankRows(f).first(), 'base'); await box.fill(RIO_IP); await box.press('Enter'); };
  const dialog = f.getByRole('dialog', { name: 'Cameras already on this RIO' });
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
  await expect(deviceCell(deviceRow(f, RIO), 'name')).toHaveValue(blankName);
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
  const blankName = await deviceCell(blankRows(f).first(), 'name').inputValue();
  const box = deviceCell(blankRows(f).first(), 'base');
  await box.fill(RIO_IP);
  await box.press('Enter');
  const dialog = f.getByRole('dialog', { name: 'Cameras already on this RIO' });
  await dialog.getByRole('button', { name: 'Clear them', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect(deviceCell(deviceRow(f, RIO), 'name')).toHaveValue(blankName);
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
  await f.getByRole('button', { name: 'Network range', exact: true }).click();
  await f.getByRole('listbox', { name: 'Network range' }).getByRole('option', { name: '10.192.0.0/16', exact: true }).click();
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  const found = f.locator('tr.hc-device-found[data-device-found="' + RIO + '"]');
  await expect(found).toHaveCount(1);
  // Add is still there, and Use as offers each blank RIO with its camera. Nothing is picked for you.
  await expect(found.getByRole('button', { name: 'Add ' + RIO, exact: true })).toBeVisible();
  const useAs = found.getByRole('button', { name: 'Use ' + RIO + ' as', exact: true });
  await expect(useAs).toHaveText('Use as…');
  await useAs.click();
  const list = f.getByRole('listbox', { name: 'Use ' + RIO + ' as' });
  await expect(list.getByRole('option')).toHaveText(['Use as…', 'Cam 1 · 1 camera', 'Cam 2 · 1 camera']);
  await list.getByRole('option', { name: 'Cam 2 · 1 camera', exact: true }).click();
  await expect(deviceRow(f, RIO)).toHaveCount(1);
  await expect(deviceCell(deviceRow(f, RIO), 'name')).toHaveValue('Cam 2');
  await expect(deviceCell(deviceRow(f, RIO), 'row')).toHaveValue('2');
  await expect(deviceCell(deviceRow(f, RIO), 'lan1')).toHaveValue('10.20.101.102/16');
  // The other blank RIO still waits.
  await expect(blankRows(f)).toHaveCount(1);
  await expect(deviceCell(blankRows(f).first(), 'name')).toHaveValue('Cam 1');
  await showSetup(f);
  await expect(cell(second, 'source')).toHaveText('Cam 2');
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
  await deviceCell(row, 'row').fill('7');
  await deviceCell(row, 'row').press('Enter');
  await expect(deviceCell(blankRows(f).first(), 'name')).toHaveValue('Cam 7');
  await expect(deviceCell(blankRows(f).first(), 'lan1')).toHaveValue('10.20.101.107/16');
  // A typed name and address stay as typed.
  await deviceCell(blankRows(f).first(), 'name').fill('Jib RIO');
  await deviceCell(blankRows(f).first(), 'name').press('Enter');
  await deviceCell(blankRows(f).first(), 'lan1').fill('10.20.50.9');
  await deviceCell(blankRows(f).first(), 'lan1').press('Enter');
  await expect(deviceCell(blankRows(f).first(), 'name')).toHaveValue('Jib RIO');
  await expect(deviceCell(blankRows(f).first(), 'lan1')).toHaveValue('10.20.50.9/16');
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.number, blank.name, blank.lan])).toEqual([[7, 'Jib RIO', '10.20.50.9/16']]);
  await showSetup(f);
  await expect(cell(camera, 'source')).toHaveText('Jib RIO');
  await showDevices(f);
  await blankRows(f).first().locator('[data-action="remove-blank-device"]').click();
  await expect(blankRows(f)).toHaveCount(0);
  await showSetup(f);
  await expect(cell(camera, 'source')).toHaveText('Master RCP · not set');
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
  const dialog = f.getByRole('dialog', { name: 'Renumber the RIO too' });
  await typeCell(f, page, camera, 'number', '5');
  await expect(dialog).toContainText('Renumber its RIO too?');
  await expect(dialog.locator('.hc-rio-renumbers')).toContainText('1 → 5');
  await expect(dialog.locator('.hc-rio-renumbers')).toContainText('Cam 1 becomes Cam 5');
  await expect(dialog.locator('.hc-rio-renumbers')).toContainText('10.20.101.101 → 10.20.101.105');
  await expect(dialog).toContainText('Nothing is sent: this RIO isn’t here yet.');
  // Leave it: the camera is 5 and its RIO is still RIO 1.
  await dialog.getByRole('button', { name: 'Leave it', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(cell(camera, 'number').locator('input')).toHaveValue('5');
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
  await expect(deviceCell(blankRows(f).first(), 'row')).toHaveValue('6');
  await expect(deviceCell(blankRows(f).first(), 'lan1')).toHaveValue('10.20.101.106/16');
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.number, blank.name, blank.lan])).toEqual([[6, 'Cam 6', '10.20.101.106/16']]);
});

test('a Source type shows before its save lands, a second edit is taken while the first is held, and a second window follows', async ({ page, request, context }) => {
  const f = await open(page, request);
  await showSetup(f);
  const first = await addCamera(f), second = await addCamera(f);
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await setType(f, first, 'RIO');
  await expect(litType(first)).toHaveText('RIO');
  await expect(cell(first, 'source')).toHaveText('Cam 1');
  // The first save is still held; the second tick lands on screen all the same.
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
  await expect(cell(second, 'source')).toHaveText('Master RCP · not set');
  await expect(blankRows(g)).toHaveCount(1);
  await other.close();
});

test('Source type RCP gives a camera its own RCP the same way, and changing the type swaps the blank device', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  await setType(f, camera, 'RCP');
  await expect(litType(camera)).toHaveText('RCP');
  // Named and addressed by the RCP defaults: RCP %number% at 10.20.101.2%number%.
  await expect(cell(camera, 'source')).toHaveText('RCP 1');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  await expect(blankRows(f).first()).toHaveAttribute('data-device-blank', 'RCP');
  await expect(deviceCell(blankRows(f).first(), 'name')).toHaveValue('RCP 1');
  await expect(deviceCell(blankRows(f).first(), 'lan1')).toHaveValue('10.20.101.201/16');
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
  const wide = setup(f).locator('tbody tr[data-id]:has(input[data-field="name"][value="Wide"])');
  await expect(litType(wide)).toHaveText('RIO');
  await setType(f, wide, 'Master RCP');
  const dialog = f.getByRole('dialog', { name: 'Take the camera off its RIO' });
  await expect(dialog).toContainText('Stage RIO is a RIO that is here.');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(litType(wide)).toHaveText('RIO');
  await expect(cell(wide, 'source')).toHaveText('Stage RIO');
});

test('a blank RCP, RIO or Gateway is added from the New device row, with the next number of its kind and its defaults', async ({ page, request }) => {
  const f = await open(page, request, { remi: true });
  const add = f.getByRole('button', { name: 'Add a device that isn’t here yet', exact: true });
  await expect(add).toHaveText('Not here yet…');
  await add.click();
  const list = f.getByRole('listbox', { name: 'Add a device that isn’t here yet' });
  await expect(list.getByRole('option')).toHaveText(['Not here yet…', 'RCP', 'RIO', 'Gateway']);
  await list.getByRole('option', { name: 'RCP', exact: true }).click();
  // A dialog asks which camera it is for (0.5.3). The rig's one camera is on its RIO, so none is picked. The rig already
  // has two RCPs, so this is RCP 3, and its name can be typed over there.
  const dialog = f.getByRole('dialog', { name: 'Add an RCP that isn’t here yet' });
  await expect(dialog.getByRole('button', { name: 'For camera' })).toHaveText('No camera yet');
  await expect(dialog.locator('[data-blank-add-field="number"]')).toHaveValue('3');
  await dialog.locator('[data-blank-add-field="name"]').fill('Truck RCP');
  await dialog.locator('[data-blank-add-field="name"]').press('Enter');
  await expect(dialog).toBeHidden();
  await expect(blankRows(f)).toHaveCount(1);
  const row = blankRows(f).first();
  await expect(row).toHaveAttribute('data-device-blank', 'RCP');
  await expect(deviceCell(row, 'row')).toHaveValue('3');
  await expect(deviceCell(blankRows(f).first(), 'name')).toHaveValue('Truck RCP');
  // The picker is ready for another, and a RIO takes the next RIO number.
  await expect(add).toHaveText('Not here yet…');
  await add.click();
  await list.getByRole('option', { name: 'RIO', exact: true }).click();
  await f.getByRole('dialog', { name: 'Add a RIO that isn’t here yet' }).getByRole('button', { name: 'Add Cam 2', exact: true }).click();
  await expect(blankRows(f)).toHaveCount(2);
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.map((blank: any) => [blank.kind, blank.number, blank.name])).toEqual([['RCP', 3, 'Truck RCP'], ['RIO', 2, 'Cam 2']]);
  // A camera can be given the blank RCP from its Source list, under Not here yet.
  await showSetup(f);
  const camera = await addCamera(f);
  await cell(camera, 'source').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: 'Truck RCP', exact: true }).click();
  await expect(cell(camera, 'source')).toHaveText('Truck RCP');
  await expect(litType(camera)).toHaveText('RCP');
});

test('the Master RCP can be one that isn’t here yet: cameras on the master wait for it, and it is the master once the real RCP takes it over', async ({ page, request }) => {
  const f = await open(page, request, { remi: true, reachAll: true });
  // The rig's first RCP is taken off the list, so it is an RCP Hubble doesn't have yet, and a blank RCP stands in for it.
  await deviceRow(f, FIRST).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, FIRST)).toHaveCount(0);
  await f.getByRole('button', { name: 'Add a device that isn’t here yet', exact: true }).click();
  await f.getByRole('listbox', { name: 'Add a device that isn’t here yet' }).getByRole('option', { name: 'RCP', exact: true }).click();
  const named = f.getByRole('dialog', { name: 'Add an RCP that isn’t here yet' }).locator('[data-blank-add-field="name"]');
  await named.fill('Show Master');
  await named.press('Enter');
  await expect(deviceCell(blankRows(f).first(), 'name')).toHaveValue('Show Master');
  // It is offered as the master under Not here yet, and its row says Master.
  const picker = f.getByRole('button', { name: 'Master RCP', exact: true });
  await picker.click();
  await expect(f.getByRole('listbox', { name: 'Master RCP' }).getByRole('option')).toHaveText(['Not set', 'Downstream RCP', 'Show Master']);
  await f.getByRole('listbox', { name: 'Master RCP' }).getByRole('option', { name: 'Show Master', exact: true }).click();
  await expect(picker).toHaveText('Show Master');
  await expect(blankRows(f).first().locator('[data-master-mark]')).toHaveText('Master');
  const blankId = await blankRows(f).first().getAttribute('data-device-row');
  await expect.poll(async () => (await savedPlan(request)).master).toEqual({ id: blankId, autoAdd: false });
  // A camera on Master RCP waits for it, naming it.
  await showSetup(f);
  const camera = await addCamera(f), id = await camera.getAttribute('data-id');
  await setType(f, camera, 'Master RCP');
  await expect(cell(camera, 'source')).toHaveText('Master RCP · Show Master');
  expect(await camerasOn(request, FIRST)).toEqual([]);
  // The real RCP arrives and takes the blank one over: it is the master, and the camera has it as its Source.
  await showDevices(f);
  const base = deviceCell(blankRows(f).first(), 'base');
  await base.fill('10.192.1.20');
  await base.press('Enter');
  await expect(deviceRow(f, FIRST)).toHaveCount(1);
  await expect(deviceCell(deviceRow(f, FIRST), 'name')).toHaveValue('Show Master');
  await expect(picker).toHaveText('Show Master');
  await expect(deviceRow(f, FIRST).locator('[data-master-mark]')).toHaveText('Master');
  await expect.poll(async () => (await savedPlan(request)).master).toEqual({ id: FIRST, autoAdd: false });
  // A key set up on the blank RCP still finds it.
  await expect.poll(async () => (await savedPlan(request)).aliases).toEqual({ [blankId!]: FIRST });
  await showSetup(f);
  const moved = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await expect(cell(moved, 'source')).toHaveText('Master RCP · Show Master');
  await expect(cell(moved, 'source').locator('button.hc-controller-open')).toHaveCount(1);
});

const matrix = (f: FrameLocator) => f.locator('[data-controller="__all-cameras__"]');
async function showMatrix(f: FrameLocator) {
  await f.locator('[data-tab="assignment"]').click();
  await f.locator('.hc-panel:not([hidden]) [data-remi-view="matrix"]').click();
  await expect(matrix(f).locator('table[role="grid"]')).toBeVisible();
}
async function addBlank(f: FrameLocator, page: Page, kind: 'RCP' | 'RIO' | 'Gateway', name: string) {
  await f.getByRole('button', { name: 'Add a device that isn’t here yet', exact: true }).click();
  await f.getByRole('listbox', { name: 'Add a device that isn’t here yet' }).getByRole('option', { name: kind, exact: true }).click();
  // Not here yet asks which camera it is for (0.5.3); these are added with none and named in the dialog.
  const dialog = f.getByRole('dialog', { name: /that isn’t here yet$/ });
  await dialog.getByRole('button', { name: 'For camera', exact: true }).click();
  await f.getByRole('listbox', { name: 'For camera' }).getByRole('option', { name: 'No camera yet' }).click();
  await dialog.locator('[data-blank-add-field="name"]').fill(name);
  await dialog.locator('[data-blank-add-field="name"]').press('Enter');
  void page;
  const row = f.locator('tr[data-device-blank]:has(input.hc-device-name[value="' + name + '"])');
  await expect(row).toHaveCount(1);
  return (await row.getAttribute('data-device-row'))!;
}
async function arrive(f: FrameLocator, blankId: string, address: string) {
  const box = deviceCell(deviceRow(f, blankId), 'base');
  await box.fill(address);
  await box.press('Enter');
}

test('a whole show is set ahead: a camera on a blank RIO, through a blank master, to a second blank RCP, and it all lands when they arrive', async ({ page, request }) => {
  const f = await open(page, request, { remi: true, reachAll: true });
  // The rig's three controllers are taken off the list, so nothing is here yet.
  for (const serial of [RIO, FIRST, 'CY-RCP-1-30']) { await deviceRow(f, serial).locator('[data-action="remove-device"]').click(); await expect(deviceRow(f, serial)).toHaveCount(0); }
  const master = await addBlank(f, page, 'RCP', 'Show Master'), truck = await addBlank(f, page, 'RCP', 'Truck RCP');
  await f.getByRole('button', { name: 'Master RCP', exact: true }).click();
  await f.getByRole('listbox', { name: 'Master RCP' }).getByRole('option', { name: 'Show Master', exact: true }).click();
  await f.getByRole('checkbox', { name: 'Auto add cameras to master' }).check();
  await showSetup(f);
  const camera = await addCamera(f), id = (await camera.getAttribute('data-id'))!;
  // With Auto add on, a new camera starts on the master. It gets a RIO of its own.
  await expect(cell(camera, 'source')).toHaveText('Master RCP · Show Master');
  await setType(f, camera, 'RIO');
  const rioName = await cell(camera, 'source').innerText();
  const name = await cell(camera, 'name').locator('input').inputValue();
  // The REMI Matrix has the camera, waiting on its RIO, and a column for each RCP that isn't here yet.
  await showMatrix(f);
  const row = matrix(f).locator('tbody tr[data-id="' + id + '"]');
  await expect(row).toHaveCount(1);
  await expect(cell(row, 'source')).toHaveText(rioName);
  await expect(matrix(f).locator('th[data-field-header="remi:' + master + '"]')).toHaveText('Show Master');
  await expect(matrix(f).locator('th[data-field-header="remi:' + truck + '"]')).toHaveText('Truck RCP');
  // Auto add set it to go through the master, ahead of time.
  await expect(cell(row, 'remiMaster')).toHaveText('Show Master');
  await expect(cell(row, 'remi:' + master)).toHaveText('Master');
  // A circle on the second RCP is kept for when it arrives.
  const circle = cell(row, 'remi:' + truck).locator('[role="checkbox"]');
  await expect(circle).toHaveAttribute('aria-checked', 'false');
  await circle.click();
  await expect(circle).toHaveAttribute('aria-checked', 'true');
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
  await arrive(f, (await blankRows(f).filter({ has: page.frameLocator('iframe').locator('input.hc-device-name[value="' + rioName + '"]') }).first().getAttribute('data-device-row'))!, RIO_IP);
  await f.getByRole('dialog', { name: 'Cameras already on this RIO' }).getByRole('button', { name: 'Clear them', exact: true }).click();
  await expect(deviceRow(f, RIO)).toHaveCount(1);
  await arrive(f, master, '10.192.1.20');
  await expect(deviceRow(f, FIRST)).toHaveCount(1);
  await arrive(f, truck, '10.192.1.30');
  await expect(deviceRow(f, 'CY-RCP-1-30')).toHaveCount(1);
  await expect(blankRows(f)).toHaveCount(0);
  await expect(f.getByRole('button', { name: 'Master RCP', exact: true })).toHaveText('Show Master');
  // What was set ahead is now ordinary REMI on real controllers, waiting to be sent.
  await showMatrix(f);
  await expect(cell(row, 'source')).toHaveText(rioName);
  await expect(cell(row, 'remiMaster')).toHaveText('Show Master');
  await expect(cell(row, 'remi:' + FIRST)).toHaveText('Master');
  await expect(cell(row, 'remi:CY-RCP-1-30').locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'true');
  await showSetup(f);
  const real = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await cell(real, 'model').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: /Venice-IP/ }).first().click();
  await sendAll(f);
  const sent = await cell(real, 'name').locator('input').inputValue();
  await expect.poll(() => camerasOn(request, RIO)).toEqual([sent]);
  await expect.poll(() => camerasOn(request, FIRST)).toEqual([sent]);
  await expect.poll(() => camerasOn(request, 'CY-RCP-1-30')).toEqual([sent]);
  expect(name).toBeTruthy();
});

test('the Source type switch’s cell is still a list to the keyboard, and emptying it puts the camera on the master', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f);
  // Selecting the cell by its corner leaves the switch alone.
  await sourceType(camera).click({ position: { x: 2, y: 2 } });
  await expect(litType(camera)).toHaveCount(0);
  // To the keyboard it is a list: Enter opens it.
  await setup(f).locator('table[role="grid"]').press('Enter');
  await expect(f.getByRole('dialog').getByRole('option')).toHaveText(['Master', 'RCP', 'RIO']);
  await f.getByRole('dialog').getByRole('option', { name: 'RCP', exact: true }).click();
  await expect(litType(camera)).toHaveText('RCP');
  await expect(blankRows(f)).toHaveCount(1);
  await sourceType(camera).click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('Delete');
  await expect(litType(camera)).toHaveText('Master');
  await expect(cell(camera, 'source')).toHaveText('Master RCP · not set');
  await expect(blankRows(f)).toHaveCount(0);
  // The switch says what it is to a screen reader, and which side is lit.
  await sourceType(camera).getByRole('button', { name: 'RIO', exact: true }).click();
  await expect(sourceType(camera).getByRole('group')).toHaveAttribute('aria-label', 'Source type for camera 1 · RIO');
  if (process.env.CYANVIEW_SHOTS) {
    const second = await addCamera(f);
    await sourceType(second).getByRole('button', { name: 'RCP', exact: true }).click();
    const third = await addCamera(f);
    await sourceType(third).getByRole('button', { name: 'Master', exact: true }).click();
    await addCamera(f);
    await sourceType(second).click({ position: { x: 2, y: 2 } });
    await page.mouse.move(700, 700);
    await page.screenshot({ path: process.env.CYANVIEW_SHOTS + '/7-source-type-switch.png', clip: { x: 0, y: 110, width: 1600, height: 330 } });
  }
});

test('outside Prep mode, RIO or RCP never adds a device, and Not here yet can’t be used', async ({ page, request }) => {
  const f = await open(page, request, { prep: false });
  await expect(f.getByRole('group', { name: 'Prep mode' })).toBeVisible();
  await expect(f.locator('[data-action="setup-mode"][data-mode="off"]')).toHaveAttribute('aria-pressed', 'true');
  await showSetup(f);
  const camera = await addCamera(f);
  for (const type of ['RIO', 'RCP'] as const) {
    await sourceType(camera).getByRole('button', { name: type, exact: true }).click();
    await expect(f.locator('[data-role="toast"]')).toHaveText('There is no ' + type + ' 1 on Devices. Pick a controller in Source, or turn on Prep mode to add one that isn’t here yet.');
    await expect(litType(camera)).toHaveCount(0);
  }
  await expect(cell(camera, 'source')).toHaveText('Choose source');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(0);
  // The list on the New device row is there and can't be opened, and the row says how to get it.
  const add = f.getByRole('button', { name: 'Add a device that isn’t here yet' });
  await expect(add).toBeDisabled();
  await expect(f.locator('[data-role="device-add-note"]')).toContainText('Turn on Prep mode to add one that isn’t here yet.');
  expect((await savedPlan(request)).blankDevices ?? []).toEqual([]);
  // Master needs no device, so it works in either mode.
  await showSetup(f);
  await sourceType(camera).getByRole('button', { name: 'Master', exact: true }).click();
  await expect(litType(camera)).toHaveText('Master');
  await expect(cell(camera, 'source')).toHaveText('Master RCP · not set');
  // In Prep mode the same click makes the RIO, and it stays usable after Prep mode is off again.
  await prepMode(f, true);
  await sourceType(camera).getByRole('button', { name: 'RIO', exact: true }).click();
  await expect(litType(camera)).toHaveText('RIO');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
  await expect(add).toBeEnabled();
  await prepMode(f, false);
  await expect(blankRows(f)).toHaveCount(1);
  await expect(add).toBeDisabled();
  await showSetup(f);
  const second = await addCamera(f);
  await typeCell(f, page, second, 'number', '1');
  await sourceType(second).getByRole('button', { name: 'RIO', exact: true }).click();
  await expect(litType(second)).toHaveText('RIO');
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(1);
});

test('a Source type is copied and pasted onto other cameras', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const first = await addCamera(f), second = await addCamera(f), third = await addCamera(f), fourth = await addCamera(f);
  const grid = setup(f).locator('table[role="grid"]');
  // The free end of the cell, clear of the switch and of the fill handles under the cell above.
  const pickCell = (r: Locator, extend = false) => sourceType(r).click({ position: { x: 156, y: 10 }, ...(extend ? { modifiers: ['Shift' as const] } : {}) });
  await setType(f, first, 'RCP');
  await expect(litType(first)).toHaveText('RCP');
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
  await expect(litType(fourth)).toHaveCount(0);
  // Each got an RCP of its own, numbered after it.
  await expect(cell(second, 'source')).toHaveText('RCP 2');
  await expect(cell(third, 'source')).toHaveText('RCP 3');
  // Text from anywhere pastes too: the words on the switch, in any case.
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
  await showDevices(f);
  await expect(blankRows(f)).toHaveCount(4);
});

test('a Source type is filled down with the copy handle', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const first = await addCamera(f), second = await addCamera(f), third = await addCamera(f);
  await setType(f, first, 'RIO');
  await sourceType(first).click({ position: { x: 156, y: 10 } });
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
