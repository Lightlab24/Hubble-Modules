import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { deviceList, pickDevice, pickType } from './guide-controls.js';
import { cameraRow, typeInCell } from './sheet-cells.js';

// ⌘Z after an edit that removed a planned device (Dec 14, 2026). A camera's Type makes it a planned RIO or RCP, and
// taking the camera off it removes the planned device again when Defaults made it and no camera is left on it. Undo
// only put the camera's own cells back, so the camera named a device that was gone: Type and Device stayed Not set,
// the row was not back on Devices, and nothing said so. Now ⌘Z puts the planned device back with its name, number,
// LAN IP and box address, and ⇧⌘Z removes it again; and ⌘Z after an edit that made one takes it away, so it doesn't
// hold its number against the one an earlier step brings back. Each test presses real keys and a real pointer on the preview's
// simulated rig: Stage RIO (CY-RIO-1-10) with camera 1 Wide, Master RCP (CY-RCP-1-20) and Downstream RCP
// (CY-RCP-1-30). No physical Cyanview device was used.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const rows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const planned = (f: FrameLocator) => f.locator('[data-role="device-sheet"] tr[data-device-blank]');
const deviceCell = (row: Locator, field: string) => row.locator('td[data-hubble-column="' + field + '"]');
const deviceName = (row: Locator) => deviceCell(row, 'name').locator('.hc-device-name');
type Device = { actions: unknown[] };
const writes = async (request: APIRequestContext) => ((await (await request.get('/__inspect')).json()).fleet as Device[]).reduce((sum, device) => sum + device.actions.length, 0);
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;
/** The planned devices the saved plan holds: kind, number, name, LAN IP and box address. */
const savedPlanned = async (request: APIRequestContext) => ((await savedPlan(request)).blankDevices ?? []).map((blank: any) => [blank.kind, blank.number, blank.name, blank.lan, blank.expect ?? '']);
/** The planned device the saved plan says a camera is on, by its name, or '' for none. */
async function savedDeviceOf(request: APIRequestContext, number: string) {
  // A camera never sent is kept with the page's own state, apart from the ones a device holds.
  const plan = await savedPlan(request), camera = [...plan.cameras, ...(plan.uiState?.privateContent?.remiView?.unassigned ?? [])].find((row: any) => String(row.number) === number);
  if (!camera) return 'no such camera';
  return camera?.blankDevice ? plan.blankDevices?.find((blank: any) => blank.id === camera.blankDevice)?.name ?? 'a device that is gone' : '';
}
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z');
const redo = (page: Page) => page.keyboard.press('ControlOrMeta+Shift+z');

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  return f;
}
/** Adds a camera with Cameras +, and returns its row by its own id. */
async function addCamera(f: FrameLocator) {
  const before = await rows(f).count();
  await f.locator('[data-control="camera-count"][data-control-id="__camera-setup__"]').getByRole('button', { name: 'Increase Cameras', exact: true }).click();
  await expect(rows(f)).toHaveCount(before + 1);
  return setup(f).locator('tbody tr[data-id="' + await rows(f).nth(before).getAttribute('data-id') + '"]');
}
/** The camera is on its planned device, which is one row of Devices with these words. */
async function expectPlanned(f: FrameLocator, camera: Locator, type: 'RIO' | 'RCP', device: { name: string; number: string; lan?: string; box?: string }) {
  await expect(cell(camera, 'sourceType')).toHaveText(type);
  await expect(cell(camera, 'source')).toHaveText(device.name);
  await expect(planned(f)).toHaveCount(1);
  const row = planned(f).first();
  await expect(row).toHaveAttribute('data-device-blank', type);
  await expect(deviceName(row)).toHaveText(device.name);
  await expect(deviceCell(row, 'row')).toHaveText(device.number);
  await expect(deviceCell(row, 'lan1')).toHaveText(device.lan ?? '');
  await expect(deviceCell(row, 'base')).toHaveText(device.box ?? '');
  await expect(row.locator('[data-device-column="cameras"]')).toHaveText(new RegExp('^' + device.number + ' · '));
}

