import { test, expect, type Page, type APIRequestContext, type Locator } from '@playwright/test';
import { typeInCell } from './sheet-cells.js';
import { choose, chosen, oneMoreCamera, pickChoice, segmentChoice } from './guide-controls.js';
import { cellEditor, editCell } from './sheet-cells.js';
const ui = (page: Page) => page.frameLocator('iframe');
const gridCell = (control: Locator) => control.locator('..');
const grid = (cell: Locator) => cell.locator('xpath=ancestor::table');
async function selectCameraCell(control: Locator) {
  const cell = gridCell(control);
  await expect(grid(cell)).toHaveAttribute('tabindex', '0');
  await cell.click();
  return grid(cell);
}
async function chooseCameraCell(frame: ReturnType<typeof ui>, cell: Locator, label: string) {
  const sheet = await selectCameraCell(cell);
  await sheet.press('Enter');
  await frame.getByRole('dialog').getByRole('option', { name: label, exact: true }).click();
}
// The count box adds a row at the end; the Add camera menu it replaced also chose the model.
async function addCamera(frame: ReturnType<typeof ui>, group: Locator, model: string) {
  const rows = group.locator('tbody tr[data-id]'), before = await rows.count();
  await oneMoreCamera(group);
  await expect(rows).toHaveCount(before + 1);
  const choice = rows.last().locator('[data-field="model"]');
  if (!(await choice.innerText()).includes(model)) await chooseCameraCell(frame, choice, model);
  await expect(choice).toContainText(model);
}
async function open(page: Page, request: APIRequestContext, sample = true) {
  await request.post('/__reset', { data: { sample } });
  await page.goto('/'); await expect(ui(page).locator('#cyanview-design')).toBeVisible();
  await expect(ui(page).locator('[data-role="saved-label"]')).toContainText(sample ? 'Sample data' : 'Workspace saved');
  if (sample) await ui(page).locator('[data-tab="setup"]').click().then(() => pickChoice(ui(page).locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
}
// Lists are plain selects, which open Hubble's list.
async function pick(frame: ReturnType<typeof ui>, label: string, option: string) {
  await choose(frame, label, option);
}
// Pending sends doesn't open by itself; this opens it if it's shut.
async function openPending(frame: ReturnType<typeof ui>) {
  const list = frame.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
  if (await list.isHidden()) await frame.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(list).toBeVisible();
  return list;
}
// The Devices sheet adds a device by its IP in its last row.
async function addByIp(frame: ReturnType<typeof ui>, address = '10.192.1.10') {
  const add = frame.locator('[data-role="device-sheet"] [data-device-add]');
  await add.fill(address);
  await add.press('Enter');
}
// A controller's own sheet. Configuration's Cameras sheet is always on the page, By controller too, and is not one.
const controllerSheet = '[data-controller]:not([data-controller="__camera-setup__"])';
const deviceRows = (frame: ReturnType<typeof ui>) => frame.locator('[data-role="device-sheet"] tr[data-device-row]');
const foundRows = (frame: ReturnType<typeof ui>) => frame.locator('[data-role="device-sheet"] tr[data-device-found]');
async function inspect(request: APIRequestContext) { return (await request.get('/__inspect')).json(); }
async function saved(request: APIRequestContext) {
  const reply = await request.post('/__rpc', { data: { operation: 'call', commandId: 'read-plan', value: null } });
  return (await reply.json()).result.plan;
}
/** Where the page was last left, kept on the computer Hubble runs on. */
async function pageView(request: APIRequestContext) {
  const reply = await request.post('/__rpc', { data: { operation: 'call', commandId: 'page-view', value: null } });
  return (await reply.json()).result?.view;
}

test('camera deletion targets the active cell or the right-clicked row after confirmation', async ({ page, request }) => {
  const errors: string[] = [], sends: any[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', value => {
    if (value.url().endsWith('/__rpc') && value.method() === 'POST') {
      const payload = value.postDataJSON(); if (payload?.commandId === 'send') sends.push(payload.value);
    }
  });
  await open(page, request, false); const f = ui(page);
  await addByIp(f);
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  const group = f.locator(controllerSheet), rows = group.locator('tr[data-id]');
  const deleteButton = group.locator('[data-action="delete-controller"]');
  await expect(deleteButton).toBeDisabled();
  for (let number = 1; number <= 3; number++) await addCamera(f, group, 'Alpha-USB');
  await expect(rows).toHaveCount(3);
  // Camera Control Enabled is off the page.
  await expect(group.getByRole('grid').getByRole('checkbox', { name: /Camera Control Enabled/ })).toHaveCount(0);
  await request.post('/__simulate', { data: { holdAction: 'new' } });
  await group.locator('[data-action="send-controller"]').click();
  // One socket, one row at a time: the first holds up the rest of that controller's rows.
  await expect.poll(async () => (await inspect(request)).heldReplies).toBe(1);
  expect(sends).toHaveLength(1); expect(sends[0].items).toHaveLength(3);
  expect((await inspect(request)).actions.filter((action: any) => action.new)).toHaveLength(1);
  await expect(group.locator('tr[data-id] [data-column="sync"]')).toHaveText(['Sending', 'Sending', 'Sending']);
  await request.post('/__simulate', { data: { releaseReplies: true } });
  await expect(group.locator('tr[data-id] [data-column="sync"]')).toHaveText(['Verified', 'Verified', 'Verified']);

  const sheet = await selectCameraCell(rows.nth(1).locator('[data-field="name"]'));
  await sheet.press('Shift+ArrowDown');
  await expect(rows.locator('[data-hubble-spreadsheet-selected]')).toHaveCount(2);
  await expect(deleteButton).toHaveText('Delete camera 2');
  await deleteButton.click();
  const pending = await openPending(f);
  await expect(rows.nth(1)).toHaveClass(/hc-remove-staged/);
  await expect(pending.locator('.hc-pending-camera')).toContainText('2 ·');
  await expect(pending.locator('[data-pending-line="delete"]')).toContainText('Deleted from');
  expect(sends).toHaveLength(1);
  await request.post('/__simulate', { data: { holdAction: 'delete' } });
  await pending.locator('[data-action="send-all-pending"]').click();
  await expect.poll(async () => (await inspect(request)).heldReplies).toBe(1);
  expect(sends).toHaveLength(2);
  expect(sends[1].items).toMatchObject([{ deleting: true, item: { number: '2' } }]);
  await request.post('/__simulate', { data: { releaseReplies: true } });
  await expect(rows).toHaveCount(2);
  await expect(deleteButton).toBeDisabled();

  await selectCameraCell(rows.first().locator('[data-field="name"]'));
  await expect(deleteButton).toHaveText('Delete camera 1');
  // Marked with the toolbar's Delete, right-click keeps it; Clear from RCP deletes it at once after a check.
  const rightClick = rows.last().locator('[data-column="name"]');
  await selectCameraCell(rows.last().locator('[data-field="name"]'));
  await deleteButton.click();
  await expect(rows.last()).toHaveClass(/hc-remove-staged/);
  await rightClick.click({ button: 'right' });
  await f.getByRole('menuitem', { name: 'Keep camera', exact: true }).click();
  await expect(rows.last()).not.toHaveClass(/hc-remove-staged/);
  expect(sends).toHaveLength(2);
  await request.post('/__simulate', { data: { holdAction: '' } });
  await rightClick.click({ button: 'right' });
  await f.getByRole('menuitem', { name: 'Clear from RCP', exact: true }).click();
  await f.getByRole('dialog').getByRole('button', { name: /^Clear from / }).click();
  await expect(rows).toHaveCount(1);
  expect(sends[2].items).toMatchObject([{ deleting: true, item: { number: '3' } }]);
  await expect.poll(async () => (await saved(request))?.cameras?.map((row: any) => row.number)).toEqual(['1']);
  expect(errors).toEqual([]);
});

test('auto sends and deletions on different cameras proceed while earlier replies are held', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await open(page, request, false); const f = ui(page);
  await addByIp(f);
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  const group = f.locator(controllerSheet), rows = group.locator('tr[data-id]');
  for (let number = 1; number <= 3; number++) await addCamera(f, group, 'Alpha-USB');
  await group.locator('[data-action="send-controller"]').click();
  await expect(rows.locator('[data-column="sync"]')).toHaveText(['Verified', 'Verified', 'Verified']);
  await pickChoice(f, 'Send mode', 'Auto send');
  await request.post('/__simulate', { data: { holdAction: 'update' } });
  await editCell(rows.nth(0).locator('[data-field="name"]'), 'First auto edit', 'Enter');
  await expect.poll(async () => (await inspect(request)).heldReplies).toBe(1);
  await editCell(rows.nth(1).locator('[data-field="name"]'), 'Second auto edit', 'Enter');
  await expect.poll(async () => (await inspect(request)).heldReplies).toBe(2);
  await selectCameraCell(rows.nth(2).locator('[data-field="name"]'));
  await group.locator('[data-action="delete-controller"]').click();
  await (await openPending(f)).locator('[data-action="send-all-pending"]').click();
  await expect(rows).toHaveCount(2);
  expect((await inspect(request)).heldReplies).toBe(2);
  await request.post('/__simulate', { data: { releaseReplies: true } });
  await expect(rows.locator('[data-column="sync"]')).toHaveText(['Verified', 'Verified']);
  await request.post('/__simulate', { data: { holdAction: 'delete' } });
  await selectCameraCell(rows.nth(0).locator('[data-field="name"]'));
  await group.locator('[data-action="delete-controller"]').click();
  await (await openPending(f)).locator('[data-action="send-all-pending"]').click();
  await expect.poll(async () => (await inspect(request)).heldReplies).toBe(1);
  await expect(rows.nth(0).locator('[data-field="name"]')).toHaveAttribute('data-cv-off', '');
  await editCell(rows.nth(1).locator('[data-field="name"]'), 'Edited during another deletion', 'Enter');
  await expect(rows.nth(1).locator('[data-column="sync"]')).toHaveText('Verified');
  expect((await inspect(request)).heldReplies).toBe(1);
  await request.post('/__simulate', { data: { releaseReplies: true } });
  await expect(rows).toHaveCount(1);
  await expect.poll(async () => (await saved(request))?.cameras?.map((row: any) => row.name)).toEqual(['Edited during another deletion']);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('[data-field="name"]')).toHaveText('Edited during another deletion');
  expect(errors).toEqual([]);
});

