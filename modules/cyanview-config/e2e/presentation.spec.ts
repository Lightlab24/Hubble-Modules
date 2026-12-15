import { test, expect, type Page, type APIRequestContext, type Locator } from '@playwright/test';
import { pickChoice } from './guide-controls.js';
import { cellEditor, editCell } from './sheet-cells.js';
const frame = (page: Page) => page.frameLocator('iframe');
const inspect = async (request: APIRequestContext) => (await request.get('/__inspect')).json();
async function read(request: APIRequestContext) { return (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result; }
const saved = async (request: APIRequestContext) => (await read(request)).plan;
async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: true } });
  await page.goto('/'); const f = frame(page);
  await expect(f.locator('#cyanview-design')).toBeVisible();
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const group = f.locator('[data-controller="rcp1"]');
  await expect(group.getByRole('button', { name: 'Choose visible columns' })).toBeVisible();
  await expect.poll(async () => (await inspect(request)).planSavePending).toBe(0);
  return { f, group, sheet: group.getByRole('grid') };
}
async function menu(page: Page, group: Locator, query: string) {
  await group.getByRole('button', { name: 'Choose visible columns' }).click();
  const popup = frame(page).getByRole('menu');
  await popup.getByRole('searchbox', { name: 'Search columns' }).fill(query);
  return popup;
}
async function paint(page: Page, popup: Locator, release = true) {
  const a = (await popup.getByRole('menuitemcheckbox', { name: 'Motor ID', exact: true }).boundingBox())!;
  const b = (await popup.getByRole('menuitemcheckbox', { name: 'Closed', exact: true }).boundingBox())!;
  await page.mouse.move(a.x + 14, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + 14, b.y + b.height / 2, { steps: 12 });
  await expect(popup.locator('[data-visibility-kind="field"][data-visibility-preview="true"]')).toHaveCount(3);
  if (release) await page.mouse.up();
}
const edit = (group: Locator, row: string, value: string) => editCell(group.locator(`[data-hubble-row="${row}"][data-hubble-column="name"]`), value, 'Enter');
// The sheet's text size as the page hands it to Hubble, which draws the sheet at it (the page kit's sheet text size).
const textSize = (group: Locator) => group.getByRole('grid').evaluate(table => (table as HTMLElement).style.getPropertyValue('--hubble-sheet-text-size'));
const layout = async (request: APIRequestContext) => (await saved(request))?.uiState?.privateContent?.cameraLayouts?.rcp1;
// Hubble's Columns menu has two ticks per column since 2.3.1 beta 3: shown, and shown when collapsed.
// A drag across the first ticks shows or hides those columns; it saves them as this RCP's hidden columns.
const hidden = async (request: APIRequestContext) => (await saved(request))?.uiState?.privateContent?.hiddenCameraColumnsByDevice?.rcp1;
test('shared Columns paints one save and history step, cancels, searches and keeps group preferences independent', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { group, sheet } = await open(page, request);
  await expect(group.locator('[data-column="irisSummary"]')).toHaveCount(0);
  await group.getByRole('button', { name: 'Expand Iris', exact: true }).click();
  await expect(group.locator('[data-column="irisMotor"]').first()).toBeVisible();
  await expect.poll(async () => (await inspect(request)).planSavePending).toBe(0);
  const popup = await menu(page, group, 'Iris');
  const baseline = (await inspect(request)).planSaves;
  // Held down, the drag only previews: nothing is saved and the columns are still there.
  await paint(page, popup, false);
  expect((await inspect(request)).planSaves).toBe(baseline);
  await expect(group.locator('[data-column="irisMotor"]').first()).toBeVisible();
  await page.mouse.up();
  await expect.poll(async () => hidden(request)).toEqual(['irisMotor', 'irisMin', 'irisMax']);
  expect((await inspect(request)).planSaves).toBe(baseline + 1);
  await expect(group.locator('[data-column="irisMotor"]')).toHaveCount(0);
  // One history step.
  await popup.getByRole('searchbox').press('Escape');
  await sheet.focus(); await sheet.press('Meta+z');
  await expect(group.locator('[data-column="irisMotor"]').first()).toBeVisible();
  await sheet.press('Meta+Shift+z'); await expect(group.locator('[data-column="irisMotor"]')).toHaveCount(0);
  // With three of its six columns hidden, the Iris section's tick first shows them all again.
  const next = await menu(page, group, 'Iris');
  const section = next.getByRole('menuitemcheckbox', { name: 'Iris', exact: true });
  await section.click();
  await expect(group.locator('[data-column="irisMotor"]').first()).toBeVisible();
  await expect.poll(async () => hidden(request)).toEqual([]);
  // Hiding the whole section is kept apart from each column's own choice, and showing it again
  // brings back the same columns.
  await section.click();
  await expect(group.getByRole('button', { name: 'Collapse Iris', exact: true })).toHaveCount(0);
  await expect.poll(async () => (await layout(request))?.hiddenGroups).toEqual(['iris']);
  expect(await hidden(request)).toEqual([]);
  await section.click();
  await expect(group.locator('[data-column="irisMotor"]').first()).toBeVisible();
  await expect.poll(async () => (await layout(request))?.hiddenGroups).toEqual([]);
  await next.getByRole('searchbox').fill('No matching setting'); await expect(next.getByText('No columns match your search')).toBeVisible();
  await next.getByRole('searchbox').fill('Zoom');
  // Escape during a drag cancels it: nothing is saved.
  const before = (await inspect(request)).planSaves;
  const a = (await next.getByRole('menuitemcheckbox', { name: 'Motor ID', exact: true }).boundingBox())!;
  const b = (await next.getByRole('menuitemcheckbox', { name: 'Direction', exact: true }).boundingBox())!;
  await page.mouse.move(a.x + 14, a.y + a.height / 2); await page.mouse.down(); await page.mouse.move(b.x + 14, b.y + b.height / 2, { steps: 10 });
  await page.keyboard.press('Escape'); await page.mouse.up();
  expect((await inspect(request)).planSaves).toBe(before);
  await next.getByRole('searchbox').press('Escape');
  await page.screenshot({ path: 'artifacts/cyanview-columns-0.1.23.png' });
  expect((await inspect(request)).actions).toEqual([]); expect(errors).toEqual([]);
});

