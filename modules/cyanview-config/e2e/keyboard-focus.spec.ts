import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';

// What the keyboard and the eye keep through a redraw, a busy command and a dialog (UI audit, Dec 10, 2026).
const ui = (page: Page) => page.frameLocator('iframe');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const rows = (f: FrameLocator) => sheet(f).locator('tr[data-device-row]');
// Which element has the keyboard, as a few words a test can compare.
const keyboardOn = (f: FrameLocator) => f.locator('body').evaluate(() => {
  const active = document.activeElement as HTMLElement | null;
  if (!active || active === document.body) return 'body';
  // The Devices sheet itself, which is Hubble's sheet: the cell it has in use.
  if (active.matches('[data-role="device-sheet"]')) return 'cell:' + (active.querySelector<HTMLElement>('td[data-hubble-spreadsheet-active="true"]')?.dataset.hubbleColumn ?? '');
  return active.dataset.deviceSort ? 'sort:' + active.dataset.deviceSort : active.closest('[role="dialog"]') ? 'dialog' : active.closest('.cv-lane-slot') ? 'lane:' + (active.getAttribute('aria-label') ?? '') : active.dataset.action ?? active.tagName;
});
async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(rows(f).first()).toBeVisible();
  return f;
}

test('a sort heading, a lane’s collapse box and a row’s bin keep the keyboard when the Devices sheet is drawn again', async ({ page, request }) => {
  const f = await open(page, request);
  const table = await sheet(f).locator('table[data-device-sheet]').elementHandle();
  await sheet(f).locator('[data-device-sort="type"]').focus();
  await page.keyboard.press('Enter');
  await expect(sheet(f).locator('[data-device-sort="type"]')).toHaveAttribute('data-hubble-sort', 'ascending');
  expect(await keyboardOn(f)).toBe('sort:type');
  // The table itself stays, so Hubble's viewport and the scroll place stay with it.
  expect(await sheet(f).locator('table[data-device-sheet]').evaluate((element, first) => element === first, table)).toBe(true);

  const fold = sheet(f).locator('th[data-device-group-header="lan"] button:is([aria-label^="Expand "], [aria-label^="Collapse "])');
  await fold.focus();
  await page.keyboard.press('Enter');
  await expect(fold).toHaveAttribute('aria-label', /^Collapse /);
  expect(await keyboardOn(f)).toMatch(/^lane:Collapse /);
  await page.keyboard.press('Enter');
  await expect(fold).toHaveAttribute('aria-label', /^Expand /);
  expect(await keyboardOn(f)).toMatch(/^lane:Expand /);

  const count = await rows(f).count();
  await rows(f).first().locator('.hc-row-remove-button').focus();
  await page.keyboard.press('Enter');
  await expect(rows(f)).toHaveCount(count - 1);
  // The bin of the row now in its place has the keyboard.
  expect(await keyboardOn(f)).toBe('remove-device');
  expect(await f.locator('body').evaluate(() => document.activeElement?.closest('tr') === document.querySelector('[data-role="device-sheet"] tr[data-device-row]'))).toBe(true);
});

test('removing a device says so in Hubble’s toast, and its Undo puts the device back', async ({ page, request }) => {
  const f = await open(page, request);
  const count = await rows(f).count();
  await rows(f).first().locator('.hc-row-remove-button').click();
  await expect(rows(f)).toHaveCount(count - 1);
  const toast = f.locator('[data-hubble-toast]').filter({ hasText: 'removed from managed list' });
  await expect(toast).toBeVisible();
  // Hubble's toast is the only one: the page draws no line of its own.
  await expect(f.locator('[data-hubble-toast]')).toHaveCount(1);
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(f)).toHaveCount(count);
});

test('Refresh all says it is refreshing and is not greyed out while it works', async ({ page, request }) => {
  const f = await open(page, request);
  const refresh = f.locator('[data-action="refresh-all"]');
  const seen = await refresh.evaluate(button => {
    (button as HTMLButtonElement).click();
    return { busy: button.getAttribute('aria-busy'), verb: button.getAttribute('data-busy-verb'), text: button.textContent?.trim(), disabled: (button as HTMLButtonElement).disabled, opacity: getComputedStyle(button).opacity };
  });
  // Hubble draws the spinner and the verb (data-busy-verb) over the button's own words, which stay as they are.
  expect(seen).toEqual({ busy: 'true', verb: 'Refreshing', text: 'Refresh all', disabled: false, opacity: '1' });
  await expect(refresh).not.toHaveAttribute('aria-busy', 'true');
  await expect(refresh).toHaveText('Refresh all');
});

test('a page dialog keeps Tab inside it, draws its confirming button at once, and gives the keyboard back when it closes', async ({ page, request }) => {
  const f = await open(page, request);
  // Clear all is Hubble's button in a cell of its own: the keyboard selects the cell and Enter presses it.
  await sheet(f).locator('td[data-hubble-column="clearCameras"]:has(button:not(:disabled))').first().click({ position: { x: 3, y: 3 } });
  await expect(f.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Enter');
  const dialog = f.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // Hubble's dialog (mountDialog) draws the confirming button as a danger one, with no transition as it arrives.
  const confirm = dialog.locator('[data-hubble-dialog-actions] button').last();
  await expect(confirm).toHaveAttribute('data-hubble-button', 'danger');
  expect(await confirm.evaluate(button => button.getAnimations().length)).toBe(0);
  for (let step = 0; step < 14; step++) {
    await page.keyboard.press('Tab');
    expect(await keyboardOn(f)).toBe('dialog');
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await keyboardOn(f)).toBe('cell:clearCameras');
});

test('the Devices sheet zooms through Hubble’s viewport, as one picture while Control-scrolling', async ({ page, request }) => {
  const f = await open(page, request);
  const table = sheet(f).locator('table[data-device-sheet]'), box = (await table.boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 100);
  await page.keyboard.down('Control');
  const during: string[] = [];
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(0, 20);
    during.push(await table.evaluate(element => getComputedStyle(element.closest('.hc-scroll')!).transform));
  }
  await page.keyboard.up('Control');
  // While the gesture runs the scroller is a scaled picture, not a table laid out again at fixed steps.
  expect(during.some(transform => transform !== 'none')).toBe(true);
  // Hubble's zoom control shows the zoom, and its percentage puts the sheet back to 100%.
  const value = f.locator('[data-sheet-zoom="devices"] [data-hubble-sheet-zoom-reset]');
  await expect(value).not.toHaveText('100%');
  await expect.poll(() => table.evaluate(element => getComputedStyle(element.closest('.hc-scroll')!).transform)).toBe('none');
  await value.click();
  await expect(value).toHaveText('100%');
  await expect.poll(() => table.evaluate(element => (element as HTMLElement).style.zoom || '1')).toBe('1');
});
