import { expect, test, type APIRequestContext, type FrameLocator, type Locator, type Page } from '@playwright/test';
import { choose, pickChoice } from './guide-controls.js';

// Words in a sheet's cell besides its value are Hubble's pieces (the page kit's words in a cell), drawn at the sheet's
// text size in its 38px row: a result with no tone is the cell's own words, in a read-only cell's grey; one in a tone is
// Hubble's tag straight in the cell; nothing to say is Hubble's empty dash; a quiet note after the words or a control is
// Hubble's note; a copy's model and where it comes from are Hubble's two lines. The page writes no size or colour for them.
const ui = (page: Page) => page.frameLocator('iframe');
// The look of the words a cell shows: the element that holds its first run of words (the cell itself for its own words).
const words = (cell: Locator) => cell.evaluate(element => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    const style = getComputedStyle(node.parentElement!);
    return { holder: node.parentElement === element ? 'cell' : node.parentElement!.tagName.toLowerCase(), size: style.fontSize, weight: style.fontWeight, color: style.color };
  }
  return null;
});
const look = (element: Locator) => element.evaluate(item => { const style = getComputedStyle(item); return { size: style.fontSize, weight: style.fontWeight, color: style.color }; });
const box = (element: Locator) => element.evaluate(item => { const r = item.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height }; });
const rowHeight = (cell: Locator) => cell.evaluate(element => Math.round(element.closest('tr')!.getBoundingClientRect().height * 10) / 10);
// A read-only cell's own words: the sheet's size (13px here), weight 400, Hubble's read-only grey.
const ownWords = { holder: 'cell', size: '13px', weight: '400', color: 'rgb(181, 181, 181)' };
// Hubble's note in a cell: a pixel under the sheet's text, in the field-name grey.
const note = { size: '12px', weight: '400', color: 'rgb(143, 143, 143)' };

async function sample(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toBeVisible();
  return f;
}
async function simulated(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { simulated: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Simulated');
  await choose(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  const found = f.locator('[data-role="device-sheet"] tr[data-device-found]:not([data-device-saved])');
  await expect(found).toHaveCount(3);
  return { f, found };
}

test('a device’s Sync result is the cell’s own words, Hubble’s tag or Hubble’s empty dash, at the sheet’s size in the 38px row', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await sample(page, request);
  const sync = (id: string) => f.locator('[data-role="device-sheet"] td[data-device-sync="' + id + '"]');
  // In sync has no tone: the cell's own words. It was 11px words of the page's own.
  await expect(sync('rcp1')).toHaveText('In sync');
  await expect.poll(() => words(sync('rcp1'))).toEqual(ownWords);
  await expect(sync('rcp1').locator('> *')).toHaveCount(0);
  // A device that is offline with nothing waiting has nothing to say: Hubble's empty dash, an empty value. It was a dash typed in.
  await expect(sync('rio3').locator('> [data-hubble-cell-empty]')).toHaveCount(1);
  await expect(sync('rio3')).toHaveText('');
  // Not sent is Hubble's tag straight in the cell, with no class of the page's own.
  const tag = sync('rcp2').locator('> [data-hubble-tag]');
  await expect(tag).toHaveText('Not sent');
  await expect(tag).not.toHaveAttribute('class', /./);
  for (const id of ['rcp1', 'rcp2', 'rio3']) expect(await rowHeight(sync(id))).toBe(38);
  expect(errors).toEqual([]);
});

test('a camera’s Sync result is the cell’s own words or Hubble’s tag, at the sheet’s size in the 38px row', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await sample(page, request);
  await f.locator('[data-tab="setup"]').click();
  const sync = (id: string) => f.locator('table[data-camera-device] td[data-column="sync"][data-camera="' + id + '"]').first();
  await expect(sync('cam1')).toHaveText('In sync');
  await expect.poll(() => words(sync('cam1'))).toEqual(ownWords);
  await expect(sync('cam2').locator('> [data-hubble-tag]')).toHaveText('Not sent');
  await expect(sync('cam2').locator('> [data-hubble-tag]')).not.toHaveAttribute('class', /./);
  expect(await rowHeight(sync('cam1'))).toBe(38);
  expect(errors).toEqual([]);
});

test('a found device says Found in Hubble’s tag, as a saved device that answers does', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { found } = await simulated(page, request);
  // It was plain words.
  for (const row of await found.all()) await expect(row.locator('td > [data-hubble-tag][data-tone="healthy"]')).toHaveText('Found');
  expect(errors).toEqual([]);
});

test('a camera’s status words are the cell’s own, in a span that says them whole to a resting pointer', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { f } = await simulated(page, request);
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('#hc-tab-devices')).toHaveAttribute('data-hubble-count', '3');
  await f.locator('[data-tab="setup"]').click();
  const status = f.locator('table[data-camera-device] td[data-column="cameraStatus"]').filter({ hasText: /\S/ }).first();
  await expect(status).toBeVisible();
  // The span holds only the words' tip; Hubble draws them as the cell's own: the sheet's size, the read-only grey.
  const span = status.locator('> span');
  await expect.poll(() => look(span)).toEqual({ size: '13px', weight: '400', color: 'rgb(181, 181, 181)' });
  await expect(span).toHaveAttribute('data-hubble-tip', (await status.textContent())!.trim());
  await expect(span).not.toHaveAttribute('class', /./);
  expect(await rowHeight(status)).toBe(38);
  expect(errors).toEqual([]);
});

