import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { choose, deviceList, pickChoice, pickDevice, pickType } from './guide-controls.js';
import { cameraRow, cellOf, typeInCell } from './sheet-cells.js';

// Taking a camera off its controller on Configuration (Dec 14, 2026). Asked with "i can't delete a rio from a
// camera, this is the camera configuration i should just be able to delete": Delete on a camera's Type raised
// "Camera 1 is on Stage RIO. Move it to another device, or delete the camera.", Delete on its Device did nothing, and
// its Device list had no Not set, only Master RCP, which raised "Pick a Master RCP first". Now each of them takes the
// camera off its device with no toast: it stays in the sheet as Not set, and deleting it on the device waits under
// Not sent. Each test presses real keys and a real pointer on the preview's simulated rig: Stage RIO (CY-RIO-1-10)
// with camera 1 Wide, Master RCP (CY-RCP-1-20) and Downstream RCP (CY-RCP-1-30). What the devices hold is read back
// from them. No physical Cyanview device was used.
const ui = (page: Page) => page.frameLocator('iframe');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30';
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const rows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
const named = (f: FrameLocator, name: string) => cameraRow(setup(f), name);
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const devices = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const deviceCell = (f: FrameLocator, id: string, field: string) => devices(f).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
const planned = (f: FrameLocator) => devices(f).locator('tr[data-device-blank]');
const outside = (f: FrameLocator) => f.locator('[data-role="outside"]');
// No toast holds these words. Hubble's toast list is not on the page until there is a toast, so the words are looked for anywhere.
const noToast = (f: FrameLocator, words: RegExp) => expect(f.getByText(words)).toHaveCount(0);
const REFUSALS = /Move it to another device|Pick a Master RCP first|can’t be left on none/;
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
const notSent = (f: FrameLocator) => f.locator('#hc-setup [data-action="toggle-pending-sends"]');
const camerasLine = (f: FrameLocator) => f.locator('[data-role="cameras-part-summary"]');
const devicesLine = (f: FrameLocator) => f.locator('[data-role="devices-part-summary"]');
const holds = (f: FrameLocator, part: 'cameras' | 'devices', count: number) => expect(f.locator('[data-role="' + part + '-part-name"]')).toHaveAttribute('data-hubble-count', String(count));
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>> }; actions: unknown[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await fleet(request)).find(device => device.config.Product.Serial === serial)!.config.Camera).map(camera => camera.Name).sort();
const writes = async (request: APIRequestContext) => (await fleet(request)).reduce((sum, device) => sum + device.actions.length, 0);
const rpc = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const savedPlan = async (request: APIRequestContext) => (await rpc(request)('read-plan')).plan;

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  return f;
}
async function addCamera(f: FrameLocator) {
  const before = await rows(f).count();
  await f.locator('[data-control="camera-count"][data-control-id="__camera-setup__"]').getByRole('button', { name: 'Increase Cameras', exact: true }).click();
  await expect(rows(f)).toHaveCount(before + 1);
  return rows(f).nth(before);
}
async function openPanel(f: FrameLocator) {
  if (await panel(f).isHidden()) await notSent(f).click();
  await expect(panel(f)).toBeVisible();
}
async function sendAll(f: FrameLocator) { await openPanel(f); await panel(f).locator('[data-action="send-all-pending"]').click(); }
/** Selects a cell without opening its list: the left edge of the cell is not its list's button. */
const select = (target: Locator) => target.click({ position: { x: 6, y: 6 } });
/** The camera is off its device in the plan: Not set in both cells, counted, and its delete waits. Nothing was sent. */
async function expectOff(f: FrameLocator, request: APIRequestContext, name = 'Wide') {
  const row = named(f, name);
  await expect(cell(row, 'sourceType')).toHaveText('Not set');
  await expect(cell(row, 'source')).toHaveText('Not set');
  await expect(cell(row, 'sync')).toHaveText('No controller');
  await expect(camerasLine(f)).toContainText('1 needs a controller');
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '1');
  await noToast(f, REFUSALS);
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
}
async function expectOn(f: FrameLocator) {
  const row = named(f, 'Wide');
  await expect(cell(row, 'sourceType')).toHaveText('RIO');
  await expect(cell(row, 'source')).toHaveText('Stage RIO');
  await expect(camerasLine(f)).toHaveText('');
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
}

