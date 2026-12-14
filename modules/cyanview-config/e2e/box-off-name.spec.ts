import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';

// A box comes off its name on Devices (asked Dec 14, 2026: "i need to be about to delete a Rio from a Roi Name which
// would then delete it from the camera its attached to, when deleting the rio form the rio name, we have to say its a
// local change", "our RIO names should stay the same and rios are attached to them"). Delete on a device's Serial, or
// Not here yet in its list, takes the box off: the name stays as a device that isn't here yet with its number, LAN IP
// and cameras, nothing is sent to the box, and ⌘Z puts it back. Each test presses real keys and a real pointer on the
// preview's simulated rig: Stage RIO (CY-RIO-1-10) with camera 1 Wide, Master RCP (CY-RCP-1-20) and Downstream RCP
// (CY-RCP-1-30). No physical Cyanview device was used.
const ui = (page: Page) => page.frameLocator('iframe');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const row = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
const box = (f: FrameLocator, id: string, field: string) => sheet(f).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
const planned = (f: FrameLocator) => sheet(f).locator('tr[data-device-blank]');
const plannedCell = (f: FrameLocator, field: string) => planned(f).first().locator('td[data-hubble-column="' + field + '"]');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const cameraCell = (f: FrameLocator, column: string) => setup(f).locator('tbody tr[data-id]').first().locator('[data-column="' + column + '"]');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20';
const UNDO = 'ControlOrMeta+z', REDO = 'ControlOrMeta+Shift+z';
type Device = { actions: unknown[] };
const writes = async (request: APIRequestContext) => ((await (await request.get('/__inspect')).json()).fleet as Device[]).reduce((sum, device) => sum + device.actions.length, 0);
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
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  return f;
}
/** The name is a device that isn't here yet, with what the box had, and the camera waits on it. */
async function expectOff(f: FrameLocator, request: APIRequestContext, name: string) {
  await expect(row(f, RIO)).toHaveCount(0);
  await expect(planned(f)).toHaveCount(1);
  await expect(planned(f).first()).toHaveAttribute('data-device-blank', 'RIO');
  await expect(plannedCell(f, 'name')).toHaveText(name);
  await expect(plannedCell(f, 'row')).toHaveText('1');
  await expect(plannedCell(f, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(plannedCell(f, 'status')).toHaveText('Planned');
  await expect(plannedCell(f, 'serial')).toHaveText('');
  await expect(plannedCell(f, 'cameras')).toContainText('1');
  await expect(cameraCell(f, 'sourceType')).toHaveText('RIO');
  await expect(cameraCell(f, 'source')).toHaveText(name);
  await settled(request);
  const plan = await savedPlan(request);
  expect(plan.devices.map((device: any) => device.serial)).not.toContain(RIO);
  expect(plan.blankDevices.map((blank: any) => [blank.kind, blank.number, blank.name, blank.lan])).toEqual([['RIO', 1, name, '10.20.101.200/16']]);
}
async function expectOn(f: FrameLocator, name: string) {
  await expect(planned(f)).toHaveCount(0);
  await expect(box(f, RIO, 'name')).toContainText(name);
  await expect(box(f, RIO, 'serial')).toHaveText(RIO);
  await expect(cameraCell(f, 'source')).toHaveText(name);
}

test('Delete on a RIO’s Serial takes the box off its name: the name and its camera stay, nothing is sent, and ⌘Z puts it back', async ({ page, request }) => {
  const f = await open(page, request);
  const name = (await box(f, RIO, 'name').locator('.hc-device-name').textContent())!;
  const before = await writes(request);
  await expect(box(f, RIO, 'serial')).toHaveAttribute('data-hubble-tip', /A change in Hubble only: nothing is sent to the box/);
  await box(f, RIO, 'serial').click();
  await page.keyboard.press('Delete');
  await expectOff(f, request, name);
  // It says it is a change in Hubble only, and nothing waits to be sent.
  await expect(f.locator('[data-hubble-toasts]')).toContainText(RIO + ' taken off ' + name);
  await expect(f.locator('[data-hubble-toasts]')).toContainText('A change in Hubble only: nothing is sent to the box');
  expect(await writes(request)).toBe(before);
  // The Master RCP's row is as it was.
  await expect(box(f, MASTER, 'serial')).toHaveText(MASTER);

  await page.keyboard.press(UNDO);
  await expectOn(f, name);
  await settled(request);
  expect((await savedPlan(request)).blankDevices ?? []).toEqual([]);
  await page.keyboard.press(REDO);
  await expectOff(f, request, name);
  await page.keyboard.press(UNDO);
  await expectOn(f, name);
  expect(await writes(request)).toBe(before);
});

test('Not here yet in the Serial list does the same, and Undo on the toast puts the box back', async ({ page, request }) => {
  const f = await open(page, request);
  const name = (await box(f, RIO, 'name').locator('.hc-device-name').textContent())!;
  const before = await writes(request);
  await box(f, RIO, 'serial').click({ position: { x: 4, y: 6 } });
  await page.keyboard.press('Enter');
  const list = f.getByRole('dialog', { name: 'Select Serial' });
  await expect(list.getByRole('option')).toHaveText([RIO, 'Not here yet']);
  await list.getByRole('option', { name: 'Not here yet', exact: true }).click();
  await expectOff(f, request, name);
  await f.locator('[data-hubble-toasts]').getByRole('button', { name: 'Undo' }).click();
  await expectOn(f, name);
  expect(await writes(request)).toBe(before);
});

test('the same box given the name again finds its camera: no question, and nothing is deleted or made on it', async ({ page, request }) => {
  const f = await open(page, request);
  const name = (await box(f, RIO, 'name').locator('.hc-device-name').textContent())!;
  const cameraName = (await cameraCell(f, 'name').textContent())!;
  const before = await writes(request);
  await box(f, RIO, 'serial').click();
  await page.keyboard.press('Backspace');
  await expectOff(f, request, name);
  // Reopened, the name still waits with its camera: it is saved as any device that isn't here yet.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expectOff(f, request, name);

  await f.getByRole('combobox', { name: 'Network range', exact: true }).selectOption({ label: '10.192.0.0/16' });
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  const found = f.locator('tr.hc-device-found[data-device-found="' + RIO + '"]');
  await expect(found).toHaveCount(1);
  await found.getByRole('combobox', { name: 'Use ' + RIO + ' as', exact: true }).selectOption({ index: 1 });
  await expectOn(f, name);
  await expect(f.locator('.hc-takeover-review')).toHaveCount(0);
  await expect(cameraCell(f, 'name')).toHaveText(cameraName);
  await expect(setup(f).locator('tbody tr[data-id]')).toHaveCount(1);
  await settled(request);
  // No camera was deleted or made on the box.
  const actions = ((await (await request.get('/__inspect')).json()).fleet as { actions: any[] }[]).flatMap(device => device.actions).slice(before);
  expect(actions.filter(action => /camera|element/i.test(JSON.stringify(action)))).toEqual([]);
});

test('the Master RCP taken off its name is still the master, not here yet, and ⌘Z puts its box back', async ({ page, request }) => {
  const f = await open(page, request);
  const name = (await box(f, MASTER, 'name').locator('.hc-device-name').textContent())!;
  const picker = f.getByRole('combobox', { name: 'Master RCP', exact: true });
  await picker.selectOption({ label: name });
  await expect(box(f, MASTER, 'name').locator('[data-master-mark]')).toHaveCount(1);
  await box(f, MASTER, 'serial').click();
  await page.keyboard.press('Delete');
  await expect(row(f, MASTER)).toHaveCount(0);
  const waiting = sheet(f).locator('tr[data-device-blank="RCP"]');
  await expect(waiting).toHaveCount(1);
  await expect(waiting.locator('.hc-device-name')).toHaveText(name);
  await expect(waiting.locator('[data-master-mark]')).toHaveCount(1);
  await expect(picker.locator('option:checked')).toContainText(name);
  await page.keyboard.press(UNDO);
  await expect(waiting).toHaveCount(0);
  await expect(box(f, MASTER, 'name').locator('[data-master-mark]')).toHaveCount(1);
});
