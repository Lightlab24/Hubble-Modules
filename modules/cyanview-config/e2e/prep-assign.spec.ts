import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { choose, chosen, oneMoreCamera, prepModeSwitch, setPrepMode } from './guide-controls.js';
import { cellChoices, retypeCell, typeInCell } from './sheet-cells.js';

// A device that isn't here yet, for the camera it serves (0.5.4). In Prep mode, Not here yet asks which camera the RIO or
// RCP is for and takes its number, name and LAN IP from Defaults; the Cameras column on Devices picks cameras for a
// device afterwards; a box's IP typed before it answers is kept and taken over once it does. All with real clicks and
// keys on the preview's simulated controllers.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const cameraCell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const deviceRow = (f: FrameLocator, id: string) => f.locator('tr[data-device-row="' + id + '"]');
const blankRows = (f: FrameLocator) => f.locator('tr[data-device-blank]');
// The Devices sheet is Hubble's: a cell holds its value as text, and a device's Cameras are Hubble's multi-choice cell,
// whose list (check circles) opens with Enter on the cell. A name's words are its own, apart from the Master tag.
const blankRow = (f: FrameLocator, name: string) => blankRows(f).filter({ has: f.locator('.hc-device-name', { hasText: new RegExp('^' + name + '$') }) });
const deviceCell = (row: Locator, field: string) => row.locator('td[data-hubble-column="' + field + '"]');
const deviceText = (row: Locator, field: string) => field === 'name' ? deviceCell(row, field).locator('.hc-device-name') : deviceCell(row, field);
const pick = (row: Locator) => deviceCell(row, 'cameras');
async function openPick(row: Locator) {
  await pick(row).click();
  await row.page().keyboard.press('Enter');
}
// Hubble's toasts stack, a failure card above the pill, so a message is found by its words.
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast-title]');
const STAGE_RIO = 'CY-RIO-1-10', DOWNSTREAM = 'CY-RCP-1-30';
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, defaults: true, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await setPrepMode(f, true);
  await expect(prepModeSwitch(f)).toHaveAttribute('aria-checked', 'true');
  return f;
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
const showDevices = (f: FrameLocator) => f.locator('[data-tab="devices"]').click();
// New cameras on Camera Configuration, on the master or with no Source, numbered 2, 3, …
async function addCameras(f: FrameLocator, count: number) {
  await showSetup(f);
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  for (let index = 0; index < count; index++) await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(before + count);
  await showDevices(f);
}
const cameraRow = (f: FrameLocator, number: string) => setup(f).locator('xpath=.//tbody/tr[@data-id][.//*[@data-field="number"][normalize-space(.)="' + number + '"]]');
async function notHereYet(f: FrameLocator, kind: 'RCP' | 'RIO' | 'Gateway') {
  await choose(f, 'Add a device that isn’t here yet', kind);
  const dialog = f.getByRole('dialog', { name: 'Add ' + (kind === 'RCP' ? 'an RCP' : 'a ' + kind) + ' that isn’t here yet' });
  await expect(dialog).toBeVisible();
  return dialog;
}
// For camera is a plain select, which opens Hubble's list; each camera's note (where it is now) is drawn beside it.
const forCameraList = (dialog: Locator) => dialog.getByRole('combobox', { name: 'For camera', exact: true });
async function forCamera(dialog: Locator, f: FrameLocator, label: string | RegExp) {
  void f;
  const option = forCameraList(dialog).locator('option', { hasText: label }).first();
  await forCameraList(dialog).selectOption((await option.getAttribute('value'))!);
}
// Each option's words with its note, as Hubble's list shows them.
const forCameraOptions = (dialog: Locator) => forCameraList(dialog).locator('option').evaluateAll(list => list.map(option => ((option.textContent ?? '') + ' ' + ((option as HTMLElement).dataset.note ?? '')).trim()));
const line = (dialog: Locator, field: string) => dialog.locator('[data-blank-add-line="' + field + '"]');