test('⌘Z after Type → Not set puts the planned RIO back, and ⇧⌘Z removes it again', async ({ page, request }) => {
  const f = await open(page, request);
  const before = await writes(request);
  // Camera 2, since the rig's camera 1 is on Stage RIO.
  const camera = await addCamera(f);
  await expect(cell(camera, 'number')).toHaveText('2');
  await pickType(f, camera, 'RIO');
  await expectPlanned(f, camera, 'RIO', { name: 'RIO 2', number: '2' });
  await settled(request);
  expect(await savedPlanned(request)).toEqual([['RIO', 2, 'RIO 2', '', '']]);
  const id = await planned(f).first().getAttribute('data-device-row');

  // Not set takes the camera off it, and the planned RIO Defaults made goes with its last camera.
  await pickType(f, camera, 'Not set');
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(cell(camera, 'source')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);

  // ⌘Z: the camera is a RIO on RIO 2 again, and RIO 2 is back on Devices as the same device.
  await undo(page);
  await expectPlanned(f, camera, 'RIO', { name: 'RIO 2', number: '2' });
  await expect(planned(f).first()).toHaveAttribute('data-device-row', id!);
  await expect(f.getByText(/has changed since the edit/)).toHaveCount(0);
  await settled(request);
  expect(await savedPlanned(request)).toEqual([['RIO', 2, 'RIO 2', '', '']]);
  expect(await savedDeviceOf(request, '2')).toBe('RIO 2');

  // ⇧⌘Z removes it again, and ⌘Z puts it back once more.
  await redo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(cell(camera, 'source')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);
  await settled(request);
  expect(await savedPlanned(request)).toEqual([]);
  expect(await savedDeviceOf(request, '2')).toBe('');
  await undo(page);
  await expectPlanned(f, camera, 'RIO', { name: 'RIO 2', number: '2' });

  // It is kept across a reload, and nothing was sent to a device for any of it.
  await settled(request);
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expectPlanned(f, rows(f).nth(1), 'RIO', { name: 'RIO 2', number: '2' });
  expect(await writes(request)).toBe(before);
});

