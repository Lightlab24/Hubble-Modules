import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { choose, deviceList, pickChoice, pickDevice, pickType } from './guide-controls.js';
import { cameraRow, cellOf, typeInCell } from './sheet-cells.js';

// The Configuration page (Dec 12, 2026): Devices, Camera Configuration and the REMI Matrix as one page. The cameras
// are on top with REMI as a lane of their sheet, the cameras Hubble did not set up under them, and the devices below.
// A camera's controller is Type and Device, a new camera is Not set, lanes are dragged by their headers, and deleting
// a camera asks where. Each test does what the owner would do by hand, with real clicks and keys on the preview's
// simulated rig: Stage RIO (CY-RIO-1-10) with camera 1 Wide, Master RCP (CY-RCP-1-20) and Downstream RCP
// (CY-RCP-1-30). What reaches the devices is read back from them.
const ui = (page: Page) => page.frameLocator('iframe');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30';
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const rows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
const named = (f: FrameLocator, name: string) => cameraRow(setup(f), name);
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const value = (r: Locator, field: string) => r.locator('[data-field="' + field + '"]');
const devices = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const deviceRow = (f: FrameLocator, id: string) => devices(f).locator('tr[data-device-row="' + id + '"]');
const deviceCell = (f: FrameLocator, id: string, field: string) => devices(f).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
const planned = (f: FrameLocator) => devices(f).locator('tr[data-device-blank]');
const outside = (f: FrameLocator) => f.locator('[data-role="outside"]');
const toasts = (f: FrameLocator) => f.locator('[data-hubble-toasts]');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
const notSent = (f: FrameLocator) => f.locator('#hc-setup [data-action="toggle-pending-sends"]');
const camerasLine = (f: FrameLocator) => f.locator('[data-role="cameras-part-summary"]');
const devicesLine = (f: FrameLocator) => f.locator('[data-role="devices-part-summary"]');
// How many a part holds is Hubble's count on its name; its line says only what needs something.
const holds = (f: FrameLocator, part: 'cameras' | 'devices', count: number) => expect(f.locator('[data-role="' + part + '-part-name"]')).toHaveAttribute('data-hubble-count', String(count));
const lanes = (f: FrameLocator) => setup(f).locator('thead tr.hc-camera-bands th[data-camera-lane]').evaluateAll(heads => heads.map(head => (head as HTMLElement).dataset.cameraLane));
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>> }; actions: unknown[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await fleet(request)).find(device => device.config.Product.Serial === serial)!.config.Camera).map(camera => camera.Name).sort();
const writes = async (request: APIRequestContext) => (await fleet(request)).reduce((sum, device) => sum + device.actions.length, 0);
const rpc = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const savedContent = async (request: APIRequestContext) => (await rpc(request)('read-plan')).plan.uiState?.privateContent ?? {};

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  return f;
}
const stepCameras = (f: FrameLocator, direction: 'Increase' | 'Decrease') => f.locator('[data-control="camera-count"][data-control-id="__camera-setup__"]').getByRole('button', { name: direction + ' Cameras', exact: true }).click();
async function addCamera(f: FrameLocator) {
  const before = await rows(f).count();
  await stepCameras(f, 'Increase');
  await expect(rows(f)).toHaveCount(before + 1);
  return rows(f).nth(before);
}
async function pickModel(f: FrameLocator, r: Locator, label: RegExp) {
  await cell(r, 'model').click({ position: { x: 6, y: 6 } });
  await r.page().keyboard.press('Enter');
  await f.getByRole('dialog').getByRole('option').filter({ hasText: label }).first().click();
}
async function openPanel(f: FrameLocator) {
  if (await panel(f).isHidden()) await notSent(f).click();
  await expect(panel(f)).toBeVisible();
}
async function sendAll(f: FrameLocator) { await openPanel(f); await panel(f).locator('[data-action="send-all-pending"]').click(); }
const refreshAll = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) [data-action="refresh-all"]').click();