test('Not here yet asks which camera the RIO is for, and takes its number, name and LAN IP from Defaults', async ({ page, request }) => {
  const f = await open(page, request);
  await addCameras(f, 2);
  const dialog = await notHereYet(f, 'RIO');
  // The first camera with no device of its own is picked, and everything follows its number.
  await expect(chosen(forCameraList(dialog))).toContainText('2 · ');
  await expect(dialog.locator('[data-blank-add-field="number"]')).toHaveValue('2');
  await expect(dialog.locator('[data-blank-add-field="name"]')).toHaveValue('Cam 2');
  await expect(dialog.locator('[data-blank-add-field="lan"]')).toHaveValue('10.20.101.102/16');
  await expect(line(dialog, 'name')).toHaveText('Defaults: Cam %number%');
  // The list says where each camera is now.
  expect(await forCameraOptions(dialog)).toEqual([expect.stringMatching(/^1 · Wide.*on Stage RIO$/), expect.stringMatching(/^2 · .*no Source$/), expect.stringMatching(/^3 · .*no Source$/), 'No camera yet']);
  await forCamera(dialog, f, /^3 · /);
  await expect(dialog.locator('[data-blank-add-field="number"]')).toHaveValue('3');
  await expect(dialog.locator('[data-blank-add-field="name"]')).toHaveValue('Cam 3');
  await expect(dialog.locator('[data-blank-add-field="lan"]')).toHaveValue('10.20.101.103/16');
  await dialog.getByRole('button', { name: 'Add Cam 3', exact: true }).click();
  await expect(dialog).toBeHidden();
  // The row is there with camera 3, and Camera Configuration says its Source isn't here yet. Nothing was sent.
  const row = blankRow(f, 'Cam 3');
  await expect(row).toHaveCount(1);
  await expect(pick(row)).toContainText('3 · ');
  await expect(toast(f).filter({ hasText: 'Cam 3 added for Camera 3. Nothing is sent: Cam 3 isn’t here yet.' }).last()).toContainText('Cam 3 added for Camera 3. Nothing is sent: Cam 3 isn’t here yet.');
  await showSetup(f);
  await expect(cameraCell(cameraRow(f, '3'), 'source')).toHaveText('Cam 3');
  await expect(cameraCell(cameraRow(f, '3'), 'source').locator('[data-later]')).toHaveAttribute('data-later', 'not here yet');
  const plan = await savedPlan(request);
  expect(plan.blankDevices.map((blank: any) => [blank.kind, blank.number, blank.name, blank.lan])).toEqual([['RIO', 3, 'Cam 3', '10.20.101.103/16']]);
});

test('a number another device already has means that device, and a taken LAN IP or box is refused under its field', async ({ page, request }) => {
  const f = await open(page, request);
  await addCameras(f, 2);
  // Cam 2 is added with no camera, as an older setup has them.
  let dialog = await notHereYet(f, 'RIO');
  await forCamera(dialog, f, 'No camera yet');
  await dialog.locator('[data-blank-add-field="number"]').fill('2');
  await dialog.getByRole('button', { name: 'Add Cam 2', exact: true }).click();
  expect(await cellChoices(pick(blankRow(f, 'Cam 2')))).toEqual([]);
  // Camera 2's RIO is then the one already there.
  dialog = await notHereYet(f, 'RIO');
  await expect(chosen(forCameraList(dialog))).toContainText('2 · ');
  await expect(line(dialog, 'number')).toHaveText('RIO 2 is Cam 2');
  await expect(dialog.locator('[data-blank-add-field="name"]')).toHaveJSProperty('readOnly', true);
  // A LAN IP another device has is refused, and the fields don't move when it says so.
  await forCamera(dialog, f, '3 · ');
  // Hubble's dialog arrives over 110ms; what must not move is measured once it has landed.
  await dialog.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))));
  const box = await dialog.locator('[data-blank-add-field="box"]').boundingBox();
  await dialog.locator('[data-blank-add-field="lan"]').fill('10.20.101.102/16');
  await expect(line(dialog, 'lan')).toHaveText('Already Cam 2’s LAN IP');
  await expect(dialog.locator('[data-hubble-dialog-actions] button').last()).toBeDisabled();
  expect(await dialog.locator('[data-blank-add-field="box"]').boundingBox()).toEqual(box);
  await dialog.locator('[data-blank-add-field="lan"]').fill('10.20.101.103/16');
  await expect(dialog.locator('[data-hubble-dialog-actions] button').last()).toBeEnabled();
  // So is a box that is already on Devices.
  await dialog.locator('[data-blank-add-field="box"]').fill('10.192.1.10');
  await expect(line(dialog, 'box')).toHaveText('That is Stage RIO, which is already on Devices');
  await expect(dialog.locator('[data-hubble-dialog-actions] button').last()).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  // Back to camera 2: Use Cam 2 ties it.
  dialog = await notHereYet(f, 'RIO');
  await dialog.getByRole('button', { name: 'Use Cam 2 for Camera 2', exact: true }).click();
  await expect(pick(blankRow(f, 'Cam 2'))).toContainText('2 · ');
  await expect(blankRows(f)).toHaveCount(1);
});

