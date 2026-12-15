import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { pickChoice } from './guide-controls.js';

// The page's text size (owner decision 24): Hubble's text-size control, − 13 +, in the toolbar of each tab that shows a
// sheet, left of the sheet's zoom, the two in a group of their own. One size for the page, as ⌘+ and ⌘− set it before
// HubDash took those keys: a press draws the sheet on screen at once, before anything is saved, the other sheets right
// after it, and saves it in each camera sheet's layout (cameraLayouts' textSize), where the page always kept it, with no
// step to undo. Devices, Panel settings and Defaults draw Camera Configuration's. A layout saved with a size of its own
// still draws it. Every press here is a real click; ⌘ plays no part but for ⌘Z and ⌘⇧Z.
const ui = (page: Page) => page.frameLocator('iframe');
const inspect = async (request: APIRequestContext) => (await request.get('/__inspect')).json();
const read = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result;
const layouts = async (request: APIRequestContext) => (await read(request)).plan?.uiState?.privateContent?.cameraLayouts ?? {};
const savedSizes = async (request: APIRequestContext) => Object.fromEntries(Object.entries(await layouts(request)).map(([id, layout]) => [id, (layout as { textSize?: number }).textSize]));
const panel = (f: FrameLocator) => f.locator('.hc-panel:not([hidden])');
const strip = (f: FrameLocator) => panel(f).locator('[data-hubble-strip="toolbar"]').first();
// Hubble's control, in the open tab's toolbar.
const control = (f: FrameLocator) => strip(f).locator('[data-text-size]');
const shown = (f: FrameLocator) => control(f).getByLabel('Workbook text size value');
const bigger = (f: FrameLocator) => control(f).getByRole('button', { name: 'Increase text size' });
const smaller = (f: FrameLocator) => control(f).getByRole('button', { name: 'Decrease text size' });
// A sheet's text as Hubble draws it: a cell's font, and the size the page handed it.
const font = (cell: Locator) => cell.evaluate(element => getComputedStyle(element).fontSize);
const handed = (table: Locator) => table.evaluate(element => (element as HTMLElement).style.getPropertyValue('--hubble-sheet-text-size'));
const setupSheet = (f: FrameLocator) => f.locator('#hc-setup table[data-camera-device="__camera-setup__"]');
// The REMI Matrix's own sheet is gone: its columns are the REMI lane of Configuration's camera sheet.
const matrixSheet = setupSheet;
const controllerSheet = (f: FrameLocator, id: string) => f.locator('[data-controller="' + id + '"] table[data-camera-device="' + id + '"]');
const devicesSheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const panelSheet = (f: FrameLocator) => f.locator('.cv-panel-host[data-hubble-sheet]');
const nameCell = (table: Locator) => table.locator('td[data-hubble-column="name"]').first();
// Devices, Camera Configuration and the REMI Matrix are one tab, Configuration. The sheets of each controller are the
// second choice of View on its toolbar, and clicking the tab comes back to all the cameras over the devices.
const tab = (f: FrameLocator, name: string) => f.locator('[data-tab="' + (['devices', 'assignment'].includes(name) ? 'setup' : name) + '"]').click();
const byController = (f: FrameLocator) => tab(f, 'setup').then(() => pickChoice(panel(f), 'View', 'By controller'));
const matrix = (f: FrameLocator) => tab(f, 'setup');

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('#cyanview-design')).toBeVisible();
  // The sample is saved as a workspace once the REMI Matrix is first drawn.
  await tab(f, 'assignment');
  await expect.poll(async () => !!(await read(request)).plan).toBe(true);
  await expect.poll(async () => (await inspect(request)).planSavePending).toBe(0);
  await tab(f, 'devices');
  return f;
}
async function savePlan(request: APIRequestContext, change: (data: Record<string, any>) => void) {
  const previous = await read(request), plan = previous.plan;
  change(plan.uiState.privateContent);
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
  return plan;
}

