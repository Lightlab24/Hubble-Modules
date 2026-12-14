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
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '3');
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

// Where a cell's drawing ends, from a picture of the cell: the ink in its right padding, past where its words may go,
// and the last three marks before that edge, each with its top under the note's highest ink and its height, in px.
// An ellipsis is three dots on the words' baseline; a letter cut at the edge is as tall as the words.
const drawnEnd = async (page: Page, cell: Locator) => {
  const picture = (await cell.screenshot()).toString('base64');
  const place = await cell.evaluate(element => {
    const style = getComputedStyle(element), box = element.getBoundingClientRect(), note = element.querySelector<HTMLElement>('[data-hubble-cell-note]')!, words = note.getBoundingClientRect();
    return { width: box.width, edge: box.width - parseFloat(style.paddingRight), from: words.left - box.left, cut: note.scrollWidth > note.clientWidth && getComputedStyle(note).textOverflow === 'ellipsis' };
  });
  return page.evaluate(async ({ picture, place }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + picture;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, image.width, image.height);
    const scale = width / place.width, plane = (width - 1) * 4;
    const ink = (x: number, y: number) => { const at = (y * width + x) * 4; return [0, 1, 2].some(channel => Math.abs(data[at + channel] - data[plane + channel]) > 40); };
    const column = (x: number) => { const rows: number[] = []; for (let y = 0; y < height; y++) if (ink(x, y)) rows.push(y); return rows; };
    const edge = Math.round(place.edge * scale), from = Math.round(place.from * scale);
    let past = 0, top = height;
    for (let x = edge; x < width; x++) past += column(x).length;
    for (let x = from; x < edge; x++) top = Math.min(top, column(x)[0] ?? height);
    const marks: { top: number; bottom: number }[] = [];
    let run = null as { top: number; bottom: number } | null;
    for (let x = edge - 1; x >= from && marks.length < 3; x--) {
      const rows = column(x);
      if (rows.length) run = { top: Math.min(run?.top ?? height, rows[0]), bottom: Math.max(run?.bottom ?? 0, rows[rows.length - 1]) };
      else if (run) { marks.push(run); run = null; }
    }
    return { noteCut: place.cut, inkPastEdge: past, marks: marks.map(mark => ({ top: (mark.top - top) / scale, height: (mark.bottom - mark.top + 1) / scale })) };
  }, { picture, place });
};
// Saves the text size of Master RCP's sheet in its layout, as the page keeps it.
async function saveTextSize(request: APIRequestContext, size: number) {
  const read = async () => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result;
  const previous = await read(), plan = previous.plan;
  plan.uiState.privateContent.cameraLayouts = { ...plan.uiState.privateContent.cameraLayouts, 'CY-RCP-1-20': { ...plan.uiState.privateContent.cameraLayouts?.['CY-RCP-1-20'], textSize: size } };
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
}
// Opens Master RCP's sheet again after a reload. The Configuration tab opens on All cameras, so By controller is picked again.
async function reopenMaster(page: Page, f: FrameLocator, master: Locator) {
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toBeVisible();
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  if (!await master.locator('[data-control="camera-count"]').locator('xpath=..').isVisible()) await master.locator('[data-action="toggle-controller"]').click();
  await expect(master.locator('[data-remi-model]')).toHaveText('Venice-IP');
}

