import { expect, test, type Frame } from '@playwright/test';
import { pickChoice } from './guide-controls.js';

// Dec 13, 2026: with nothing changing, each report from the controllers wrote every camera's Recording status and
// Status cell again (the comparison was with the cell's own markup, which the browser writes back differently), and
// told Hubble's sheet to read every cell of every camera sheet again. On 24 controllers and 288 cameras that was
// 5,184 cell writes and about 2.5 s of script in 3 s at rest. Reports arrive about three times a second here.
// The Devices sheet was read again at each report too; it is told only after a report that changed what it draws.
const watch = (frame: Frame) => frame.evaluate(() => {
  const w = window as any;
  const none = { writes: 0, reads: 0, deviceWrites: 0, deviceReads: 0 };
  if (w.__rest) { Object.assign(w.__rest, none); return; }
  w.__rest = { ...none };
  const cellOf = (node: Node | null, cells: string) => !!(node instanceof Element ? node : node?.parentElement)?.closest(cells);
  // A cell written: anything added to, taken from or retyped inside a camera's cell, or a cell of the Devices sheet.
  new MutationObserver(list => {
    for (const change of list) {
      if (cellOf(change.target, 'td[data-camera]')) w.__rest.writes += 1;
      if (cellOf(change.target, '[data-role="device-sheet"] td')) w.__rest.deviceWrites += 1;
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
  // A cell read: each time Hubble's sheet asks the page what a cell holds, the page looks inside a camera's cell, and
  // finds a device's cell by Hubble's row and column on the Devices sheet.
  const query = Element.prototype.querySelector;
  Element.prototype.querySelector = function(this: Element, selector: string) {
    if (this.matches('td[data-camera]')) w.__rest.reads += 1;
    else if (selector.includes('data-hubble-column') && this.matches('[data-role="device-sheet"]')) w.__rest.deviceReads += 1;
    return query.call(this, selector);
  } as typeof query;
});
type Counts = { writes: number; reads: number; deviceWrites: number; deviceReads: number };
const counted = (frame: Frame) => frame.evaluate(() => ({ ...(window as any).__rest }) as Counts);

test("with nothing changing, a report from the controllers writes no cell of a camera or a device and has Hubble read none again", async ({ page, request }) => {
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
  for (const view of ['Device list', 'By controller']) {
    await pickChoice(panel, 'View', view);
    await expect(panel.locator('td[data-column="recording"]').first()).toHaveText('Stopped');
    await page.waitForTimeout(700);
    await watch(frame);
    await page.waitForTimeout(2000);
    expect(await counted(frame), view + ' at rest').toEqual({ writes: 0, reads: 0, deviceWrites: 0, deviceReads: 0 });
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

  // The Devices sheet the same: a RIO that loses power is written as Offline in its row, and Hubble reads the sheet.
  await pickChoice(panel, 'View', 'Device list');
  const status = ui.locator('[data-role="device-sheet"] [data-device-status="CY-RIO-1-10"]');
  await expect(status).toHaveText('Online');
  await page.waitForTimeout(700);
  await watch(frame);
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await expect(status).toHaveText('Offline', { timeout: 15000 });
  const off = await counted(frame);
  expect(off.deviceWrites).toBeGreaterThan(0);
  expect(off.deviceReads, 'Hubble reads the Devices sheet again after a report that changed a device').toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
