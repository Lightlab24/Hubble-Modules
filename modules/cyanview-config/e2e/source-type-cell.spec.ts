import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { press } from './guide-controls.js';

// On a Hubble whose controls draw a segmented choice in a sheet cell (module-controls-cell-v1, Hubble 2.4.0-beta.11),
// Source type on Camera Configuration is Hubble's segmented control, 24 px high in its 36 px row, driving the page's
// own Master / RCP / RIO buttons underneath. It runs only against such a build: CYANVIEW_RENDERER_ASSETS at its
// renderer assets and CYANVIEW_EXPECT_CELL=1. On an older Hubble the page's own buttons stay, as every other spec uses.
test.skip(!process.env.CYANVIEW_EXPECT_CELL, 'needs Hubble controls with module-controls-cell-v1');

const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const sourceType = (r: Locator) => cell(r, 'sourceType');

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, defaults: true } });
  await page.goto('/?cell');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await press(f.locator('[data-action="setup-mode"][data-mode="on"]'));
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  return f;
}

test('Source type is Hubble’s segmented control in its cell, and a click picks the side as the page’s own button did', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await press(setup(f).locator('[data-count-step="1"]'));
  await expect(rows).toHaveCount(before + 1);
  const camera = setup(f).locator('tbody tr[data-id="' + await rows.last().getAttribute('data-id') + '"]');
  const group = sourceType(camera).getByRole('radiogroup');
  await expect(group).toBeVisible();
  await expect(group.getByRole('radio')).toHaveText(['Master', 'RCP', 'RIO']);
  // The page's own buttons are underneath, out of sight. A new camera has no side lit.
  await expect(sourceType(camera).locator('.hc-source-type-switch')).toBeHidden();
  await expect(group.getByRole('radio', { checked: true })).toHaveCount(0);
  const rowHeight = (await camera.boundingBox())!.height, groupBox = (await group.boundingBox())!;
  expect(groupBox.height).toBeLessThanOrEqual(26);
  await group.getByRole('radio', { name: 'RIO', exact: true }).click();
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  // The cell is drawn again for the new value, with a new control showing it.
  await expect(sourceType(camera).getByRole('radio', { checked: true })).toHaveText('RIO');
  await expect(sourceType(camera).locator('button[aria-pressed="true"]')).toHaveText('RIO');
  expect((await camera.boundingBox())!.height).toBe(rowHeight);
  await sourceType(camera).getByRole('radio', { name: 'Master', exact: true }).click();
  await expect(sourceType(camera).getByRole('radio', { checked: true })).toHaveText('Master');
  // One control per cell, however often it was drawn.
  await expect(sourceType(camera).getByRole('radiogroup')).toHaveCount(1);
  await page.screenshot({ path: 'artifacts/ui-test-results/source-type-cell.png', clip: { x: 0, y: 100, width: 1600, height: 420 } });
  expect(errors).toEqual([]);
});
