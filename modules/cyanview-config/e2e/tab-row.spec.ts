import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';

// The page's views are Hubble's tabs, drawn as one pill group (owner, Dec 12, 2026: "those should be in pill form
// too", on every module page). On a page 480px wide or less the views a part adds leave the row (the kit's narrow
// rule, data-hubble-tab-fold) and More in the header lists them, so the row stays on one line down to 420px.
const ui = (page: Page) => page.frameLocator('iframe');
const row = (f: FrameLocator) => f.locator('.hc-tabs');
const more = (f: FrameLocator) => f.locator('.cv-tabs-more');
const shownTabs = (f: FrameLocator) => row(f).locator('[role="tab"]').evaluateAll(tabs => tabs
  .filter(tab => tab.checkVisibility())
  .map(tab => (tab as HTMLElement).dataset.label ?? ''));
async function open(page: Page, request: APIRequestContext, width: number) {
  await request.post('/__reset', { data: { sample: true } });
  await page.setViewportSize({ width, height: 600 });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Sample data');
  await expect(row(f).locator('[data-tab="defaults"]')).toHaveCount(1);
  return f;
}
/** The row's tabs and its box: every tab shown on one line, inside the row. */
const layout = (f: FrameLocator) => row(f).evaluate(nav => {
  const box = nav.getBoundingClientRect();
  const tabs = [...nav.querySelectorAll('[role="tab"]')].filter(tab => tab.checkVisibility()).map(tab => tab.getBoundingClientRect());
  return { height: box.height, right: box.right, tops: [...new Set(tabs.map(tab => tab.top))], lastRight: Math.max(...tabs.map(tab => tab.right)) };
});

test('every view is a tab on one line in a wide window, with no More', async ({ page, request }) => {
  const f = await open(page, request, 760);
  expect(await shownTabs(f)).toEqual(['Devices', 'Camera Configuration', 'REMI Matrix', 'Panel settings', 'Firmware', 'Support capture', 'Defaults']);
  const box = await layout(f);
  expect(box.height).toBe(36);
  expect(box.tops).toHaveLength(1);
  expect(box.lastRight).toBeLessThanOrEqual(box.right);
  await expect(more(f)).toBeHidden();
  // REMI Matrix is a tab like the others, not one of Hubble's buttons.
  await expect(row(f).locator('[data-tab="assignment"]')).not.toHaveAttribute('data-hubble-button', /.*/);
});

for (const width of [480, 420]) {
  test(`at ${width}px the views a part adds go into More, and the row stays on one line`, async ({ page, request }) => {
    const f = await open(page, request, width);
    expect(await shownTabs(f)).toEqual(['Devices', 'Camera Configuration', 'REMI Matrix']);
    const box = await layout(f);
    expect(box.height).toBe(36);
    expect(box.tops).toHaveLength(1);
    expect(box.lastRight).toBeLessThanOrEqual(box.right);
    // More is whole inside the window, and a press opens Hubble's menu of the other views.
    await expect(more(f)).toBeVisible();
    const button = (await more(f).boundingBox())!;
    expect(button.x).toBeGreaterThanOrEqual(0);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    await more(f).click();
    const menu = f.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Panel settings', 'Firmware', 'Support capture', 'Defaults']);
    const list = (await menu.boundingBox())!;
    expect(list.x).toBeGreaterThanOrEqual(0);
    expect(list.x + list.width).toBeLessThanOrEqual(width);
    await menu.getByRole('menuitem', { name: 'Firmware' }).click();
    await expect(f.locator('#hc-firmware')).toBeVisible();
    await expect(row(f).locator('[data-tab="firmware"]')).toHaveAttribute('aria-selected', 'true');
    // The open view is folded, so no pill in the row is lit, and More says which view is open.
    await expect(row(f).locator('[role="tab"][aria-selected="true"]')).toBeHidden();
    await more(f).click();
    await expect(f.getByRole('menuitem', { name: /Firmware/ })).toContainText('Open');
    await page.keyboard.press('Escape');
    // The arrow keys go round the tabs in the row only.
    await row(f).locator('[data-tab="devices"]').click();
    await expect(row(f).locator('[data-tab="devices"]')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(row(f).locator('[data-tab="assignment"]')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(row(f).locator('[data-tab="devices"]')).toBeFocused();
  });
}

test('a window wider than 480px puts the views back in the row and takes More away', async ({ page, request }) => {
  const f = await open(page, request, 420);
  await expect(more(f)).toBeVisible();
  await page.setViewportSize({ width: 481, height: 600 });
  await expect(more(f)).toBeHidden();
  expect(await shownTabs(f)).toHaveLength(7);
});

test('a window that shows one part has no tabs and no More, however narrow', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: true } });
  await page.setViewportSize({ width: 420, height: 600 });
  await page.goto('/?view=firmware');
  const f = ui(page);
  await expect(f.locator('#hc-firmware')).toBeVisible();
  await expect(row(f)).toBeHidden();
  await expect(more(f)).toBeHidden();
});