test('Delete on a camera’s Type takes it off its RIO with no toast, and Send deletes it there', async ({ page, request }) => {
  const f = await open(page, request);
  const wide = named(f, 'Wide');
  await expectOn(f);
  await expect(deviceCell(f, RIO, 'cameras')).toHaveText('1 · Wide');
  await select(cell(wide, 'sourceType'));
  await expect(devicesLine(f)).toContainText('Camera 1 is on Stage RIO');
  await page.keyboard.press('Delete');
  // At once on screen: the camera stays, with no controller, and everything else it was set to.
  await expectOff(f, request);
  await holds(f, 'cameras', 1);
  await expect(cell(named(f, 'Wide'), 'number')).toHaveText('1');
  // The device's own lines follow: it carries no camera of the project's, and the Devices line no longer names it.
  await expect(deviceCell(f, RIO, 'cameras')).toHaveText('');
  await expect(devicesLine(f)).not.toContainText('Camera 1 is on');
  // The delete on the device waits under Not sent, and says how to take it back.
  await openPanel(f);
  await expect(panel(f)).toContainText('Deleted from Stage RIO');
  await expect(panel(f)).toContainText('It was taken off Stage RIO and has no controller. Cancel puts it back.');
  expect(await writes(request)).toBe(0);
  // It is saved that way: the project's camera with no device, and the one on the RIO waiting to be deleted.
  await settled(request);
  const plan = await savedPlan(request);
  expect(plan.uiState.privateContent.remiView.unassigned.map((row: any) => [row.name, row.device])).toEqual([['Wide', '']]);
  expect(plan.cameras.filter((row: any) => row.device === RIO).map((row: any) => [row.name, row.removeStaged, row.leftBehind, typeof row.takenOff?.row])).toEqual([['Wide', true, true, 'string']]);
  // A second edit works at once on the same cell: it reads Not set and takes RCP.
  await page.keyboard.press('Escape');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
  // The camera is still the project's, still Not set.
  await expect(cell(named(f, 'Wide'), 'sourceType')).toHaveText('Not set');
  await expect(camerasLine(f)).toContainText('1 needs a controller');
  await holds(f, 'cameras', 1);
});

test('Backspace on Device and Not set in the Device and Type lists each take the camera off, and ⌘Z and ⇧⌘Z undo and redo it', async ({ page, request }) => {
  const f = await open(page, request);
  // Backspace on Device. Until Dec 14, 2026 it did nothing at all.
  await select(cell(named(f, 'Wide'), 'source'));
  await page.keyboard.press('Backspace');
  await expectOff(f, request);
  // The same cell stays chosen, on the camera's new row, so the keyboard goes on from it.
  await expect(cellOf(cell(named(f, 'Wide'), 'source'))).toHaveAttribute('data-hubble-spreadsheet-active', 'true');
  await page.keyboard.press('ControlOrMeta+z');
  await expectOn(f);
  await expect(deviceCell(f, RIO, 'cameras')).toHaveText('1 · Wide');
  // Redo takes it off again, and Undo puts it back again.
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expectOff(f, request);
  await page.keyboard.press('ControlOrMeta+z');
  await expectOn(f);

  // ⌘X is not tried: Hubble's sheet cuts only on a workbook sheet, so on this one it does nothing, as before.

  // Not set is in the Device list of a camera that is on a device. Until Dec 14, 2026 only a camera never sent had it.
  await pickDevice(f, named(f, 'Wide'), 'Not set');
  await expectOff(f, request);
  await page.keyboard.press('ControlOrMeta+z');
  await expectOn(f);
  // And in its Type list, where it raised the toast.
  await pickType(f, named(f, 'Wide'), 'Not set');
  await expectOff(f, request);
  expect(await writes(request)).toBe(0);
});