test('Devices, Camera Configuration and the REMI Matrix are one tab, with the cameras over the devices', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(f.locator('.hc-tabs [role="tab"]:visible')).toHaveText(['Configuration', 'Panel settings', 'Firmware', 'Support capture', 'Defaults', 'Projects']);
  await expect(f.locator('[data-tab="setup"]')).toHaveAttribute('aria-selected', 'true');
  // Both sheets are on the page at once, the cameras first.
  await expect(setup(f)).toBeVisible();
  await expect(devices(f)).toBeVisible();
  const top = async (locator: Locator) => (await locator.boundingBox())!.y;
  expect(await top(f.locator('[data-part-head="cameras"]'))).toBeLessThan(await top(f.locator('[data-part-head="devices"]')));
  expect(await top(setup(f))).toBeLessThan(await top(devices(f)));
  await holds(f, 'cameras', 1);
  await holds(f, 'devices', 3);
  await expect(camerasLine(f)).toHaveText('');
  // Each part's line is a heading, a fold button that says what it folds, and the part's own tools.
  await expect(f.locator('[data-part-head="cameras"]').getByRole('heading', { name: /^Cameras/ })).toBeVisible();
  await expect(f.locator('[data-action="toggle-part"][data-part="devices"]')).toHaveAttribute('aria-controls', 'hc-part-devices hc-part-controllers');
  await expect(f.locator('#hc-part-devices')).toHaveAttribute('data-role', 'device-sheet');
  // Each tool is on the line of what it acts on (Dec 14, 2026). The toolbar: what reaches every controller, and the
  // page's text size.
  const toolbar = f.locator('#hc-setup > [data-hubble-strip="toolbar"]');
  await expect(toolbar.locator('[data-action="refresh-all"]')).toBeVisible();
  await expect(toolbar.locator('[data-action="toggle-pending-sends"]')).toBeVisible();
  await expect(toolbar.locator('[data-action="send-all-pending-quick"]')).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Increase text size' })).toBeVisible();
  for (const gone of ['[data-action="scan"]', '[data-role="scan-range"]', '[data-control="camera-count"]', '[data-action="delete-controller"]', '[data-action="clear-workspace"]', '[role="radiogroup"]'])
    await expect(toolbar.locator(gone), gone).toHaveCount(0);
  // The Cameras line: how many, how their sheet looks, what deletes.
  const camerasTools = f.locator('[data-part-head="cameras"]');
  await expect(camerasTools.getByRole('button', { name: 'Increase Cameras', exact: true })).toBeVisible();
  await expect(camerasTools.getByRole('radiogroup', { name: 'Layout', exact: true })).toBeVisible();
  await expect(camerasTools.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  await expect(camerasTools.locator('[data-action="delete-controller"]')).toBeVisible();
  await expect(camerasTools.locator('[data-action="clear-workspace"]')).toBeVisible();
  // The Devices line: finding and adding devices, how they are shown, what clears.
  const line = f.locator('[data-part-head="devices"]');
  await expect(line.getByRole('combobox', { name: 'Network range', exact: true })).toBeVisible();
  await expect(line.getByRole('combobox', { name: 'Discovery method', exact: true })).toBeVisible();
  await expect(line.locator('[data-action="scan"]')).toBeVisible();
  await expect(line.locator('[data-action="toggle-saved-devices"]')).toBeVisible();
  await expect(line.locator('[data-action="add-lan"]')).toBeVisible();
  await expect(line.getByRole('radiogroup', { name: 'View', exact: true })).toBeVisible();
  await expect(line.locator('[data-action="review-setup-clear"]')).toBeVisible();
  // The Show list filtered nothing on this sheet, so it is not on the line.
  await expect(line.getByRole('combobox', { name: 'Filter the sheet by device', exact: true })).toBeHidden();
  // By controller is Devices' other view: each controller's sheet with the cameras on it, in the Devices part in place
  // of the devices' sheet, under the Cameras sheet. The list's own tools are put away and Expand all takes their place;
  // Device list brings the list back.
  await pickChoice(line, 'View', 'By controller');
  await expect(f.locator('#hc-cameras')).toBeHidden();
  await expect(f.locator('#hc-setup [data-part-head="devices"]')).toBeVisible();
  await expect(setup(f)).toBeVisible();
  await expect(devices(f)).toBeHidden();
  await expect(f.locator('#hc-part-controllers')).toBeVisible();
  expect(await top(setup(f))).toBeLessThan(await top(f.locator('#hc-part-controllers')));
  await expect(line.locator('[data-action="scan"]')).toBeVisible();
  await expect(line.locator('[data-action="toggle-all-controllers"]')).toBeVisible();
  await expect(line.locator('[data-action="add-lan"]')).toBeHidden();
  await expect(f.locator('#hc-part-controllers [data-controller="' + MASTER + '"]')).toBeVisible();
  await pickChoice(line, 'View', 'Device list');
  await expect(f.locator('#hc-part-controllers')).toBeHidden();
  await expect(f.locator('#hc-setup [data-part-head="devices"]')).toBeVisible();
  await expect(line.locator('[data-action="toggle-all-controllers"]')).toBeHidden();
  await expect(line.locator('[data-action="add-lan"]')).toBeVisible();
  await expect(setup(f)).toBeVisible();
  await expect(devices(f)).toBeVisible();
  // The camera sheet's lanes, REMI among them, and its columns as the page names them.
  expect(await lanes(f)).toEqual(['camera', 'controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync']);
  const heads = (await setup(f).locator('thead').allInnerTexts()).join(' ');
  for (const label of ['Controller', 'Type', 'Device', 'REMI', 'Master RCP', 'Downstream RCP', 'Control', 'Recording status', 'Sync']) expect(heads).toContain(label);
  for (const gone of ['Source type', 'Control Enabled', 'REMI to']) expect(heads).not.toContain(gone);
  const wide = named(f, 'Wide');
  await expect(cell(wide, 'sourceType')).toHaveText('RIO');
  await expect(cell(wide, 'source')).toHaveText('Stage RIO');
  await expect(cell(wide, 'remi:' + MASTER).locator('[role="checkbox"]')).toHaveCount(1);
  await expect(deviceCell(f, RIO, 'cameras')).toHaveText('1 · Wide');
});