test('the grouped sheet distinguishes unavailable axis setup from unchecked controls', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await open(page, request);
  const f = ui(page), group = f.locator('[data-controller="rcp1"]');
  await expect(f.locator(controllerSheet)).toHaveCount(5);
  await expect(group.locator('[data-field="login"]').first()).toHaveText('admin');
  await expect(group.locator('[data-field="password"]').first()).toHaveText('demo');
  // The password reads as typed (the line above), not as dots.
  await expect(group.getByRole('button', { name: 'Expand Iris', exact: true })).toBeVisible();
  await group.locator('.hc-sheet').screenshot({ path: 'artifacts/cyanview-module-ui.png' });

  const sheet = group.getByRole('grid');
  // Clicking a header can scroll the sheet, and a frozen column's offset follows the scroll, so compare from the same position.
  const earlierColumns = async () => {
    await group.locator('.hc-scroll').evaluate(scroll => { scroll.scrollLeft = 0; });
    return sheet.locator('tbody tr').first().locator('td:is([data-column="name"], [data-column="lens"])')
      .evaluateAll(cells => cells.map(cell => [(cell as HTMLElement).offsetLeft, (cell as HTMLElement).offsetWidth]));
  };
  const sheetWidth = () => sheet.evaluate(element => (element as HTMLElement).offsetWidth);
  const collapsedWidth = await sheetWidth();
  const originalColumns = await earlierColumns();
  // Hubble opens and closes a lane inside a view transition, so the sheet changes a frame or more after the click
  // returns: wait for the new width before comparing, or the old one can still be read.
  await group.getByRole('button', { name: 'Expand Iris', exact: true }).click();
  await expect.poll(sheetWidth).toBeGreaterThan(collapsedWidth);
  expect(await earlierColumns()).toEqual(originalColumns);
  await group.getByRole('button', { name: 'Collapse Iris', exact: true }).click();
  await expect.poll(sheetWidth).toBe(collapsedWidth);
  await group.getByRole('button', { name: 'Expand Iris', exact: true }).click();
  await group.getByRole('button', { name: 'Expand Zoom', exact: true }).click();
  await expect(group.getByRole('button', { name: 'Expand Focus', exact: true })).toBeVisible();
  let row = group.locator('tr[data-id="cam1"]');
  await expect(group.locator('th[data-field-header="irisSummary"]')).toHaveText('Use Iris');
  const setup = row.locator('[data-column="irisSummary"]');
  await expect(setup.locator('[data-hubble-cell-empty]')).toHaveCount(1);
  await expect(setup.getByRole('checkbox')).toHaveCount(0);
  await setup.click();
  await expect(group.locator('[data-camera-location]')).toHaveText('Camera 1 · Use Iris');
  await expect(group.locator('[data-camera-value]')).toHaveText('Unavailable for this camera');
  await expect(row.locator('[data-field="irisMotor"]')).toHaveAttribute('data-cv-off', '');
  await expect(row.locator('[data-field="irisMotor"]')).toHaveText('');
  await expect(row.locator('[data-field="irisTorque"]')).toHaveAttribute('data-value', '');
  await chooseCameraCell(f, row.locator('[data-field="lens"]'), 'ARRI - cforce');
  row = group.locator('tr[data-id="cam1"]');
  const iris = row.locator('[data-lens-axis="iris"] [role="checkbox"]');
  await expect(iris).not.toBeChecked();
  await expect(setup).toHaveText('');
  await expect(row.locator('[data-field="irisTorque"]')).toHaveAttribute('data-cv-off', '');
  await iris.check();
  await chooseCameraCell(f, row.locator('[data-field="irisTorque"]'), '4');
  await chooseCameraCell(f, row.locator('[data-field="lens"]'), 'Tilta - Nucleus-M');
  await expect(row.locator('[data-field="irisTorque"]')).toHaveAttribute('data-cv-off', '');
  await expect(row.locator('[data-field="irisTorque"]')).toHaveAttribute('data-value', '');
  await expect(row.locator('[data-field="irisMotor"]')).toHaveText('');
  await chooseCameraCell(f, row.locator('[data-field="lens"]'), 'ARRI - cforce');
  await expect(row.locator('[data-field="irisTorque"]')).toHaveAttribute('data-value', '4');
  await group.getByRole('button', { name: 'Choose visible columns', exact: true }).click();
  await f.getByRole('searchbox', { name: 'Search columns' }).fill('Username');
  await f.getByRole('menuitemcheckbox', { name: 'Username', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(group.locator('td[data-column="login"]')).toHaveCount(0);
  await expect(group.locator('td[data-column="password"]')).toHaveCount(4);
  await expect.poll(async () => (await saved(request))?.uiState?.privateContent?.hiddenCameraColumnsByDevice?.rcp1).toContain('login');
  await page.reload();
  await expect(group.getByRole('button', { name: 'Collapse Iris', exact: true })).toBeVisible();
  await expect(group.getByRole('button', { name: 'Collapse Zoom', exact: true })).toBeVisible();
  await expect(group.getByRole('button', { name: 'Expand Focus', exact: true })).toBeVisible();
  await expect(group.locator('td[data-column="login"]')).toHaveCount(0);
  await expect(group.locator('tr[data-id="cam1"] [data-field="irisTorque"]')).toHaveAttribute('data-value', '4');
  await group.locator('.hc-sheet').screenshot({ path: 'artifacts/cyanview-module-approved-ui.png' });
  expect((await inspect(request)).actions).toHaveLength(0); expect(errors).toEqual([]);
});

test('Patch Sheet saves camera column widths, row heights and collapsed fields', async ({ page, request }) => {
  await open(page, request);
  const f = ui(page), group = f.locator('[data-controller="rcp1"]');
  const column = group.locator('th[data-field-header="name"]');
  const row = group.locator('tr[data-id="cam1"]');
  const width = await column.evaluate(element => (element as HTMLElement).offsetWidth);
  const height = await row.evaluate(element => (element as HTMLElement).offsetHeight);
  // Hubble draws a sheet's handles over the page; the Cameras sheet above has the same ones. These are rcp1's own.
  const ownHandle = async (name: string) => {
    const box = (await group.boundingBox())!, handles = f.getByRole('separator', { name, exact: true });
    for (let i = 0; i < await handles.count(); i++) { const at = await handles.nth(i).boundingBox(); if (at && at.y >= box.y && at.y <= box.y + box.height) return handles.nth(i); }
    throw new Error('No ' + name + ' handle on rcp1');
  };
  const columnHandle = await ownHandle('Resize Camera name');
  await expect(columnHandle).toBeVisible();
  const edge = (await columnHandle.boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 + 36, edge.y + edge.height / 2, { steps: 5 });
  await page.mouse.up();
  await (await ownHandle('Resize camera 1 row')).press('ArrowDown');
  await expect.poll(() => column.evaluate(element => (element as HTMLElement).offsetWidth)).toBe(width + 36);
  await expect.poll(() => row.evaluate(element => (element as HTMLElement).offsetHeight)).toBe(height + 10);
  const iris = group.getByRole('button', { name: 'Expand Iris', exact: true });
  await iris.click({ button: 'right' });
  // Hubble's Columns dropdown redo renamed the submenu.
  await f.getByRole('menuitem', { name: /Collapsed fields|Shown when collapsed/ }).press('ArrowRight');
  const torque = f.getByRole('menuitemcheckbox', { name: 'Torque', exact: true });
  await torque.click();
  await expect(torque).toHaveAttribute('aria-checked', 'true');
  await expect(row.locator('[data-column="irisTorque"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await saved(request))?.uiState?.privateContent?.cameraLayouts?.rcp1).toMatchObject({
    columns: { name: width + 36 },
    rows: { cam1: height + 10 },
    groups: { iris: { collapsed: ['irisTorque'] } },
  });
  await page.reload();
  await expect.poll(() => column.evaluate(element => (element as HTMLElement).offsetWidth)).toBe(width + 36);
  await expect.poll(() => row.evaluate(element => (element as HTMLElement).offsetHeight)).toBe(height + 10);
  await expect(iris).toBeVisible();
  await expect(row.locator('[data-column="irisTorque"]')).toBeVisible();
  expect((await inspect(request)).actions).toHaveLength(0);
});

test('each camera opts into lens axes and only sends the selected settings', async ({ page, request }) => {
  await open(page, request, false);
  const f = ui(page);
  await addByIp(f);
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  const group = f.locator(controllerSheet), rows = group.locator('tr[data-id]');
  const first = rows.first(), second = rows.nth(1);
  const send = group.locator('[data-action="send-controller"]');
  await group.getByRole('button', { name: 'Choose visible columns' }).click();
  await f.getByRole('searchbox', { name: 'Search columns' }).fill('Use');
  // With column sections, Use Iris is already ticked Show and waits in its collapsed section, so it is
  // kept When collapsed. The plain menu shows it with its own tick.
  const sections = await f.locator('[data-column-keep]').count() > 0;
  for (const axis of ['Iris', 'Zoom', 'Focus']) await f.getByRole('menuitemcheckbox', { name: 'Use ' + axis + (sections ? ' shown when collapsed' : ''), exact: true }).click();
  await f.getByRole('searchbox', { name: 'Search columns' }).press('Escape');
  for (const row of [first, second]) {
    await addCamera(f, group, 'Alpha-USB');
    await chooseCameraCell(f, row.locator('[data-field="lens"]'), 'Tilta - Nucleus-M');
    for (const axis of ['iris', 'zoom', 'focus']) await expect(row.locator('[data-lens-axis="' + axis + '"] [role="checkbox"]')).not.toBeChecked();
  }
  await send.click();
  await expect(rows.locator('[data-column="sync"]')).toHaveText(['Verified', 'Verified']);
  const params = async () => Object.values((await inspect(request)).config.Camera)
    .sort((a: any, b: any) => Number(a.Number) - Number(b.Number))
    .map((camera: any) => camera.LensParams);
  expect(await params()).toEqual(['', '']);

  const enter = async (name: string, value: string) => { await editCell(first.locator('[data-field="' + name + '"]'), value, 'Enter'); };
  await first.locator('[data-lens-axis="iris"] [role="checkbox"]').check();
  await expect(second.locator('[data-lens-axis="iris"] [role="checkbox"]')).not.toBeChecked();
  await group.getByRole('button', { name: 'Expand Iris', exact: true }).click();
  await expect(first.locator('[data-field="irisMotor"]')).toHaveText('');
  await enter('irisMotor', '3'); await enter('irisMin', '1.6'); await enter('irisMax', '32');
  await send.click();
  await expect(first.locator('[data-column="sync"]')).toHaveText('Verified');
  expect(await params()).toEqual(['3:I:1.6:32', '']);

  await first.locator('[data-lens-axis="iris"] [role="checkbox"]').uncheck();
  await first.locator('[data-lens-axis="zoom"] [role="checkbox"]').check();
  await group.getByRole('button', { name: 'Expand Zoom', exact: true }).click();
  await enter('zoomMotor', '5');
  await first.locator('[data-lens-axis="focus"] [role="checkbox"]').check();
  await group.getByRole('button', { name: 'Expand Focus', exact: true }).click();
  await editCell(first.locator('[data-field="focusMotor"]'), '8', 'Enter');
  await first.locator('[data-lens-axis="focus"] [role="checkbox"]').uncheck();
  await expect(first.locator('[data-field="focusMotor"]')).toHaveAttribute('data-cv-off', '');
  await expect(first.locator('[data-field="focusMotor"]')).toHaveText('');
  await send.click();
  await expect(first.locator('[data-column="sync"]')).toHaveText('Verified');
  expect(await params()).toEqual(['3:I:1.6:32,5:Z', '']);
  await expect.poll(async () => (await saved(request))?.cameras?.[0]?.enabledLensAxes).toEqual(['zoom']);
  await page.reload();
  await expect(first.locator('[data-lens-axis="iris"] [role="checkbox"]')).not.toBeChecked();
  await expect(first.locator('[data-lens-axis="zoom"] [role="checkbox"]')).toBeChecked();
  await expect(first.locator('[data-lens-axis="focus"] [role="checkbox"]')).not.toBeChecked();
  await pickChoice(f, 'Send mode', 'Auto send');
  await first.locator('[data-lens-axis="focus"] [role="checkbox"]').check();
  await expect(first.locator('[data-field="focusMotor"]')).toHaveText('8');
  await expect(first.locator('[data-column="sync"]')).toHaveText('Verified');
  expect(await params()).toEqual(['3:I:1.6:32,5:Z,8:F', '']);
});

test('mixed device order and expand all retain the approved interactions', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await open(page, request); const f = ui(page);
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  await expect(f.locator('[data-action="toggle-controller"][aria-expanded="true"]')).toHaveCount(5);
  // The grip has no hint (Dec 14, 2026, with the lane headers' "Drag to move the … lane"): it said "Drag to reorder; Alt +
  // up/down also moves this device". It is still named, and still says its keys, to a screen reader.
  const grip = f.locator('[data-controller="rio1"] [data-reorder-handle="rio1"]');
  await expect(grip).not.toHaveAttribute('data-hubble-tip', /.*/);
  await expect(grip).toHaveAttribute('aria-label', /^Reorder /);
  await expect(grip).toHaveAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
  await grip.hover();
  await page.waitForTimeout(1500);
  await expect(f.getByText(/Drag to reorder/)).toHaveCount(0);
  await grip.focus(); await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(async () => f.locator(controllerSheet).evaluateAll(elements => elements.map(element => (element as HTMLElement).dataset.controller))).toEqual(['rcp1', 'rio1', 'rcp2', 'rio2', 'rio3']);
  await f.getByRole('button', { name: 'Collapse all device spreadsheets', exact: true }).click();
  await expect(f.locator('[data-action="toggle-controller"][aria-expanded="true"]')).toHaveCount(0);
  // View stays By controller when the tab is opened again; the Devices sheet is its Device list.
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list'));
  await expect(f.locator('[data-tab="discovery"]')).toHaveCount(0);
  // The Devices sheet lists RCPs and RIOs in sections of their own (0.1.105), each in that order.
  const sheetOrder = () => deviceRows(f).evaluateAll(elements => elements.map(element => (element as HTMLElement).dataset.deviceRow));
  expect(await sheetOrder()).toEqual(['rcp1', 'rcp2', 'rio1', 'rio2', 'rio3']);
  await expect.poll(async () => (await saved(request))?.uiState?.privateContent?.deviceOrder).toEqual(['rcp1', 'rio1', 'rcp2', 'rio2', 'rio3']);
  await page.reload(); await expect(deviceRows(f).first()).toBeVisible();
  expect(await sheetOrder()).toEqual(['rcp1', 'rcp2', 'rio1', 'rio2', 'rio3']);
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await expect(f.locator('[data-action="toggle-controller"][aria-expanded="true"]')).toHaveCount(0);
  expect(await f.locator(controllerSheet).evaluateAll(elements => elements.map(element => (element as HTMLElement).dataset.controller))).toEqual(['rcp1', 'rio1', 'rcp2', 'rio2', 'rio3']);
  expect(errors).toEqual([]); expect((await inspect(request)).actions).toHaveLength(0);
});