test('the Cameras column picks cameras afterwards: a RIO takes one and closes, an RCP takes several, and unticking sends one back', async ({ page, request }) => {
  const f = await open(page, request);
  await addCameras(f, 3);
  let dialog = await notHereYet(f, 'RIO');
  await forCamera(dialog, f, 'No camera yet');
  await dialog.locator('[data-blank-add-field="number"]').fill('3');
  await dialog.getByRole('button', { name: 'Add Cam 3', exact: true }).click();
  // A RIO's list starts with the camera of its number, and closes after a pick with the keyboard back on the cell
  // (Hubble's closeAfterPick, owner decision 18). Taking a camera off leaves it open for another.
  const rio = blankRow(f, 'Cam 3');
  await openPick(rio);
  const menu = f.locator('.hubble-multi-choice-editor');
  await expect(menu.getByRole('group').first()).toHaveAttribute('aria-label', 'Same number as Cam 3');
  await expect(menu.getByRole('option').first()).toContainText('3 · ');
  await menu.getByRole('option').first().click();
  await expect(pick(rio)).toContainText('3 · ');
  await expect(menu).toHaveCount(0);
  await expect(pick(rio)).toHaveAttribute('data-hubble-spreadsheet-active', 'true');
  await openPick(rio);
  await expect(menu.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await menu.getByRole('option').first().click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option').first()).toHaveAttribute('aria-selected', 'false');
  await menu.getByRole('option').first().click();
  await expect(menu).toHaveCount(0);
  await expect(pick(rio)).toContainText('3 · ');
  // An RCP takes several, with the keyboard too, and its list stays open.
  dialog = await notHereYet(f, 'RCP');
  await forCamera(dialog, f, 'No camera yet');
  await dialog.locator('[data-blank-add-field="name"]').fill('Truck RCP');
  await dialog.locator('[data-blank-add-field="name"]').press('Enter');
  const rcp = blankRow(f, 'Truck RCP');
  await openPick(rcp);
  await expect(menu.getByRole('group')).toHaveAttribute('aria-label', 'Cameras on Truck RCP · pick any number');
  // The keyboard picks: the arrows move, Space picks, and the list stays open for the next, which a press picks too.
  // (Keys first: after a press on a choice Hubble's list no longer hears Space, a kit bug reported with this change.)
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option', { name: /^2 · / })).toHaveAttribute('data-highlighted', 'true');
  await page.keyboard.press('Space');
  await expect(menu.getByRole('option', { name: /^2 · / })).toHaveAttribute('aria-selected', 'true');
  await menu.getByRole('option', { name: /^4 · / }).click();
  await expect(menu).toBeVisible();
  await expect(menu.locator('[aria-selected="true"]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect.poll(() => cellChoices(pick(rcp))).toHaveLength(2);
  await showSetup(f);
  await expect(cameraCell(cameraRow(f, '2'), 'source')).toHaveText('Truck RCP');
  await expect(cameraCell(cameraRow(f, '2'), 'source').locator('[data-later]')).toHaveAttribute('data-later', 'not here yet');
  // Unticking sends a camera back to the master.
  await showDevices(f);
  await openPick(rcp);
  await menu.getByRole('option', { name: /^2 · / }).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => cellChoices(pick(rcp))).toHaveLength(1);
  await showSetup(f);
  await expect(cameraCell(cameraRow(f, '2'), 'source')).toContainText('Master RCP');
  expect((await savedPlan(request)).blankDevices.find((blank: any) => blank.name === 'Truck RCP')).toBeTruthy();
});

test('a camera sent to a controller that is here waits there, and moves once the device it was given takes over', async ({ page, request }) => {
  const f = await open(page, request, { reachAll: true });
  // Downstream RCP is taken off the list, so it is an RCP that isn't here yet as far as the page knows.
  await deviceRow(f, DOWNSTREAM).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, DOWNSTREAM)).toHaveCount(0);
  // Wide is camera 1, sent to Stage RIO. An RCP for it waits for the box.
  const dialog = await notHereYet(f, 'RCP');
  await forCamera(dialog, f, '1 · Wide');
  // RCP 1 is the rig's Master RCP, which is here, so camera 1 would move to it: the dialog says so.
  await expect(line(dialog, 'number')).toHaveText('RCP 1 is Master RCP');
  await expect(line(dialog, 'camera')).toHaveText('Camera 1 moves from Stage RIO to Master RCP.');
  await dialog.locator('[data-blank-add-field="number"]').fill('3');
  await expect(line(dialog, 'camera')).toHaveText('Camera 1 is on Stage RIO, which is here. It stays there until RCP 3 is found.');
  await dialog.getByRole('button', { name: 'Add RCP 3 for Camera 1', exact: true }).click();
  const row = blankRow(f, 'RCP 3');
  await expect(pick(row)).toHaveText('1 · Wide');
  await expect(pick(deviceRow(f, STAGE_RIO))).toHaveText('1 · Wide');
  await showSetup(f);
  await expect(cameraCell(cameraRow(f, '1'), 'source')).toHaveText('Stage RIO');
  await expect(cameraCell(cameraRow(f, '1'), 'source').locator('[data-later]').first()).toHaveAttribute('data-later', 'moving to RCP 3');
  expect((await savedPlan(request)).cameras.find((camera: any) => camera.number === '1').moveTo).toMatch(/^blank-rcp-/);
  // The real RCP takes RCP 3 over by its IP, and Wide's move to it waits in Pending sends.
  await showDevices(f);
  await typeInCell(deviceCell(row, 'base'), '10.192.1.30');
  await expect(deviceRow(f, DOWNSTREAM)).toHaveCount(1);
  await expect(blankRows(f)).toHaveCount(0);
  await expect(deviceText(deviceRow(f, DOWNSTREAM), 'name')).toHaveText('RCP 3');
  await showSetup(f);
  await expect(cameraCell(cameraRow(f, '1'), 'source')).toHaveText('RCP 3');
  expect((await savedPlan(request)).cameras.find((camera: any) => camera.number === '1').moveTo).toBeUndefined();
});