test('the text size is in the toolbar of each tab with a sheet, left of its zoom, and a press draws the sheet before it is saved', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  // Devices, Camera Configuration, the REMI Matrix in both views and Panel settings each have it, at the page's 13, and on
  // a sheet that fills its tab it is just left of the zoom (− 13 + − 100% +).
  for (const [name, view] of [['setup', null], ['setup', 'By controller'], ['panel', null]] as const) {
    await tab(f, name);
    if (view) await pickChoice(panel(f), 'View', view);
    await expect(control(f)).toHaveCount(1);
    await expect(shown(f)).toHaveText('13');
    // Configuration's zoom is its cameras' own, on the Cameras line (Dec 14, 2026); the page's text size is the toolbar's.
    if (name === 'setup' && !view) await expect(f.locator('#hc-setup [data-part-head="cameras"] [data-sheet-zoom="__camera-setup__"]')).toBeVisible();
    if (name === 'panel') {
      await expect(control(f).locator('xpath=following-sibling::*[1]')).toHaveAttribute('data-sheet-zoom', /./);
      const size = (await control(f).boundingBox())!, zoom = (await control(f).locator('xpath=following-sibling::*[1]').boundingBox())!;
      expect(Math.abs((size.y + size.height / 2) - (zoom.y + zoom.height / 2))).toBeLessThanOrEqual(1);
      expect(zoom.x).toBeGreaterThan(size.x + size.width);
    }
  }
  // Camera Configuration: a press draws the sheet at once, with the save held back, and every other sheet with it.
  await tab(f, 'setup');
  const cell = nameCell(setupSheet(f));
  expect(await font(cell)).toBe('13px');
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await bigger(f).click();
  expect(await font(cell)).toBe('14px');
  await expect(shown(f)).toHaveText('14');
  // The sheets on other tabs that are on the page, the Devices sheet and Panel settings, take it right after the frame.
  await expect.poll(() => font(nameCell(devicesSheet(f)))).toBe('14px');
  await expect.poll(() => handed(panelSheet(f))).toBe('14px');
  await expect.poll(async () => (await inspect(request)).planSavePending).toBeGreaterThan(0);
  expect(Object.values(await savedSizes(request)).every(size => size === 13)).toBe(true);
  // A second press while the first save is held is taken too.
  await bigger(f).click();
  expect(await font(cell)).toBe('15px');
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  await expect.poll(() => savedSizes(request)).toEqual({ '__camera-setup__': 15, rcp1: 15, rcp2: 15, rio1: 15, rio2: 15, rio3: 15, '__all-cameras__': 15 });
  // Every other tab shows the size, and its sheet is drawn at it.
  await tab(f, 'devices');
  await expect(shown(f)).toHaveText('15');
  expect(await font(nameCell(devicesSheet(f)))).toBe('15px');
  await matrix(f);
  await expect(shown(f)).toHaveText('15');
  expect(await handed(matrixSheet(f))).toBe('15px');
  await byController(f);
  await expect(shown(f)).toHaveText('15');
  expect(await font(nameCell(controllerSheet(f, 'rcp1')))).toBe('15px');
  await tab(f, 'panel');
  await expect(shown(f)).toHaveText('15');
  expect(await handed(panelSheet(f))).toBe('15px');
  // − from Panel settings puts every sheet down again.
  await smaller(f).click(); await smaller(f).click(); await smaller(f).click();
  await expect(shown(f)).toHaveText('12');
  expect(await handed(panelSheet(f))).toBe('12px');
  await expect.poll(() => savedSizes(request)).toEqual({ '__camera-setup__': 12, rcp1: 12, rcp2: 12, rio1: 12, rio2: 12, rio3: 12, '__all-cameras__': 12 });
  // Saved with the workspace, so the page opens at it again.
  await page.reload();
  await expect(f.locator('#cyanview-design')).toBeVisible();
  await tab(f, 'setup');
  await expect(shown(f)).toHaveText('12');
  await expect.poll(() => font(nameCell(setupSheet(f)))).toBe('12px');
  await tab(f, 'devices');
  await expect(shown(f)).toHaveText('12');
  await expect.poll(() => font(nameCell(devicesSheet(f)))).toBe('12px');
  expect((await inspect(request)).actions).toEqual([]);
  expect(errors).toEqual([]);
});