test('a part is folded from its line, which is where this window is: it survives a reload and is not in the project', async ({ page, request }) => {
  const f = await open(page, request);
  const fold = (part: string) => f.locator('[data-action="toggle-part"][data-part="' + part + '"]');
  await expect(fold('devices')).toHaveAttribute('aria-expanded', 'true');
  await fold('devices').click();
  await expect(fold('devices')).toHaveAttribute('aria-expanded', 'false');
  await expect(fold('devices')).toHaveAttribute('aria-label', 'Show Devices');
  await expect(devices(f)).toBeHidden();
  await expect(setup(f)).toBeVisible();
  // Its line stays, with what it holds.
  await holds(f, 'devices', 3);
  await settled(request);
  // The project holds nothing of it: another window of the same project is not folded by this one.
  expect(JSON.stringify(await savedContent(request))).not.toContain('"parts"');
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(fold('devices')).toHaveAttribute('aria-expanded', 'false');
  await expect(devices(f)).toBeHidden();
  await fold('devices').click();
  await expect(devices(f)).toBeVisible();
  await expect(deviceRow(f, RIO)).toBeVisible();
  // The cameras fold the same way.
  await fold('cameras').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeHidden();
  await holds(f, 'cameras', 1);
  await fold('cameras').click();
  await expect(named(f, 'Wide')).toBeVisible();
});

test('a lane is dragged by its header, and its place is saved with the project', async ({ page, request }) => {
  const f = await open(page, request);
  expect(await lanes(f)).toEqual(['camera', 'controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync']);
  const head = (lane: string) => setup(f).locator('thead th[data-camera-lane="' + lane + '"]');
  // A lane's header has no hint (Dec 14, 2026): "Drag to move the Controller lane" lay over the Type heading and the
  // first row ("this tool tip is too invasive, we should remove it, the user KNOWs inherently that you can drag rows").
  // The pointer rests on the lane's name for longer than a hint takes to show, and nothing comes up.
  for (const lane of ['controller', 'remi']) {
    await expect(head(lane)).not.toHaveAttribute('data-hubble-tip', /.*/);
    await expect(head(lane)).not.toHaveAttribute('title', /.*/);
    await head(lane).locator('.hubble-spreadsheet-lane-name').hover();
    await page.waitForTimeout(1500);
    await expect(f.getByText(/Drag to move/)).toHaveCount(0);
    await expect(f.locator('[role="tooltip"]:visible')).toHaveCount(0);
  }
  // It is still named for a screen reader, by the lane's name inside it.
  await expect(setup(f).getByRole('columnheader', { name: /Controller/ }).first()).toBeVisible();
  expect(await head('controller').evaluate(element => element.textContent)).toContain('Controller');
  await page.mouse.move(2, 2);
  // A lane is held by its name: the collapse box before it is a button of its own.
  const from = (await head('remi').locator('.hubble-spreadsheet-lane-name').boundingBox())!, to = (await head('lens').boundingBox())!;
  // Hold, then drag, as an action column of the Button Matrix is moved.
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.move(from.x + 60, from.y + from.height / 2, { steps: 4 });
  await page.mouse.move(to.x + to.width - 10, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => lanes(f)).toEqual(['camera', 'controller', 'control', 'lens', 'remi', 'iris', 'zoom', 'focus', 'sync']);
  // The cells moved with their lane.
  const order = await named(f, 'Wide').locator('td[data-column]').evaluateAll(cells => cells.map(item => (item as HTMLElement).dataset.column));
  expect(order.indexOf('remiMaster')).toBeGreaterThan(order.indexOf('lens'));
  expect(order.indexOf('remiMaster')).toBeLessThan(order.indexOf('sync'));
  await settled(request);
  await expect.poll(async () => (await savedContent(request)).cameraLayouts?.['__camera-setup__']?.laneOrder).toEqual(['controller', 'control', 'lens', 'remi', 'iris', 'zoom', 'focus', 'sync']);
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(() => lanes(f)).toEqual(['camera', 'controller', 'control', 'lens', 'remi', 'iris', 'zoom', 'focus', 'sync']);
});

test('⌘Z puts a dragged lane back', async ({ page, request }) => {
  const f = await open(page, request);
  const head = (lane: string) => setup(f).locator('thead th[data-camera-lane="' + lane + '"]');
  const from = (await head('controller').locator('.hubble-spreadsheet-lane-name').boundingBox())!, to = (await head('control').boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.move(from.x + 60, from.y + from.height / 2, { steps: 4 });
  await page.mouse.move(to.x + to.width - 10, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => lanes(f)).toEqual(['camera', 'remi', 'control', 'controller', 'lens', 'iris', 'zoom', 'focus', 'sync']);
  await cell(named(f, 'Wide'), 'name').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => lanes(f)).toEqual(['camera', 'controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync']);
});

