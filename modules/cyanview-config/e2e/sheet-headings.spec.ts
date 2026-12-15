import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { choose, pickChoice } from './guide-controls.js';

// Hubble draws a heading above the column headings as the Button Matrix's lane header
// (data-hubble-lane-header): a lane's header cell, a band over a group of columns and a section's
// heading row, 38px at every text size, the cell that holds Hubble's own header with no room of its
// own. And a sheet's own box (data-hubble-sheet-scroll) stops a pan only in the ways it scrolls, so a
// list or a form of sheets that scroll only sideways still scrolls down over them.
const ui = (page: Page) => page.frameLocator('iframe');
const height = (cell: Locator) => cell.evaluate(element => Math.round(element.getBoundingClientRect().height));
const look = (cell: Locator) => cell.evaluate(element => {
  const style = getComputedStyle(element);
  return { padding: style.paddingLeft + ' ' + style.paddingRight, text: style.fontSize + ' ' + style.fontWeight, color: style.color };
});
// Hubble's lane header name: 12px, weight 600, the strong text.
const laneName = { text: '12px 600', color: 'rgb(244, 244, 244)' };

async function simulatedRig(page: Page, request: Parameters<Parameters<typeof test>[2]>[0]['request']) {
  await request.post('/__reset', { data: { simulated: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Simulated');
  await choose(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-found]')).toHaveCount(3);
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('#hc-tab-devices')).toHaveAttribute('data-hubble-count', '3');
  return f;
}

test('lane headers, bands and section headings are the Button Matrix’s lane header, drawn by Hubble', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await simulatedRig(page, request);

  // Devices: each group's header cell holds Hubble's header, with no room of its own.
  const deviceHeads = f.locator('[data-role="device-sheet"] th.cv-lane-head');
  await expect(deviceHeads.first()).toHaveAttribute('data-hubble-lane-header', '');
  for (const head of await deviceHeads.all()) {
    await expect.poll(() => height(head)).toBe(38);
    // Polled: the sheet may redraw as the found devices settle, and a cell read as it is replaced has no style.
    await expect.poll(async () => (await look(head)).padding).toBe('0px 0px');
  }
  await expect(deviceHeads.first().locator('.hubble-spreadsheet-lane-header')).toHaveCount(1);

  // Configuration's cameras: one row of lane headers, each lane's holding Hubble's group control (its own lane, with a
  // gap of bare sheet before it), and the field names pinned one lane header down.
  await f.locator('[data-tab="setup"]').click();
  const setup = f.locator('[data-controller="__camera-setup__"] table');
  const bands = setup.locator('tr.hc-camera-bands > th:not([data-hubble-lane-gap])');
  await expect(bands.nth(1)).toHaveText('Camera');
  for (const band of await bands.all()) {
    await expect(band).toHaveAttribute('data-hubble-lane-header', '');
    await expect.poll(() => height(band)).toBe(38);
  }
  for (const band of await setup.locator('tr.hc-camera-bands > th[data-camera-lane]').all()) {
    await expect(band.locator('.hubble-spreadsheet-lane-header')).toHaveCount(1);
    expect((await look(band)).padding).toBe('0px 0px');
  }
  await expect(bands).toHaveText(['', 'Camera', 'Controller', 'REMI', 'Control', 'Lens', /^Iris/, /^Zoom/, /^Focus/, 'Sync']);
  await expect(setup.locator('tr.hc-camera-bands > th[data-hubble-lane-gap]')).toHaveCount(8);
  const group = setup.locator('th[data-camera-lane="iris"]');
  await expect(group.locator('.hubble-spreadsheet-lane-header')).toHaveCount(1);
  await expect(group).toHaveAttribute('data-hubble-lane-header', '');
  expect(await height(group)).toBe(38);
  expect((await look(group)).padding).toBe('0px 0px');
  const pinned = await setup.evaluate(table => [...new Set([...table.querySelectorAll('thead th')].map(th => getComputedStyle(th).top))].sort());
  expect(pinned).toEqual(['0px', '38px']);

  // Panel settings: each RCP's header cell, and a section's heading row across the lanes.
  await f.locator('[data-tab="panel"]').click();
  await expect(f.locator('td[data-panel-setting="__firmware"]').first()).toBeVisible();
  const panelHeads = f.locator('.cv-panel-grid thead th.cv-lane-head');
  await expect(panelHeads).toHaveCount(3);
  for (const head of await panelHeads.all()) await expect.poll(() => height(head)).toBe(38);
  const section = f.locator('.cv-panel-grid tr.cv-panel-section-row').first();
  const name = section.locator('td.cv-panel-section');
  await expect(name).toHaveAttribute('data-hubble-lane-header', '');
  await expect(name).toContainText('Panel');
  expect(await height(name)).toBe(38);
  expect(await look(name)).toEqual({ padding: '8px 8px', ...laneName });
  expect(await section.locator('td.cv-panel-section-rest').evaluateAll(cells => cells.every(cell => cell.hasAttribute('data-hubble-lane-header')))).toBe(true);
  // A section's grey note beside its name is drawn as the words beside a lane header's name on the Button Matrix: weight
  // 400, not the name's 600.
  const note = f.locator('.cv-panel-grid tr.cv-panel-section-row td.cv-panel-section > span').first();
  await expect(note).toBeVisible();
  expect(await note.evaluate(element => getComputedStyle(element).fontWeight)).toBe('400');

  // RCPs in rows: the sections are bands over their settings, the names pinned a lane header under them.
  await f.getByRole('radio', { name: 'RCPs in rows' }).click();
  const rowBands = f.locator('.cv-panel-grid tr.hc-camera-bands > th');
  await expect(rowBands.first()).toHaveAttribute('data-hubble-lane-header', 'start');
  await expect(rowBands.last()).toHaveAttribute('data-hubble-lane-header', 'end');
  await expect.poll(() => height(rowBands.nth(1))).toBe(38);
  const names = await f.locator('.cv-panel-grid tr.cv-panel-names > th').evaluateAll(cells => [...new Set(cells.map(cell => Math.round(parseFloat(getComputedStyle(cell).top))))]);
  expect(names).toEqual([38]);
  expect(errors).toEqual([]);
});

/** Turns the wheel over `box` and returns how far `list` scrolled down. */
async function scrollDownOver(page: Page, box: Locator, list: Locator) {
  await box.scrollIntoViewIfNeeded();
  const before = await list.evaluate(element => element.scrollTop);
  const area = (await box.boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + Math.min(area.height / 2, 60));
  await page.mouse.wheel(0, 240);
  await expect.poll(() => list.evaluate(element => element.scrollTop)).not.toBe(before);
  return (await list.evaluate(element => element.scrollTop)) - before;
}

test('a sheet that scrolls only sideways in a list or a form stops a pan sideways and lets a scroll down go on', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1300, height: 620 });
  await request.post('/__reset', { data: { sample: false, remi: true, defaults: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');

  // REMI by controller: a list of sheets, each in its own box marked as its scroller.
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const expandAll = f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true });
  if (await expandAll.isVisible()) await expandAll.click();
  const boxes = f.locator('#hc-cameras .hc-controller .hc-scroll');
  await expect(boxes.first()).toHaveAttribute('data-hubble-sheet-scroll', '');
  const wide = boxes.filter({ has: f.locator('table') }).nth(0);
  await expect.poll(() => wide.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(wide).toHaveAttribute('data-hubble-sheet-scrolls', 'x');
  expect(await wide.evaluate(element => [getComputedStyle(element).overscrollBehaviorX, getComputedStyle(element).overscrollBehaviorY])).toEqual(['contain', 'auto']);
  expect(await scrollDownOver(page, wide, f.locator('#hc-cameras > .cv-work'))).toBeGreaterThan(0);
  // Where a pan stops is Hubble's to say (owner decision 36): the list of sheets is a region of the page, held only
  // the way it scrolls, and a tab that does not scroll holds nothing. Until Dec 13, 2026 the page held every tab both
  // ways with a rule of its own.
  const list = f.locator('#hc-cameras > .cv-work');
  await expect(list).toHaveAttribute('data-hubble-region', '');
  await expect.poll(() => list.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(list).toHaveAttribute('data-hubble-scrolls', 'y');
  expect(await list.evaluate(element => [getComputedStyle(element).overscrollBehaviorX, getComputedStyle(element).overscrollBehaviorY])).toEqual(['auto', 'contain']);
  expect(await f.locator('#hc-cameras').evaluate(element => [getComputedStyle(element).overscrollBehaviorX, getComputedStyle(element).overscrollBehaviorY])).toEqual(['auto', 'auto']);

  // Defaults: two sheets, each in a box of its own marked as its scroller, which never changes size with the sheet's
  // zoom; the tab itself does not scroll, so it holds nothing. Until Dec 14, 2026 the tab was a form that scrolled as
  // one, and a table's box grew as it zoomed.
  await f.locator('[data-tab="defaults"]').click();
  const tables = f.locator('#hc-defaults .hc-defaults-grid .hc-scroll');
  await expect(tables).toHaveCount(2);
  for (const box of await tables.all()) await expect(box).toHaveAttribute('data-hubble-sheet-scroll', '');
  const defaults = f.locator('#hc-defaults');
  await expect(defaults).not.toHaveAttribute('data-hubble-sheet-scroll');
  expect(await defaults.evaluate(element => element.scrollHeight <= element.clientHeight)).toBe(true);
  const devicesBox = tables.first(), camerasLine = f.locator('#hc-defaults-cameras');
  const before = { box: await devicesBox.boundingBox(), line: await camerasLine.boundingBox() };
  const zoomIn = f.locator('#hc-defaults [data-sheet-zoom="defaults-devices"]').getByRole('button', { name: 'Zoom in' });
  for (let step = 0; step < 4; step += 1) await zoomIn.click();
  await expect(f.locator('#hc-defaults [data-sheet-zoom="defaults-devices"]')).not.toContainText('100%');
  expect(await devicesBox.boundingBox()).toEqual(before.box);
  expect(await camerasLine.boundingBox()).toEqual(before.line);
  // Zoomed, the sheet is larger than its box and scrolls in it both ways.
  await expect(devicesBox).toHaveAttribute('data-hubble-sheet-scrolls', /x/);
  expect(await devicesBox.evaluate(element => element.scrollHeight > element.clientHeight && element.scrollWidth > element.clientWidth)).toBe(true);
  await f.locator('#hc-defaults [data-sheet-zoom="defaults-devices"] [data-hubble-sheet-zoom-reset]').click();
  expect(errors).toEqual([]);
});

// Dec 12, 2026: base.css still drew the page's own cells in a sheet from copies (the --hc-row of 37px, 11px text, 6px
// side room), so the New device row and a found device's row were a pixel shorter than Hubble's rows and in smaller
// text, Panel settings' lane footer was 37px, not Hubble's lane footer, and the names of the settings with cameras or
// RCPs in columns were 11px words of the page's own, not the field names Hubble draws as column headings.
test("the page's own rows in a sheet are Hubble's row and text, and a setting's name is Hubble's field name", async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await request.post('/__reset', { data: { simulated: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Simulated');
  await choose(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  const sheet = f.locator('[data-role="device-sheet"] table');
  await expect(sheet.locator('tr[data-device-found]')).toHaveCount(3);
  const text = (cell: Locator) => cell.evaluate(element => getComputedStyle(element).fontSize);
  const side = (cell: Locator) => cell.evaluate(element => getComputedStyle(element).paddingLeft);
  // Hubble's row, the sheet's text size and a cell's side room, from Hubble's names on the sheet.
  const hubble = await sheet.evaluate(table => {
    const style = getComputedStyle(table);
    return { height: Math.round(parseFloat(style.getPropertyValue('--hubble-sheet-row-height'))), text: style.fontSize, side: style.getPropertyValue('--hubble-sheet-cell-padding').trim() };
  });
  expect(hubble.height).toBe(38);
  const rows = (row: Locator) => [row, row.locator('td:not([data-device-column="remove"])').nth(1)] as const;
  const drawn = async (row: Locator) => { const [line, words] = rows(row); return { height: await height(line), text: await text(words), side: await side(words) }; };
  await expect.poll(() => drawn(sheet.locator('tr.hc-device-found').first())).toEqual(hubble);
  await expect.poll(() => drawn(sheet.locator('tr.hc-device-add'))).toEqual(hubble);
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('#hc-tab-devices')).toHaveAttribute('data-hubble-count', '3');
  // A device's own row, which Hubble draws, is the same.
  await expect.poll(() => drawn(sheet.locator('tr[data-device-row]').first())).toEqual(hubble);
  await expect.poll(() => drawn(sheet.locator('tr.hc-device-add'))).toEqual(hubble);
  const footer = await height(sheet.locator('tfoot tr').first());

  // Cameras in columns: each setting's name is a field name, drawn as the column headings are with cameras in rows.
  await f.locator('[data-tab="setup"]').click();
  const setup = f.locator('[data-controller="__camera-setup__"] table');
  const heading = setup.locator('thead th[data-hubble-column-heading]').first();
  await expect(heading).toBeVisible();
  const field = await look(heading);
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'Layout', 'Cameras in columns');
  const label = setup.locator('td.hc-camera-setting-label').first();
  await expect(label).toHaveAttribute('data-hubble-column-heading', '');
  await expect.poll(() => look(label)).toEqual(field);

  // Panel settings: a setting's name is a field name too, Differs stays clear of it, and each lane ends in Hubble's footer.
  await f.locator('[data-tab="panel"]').click();
  const name = f.locator('.cv-panel-grid td.cv-panel-label').first();
  await expect(name).toHaveAttribute('data-hubble-column-heading', '');
  await expect.poll(() => look(name)).toEqual(field);
  await expect.poll(() => height(f.locator('.cv-panel-grid tfoot tr').first())).toBe(footer);
  for (const cell of await f.locator('.cv-panel-grid td.cv-panel-label.cv-has-pill').all()) {
    const gap = await cell.evaluate(element => element.querySelector('.cv-pill')!.getBoundingClientRect().left - element.querySelector('.cv-panel-label-text')!.getBoundingClientRect().right);
    expect(gap).toBeGreaterThan(8);
  }
  // RCPs in rows: the RCP column's heading is one of the names Hubble draws.
  await f.getByRole('radio', { name: 'RCPs in rows' }).click();
  const rcp = f.locator('.cv-panel-grid tr.cv-panel-names > th').first();
  await expect(rcp).toHaveText('RCP');
  await expect(rcp).toHaveAttribute('data-hubble-column-heading', '');
  await expect.poll(() => look(rcp)).toEqual(await look(f.locator('.cv-panel-grid tr.cv-panel-names > th').nth(1)));
  // Each RCP's name, the heading of its row, is drawn as the RCP heading over it (it was 13px, weight 500 of the page's own).
  const rcpName = f.locator('.cv-panel-grid td.cv-panel-label[data-panel-heading]').first();
  await expect.poll(() => look(rcpName)).toEqual(await look(rcp));
  await expect(rcpName).toHaveAttribute('data-hubble-column-heading', '');
  expect(await height(rcpName)).toBe(38);
  expect(errors).toEqual([]);
});
