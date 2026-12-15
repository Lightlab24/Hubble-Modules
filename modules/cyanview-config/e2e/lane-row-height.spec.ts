import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { choose, oneMoreCamera, pickDevice } from './guide-controls.js';

// A row is as high with a lane minimized as with it open (owner, Dec 15, 2026: "minimizing or expanding a lane must
// never change the height of rows"). Two things in a cell made a row's line taller than the row whenever their column
// showed: the REMI receiver's name in the column names' row, and the quiet note after a camera's Device ("planned",
// "moving to RCP 3"). Every row of Configuration's camera sheet is measured with each lane minimized and open, at
// text sizes 10, 13, 17 and 18 and at more than one zoom, with real clicks on the preview's simulated rig.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const grid = (f: FrameLocator) => setup(f).locator('table[role="grid"]');
const head = (f: FrameLocator, lane: string) => setup(f).locator('thead tr.hc-camera-bands th[data-camera-lane="' + lane + '"]');
const box = (f: FrameLocator, lane: string) => head(f, lane).locator('button.hubble-action-disclosure-button');
const cameraCell = (row: Locator, column: string) => row.locator('[data-column="' + column + '"]');
const cameraRow = (f: FrameLocator, number: string) => setup(f).locator('xpath=.//tbody/tr[@data-id][.//*[@data-field="number"][normalize-space(.)="' + number + '"]]');
const deviceRow = (f: FrameLocator, id: string) => f.locator('tr[data-device-row="' + id + '"]');
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const strip = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"]').first();
// The camera sheet's zoom is on the Cameras line (0.10.0); the page's text size stays in the toolbar.
const camerasLine = (f: FrameLocator) => f.locator('.cv-part-head[data-part-head="cameras"]');
const textSize = (f: FrameLocator) => strip(f).locator('[data-text-size]');
const lanes = ['camera', 'controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync'];
const DOWNSTREAM = 'CY-RCP-1-30';

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, defaults: true, remi: true, reachAll: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  await expect(grid(f)).toBeVisible();
  for (const lane of lanes) await expect(head(f, lane).locator('.hubble-spreadsheet-lane-header')).toBeVisible();
  return f;
}
async function planRcp(f: FrameLocator, fill: (dialog: Locator) => Promise<void>) {
  await choose(f, 'Plan a device', 'RCP');
  const dialog = f.getByRole('dialog', { name: 'Plan an RCP', exact: true });
  await expect(dialog).toBeVisible();
  await fill(dialog);
  await expect(dialog).toBeHidden();
}
/** Camera 1 waits to move to an RCP that isn't here yet, and a new camera 2 is on a planned RCP. */
async function plannedAndMoving(f: FrameLocator, request: APIRequestContext) {
  await deviceRow(f, DOWNSTREAM).locator('[data-action="remove-device"]').click();
  await expect(deviceRow(f, DOWNSTREAM)).toHaveCount(0);
  await planRcp(f, async dialog => {
    const list = dialog.getByRole('combobox', { name: 'For camera', exact: true });
    await list.selectOption((await list.locator('option', { hasText: '1 · ' }).first().getAttribute('value'))!);
    await dialog.locator('[data-blank-add-field="number"]').fill('3');
    await dialog.getByRole('button', { name: /^Add RCP 3 for / }).click();
  });
  await expect(cameraCell(cameraRow(f, '1'), 'source').locator('[data-later]').first()).toHaveAttribute('data-later', 'moving to RCP 3');
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(before + 1);
  await planRcp(f, async dialog => {
    const list = dialog.getByRole('combobox', { name: 'For camera', exact: true });
    await list.selectOption((await list.locator('option', { hasText: 'No camera yet' }).first().getAttribute('value'))!);
    await dialog.locator('[data-blank-add-field="name"]').fill('Truck RCP');
    await dialog.locator('[data-blank-add-field="name"]').press('Enter');
  });
  await pickDevice(f, cameraRow(f, '2'), 'Truck RCP');
  await expect(cameraCell(cameraRow(f, '2'), 'source').locator('[data-later]').first()).toHaveAttribute('data-later', 'planned');
  await settled(request);
}
/** Every row's height in the grid's own pixels, whatever its zoom, and which lanes are open. */
const rowHeights = (f: FrameLocator) => grid(f).evaluate(element => {
  const table = element as HTMLTableElement, zoom = (table as unknown as { currentCSSZoom?: number }).currentCSSZoom || 1;
  return [...table.rows].map(row => Math.round(row.getBoundingClientRect().height / zoom * 100) / 100);
});
const isOpen = async (f: FrameLocator, lane: string) => (await box(f, lane).getAttribute('aria-label'))!.startsWith('Collapse');
async function setLane(f: FrameLocator, lane: string, open: boolean) {
  if (await isOpen(f, lane) !== open) await box(f, lane).click();
  await expect(box(f, lane)).toHaveAttribute('aria-label', (open ? 'Collapse ' : 'Expand ') + (await head(f, lane).locator('.hubble-spreadsheet-lane-name').innerText()).trim());
}
async function toTextSize(f: FrameLocator, size: number) {
  const shown = textSize(f).getByLabel('Workbook text size value');
  for (let guard = 0; guard < 12 && Number(await shown.innerText()) !== size; guard++)
    await textSize(f).getByRole('button', { name: Number(await shown.innerText()) < size ? 'Increase text size' : 'Decrease text size' }).click();
  await expect(shown).toHaveText(String(size));
}
const zoomOf = (f: FrameLocator) => grid(f).evaluate(element => Number((element as HTMLElement).style.zoom || 1));