test('a place saved on Devices or the REMI Matrix opens Configuration, and one saved on By controller opens that view', async ({ page, request }) => {
  const f = await open(page, request);
  for (const [tab, byController] of [['devices', false], ['assignment', false], ['assignment', true]] as const) {
    const { revision, plan } = await rpc(request)('read-plan');
    // As a plan saved before 0.1.112 held it: where the page was left, in the plan itself.
    plan.uiState = { ...(plan.uiState ?? {}), privateContent: { revision: 6, ...(plan.uiState?.privateContent ?? {}) } };
    plan.uiState.privateContent.tab = tab;
    plan.uiState.privateContent.remiView = { ...(plan.uiState.privateContent.remiView ?? {}), byController };
    expect((await rpc(request)('save-plan', { revision, plan })).revision).toBeTruthy();
    await page.reload();
    await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
    await expect(f.locator('[data-tab="setup"]')).toHaveAttribute('aria-selected', 'true');
    if (byController) {
      // The Cameras sheet stays, and the Devices part shows each controller's sheet in place of the devices' sheet.
      await expect(f.locator('#hc-part-controllers [data-controller="' + MASTER + '"]')).toBeVisible();
      await expect(named(f, 'Wide')).toBeVisible();
      await expect(devices(f)).toBeHidden();
      await pickChoice(f.locator('[data-part-head="devices"]'), 'View', 'Device list');
    }
    await expect(named(f, 'Wide')).toBeVisible();
    await expect(deviceRow(f, RIO)).toBeVisible();
    await settled(request);
  }
});

test('a layout saved before Configuration opens with its REMI Matrix widths and hidden columns on the REMI lane', async ({ page, request }) => {
  const f = await open(page, request);
  const { revision, plan } = await rpc(request)('read-plan');
  plan.uiState = { ...(plan.uiState ?? {}), privateContent: { revision: 6, ...(plan.uiState?.privateContent ?? {}) } };
  const content = plan.uiState.privateContent;
  // As 0.9.0 saved it: a layout for the matrix's own sheet, none of Configuration's lanes, and the Camera group hidden.
  content.cameraLayouts = { ...(content.cameraLayouts ?? {}),
    '__all-cameras__': { version: 2, columns: { remiMaster: 222, ['remi:' + MASTER]: 131 }, rows: {}, groups: {}, hiddenGroups: [], textSize: 13 },
    '__camera-setup__': { version: 2, columns: { name: 201 }, rows: {}, groups: {}, hiddenGroups: [], textSize: 13 } };
  content.hiddenCameraColumnsByDevice = { ...(content.hiddenCameraColumnsByDevice ?? {}), '__all-cameras__': ['remi:' + LEAF] };
  expect((await rpc(request)('save-plan', { revision, plan })).revision).toBeTruthy();
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // The page is drawn once its saved place has been read; measure it then.
  await expect(setup(f)).toBeVisible();
  const width = async (field: string) => Math.round((await setup(f).locator('thead th[data-field-header="' + field + '"]').boundingBox())!.width);
  expect(await width('name')).toBe(201);
  expect(await width('remiMaster')).toBe(222);
  expect(await width('remi:' + MASTER)).toBe(131);
  await expect(setup(f).locator('thead th[data-field-header="remi:' + LEAF + '"]')).toHaveCount(0);
  // The lanes are in their first order.
  expect(await lanes(f)).toEqual(['camera', 'controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync']);
});