// A REMI copy on Master RCP, as camera-enabled.spec opens it.
async function openWithCopy(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, live: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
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

test('Camera Enabled’s note on a REMI copy is Hubble’s note in a cell, 6px after Refresh, in the 38px row, cut with its own ellipsis', async ({ page, request }) => {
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
  // The switch's slot, Refresh and the note stand straight in the cell, as Hubble's contract writes them.
  await expect(enabled.locator('> [data-hubble-cell-control] + .hc-row-refresh-button + [data-camera-enabled-note]')).toHaveCount(1);
  // Where the switch, Refresh and the note sit in the cell: the same at every text size, Refresh in the row's middle.
  const places = () => enabled.evaluate(cell => {
    const edge = cell.getBoundingClientRect(), place = (selector: string) => { const r = cell.querySelector(selector)!.getBoundingClientRect(); return [r.left - edge.left, r.right - edge.left, r.top - edge.top, r.bottom - edge.top].map(value => Math.round(value * 10) / 10); };
    return { slot: place('[data-hubble-cell-control]'), switch: place('[data-hubble-cell-control] > *'), refresh: place('.hc-row-refresh-button'), noteLeft: place('[data-camera-enabled-note]')[0] };
  });
  const atPageSize = await places();
  expect(Math.round(atPageSize.refresh[0] - atPageSize.slot[1])).toBe(4);
  expect(Math.round(atPageSize.noteLeft - atPageSize.refresh[1])).toBe(6);
  expect(atPageSize.refresh.slice(2)).toEqual([6, 32]);
  // Polled: a report from the controller may redraw the row as it is read, and a row read as it is replaced has no height.
  await expect.poll(() => rowHeight(enabled)).toBe(38);
  // Saved at 16 and 24px the note is too long for the column. Hubble cuts it with its own ellipsis inside the cell,
  // after the last whole letter that fits, and nothing is drawn in the cell's padding. In a box of the page's own the
  // note ran to the cell's edge, cut mid-letter ('follows Stag' at 24px).
  for (const size of [16, 24]) {
    await saveTextSize(request, size);
    await reopenMaster(page, f, master);
    await expect.poll(() => master.getByRole('grid').evaluate(table => (table as HTMLElement).style.getPropertyValue('--hubble-sheet-text-size'))).toBe(size + 'px');
    if (!await enabled.isVisible()) await master.locator('[data-action="toggle-controller"]').click();
    await expect.poll(() => look(enabledNote)).toEqual({ ...note, size: (size - 1) + 'px' });
    await expect.poll(() => rowHeight(enabled)).toBe(38);
    expect(await places(), size + 'px').toEqual(atPageSize);
    await page.mouse.move(1, 1);
    const end = await drawnEnd(page, enabled);
    expect(end.noteCut, size + 'px').toBe(true);
    expect(end.inkPastEdge, size + 'px').toBe(0);
    // The last three marks are the ellipsis's dots: each short, and low on the words' line.
    expect(end.marks, size + 'px').toHaveLength(3);
    for (const mark of end.marks) {
      expect(mark.height, size + 'px').toBeLessThanOrEqual(size * 0.25);
      expect(mark.top, size + 'px').toBeGreaterThanOrEqual(size * 0.4);
    }
  }
  expect(errors).toEqual([]);
});

// Saves the width of the Camera Enabled column on both sheets' layouts, as dragging its edge does, and their text size.
async function saveEnabledWidth(request: APIRequestContext, size: number, width: number) {
  const read = async () => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result;
  const previous = await read(), plan = previous.plan;
  const layouts = plan.uiState.privateContent.cameraLayouts ??= {};
  for (const id of ['CY-RCP-1-20', 'CY-RIO-1-10']) {
    const layout = layouts[id] = { ...(layouts[id] ?? { version: 2, columns: {}, rows: {}, groups: {}, hiddenGroups: [] }) };
    layout.textSize = size;
    layout.columns = { ...(layout.columns ?? {}), cameraEnabled: width };
  }
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
}

test('in a narrow Camera Enabled column the switch and Refresh keep their size and place, nothing is drawn over them, and only the note is cut', async ({ page, request }) => {
  test.setTimeout(240_000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { f, master } = await openWithCopy(page, request);
  // A camera with a note (the REMI copy on Master RCP, which follows Stage RIO) and one without (Stage RIO's own).
  const rio = f.locator('[data-controller="CY-RIO-1-10"]');
  const openRio = async () => { if (!await rio.locator('td[data-column="cameraEnabled"]').first().isVisible()) await rio.locator('[data-action="toggle-controller"]').click(); };
  const withNote = () => master.locator('td[data-column="cameraEnabled"]').filter({ has: f.locator('[data-camera-enabled-note]') }).first();
  const withoutNote = () => rio.locator('td[data-column="cameraEnabled"]').filter({ hasNot: f.locator('[data-camera-enabled-note]') }).filter({ has: f.locator('.hc-row-refresh-button') }).first();
  await openRio();
  const placesOnce = (cell: Locator) => cell.evaluate(element => {
    const edge = element.getBoundingClientRect(), place = (selector: string) => { const found = element.querySelector(selector); if (!found) return null; const r = found.getBoundingClientRect(); return [r.left - edge.left, r.right - edge.left, r.top - edge.top, r.bottom - edge.top].map(value => Math.round(value * 10) / 10); };
    const note = element.querySelector<HTMLElement>('[data-camera-enabled-note]');
    return {
      connected: element.isConnected,
      width: edge.width, end: edge.width - parseFloat(getComputedStyle(element).paddingRight), ellipsis: getComputedStyle(element).textOverflow,
      switch: place('[data-hubble-cell-control] > *'), refresh: place('.hc-row-refresh-button'),
      note: note ? { place: place('[data-camera-enabled-note]'), cut: note.scrollWidth > note.clientWidth, ellipsis: getComputedStyle(note).textOverflow } : null,
    };
  });
  // The page redraws its camera rows as it opens and after a reopen, and a cell found just before a redraw can be read
  // just after it, taken out of the sheet: no box and no style, the switch at [0, 0, 0, 0]. Read again until the cell
  // read is in the sheet with its switch laid out.
  const places = async (cell: Locator) => {
    let read = await placesOnce(cell);
    await expect.poll(async () => {
      read = await placesOnce(cell);
      return read.connected && read.width > 0 && !!read.switch && read.switch[1] > read.switch[0];
    }, 'the cell is in the sheet, laid out').toBe(true);
    return read;
  };
  // What is drawn in a cell between two places in it, from a picture of the cell: the pixels that are not its plane.
  // Between the switch and Refresh, and after the switch where Refresh is past the cell's edge, nothing is: the cell's
  // ellipsis was drawn there, or over the switch's Off.
  const inkBetween = async (cell: Locator, from: number, to: number) => {
    const picture = (await cell.screenshot()).toString('base64');
    const cssWidth = await cell.evaluate(element => element.getBoundingClientRect().width);
    return page.evaluate(async ({ picture, cssWidth, from, to }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + picture;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, image.width, image.height);
      const scale = width / cssWidth, plane = (width - 1) * 4;
      let ink = 0;
      for (let x = Math.ceil(from * scale) + 1; x < Math.min(width, Math.floor(to * scale) - 1); x++)
        for (let y = 0; y < height; y++) { const at = (y * width + x) * 4; if ([0, 1, 2].some(channel => Math.abs(data[at + channel] - data[plane + channel]) > 40)) ink++; }
      return ink;
    }, { picture, cssWidth, from, to });
  };
  await page.mouse.move(1, 1);
  const wide = { withNote: await places(withNote()), withoutNote: await places(withoutNote()) };
  for (const size of [13, 16, 24]) for (const width of [130, 110, 80]) {
    const at = width + 'px at ' + size + 'px';
    await saveEnabledWidth(request, size, width);
    await reopenMaster(page, f, master);
    if (!await withNote().isVisible()) await master.locator('[data-action="toggle-controller"]').click();
    await openRio();
    for (const cell of [withNote(), withoutNote()]) await expect.poll(() => cell.evaluate(element => Math.round(element.getBoundingClientRect().width)), at).toBe(width);
    await page.mouse.move(1, 1);
    for (const [name, cell, before] of [['with a note', withNote(), wide.withNote], ['without one', withoutNote(), wide.withoutNote]] as const) {
      const now = await places(cell);
      // The cell draws no ellipsis of its own: the switch and Refresh stand where they stand in a wide column, cut
      // only at the cell's edge, and Refresh stays in the row's middle.
      expect(now.ellipsis, at + ' ' + name).toBe('clip');
      expect(now.switch, at + ' ' + name).toEqual(before.switch);
      expect(now.refresh, at + ' ' + name).toEqual(before.refresh);
      expect(await rowHeight(cell), at + ' ' + name).toBe(38);
      if (now.switch && now.refresh) expect(await inkBetween(cell, now.switch[1], Math.min(now.refresh[0], now.width)), at + ' ' + name + ': drawn after the switch').toBe(0);
      if (!now.note || !now.refresh) continue;
      // The note from 6px after Refresh to the cell's room, cut with its own ellipsis, or not drawn where there is none.
      const room = Math.max(0, now.end - (now.refresh[1] + 6));
      expect(now.note.place![1] - now.note.place![0], at).toBeCloseTo(room, 0);
      expect(now.note.ellipsis, at).toBe('ellipsis');
      if (room > 0) expect(now.note.place![0], at).toBeCloseTo(now.refresh[1] + 6, 0);
    }
  }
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
  // A copy's model can't be changed here, so Hubble draws its words in the quieter colour of a read-only cell.
  await expect.poll(() => look(lines.locator('> [data-remi-model]'))).toEqual({ size: '13px', weight: '400', color: 'rgb(181, 181, 181)' });
  await expect.poll(() => look(source)).toEqual(note);
  // The three boxes are read at once, and until they hold. Read one after another, a redraw of the sheet could fall
  // between them, and a box inside a cell not drawn since then is all zeros: 5 failures in 60 under load on
  // Dec 13, 2026 (1 in 60 once a report that changes nothing stopped redrawing the cameras).
  const placed = () => model.evaluate(cell => {
    const rect = (element: Element) => { const r = element.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; };
    const words = cell.querySelector(':scope > [data-hubble-cell-lines]')!;
    const first = rect(words.querySelector(':scope > [data-remi-model]')!), second = rect(words.querySelector(':scope > [data-hubble-cell-note][data-remi-model-source]')!), own = rect(cell);
    return { under: second.top >= first.bottom - 1, centred: Math.abs((first.top - own.top) - (own.bottom - second.bottom)) < 1.5 };
  });
  await expect.poll(placed).toEqual({ under: true, centred: true });
  await expect.poll(() => rowHeight(model)).toBe(38);

  expect(errors).toEqual([]);
});

// Dec 13, 2026 (owner decision 23): from 14px Hubble shows a two-line cell's words only and says its note in the
// cell's hint. Until then the note stood beside the words at 24px.
test('saved at 24px, a REMI copy’s model cell stays in the 38px row and shows the model, with where it comes from in its hint', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const { f, master } = await openWithCopy(page, request);
  const model = master.locator('td[data-column="model"]').filter({ has: f.locator('[data-remi-model]') }).first();
  await saveTextSize(request, 24);
  await reopenMaster(page, f, master);
  await expect.poll(() => master.getByRole('grid').evaluate(table => (table as HTMLElement).style.getPropertyValue('--hubble-sheet-text-size'))).toBe('24px');
  await expect.poll(() => rowHeight(model)).toBe(38);
  // The model's words are drawn, inside the row; where it comes from takes no room and is in the hint.
  const shown = () => model.evaluate(cell => {
    const own = cell.getBoundingClientRect(), words = cell.querySelector('[data-remi-model]')!.getBoundingClientRect(), note = cell.querySelector('[data-remi-model-source]')!.getBoundingClientRect();
    return { words: words.height > 0 && words.top >= own.top - 1 && words.bottom <= own.bottom + 1, note: Math.round(note.height) };
  });
  await expect.poll(shown).toEqual({ words: true, note: 0 });
  await expect(model.locator('> [data-hubble-cell-lines]')).toHaveAttribute('data-hubble-tip', 'Venice-IP · Stage RIO');
  expect(errors).toEqual([]);
});