test('a workspace saved with sizes of its own opens as it was, and a press puts every sheet at one size from the one on screen', async ({ page, request }) => {
  const f = await open(page, request);
  // As an earlier version left it: ⌘+ had put every sheet at 16, a controller found later is at 13, and one layout was
  // saved before text sizes were kept.
  await savePlan(request, data => {
    for (const id of Object.keys(data.cameraLayouts)) data.cameraLayouts[id].textSize = 16;
    data.cameraLayouts.rio1.textSize = 13;
    delete data.cameraLayouts['__all-cameras__'].textSize;
  });
  await page.reload();
  await expect(f.locator('#cyanview-design')).toBeVisible();
  await tab(f, 'setup');
  await expect(shown(f)).toHaveText('16');
  await expect.poll(() => font(nameCell(setupSheet(f)))).toBe('16px');
  await tab(f, 'devices');
  await expect(shown(f)).toHaveText('16');
  await expect.poll(() => font(nameCell(devicesSheet(f)))).toBe('16px');
  await byController(f);
  await expect(shown(f)).toHaveText('16');
  for (const id of ['rcp1', 'rcp2', 'rio2', 'rio3']) expect(await handed(controllerSheet(f, id))).toBe('16px');
  expect(await handed(controllerSheet(f, 'rio1'))).toBe('13px');
  // Back on all the cameras, the control shows what that sheet is drawn at.
  await matrix(f);
  await expect(shown(f)).toHaveText('16');
  await expect.poll(() => handed(matrixSheet(f))).toBe('16px');
  // Opening it changed no size. The REMI Matrix's own layout, saved with none, is no sheet any more and keeps none.
  const opened = await savedSizes(request);
  expect({ ...opened, '__all-cameras__': opened['__all-cameras__'] ?? 13 }).toEqual({ '__camera-setup__': 16, rcp1: 16, rcp2: 16, rio1: 13, rio2: 16, rio3: 16, '__all-cameras__': 13 });
  // + goes up from the 16 on screen, and every sheet takes the one size, the controller left at 13 too.
  await bigger(f).click();
  await expect(shown(f)).toHaveText('17');
  expect(await handed(matrixSheet(f))).toBe('17px');
  await expect.poll(() => savedSizes(request)).toEqual({ '__camera-setup__': 17, rcp1: 17, rcp2: 17, rio1: 17, rio2: 17, rio3: 17, '__all-cameras__': 17 });
  await byController(f);
  for (const id of ['rcp1', 'rio1']) expect(await handed(controllerSheet(f, id))).toBe('17px');
  expect((await inspect(request)).actions).toEqual([]);
});

test('a controller with no layout yet opens at the page’s text size', async ({ page, request }) => {
  const f = await open(page, request);
  // Saved by a copy that never drew RIO 02's sheet: Camera Configuration's 16 is the page's.
  await savePlan(request, data => {
    for (const id of Object.keys(data.cameraLayouts)) data.cameraLayouts[id].textSize = 16;
    delete data.cameraLayouts.rio2;
  });
  await page.reload();
  await expect(f.locator('#cyanview-design')).toBeVisible();
  await byController(f);
  await expect.poll(() => handed(controllerSheet(f, 'rio2'))).toBe('16px');
  expect(await handed(controllerSheet(f, 'rio1'))).toBe('16px');
});

test('a controller added after the size was set opens at it', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const f = ui(page), LEAF = 'CY-RCP-1-30';
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const leafRow = f.locator('[data-role="device-sheet"] tr[data-device-row="' + LEAF + '"]');
  await leafRow.locator('[data-action="remove-device"]').click();
  await expect(leafRow).toHaveCount(0);
  await expect.poll(async () => Object.keys(await layouts(request))).not.toContain(LEAF);
  await savePlan(request, data => { for (const id of Object.keys(data.cameraLayouts)) data.cameraLayouts[id].textSize = 17; });
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-device-add]').fill('10.192.1.30');
  await f.locator('[data-device-add]').press('Enter');
  await expect(leafRow).toHaveCount(1);
  await byController(f);
  await expect.poll(() => handed(controllerSheet(f, LEAF))).toBe('17px');
  await expect.poll(async () => (await layouts(request))[LEAF]?.textSize).toBe(17);
});

