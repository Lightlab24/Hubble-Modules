import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';

// The line between Configuration's cameras and its devices (asked Dec 14, 2026: "I need to be able to move devices and
// cameras divider just like I can with advanced buttons"). It is dragged with the mouse as the Button Matrix's Advanced
// action panel is, moved 24px by the arrow keys, kept with the page's folds so it opens where it was left, and put back
// by a double-click. Also on this page: a change not sent is Hubble's yellow highlight on its cell, not a tag; and the
// Saved devices popover keeps its list inside its own box. Real mouse and keys on the preview.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const divider = (f: FrameLocator) => f.locator('.cv-parts-divider');
const devicesPart = (f: FrameLocator) => f.locator('[data-role="device-sheet-group"]');
const camerasPart = (f: FrameLocator) => f.locator('[data-role="setup-group"]');
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;
const height = async (part: Locator) => Math.round((await part.boundingBox())!.height);

async function open(page: Page, request: APIRequestContext, reset = true) {
  if (reset) await request.post('/__reset', { data: { sample: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Sample data');
  await settled(request);
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  return f;
}

test('the line between Cameras and Devices drags, steps with the keys, is kept, and goes back on a double-click', async ({ page, request }) => {
  const f = await open(page, request);
  const line = divider(f);
  await expect(line).toBeVisible();
  await expect(line).toHaveAttribute('role', 'separator');
  // The Advanced action panel's bar: 14px tall, with a 56 by 4px grip.
  const bar = (await line.boundingBox())!;
  expect(Math.round(bar.height)).toBe(14);
  const grip = (await line.locator('span').boundingBox())!;
  expect([Math.round(grip.width), Math.round(grip.height)]).toEqual([56, 4]);

  // Dragged up 120px with the mouse: the devices are 120px taller and the cameras 120px shorter.
  // Never moved, the devices are as tall as their rows, which can leave room under them. A drag starts from the devices
  // reaching the end of the page, so the bar stays under the pointer: that room is theirs before the 120px are.
  const room = await devicesPart(f).evaluate(part => {
    const list = part.parentElement!, style = getComputedStyle(list);
    return Math.max(0, Math.round(list.getBoundingClientRect().bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom) - part.getBoundingClientRect().bottom));
  });
  const devicesAtRest = await height(devicesPart(f)), devicesBefore = devicesAtRest + room, camerasBefore = await height(camerasPart(f));
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 6; step++) await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2 - step * 20);
  await page.mouse.up();
  await expect.poll(() => height(devicesPart(f))).toBeGreaterThanOrEqual(devicesBefore + 118);
  expect(await height(devicesPart(f))).toBeLessThanOrEqual(devicesBefore + 122);
  expect(await height(camerasPart(f))).toBeLessThan(camerasBefore - 100);
  const dragged = await height(devicesPart(f));

  // Kept with the page: saved, and there again after a reload.
  await settled(request);
  await expect.poll(async () => (await savedPlan(request))?.uiState?.privateContent?.remiView?.devicesHeight).toBe(dragged);
  const g = await open(page, request, false);
  await expect.poll(() => height(devicesPart(g))).toBe(dragged);

  // The keys: focus on the line, Arrow Down gives the cameras 24px, Arrow Up gives it back.
  await divider(g).focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => height(devicesPart(g))).toBe(dragged - 24);
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => height(devicesPart(g))).toBe(dragged);
  await expect(divider(g)).toHaveAttribute('aria-valuenow', String(dragged));

  // A double-click puts it back where the page puts it, and nothing is kept.
  await divider(g).dblclick();
  await expect.poll(() => height(devicesPart(g))).toBe(devicesAtRest);
  await settled(request);
  await expect.poll(async () => (await savedPlan(request))?.uiState?.privateContent?.remiView?.devicesHeight).toBeUndefined();

  // Folding Devices leaves its line and the bar where they were, whether the bar was moved or not; showing it again too.
  const head = g.locator('[data-part-head="devices"]');
  const at = async () => [Math.round((await divider(g).boundingBox())!.y), Math.round((await head.boundingBox())!.y)];
  for (const moved of [false, true]) {
    if (moved) { await divider(g).focus(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); }
    const before = await at();
    await g.locator('button[data-action="toggle-part"][data-part="devices"]').click();
    await expect(g.locator('[data-role="device-sheet-group"]')).toHaveAttribute('data-part-folded', '');
    await expect(divider(g)).toBeVisible();
    expect(await at(), 'folded, moved ' + moved).toEqual(before);
    await g.locator('button[data-action="toggle-part"][data-part="devices"]').click();
    await expect(g.locator('[data-role="device-sheet-group"]')).not.toHaveAttribute('data-part-folded', '');
    expect(await at(), 'shown again, moved ' + moved).toEqual(before);
  }
  // With Cameras folded there is nothing to share, so the bar goes.
  await g.locator('button[data-action="toggle-part"][data-part="cameras"]').click();
  await expect(divider(g)).toBeHidden();
  await g.locator('button[data-action="toggle-part"][data-part="cameras"]').click();
  await expect(divider(g)).toBeVisible();
});