test('live bridge discovers, explicitly adds, saves and sends to the simulated controller', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await open(page, request, false); const f = ui(page);
  await expect(f.locator(controllerSheet)).toHaveCount(0);
  await expect(f.locator('[data-role="scan-bar"]')).toBeVisible();
  await expect(f.locator('[data-action="scan"]')).toBeDisabled();
  await pick(f, 'Network range', 'Custom range…');
  await f.getByRole('textbox', { name: 'Custom CIDR range', exact: true }).fill('10.20.101.200/32');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(foundRows(f)).toHaveCount(1);
  await expect(f.locator('[data-action="add-all-found"]')).toHaveText('Add all 1');
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '0');
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  expect((await inspect(request)).actions).toHaveLength(0);
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  const group = f.locator(controllerSheet);
  await addCamera(f, group, 'Venice-IP');
  const row = group.locator('tr[data-id]').first();
  await editCell(row.locator('[data-field="name"]'), 'Studio Camera', 'Enter');
  await editCell(row.locator('[data-field="ip"]'), '10.20.100.101', 'Tab');
  await editCell(row.locator('[data-field="login"]'), 'operator', 'Tab');
  await editCell(row.locator('[data-field="password"]'), 'preview-password', 'Enter');
  expect((await inspect(request)).actions).toHaveLength(0);
  await request.post('/__simulate', { data: { delayProperty: 'password', delayMs: 500 } });
  await group.locator('[data-action="send-controller"]').click();
  await expect.poll(async () => (await inspect(request)).actions.some((action: any) => action.update?.changes?.password === 'preview-password')).toBe(true);
  await editCell(row.locator('[data-field="password"]'), 'edited-during-send', 'Enter');
  const passwordCell = row.locator('[data-column="password"]');
  // Typed during the send, it waits under Hubble's Not sent tag.
  await expect(passwordCell).toHaveAttribute('data-hubble-cell-not-sent', /Not sent|Pending/);
  const dark = await passwordCell.evaluate(cell => getComputedStyle(cell).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  // The page is drawn in Hubble's design, which is dark as HubDash is (0.8.0), whatever the system's light mode.
  await expect(passwordCell).toHaveCSS('background-color', dark);
  await expect(passwordCell).toHaveAttribute('data-hubble-cell-not-sent', /Not sent|Pending/);
  await expect(row.locator('[data-column="sync"]')).toContainText('Not sent');
  await expect.poll(async () => Object.values((await inspect(request)).config.Camera)[0]).toMatchObject({ Name: 'Studio Camera', IP: '10.20.100.101', Login: 'operator', Password: 'preview-password' });
  await expect(group.locator('[data-action="send-controller"]')).toBeEnabled();
  await request.post('/__simulate', { data: { delayMs: 0 } });
  await group.locator('[data-action="send-controller"]').click();
  await expect(row.locator('[data-column="sync"]')).toContainText('Verified');
  expect((Object.values((await inspect(request)).config.Camera)[0] as any).Password).toBe('edited-during-send');
  await expect(passwordCell).not.toHaveClass(/hc-changed/);
  // Switching modes never flushes a previously committed draft.
  await editCell(row.locator('[data-field="name"]'), 'Staged name', 'Enter');
  const before = (await inspect(request)).actions.length;
  await pickChoice(f, 'Send mode', 'Auto send');
  await expect.poll(async () => (await saved(request))?.uiState?.privateContent?.ui?.sendMode).toBe('Auto send');
  expect((await inspect(request)).actions).toHaveLength(before);
  // Intermediate keystrokes stay local; Enter sends only that committed field.
  await editCell(row.locator('[data-field="password"]'), 'auto-password');
  expect((await inspect(request)).actions).toHaveLength(before);
  await row.locator('[data-field="password"]').press('Enter');
  await expect.poll(async () => (Object.values((await inspect(request)).config.Camera)[0] as any).Password).toBe('auto-password');
  expect((Object.values((await inspect(request)).config.Camera)[0] as any).Name).toBe('Studio Camera');
  await expect.poll(async () => (await saved(request))?.cameras?.[0]?.password).toBe('auto-password');
  await page.reload();
  await expect(f.locator('tr[data-id] [data-field="password"]').first()).toHaveText('auto-password');
  await expect(f.locator('tr[data-id] [data-field="name"]').first()).toHaveText('Staged name');
  const restarted = (await inspect(request)).actions.length;
  await f.getByRole('button', { name: 'Refresh all', exact: true }).click();
  // A change that isn’t sent is asked about first (Dec 12, 2026).
  const refreshAsk = f.getByRole('dialog', { name: 'Refresh all and drop 1 change that isn’t sent?' });
  await refreshAsk.getByRole('button', { name: 'Refresh and drop it' }).click();
  await expect(f.locator('[data-hubble-toast-title]').filter({ hasText: 'Settings refreshed · 1 change not sent cleared' }).last()).toHaveText('Settings refreshed · 1 change not sent cleared');
  await expect(f.locator('tr[data-id] [data-field="name"]').first()).toHaveText('Studio Camera');
  expect((await inspect(request)).actions).toHaveLength(restarted);
  expect(errors).toEqual([]);
});

