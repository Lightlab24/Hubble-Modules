import { expect, test, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';
import { addSimulatedRig } from './plan-controls.js';
import { at, cell, frame, openRig, read, rows, rpc, serials as s, simulate, type RigOptions } from './mock-rig.js';

// What the page did before its redesign of Dec 15, 2026 and still does: the sheets' own tools, the views, the other tabs,
// part windows, projects and the tour (docs/modules/cyanview-rewrite-spec.md in Hubble, section 5). Simulated controllers.
const notSent = (f: FrameLocator) => f.locator('[data-action="toggle-pending-sends"]');
const waiting = (f: FrameLocator, count: number) => expect(notSent(f)).toHaveAttribute('data-hubble-count', String(count));
const sendAll = (f: FrameLocator) => f.locator('header [data-action="send-all-pending"]').click();
const dialog = (f: FrameLocator) => f.locator('[role="dialog"], [role="alertdialog"]').last();
const press = (f: FrameLocator, name: string | RegExp) => dialog(f).getByRole('button', { name }).click();
const row = (f: FrameLocator, serial: string) => f.locator('tr[data-device-row="' + serial + '"]');
const part = (f: FrameLocator, serial: string, column: string) => row(f, serial).locator('td[data-hubble-column="' + column + '"]');
const choice = (f: FrameLocator, name: string) => f.getByRole('radio', { name, exact: true }).or(f.getByRole('button', { name, exact: true })).first().click();
const inspect = async (request: APIRequestContext) => (await request.get('/__inspect')).json();
const settled = async (page: Page, request: APIRequestContext) => { await expect.poll(async () => (await inspect(request)).planSavePending).toBe(0); await page.waitForTimeout(300); };
const heads = (f: FrameLocator) => f.locator('#hc-part-cameras thead th[data-camera-lane]').evaluateAll(list => list.map(item => (item as HTMLElement).dataset.cameraLane));
const settings = (f: FrameLocator, serial: string) => row(f, serial).locator('.cv-gear button').click();
const side = (f: FrameLocator) => f.locator('.cv-side');
async function pick(page: Page, f: FrameLocator, number: number | string, column: string) { await expect(async () => { await cell(f, number, column).click({ position: { x: 4, y: 8 } }); await expect(cell(f, number, column)).toHaveAttribute('data-hubble-spreadsheet-active', 'true', { timeout: 300 }); }).toPass(); }
async function write(page: Page, f: FrameLocator, number: number | string, column: string, text: string) { await pick(page, f, number, column); await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type(text); await page.keyboard.press('Enter'); }
const works = (name: string, options: RigOptions, act: (f: FrameLocator, page: Page, request: APIRequestContext) => Promise<void>) => test(name, async ({ page, request }) => {
  await page.setViewportSize({ width: 1600, height: 1060 });
  const { f, problems } = await openRig(page, request, options);
  await act(f, page, request);
  expect(problems).toEqual([]);
});

works('lanes fold, columns hide, and both are there after a reload', { full: true }, async (f, page, request) => {
  await f.getByRole('button', { name: 'Expand Camera', exact: true }).click(); await expect(cell(f, 1, 'port')).toHaveText('80'); await expect(cell(f, 1, 'login')).toHaveText('admin');
  await f.getByRole('button', { name: 'Collapse REMI', exact: true }).click(); await expect(cell(f, 1, 'remiMaster')).toBeVisible(); await expect(cell(f, 1, 'remi:' + s.rcp1)).toHaveCount(0);
  await f.locator('[data-part-head="cameras"] [data-camera-columns] button').first().click(); await f.getByRole('menu').locator('[data-column-choice="model"]').click(); await page.keyboard.press('Escape'); await expect(cell(f, 1, 'model')).toHaveCount(0);
  await settled(page, request); await page.reload();
  await expect(cell(f, 1, 'port')).toBeVisible(); await expect(cell(f, 1, 'model')).toHaveCount(0); await expect(cell(f, 1, 'remi:' + s.rcp1)).toHaveCount(0); await waiting(f, 0);
});
works('a lane is dragged by its header, and Command-Z puts it back', { full: true }, async (f, page) => {
  // Hubble's drag is ready once it has marked the headers.
  await expect(f.locator('th[data-camera-lane="sync"]')).toHaveAttribute('tabindex', '0');
  const before = await heads(f), from = (await f.locator('th[data-camera-lane="sync"]').boundingBox())!, to = (await f.locator('th[data-camera-lane="controller"]').boundingBox())!;
  await page.mouse.move(from.x + 90, from.y + 18); await page.mouse.down(); await page.waitForTimeout(350); await page.mouse.move(to.x + 200, to.y + 18, { steps: 8 }); await page.mouse.move(to.x + 8, to.y + 18, { steps: 8 }); await page.mouse.up();
  await expect.poll(() => heads(f)).not.toEqual(before); await pick(page, f, 1, 'name'); await page.keyboard.press('Meta+z'); await expect.poll(() => heads(f)).toEqual(before);
});
works('cameras in columns edit the same plan, and keep the Master list and + RCP', { full: true }, async (f, page) => {
  await f.locator('[data-action="view-menu"]').click(); await choice(f, 'Cameras in columns'); await page.keyboard.press('Escape');
  const name = f.locator('tr[data-setting="name"] td[data-camera="c2"]'); await name.click(); await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type('2-JIB'); await page.keyboard.press('Enter'); await expect(name).toContainText('2-JIB'); await waiting(f, 1);
  await expect(f.locator('[data-action="pick-master"]')).toHaveText('Master: Gateway 1'); await f.locator('[data-action="add-rcp"]').click(); await expect(f.locator('tr[data-setting^="remi:"]')).toHaveCount(3);
  await f.locator('[data-action="view-menu"]').click(); await choice(f, 'Cameras in rows'); await expect(cell(f, 2, 'name')).toContainText('2-JIB');
});
works('View zooms each sheet and sets one text size for both', { full: true }, async (f, page) => {
  const size = (column: ReturnType<typeof cell>) => column.evaluate(item => Number.parseFloat(getComputedStyle(item).fontSize)), devices = part(f, s.rcp1, 'name'), camera = cell(f, 1, 'name'), was = await size(camera);
  await f.locator('[data-action="view-menu"]').click(); const view = f.locator('.cv-view-menu'); await view.getByRole('button', { name: 'Increase text size' }).click(); await expect.poll(() => size(camera)).toBeGreaterThan(was); await expect.poll(() => size(devices)).toBeGreaterThan(was);
  await view.locator('[data-sheet-zoom="__camera-setup__"]').getByRole('button', { name: 'Zoom in' }).click(); await expect(view.locator('[data-sheet-zoom="__camera-setup__"]')).not.toContainText('100%'); await expect(view.locator('[data-sheet-zoom="devices"]')).toContainText('100%');
  await view.locator('[data-sheet-zoom="devices"]').getByRole('button', { name: 'Zoom out' }).click(); await expect(view.locator('[data-sheet-zoom="devices"]')).not.toContainText('100%'); void page;
});
works('By controller shows each controller with its cameras, edits them, and is kept', { full: true }, async (f, page, request) => {
  await choice(f, 'By controller'); const own = f.locator('[data-controller="' + s.rio4 + '"]'); await expect(own).toBeVisible(); await expect(f.locator('[data-role="device-sheet"], #hc-part-devices').first()).toBeHidden();
  if (await own.locator('[data-action="toggle-controller"]').getAttribute('aria-expanded') !== 'true') await own.locator('[data-action="toggle-controller"]').click();
  const name = own.locator('td[data-camera="c4"][data-column="name"]'); await expect(async () => { await name.click(); await expect(name).toHaveAttribute('data-hubble-spreadsheet-active', 'true', { timeout: 300 }); }).toPass(); await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type('4-JIB'); await page.keyboard.press('Enter');
  await expect(cell(f, 4, 'name')).toContainText('4-JIB'); await waiting(f, 1); await settled(page, request); await page.reload(); await expect(f.locator('[data-controller="' + s.rio4 + '"]')).toBeVisible(); await choice(f, 'Device list'); await expect(row(f, s.rio4)).toBeVisible();
});
works('Devices sorts, hides, folds and sizes its columns, and keeps them', { full: true }, async (f, page, request) => {
  const order = () => f.locator('tr[data-device-row^="CY-RIO"]').evaluateAll(list => list.map(item => (item as HTMLElement).dataset.deviceRow)), first = await order();
  await f.locator('[data-device-sort="serial"]').click(); await expect.poll(order).not.toEqual(first); await expect.poll(order).toEqual([...first].sort((a, b) => a!.localeCompare(b!, undefined, { numeric: true })));
  await f.getByRole('button', { name: 'Collapse Network', exact: true }).click(); await expect(part(f, s.rcp1, 'connection')).toHaveCount(0); await expect(part(f, s.rcp1, 'lan')).toBeVisible();
  await f.locator('[data-part-head="devices"] [data-device-columns] button').first().click(); await f.getByRole('menu').locator('[data-column-choice="remi"]').click(); await page.keyboard.press('Escape'); await expect(part(f, s.rcp1, 'remi')).toHaveCount(0);
  const head = f.locator('th[data-device-header="serial"]'), box = (await head.boundingBox())!; await page.mouse.move(box.x + box.width - 1, box.y + 18); await page.mouse.down(); await page.mouse.move(box.x + box.width + 50, box.y + 18, { steps: 5 }); await page.mouse.up(); await expect.poll(async () => (await head.boundingBox())!.width).toBeGreaterThan(box.width + 30);
  await settled(page, request); await page.reload(); await expect(part(f, s.rcp1, 'connection')).toHaveCount(0); await expect.poll(async () => (await head.boundingBox())!.width).toBeGreaterThan(box.width + 30); await waiting(f, 0);
});
works('right-click opens a camera’s and a controller’s own menu, and a web page opens from both', { full: true }, async (f, page, request) => {
  await cell(f, 2, 'name').click({ button: 'right' }); await f.getByRole('menuitem', { name: 'Open RIO 32-19’s web page' }).click(); await expect.poll(async () => JSON.stringify(await inspect(request))).toContain('10.192.32.19');
  await part(f, s.rcp1, 'name').click({ button: 'right' }); await f.getByRole('menuitem', { name: 'Open web page' }).click(); await expect.poll(async () => JSON.stringify(await inspect(request))).toContain('10.192.21.199'); void page;
});
works('Control, Priority and lens lanes open, and Priority waits for nothing', { full: true }, async f => {
  for (const lane of ['Control', 'Lens', 'Iris']) await f.getByRole('button', { name: 'Expand ' + lane, exact: true }).click();
  await expect(cell(f, 1, 'priority')).toBeVisible(); await expect(cell(f, 1, 'cameraEnabled')).toBeVisible(); await expect(cell(f, 1, 'lens')).toContainText('None'); await waiting(f, 0);
});
works('Auto puts a new camera on the Master, and off leaves it off', { full: true }, async (f, page) => {
  const add = f.locator('[data-control="camera-count"]').getByRole('button').last(), auto = f.locator('th[data-camera-lane="remi"]').getByRole('switch');
  await add.click(); await expect(cell(f, 12, 'remiMaster').getByRole('checkbox')).toHaveAttribute('aria-checked', 'true'); await auto.click(); await expect(auto).toHaveAttribute('aria-checked', 'false'); await add.click(); await expect(cell(f, 13, 'remiMaster').getByRole('checkbox')).toHaveAttribute('aria-checked', 'false'); void page;
});
works('the two … menus: every camera to RIO, clear the RCPs, clear the workspace, each with Undo', { full: true }, async (f, page, request) => {
  await f.locator('[data-action="cameras-more"]').click(); await f.getByRole('menuitem', { name: 'Set all cameras to RIO' }).click(); for (const n of [5, 7, 8, 10, 11]) await expect(f.locator('td[data-sync-id="c' + n + '"]')).toHaveText('Active on Master');
  await f.locator('[data-hubble-toast]').last().getByRole('button', { name: 'Undo' }).click(); await expect(cell(f, 5, 'sourceType')).toHaveText('Master');
  await f.locator('[data-action="devices-more"]').click(); await f.getByRole('menuitem', { name: 'Clear RCPs and Gateways…' }).click(); await press(f, /^Clear 3 controllers/); await expect(cell(f, 5, 'source')).toContainText('Select Master'.length ? /Add controller|Select|Gateway/ : ''); await notSent(f).click(); await f.getByRole('button', { name: 'Discard all changes' }).click(); void request;
  await f.locator('[data-action="cameras-more"]').click(); await f.getByRole('menuitem', { name: 'Clear workspace…' }).click(); await press(f, 'Clear workspace'); await expect(f.locator('#hc-part-cameras')).toContainText('No cameras yet'); await f.locator('[data-hubble-toast]').last().getByRole('button', { name: 'Undo' }).click(); await expect(rows(f)).toHaveCount(11); await expect(row(f, s.rio1)).toBeVisible(); void page;
});
works('cameras kept on a RIO are listed in its panel, and go on the sheet or are deleted', { full: true, extra: [s.spare] }, async (f, page, request) => {
  for (const [key, number] of [['left', '12'], ['other', '13']]) await simulate(request, { addCamera: { device: at(s.spare), key, row: { Number: number, Name: number + '-FX6', Model: 'Sony - Venice-IP', IP: '10.20.100.1' + number, Port: '80', Enabled: '1' } } });
  await f.locator('[data-part-head="devices"] [data-action="add-controller"]').click(); await f.locator('[data-role="add-address"]').fill('61-20'); await f.locator('[data-look]').click(); await f.getByRole('radio', { name: 'Keep them' }).click(); await f.locator('.cv-option', { hasText: 'Spare' }).click(); await press(f, 'Add as spare');
  await settings(f, s.spare); await expect(side(f)).toContainText('12 · 12-FX6'); await side(f).locator('li', { hasText: '12-FX6' }).getByRole('button', { name: 'Add to sheet' }).click(); await expect(cell(f, 12, 'name')).toHaveText('12-FX6'); await expect(cell(f, 12, 'source')).toContainText('RIO 61-20');
  await side(f).locator('li', { hasText: '13-FX6' }).getByRole('button', { name: 'Delete' }).click(); await sendAll(f); await waiting(f, 0); const plan = await read(request); expect(plan.cameras.find(camera => camera.number === '12')!.name).toBe('12-FX6'); void page;
});
works('a controller with a WAN is set to DHCP, Static and Off in its panel', { full: true, wan: [s.rio1] }, async (f, page, request) => {
  await settings(f, s.rio1); await side(f).getByRole('radio', { name: 'Static' }).click(); await side(f).locator('[data-side-field="wan-address"]').fill('192.168.1.50'); await page.keyboard.press('Enter'); await side(f).locator('[data-side-field="wan-gateway"]').fill('192.168.1.1'); await page.keyboard.press('Enter'); await waiting(f, 1); await sendAll(f); await waiting(f, 0);
  const wan = async () => (await read(request)).controllers.find(item => item.serial === s.rio1)!.confirmed!.wan; expect(await wan()).toMatchObject({ dhcp: false, address: '192.168.1.50/24', gateway: '192.168.1.1' });
  await side(f).getByRole('radio', { name: 'DHCP' }).click(); await waiting(f, 1); await sendAll(f); await waiting(f, 0); expect(await wan()).toMatchObject({ dhcp: true });
});
works('a part in its own window has no tabs, and its edits show in the whole page', { full: true }, async (f, page) => {
  const second = await page.context().newPage(); await second.setViewportSize({ width: 1500, height: 900 }); await second.goto('/?view=setup'); const g = frame(second); await expect(rows(g)).toHaveCount(11); await expect(g.locator('.cv-tabs-row')).toBeHidden(); const top = (await g.locator('[data-part-head="cameras"]').boundingBox())!.y; expect(top).toBeLessThan(60);
  await write(second, g, 3, 'name', '3-JIB'); await expect(cell(f, 3, 'name')).toContainText('3-JIB'); await second.close();
});
works('a new project opens empty and sends nothing, and the first one comes back whole', { full: true }, async (f, page, request) => {
  await f.locator('#hc-tab-projects').click(); await f.getByRole('button', { name: 'New project' }).click(); await dialog(f).locator('input').first().fill('Second'); await dialog(f).getByText('Nothing', { exact: true }).click(); await press(f, 'Create and open'); await expect(f.locator('[data-role="live-summary"]')).toHaveText('No controllers'); await f.locator('#hc-tab-cameras').click(); await expect(f.locator('#hc-part-cameras')).toContainText('No cameras yet'); await waiting(f, 0);
  await f.locator('#hc-tab-projects').click(); await f.locator('#hc-projects').getByRole('button', { name: /^Open/ }).first().click(); await f.locator('#hc-tab-cameras').click(); await expect(rows(f)).toHaveCount(11); await expect(cell(f, 3, 'source')).toHaveText('RIO 34-143'); await expect.poll(async () => (await read(request)).cameras.length).toBe(11); await waiting(f, 0); void page;
});
works('a save asked for while a project is opening never puts the plan before it in its place', { full: true }, async (f, page, request) => {
  await f.locator('#hc-tab-projects').click(); await f.getByRole('button', { name: 'New project' }).click(); await dialog(f).locator('input').first().fill('Second'); await dialog(f).getByText('Nothing', { exact: true }).click(); await press(f, 'Create and open'); await expect(f.locator('[data-role="live-summary"]')).toHaveText('No controllers');
  // Every change of tab asks for a save of where the page is, so one is asked for at every moment of the opening.
  await f.locator('#hc-projects').getByRole('button', { name: /^Open/ }).first().evaluate(button => { (button as HTMLElement).click(); const until = performance.now() + 1500, tabs = ['#hc-tab-defaults', '#hc-tab-projects']; let turn = 0; const again = () => { (document.querySelector(tabs[turn++ % 2]!) as HTMLElement).click(); if (performance.now() < until) setTimeout(again, 4); }; again(); });
  await page.waitForTimeout(2200); await settled(page, request); expect((await read(request)).cameras.length).toBe(11); await f.locator('#hc-tab-cameras').click(); await expect(rows(f)).toHaveCount(11);
});
works('a new project with the same controllers has them as spares, and nothing is waiting', { full: true }, async f => {
  await f.locator('#hc-tab-projects').click(); await f.getByRole('button', { name: 'New project' }).click(); await press(f, 'Create and open'); await f.locator('#hc-tab-cameras').click(); await expect(f.locator('tr[data-device-section="spares"]')).toContainText('6 · unassigned'); await waiting(f, 0);
});
works('Defaults name the RIOs, and a new name shows at once and never reads Not sent', { full: true }, async (f, page) => {
  await f.locator('#hc-tab-defaults').click(); const name = f.locator('[data-defaults-grid="devices"] td', { hasText: 'Rio C%number%' }); await name.dblclick(); await page.keyboard.press('Meta+a'); await page.keyboard.type('Box %number%'); await page.keyboard.press('Enter');
  await f.locator('#hc-tab-cameras').click(); await expect(part(f, s.rio4, 'name')).toContainText('Box 4'); await waiting(f, 0);
});
works('a project opened again is compared with what its controllers hold now, and sends nothing by itself', { full: true }, async (f, page, request) => {
  await f.locator('#hc-tab-projects').click(); await f.getByRole('button', { name: 'New project' }).click(); await dialog(f).locator('input').first().fill('Second'); await dialog(f).getByText('A copy of Project 1', { exact: true }).click(); await press(f, 'Create and open');
  await f.locator('#hc-tab-cameras').click(); await waiting(f, 0); await write(page, f, 2, 'name', '2-JIB'); await sendAll(f); await waiting(f, 0);
  await f.locator('#hc-tab-projects').click(); await f.locator('#hc-projects').getByRole('button', { name: /^Open/ }).first().click(); await f.locator('#hc-tab-cameras').click(); await expect(cell(f, 2, 'name')).toContainText('2-BUR'); await expect(cell(f, 2, 'sync')).toHaveText('Not sent'); await expect(cell(f, 3, 'sync')).toHaveText('In sync'); await sendAll(f); await waiting(f, 0); for (const serial of [s.gateway, s.rcp1, s.rcp2, s.rio2]) await expect(part(f, serial, 'sync')).toHaveText('In sync'); expect((await read(request)).cameras[1]!.confirmed!.values.name).toBe('2-BUR');
});
works('Rename cameras in Defaults lists what changes, and one Undo takes it back', { full: true }, async (f, page) => {
  await f.locator('#hc-tab-defaults').click(); await f.getByRole('button', { name: /Rename cameras/ }).click(); await expect(dialog(f)).toContainText('1-BUR'); await dialog(f).getByRole('button', { name: /^Rename/ }).click(); await f.locator('#hc-tab-cameras').click();
  await expect(cell(f, 1, 'name')).not.toContainText('1-BUR'); await expect(notSent(f)).toHaveAttribute('data-hubble-count', '11'); await pick(page, f, 1, 'name'); await page.keyboard.press('Meta+z'); await expect(cell(f, 1, 'name')).toHaveText('1-BUR'); await waiting(f, 0);
});
works('the tour rings something on every stop it makes on this page', { full: true }, async (f, page) => {
  await f.locator('.cv-setup-tour-toggle').click(); const titles = new Set<string>();
  for (let stop = 0; stop < 15; stop++) { await page.waitForTimeout(120); const title = await f.locator('#cv-tour-title').innerText().catch(() => String(stop)); titles.add(title); await expect(f.locator('.cv-tour-spot').first(), title).toBeVisible(); await f.locator('[data-tour="next"]').click(); }
  await page.keyboard.press('Escape');
});
works('a narrow window keeps the tabs on one line and lists the rest under More', { full: true }, async (f, page) => {
  await page.setViewportSize({ width: 640, height: 800 }); await expect(f.locator('.cv-tabs-more')).toBeVisible(); await f.locator('.cv-tabs-more').click(); await f.getByRole('menuitem', { name: /Defaults/ }).click(); await expect(f.locator('#hc-defaults')).toBeVisible();
  expect((await f.locator('.cv-tabs-row').boundingBox())!.height).toBeLessThan(40);
});
works('Refresh all reads the controllers and changes nothing on the sheet', { full: true }, async (f, page) => {
  await write(page, f, 1, 'name', '1-JIB'); await f.locator('[data-action="refresh-all"]').click(); await expect(f.locator('[data-hubble-toast]').last()).toContainText('All controllers refreshed. The plan was not changed.'); await expect(cell(f, 1, 'name')).toContainText('1-JIB'); await waiting(f, 1);
});
works('the other tabs list the show’s controllers', { full: true }, async f => {
  await f.locator('#hc-tab-panel').click(); await expect(f.locator('#hc-panel-settings')).toContainText('RCP 1'); await f.locator('#hc-tab-capture').click(); await expect(f.locator('#hc-capture')).toContainText('RCP 1'); await f.locator('#hc-tab-firmware').click(); await expect(f.locator('#hc-firmware')).toContainText('Choose file');
});
test('Discover finds the module’s own simulated controllers, and Add all adds them as spares', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, defaults: true, simulated: true } }); await page.goto('/'); const f = frame(page); await expect(f.locator('[data-role="saved-label"]')).toContainText('Simulated');
  await addSimulatedRig(f); await expect(f.locator('tr[data-device-section="spares"]')).toContainText('1 · unassigned'); await expect(f.locator('tr[data-device-section="rcps"]')).toContainText('2'); expect((await rpc(request, 'read-plan')).plan.cameras).toEqual([]);
});
works('Control folds to its header over bare sheet while REMI keeps its Master cells', { full: true }, async f => {
  const lane = f.locator('th[data-camera-lane="control"]');
  const folded = async () => {
    await expect(lane.locator('[data-hubble-lane-empty]')).toBeVisible();
    const colours = await lane.evaluate(head => {
      const table = head.closest('table')!;
      const index = [...table.querySelectorAll('col')].findIndex(col => col.getAttribute('data-camera-placeholder') === 'control');
      return [table.tHead!.rows[1]!, ...table.tBodies[0]!.rows].map(row => getComputedStyle(row.cells[index]!).backgroundColor);
    });
    expect(colours).toHaveLength(12);
    expect(new Set(colours)).toEqual(new Set(['rgb(6, 6, 6)']));
    await expect(lane).toHaveCSS('border-bottom-right-radius', '8px');
  };
  await folded();
  await lane.getByRole('button', { name: 'Expand Control' }).click();
  await expect(lane.locator('[data-hubble-lane-empty]')).toHaveCount(0);
  await expect(lane).toHaveCSS('border-bottom-right-radius', '0px');
  await lane.getByRole('button', { name: 'Collapse Control' }).click();
  await folded();
  await f.getByRole('button', { name: 'Collapse REMI', exact: true }).click();
  await expect(cell(f, 1, 'remiMaster')).toBeVisible();
  await expect(f.locator('th[data-camera-lane="remi"] [data-hubble-lane-empty]')).toHaveCount(0);
});
works('the REMI lane folds to a narrow one, and its headings stand over their circles at every text size', { full: true }, async (f, page) => {
  const lane = f.locator('th[data-camera-lane="remi"]'), width = async () => Math.round(await lane.evaluate(item => item.getBoundingClientRect().width));
  const off = () => f.locator('table[data-camera-device="__camera-setup__"]').evaluate(table => {
    const middle = (item: Element) => { const range = item.ownerDocument.createRange(); range.selectNodeContents(item); const box = (item.matches('[data-hubble-boolean]') ? item : range).getBoundingClientRect(); return box.left + box.width / 2; };
    return Math.max(...[...table.querySelectorAll('th[data-field-header^="remi"]')].flatMap(head => { const at = middle(head.querySelector('.cv-remi-name, .hc-remi-heading')!), cells = [...table.querySelectorAll('tbody td[data-column="' + (head as HTMLElement).dataset.fieldHeader + '"]')]; return cells.map(cell => Math.abs(middle(cell.querySelector('[data-hubble-boolean], .hc-route-none')!) - at)); }));
  });
  for (const larger of [0, 4]) {
    if (larger) { await f.locator('[data-action="view-menu"]').click(); for (let n = 0; n < larger; n++) await f.locator('.cv-view-menu').getByRole('button', { name: 'Increase text size' }).click(); await page.keyboard.press('Escape'); }
    await expect.poll(off).toBeLessThan(2);
    const open = await width(); await lane.getByRole('button', { name: 'Collapse REMI' }).click();
    await expect.poll(width).toBeLessThan(open * .7); await expect.poll(off).toBeLessThan(2); await expect(lane.locator('.cv-master-pick, [role="switch"]')).toHaveCount(0);
    await lane.getByRole('button', { name: 'Expand REMI' }).click(); await expect.poll(width).toBe(open); await expect(lane.locator('[role="switch"]')).toHaveCount(1);
    // Which controller is the Master is the Controller lane's, folded REMI or not.
    await expect(lane.locator('.cv-master-pick')).toHaveCount(0); await expect(f.locator('th[data-camera-lane="controller"] .cv-master-pick')).toHaveText('Master: Gateway 1');
  }
});
