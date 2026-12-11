import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { pickChoice } from './guide-controls.js';

// Wherever a camera names a RIO or RCP, on Camera Configuration and the REMI Matrix, a small link beside the name
// opens that controller's own web page, as its Base IP does on Devices. These click the real links; the preview
// records the address it was asked to open and opens nothing.
const ui = (page: Page) => page.frameLocator('iframe');
const matrix = (f: FrameLocator) => f.locator('[data-controller="__all-cameras__"]');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const named = (scope: Locator, name: string) => scope.locator('tbody tr[data-id]:has(input[data-field="name"][value="' + name + '"])');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const link = (scope: Locator) => scope.locator('button.hc-controller-open');
const RIO = '10.192.1.10', MASTER = 'CY-RCP-1-20', MASTER_IP = '10.192.1.20';
const openedPages = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).openedPages as string[];

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}
async function showMatrix(f: FrameLocator) {
  await f.locator('[data-tab="assignment"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Matrix');
  await expect(matrix(f).locator('[role="checkbox"]').first()).toBeVisible();
}

test('on the REMI Matrix a camera’s Source, its Master RCP and every controller heading open that controller’s page', async ({ page, request }) => {
  const f = await open(page, request);
  await showMatrix(f);
  const wide = named(matrix(f), 'Wide');
  // The link sits beside the name and adds nothing to what the cell says.
  await expect(cell(wide, 'source')).toHaveText('Stage RIO');
  await expect(link(cell(wide, 'source'))).toHaveAccessibleName('Open Stage RIO at ' + RIO + ' in Safari');
  await link(cell(wide, 'source')).click();
  await expect.poll(() => openedPages(request)).toEqual([RIO]);
  // Clicking it leaves the sheet as it was: no list opens and nothing is staged.
  await expect(f.getByRole('dialog')).toHaveCount(0);
  await expect(f.locator('.hc-panel:not([hidden]) [data-action="toggle-pending-sends"]')).toHaveAttribute('data-hubble-count', '0');

  // Each column under REMI to is a controller, and its heading carries the same link.
  const heading = matrix(f).locator('th[data-field-header="remi:' + MASTER + '"]');
  await expect(heading).toHaveText('Master RCP');
  await link(heading).click();
  await expect.poll(() => openedPages(request)).toEqual([RIO, MASTER_IP]);
  // A heading with a link is no narrower than its name and the link together.
  expect(await heading.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);

  // No Master RCP, no link. Once a camera has one, its cell opens that RCP.
  await expect(link(cell(wide, 'remiMaster'))).toHaveCount(0);
  await cell(wide, 'remiMaster').click({ position: { x: 6, y: 6 } });
  await matrix(f).locator('table[role="grid"]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: 'Master RCP', exact: true }).click();
  await expect(cell(wide, 'remiMaster')).toHaveText('Master RCP');
  // The cell is still the selected one, with the sheet's own arrow at its right end. The link sits beside the arrow, clear of it.
  const arrow = await f.locator('.hubble-spreadsheet-chrome svg.lucide-chevron-down:visible').first().boundingBox(), opener = await link(cell(wide, 'remiMaster')).boundingBox();
  expect(opener!.x + opener!.width).toBeLessThanOrEqual(arrow!.x + 1);
  await link(cell(wide, 'remiMaster')).click();
  await expect.poll(() => openedPages(request)).toEqual([RIO, MASTER_IP, MASTER_IP]);
});

test('on Camera Configuration a camera’s Source opens its controller’s page, and the cell still takes a new Source', async ({ page, request }) => {
  const f = await open(page, request);
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  const wide = named(setup(f), 'Wide');
  await expect(cell(wide, 'source')).toHaveText('Stage RIO');
  await link(cell(wide, 'source')).click();
  await expect.poll(() => openedPages(request)).toEqual([RIO]);
  await expect(f.getByRole('dialog')).toHaveCount(0);
  // The rest of the cell is still the cell: selecting it and pressing Enter opens the list of controllers.
  await cell(wide, 'source').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await expect(f.getByRole('dialog').getByRole('option', { name: 'Master RCP', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await openedPages(request)).toEqual([RIO]);
});

test('a link that can’t open says why and the page stays as it was', async ({ page, request }) => {
  const f = await open(page, request);
  await request.post('/__simulate', { data: { openPageError: 'Safari could not be started' } });
  await showMatrix(f);
  await link(cell(named(matrix(f), 'Wide'), 'source')).click();
  await expect(f.locator('[data-hubble-toast-title]').filter({ hasText: 'Safari could not be started' }).last()).toHaveText('Safari could not be started');
  expect(await openedPages(request)).toEqual([]);
});
