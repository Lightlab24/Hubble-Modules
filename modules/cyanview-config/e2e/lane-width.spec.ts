import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';

// A minimized lane is never wider than the lane open (owner, Dec 15, 2026). A lane that shows no column is its header
// alone, and the page gave its one blank column a width of its own, 130px or more, whatever the lane held: a lane of one
// narrow column was wider minimized than open. Now the column is Hubble's measure of the header, held to the width of
// the columns the lane's + would show (emptyWidth(openWidth), module-spreadsheet-empty-lane-open-width-v1). The worst
// case is measured here: every lane keeps no column when minimized, and Show leaves each lane its one narrowest column.
// Hubble keeps the header's collapse box, "+N" and menu whole, so a lane open narrower than those (74px for "+6"; a lane
// of one 65px column) answers their width: LEAST allows for that and no more.
// A Hubble without the feature ignores the open width, so there the lanes are only measured and reported.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const grid = (f: FrameLocator) => setup(f).locator('table[role="grid"]');
const head = (f: FrameLocator, lane: string) => setup(f).locator('thead tr.hc-camera-bands th[data-camera-lane="' + lane + '"]');
const box = (f: FrameLocator, lane: string) => head(f, lane).locator('button.hubble-action-disclosure-button');
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const lanes = ['camera', 'controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync'];
const LEAST = 80;
const folding = ['camera', 'controller', 'remi', 'control', 'lens'], axes = ['iris', 'zoom', 'focus'];

async function drawn(f: FrameLocator) {
  await expect(grid(f)).toBeVisible();
  for (const lane of lanes) await expect(head(f, lane).locator('.hubble-spreadsheet-lane-header')).toBeVisible();
}
/** Each lane's columns and their widths, as the sheet draws them now: a gap of bare sheet stands before every lane after the first. */
const laneColumns = (f: FrameLocator) => grid(f).evaluate(element => {
  const table = element as HTMLTableElement, names = [...table.tHead!.rows[0]!.cells].filter(cell => cell.dataset.cameraLane).map(cell => cell.dataset.cameraLane!);
  const out: Record<string, { id: string; width: number }[]> = {};
  let lane = 0;
  for (const col of table.querySelectorAll('col')) {
    if (col.hasAttribute('data-camera-gap')) { lane += 1; continue; }
    const id = col.dataset.hubbleColumn;
    if (id && id !== 'row') (out[names[lane]!] ??= []).push({ id, width: Number.parseInt(col.style.width, 10) });
  }
  return out;
});
/** A lane's width in the grid's own pixels: its header's cell. */
const laneWidth = (f: FrameLocator, lane: string) => head(f, lane).evaluate(element => Math.round(element.getBoundingClientRect().width / ((element as unknown as { currentCSSZoom?: number }).currentCSSZoom || 1) * 10) / 10);
async function setLane(f: FrameLocator, lane: string, open: boolean) {
  if (((await box(f, lane).getAttribute('aria-expanded')) === 'true') !== open) await box(f, lane).click();
  await expect(box(f, lane)).toHaveAttribute('aria-expanded', String(open));
}

test('no lane of the camera sheet is wider minimized than open, with one narrow column left in each', async ({ page, request }) => {
  test.setTimeout(120000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  await drawn(f);
  // Whether this Hubble holds a minimized lane to its open width.
  const holds = (await (await request.get('/api/module-controls/spreadsheet-v1.js')).text()).includes('emptyLaneOpenWidthSupported');
  // Every lane open, to read what each holds.
  for (const lane of [...folding, ...axes]) if (await box(f, lane).isEnabled()) await setLane(f, lane, true);
  const columns = await laneColumns(f);
  await settled(request);
  // Minimized, a lane keeps nothing; and Show leaves each lane only its narrowest column (Camera keeps # and name).
  const previous = (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result, plan = previous.plan;
  const content = plan.uiState.privateContent, layout = content.cameraLayouts['__camera-setup__'];
  layout.groups ??= {};
  for (const lane of [...folding, ...axes]) layout.groups[lane] = { order: layout.groups[lane]?.order ?? [], collapsed: [] };
  const fixed = new Set(['number', 'name']), hidden: string[] = [];
  for (const lane of lanes.filter(lane => lane !== 'sync')) {
    const own = columns[lane]!.filter(column => !fixed.has(column.id) && !column.id.startsWith('remi:'));
    const narrowest = own.reduce((least, column) => column.width < least.width ? column : least);
    hidden.push(...own.filter(column => column !== narrowest).map(column => column.id));
  }
  content.hiddenCameraColumnsByDevice = { ...content.hiddenCameraColumnsByDevice, '__camera-setup__': hidden };
  await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: previous.revision, plan } } });
  await page.reload();
  await drawn(f);
  const report: string[] = [], wider: string[] = [];
  for (const zoomPresses of [0, 2, -3]) {
    // The camera sheet's zoom is on the Cameras line (0.10.0), not in the toolbar.
    const strip = f.locator('.cv-part-head[data-part-head="cameras"]');
    const press = (back: boolean) => strip.getByRole('button', { name: (zoomPresses > 0) !== back ? 'Zoom in' : 'Zoom out', exact: true });
    for (let index = 0; index < Math.abs(zoomPresses); index++) await press(false).click();
    const zoom = await grid(f).evaluate(element => Number((element as HTMLElement).style.zoom || 1));
    for (const lane of lanes) {
      if (!await box(f, lane).isEnabled()) { report.push('zoom ' + zoom + ' ' + lane + ': ' + await laneWidth(f, lane) + ' (nothing to minimize)'); continue; }
      await setLane(f, lane, true);
      const open = await laneWidth(f, lane);
      await setLane(f, lane, false);
      const minimized = await laneWidth(f, lane);
      report.push('zoom ' + zoom + ' ' + lane + ': open ' + open + ', minimized ' + minimized + (minimized > open + 0.5 ? holds ? ' (Hubble\'s least header)' : ' (wider: this Hubble ignores the open width)' : ''));
      if (minimized > Math.max(open, LEAST) + 0.5) wider.push('zoom ' + zoom + ' ' + lane + ': open ' + open + ', minimized ' + minimized);
    }
    for (let index = 0; index < Math.abs(zoomPresses); index++) await press(true).click();
  }
  console.log((holds ? 'This Hubble holds a minimized lane to its open width.\n' : 'This Hubble ignores the open width: measured only.\n') + report.join('\n'));
  if (holds) expect(wider, wider.join('\n')).toEqual([]);
  expect(errors).toEqual([]);
});
