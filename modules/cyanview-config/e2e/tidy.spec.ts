import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { chosen, pickChoice } from './guide-controls.js';
import { cameraRow } from './sheet-cells.js';

// The tidied page: a camera count instead of Add camera, no sheet tabs, Hubble's own lists instead
// of system menus, Add and Add all for found devices, Clear all on each controller, a small Pending
// sends that never opens by itself, and Hubble's zoom control on every sheet (⌘+, ⌘− and ⌘0 are HubDash's window zoom).
const ui = (page: Page) => page.frameLocator('iframe');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30';
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const setupRows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
// A sheet's camera count in its toolbar strip is Hubble's stepper, mounted where the page names it.
const count = (f: FrameLocator, id = '__camera-setup__') => f.locator('[data-control="camera-count"][data-control-id="' + id + '"]');
const more = (f: FrameLocator, id = '__camera-setup__') => count(f, id).getByRole('button', { name: 'Increase Cameras', exact: true });
const pendingButton = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]');
const quickSend = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) .hc-toolbar [data-action="send-all-pending-quick"]');
const deviceRow = (f: FrameLocator, id: string) => f.locator('[data-role="device-sheet"] tr[data-device-row="' + id + '"]');
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as { config: { Camera: Record<string, { Name: string }> }; actions: unknown[] }[];
const names = (rows: Locator) => rows.locator('[data-field="name"]').evaluateAll(list => list.map(input => (input as HTMLElement).innerText.trim()));

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}

test('the camera count adds rows at the end and takes them off the end, and nothing is sent', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await showSetup(f);
  const before = (await fleet(request)).map(device => device.actions.length);
  await expect(count(f).locator('input')).toHaveValue('2');
  await more(f).click();
  await more(f).click();
  await expect(count(f).locator('input')).toHaveValue('4');
  await expect(setupRows(f)).toHaveCount(4);
  // Numbered on from the highest camera, with no model chosen: a new camera doesn't copy the last one's (Dec 4, 2026).
  expect(await names(setupRows(f))).toEqual(['Wide', 'Jib', 'Camera 8', 'Camera 9']);
  await expect(setupRows(f).nth(3).locator('[data-column="model"]')).toContainText('Choose model');
  // Typing a lower number takes off the rows that were never sent and stops at the first camera that is on a device:
  // the count doesn't delete that one, the bin on its row does, and a toast says so.
  await count(f).locator('input').fill('1');
  await count(f).locator('input').press('Enter');
  await expect(setupRows(f)).toHaveCount(2);
  await expect(setup(f).locator('tbody tr.hc-remove-staged')).toHaveCount(0);
  await expect(f.locator('[data-hubble-toasts]')).toContainText('Camera 7 is on Master RCP. Delete it with the bin on its row, which asks where.');
  await expect(count(f).locator('input')).toHaveValue('2');
  // Nothing waits, so Pending sends says 0 and stays shut, and Send all stays in its place, greyed out.
  await expect(pendingButton(f)).toHaveAttribute('data-hubble-count', '0');
  await expect(quickSend(f)).toHaveText('Send all');
  await expect(quickSend(f)).toBeDisabled();
  await expect(f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])')).toBeHidden();
  // A controller's own count still marks a camera that is on it for delete.
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  const card = f.locator('[data-controller="' + MASTER + '"]');
  if (!await count(f, MASTER).isVisible()) await card.locator('[data-action="toggle-controller"]').click();
  await expect(count(f, MASTER).locator('input')).toHaveValue('1');
  await count(f, MASTER).locator('input').fill('0');
  await count(f, MASTER).locator('input').press('Enter');
  await expect(card.locator('tbody tr.hc-remove-staged')).toHaveCount(1);
  await expect(card.locator('tbody tr.hc-remove-staged [data-field="name"]')).toHaveText('Jib');
  await expect(count(f, MASTER).locator('input')).toHaveValue('0');
  // Pending sends says so in its button and stays shut.
  await expect(pendingButton(f)).toHaveAttribute('data-hubble-count', '1');
  await expect(quickSend(f)).toHaveText('Send all');
  await expect(quickSend(f)).toHaveAttribute('aria-label', 'Send 1 change');
  await expect(f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])')).toBeHidden();
  // Raising it again brings the marked camera back before making a new one.
  await more(f, MASTER).click();
  await expect(card.locator('tbody tr.hc-remove-staged')).toHaveCount(0);
  await expect(card.locator('tbody tr[data-id]')).toHaveCount(1);
  await expect(pendingButton(f)).toHaveAttribute('data-hubble-count', '0');
  // Send all stays in its place, greyed out, when nothing waits.
  await expect(quickSend(f)).toBeDisabled();
  // A camera deleted from Hubble with the bin on its row stays deleted; raising the count makes a new row instead,
  // numbered on from the cameras still in the workspace.
  await showSetup(f);
  await expect(setupRows(f)).toHaveCount(2);
  await cameraRow(setup(f), 'Jib').locator('[data-action="delete-camera-row"]').click();
  const dialog = f.getByRole('dialog', { name: 'Delete camera 7 · Jib?' });
  await expect(dialog.getByRole('radio', { name: /^Delete from Hubble only/ })).toBeChecked();
  await dialog.getByRole('button', { name: 'Delete from Hubble', exact: true }).click();
  await expect(count(f).locator('input')).toHaveValue('1');
  await more(f).click();
  expect(await names(setupRows(f))).toEqual(['Wide', 'Camera 2']);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);
});