test('a new camera is Not set, and Type gives it a RIO of its own, an RCP that is then chosen, or the Master RCP', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f), three = await addCamera(f), four = await addCamera(f);
  for (const r of [two, three, four]) {
    await expect(cell(r, 'sourceType')).toHaveText('Not set');
    await expect(cell(r, 'source')).toHaveText('Not set');
    await expect(cell(r, 'sync')).toHaveText('No controller');
  }
  await holds(f, 'cameras', 4);
  await expect(camerasLine(f)).toHaveText('3 need a controller · 3 need a model');

  // RIO: a RIO of its own, numbered after it, planned until its box is here.
  await pickType(f, two, 'RIO');
  await expect(cell(two, 'sourceType')).toHaveText('RIO');
  await expect(cell(two, 'source')).toHaveText('RIO 2');
  await expect(cell(two, 'sync')).toHaveText('Waiting');
  await expect(planned(f)).toHaveCount(1);
  await expect(planned(f).first().locator('[data-device-column="status"]')).toHaveText('Planned');
  await holds(f, 'devices', 3);
  // The line also names the device of the camera that is chosen.
  await expect(devicesLine(f)).toHaveText('1 planned · Camera 2 is on RIO 2');

  // RCP: there are two to choose from, so the camera says RCP and its Device list opens for the choice.
  await pickType(f, three, 'RCP');
  await expect(deviceList(f)).toBeVisible();
  await expect(deviceList(f).getByRole('option', { name: 'Plan an RCP' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cell(three, 'sourceType')).toHaveText('RCP');
  await expect(cell(three, 'source')).toHaveText('Choose an RCP');
  await expect(cell(three, 'sync')).toHaveText('No controller');
  await pickDevice(f, three, /^Downstream RCP/);
  await expect(cell(three, 'source')).toHaveText('Downstream RCP');
  await expect(cell(three, 'sourceType')).toHaveText('RCP');

  // Master: with no Master RCP chosen for the project it says so, and follows one as soon as there is one.
  await pickType(f, four, 'Master');
  await expect(cell(four, 'sourceType')).toHaveText('Master');
  await expect(cell(four, 'source')).toHaveText('No Master RCP');
  await expect(cell(four, 'sync')).toHaveText('No Master RCP');
  // The Master RCP box at the top is what is missing, so it is marked until one is chosen.
  const masterBox = f.getByRole('combobox', { name: 'Master RCP', exact: true });
  await expect(masterBox).toHaveAttribute('aria-invalid', 'true');
  await choose(f, 'Master RCP', 'Master RCP');
  await expect(masterBox).not.toHaveAttribute('aria-invalid', 'true');
  await expect(toasts(f)).toContainText('1 camera goes on Master RCP · it waits under Not sent');
  await expect(cell(four, 'source')).toHaveText('Master RCP');
  // Its Device follows the project's master, so it is not chosen here.
  await expect(cellOf(cell(four, 'source'))).toHaveAttribute('aria-readonly', 'true');

  // Not set again: the planned RIO that was made for the camera goes with it.
  await pickType(f, two, 'Not set');
  await expect(cell(two, 'source')).toHaveText('Not set');
  await expect(planned(f)).toHaveCount(0);
  // A camera that is on a device comes off it too, with no toast: it stays, Not set, and deleting it there waits
  // under Not sent (Dec 14, 2026, e2e/take-off-controller.spec.ts). Until then a toast said it couldn't be left on none.
  await pickType(f, named(f, 'Wide'), 'Not set');
  await expect(f.getByText('Move it to another device, or delete the camera.')).toHaveCount(0);
  await expect(cell(named(f, 'Wide'), 'sourceType')).toHaveText('Not set');
  await expect(cell(named(f, 'Wide'), 'source')).toHaveText('Not set');
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  expect(await writes(request)).toBe(0);
});

test('Type RCP with one RCP besides the master chooses it at once, and with none offers to plan one', async ({ page, request }) => {
  const f = await open(page, request);
  await choose(f, 'Master RCP', 'Master RCP');
  const two = await addCamera(f);
  // Downstream RCP is the only one besides the master.
  await pickType(f, two, 'RCP');
  await expect(cell(two, 'source')).toHaveText('Downstream RCP');
  await expect(deviceList(f)).toBeHidden();
  // With no RCP left to choose, the list offers to plan one, numbered after the camera.
  await deviceRow(f, LEAF).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, LEAF)).toHaveCount(0);
  // Removing a device never removes its camera: it stays, with no controller.
  await expect(cell(two, 'source')).toHaveText('Not set · was Downstream RCP (1-30)');
  await expect(cell(two, 'sourceType')).toHaveText('Not set');
  await expect(cell(two, 'sync')).toHaveText('No controller');
  await pickType(f, two, 'RCP');
  await deviceList(f).getByRole('option', { name: 'Plan an RCP' }).click();
  await expect(cell(two, 'source')).toHaveText('RCP 2');
  await expect(planned(f)).toHaveCount(1);
  await expect(planned(f).first()).toHaveAttribute('data-device-blank', 'RCP');
});

test('one RIO can carry two cameras: the second chooses it in Device, and both are sent to it', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f);
  await typeInCell(cellOf(value(two, 'name')), 'Tight');
  await pickModel(f, two, /Venice-IP/);
  await typeInCell(cellOf(value(two, 'ip')), '10.20.20.2');
  // The list says what a device already carries.
  await cell(two, 'source').click({ position: { x: 6, y: 6 } });
  await page.keyboard.press('Enter');
  await expect(deviceList(f).getByRole('option', { name: /^Stage RIO/ })).toHaveText('Stage RIO · 1 camera');
  await deviceList(f).getByRole('option', { name: /^Stage RIO/ }).click();
  // A RIO that already carries one of the project's cameras keeps its name: nothing asks to name it after this one.
  await expect(f.getByRole('dialog')).toHaveCount(0);
  await expect(cell(two, 'source')).toHaveText('Stage RIO');
  await expect(cell(two, 'sourceType')).toHaveText('RIO');
  await expect(deviceCell(f, RIO, 'cameras')).toHaveText('1 · Wide, 2 · Tight');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Tight', 'Wide']);
});

