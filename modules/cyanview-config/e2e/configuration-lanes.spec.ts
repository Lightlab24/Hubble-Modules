import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';

// Configuration's camera sheet as the owner's mockup draws it (Dec 12, 2026; "it was more about the lanes", Dec 14):
// each group of columns is its own lane, a plane with rounded corners and 12px of bare sheet before it, under a bold
// header that Hubble draws with the lane's collapse box and, folded, how many more columns it holds. Camera, REMI,
// Control and Lens fold as Iris, Zoom and Focus do; Controller and Sync keep every column. Real clicks on the preview's
// simulated rig.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const grid = (f: FrameLocator) => setup(f).locator('table[role="grid"]');
const head = (f: FrameLocator, lane: string) => setup(f).locator('thead tr.hc-camera-bands th[data-camera-lane="' + lane + '"]');
const box = (f: FrameLocator, lane: string) => head(f, lane).locator('button.hubble-action-disclosure-button');
const column = (f: FrameLocator, field: string) => setup(f).locator('col[data-hubble-column="' + field + '"]');
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const rpc = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const savedContent = async (request: APIRequestContext) => (await rpc(request)('read-plan')).plan.uiState?.privateContent ?? {};
const lanes = ['camera', 'controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync'];

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  await expect(grid(f)).toBeVisible();
  for (const lane of lanes) await expect(head(f, lane).locator('.hubble-spreadsheet-lane-header')).toBeVisible();
  return f;
}

test('every group is its own lane, with bare sheet between, and its header names it in bold', async ({ page, request }) => {
  const f = await open(page, request);
  // A gap before every lane after Camera, in every row: the header row, the column names and each camera.
  const table = grid(f);
  const perRow = await table.evaluate(element => [...(element as HTMLTableElement).rows].map(row => row.querySelectorAll(':scope > [data-hubble-lane-gap]').length));
  expect(new Set(perRow)).toEqual(new Set([lanes.length - 1]));
  // A gap is the bare sheet, 12px wide; a lane is the plane. Its corners are rounded where it meets a gap.
  const look = await table.evaluate(element => {
    const row = (element as HTMLTableElement).tBodies[0].rows[0], gap = row.querySelector('[data-hubble-lane-gap]') as HTMLElement;
    const before = gap.previousElementSibling as HTMLElement, after = gap.nextElementSibling as HTMLElement;
    const header = (element as HTMLTableElement).tHead!.rows[0].querySelector('th[data-camera-lane="controller"]') as HTMLElement;
    return {
      gapWidth: Math.round(gap.getBoundingClientRect().width), gapBackground: getComputedStyle(gap).backgroundColor,
      laneBackground: getComputedStyle(after).backgroundColor, beforeMark: before.getAttribute('data-hubble-lane'), afterMark: after.getAttribute('data-hubble-lane'),
      headerMark: header.getAttribute('data-hubble-lane'), headerRadius: getComputedStyle(header).borderTopLeftRadius,
    };
  });
  expect(look.gapWidth).toBe(12);
  expect(look.gapBackground).not.toBe(look.laneBackground);
  expect(look.beforeMark).toContain('end');
  expect(look.afterMark).toContain('start');
  expect(look.headerMark).toBe('start end top');
  expect(look.headerRadius).not.toBe('0px');
  // The name is Hubble's lane name: bold.
  const name = head(f, 'controller').locator('.hubble-spreadsheet-lane-header');
  await expect(name).toContainText('Controller');
  expect(Number(await name.evaluate(element => getComputedStyle(element.querySelector('[class*="name"]') ?? element).fontWeight))).toBeGreaterThanOrEqual(600);
  await page.screenshot({ path: test.info().outputPath('configuration-lanes.png'), clip: { x: 0, y: 0, width: 1600, height: 620 } });
});

test('Camera, REMI, Control and Lens fold, say how many more they hold, and open again', async ({ page, request }) => {
  const f = await open(page, request);
  // They open unfolded: every column the sheet showed before is still there.
  for (const field of ['port', 'login', 'password', 'priority', 'recording', 'cameraStatus', 'connection']) await expect(column(f, field)).toHaveCount(1);
  // Controller and Sync have nothing to hide: their box is grayed.
  await expect(box(f, 'controller')).toBeDisabled();
  await expect(box(f, 'sync')).toBeDisabled();
  // Folded as the mockup draws them: Camera keeps its model and address, Control its Control and Enabled, Lens its model.
  for (const lane of ['camera', 'control', 'lens']) await box(f, lane).click();
  for (const field of ['number', 'name', 'model', 'ip', 'control', 'cameraEnabled', 'lens']) await expect(column(f, field)).toHaveCount(1);
  for (const field of ['port', 'login', 'password', 'priority', 'recording', 'cameraStatus', 'connection']) await expect(column(f, field)).toHaveCount(0);
  await expect(head(f, 'camera')).toContainText('+3');
  await expect(head(f, 'control')).toContainText('+3');
  await expect(head(f, 'lens')).toContainText('+1');
  await expect(box(f, 'camera')).toHaveAttribute('aria-expanded', 'false');
  await settled(request);
  // The fold is saved with the sheet's layout, as an axis's is, and a reload keeps it.
  expect((await savedContent(request)).axisGroupsByDevice?.['__camera-setup__']?.camera).toBe(false);
  await page.reload();
  await expect(grid(ui(page))).toBeVisible();
  await expect(column(ui(page), 'port')).toHaveCount(0);
  // A second press opens it: Port, Username and Password come back, and the count goes.
  await box(ui(page), 'camera').click();
  for (const field of ['port', 'login', 'password']) await expect(column(ui(page), field)).toHaveCount(1);
  await expect(head(ui(page), 'camera')).not.toContainText('+3');
});