test('found devices stay listed through completed scans and repeated host state updates',async({page,request})=>{
  await open(page,request,false);const f=ui(page);
  await expect(f.locator('[data-tab="setup"]')).toHaveAttribute('aria-selected','true');
  await pick(f, 'Network range', 'Custom range…');
  await f.getByRole('textbox',{name:'Custom CIDR range',exact:true}).fill('10.192.1.10/32');
  await f.getByRole('button',{name:'Discover',exact:true}).click();
  await expect(f.locator('[data-role="scan-label"]')).toContainText('Discovery complete');
  await expect(foundRows(f)).toHaveCount(1);
  await expect(f.getByRole('combobox', { name: 'Discovery method', exact: true }).locator('option')).toHaveText(['Fast IP discovery','Broadcast discovery']);
  await f.getByRole('combobox', { name: 'Discovery method', exact: true }).selectOption({ label: 'Fast IP discovery' });
  await f.getByRole('button',{name:'Discover',exact:true}).click();
  await expect(f.locator('[data-role="scan-label"]')).toContainText('Discovery complete');
  await f.getByRole('button',{name:'Refresh all',exact:true}).click();
  await expect(f.locator('[data-hubble-toast-title]').filter({ hasText: 'Settings refreshed' }).last()).toHaveText('Settings refreshed');
  await expect(foundRows(f)).toHaveCount(1);
  await expect(f.locator('[data-action="add-all-found"]')).toBeEnabled();
  expect((await inspect(request)).actions).toHaveLength(0);
});

