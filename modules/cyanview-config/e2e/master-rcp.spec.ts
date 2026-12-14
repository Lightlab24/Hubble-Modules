import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';
import { typeInCell } from './sheet-cells.js';
import { chosen } from './guide-controls.js';

// The project's Master RCP is picked in the header, on every tab, and saved with the plan. Keys whose Cyanview
// Controller is Master RCP go to it (covered against the worker in test/control.test.ts). These pick it with real
// clicks and keys on the preview's rig: a RIO named Stage RIO and two RCPs named Master RCP and Downstream RCP.
const ui = (page: Page) => page.frameLocator('iframe');
// The picker is a plain select, which opens Hubble's list.
const picker = (f: FrameLocator) => f.getByRole('combobox', { name: 'Master RCP', exact: true });
const shown = (f: FrameLocator) => chosen(picker(f));
const deviceRow = (f: FrameLocator, serial: string) => f.locator('tr[data-device-row="' + serial + '"]');
const mark = (f: FrameLocator, serial: string) => deviceRow(f, serial).locator('[data-master-mark]');
const RIO = 'CY-RIO-1-10', FIRST = 'CY-RCP-1-20', SECOND = 'CY-RCP-1-30';
const savedMaster = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan?.master;

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}
async function pick(f: FrameLocator, name: string) {
  await picker(f).selectOption({ label: name });
}

test('nothing is the master until one is picked, and the list offers RCPs and Gateways, never a RIO', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(shown(f)).toHaveText('Not set');
  await expect(f.locator('[data-master-mark]')).toHaveCount(0);
  expect(await savedMaster(request)).toBeUndefined();
  await expect(picker(f).locator('option')).toHaveText(['Not set', 'Master RCP', 'Downstream RCP']);
  await picker(f).selectOption({ label: 'Downstream RCP' });
  // The pick shows at once, in the header and on the controller's row of the Devices sheet.
  await expect(shown(f)).toHaveText('Downstream RCP');
  await expect(mark(f, SECOND)).toHaveText('Master');
  await expect(f.locator('[data-master-mark]')).toHaveCount(1);
  // The mark is not part of the name: the cell still holds only the name.
  await expect(deviceRow(f, SECOND).locator('.hc-device-name')).toHaveText('Downstream RCP');
  await expect.poll(() => savedMaster(request)).toEqual({ id: SECOND, autoAdd: false });
  // It is in the header of every tab: Configuration, Panel settings, Firmware, Support capture, Defaults and Projects.
  for (const tab of ['setup', 'panel', 'firmware', 'capture', 'defaults', 'projects']) {
    await f.locator('[data-tab="' + tab + '"]').click();
    await expect(picker(f)).toBeVisible();
    await expect(shown(f)).toHaveText('Downstream RCP');
  }
});

test('the master is kept across a reload, follows a rename, and the keyboard picks it too', async ({ page, request }) => {
  const f = await open(page, request);
  await pick(f, 'Downstream RCP');
  await expect.poll(() => savedMaster(request)).toEqual({ id: SECOND, autoAdd: false });
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(shown(f)).toHaveText('Downstream RCP');
  await expect(mark(f, SECOND)).toBeVisible();
  // Renaming the controller on Devices renames it in the picker, and it is still the master.
  await typeInCell(deviceRow(f, SECOND).locator('td[data-hubble-column="name"]'), 'Truck RCP');
  await expect(shown(f)).toHaveText('Truck RCP');
  await expect.poll(() => savedMaster(request)).toEqual({ id: SECOND, autoAdd: false });
  // Arrow keys and Enter in the list.
  await picker(f).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(shown(f)).toHaveText('Master RCP');
  await expect(mark(f, FIRST)).toBeVisible();
  await expect(mark(f, SECOND)).toHaveCount(0);
  await expect.poll(() => savedMaster(request)).toEqual({ id: FIRST, autoAdd: false });
  // Not set takes it away again.
  await pick(f, 'Not set');
  await expect(shown(f)).toHaveText('Not set');
  await expect(f.locator('[data-master-mark]')).toHaveCount(0);
  await expect.poll(() => savedMaster(request)).toEqual({ id: '', autoAdd: false });
});

test('a master taken off the Devices list reads Not set, and is the master again when its removal is undone', async ({ page, request }) => {
  const f = await open(page, request);
  await pick(f, 'Downstream RCP');
  await expect(mark(f, SECOND)).toBeVisible();
  await deviceRow(f, SECOND).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, SECOND)).toHaveCount(0);
  await expect(shown(f)).toHaveText('Not set');
  await expect(picker(f).locator('option')).toHaveText(['Not set', 'Master RCP']);
  await page.keyboard.press('Escape');
  await f.locator('#hc-setup [data-action="undo-remove-device"]').click();
  await expect(deviceRow(f, SECOND)).toHaveCount(1);
  await expect(shown(f)).toHaveText('Downstream RCP');
  await expect(mark(f, SECOND)).toBeVisible();
});

test('the pick shows before its save lands, a second pick is taken while the first is held, and a failed save says so', async ({ page, request }) => {
  const f = await open(page, request);
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await pick(f, 'Downstream RCP');
  await expect(shown(f)).toHaveText('Downstream RCP');
  await expect(mark(f, SECOND)).toBeVisible();
  // The first save is still held; a second pick is taken and shown all the same.
  await pick(f, 'Master RCP');
  await expect(shown(f)).toHaveText('Master RCP');
  await expect(mark(f, FIRST)).toBeVisible();
  expect(await savedMaster(request)).toBeUndefined();
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  await expect.poll(() => savedMaster(request)).toEqual({ id: FIRST, autoAdd: false });
  // A save that fails says why, as any change on this page does. The pick stays on screen and goes with the next save.
  await request.post('/__simulate', { data: { failPlanWrite: true } });
  await pick(f, 'Downstream RCP');
  await expect(f.locator('[data-hubble-toasts]')).toContainText('Simulated storage failure');
  await expect(shown(f)).toHaveText('Downstream RCP');
  expect(await savedMaster(request)).toEqual({ id: FIRST, autoAdd: false });
  await typeInCell(deviceRow(f, FIRST).locator('td[data-hubble-column="name"]'), 'Stage RCP');
  await expect.poll(() => savedMaster(request)).toEqual({ id: SECOND, autoAdd: false });
});

test('a second window follows the master picked in the first', async ({ page, request, context }) => {
  const f = await open(page, request);
  const other = await context.newPage();
  await other.goto('/');
  const g = ui(other);
  await expect(g.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(shown(g)).toHaveText('Not set');
  await pick(f, 'Downstream RCP');
  await expect(shown(g)).toHaveText('Downstream RCP');
  await expect(mark(g, SECOND)).toBeVisible();
  // And the other way.
  await pick(g, 'Master RCP');
  await expect(shown(f)).toHaveText('Master RCP');
  await expect(mark(f, FIRST)).toBeVisible();
  await other.close();
});