/** Every folding lane keeps no column when minimized, so minimizing Controller hides Type and Device. */
async function keepNothingMinimized(page: Page, request: APIRequestContext, f: FrameLocator) {
  const previous = (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result, plan = previous.plan;
  const layout = plan.uiState.privateContent.cameraLayouts['__camera-setup__'];
  layout.groups ??= {};
  for (const lane of ['camera', 'controller', 'remi', 'control', 'lens']) layout.groups[lane] = { order: layout.groups[lane]?.order ?? [], collapsed: [] };
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
  await page.reload();
  await expect(grid(f)).toBeVisible();
  for (const lane of lanes) await expect(head(f, lane).locator('.hubble-spreadsheet-lane-header')).toBeVisible();
  await expect(box(f, 'controller')).toBeEnabled();
}
/** Measures every row with each lane minimized and open, at each zoom and text size. Answers what was read and what changed. */
async function sweep(f: FrameLocator, zooms: number[], label: string) {
  const report: string[] = [], changed: string[] = [];
  // A lane that keeps every column has nothing to minimize: its box is off.
  const folds: string[] = [];
  for (const lane of lanes) if (await box(f, lane).isEnabled()) folds.push(lane);
  for (const zoomPresses of zooms) {
    const press = (back: boolean) => camerasLine(f).getByRole('button', { name: (zoomPresses > 0) !== back ? 'Zoom in' : 'Zoom out', exact: true });
    for (let index = 0; index < Math.abs(zoomPresses); index++) await press(false).click();
    const zoom = await zoomOf(f);
    for (const size of [10, 13, 17, 18]) {
      await toTextSize(f, size);
      const at = label + ', zoom ' + zoom + ', text ' + size + ', ';
      // Every lane open: the widest sheet, with Device and the REMI receivers showing.
      for (const lane of folds) await setLane(f, lane, true);
      const open = await rowHeights(f);
      report.push(at + 'all open: ' + open.join(' '));
      // No camera's row is taller than another's: the planned and the moving camera's rows are a plain camera's.
      if (new Set(open.slice(2)).size !== 1) changed.push(at + 'camera rows differ: ' + open.join(' '));
      for (const lane of folds) {
        await setLane(f, lane, false);
        const minimized = await rowHeights(f);
        if (minimized.join() !== open.join()) changed.push(at + lane + ' minimized: ' + minimized.join(' ') + ' (all open: ' + open.join(' ') + ')');
        await setLane(f, lane, true);
      }
      for (const lane of folds) await setLane(f, lane, false);
      const all = await rowHeights(f);
      report.push(at + 'all minimized: ' + all.join(' '));
      if (all.join() !== open.join()) changed.push(at + 'all minimized: ' + all.join(' ') + ' (all open: ' + open.join(' ') + ')');
    }
    for (let index = 0; index < Math.abs(zoomPresses); index++) await press(true).click();
  }
  return { report, changed };
}

test('every row of the camera sheet keeps its height when a lane is minimized or opened, at every text size and zoom', async ({ page, request }) => {
  test.setTimeout(480000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  await plannedAndMoving(f, request);
  // As the page comes: Controller and Sync keep every column, and the others keep a few.
  const kept = await sweep(f, [0], 'lanes as they come');
  // Minimized to nothing, at 100%, zoomed in and zoomed out.
  await keepNothingMinimized(page, request, f);
  await expect(cameraCell(cameraRow(f, '2'), 'source').locator('[data-later]').first()).toHaveAttribute('data-later', 'planned');
  const none = await sweep(f, [0, 2, -3], 'lanes that keep nothing');
  console.log([...kept.report, ...none.report].join('\n'));
  const changed = [...kept.changed, ...none.changed];
  expect(changed, changed.join('\n')).toEqual([]);
  expect(errors).toEqual([]);
});