async function addController(page: Page) {
  const f=ui(page);
  await addByIp(f);
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
}

test('offline status allows fresh camera sends and holds LAN sends, with plain headers on both sheets',async({page,request})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await open(page,request,false);await addController(page);const f=ui(page);
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button',{name:'Expand all device spreadsheets',exact:true}).click();
  const cameraGroup=f.locator(controllerSheet);
  await addCamera(f, cameraGroup, 'Alpha-USB');
  const camera=cameraGroup.locator('tr[data-id]').first();
  await request.post('/__simulate',{data:{closeBroker:true}});
  await expect(cameraGroup.locator('.hc-controller-header > .hc-status')).toHaveText('Offline');
  await expect(camera.locator('[data-column="control"]')).toContainText('Offline');
  await expect(cameraGroup.locator('[data-action="send-controller"]')).toBeEnabled();
  await cameraGroup.locator('[data-action="send-controller"]').click();
  await expect(camera.locator('[data-column="sync"]')).toContainText('Verified');
  expect(Object.values((await inspect(request)).config.Camera)).toHaveLength(1);
  await expect(f.locator('.hc-letters,.hc-num,.hc-formula')).toHaveCount(0);
  await expect(camera.locator('[data-field="number"]')).toHaveText('1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list'));
  const device=deviceRows(f);
  await expect(device.locator('[data-device-column="status"]')).toHaveText('Offline');
  // The Devices sheet is Hubble's: a cell holds its value as text, and Hubble's editor opens over it to type in.
  await expect(device.locator('td[data-hubble-column="lan1"]')).toHaveText('10.20.101.200/16');
  const second=device.locator('td[data-hubble-column="lan2"]');
  await typeInCell(second, '10.20.101.201/16');
  // Pending sends holds an address for a controller reading Offline, as it holds a camera change.
  const before=structuredClone((await inspect(request)).config.IP);
  const pending=await openPending(f);
  const line=pending.locator('[data-pending-lan-line]');
  await expect(line).toContainText('10.20.101.201/16');
  await expect(line).toContainText('is offline');
  await expect(pending.locator('[data-pending-lan-send]')).toBeDisabled();
  await expect(second).toHaveText('10.20.101.201/16');
  expect((await inspect(request)).config.IP).toEqual(before);
  await f.locator('html').evaluate(element=>element.scrollTop=0);
  await page.locator('iframe').screenshot({path:'artifacts/cyanview-devices-ui.png'});
  expect(errors).toEqual([]);
});