test('what a folded lane keeps is picked from its header’s menu and saved', async ({ page, request }) => {
  const f = await open(page, request);
  await box(f, 'camera').click();
  // Right-click Camera's header, Shown when collapsed, and untick Camera model: the folded lane drops it and holds 4 more.
  await head(f, 'camera').locator('.hubble-spreadsheet-lane-header').click({ button: 'right' });
  await f.getByRole('menuitem', { name: /Shown when collapsed/ }).click();
  await f.getByRole('menuitemcheckbox', { name: 'Camera model' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(column(f, 'model')).toHaveCount(0);
  await expect(column(f, 'ip')).toHaveCount(1);
  await expect(head(f, 'camera')).toContainText('+4');
  await settled(request);
  expect((await savedContent(request)).cameraLayouts?.['__camera-setup__']?.groups?.camera?.collapsed).toEqual(['ip']);
  await page.reload();
  await expect(grid(ui(page))).toBeVisible();
  await expect(column(ui(page), 'model')).toHaveCount(0);
  await expect(head(ui(page), 'camera')).toContainText('+4');
});

test('cameras in columns keep each lane’s fold on its section', async ({ page, request }) => {
  const f = await open(page, request);
  await f.getByRole('radio', { name: 'Cameras in columns' }).click();
  const sections = setup(f).locator('tr.hc-camera-section-row');
  await expect(sections.first()).toBeVisible();
  // No gap turns into a row, and Camera's section holds its fold: opening it brings Port back.
  await expect(setup(f).locator('[data-hubble-lane-gap]')).toHaveCount(0);
  await expect(setup(f).locator('tr[data-setting="port"]')).toHaveCount(1);
  await sections.filter({ hasText: 'Camera' }).first().getByRole('button', { name: 'Collapse Camera' }).click();
  await expect(setup(f).locator('tr[data-setting="port"]')).toHaveCount(0);
  await expect(setup(f).locator('tr[data-setting="model"]')).toHaveCount(1);
});

// Asked Dec 14, 2026: "in the entire module i need to be able to set when collapsed and also on devices i can't set the
// colluumn width".
test('the Columns list has When collapsed for every lane that folds, Controller too', async ({ page, request }) => {
  const f = await open(page, request);
  await f.locator('.hc-panel:not([hidden])').getByRole('button', { name: 'Choose visible columns' }).first().click();
  const menu = f.getByRole('menu');
  await expect(menu).toBeVisible();
  test.skip(await menu.locator('.workbook-column-keep').count() === 0, 'This Hubble has no column sections');
  const keep = (id: string) => menu.locator('[data-column-keep="' + id + '"]');
  // Camera keeps its model and address as before, and Port can be kept too.
  await expect(keep('model')).toBeChecked();
  await expect(keep('port')).not.toBeChecked();
  await keep('port').click();
  await settled(request);
  expect((await savedContent(request)).cameraLayouts?.['__camera-setup__']?.groups?.camera?.collapsed).toEqual(['model', 'ip', 'port']);
  // Controller keeps both until one is unticked; then it folds to the other.
  await expect(keep('sourceType')).toBeChecked();
  await expect(keep('source')).toBeChecked();
  await keep('sourceType').click();
  await settled(request);
  expect((await savedContent(request)).cameraLayouts?.['__camera-setup__']?.groups?.controller?.collapsed).toEqual(['source']);
  await page.keyboard.press('Escape');
  await box(f, 'camera').click();
  await box(f, 'controller').click();
  for (const field of ['model', 'ip', 'port', 'source']) await expect(column(f, field)).toHaveCount(1);
  for (const field of ['login', 'password', 'sourceType']) await expect(column(f, field)).toHaveCount(0);
  await page.reload();
  await expect(grid(ui(page))).toBeVisible();
  await expect(column(ui(page), 'port')).toHaveCount(1);
  await expect(column(ui(page), 'sourceType')).toHaveCount(0);
});

test('a Devices column drags to a width that is kept, and a Devices lane keeps what its header says when collapsed', async ({ page, request }) => {
  const f = await open(page, request);
  const sheet = f.locator('[data-role="device-sheet"]'), header = (id: string) => sheet.locator('thead th[data-device-header="' + id + '"]');
  const laneHead = (lane: string) => sheet.locator('th[data-device-group-header="' + lane + '"]');
  const width = async (id: string) => Math.round((await header(id).boundingBox())!.width);
  // Where the Devices sheet was left is kept on this Mac with the page's place, not in the project.
  const place = async () => (await rpc(request)('page-view')).view?.remiView?.devices;
  const before = await width('serial');
  const handle = f.getByRole('separator', { name: 'Resize Serial', exact: true });
  await handle.focus();
  for (let press = 0; press < 5; press++) await handle.press('ArrowRight');
  await expect.poll(() => width('serial')).toBeGreaterThan(before);
  const after = await width('serial');
  await expect.poll(async () => (await place())?.widths?.serial).toBe(after);
  // State collapses to Cameras and Sync; its header's menu adds Connected on to what it keeps.
  await laneHead('state').locator('button.hubble-action-disclosure-button').click();
  await expect(header('connected')).toHaveCount(0);
  await expect(header('cameras')).toHaveCount(1);
  await expect(header('sync')).toHaveCount(1);
  await laneHead('state').locator('.hubble-spreadsheet-lane-header').click({ button: 'right' });
  await f.getByRole('menuitem', { name: /Shown when collapsed/ }).press('ArrowRight');
  await f.getByRole('menuitemcheckbox', { name: /Connected on/ }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(header('connected')).toHaveCount(1);
  await expect(header('clearCameras')).toHaveCount(0);
  await expect.poll(async () => [...((await place())?.kept?.state ?? [])].sort()).toEqual(['cameras', 'connected', 'sync']);
  expect((await place())?.stateOpen).toBe(false);
  // Device collapses to its serial and status, beside the number and name, which always stay.
  await laneHead('device').locator('button.hubble-action-disclosure-button').click();
  for (const id of ['row', 'name', 'serial', 'status']) await expect(header(id)).toHaveCount(1);
  for (const id of ['type', 'base']) await expect(header(id)).toHaveCount(0);
  await page.reload();
  const g = ui(page).locator('[data-role="device-sheet"]');
  await expect(g.locator('thead th[data-device-header="connected"]')).toHaveCount(1);
  await expect(g.locator('thead th[data-device-header="clearCameras"]')).toHaveCount(0);
  await expect(g.locator('thead th[data-device-header="type"]')).toHaveCount(0);
  expect(Math.round((await g.locator('thead th[data-device-header="serial"]').boundingBox())!.width)).toBe(after);
});

// Asked Dec 14, 2026: "where are the ocllumn editors from devices?"
test('Devices has a Columns list: Show hides a column, and When collapsed says what a lane keeps', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  const sheet = f.locator('[data-role="device-sheet"]'), header = (id: string) => sheet.locator('thead th[data-device-header="' + id + '"]');
  const place = async () => (await rpc(request)('page-view')).view?.remiView?.devices;
  await f.locator('[data-device-columns]').getByRole('button', { name: 'Choose visible columns' }).click();
  const menu = f.getByRole('menu');
  await expect(menu).toBeVisible();
  test.skip(await menu.locator('.workbook-column-keep').count() === 0, 'This Hubble has no column sections');
  const show = (id: string) => menu.locator('[data-column-choice="' + id + '"]'), keep = (id: string) => menu.locator('[data-column-keep="' + id + '"]');
  expect(await menu.locator('[data-column-choice^="section:"]').evaluateAll(ticks => ticks.map(tick => tick.getAttribute('data-column-choice')))).toEqual(['section:device', 'section:lan1', 'section:lan2', 'section:wan', 'section:state']);
  // The number, the name and the bin are not listed: they always stay.
  for (const id of ['row', 'name', 'remove']) await expect(show(id)).toHaveCount(0);
  // Show: Type leaves the sheet, and the found and New device rows still line up under it.
  await show('type').click();
  await expect(header('type')).toHaveCount(0);
  await expect(header('serial')).toHaveCount(1);
  await expect.poll(async () => (await place())?.hidden).toEqual(['type']);
  const cells = async (row: string) => sheet.locator(row).first().evaluate(tr => [...(tr as HTMLTableRowElement).cells].reduce((sum, cell) => sum + cell.colSpan, 0));
  const total = await sheet.locator('col').count();
  expect(await cells('tr.hc-device-add')).toBe(total);
  expect(await cells('tr[data-device-row]')).toBe(total);
  // When collapsed: WAN keeps its WAN IP beside its summary.
  await expect(keep('wan')).toBeChecked();
  await keep('wanIp').click();
  await expect(header('wanIp')).toHaveCount(1);
  await expect(header('gateway')).toHaveCount(0);
  await expect.poll(async () => [...((await place())?.kept?.wan ?? [])].sort()).toEqual(['wan', 'wanIp']);
  await page.keyboard.press('Escape');
  await page.reload();
  const g = ui(page).locator('[data-role="device-sheet"]');
  await expect(g.locator('thead th[data-device-header="serial"]')).toHaveCount(1);
  await expect(g.locator('thead th[data-device-header="type"]')).toHaveCount(0);
  await expect(g.locator('thead th[data-device-header="wanIp"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});