test('the planned RIO comes back with the name and LAN IP Defaults gave it, after Type → Master and after Type → RCP', async ({ page, request }) => {
  const f = await open(page, request, { defaults: true });
  const camera = await addCamera(f);
  await pickType(f, camera, 'RIO');
  const made = { name: 'Cam 2', number: '2', lan: '10.20.101.102/16' };
  await expectPlanned(f, camera, 'RIO', made);

  // Master: the camera follows the project's master, and its planned RIO goes.
  await pickType(f, camera, 'Master');
  await expect(cell(camera, 'sourceType')).toHaveText('Master');
  await expect(planned(f)).toHaveCount(0);
  await undo(page);
  await expectPlanned(f, camera, 'RIO', made);
  await redo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('Master');
  await expect(planned(f)).toHaveCount(0);
  await undo(page);
  await expectPlanned(f, camera, 'RIO', made);

  // RCP: the camera waits for an RCP to be chosen in Device, whose list opens, and its planned RIO goes.
  await pickType(f, camera, 'RCP');
  await expect(deviceList(f)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(deviceList(f)).toHaveCount(0);
  await expect(cell(camera, 'sourceType')).toHaveText('RCP');
  await expect(planned(f)).toHaveCount(0);
  await undo(page);
  await expectPlanned(f, camera, 'RIO', made);
  await redo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('RCP');
  await expect(planned(f)).toHaveCount(0);
  await undo(page);
  await expectPlanned(f, camera, 'RIO', made);
  await settled(request);
  expect(await savedPlanned(request)).toEqual([['RIO', 2, 'Cam 2', '10.20.101.102/16', '']]);
  expect(await savedDeviceOf(request, '2')).toBe('Cam 2');
});

test('Type → RIO on a camera with a planned RCP swaps the two, and ⌘Z puts the planned RCP back', async ({ page, request }) => {
  const f = await open(page, request, { defaults: true });
  const camera = await addCamera(f);
  await pickType(f, camera, 'RCP');
  await deviceList(f).getByRole('option', { name: 'Plan an RCP' }).click();
  const rcp = { name: 'RCP 2', number: '2', lan: '10.20.101.202/16' };
  await expectPlanned(f, camera, 'RCP', rcp);

  // RIO instead: the planned RCP made for the camera goes, and a planned RIO takes its place.
  await pickType(f, camera, 'RIO');
  await expectPlanned(f, camera, 'RIO', { name: 'Cam 2', number: '2', lan: '10.20.101.102/16' });

  // ⌘Z: the camera is on its planned RCP again, which is back as it was.
  await undo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('RCP');
  await expect(cell(camera, 'source')).toHaveText('RCP 2');
  const back = planned(f).and(f.locator('[data-device-blank="RCP"]'));
  await expect(back).toHaveCount(1);
  await expect(deviceName(back)).toHaveText('RCP 2');
  await expect(deviceCell(back, 'row')).toHaveText('2');
  await expect(deviceCell(back, 'lan1')).toHaveText('10.20.101.202/16');
  await expect(back.locator('[data-device-column="cameras"]')).toHaveText(/^2 · /);
  await settled(request);
  expect(await savedDeviceOf(request, '2')).toBe('RCP 2');

  // ⇧⌘Z: on the planned RIO again, and the planned RCP is gone again.
  await redo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 2');
  await expect(planned(f).and(f.locator('[data-device-blank="RCP"]'))).toHaveCount(0);
  await settled(request);
  expect(await savedDeviceOf(request, '2')).toBe('Cam 2');
});

test('a planned device whose box address was typed after ⌘Z is kept by ⇧⌘Z, with what was typed', async ({ page, request }) => {
  const f = await open(page, request, { defaults: true });
  const camera = await addCamera(f);
  await pickType(f, camera, 'RIO');
  await pickType(f, camera, 'Not set');
  await expect(planned(f)).toHaveCount(0);
  await undo(page);
  await expectPlanned(f, camera, 'RIO', { name: 'Cam 2', number: '2', lan: '10.20.101.102/16' });

  // The address of the box it will be: nothing answers there, so it waits on the row.
  await typeInCell(deviceCell(planned(f).first(), 'base'), '10.192.9.9');
  await expectPlanned(f, camera, 'RIO', { name: 'Cam 2', number: '2', lan: '10.20.101.102/16', box: '10.192.9.9' });

  // ⇧⌘Z belongs to the Cameras sheet, so the keyboard goes back to it first. The camera comes off again, and the
  // planned RIO stays with its box address: what was typed is not thrown away.
  await cell(camera, 'name').click({ position: { x: 6, y: 6 } });
  await redo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(1);
  await expect(deviceCell(planned(f).first(), 'base')).toHaveText('10.192.9.9');
  await expect(planned(f).first().locator('[data-device-column="cameras"]')).toHaveText('');

  // ⌘Z puts the camera back on it, and there is still one of it.
  await undo(page);
  await expectPlanned(f, camera, 'RIO', { name: 'Cam 2', number: '2', lan: '10.20.101.102/16', box: '10.192.9.9' });
  await settled(request);
  expect(await savedPlanned(request)).toEqual([['RIO', 2, 'Cam 2', '10.20.101.102/16', '10.192.9.9']]);
});

test('Type RIO, Not set, RIO again is undone and redone step by step, each planned RIO going and coming back with its step', async ({ page, request }) => {
  const f = await open(page, request, { defaults: true });
  const camera = await addCamera(f);
  const made = { name: 'Cam 2', number: '2', lan: '10.20.101.102/16' };
  await pickType(f, camera, 'RIO');
  await expectPlanned(f, camera, 'RIO', made);
  const first = await planned(f).first().getAttribute('data-device-row');
  await pickType(f, camera, 'Not set');
  await expect(planned(f)).toHaveCount(0);
  await pickType(f, camera, 'RIO');
  await expectPlanned(f, camera, 'RIO', made);
  const second = await planned(f).first().getAttribute('data-device-row');
  expect(second).not.toBe(first);

  // ⌘Z takes away the RIO the last step made, so it doesn't hold number 2 against the one the next ⌘Z brings back.
  await undo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);
  await undo(page);
  await expectPlanned(f, camera, 'RIO', made);
  await expect(planned(f).first()).toHaveAttribute('data-device-row', first!);
  await undo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);
  await expect(f.getByText(/can’t be undone|has changed since the edit/)).toHaveCount(0);
  await settled(request);
  expect(await savedPlanned(request)).toEqual([]);

  // ⇧⌘Z three times: the first RIO, none, then the second.
  await redo(page);
  await expectPlanned(f, camera, 'RIO', made);
  await expect(planned(f).first()).toHaveAttribute('data-device-row', first!);
  await redo(page);
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);
  await redo(page);
  await expectPlanned(f, camera, 'RIO', made);
  await expect(planned(f).first()).toHaveAttribute('data-device-row', second!);
  await expect(f.getByText(/can’t be redone|has changed since the edit/)).toHaveCount(0);
  await settled(request);
  expect(await savedPlanned(request)).toEqual([['RIO', 2, 'Cam 2', '10.20.101.102/16', '']]);
  expect(await savedDeviceOf(request, '2')).toBe('Cam 2');
});