test('device removal persists, and Undo retains camera drafts and concurrent changes after a rejected save',async({page,request})=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await open(page,request,false);await addController(page);const f=ui(page);
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button',{name:'Expand all device spreadsheets',exact:true}).click();
  await addCamera(f, f.locator(controllerSheet), 'Venice-IP');
  const draft=f.locator(controllerSheet + ' tr[data-id]').first();
  await editCell(draft.locator('[data-field="name"]'), 'Keep this draft', 'Enter');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list'));
  await expect.poll(async()=>(await saved(request))?.cameras?.[0]?.name).toBe('Keep this draft');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const hardware=structuredClone((await inspect(request)).config);
  let heldResolve!:()=>void,release!:()=>void;
  const held=new Promise<void>(resolve=>heldResolve=resolve),released=new Promise<void>(resolve=>release=resolve);
  let intercepted=false;
  await page.route('**/__rpc',async route=>{
    const message=route.request().postDataJSON();
    if(!intercepted&&message.commandId==='save-plan'&&message.value?.plan?.devices?.length===0){intercepted=true;heldResolve();await released;await route.fulfill({json:{error:'Simulated storage failure'}});}
    else await route.continue();
  });
  await deviceRows(f).locator('[data-action="remove-device"]').click();await held;
  await expect(f.locator(controllerSheet+',[data-device-row]')).toHaveCount(0);
  await pickChoice(f, 'Send mode', 'Auto send');
  await f.locator('#hc-setup').getByRole('button',{name:'Undo removal',exact:true}).click();
  await expect(deviceRows(f)).toHaveCount(1);release();
  await expect.poll(async()=>{const plan=await saved(request);return {count:plan?.devices?.length,name:plan?.cameras?.[0]?.name,mode:plan?.uiState?.privateContent?.ui?.sendMode};}).toEqual({count:1,name:'Keep this draft',mode:'Auto send'});
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await expect(f.locator(controllerSheet + ' [data-field="name"]').first()).toHaveText('Keep this draft');
  await f.locator(controllerSheet + ' [data-action="remove-device"]').click();
  await expect.poll(async()=>(await saved(request))?.devices?.length).toBe(0);
  await page.reload();await f.locator('[data-tab="setup"]').click();
  await expect(f.locator('[data-device-row],'+controllerSheet)).toHaveCount(0);
  expect((await saved(request)).cameras).toHaveLength(0);
  expect((await inspect(request)).config).toEqual(hardware);expect((await inspect(request)).actions).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('full-page sizing keeps chrome visible while long sheets scroll across resizes and tabs',async({page,request})=>{
  await open(page,request);const f=ui(page);
  await f.getByRole('button',{name:'Expand all device spreadsheets',exact:true}).click();
  for(const size of [{width:1600,height:1100},{width:1000,height:600},{width:1900,height:1250},{width:800,height:520}]){
    await page.setViewportSize(size);
    await expect.poll(()=>f.locator('html').evaluate(element=>({width:element.clientWidth,height:element.clientHeight}))).toEqual(size);
    const bounds=await f.locator('.hc-main').evaluate(element=>{const header=element.querySelector('.hc-module-header')!.getBoundingClientRect(),footer=element.querySelector('.hc-global-foot')!.getBoundingClientRect();return {headerTop:header.top,footerBottom:footer.bottom,documentHeight:document.documentElement.scrollHeight,height:innerHeight,width:innerWidth,documentWidth:document.documentElement.scrollWidth};});
    expect(bounds.headerTop).toBeLessThanOrEqual(2);expect(Math.abs(bounds.footerBottom-size.height)).toBeLessThanOrEqual(2);expect(bounds.documentHeight).toBeLessThanOrEqual(size.height+2);expect(bounds.documentWidth).toBeLessThanOrEqual(size.width+2);
    // By controller's sheets are in Configuration's Devices part, under the Cameras sheet.
    await f.locator('#hc-setup').evaluate(element=>{for(const part of [element,...element.querySelectorAll('*')])part.scrollTop=part.scrollHeight;});
    await expect(f.locator('.hc-module-header')).toBeInViewport();await expect(f.locator('.hc-global-foot')).toBeInViewport();await expect(f.locator('.hc-tabs')).toBeInViewport();
  }
  // The long sheets scroll inside the tab, under its strip: the tab or its work area is what scrolls.
  expect(await f.locator('#hc-setup').evaluate(element=>[element,...element.querySelectorAll('*')].some(part=>/(auto|scroll)/.test(getComputedStyle(part).overflowY)&&part.scrollHeight>part.clientHeight+1))).toBe(true);
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list'));await expect(f.locator('[data-role="device-sheet"]')).toBeVisible();
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));await expect(f.locator('[data-action="toggle-controller"][aria-expanded="true"]')).toHaveCount(5);
  // Where the page is stays out of the workspace, so a second window or computer isn't moved (0.1.112).
  await expect.poll(async()=>(await pageView(request))?.tab).toBe('setup');expect((await saved(request))?.uiState?.privateContent).not.toHaveProperty('tab');await page.reload();
  await expect(segmentChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller')).toHaveAttribute('aria-checked', 'true');await expect(f.locator('.hc-global-foot')).toBeInViewport();
  expect((await inspect(request)).actions).toHaveLength(0);expect(await page.locator('iframe').getAttribute('sandbox')).toBe('allow-scripts');
  await page.locator('iframe').screenshot({path:'artifacts/cyanview-full-page-ui.png'});
});