// A sheet's text size is the one the saved layout keeps (13 when none was set). ⌘+, ⌘− and ⌘0 are HubDash's window zoom,
// taken before the page sees them, so the page has no key of its own for the size. A sheet's zoom is Hubble's, apart
// from the size: its control in the sheet's toolbar, a pinch or Control-scroll, kept on this Mac (owner decision 17).
test('a saved text size draws the sheet and its editor, and the sheet’s zoom is Hubble’s, apart from it', async ({ page, request }) => {
  const { f, group, sheet } = await open(page, request);
  const previous = await read(request), plan = previous.plan;
  plan.uiState.privateContent.cameraLayouts.rcp1 = { ...plan.uiState.privateContent.cameraLayouts.rcp1, textSize: 18 };
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
  await page.reload();
  const size = () => textSize(group);
  await expect.poll(size).toBe('18px');
  const cell = group.locator('[data-hubble-row="cam2"][data-hubble-column="name"]'), input = cellEditor(f);
  await cell.dblclick();
  await expect(input).toBeFocused();
  expect(await input.evaluate(element => getComputedStyle(element).fontSize)).toBe('18px');
  const cellBox = (await cell.boundingBox())!, inputBox = (await input.boundingBox())!;
  for (const edge of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(cellBox[edge] - inputBox[edge])).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  // The page hears no ⌘+ of its own: nothing changes and nothing is saved.
  const saves = (await inspect(request)).planSaves;
  await sheet.focus(); await page.keyboard.press('Meta+Equal');
  await expect.poll(size).toBe('18px');
  expect((await inspect(request)).planSaves).toBe(saves);
  // A Control-scroll over the sheet zooms it, in Hubble's control, and leaves the size.
  const zoom = group.locator('[data-sheet-zoom] [data-hubble-sheet-zoom-reset]');
  const box = (await group.locator('.hc-scroll').boundingBox())!;
  await page.mouse.move(box.x + 500, box.y + Math.min(box.height / 2, 120));
  await page.keyboard.down('Control');
  for (let step = 0; step < 3; step++) await page.mouse.wheel(0, -12);
  await page.keyboard.up('Control');
  await expect(zoom).not.toHaveText('100%');
  const zoomed = await zoom.textContent();
  await expect.poll(size).toBe('18px');
  expect((await layout(request))?.textSize).toBe(18);
  // Kept by Hubble, so the sheet opens at it again.
  await page.waitForTimeout(600);
  await page.reload(); await expect.poll(size).toBe('18px'); await expect(zoom).toHaveText(zoomed!);
  expect((await inspect(request)).actions).toEqual([]);
});