test('a press leaves the sheets’ layout steps to undo and redo, and they keep the size it set', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  await tab(f, 'setup');
  const layout = panel(f).getByRole('radiogroup', { name: 'Layout', exact: true });
  const rows = layout.getByRole('radio', { name: 'Cameras in rows', exact: true }), columns = layout.getByRole('radio', { name: 'Cameras in columns', exact: true });
  // A layout step, then a press: the step is still there to undo, and the undo leaves the size as the press set it.
  await columns.click();
  await expect(columns).toBeChecked();
  await bigger(f).click();
  await expect(shown(f)).toHaveText('14');
  await setupSheet(f).locator('td[data-camera]').first().click();
  await page.keyboard.press('Meta+z');
  await expect(rows).toBeChecked();
  await expect(shown(f)).toHaveText('14');
  expect(await font(nameCell(setupSheet(f)))).toBe('14px');
  // A press between the undo and the redo leaves the redo too.
  await smaller(f).click(); await smaller(f).click();
  await expect(shown(f)).toHaveText('12');
  await nameCell(setupSheet(f)).click();
  await page.keyboard.press('Meta+Shift+z');
  await expect(columns).toBeChecked();
  await expect(shown(f)).toHaveText('12');
  await expect(f.getByText('this history entry is no longer available')).toHaveCount(0);
  await expect.poll(async () => (await inspect(request)).planSavePending).toBe(0);
  const saved = await read(request);
  expect(saved.plan.uiState.privateContent.cameraSheetsByDevice['__camera-setup__'].sheets[0].view).toBe('columns');
  expect(Object.values(await savedSizes(request)).every(size => size === 12)).toBe(true);
  expect(errors).toEqual([]);
});

test('a press draws the sheet on screen in its own task and the sheets out of sight after it, with one save', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  await tab(f, 'setup');
  await expect.poll(async () => (await inspect(request)).planSavePending).toBe(0);
  const saves = (await inspect(request)).planSaves;
  // What each sheet is drawn at once the press's click is handled, before the page can draw a frame: the click reaches
  // the window after Hubble's button has handled it.
  await setupSheet(f).evaluate(table => {
    const page = table.ownerDocument;
    const size = (sheet: string) => { const table = page.querySelector(sheet); return table ? getComputedStyle(table).getPropertyValue('--hubble-sheet-text-size').trim() : 'none'; };
    page.defaultView!.addEventListener('click', () => {
      (page.defaultView as unknown as { atPress: Record<string, string> }).atPress = {
        setup: size('#hc-setup table[data-camera-device="__camera-setup__"]'), devices: size('[data-role="device-sheet"] table'), panel: size('.cv-panel-host table'),
      };
    }, { once: true });
  });
  await bigger(f).click();
  const atPress = await setupSheet(f).evaluate(table => (table.ownerDocument.defaultView as unknown as { atPress: Record<string, string> }).atPress);
  // The Devices sheet is on the same page as the cameras now, so it is on screen and drawn in the same frame.
  expect(atPress).toEqual({ setup: '14px', devices: '14px', panel: '13px' });
  // The sheets out of sight follow right after it, with no other press.
  await expect.poll(() => font(nameCell(devicesSheet(f)))).toBe('14px');
  await expect.poll(() => handed(panelSheet(f))).toBe('14px');
  await expect.poll(() => savedSizes(request)).toEqual({ '__camera-setup__': 14, rcp1: 14, rcp2: 14, rio1: 14, rio2: 14, rio3: 14, '__all-cameras__': 14 });
  expect((await inspect(request)).planSaves).toBe(saves + 1);
  // Each tab opens with its sheet at the size.
  await tab(f, 'devices');
  expect(await font(nameCell(devicesSheet(f)))).toBe('14px');
  await matrix(f);
  expect(await handed(matrixSheet(f))).toBe('14px');
  await byController(f);
  expect(await font(nameCell(controllerSheet(f, 'rcp1')))).toBe('14px');
  await tab(f, 'panel');
  expect(await handed(panelSheet(f))).toBe('14px');
  expect(errors).toEqual([]);
});