test('Cancel under Not sent puts the camera back on its device, until the project’s camera has changed', async ({ page, request }) => {
  const f = await open(page, request);
  await select(cell(named(f, 'Wide'), 'sourceType'));
  await page.keyboard.press('Delete');
  await expectOff(f, request);
  await openPanel(f);
  await panel(f).locator('[data-pending-cancel-line="delete"]').click();
  await expectOn(f);
  await expect(rows(f)).toHaveCount(1);
  // Cancel is a step too: ⌘Z takes the camera off again.
  await page.keyboard.press('Escape');
  await select(cell(named(f, 'Wide'), 'name'));
  await page.keyboard.press('ControlOrMeta+z');
  await expectOff(f, request);

  // Renamed while it has no controller, the project's camera is no longer the one on the RIO. Cancel keeps both: the
  // one on the RIO stays there, outside the project, and nothing typed is lost.
  await typeInCell(cell(named(f, 'Wide'), 'name'), 'Jib');
  await expect(cell(named(f, 'Jib'), 'sourceType')).toHaveText('Not set');
  await openPanel(f);
  await expect(panel(f)).toContainText('the project’s camera has changed since. Cancel leaves this one on Stage RIO, outside the project.');
  await panel(f).locator('[data-pending-cancel-line="delete"]').click();
  await expect(cell(named(f, 'Jib'), 'source')).toHaveText('Not set');
  await expect(outside(f)).toContainText('Wide');
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  expect(await writes(request)).toBe(0);
});

test('taken off and given another device before Send, the camera is made there and deleted on the first', async ({ page, request }) => {
  const f = await open(page, request);
  await select(cell(named(f, 'Wide'), 'source'));
  await page.keyboard.press('Delete');
  await expectOff(f, request);
  await pickDevice(f, named(f, 'Wide'), /^Downstream RCP/);
  await expect(cell(named(f, 'Wide'), 'source')).toHaveText('Downstream RCP');
  await expect(cell(named(f, 'Wide'), 'sourceType')).toHaveText('RCP');
  await expect(camerasLine(f)).toHaveText('');
  expect(await writes(request)).toBe(0);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, LEAF)).toEqual(['Wide']);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
  await expect(rows(f)).toHaveCount(1);
});