test('fast ping discovery streams verified devices into the sheet and stops cleanly',async({page,request})=>{
  await open(page,request,false);const f=ui(page);
  await expect(chosen(f.getByRole('combobox', { name: 'Discovery method', exact: true }))).toHaveText('Fast IP discovery');
  await request.post('/__simulate',{data:{pingDelayMs:3000}});
  await pick(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button',{name:'Discover',exact:true}).click();
  await expect(foundRows(f)).toHaveCount(1);
  await expect(f.locator('[data-role="scan-label"]')).toContainText('Pinging IP addresses');
  await f.getByRole('button',{name:'Stop',exact:true}).click();await expect(f.locator('[data-role="scan-label"]')).toContainText('Discovery stopped');
  await expect(foundRows(f)).toHaveCount(1);
  await request.post('/__simulate',{data:{pingDelayMs:0}});
  await pick(f, 'Network range', 'Custom range…');await f.getByRole('textbox',{name:'Custom CIDR range',exact:true}).fill('10.20.101.250/32');
  await f.getByRole('button',{name:'Discover',exact:true}).click();await expect(f.locator('[data-role="scan-label"]')).toContainText('Discovery complete');
  expect((await inspect(request)).actions).toHaveLength(0);
});

test('camera sheets default to numeric order and retain independent header sorting',async({page,request})=>{
  await open(page,request);const f=ui(page),group=f.locator('[data-controller="rcp1"]');
  const ids=await group.locator('tbody tr[data-id]').evaluateAll(rows=>rows.map(row=>(row as HTMLElement).dataset.id));
  const first=group.locator('tr[data-id="'+ids[0]+'"]'),second=group.locator('tr[data-id="'+ids[1]+'"]');
  await editCell(first.locator('[data-field="number"]'), '10', 'Enter');
  await editCell(second.locator('[data-field="number"]'), '2', 'Enter');
  const numbers=()=>group.locator('tbody [data-field="number"]').evaluateAll(values=>values.map(value=>Number((value as HTMLElement).innerText.trim())));
  const ascending=await numbers();expect(ascending).toEqual([...ascending].sort((a,b)=>a-b));expect(ascending.at(-1)).toBe(10);
  await editCell(first.locator('[data-field="name"]'), 'Zulu', 'Enter');
  await editCell(second.locator('[data-field="name"]'), 'Alpha', 'Enter');
  await group.getByRole('button',{name:'Sort by Camera name',exact:true}).click();
  await expect(group.locator('tbody [data-field="name"]').first()).toHaveText('Alpha');
  await expect(group.locator('[data-sort-header="name"]')).toHaveAttribute('aria-sort','ascending');
  await group.getByRole('button',{name:'Sort by Camera name',exact:true}).click();await expect(group.locator('tbody [data-field="name"]').first()).toHaveText('Zulu');
  await group.getByRole('button',{name:'Sort by Camera number',exact:true}).click();await group.getByRole('button',{name:'Sort by Camera number',exact:true}).click();
  await expect(group.locator('tbody [data-field="number"]').first()).toHaveText('10');
  await expect.poll(async()=>(await pageView(request))?.cameraSortByDevice?.rcp1).toEqual({field:'number',direction:'desc'});expect((await saved(request))?.uiState?.privateContent).not.toHaveProperty('cameraSortByDevice');
  await page.reload();await expect(group.locator('[data-sort-header="number"]')).toHaveAttribute('aria-sort','descending');
  await expect(group.locator('tbody [data-field="number"]').first()).toHaveText('10');
  await expect(f.locator('[data-controller="rcp2"] [data-sort-header="number"]')).toHaveAttribute('aria-sort','ascending');
  await chooseCameraCell(f, first.locator('[data-field="model"]'), 'Alpha-USB');
  await group.getByRole('button',{name:'Sort by Username',exact:true}).click();
  await expect(group.locator('tbody tr[data-id]').last()).toHaveAttribute('data-id',ids[0]!);
  await expect(first.locator('[data-field="login"]')).toHaveText('');
  expect((await inspect(request)).actions).toHaveLength(0);
});

test('camera cells use the Hubble choice editor, clipboard and series fill', async ({ page, request }) => {
  await open(page, request);
  const f = ui(page), group = f.locator('[data-controller="rcp1"]');
  const rows = group.locator('tbody tr[data-id]');
  const model = rows.first().locator('[data-field="model"]');
  const sheet = await selectCameraCell(model);
  const trigger = f.getByRole('button', { name: 'Choose Camera model', exact: true });
  await expect(trigger).toBeVisible();
  await sheet.press('f');
  const choiceDialog = f.getByRole('dialog', { name: 'Select Camera model' });
  const search = choiceDialog.getByRole('combobox');
  await expect(search).toHaveValue('f');
  await search.fill('fr7');
  await expect(choiceDialog.getByRole('option', { name: 'FR7', exact: true })).toBeVisible();
  await search.press('Enter');
  await expect(model).toHaveAttribute('data-value', 'FR7');

  await selectCameraCell(model);
  await trigger.click();
  await expect(choiceDialog.getByRole('option', { name: 'FR7', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(choiceDialog.getByRole('group', { name: 'Sony', exact: true })).toBeVisible();
  await expect(group.locator('[data-camera-location]')).toHaveText('Camera 1 · Camera model');
  await expect(group.locator('[data-camera-value]')).toHaveText('FR7');
  await expect(group.locator('.hc-camera-bands th')).toHaveText(['', 'Camera', 'Lens', 'Sync']);
  await search.press('Escape');

  const firstName = rows.first().locator('[data-field="name"]');
  await selectCameraCell(firstName);
  // Typing opens Hubble's editor over the cell with the key typed; Escape puts back what the cell held.
  await sheet.press('x');
  await expect(cellEditor(f)).toBeFocused();
  await expect(cellEditor(f)).toHaveValue('x');
  await cellEditor(f).press('Escape');
  await expect(firstName).toHaveText('Venice 2 — tight');
  await gridCell(firstName).dblclick();
  await expect(cellEditor(f)).toBeFocused();
  await expect(cellEditor(f)).toHaveValue('Venice 2 — tight');
  await cellEditor(f).press('Escape');

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const modifier = await page.evaluate(() => /Mac/.test(navigator.platform)) ? 'Meta' : 'Control';
  await page.evaluate(() => navigator.clipboard.writeText('"Camera 007"\tAlpha-IP\r\nCamera 009\tAlpha-IP'));
  await page.keyboard.press(modifier + '+v');
  const names = () => rows.locator('[data-field="name"]').evaluateAll(values => values.map(value => (value as HTMLElement).innerText.trim()));
  const initialNames = ['Camera 007', 'Camera 009', 'Venice 2 — handheld', 'Venice 2 — reverse'];
  await expect.poll(names).toEqual(initialNames);
  await expect(rows.nth(1).locator('[data-field="model"]')).toHaveAttribute('data-value', 'Alpha-IP');
  await sheet.press(modifier + '+z');
  await expect(firstName).toHaveText('Venice 2 — tight');
  await expect(model).toHaveAttribute('data-value', 'FR7');
  await sheet.press(modifier + '+Shift+z');
  await expect.poll(names).toEqual(initialNames);

  const selectRange = async () => {
    await selectCameraCell(firstName);
    await sheet.press('Shift+ArrowDown');
    await sheet.press('Shift+ArrowRight');
  };
  await selectRange();
  await page.keyboard.press(modifier + '+c');
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Camera 007\tAlpha-IP\nCamera 009\tAlpha-IP');

  // + counts up through the camera names; C would copy them.
  const handle = f.locator('.hubble-spreadsheet-fill-handle[data-fill-mode="increment"]:visible');
  const preview = rows.locator('[data-hubble-spreadsheet-fill-preview]');
  const destination = rows.last().locator('td[data-column="model"]');
  const drag = async () => {
    await expect(handle).toBeVisible();
    const from = (await handle.boundingBox())!, to = (await destination.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  };
  await drag();
  await expect(preview).toHaveCount(4);
  await expect.poll(names).toEqual(initialNames);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect.poll(names).toEqual(initialNames);

  await selectRange();
  await drag();
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect.poll(names).toEqual(['Camera 007', 'Camera 009', 'Camera 011', 'Camera 013']);
  await expect(rows.last().locator('[data-field="model"]')).toHaveAttribute('data-value', 'Alpha-IP');
  await expect(rows.locator('[data-hubble-spreadsheet-selected]')).toHaveCount(8);
  await expect.poll(async () => (await saved(request))?.cameras?.find((row: any) => row.id === 'cam8')?.name).toBe('Camera 013');
  await sheet.press(modifier + '+z'); await expect.poll(names).toEqual(initialNames);
  await sheet.press(modifier + '+Shift+z'); await expect.poll(names).toEqual(['Camera 007', 'Camera 009', 'Camera 011', 'Camera 013']);
});

test('a multi-row camera paste sends one Auto send batch without replaying staged fields', async ({ page, request }) => {
  await open(page, request, false);
  const f = ui(page), sends: any[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/__rpc') && request.method() === 'POST') {
      const payload = request.postDataJSON();
      if (payload?.commandId === 'send') sends.push(payload.value);
    }
  });
  await addByIp(f);
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  const group = f.locator(controllerSheet), rows = group.locator('tbody tr[data-id]');
  for (let i = 0; i < 2; i++) await addCamera(f, group, 'Alpha-USB');
  await group.locator('[data-action="send-controller"]').click();
  await expect(rows.locator('[data-column="sync"]')).toHaveText(['Verified', 'Verified']);

  let releaseChoices!: () => void;
  const heldChoices = new Promise<void>(resolve => { releaseChoices = resolve; });
  await page.route('**/__rpc', async route => {
    if (route.request().postDataJSON()?.commandId === 'options') await heldChoices;
    await route.continue();
  });
  const lens = rows.first().locator('[data-field="lens"]');
  const sheet = await selectCameraCell(lens);
  await sheet.press('Enter');
  const choices = f.getByRole('dialog', { name: 'Select Lens model' });
  const lensSearch = choices.getByRole('combobox');
  // The built-in list shows while the controller is still being asked.
  await expect(choices.getByRole('option', { name: 'B4 Generic', exact: true })).toBeVisible();
  await lensSearch.fill('generic');
  releaseChoices();
  await expect(choices.getByText('Loading choices…')).toHaveCount(0);
  await expect(lensSearch).toHaveValue('generic');
  await choices.getByRole('option', { name: 'B4 Generic', exact: true }).click();
  await pickChoice(f, 'Send mode', 'Auto send');
  const firstName = rows.first().locator('[data-field="name"]');
  await selectCameraCell(firstName);
  await sheet.evaluate(element => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', 'Wide\nTight');
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }));
  });
  await expect(rows.locator('[data-column="sync"]')).toHaveText(['Not sent', 'Verified']);
  await expect(firstName).toHaveText('Wide');
  await expect(rows.nth(1).locator('[data-field="name"]')).toHaveText('Tight');
  expect(sends).toHaveLength(2);
  expect(sends[1].items.map((row: any) => row.fields)).toEqual([['name'], ['name']]);
  expect(Object.values((await inspect(request)).config.Camera).map((row: any) => [row.Name, row.LensModel]).sort()).toEqual([['Tight', ''], ['Wide', '']]);
});