test('deleting a camera asks where: from Hubble only keeps it on its device and lists it apart, from the devices too deletes it there', async ({ page, request }) => {
  const f = await open(page, request);
  const wide = named(f, 'Wide');
  await expect(wide.locator('td.hc-row-remove button')).toHaveCount(1);
  await wide.locator('[data-action="delete-camera-row"]').click();
  const ask = f.getByRole('dialog', { name: 'Delete camera 1 · Wide?' });
  await expect(ask).toContainText('It is on Stage RIO.');
  // From Hubble only is chosen to begin with.
  await expect(ask.getByRole('radio', { name: /^Delete from Hubble only/ })).toBeChecked();
  await expect(ask.locator('[data-hubble-dialog-actions] button')).toHaveText(['Cancel', 'Delete from Hubble']);
  await ask.getByRole('radio', { name: /^Delete from the devices too/ }).check();
  await expect(ask.locator('[data-hubble-dialog-actions] button')).toHaveText(['Cancel', 'Delete from the devices']);
  await ask.getByRole('radio', { name: /^Delete from Hubble only/ }).check();
  await ask.getByRole('button', { name: 'Delete from Hubble', exact: true }).click();
  await expect(rows(f)).toHaveCount(0);
  await expect(toasts(f)).toContainText('Camera 1 deleted from Hubble. Nothing on Stage RIO changed · ⌘Z puts it back');
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  expect(await writes(request)).toBe(0);
  // The device still has it, so a read lists it apart, and says why it is there.
  await refreshAll(f);
  await expect(outside(f).locator('tbody tr')).toHaveCount(1);
  await expect(outside(f).locator('tbody tr').first()).toContainText('Stage RIO · removed from this project');
  // Moved in again, it is one of the project's.
  await outside(f).getByRole('button', { name: 'Move 1 Wide to my cameras' }).click();
  await expect(rows(f)).toHaveCount(1);
  await expect(outside(f)).toBeHidden();
  // From the devices too: it is deleted on Stage RIO at once.
  await named(f, 'Wide').locator('[data-action="delete-camera-row"]').click();
  await ask.getByRole('radio', { name: /^Delete from the devices too/ }).check();
  await ask.getByRole('button', { name: 'Delete from the devices', exact: true }).click();
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await expect(rows(f)).toHaveCount(0);
  await expect(toasts(f)).toContainText('Camera 1 cleared from Stage RIO');
});

test('a camera that was never sent is deleted without a question, and ⌘Z puts it back', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f);
  await typeInCell(cellOf(value(two, 'name')), 'Tight');
  await two.locator('[data-action="delete-camera-row"]').click();
  await expect(f.getByRole('dialog')).toHaveCount(0);
  await expect(rows(f)).toHaveCount(1);
  await cell(named(f, 'Wide'), 'name').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(rows(f)).toHaveCount(2);
  await expect(value(rows(f).nth(1), 'name')).toHaveText('Tight');
});

test('Cameras − takes away cameras that were never sent and stops at one that is on a device', async ({ page, request }) => {
  const f = await open(page, request);
  await addCamera(f);
  await stepCameras(f, 'Decrease');
  await expect(rows(f)).toHaveCount(1);
  // Wide is on Stage RIO: the count leaves it, and says how to delete it.
  await stepCameras(f, 'Decrease');
  await expect(rows(f)).toHaveCount(1);
  await expect(toasts(f)).toContainText('Camera 1 is on Stage RIO. Delete it with the bin on its row, which asks where.');
  await expect(named(f, 'Wide')).not.toHaveClass(/hc-remove-staged/);
  await expect(notSent(f)).toHaveAttribute('data-hubble-count', '0');
  expect(await writes(request)).toBe(0);
});

test('a camera whose number its device already uses says so, is not counted in Send all, and is not sent', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f);
  await typeInCell(cellOf(value(two, 'number')), '1');
  await typeInCell(cellOf(value(two, 'name')), 'Tight');
  await pickModel(f, two, /Venice-IP/);
  await pickDevice(f, two, /^Stage RIO/);
  await openPanel(f);
  await expect(panel(f)).toContainText('Number 1 is taken on Stage RIO');
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeDisabled();
  await expect(camerasLine(f)).toContainText('1 has a number its device already uses');
  // With a number of its own it goes. Stage RIO is RIO 1, numbered as the camera was, so it asks whether the RIO follows.
  await typeInCell(cellOf(value(named(f, 'Tight'), 'number')), '2');
  const renumber = f.getByRole('dialog', { name: /^Renumber (its|their) RIOs? too\?$/ });
  if (await renumber.isVisible().catch(() => false)) await renumber.getByRole('button', { name: /^Leave/ }).click();
  await expect(panel(f)).not.toContainText('is taken on');
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Tight', 'Wide']);
});