test('⌘Z is refused, and says why, when Devices has another device with the planned one’s number by then', async ({ page, request }) => {
  const f = await open(page, request, { defaults: true });
  const two = await addCamera(f);
  await pickType(f, two, 'RIO');
  await pickType(f, two, 'Not set');
  await expect(planned(f)).toHaveCount(0);

  // Another camera is given a planned RIO, which is then named by hand and numbered 2 on Devices.
  const three = await addCamera(f);
  await pickType(f, three, 'RIO');
  await expect(planned(f)).toHaveCount(1);
  await typeInCell(deviceCell(planned(f).first(), 'name'), 'Jib RIO');
  await expect(deviceName(planned(f).first())).toHaveText('Jib RIO');
  await typeInCell(deviceCell(planned(f).first(), 'row'), '2');
  await expect(deviceCell(planned(f).first(), 'row')).toHaveText('2');

  // ⌘Z on Cameras undoes camera 3's Type first. Its RIO was named by hand, so it stays, planned, with no camera.
  await cell(two, 'name').click({ position: { x: 6, y: 6 } });
  await undo(page);
  await expect(cell(three, 'sourceType')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(1);
  await expect(deviceName(planned(f).first())).toHaveText('Jib RIO');
  // The next ⌘Z would bring back camera 2's RIO 2, and there is a RIO 2 now.
  await undo(page);
  await expect(f.getByText('Devices has a RIO 2 again, so this can’t be undone')).toBeVisible();
  // Nothing was undone: camera 2 is still Not set, and there is one RIO numbered 2.
  await expect(cell(two, 'sourceType')).toHaveText('Not set');
  await expect(cell(two, 'source')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(1);
  await settled(request);
  // Its LAN IP came from Defaults, so it followed the number.
  expect(await savedPlanned(request)).toEqual([['RIO', 2, 'Jib RIO', '10.20.101.102/16', '']]);
  expect(await savedDeviceOf(request, '2')).toBe('');
});

test('Delete on the Type of a camera its RIO holds and of one on a planned RIO is one step, and ⌘Z puts both back', async ({ page, request }) => {
  const f = await open(page, request);
  const before = await writes(request);
  const wide = () => cameraRow(setup(f), 'Wide');
  const camera = await addCamera(f);
  await pickType(f, camera, 'RIO');
  await expectPlanned(f, camera, 'RIO', { name: 'RIO 2', number: '2' });

  // Both Type cells are chosen, and Delete empties them: Wide comes off Stage RIO, which waits under Not sent, and
  // camera 2 comes off its planned RIO, which goes.
  await cell(wide(), 'sourceType').click({ position: { x: 6, y: 6 } });
  await cell(camera, 'sourceType').click({ position: { x: 6, y: 6 }, modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await expect(cell(wide(), 'sourceType')).toHaveText('Not set');
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);
  await expect(f.locator('#hc-setup [data-action="toggle-pending-sends"]')).toHaveAttribute('data-hubble-count', '1');

  // One ⌘Z: Wide is on Stage RIO again with nothing waiting, and camera 2 is on RIO 2, which is back.
  await undo(page);
  await expect(cell(wide(), 'sourceType')).toHaveText('RIO');
  await expect(cell(wide(), 'source')).toHaveText('Stage RIO');
  await expectPlanned(f, camera, 'RIO', { name: 'RIO 2', number: '2' });
  await expect(f.locator('#hc-setup [data-action="toggle-pending-sends"]')).toHaveAttribute('data-hubble-count', '0');
  // One ⇧⌘Z takes both off again, and ⌘Z puts both back.
  await redo(page);
  await expect(cell(wide(), 'sourceType')).toHaveText('Not set');
  await expect(cell(camera, 'sourceType')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);
  await undo(page);
  await expect(cell(wide(), 'source')).toHaveText('Stage RIO');
  await expectPlanned(f, camera, 'RIO', { name: 'RIO 2', number: '2' });
  await settled(request);
  expect(await savedPlanned(request)).toEqual([['RIO', 2, 'RIO 2', '', '']]);
  expect(await writes(request)).toBe(before);
});

test('Device → another device leaves the planned device on Devices, and ⌘Z puts the camera back on it', async ({ page, request }) => {
  const f = await open(page, request, { defaults: true });
  const camera = await addCamera(f);
  await pickType(f, camera, 'RIO');
  await expectPlanned(f, camera, 'RIO', { name: 'Cam 2', number: '2', lan: '10.20.101.102/16' });

  // Stage RIO in Device: the camera is on a RIO that is here, and its planned RIO stays planned with no camera.
  await pickDevice(f, camera, /^Stage RIO/);
  await expect(cell(camera, 'source')).toHaveText('Stage RIO');
  await expect(planned(f)).toHaveCount(1);
  await expect(planned(f).first().locator('[data-device-column="cameras"]')).toHaveText('');
  await undo(page);
  await expectPlanned(f, camera, 'RIO', { name: 'Cam 2', number: '2', lan: '10.20.101.102/16' });
});
