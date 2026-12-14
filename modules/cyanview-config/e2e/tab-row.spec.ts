import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';

// The page's views are Hubble's tabs, drawn as one pill group (owner, Dec 12, 2026: "those should be in pill form
// too", on every module page). Where the row has no room for every view, and on any page 480px wide or less, the views
// a part adds leave the row (the kit's narrow rule, data-hubble-tab-fold) and More in the header lists them, so the row
// stays on one line at every width down to 420px.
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
  expect(await shownTabs(f)).toEqual(['Configuration', 'Panel settings', 'Firmware', 'Support capture', 'Defaults']);
  const box = await layout(f);
  expect(box.height).toBe(36);
  expect(box.tops).toHaveLength(1);
  expect(box.lastRight).toBeLessThanOrEqual(box.right);
  await expect(more(f)).toBeHidden();
  // Configuration is a tab like the others, not one of Hubble's buttons.
  await expect(row(f).locator('[data-tab="setup"]')).not.toHaveAttribute('data-hubble-button', /.*/);
});

// Devices, Camera Configuration and REMI Matrix are the one Configuration tab, so the five views fit from about 500px
// (the seven needed about 720px, and folded at 600px). 490px is wider than the narrow rule, with no room for them.
for (const width of [490, 481, 480, 420]) {
  test(`at ${width}px the views a part adds go into More, and the row stays on one line`, async ({ page, request }) => {
    const f = await open(page, request, width);
    expect(await shownTabs(f)).toEqual(['Configuration']);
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
    // The arrow keys go round the tabs in the row only: Configuration is the one tab left in it, so they stay on it.
    await row(f).locator('[data-tab="setup"]').click();
    await expect(row(f).locator('[data-tab="setup"]')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(row(f).locator('[data-tab="setup"]')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(row(f).locator('[data-tab="setup"]')).toBeFocused();
  });
}

test('a window with room puts the views back in the row and takes More away, and a narrower one folds them again', async ({ page, request }) => {
  const f = await open(page, request, 420);
  await expect(more(f)).toBeVisible();
  await page.setViewportSize({ width: 760, height: 600 });
  await expect(more(f)).toBeHidden();
  expect(await shownTabs(f)).toHaveLength(5);
  // At 600px the five views still fit, where the seven folded.
  await page.setViewportSize({ width: 600, height: 600 });
  await expect(more(f)).toBeHidden();
  expect(await shownTabs(f)).toHaveLength(5);
  // 490px is wider than the narrow rule, but the five views need about 500px.
  await page.setViewportSize({ width: 490, height: 600 });
  await expect(more(f)).toBeVisible();
  expect(await shownTabs(f)).toEqual(['Configuration']);
  const box = await layout(f);
  expect(box.tops).toHaveLength(1);
  expect(box.lastRight).toBeLessThanOrEqual(box.right);
});

test('a Projects view that comes when there are projects folds the views a part adds where the row has no room for it', async ({ page, request }) => {
  // 540px has room for the five views (about 500px) and not for a sixth (about 580px). It was 760px for seven and eight.
  const f = await open(page, request, 540);
  await expect(more(f)).toBeHidden();
  expect(await shownTabs(f)).toHaveLength(5);
  // The preview has no projects, so its Projects tab stays hidden: add one as pageTab makes it, with a count of 3, as
  // the page with projects has. It comes after the page is drawn, as Projects does when the first project is made.
  await row(f).evaluate(nav => {
    const tab = document.createElement('button');
    Object.assign(tab, { type: 'button', id: 'hc-tab-projects-stand-in', textContent: 'Projects' });
    for (const [name, value] of [['role', 'tab'], ['aria-selected', 'false'], ['data-tab', 'projects-stand-in'], ['data-label', 'Projects'], ['data-hubble-tab-fold', ''], ['data-hubble-count', '3'], ['aria-label', 'Projects, 3']]) tab.setAttribute(name, value);
    nav.append(tab);
  });
  await expect(more(f)).toBeVisible();
  expect(await shownTabs(f)).toEqual(['Configuration']);
  const box = await layout(f);
  expect(box.lastRight).toBeLessThanOrEqual(box.right);
  await more(f).click();
  await expect(f.getByRole('menu').getByRole('menuitem')).toHaveText(['Panel settings', 'Firmware', 'Support capture', 'Defaults', 'Projects']);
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