test('Send all sends what it can and names the cameras that have no controller', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f), three = await addCamera(f);
  await typeInCell(cellOf(value(two, 'name')), 'Tight');
  await pickModel(f, two, /Venice-IP/);
  await pickDevice(f, two, /^Downstream RCP/);
  await typeInCell(cellOf(value(three, 'name')), 'Crane');
  await pickModel(f, three, /Venice-IP/);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, LEAF)).toEqual(['Tight']);
  await expect(toasts(f)).toContainText('Camera 3 has no controller, so it was not sent');
  await expect(cell(named(f, 'Crane'), 'sync')).toHaveText('No controller');
});

test('choosing a camera marks its device’s row, and the Devices line names it', async ({ page, request }) => {
  const f = await open(page, request);
  await cell(named(f, 'Wide'), 'name').click();
  await expect(deviceRow(f, RIO)).toHaveClass(/hc-device-selected/);
  await expect(devicesLine(f)).toHaveText('Camera 1 is on Stage RIO');
  // Folded, the line still says where the camera is.
  await f.locator('[data-action="toggle-part"][data-part="devices"]').click();
  await expect(devicesLine(f)).toHaveText('Camera 1 is on Stage RIO');
});

test('a planned device whose name was typed is kept when its camera leaves it, and one left as Defaults made it goes', async ({ page, request }) => {
  const f = await open(page, request, { defaults: true });
  const two = await addCamera(f), three = await addCamera(f);
  await pickType(f, two, 'RIO');
  await pickType(f, three, 'RIO');
  await expect(planned(f)).toHaveCount(2);
  const second = planned(f).nth(1);
  await typeInCell(second.locator('td[data-hubble-column="name"]'), 'Crane RIO');
  await expect(cell(three, 'source')).toHaveText('Crane RIO');
  // Camera 2's RIO is as Defaults made it: it goes with the camera.
  await pickType(f, two, 'Not set');
  await expect(planned(f)).toHaveCount(1);
  // Camera 3's was named by hand: it stays, planned, with no camera.
  await pickType(f, three, 'Not set');
  await expect(planned(f)).toHaveCount(1);
  await expect(planned(f).first().locator('td[data-hubble-column="name"]')).toContainText('Crane RIO');
  await expect(planned(f).first().locator('[data-device-column="cameras"]')).toHaveText('');
  // It is offered again, by its name.
  await pickDevice(f, three, /^Crane RIO/);
  await expect(cell(three, 'source')).toHaveText('Crane RIO');
});

test('Devices says which cameras a device carries, and a camera is given its device only in its own row', async ({ page, request }) => {
  const f = await open(page, request);
  const cameras = deviceCell(f, RIO, 'cameras');
  await expect(cameras).toHaveText('1 · Wide');
  await expect(cameras).toHaveAttribute('data-hubble-tip', 'A camera is given its device in its own row, under Controller.');
  // The cell is not a list: Enter and typing on it change nothing.
  await cameras.click();
  await page.keyboard.press('Enter');
  await expect(f.getByRole('listbox')).toHaveCount(0);
  await page.keyboard.type('x');
  await expect(cameras).toHaveText('1 · Wide');
  // Moving the camera from its own row is what changes it.
  await pickDevice(f, named(f, 'Wide'), /^Downstream RCP/);
  const move = f.getByRole('dialog', { name: /^Move camera 1 to Downstream RCP/ });
  await move.getByRole('button', { name: 'Move camera 1', exact: true }).click();
  await expect(deviceCell(f, LEAF, 'cameras')).toHaveText('1 · Wide');
  await expect(deviceCell(f, RIO, 'cameras')).toHaveText('');
});

test('a found device said to be Not ours is left out of what is found, for this project, and Add all only adds', async ({ page, request }) => {
  const f = await open(page, request, { spareRio: true });
  const SPARE = 'CY-RIO-1-60', found = () => devices(f).locator('tr[data-device-found]');
  await refreshAll(f);
  await expect(found().filter({ hasText: SPARE })).toHaveCount(1, { timeout: 15000 });
  const notOurs = found().filter({ hasText: SPARE }).locator('[data-action="hide-found-device"]');
  await expect(notOurs).toHaveText('Not ours');
  await notOurs.click();
  await expect(found()).toHaveCount(0);
  await expect(toasts(f)).toContainText(SPARE + ' is left out of what is found in this project');
  await settled(request);
  await expect.poll(async () => (await savedContent(request)).remiView?.notOurs).toEqual([SPARE]);
  // Another read finds it on the network again, and it stays out of the list.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await refreshAll(f);
  await expect(toasts(f)).toContainText('Settings refreshed');
  await expect(found()).toHaveCount(0);
  // Nothing was sent to it, or to anything else.
  expect(await writes(request)).toBe(0);
});