test('a rejected paint rolls back a dependent row size while an unrelated later camera edit saves', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { f, group } = await open(page, request);
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  const popup = await menu(page, group, 'Iris'); await paint(page, popup);
  await expect.poll(async () => (await inspect(request)).planSavePending).toBe(1);
  await popup.getByRole('searchbox').press('Escape');
  // A row made taller after it is a change that depends on it.
  const row = group.locator('tr[data-id="cam1"]'), height = await row.evaluate(element => (element as HTMLElement).offsetHeight);
  // Hubble draws a sheet's handles over the page, and the Cameras sheet above has one for camera 1 too: this is rcp1's.
  const box = (await group.boundingBox())!, handles = f.getByRole('separator', { name: 'Resize camera 1 row', exact: true });
  let own = -1;
  for (let i = 0; i < await handles.count(); i++) { const at = await handles.nth(i).boundingBox(); if (at && at.y >= box.y && at.y <= box.y + box.height) own = i; }
  expect(own).toBeGreaterThanOrEqual(0);
  await handles.nth(own).press('ArrowDown');
  await expect.poll(() => row.evaluate(element => (element as HTMLElement).offsetHeight)).toBe(height + 10);
  await edit(group, 'cam1', 'Independent retained draft');
  await request.post('/__simulate', { data: { failPlanWrite: true, releasePlanWrites: true } });
  await expect(group.locator('[data-column="irisMotor"]')).toHaveCount(0);
  // The row has no height of its own again: Hubble's row.
  await expect.poll(() => row.evaluate(element => (element as HTMLElement).style.height)).toBe('');
  expect(await row.evaluate(element => (element as HTMLElement).offsetHeight)).toBeLessThan(height + 10);
  await expect.poll(async () => (await saved(request))?.cameras?.find((row: any) => row.id === 'cam1')?.name).toBe('Independent retained draft');
  expect((await layout(request)).groups.iris?.collapsed ?? []).toEqual([]);
  expect((await layout(request)).rows?.cam1).toBeUndefined();
  await expect(frame(page).locator('[data-hubble-toasts]')).toContainText('Simulated storage failure');
  expect((await inspect(request)).actions).toEqual([]); expect(errors).toEqual([]);
});

test('opening a legacy plan preserves explicit collapsed fields, staged settings and layout without a migration save', async ({ page, request }) => {
  const { group } = await open(page, request);
  const previous = await read(request), plan = previous.plan;
  const data = plan.uiState.privateContent;
  data.cameraLayouts.rcp1 = { columns: { name: 231 }, rows: { cam1: 58 }, groups: { iris: { order: ['irisTorque', 'irisSummary', 'irisMin'], collapsed: ['irisTorque'] } } };
  data.axisGroupsByDevice.rcp1 = { iris: false, zoom: false, focus: false };
  data.hiddenCameraColumnsByDevice.rcp1 = ['password'];
  plan.cameras.find((row: any) => row.id === 'cam1').name = 'Existing staged camera';
  plan.cameras.find((row: any) => row.id === 'cam1').dirty = ['name'];
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
  const count = (await inspect(request)).planSaves;
  await page.reload();
  await expect(group.getByRole('button', { name: 'Expand Iris', exact: true })).toBeVisible();
  await expect(group.locator('[data-column="irisTorque"]').first()).toBeVisible();
  await expect(group.locator('[data-column="irisSummary"]')).toHaveCount(0);
  await expect(group.locator('[data-column="password"]')).toHaveCount(0);
  await expect.poll(() => textSize(group)).toBe('13px');
  expect(await group.locator('th[data-field-header="name"]').evaluate(element => (element as HTMLElement).offsetWidth)).toBe(231);
  expect((await inspect(request)).planSaves).toBe(count);
  expect(await saved(request)).toEqual(plan);
  expect((await inspect(request)).actions).toEqual([]);
});