test('the camera count on a controller adds rows there, and Clear all cameras asks first', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await f.locator('[data-tab="setup"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  const card = f.locator('[data-controller="' + MASTER + '"]');
  if (!await count(f, MASTER).isVisible()) await card.locator('[data-action="toggle-controller"]').click();
  await expect(count(f, MASTER).locator('input')).toHaveValue('1');
  await more(f, MASTER).click();
  await expect(card.locator('tbody tr[data-id]')).toHaveCount(2);
  await expect(card.locator('tbody tr[data-id]').nth(1).locator('[data-field="number"]')).toHaveText('8');
  // No sheet tabs and no footer under a controller's sheet.
  await expect(card.locator('.hc-sheet-tabs, [data-camera-sheets], .hc-controller-bottom')).toHaveCount(0);
  await expect(card.getByRole('tab')).toHaveCount(0);
  await card.getByRole('button', { name: 'Clear all cameras' }).click();
  // The same question as Clear all on the Devices row: nothing here was set up outside Hubble, so All cameras.
  const dialog = f.getByRole('dialog', { name: 'Clear cameras on Master RCP?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('radio', { name: /^All cameras, yours too/ })).toBeChecked();
  await expect(dialog.locator('.hc-device-clear-list')).toContainText('Cameras 7 and 8 · yours');
  // Camera 7 is on Master RCP. Camera 8 was only just added here and never sent, so there is nothing of it to delete.
  await expect(dialog.locator('[data-hubble-dialog-actions] button').last()).toHaveText('Clear 1 camera');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // The REMI panel opens from its own button now that there's no Add camera menu.
  await card.getByRole('button', { name: 'REMI cameras' }).click();
  await expect(card.locator('[data-remi-panel]')).toBeVisible();
});

test('lists are plain selects that open Hubble’s list, and a choice made with the keyboard reaches the page', async ({ page, request }) => {
  const f = await open(page, request);
  await f.locator('[data-tab="setup"]').click();
  const range = f.getByRole('combobox', { name: 'Network range', exact: true });
  await expect(range).toBeVisible();
  await expect(chosen(range)).toHaveText('Choose a network…');
  await expect(range).toHaveCSS('appearance', 'base-select');
  await expect(f.locator('[data-role="scan-bar"] [data-action="scan"]')).toBeDisabled();
  await expect(range.locator('option')).toHaveText(['Choose a network…', '10.192.0.0/16', '10.20.0.0/16', 'Custom range…']);
  // Space opens Hubble's list (as Arrow Down and a click do), the arrow keys move in it and Enter chooses.
  await range.focus();
  await page.keyboard.press('Space');
  await expect.poll(() => range.evaluate(select => select.matches(':open'))).toBe(true);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => range.evaluate(select => select.matches(':open'))).toBe(false);
  await expect(range).toHaveValue('10.192.0.0/16');
  await expect(chosen(range)).toHaveText('10.192.0.0/16');
  await expect(f.locator('[data-role="scan-bar"] [data-action="scan"]')).toBeEnabled();
  // Escape puts an open list away without choosing.
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => range.evaluate(select => select.matches(':open'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => range.evaluate(select => select.matches(':open'))).toBe(false);
  await expect(range).toHaveValue('10.192.0.0/16');
});

test('found devices list as rows with their own Add, and Add all takes every one', async ({ page, request }) => {
  const f = await open(page, request);
  await f.locator('[data-tab="setup"]').click();
  await deviceRow(f, RIO).getByRole('button', { name: /Remove Stage RIO/ }).click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-row]')).toHaveCount(2);
  await f.locator('[data-role="scan-range"]').selectOption('10.192.0.0/16');
  await f.locator('[data-role="scan-bar"] [data-action="scan"]').click();
  const found = f.locator('[data-role="device-sheet"] tr[data-device-found]');
  await expect(found).toHaveCount(1);
  await expect(found).toContainText(RIO);
  await expect(f.locator('[data-role="found-summary"]')).toHaveText('1 found');
  await expect(f.locator('[data-action="add-all-found"]')).toHaveText('Add all 1');
  // No ticks to pick from any more.
  await expect(f.locator('input[data-select-found]')).toHaveCount(0);
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-row]')).toHaveCount(3);
  await expect(found).toHaveCount(0);
  await expect(f.locator('[data-action="add-all-found"]')).toBeHidden();
  // Taken off again and added from its own row.
  await deviceRow(f, RIO).locator('[data-action="remove-device"]').click();
  await f.locator('[data-role="scan-bar"] [data-action="scan"]').click();
  await expect(found).toHaveCount(1);
  // Taken off once, it is a saved device now. It lists under the name the device reports, not one kept from before.
  await expect(found).not.toContainText('Stage RIO');
  await found.getByRole('button', { name: /^Add / }).click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-row]')).toHaveCount(3);
});