test('removing the device that is the Master RCP leaves its camera in the project as Master with no Master RCP, and Undo removal puts it back', async ({ page, request }) => {
  const f = await open(page, request);
  await choose(f, 'Master RCP', 'Master RCP');
  const two = await addCamera(f);
  await typeInCell(cellOf(value(two, 'name')), 'Jib');
  await pickType(f, two, 'Master');
  await expect(cell(two, 'source')).toHaveText('Master RCP');
  await deviceRow(f, MASTER).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, MASTER)).toHaveCount(0);
  await expect(toasts(f)).toContainText('Master RCP is Not set until it is back or you choose another');
  // The camera is still the project's, and still follows the master: there just is none now.
  await expect(rows(f)).toHaveCount(2);
  const jib = named(f, 'Jib');
  await expect(cell(jib, 'sourceType')).toHaveText('Master');
  await expect(cell(jib, 'source')).toHaveText('No Master RCP · was Master RCP (1-20)');
  await expect(cell(jib, 'sync')).toHaveText('No Master RCP');
  await f.locator('[data-part-head="devices"] [data-action="undo-remove-device"]').click();
  await expect(deviceRow(f, MASTER)).toHaveCount(1);
  await expect(cell(named(f, 'Jib'), 'sourceType')).toHaveText('Master');
  await expect(cell(named(f, 'Jib'), 'source')).toHaveText('Master RCP');
  expect(await writes(request)).toBe(0);
});

test('each sheet opens once at the zoom an earlier version kept for it, and that value leaves the saved place', async ({ page, request }) => {
  const f = await open(page, request);
  const zoom = (owner: string) => f.locator('#hc-setup [data-sheet-zoom="' + owner + '"]');
  await expect(zoom('devices')).toContainText('100%');
  await expect(zoom('__camera-setup__')).toContainText('100%');
  // As 0.9.0 left the place: a zoom for Devices, for Camera Configuration, for the REMI Matrix's own sheet and for
  // one controller's sheet under By controller, which this opening never shows.
  const place = (await rpc(request)('page-view')).view ?? {};
  await rpc(request)('page-view', { ...place, remiView: { ...(place.remiView ?? {}), devices: { ...(place.remiView?.devices ?? {}), zoom: 1.5, cameraZoom: { '__camera-setup__': 0.8, '__all-cameras__': 1.2, [MASTER]: 1.5 } } } });
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(zoom('devices')).toContainText('150%');
  await expect(zoom('__camera-setup__')).toContainText('80%');
  // Hubble has kept each under its sheet's own name (seedSpreadsheetZoom), the sheet that is not on the page too.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('hubble.module-sheet-zoom.v1') || '{}'))).toEqual({ devices: 1.5, 'camera-configuration': 0.8, ['controller:' + MASTER]: 1.5 });
  // The place is then saved again without them, the REMI Matrix's too: that sheet is gone.
  await expect.poll(async () => { const kept = (await rpc(request)('page-view')).view?.remiView?.devices ?? {}; return ['zoom' in kept, 'cameraZoom' in kept]; }, { timeout: 10000 }).toEqual([false, false]);
  // Hubble keeps each sheet's zoom from here on: back at 100%, a reload does not bring the old zoom again.
  await zoom('devices').getByRole('button', { name: /100%|150%/ }).click();
  await expect(zoom('devices')).toContainText('100%');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('hubble.module-sheet-zoom.v1') || '{}'))).toEqual({ 'camera-configuration': 0.8, ['controller:' + MASTER]: 1.5 });
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(zoom('devices')).toContainText('100%');
  await expect(zoom('__camera-setup__')).toContainText('80%');
});

test('a layout saved before Configuration that hid the Camera group opens with Control and Sync hidden too, as they were inside it', async ({ page, request }) => {
  const f = await open(page, request);
  const { revision, plan } = await rpc(request)('read-plan');
  plan.uiState = { ...(plan.uiState ?? {}), privateContent: { revision: 6, ...(plan.uiState?.privateContent ?? {}) } };
  // As 0.9.0 saved it: no lane order, and Camera among the hidden groups. Control, Camera Enabled, Priority, Recording,
  // Recording status and Sync were columns of that group then.
  plan.uiState.privateContent.cameraLayouts = { ...(plan.uiState.privateContent.cameraLayouts ?? {}),
    '__camera-setup__': { version: 2, columns: {}, rows: {}, groups: {}, hiddenGroups: ['camera'], textSize: 13 } };
  expect((await rpc(request)('save-plan', { revision, plan })).revision).toBeTruthy();
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const head = (field: string) => setup(f).locator('thead th[data-field-header="' + field + '"]');
  await expect(head('sourceType')).toHaveCount(1);
  for (const field of ['model', 'control', 'cameraEnabled', 'recording', 'cameraStatus', 'sync']) await expect(head(field)).toHaveCount(0);
  expect(await lanes(f)).toEqual(['camera', 'controller', 'remi', 'lens', 'iris', 'zoom', 'focus']);
});
