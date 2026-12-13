import { expect, test, type Frame } from '@playwright/test';
import { pickChoice } from './guide-controls.js';

// Dec 13, 2026: with nothing changing, each report from the controllers wrote every camera's Recording status and
// Status cell again (the comparison was with the cell's own markup, which the browser writes back differently), and
// told Hubble's sheet to read every cell of every camera sheet again. On 24 controllers and 288 cameras that was
// 5,184 cell writes and about 2.5 s of script in 3 s at rest. Reports arrive about three times a second here.
const watch = (frame: Frame) => frame.evaluate(() => {
  const w = window as any;
  if (w.__rest) { w.__rest.writes = 0; w.__rest.reads = 0; return; }
  w.__rest = { writes: 0, reads: 0 };
  const inCell = (node: Node | null) => !!(node instanceof Element ? node : node?.parentElement)?.closest('td[data-camera]');
  // A cell written: anything added to, taken from or retyped inside a camera's cell.
  new MutationObserver(list => { for (const change of list) if (inCell(change.target)) w.__rest.writes += 1; })
    .observe(document.body, { subtree: true, childList: true, characterData: true });
  // A cell read: the page looks inside a camera's cell each time Hubble's sheet asks it what the cell holds.
  const query = Element.prototype.querySelector;
  Element.prototype.querySelector = function(this: Element, selector: string) {
    if (this.matches('td[data-camera]')) w.__rest.reads += 1;
    return query.call(this, selector);
  } as typeof query;
});
const counted = (frame: Frame) => frame.evaluate(() => ({ ...(window as any).__rest }) as { writes: number; reads: number });

test("with nothing changing, a report from the controllers writes no camera cell and has Hubble read none again", async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const ui = page.frameLocator('iframe');
  await expect(ui.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const frame = page.frames()[1];
  const panel = ui.locator('.hc-panel:not([hidden])');
  await ui.locator('[data-tab="setup"]').click();
  await expect(panel.locator('td[data-column="recording"]').first()).toHaveText('Stopped');
  const mqtt = (topic: string, value: string) => request.post('/__simulate', { data: { mqtt: { topic, value } } });

  // Configuration, then By controller: two seconds at rest each, which is about six reports.
  for (const view of ['All cameras', 'By controller']) {
    await pickChoice(panel, 'View', view);
    await expect(panel.locator('td[data-column="recording"]').first()).toHaveText('Stopped');
    await page.waitForTimeout(700);
    await watch(frame);
    await page.waitForTimeout(2000);
    expect(await counted(frame), view + ' at rest').toEqual({ writes: 0, reads: 0 });
  }

  // A report that does change something still reaches the sheet. Camera and Post are the same cell with Hubble's
  // switch on another side, so the second report writes nothing and the sheet is told all the same.
  const group = ui.locator('[data-controller="CY-RIO-1-10"]');
  if (!await group.locator('tr[data-id]').first().isVisible()) await group.locator('[data-action="toggle-controller"]').click();
  const cell = group.locator('tr[data-id]').first().locator('td[data-column="priority"]');
  await mqtt('unit/a/camhead/status/persist/proc_priority', '4');
  await expect(cell.getByRole('radio', { name: 'Post', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.waitForTimeout(700);
  await watch(frame);
  await mqtt('unit/a/camhead/status/persist/proc_priority', '0');
  await expect(cell.getByRole('radio', { name: 'Camera', exact: true })).toHaveAttribute('aria-checked', 'true');
  expect((await counted(frame)).reads, 'Hubble reads the sheet again after a report that changed a switch').toBeGreaterThan(0);
  // And a cell whose words changed is written once and read again.
  await watch(frame);
  await mqtt('unit/a/camhead/status/volatile/recording', '1');
  await expect(group.locator('td[data-column="recording"]').first()).not.toHaveText('Stopped');
  const after = await counted(frame);
  expect(after.writes).toBeGreaterThan(0);
  expect(after.reads).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