// A REMI copy on Master RCP, as camera-enabled.spec opens it.
async function openWithCopy(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, live: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-tab="assignment"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const sheet = (id: string) => f.locator('[data-controller="' + id + '"]');
  const master = sheet('CY-RCP-1-20');
  if (!await master.locator('[data-control="camera-count"]').locator('xpath=..').isVisible()) await master.locator('[data-action="toggle-controller"]').click();
  await master.locator('[data-action="open-remi-panel"]').click();
  await master.locator('[data-remi-panel]').getByRole('button', { name: 'Add', exact: true }).click();
  await master.locator('[data-action="send-controller"]').click();
  await f.getByRole('dialog', { name: 'Send camera changes' }).locator('[data-hubble-dialog-actions] button').last().click();
  await expect(master.locator('[data-remi-model]')).toHaveText('Venice-IP');
  return { f, master };
}

test('Camera Enabled’s note on a REMI copy is Hubble’s note in a cell, 6px after Refresh, in the 38px row', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { f, master } = await openWithCopy(page, request);
  // The copy's Camera Enabled: Hubble's switch, Refresh 4px on, then Hubble's note 6px on, saying what it follows.
  const enabled = master.locator('td[data-column="cameraEnabled"]').filter({ has: f.locator('[data-camera-enabled-note]') }).first();
  if (!await enabled.isVisible()) await master.locator('[data-action="toggle-controller"]').click();
  const enabledNote = enabled.locator('[data-camera-enabled-note]');
  await expect(enabledNote).toHaveText('follows Stage RIO');
  await expect(enabledNote).toHaveAttribute('data-hubble-cell-note', '');
  await expect(enabledNote).toHaveAttribute('data-hubble-tip', 'follows Stage RIO');
  await expect.poll(() => look(enabledNote)).toEqual(note);
  const refresh = await box(enabled.locator('.hc-row-refresh-button')), slot = await box(enabled.locator('[data-hubble-cell-control]'));
  expect(Math.round(refresh.left - slot.right)).toBe(4);
  expect(Math.round((await box(enabledNote)).left - refresh.right)).toBe(6);
  expect(await rowHeight(enabled)).toBe(38);
  expect(errors).toEqual([]);
});

test('a REMI copy’s model and where it comes from are Hubble’s two lines in a cell, centred in the 38px row', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { f, master } = await openWithCopy(page, request);
  // The copy's model on one line and where it comes from under it, centred in the row.
  const model = master.locator('td[data-column="model"]').filter({ has: f.locator('[data-remi-model]') }).first();
  const lines = model.locator('> [data-hubble-cell-lines]');
  await expect(lines).toHaveAttribute('data-hubble-tip', 'Venice-IP · Stage RIO');
  await expect(lines.locator('> [data-remi-model]')).toHaveText('Venice-IP');
  const source = lines.locator('> [data-hubble-cell-note][data-remi-model-source]');
  await expect(source).toHaveText('Stage RIO');
  await expect.poll(() => look(lines.locator('> [data-remi-model]'))).toEqual({ size: '13px', weight: '400', color: 'rgb(228, 228, 228)' });
  await expect.poll(() => look(source)).toEqual(note);
  const first = await box(lines.locator('> [data-remi-model]')), second = await box(source), cell = await box(model);
  expect(second.top).toBeGreaterThanOrEqual(first.bottom - 1);
  expect(Math.abs((first.top - cell.top) - (cell.bottom - second.bottom))).toBeLessThan(1.5);
  expect(await rowHeight(model)).toBe(38);

  expect(errors).toEqual([]);
});

test('saved at 24px, a REMI copy’s model cell stays in the 38px row with where it comes from beside the model', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { f, master } = await openWithCopy(page, request);
  const model = master.locator('td[data-column="model"]').filter({ has: f.locator('[data-remi-model]') }).first();
  // Saved at 24px, the source stands beside the model and the row stays 38px (the page's own two lines made it 44px).
  const read = async () => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result;
  const previous = await read(), plan = previous.plan;
  plan.uiState.privateContent.cameraLayouts = { ...plan.uiState.privateContent.cameraLayouts, 'CY-RCP-1-20': { ...plan.uiState.privateContent.cameraLayouts?.['CY-RCP-1-20'], textSize: 24 } };
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toBeVisible();
  await f.locator('[data-tab="assignment"]').click();
  if (!await master.locator('[data-control="camera-count"]').locator('xpath=..').isVisible()) await master.locator('[data-action="toggle-controller"]').click();
  await expect(master.locator('[data-remi-model]')).toHaveText('Venice-IP');
  await expect.poll(() => master.getByRole('grid').evaluate(table => (table as HTMLElement).style.getPropertyValue('--hubble-sheet-text-size'))).toBe('24px');
  await expect.poll(() => rowHeight(model)).toBe(38);
  const wide = [await box(model.locator('[data-remi-model]')), await box(model.locator('[data-remi-model-source]'))];
  expect(Math.abs(wide[0].top - wide[1].top)).toBeLessThan(3);
  expect(wide[1].left).toBeGreaterThan(wide[0].right);
  expect(errors).toEqual([]);
});
