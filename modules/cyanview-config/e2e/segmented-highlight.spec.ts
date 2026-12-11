import { test, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// Dec 4, 2026, the user, of Send mode: "it's selecting BUT it's not highlighting when it's selected". The page's own
// button look (approved-ui.css, #cyanview-design button) outranked the rules Hubble's segmented control draws itself
// with, so both sides of every Hubble segment looked alike. Hubble's controls come from CYANVIEW_RENDERER_ASSETS;
// without them the page draws its own buttons, and these skip.
const ui = (page: Page) => page.frameLocator('iframe');
const clear = 'rgba(0, 0, 0, 0)';

async function open(page: Page, request: APIRequestContext) {
  test.skip(!(await request.get('/api/module-controls/controls-v1.js')).ok(), "This preview serves no Hubble controls");
  await request.post('/__reset', { data: { sample: true } });
  await page.goto('/');
  const send = ui(page).getByRole('radiogroup', { name: 'Send mode' });
  await expect(send).toBeVisible();
  return send;
}

/** What each side of a segment shows: its words, whether it's the choice, its fill and its text colour. */
const sides = (group: Locator) => group.getByRole('radio').evaluateAll(list => list.map(radio => {
  const style = getComputedStyle(radio);
  return { name: radio.textContent?.trim() ?? '', chosen: radio.getAttribute('aria-checked') === 'true', fill: style.backgroundColor, text: style.color };
}));

/** The chosen side alone is filled, and its words stand out from the others'. */
async function expectLit(group: Locator, chosen: string) {
  const all = await sides(group);
  const lit = all.filter(side => side.chosen);
  expect(lit.map(side => side.name)).toEqual([chosen]);
  expect(lit[0]!.fill).not.toBe(clear);
  for (const other of all.filter(side => !side.chosen)) {
    expect(other.fill, other.name).toBe(clear);
    expect(other.text, other.name).not.toBe(lit[0]!.text);
  }
}

test('Send mode lights the side that is chosen, at once and after the pointer leaves', async ({ page, request }) => {
  const send = await open(page, request);
  const start = (await sides(send)).find(side => side.chosen)!.name;
  await page.mouse.move(2, 2);
  await expectLit(send, start);
  for (const name of [start === 'Manual' ? 'Auto send' : 'Manual', start]) {
    await send.getByRole('radio', { name }).click();
    // The pointer is still on it, where a person looks right after the click.
    await expectLit(send, name);
    await page.mouse.move(2, 2);
    await expectLit(send, name);
  }
});

test("every Hubble segment on every tab lights its chosen side", async ({ page, request }) => {
  await open(page, request);
  const f = ui(page);
  const seen = new Set<string>();
  const tabs = f.locator('[role="tab"]').filter({ visible: true });
  for (let index = 0; index < await tabs.count(); index += 1) {
    await tabs.nth(index).click();
    await page.mouse.move(2, 2);
    const groups = f.locator('[role="radiogroup"]');
    await expect(groups.first()).toBeVisible();
    for (const group of await groups.all()) {
      if (!(await group.isVisible())) continue;
      const chosen = (await sides(group)).find(side => side.chosen);
      if (!chosen) continue;
      seen.add(await group.evaluate(element => document.getElementById(element.getAttribute('aria-labelledby') ?? '')?.textContent ?? ''));
      await expectLit(group, chosen.name);
    }
  }
  expect([...seen]).toEqual(expect.arrayContaining(['Send mode', 'View']));
});