test('a camera not sent is highlighted yellow with no tag, and Saved devices stays inside its box', async ({ page, request }) => {
  const f = await open(page, request);
  // Manual send mode keeps a new camera's cells not sent.
  await f.getByRole('radio', { name: 'Manual' }).first().click().catch(() => undefined);
  await f.locator('[data-control="camera-count"][data-control-id="__camera-setup__"]').getByRole('button', { name: 'Increase Cameras', exact: true }).click();
  const notSent = setup(f).locator('[data-hubble-cell-not-sent]').first();
  await expect(notSent).toBeVisible();
  const look = await notSent.evaluate(element => {
    const own = getComputedStyle(element), tag = getComputedStyle(element, '::after');
    return { fill: own.backgroundColor, ink: own.color, room: own.paddingRight, tagWidth: tag.width };
  });
  // Hubble's Not sent yellow on the cell itself; the tag's room and the tag are gone.
  expect(look.fill).toBe('rgb(56, 43, 19)');
  expect(look.ink).toBe('rgb(242, 199, 110)');
  expect(Number.parseFloat(look.room)).toBeLessThan(20);
  expect(look.tagWidth).toBe('1px');

  // Saved devices in a short window: its list scrolls inside the popover and the popover ends inside the window.
  await page.setViewportSize({ width: 1600, height: 520 });
  await f.locator('[data-action="toggle-saved-devices"]').click();
  const popover = f.locator('[data-hubble-popover]');
  await expect(popover).toBeVisible();
  const inner = await f.locator('body').evaluate(() => window.innerHeight);
  await expect.poll(async () => { const box = await popover.evaluate(element => element.getBoundingClientRect().bottom); return box <= inner; }).toBe(true);
  expect(await popover.evaluate(element => getComputedStyle(element).overflowY)).toBe('auto');
});

test('while dragged, the bar is under the pointer in every frame, and the Devices headings stay on top of their sheet', async ({ page, request }) => {
  const f = await open(page, request);
  const bar = (await divider(f).boundingBox())!;
  const frame = page.frames().find(item => item !== page.mainFrame())!;
  const frameTop = (await page.locator('iframe').boundingBox())!.y;
  // Each frame the page draws, where the bar's middle and the Devices sheet's heading row are.
  await frame.evaluate(() => {
    const w = window as unknown as { samples: number[][] };
    w.samples = [];
    const tick = () => {
      const line = document.querySelector('.cv-parts-divider')!.getBoundingClientRect();
      const scroller = document.querySelector('[data-role="device-sheet"] [data-hubble-sheet-scroll]')!.getBoundingClientRect();
      const heading = document.querySelector('[data-role="device-sheet"] thead tr:last-child th')!.getBoundingClientRect();
      w.samples.push([performance.now(), line.top + line.height / 2, heading.top - scroller.top]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const x = bar.x + bar.width / 2, y0 = bar.y + bar.height / 2;
  await page.mouse.move(x, y0);
  await page.mouse.down();
  const offsets: number[] = [];
  const headingAtRest = (await frame.evaluate(() => (window as unknown as { samples: number[][] }).samples.at(-1)!))[2];
  for (let step = 1; step <= 20; step++) {
    const y = y0 - step * 8;
    await page.mouse.move(x, y);
    await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const [, middle, heading] = await frame.evaluate(() => (window as unknown as { samples: number[][] }).samples.at(-1)!);
    // The bar follows the pointer one for one from the first step: the same offset from where it was grabbed, every frame.
    offsets.push(middle! - (y - frameTop));
    expect(Math.abs(offsets.at(-1)! - offsets[0]!), 'step ' + step).toBeLessThan(0.5);
    expect(Math.abs(offsets[0]!), 'grabbed within the bar').toBeLessThan(7);
    // The heading row stays where it is in its sheet's box.
    expect(heading!, 'heading at step ' + step).toBe(headingAtRest);
  }
  await page.mouse.up();
});

