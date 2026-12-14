import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';

// A RIO comes off its name on Devices (asked Dec 14, 2026: "i need to be about to delete a Rio from a Roi Name which
// would then delete it from the camera its attached to, when deleting the rio form the rio name, we have to say its a
// local change", "our RIO names should stay the same and rios are attached to them", "it should delete the camera off
// of it and un remi it", "since another rio needs to be assigned to be remied"). Delete on a RIO's Serial, or Not here
// yet in its list, takes the box off: the name stays as a device that isn't here yet with its number, LAN IP and
// cameras; the box stays as a spare; and the camera's delete on the box and on every controller REMI sent it to waits
// under Not sent until Send. Each test presses real keys and a real pointer on the preview's simulated rig: Stage RIO
// (CY-RIO-1-10) with camera 1 Wide, Master RCP (CY-RCP-1-20) and Downstream RCP (CY-RCP-1-30). No physical Cyanview
// device was used.
const ui = (page: Page) => page.frameLocator('iframe');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const row = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
const box = (f: FrameLocator, id: string, field: string) => sheet(f).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
const boxName = (f: FrameLocator, id: string) => box(f, id, 'name').locator('.hc-device-name');
const planned = (f: FrameLocator) => sheet(f).locator('tr[data-device-blank]');
const plannedCell = (f: FrameLocator, field: string) => planned(f).first().locator('td[data-hubble-column="' + field + '"]');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const cameraRows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
const cameraCell = (f: FrameLocator, column: string) => cameraRows(f).first().locator('[data-column="' + column + '"]');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
const notSent = (f: FrameLocator) => f.locator('#hc-setup [data-action="toggle-pending-sends"]');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30', NAME = 'Stage RIO', SPARE = 'Unassigned RIO 1';
const UNDO = 'ControlOrMeta+z', REDO = 'ControlOrMeta+Shift+z';
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> }; actions: unknown[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await fleet(request)).find(device => device.config.Product.Serial === serial)!.config.Camera).map(camera => camera.Name).sort();
const everywhere = async (request: APIRequestContext) => Object.fromEntries(await Promise.all([RIO, MASTER, LEAF].map(async serial => [serial, await camerasOn(request, serial)])));
const writes = async (request: APIRequestContext) => (await fleet(request)).reduce((sum, device) => sum + device.actions.length, 0);
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(row(f, RIO)).toBeVisible();
  await f.locator('[data-action="refresh-all"]').click();
  await expect(box(f, RIO, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(boxName(f, RIO)).toHaveText(NAME);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  return f;
}
async function openPanel(f: FrameLocator) {
  if (await panel(f).isHidden()) await notSent(f).click();
  await expect(panel(f)).toBeVisible();
}
/** The name is a device that isn't here yet with what the box had, the camera waits on it, and the box is a spare. */
async function expectOff(f: FrameLocator, request: APIRequestContext) {
  await expect(planned(f)).toHaveCount(1);
  await expect(planned(f).first()).toHaveAttribute('data-device-blank', 'RIO');
  await expect(plannedCell(f, 'name')).toHaveText(NAME);
  await expect(plannedCell(f, 'row')).toHaveText('1');
  await expect(plannedCell(f, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(plannedCell(f, 'status')).toHaveText('Planned');
  await expect(plannedCell(f, 'serial')).toHaveText('');
  await expect(plannedCell(f, 'cameras')).toContainText('1');
  // The box is still on Devices, a spare with the next number, and its LAN IP is on its way off.
  await expect(boxName(f, RIO)).toHaveText(SPARE);
  await expect(box(f, RIO, 'row')).toHaveText('2');
  await expect(box(f, RIO, 'serial')).toHaveText(RIO);
  await expect(row(f, RIO).locator('td[data-device-column="lan1"] .hc-device-removing')).toHaveText('10.20.101.200');
  // The camera is one row in the project, on the name.
  await expect(cameraRows(f)).toHaveCount(1);
  await expect(cameraCell(f, 'sourceType')).toHaveText('RIO');
  await expect(cameraCell(f, 'source')).toHaveText(NAME);
  await settled(request);
  const plan = await savedPlan(request);
  expect(plan.blankDevices.map((blank: any) => [blank.kind, blank.number, blank.name, blank.lan])).toEqual([['RIO', 1, NAME, '10.20.101.200/16']]);
}
async function expectOn(f: FrameLocator) {
  await expect(planned(f)).toHaveCount(0);
  await expect(boxName(f, RIO)).toHaveText(NAME);
  await expect(box(f, RIO, 'row')).toHaveText('1');
  await expect(box(f, RIO, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(row(f, RIO).locator('td[data-device-column="lan1"]')).not.toHaveClass(/hc-changed/);
  await expect(cameraRows(f)).toHaveCount(1);
  await expect(cameraCell(f, 'source')).toHaveText(NAME);
}

test('Delete on a RIO’s Serial takes the box off its name; the camera’s delete waits under Not sent, and Send deletes it on the box and where REMI sent it', async ({ page, request }) => {
  const f = await open(page, request);
  const before = await writes(request), held = await everywhere(request);
  expect(held[RIO]).toEqual(['Wide']);
  await expect(box(f, RIO, 'serial')).toHaveAttribute('data-hubble-tip', /deleted from the box and from where REMI sent them when you press Send/);
  await box(f, RIO, 'serial').click({ position: { x: 6, y: 6 } });
  await page.keyboard.press('Delete');
  await expectOff(f, request);
  await expect(f.locator('[data-hubble-toasts]')).toContainText(RIO + ' taken off ' + NAME);
  await expect(f.locator('[data-hubble-toasts]')).toContainText('deleted from the box and from where REMI sent it when you press Send');
  // Nothing has reached a box: it is all under Not sent.
  expect(await writes(request)).toBe(before);
  expect(await everywhere(request)).toEqual(held);
  await page.keyboard.press(UNDO);
  await expectOn(f);
  await page.keyboard.press(REDO);
  await expectOff(f, request);
  expect(await writes(request)).toBe(before);
  await openPanel(f);
  await expect(panel(f)).toContainText('Delete camera');

  // Send: the camera is gone from the RIO and from every controller REMI sent it to, and the name still waits.
  await openPanel(f);
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect.poll(() => everywhere(request)).toEqual({ [RIO]: [], [MASTER]: held[MASTER].filter((name: string) => name !== 'Wide'), [LEAF]: held[LEAF].filter((name: string) => name !== 'Wide') });
  await expect(planned(f)).toHaveCount(1);
  await expect(cameraRows(f)).toHaveCount(1);
  await expect(cameraCell(f, 'source')).toHaveText(NAME);
});

test('Not here yet in the Serial list does the same, and Undo on the toast puts the box back with nothing sent', async ({ page, request }) => {
  const f = await open(page, request);
  const before = await writes(request);
  await box(f, RIO, 'serial').click({ position: { x: 4, y: 6 } });
  await page.keyboard.press('Enter');
  const list = f.getByRole('dialog', { name: 'Select Serial' });
  await expect(list.getByRole('option')).toHaveText([RIO, 'Not here yet']);
  await list.getByRole('option', { name: 'Not here yet', exact: true }).click();
  await expectOff(f, request);
  await f.locator('[data-hubble-toasts]').getByRole('button', { name: 'Undo' }).click();
  await expectOn(f);
  await settled(request);
  expect((await savedPlan(request)).blankDevices ?? []).toEqual([]);
  expect(await writes(request)).toBe(before);
});

test('the box given the name again before Send is back on it: nothing is deleted or made', async ({ page, request }) => {
  const f = await open(page, request);
  const before = await writes(request), held = await everywhere(request);
  await box(f, RIO, 'serial').click({ position: { x: 6, y: 6 } });
  await page.keyboard.press('Backspace');
  await expectOff(f, request);
  // Reopened, it is all as it was left: the name, the spare and the delete that waits.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expectOff(f, request);
  // Its name typed on the spare makes it that device again.
  await box(f, RIO, 'name').click();
  await page.keyboard.type(NAME);
  await page.keyboard.press('Enter');
  await expectOn(f);
  await expect(f.locator('.hc-takeover-review')).toHaveCount(0);
  await settled(request);
  expect(await writes(request)).toBe(before);
  expect(await everywhere(request)).toEqual(held);
});

test('an RCP’s Serial is as it was: read-only, and Delete does nothing', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(box(f, MASTER, 'serial')).not.toHaveAttribute('data-hubble-tip', /.+/);
  await box(f, MASTER, 'serial').click({ position: { x: 6, y: 6 } });
  await page.keyboard.press('Delete');
  await expect(box(f, MASTER, 'serial')).toHaveText(MASTER);
  await expect(planned(f)).toHaveCount(0);
});