test('given its own device again before Send, the camera is back on it; once changed, it is deleted there and made again under the same number', async ({ page, request }) => {
  const f = await open(page, request);
  await select(cell(named(f, 'Wide'), 'source'));
  await page.keyboard.press('Delete');
  await expectOff(f, request);
  // As it was left: choosing Stage RIO again is the camera back on it, with nothing to send. ⌘Z takes it off again.
  await pickDevice(f, named(f, 'Wide'), /^Stage RIO/);
  await expectOn(f);
  await expect(rows(f)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expectOff(f, request);
  await typeInCell(cell(named(f, 'Wide'), 'name'), 'Jib');
  await pickDevice(f, named(f, 'Jib'), /^Stage RIO/);
  await expect(cell(named(f, 'Jib'), 'source')).toHaveText('Stage RIO');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Jib']);
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
  await expect(rows(f)).toHaveCount(1);
});

test('after a reload the camera is still off its device, its delete still waits, and Cancel still puts it back', async ({ page, request }) => {
  let f = await open(page, request);
  await select(cell(named(f, 'Wide'), 'sourceType'));
  await page.keyboard.press('Delete');
  await expectOff(f, request);
  await settled(request);
  await page.reload();
  f = ui(page);
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  await expectOff(f, request);
  await expect(rows(f)).toHaveCount(1);
  await openPanel(f);
  await expect(panel(f)).toContainText('It was taken off Stage RIO and has no controller. Cancel puts it back.');
  await panel(f).locator('[data-pending-cancel-line="delete"]').click();
  await expectOn(f);
  await expect(rows(f)).toHaveCount(1);
  expect(await writes(request)).toBe(0);
});

test('a camera with a REMI copy: Send takes the copy off too, and the camera gets it again on the device it is given next', async ({ page, request }) => {
  const f = await open(page, request);
  const circle = (name: string) => cell(named(f, name), 'remi:' + MASTER).locator('[role="checkbox"]');
  await circle('Wide').click();
  await sendAll(f);
  await expect.poll(() => camerasOn(request, MASTER)).toEqual(['Wide']);
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
  await page.keyboard.press('Escape');
  await select(cell(named(f, 'Wide'), 'sourceType'));
  await page.keyboard.press('Delete');
  await expectOff(f, request);
  expect(await camerasOn(request, MASTER)).toEqual(['Wide']);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect.poll(() => camerasOn(request, MASTER)).toEqual([]);
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
  // Given a device again, it goes there with what it was set to, its REMI copy on Master RCP with it.
  await page.keyboard.press('Escape');
  await pickDevice(f, named(f, 'Wide'), /^Stage RIO/);
  await expect(cell(named(f, 'Wide'), 'source')).toHaveText('Stage RIO');
  await expect(circle('Wide')).toHaveAttribute('aria-checked', 'true');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Wide']);
  await expect.poll(() => camerasOn(request, MASTER)).toEqual(['Wide']);
});

test('a range of Type cells cleared at once: the camera on a device and the one never sent, and one ⌘Z for both', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f);
  await pickDevice(f, two, /^Downstream RCP/);
  await expect(cell(two, 'sourceType')).toHaveText('RCP');
  // Both Type cells: a click on the first, Shift and a click on the second.
  await select(cell(named(f, 'Wide'), 'sourceType'));
  await cell(two, 'sourceType').click({ position: { x: 6, y: 6 }, modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await expect(cell(rows(f).nth(0), 'sourceType')).toHaveText('Not set');
  await expect(cell(rows(f).nth(1), 'sourceType')).toHaveText('Not set');
  await expect(cell(rows(f).nth(1), 'source')).toHaveText('Not set');
  await expect(camerasLine(f)).toContainText('2 need a controller');
  await noToast(f, REFUSALS);
  expect(await writes(request)).toBe(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell(named(f, 'Wide'), 'source')).toHaveText('Stage RIO');
  await expect(cell(rows(f).nth(1), 'sourceType')).toHaveText('RCP');
  await expect(cell(rows(f).nth(1), 'source')).toHaveText('Downstream RCP');
  // Only the new camera waits again, to be made on Downstream RCP: no delete does.
  await openPanel(f);
  await expect(panel(f)).not.toContainText('Deleted from Stage RIO');
  await page.keyboard.press('Escape');
  await select(cell(named(f, 'Wide'), 'sourceType'));
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(cell(rows(f).nth(0), 'sourceType')).toHaveText('Not set');
  await expect(cell(rows(f).nth(1), 'sourceType')).toHaveText('Not set');
  await expect(camerasLine(f)).toContainText('2 need a controller');
});

test('a camera that follows the Master RCP comes off it, and its Type no longer says Master', async ({ page, request }) => {
  const f = await open(page, request);
  await choose(f, 'Master RCP', 'Master RCP');
  const two = await addCamera(f);
  await typeInCell(cell(two, 'name'), 'Jib');
  await cell(named(f, 'Jib'), 'model').click({ position: { x: 6, y: 6 } });
  await page.keyboard.press('Enter');
  await f.getByRole('dialog').getByRole('option').filter({ hasText: /Venice-IP/ }).first().click();
  await typeInCell(cell(named(f, 'Jib'), 'ip'), '10.20.20.2');
  await pickType(f, named(f, 'Jib'), 'Master');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, MASTER)).toContain('Jib');
  await expect(cell(named(f, 'Jib'), 'sourceType')).toHaveText('Master');
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
  await page.keyboard.press('Escape');
  // Its Device follows the master and can't be chosen, so Type is where it comes off.
  await select(cell(named(f, 'Jib'), 'sourceType'));
  await page.keyboard.press('Delete');
  await expect(cell(named(f, 'Jib'), 'sourceType')).toHaveText('Not set');
  await expect(cell(named(f, 'Jib'), 'source')).toHaveText('Not set');
  await expect(camerasLine(f)).toContainText('1 needs a controller');
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '1');
  expect(await camerasOn(request, MASTER)).toContain('Jib');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, MASTER)).not.toContain('Jib');
  await expect(cell(named(f, 'Jib'), 'sourceType')).toHaveText('Not set');
});