test('the remove button sits beside the name on Devices, as on the camera sheets', async ({ page, request }) => {
  const f = await open(page, request);
  await f.locator('[data-tab="setup"]').click();
  const cells = await deviceRow(f, MASTER).locator('td').evaluateAll(list => list.slice(0, 3).map(cell => (cell as HTMLElement).dataset.deviceColumn));
  expect(cells).toEqual(['row', 'name', 'remove']);
});

// ⌘+, ⌘− and ⌘0 zoom HubDash's whole window and never reach the page (owner decision 10), so the page has no key of its
// own for them: a press changes no sheet's text and saves nothing. Each sheet zooms with Hubble's control instead.
test('⌘+, ⌘− and ⌘0 are not the page’s: every sheet keeps its text size, and each has Hubble’s zoom control', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  await f.locator('#hc-setup [data-hubble-strip="toolbar"]').first().click({ position: { x: 600, y: 10 } });
  const saves = (await (await request.get('/__inspect')).json()).planSaves;
  for (const key of ['Meta+Equal', 'Meta+Equal', 'Meta+Minus', 'Meta+Digit0']) await page.keyboard.press(key);
  // The size Hubble draws a sheet's cells at, from the size the page keeps (followSheetTextSize).
  const size = (id: string) => f.locator('table[data-camera-device="' + id + '"] td[data-hubble-row][data-hubble-column]').first().evaluate(cell => getComputedStyle(cell).fontSize);
  await expect.poll(() => size('__camera-setup__')).toBe('13px');
  await expect(f.getByText(/^Text size/)).toHaveCount(0);
  expect((await (await request.get('/__inspect')).json()).planSaves).toBe(saves);
  // Configuration has two sheets, so two zoom controls: the cameras' on the toolbar and the devices' on the Devices line.
  const zooms = [f.locator('#hc-setup .cv-part-head[data-part-head="cameras"] [data-sheet-zoom="__camera-setup__"]'), f.locator('#hc-setup .cv-part-head[data-part-head="devices"] [data-sheet-zoom="devices"]')];
  for (const zoom of zooms) {
    await expect(zoom).toHaveAttribute('role', 'group');
    await expect(zoom).toHaveAttribute('aria-label', 'Zoom');
    await expect(zoom.getByRole('button')).toHaveCount(3);
  }
  await expect(f.locator('#hc-setup [data-sheet-zoom]')).toHaveCount(2);
  await f.locator('[data-tab="setup"]').click();
  await expect.poll(() => size('__camera-setup__')).toBe('13px');
  for (const zoom of zooms) await expect(zoom.locator('[data-hubble-sheet-zoom-reset]')).toHaveText('100%');
});