test('a box’s IP typed before it answers is kept, and Refresh all takes the row over once it does', async ({ page, request }) => {
  const f = await open(page, request, { reachAll: true });
  await deviceRow(f, DOWNSTREAM).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, DOWNSTREAM)).toHaveCount(0);
  // The box is switched off, so nothing answers at its address yet.
  await request.post('/__simulate', { data: { power: { device: 2, on: false } } });
  const dialog = await notHereYet(f, 'RCP');
  await forCamera(dialog, f, 'No camera yet');
  await dialog.locator('[data-blank-add-field="number"]').fill('3');
  await dialog.locator('[data-blank-add-field="box"]').fill('10.192.1.30');
  await expect(line(dialog, 'box')).toHaveText('Hubble takes it over when that box answers there.');
  await dialog.getByRole('button', { name: 'Add RCP 3', exact: true }).click();
  const row = blankRow(f, 'RCP 3');
  await expect(row.locator('[data-device-column="status"]')).toHaveText('Not answering');
  await expect(deviceCell(row, 'base')).toHaveText('10.192.1.30');
  await expect(toast(f).filter({ hasText: 'Nothing answers at 10.192.1.30 yet. RCP 3 takes that box over when Refresh all or Discover finds it.' }).last()).toHaveText('Nothing answers at 10.192.1.30 yet. RCP 3 takes that box over when Refresh all or Discover finds it.');
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.[0]?.expect).toBe('10.192.1.30');
  // It is switched on, and Refresh all finds it there.
  await request.post('/__simulate', { data: { power: { device: 2, on: true } } });
  await f.locator('[data-action="refresh-all"]').first().click();
  await expect(deviceRow(f, DOWNSTREAM)).toHaveCount(1);
  await expect(blankRows(f)).toHaveCount(0);
  await expect(deviceText(deviceRow(f, DOWNSTREAM), 'name')).toHaveText('RCP 3');
  // Emptying an expected address forgets it.
  const again = await notHereYet(f, 'RIO');
  await forCamera(again, f, 'No camera yet');
  await again.locator('[data-blank-add-field="box"]').fill('10.192.1.77');
  await again.locator('[data-hubble-dialog-actions] button').last().click();
  const rio = blankRows(f).first();
  await expect(rio.locator('[data-device-column="status"]')).toHaveText('Not answering');
  await retypeCell(f, deviceCell(rio, 'base'), '');
  await expect(rio.locator('[data-device-column="status"]')).toHaveText('Not here yet');
  await expect.poll(async () => (await savedPlan(request)).blankDevices?.[0]?.expect).toBeUndefined();
});