// The open tab's toolbar: each control that overlaps another, or runs past the toolbar's edge.
const toolbarClashes = (f: FrameLocator, bar: Locator = strip(f)) => bar.evaluate(toolbar => {
  const box = toolbar.getBoundingClientRect(), clashes: string[] = [];
  const controls = [...toolbar.querySelectorAll('button, select, input, output, [role="radiogroup"]')].filter(element => element.getClientRects().length && element.getBoundingClientRect().width > 0);
  const leaves = controls.filter(element => !controls.some(other => other !== element && element.contains(other)));
  const name = (element: Element) => element.getAttribute('aria-label') || element.textContent!.trim().slice(0, 24);
  leaves.forEach((element, i) => {
    const a = element.getBoundingClientRect();
    if (a.right > box.right + 0.5 || a.left < box.left - 0.5) clashes.push(name(element) + ' past the edge');
    for (const other of leaves.slice(i + 1)) {
      const b = other.getBoundingClientRect();
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) clashes.push(name(element) + ' over ' + name(other));
    }
  });
  return clashes;
});
// Headless Chromium hides scrollbars unless told not to; a Mac set to show them always draws classic ones.
for (const scrollbars of ['hidden', 'classic'] as const) test('with ' + scrollbars + ' scrollbars the text size and the zoom are a group of their own, so a narrow toolbar wraps them whole and no control overlaps another', async ({ page: own, request, playwright, baseURL }) => {
  const browser = scrollbars === 'classic' ? await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }) : null;
  const page = browser ? await (await browser.newContext({ baseURL, viewport: { width: 1600, height: 1100 }, colorScheme: 'dark' })).newPage() : own;
  try {
    const f = await open(page, request);
    for (const [name, view] of [['setup', null], ['setup', 'By controller'], ['panel', null]] as const) {
      await page.setViewportSize({ width: 1600, height: 1100 });
      await tab(f, name);
      if (view) await pickChoice(panel(f), 'View', view);
      // Beside the zoom, the two alone in their group, as FS-HDR's zoom is. Configuration's text size is alone in its
      // group, its sheets' zooms being on their own lines.
      if (name === 'setup' && !view) await expect(control(f).locator('xpath=..').locator(':scope > *')).toHaveCount(1);
      if (name === 'panel') {
        const group = control(f).locator('xpath=..');
        await expect(group).toHaveAttribute('data-hubble-group', '');
        await expect(group.locator(':scope > *')).toHaveCount(2);
        await expect(group.locator(':scope > [data-sheet-zoom]')).toHaveCount(1);
      }
      for (const width of [720, 680, 640, 600]) {
        await page.setViewportSize({ width, height: 1100 });
        await expect.poll(() => toolbarClashes(f), { message: name + (view ? ' ' + view : '') + ' at ' + width + 'px' }).toEqual([]);
        // The Cameras and Devices lines hold their own tools, and wrap them as the toolbar does.
        if (name === 'setup') for (const line of await panel(f).locator('.cv-part-head:visible').all())
          await expect.poll(() => toolbarClashes(f, line), { message: 'a part line of ' + name + (view ? ' ' + view : '') + ' at ' + width + 'px' }).toEqual([]);
      }
    }
  } finally { await browser?.close(); }
});

test('a save that fails puts the size back on every sheet and control', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  await tab(f, 'devices');
  const cell = nameCell(devicesSheet(f));
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await bigger(f).click();
  expect(await font(cell)).toBe('14px');
  await expect(shown(f)).toHaveText('14');
  await expect.poll(async () => (await inspect(request)).planSavePending).toBeGreaterThan(0);
  await request.post('/__simulate', { data: { failPlanWrite: true, releasePlanWrites: true } });
  await expect(f.locator('[data-hubble-toasts]')).toContainText('Simulated storage failure');
  await expect(shown(f)).toHaveText('13');
  await expect.poll(() => font(cell)).toBe('13px');
  await tab(f, 'setup');
  await expect(shown(f)).toHaveText('13');
  await expect.poll(() => font(nameCell(setupSheet(f)))).toBe('13px');
  expect(Object.values(await savedSizes(request)).every(size => size === 13)).toBe(true);
  // The control still works after it.
  await bigger(f).click();
  await expect.poll(() => savedSizes(request)).toEqual({ '__camera-setup__': 14, rcp1: 14, rcp2: 14, rio1: 14, rio2: 14, rio3: 14, '__all-cameras__': 14 });
  expect(errors).toEqual([]);
});