test('live lens connection choices can be selected and saved offline after reload', async ({ page, request }) => {
  await open(page, request, false);
  const f = ui(page);
  await addByIp(f);
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  const group = f.locator(controllerSheet), row = group.locator('tbody tr[data-id]').first();
  await addCamera(f, group, 'Alpha-USB');
  await chooseCameraCell(f, row.locator('[data-field="lens"]'), 'B4 Generic');
  await group.locator('[data-action="send-controller"]').click();
  await expect(row.locator('[data-column="sync"]')).toHaveText('Verified');

  const port = row.locator('[data-field="lensPort"]'), dialog = f.getByRole('dialog', { name: 'Select Lens connection' });
  await (await selectCameraCell(port)).press('Enter');
  await expect(dialog.getByRole('option', { name: 'Port 2', exact: true })).toBeVisible();
  await dialog.getByRole('combobox').press('Escape');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const before = (await inspect(request)).actions.length;
  await page.route('**/__rpc', async route => {
    if (route.request().postDataJSON()?.commandId === 'options') await route.fulfill({ json: { error: 'Controller offline' } });
    else await route.continue();
  });
  await page.reload();
  await (await selectCameraCell(port)).press('Enter');
  await expect(dialog.getByRole('option', { name: 'Port 2', exact: true })).toBeVisible();
  await dialog.getByRole('combobox').fill('port 2');
  await dialog.getByRole('option', { name: 'Port 2', exact: true }).click();
  await expect(port).toHaveAttribute('data-value', 'Port 2');
  await expect(row.locator('[data-column="sync"]')).toHaveText('Not sent');
  await expect.poll(async () => (await saved(request))?.cameras?.[0]?.lensPort).toBe('Port 2');
  expect((await inspect(request)).actions).toHaveLength(before);
});