test('Master RCP with none chosen takes the camera off its device too, with no toast, and it waits for a master', async ({ page, request }) => {
  const f = await open(page, request);
  // In the Device list. Until Dec 14, 2026: "Pick a Master RCP first. A camera already on a controller can't be left on none."
  await pickDevice(f, named(f, 'Wide'), /^Master RCP · not set/);
  await noToast(f, REFUSALS);
  await expect(cell(named(f, 'Wide'), 'sourceType')).toHaveText('Master');
  await expect(cell(named(f, 'Wide'), 'source')).toHaveText('No Master RCP');
  await expect(cell(named(f, 'Wide'), 'sync')).toHaveText('No Master RCP');
  // What is missing is the project's Master RCP, so its box is marked.
  await expect(f.getByRole('combobox', { name: 'Master RCP', exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '1');
  expect(await writes(request)).toBe(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expectOn(f);

  // In the Type list it asks first, as it does when a master is chosen, and says what happens with none.
  await pickType(f, named(f, 'Wide'), 'Master');
  const ask = f.getByRole('dialog', { name: /^Take camera 1 off Stage RIO/ });
  await expect(ask).toContainText('which isn’t chosen yet: the camera has no controller until it is');
  await expect(ask).toContainText('Deleting it from Stage RIO waits under Not sent until you press Send');
  await noToast(f, REFUSALS);
  await ask.getByRole('button', { name: 'Take it off the RIO' }).click();
  await expect(cell(named(f, 'Wide'), 'sourceType')).toHaveText('Master');
  await expect(cell(named(f, 'Wide'), 'source')).toHaveText('No Master RCP');
  expect(await writes(request)).toBe(0);
});

test('in Auto send, nothing is deleted on the device until Send is pressed', async ({ page, request }) => {
  const f = await open(page, request);
  await pickChoice(f, 'Send mode', 'Auto send');
  await select(cell(named(f, 'Wide'), 'sourceType'));
  await page.keyboard.press('Delete');
  await expectOff(f, request);
  // Long enough for a send to have gone, had one started.
  await page.waitForTimeout(1500);
  expect(await writes(request)).toBe(0);
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
});

test('with the save held, Delete shows at once and a second edit works', async ({ page, request }) => {
  const f = await open(page, request);
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  try {
    await select(cell(named(f, 'Wide'), 'sourceType'));
    await page.keyboard.press('Delete');
    await expectOff(f, request);
    // The save has not come back, and the cell takes another choice.
    expect((await (await request.get('/__inspect')).json()).planSavePending).toBeGreaterThan(0);
    await pickType(f, named(f, 'Wide'), 'RCP');
    await expect(deviceList(f)).toBeVisible();
    await deviceList(f).getByRole('option', { name: /^Downstream RCP/ }).first().click();
    await expect(cell(named(f, 'Wide'), 'source')).toHaveText('Downstream RCP');
    await expect(cell(named(f, 'Wide'), 'sourceType')).toHaveText('RCP');
  } finally { await request.post('/__simulate', { data: { releasePlanWrites: true } }); }
  await settled(request);
  const plan = await savedPlan(request);
  expect(plan.cameras.filter((row: any) => row.device === RIO).map((row: any) => [row.name, row.leftBehind])).toEqual([['Wide', true]]);
  expect(await writes(request)).toBe(0);
});

test('a camera that is being sent can’t come off yet: its cell says why, in red, and no toast does', async ({ page, request }) => {
  const f = await open(page, request);
  // The RIO holds its answer to the rename, so the camera is still being sent.
  await request.post('/__simulate', { data: { holdAction: 'update' } });
  try {
    await typeInCell(cell(named(f, 'Wide'), 'name'), 'Jib');
    await sendAll(f);
    await expect(cell(named(f, 'Jib'), 'sync')).toHaveText(/Sending|Verifying/);
    await page.keyboard.press('Escape');
    await select(cell(named(f, 'Jib'), 'sourceType'));
    await page.keyboard.press('Delete');
    const type = cellOf(cell(named(f, 'Jib'), 'sourceType'));
    await expect(type).toHaveText('RIO');
    await expect(type).toHaveAttribute('aria-invalid', 'true');
    // Why is heard with the cell, and the Cameras line says it too.
    await expect(f.locator('#hc-setup [data-camera-value]')).toContainText('Camera 1 is being sent. Take it off Stage RIO once that has finished.');
    await expect(camerasLine(f)).toContainText('Camera 1 can’t come off Stage RIO yet');
    await expect(f.locator('[data-hubble-toasts]')).toHaveCount(0);
  } finally { await request.post('/__simulate', { data: { holdAction: '', releaseReplies: true } }); }
  // Once the send is done the cell is no longer marked, and Delete takes the camera off.
  await expect(cell(named(f, 'Jib'), 'sync')).toHaveText(/In sync|Verified/);
  await expect(cellOf(cell(named(f, 'Jib'), 'sourceType'))).not.toHaveAttribute('aria-invalid', 'true');
  await select(cell(named(f, 'Jib'), 'sourceType'));
  await page.keyboard.press('Delete');
  await expect(cell(named(f, 'Jib'), 'sourceType')).toHaveText('Not set');
});
