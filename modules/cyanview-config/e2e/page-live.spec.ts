import { expect, test, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';
import { at, cell, frame, openRig, power, read, rows, rpc, serials as s, simulate, type RigOptions } from './mock-rig.js';
import * as edit from '../src/plan/edits.js';

// What happens on the page while something else is going on: a save that is slow or fails, a change on a controller, a
// second window, a worker that restarts and a camera that is recording. Simulated controllers.
const notSent = (f: FrameLocator) => f.locator('[data-action="toggle-pending-sends"]');
const waiting = (f: FrameLocator, count: number) => expect(notSent(f)).toHaveAttribute('data-hubble-count', String(count));
const sendAll = (f: FrameLocator) => f.locator('header [data-action="send-all-pending"]').click();
const dialog = (f: FrameLocator) => f.locator('[role="dialog"], [role="alertdialog"]').last();
async function pick(page: Page, f: FrameLocator, number: number | string, column: string) { await expect(async () => { await cell(f, number, column).click({ position: { x: 4, y: 8 } }); await expect(cell(f, number, column)).toHaveAttribute('data-hubble-spreadsheet-active', 'true', { timeout: 300 }); }).toPass(); }
async function write(page: Page, f: FrameLocator, number: number | string, column: string, text: string) { await pick(page, f, number, column); await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type(text); await page.keyboard.press('Enter'); }
const live = (name: string, options: RigOptions, act: (f: FrameLocator, page: Page, request: APIRequestContext) => Promise<void>) => test(name, async ({ page, request }) => {
  await page.setViewportSize({ width: 1600, height: 1060 });
  const { f, problems } = await openRig(page, request, options);
  await act(f, page, request);
  expect(problems).toEqual([]);
});

live('edits show at once while a save is held, and all of them are saved', { full: true }, async (f, page, request) => {
  await page.waitForTimeout(400); await simulate(request, { holdPlanWrites: true });
  await write(page, f, 1, 'name', '1-JIB'); await expect(cell(f, 1, 'name')).toContainText('1-JIB', { timeout: 300 });
  await f.locator('[data-control="camera-count"]').getByRole('button').last().click(); await expect(rows(f)).toHaveCount(12, { timeout: 300 }); await write(page, f, 12, 'name', 'Crane'); await expect(cell(f, 12, 'name')).toContainText('Crane', { timeout: 300 });
  await simulate(request, { releasePlanWrites: true }); await expect.poll(async () => (await read(request)).cameras.map(camera => camera.name)).toEqual(expect.arrayContaining(['1-JIB', 'Crane']));
});
live('a save that fails takes back that edit, says so, and the next one is kept', { full: true }, async (f, page, request) => {
  await page.waitForTimeout(400); await write(page, f, 2, 'name', '2-JIB'); await expect.poll(async () => (await read(request)).cameras[1]!.name).toBe('2-JIB');
  await simulate(request, { failPlanWrite: true }); await write(page, f, 1, 'name', '1-LOST'); await expect(f.locator('[data-hubble-toast]').last()).toContainText('could not be saved'); await expect(cell(f, 1, 'name')).toHaveText('1-BUR'); await expect(cell(f, 2, 'name')).toContainText('2-JIB');
  await write(page, f, 1, 'name', '1-KEPT'); await expect.poll(async () => (await read(request)).cameras[0]!.name).toBe('1-KEPT');
});
live('typing carries on through a change made on a controller', { full: true }, async (f, page, request) => {
  const key = (await read(request)).cameras[1]!.confirmed!.key; await pick(page, f, 3, 'name'); await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type('3-J');
  await simulate(request, { editCamera: { device: at(s.rio2), key, fields: { IP: '10.20.100.142' } } }); await expect(cell(f, 2, 'sync')).toHaveText('Differs on RIO 32-19'); await page.keyboard.type('IB'); await page.keyboard.press('Enter'); await expect(cell(f, 3, 'name')).toContainText('3-JIB');
});
live('the same cell typed in two windows keeps what was typed last, and other cells keep both', { full: true }, async (f, page, request) => {
  const second = await page.context().newPage(); await second.setViewportSize({ width: 1500, height: 900 }); await second.goto('/'); const g = frame(second); await expect(rows(g)).toHaveCount(11);
  await write(page, f, 1, 'name', 'First'); await expect(cell(g, 1, 'name')).toContainText('First'); await write(second, g, 1, 'name', 'Second'); await write(page, f, 2, 'ip', '10.20.100.52');
  await expect(cell(f, 1, 'name')).toContainText('Second'); await expect(cell(g, 2, 'ip')).toContainText('10.20.100.52'); await expect.poll(async () => { const plan = await read(request); return [plan.cameras[0]!.name, plan.cameras[1]!.settings.ip]; }).toEqual(['Second', '10.20.100.52']); await second.close();
});
live('after the worker restarts the page goes on, and sends', { full: true }, async (f, page, request) => {
  await request.post('/__restart', { data: {} }); await write(page, f, 1, 'name', '1-JIB'); await waiting(f, 1); await sendAll(f); await waiting(f, 0); await expect(cell(f, 1, 'sync')).toHaveText('In sync');
});
live('a recording camera is asked about before it is interrupted, and the others can go without it', { full: true }, async (f, page, request) => {
  const record = (on: boolean) => simulate(request, { mqtt: { topic: 'unit/a/camhead/status/volatile/recording', value: on ? '1' : '0' } });
  await record(true); const at_ = f.locator('#hc-setup td[data-column="control"]', { hasText: 'Recording' }).first(); await expect(at_).toBeVisible(); const number = Number((await at_.getAttribute('data-camera'))!.slice(1)), other = number === 4 ? 6 : 4;
  await write(page, f, number, 'name', 'REC'); await write(page, f, other, 'name', 'FREE'); await sendAll(f); await expect(dialog(f)).toContainText('Camera ' + number + ' is recording'); await dialog(f).getByRole('button', { name: 'Send other cameras' }).click();
  await expect(cell(f, other, 'sync')).toHaveText('In sync'); await expect(cell(f, number, 'sync')).toHaveText('Not sent'); await sendAll(f); await dialog(f).getByRole('button', { name: 'Cancel' }).click(); await expect(cell(f, number, 'sync')).toHaveText('Not sent');
  await sendAll(f); await dialog(f).getByRole('button', { name: 'Send anyway' }).click(); await waiting(f, 0); await record(false);
});
live('passwords are dots on the sheet, and the real one is there to type over', { full: true }, async (f, page) => {
  await f.getByRole('button', { name: 'Expand Camera', exact: true }).click(); await expect(cell(f, 1, 'password')).toHaveText('••••'); await waiting(f, 0);
  await pick(page, f, 1, 'password'); await page.keyboard.press('Enter'); await expect(f.locator('input:focus, textarea:focus, [contenteditable]:focus').first()).toHaveValue('test'); await page.keyboard.press('Escape'); await waiting(f, 0);
  await write(page, f, 1, 'password', 'other'); await expect(cell(f, 1, 'password')).toContainText('••••'); await waiting(f, 1);
});
live('rows keep their height and columns grow with the text', { full: true }, async (f, page) => {
  const width = async () => (await cell(f, 1, 'ip').boundingBox())!.width, before = await width(); await f.locator('[data-action="view-menu"]').click(); for (let press = 0; press < 4; press++) await f.locator('.cv-view-menu').getByRole('button', { name: 'Increase text size' }).click(); await page.keyboard.press('Escape');
  await expect.poll(width).toBeGreaterThan(before * 1.2); for (const [n, column] of [[1, 'ip'], [1, 'lan'], [1, 'source']] as const) expect(await cell(f, n, column).evaluate(item => item.scrollWidth <= item.clientWidth + 1), column).toBe(true);
  const heights = async () => [...new Set(await rows(f).evaluateAll(list => list.map(item => Math.round(item.getBoundingClientRect().height))))]; const tall = await heights(); expect(tall.length).toBe(1); await f.getByRole('button', { name: 'Expand Lens', exact: true }).click(); await expect.poll(heights).toEqual(tall);
});
live('a block pasted on several cameras is one change', { full: true }, async (f, page) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); await pick(page, f, 1, 'name'); await page.evaluate(() => navigator.clipboard.writeText('A\t\nB\t\nC\t').catch(() => {})); await page.keyboard.press('Meta+v');
  for (const [n, name] of [[1, 'A'], [2, 'B'], [3, 'C']] as const) await expect(cell(f, n, 'name')).toContainText(name); await page.keyboard.press('Meta+z'); for (const n of [1, 2, 3]) await expect(cell(f, n, 'name')).toHaveText(n + '-BUR');
});
test('a camera on a new RIO says its port before it is sent, shows its whole send as it goes, and ends In sync without reading Not sent', async ({ page, request }) => {
  const { f, problems } = await openRig(page, request, { full: true, extra: ['CY-RIO-32-20'] });
  const held = await rpc(request, 'read-plan'), { found } = await rpc(request, 'probe', { address: '10.192.32.20' });
  let plan = edit.addCamera(edit.addController(held.plan, found, { clear: true }), { id: 'c12', number: '12', name: '12-V2', settings: { model: 'Venice-IP', ip: '10.20.100.112', port: '', login: 'admin', password: 'test', lens: 'None' }, type: 'RIO' });
  plan = edit.assign(plan, 'c12', found.id);
  await rpc(request, 'save-plan', { revision: held.revision, plan, load: held.projectLoad });
  await f.locator('th[data-camera-lane="camera"]').getByRole('button', { name: /Expand/ }).click();
  await expect(f.locator('td[data-column="port"][data-camera="c12"]')).toHaveText('80');
  await simulate(request, { slowMs: 300 });
  await f.locator('body').evaluate(body => { const d = body.ownerDocument, seen: string[] = (d.defaultView as any).__seen = []; const look = () => { const cell = d.querySelector('[data-sync-id="c12"]'), now = cell?.querySelector('.cv-sync > span')?.textContent + '|' + cell?.querySelectorAll('.cv-segs i').length; if (seen.at(-1) !== now) seen.push(now); requestAnimationFrame(look); }; look(); });
  await f.locator('header [data-action="send-all-pending"]').click();
  await expect(f.locator('[data-role="send-progress"]')).toContainText('Sent 1 camera', { timeout: 25000 }); await expect(f.locator('[data-sync-id="c12"]')).toHaveText('In sync');
  const seen: string[] = await f.locator('body').evaluate(body => (body.ownerDocument.defaultView as any).__seen), begun = seen.findIndex(text => !text.startsWith('Not sent')), going = seen.slice(begun, -1);
  expect(going.filter(text => text.startsWith('Not sent'))).toEqual([]); expect(going.every(text => Number(text.split('|')[1]) >= 3)).toBe(true); expect(going.some(text => text.startsWith('Setting LAN IP'))).toBe(true); expect(going.some(text => /^Configuring/.test(text))).toBe(true);
  expect(seen.at(-1)).toBe('In sync|0'); expect(problems).toEqual([]);
});
live('Sync names what is wrong: a camera or lens that does not answer, an IP two cameras have, and one its RIO cannot reach', { full: true }, async (f, page, request) => {
  const plan = await read(request), say = (topic: string, value: string) => request.post('/__simulate', { data: { mqtt: { topic, value } } }), sync = (n: number) => f.locator('[data-sync-id="c' + n + '"]');
  const base = (n: number) => { const camera = plan.cameras.find(row => row.id === 'c' + n)!, root = plan.controllers.find(row => row.id === camera.confirmed!.controller)!.serial.toLowerCase(); return { root, camera: root + '/' + camera.confirmed!.key + '/camhead/status/' }; };
  await say(base(3).camera + 'persist/number', '3'); await say(base(3).camera + 'volatile/control', 'offline');
  await expect(sync(3)).toHaveText('Camera not answering'); await sync(3).locator('button').click();
  await expect(f.locator('.cv-sync-steps')).toContainText('RIO 34-143 has the settings, and camera 3 doesn’t answer it'); await expect(f.locator('.cv-sync-steps')).toContainText('IP 10.20.100.103, port 80'); await page.keyboard.press('Escape');
  await say(base(3).camera + 'volatile/control', 'online'); await expect(sync(3)).toHaveText('In sync');
  await write(page, f, 1, 'ip', '192.168.5.5'); await expect(sync(1)).toHaveText('Not on RIO 31-146’s network');
  await write(page, f, 2, 'ip', '10.20.100.106'); await expect(sync(2)).toHaveText('Same IP as camera 6'); await expect(sync(6)).toHaveText('Same IP as camera 2');
  await write(page, f, 2, 'ip', '10.20.100.102'); await expect(sync(2)).toHaveText('In sync'); await expect(sync(6)).toHaveText('In sync');
  const { root } = base(6); await say(root + '/' + root + '/system/status/volatile/OSVersion', 'CyanOS 26.11.1rc4'); await say(root + '/' + root + '/system/status/volatile/Uptime', '00:03:10');
  const row = f.locator('tr[data-device-row="' + s.rio6 + '"]'); await expect(row.locator('td[data-hubble-column="status"]')).toContainText('Restarted');
  await row.locator('[data-action="controller-settings"]').first().click(); await expect(f.locator('.cv-facts')).toContainText('26.11.1rc4'); await expect(f.locator('.cv-facts')).toContainText('3 min');
});
live('+ Add RIO in a camera’s cell discovers a RIO, gives it to that camera and sends it, and only asks about cameras left on it', { extra: ['CY-RIO-32-20', 'CY-RIO-61-20'] }, async (f, page, request) => {
  await simulate(request, { addCamera: { device: at('CY-RIO-32-20'), key: 'old4', row: { Number: '4', Name: 'Camera 4', Enabled: '1', Model: 'Sony - Burano', IP: '10.20.100.104', LensModel: '', LensParams: '', Interface: { device: 'SN', port: '*' } } } });
  const add = (n: number) => cell(f, n, 'source').getByRole('button', { name: 'Add RIO' }), list = f.locator('.cv-for-camera'), sync = (n: number) => f.locator('[data-sync-id="c' + n + '"]');
  await add(3).click(); await expect(list).toBeVisible(); await expect(f.getByText('Discover controllers on the network, enter')).toHaveCount(0);
  await expect(list.getByRole('radio', { name: 'Assign and send' })).toHaveAttribute('aria-checked', 'true');
  await list.getByPlaceholder(/Serial or IP/).fill('99-99'); await page.keyboard.press('Enter'); await expect(list).toContainText('No controller answered at 10.192.99.99');
  // One press, and it is on the RIO, the Master and the RCPs. Send all is never pressed.
  await list.getByRole('button', { name: 'Discover' }).click(); const found = list.getByRole('button', { name: /RIO 61-20/ });
  // A line that has only just come under the pointer takes no press, since a press sends.
  await found.evaluate(button => (button as HTMLElement).click()); await expect(list).toBeVisible(); await expect(cell(f, 3, 'source')).toContainText('Add RIO'); await page.waitForTimeout(700); await found.click();
  await expect(cell(f, 3, 'source')).toHaveText('RIO 61-20'); await expect(list).toHaveCount(0); await expect(sync(3)).toHaveText('In sync', { timeout: 20000 }); await waiting(f, 0);
  // The other choice waits for Send all.
  await add(9).click(); await list.getByRole('radio', { name: 'Assign only' }).click(); await list.getByPlaceholder(/Serial or IP/).fill('32-20'); await page.keyboard.press('Enter');
  await expect(dialog(f)).toContainText('Assign RIO 32-20 to camera 9?'); await expect(dialog(f)).toContainText('4 · Camera 4'); await dialog(f).getByRole('button', { name: 'Clear and assign' }).click();
  await expect(cell(f, 9, 'source')).toHaveText('RIO 32-20'); await page.waitForTimeout(500); await expect(sync(9)).toHaveText('Not sent'); expect((await read(request)).controllers.find(row => row.serial === 'CY-RIO-32-20')?.clearFirst).toBe(true);
});
live('a camera with something wrong in the sheet is given its RIO and not sent', { extra: ['CY-RIO-61-20'] }, async (f, page, request) => {
  await write(page, f, 3, 'ip', '10.20.100.101'); await cell(f, 3, 'source').getByRole('button', { name: 'Add RIO' }).click();
  await f.locator('.cv-for-camera').getByPlaceholder(/Serial or IP/).fill('61-20'); await page.keyboard.press('Enter');
  await expect(cell(f, 3, 'source')).toHaveText('RIO 61-20'); await expect(f.locator('[data-sync-id="c3"]')).toHaveText('Same IP as camera 1'); await page.waitForTimeout(500);
  expect((await read(request)).cameras.find(row => row.id === 'c3')?.confirmed ?? null).toBe(null);
});
live('every list to pick a controller from says whether each one is online', { extra: ['CY-RIO-32-20'] }, async (f, page, request) => {
  await power(request, s.rio2, false); await power(request, s.rcp2, false); await expect(f.locator('tr[data-device-row="' + s.rio2 + '"]')).toContainText('Offline');
  const list = f.locator('.cv-for-camera'), mark = (name: string, state: string) => list.locator('[data-for]', { hasText: name }).getByRole('img', { name: state });
  await cell(f, 3, 'source').getByRole('button', { name: 'Add RIO' }).click();
  await expect(mark('RIO 31-146', 'Online')).toBeVisible(); await expect(mark('RIO 32-19', 'Offline')).toBeVisible();
  await list.getByRole('button', { name: 'Discover' }).click(); await expect(mark('RIO 32-20', 'Online')).toBeVisible();
  // It follows while the list is open.
  await power(request, s.rio2, true); await expect(mark('RIO 32-19', 'Online')).toBeVisible({ timeout: 15000 }); await page.keyboard.press('Escape');
  await pick(page, f, 1, 'source'); await page.keyboard.press('Enter'); await expect(f.getByRole('option', { name: /^RIO 35-87 · camera 4 Online/ })).toBeVisible(); await page.keyboard.press('Escape');
  await f.locator('[data-action="pick-master"]').click(); await expect(f.getByRole('menuitem', { name: /^RCP 2/ })).toContainText('Offline'); await expect(f.getByRole('menuitem', { name: /^Gateway 1/ })).toContainText('current');
});
live('a found controller stands under its columns in Devices, and every lane header stays put as the sheets scroll', { full: true, extra: ['CY-RIO-32-20'] }, async (f, page) => {
  await page.setViewportSize({ width: 1150, height: 700 });
  await f.locator('[data-part-head="devices"] [data-action="add-controller"]').click(); await f.getByRole('button', { name: 'Discover', exact: true }).click(); await expect(f.locator('[data-role="add-found"] [data-add]').first()).toBeVisible(); await f.getByRole('button', { name: 'Done', exact: true }).last().click();
  const row = f.locator('tr[data-device-found]'); await expect(row).toContainText('CY-RIO-32-20');
  const off = (left: number) => f.locator('table[data-device-sheet]').evaluate((table, at) => {
    const scroller = table.closest('.hc-scroll')!; scroller.scrollLeft = at; const x = (item: Element) => item.getBoundingClientRect().left, found = [...table.querySelectorAll('tr[data-device-found] td')], own = [...table.querySelector('tr[data-device-row]')!.querySelectorAll('td')];
    return Math.max(...found.map((cell, index) => Math.abs(x(cell) - x(own[index]!))));
  }, left);
  for (const left of [0, 160, 0]) expect(await off(left)).toBeLessThan(1);
  const tops = await f.locator('table[data-camera-device="__camera-setup__"]').evaluate(async table => { table.closest('.hc-scroll')!.scrollTop = 90; await new Promise(resolve => setTimeout(resolve, 100)); return [...table.querySelectorAll('th[data-camera-lane]')].map(head => Math.round(head.getBoundingClientRect().top)); });
  expect(new Set(tops).size, tops.join(' ')).toBe(1);
});
live('a controller’s own web page is one press from its name on Cameras and from its address in Devices', { extra: ['CY-RIO-32-20'] }, async (f, page, request) => {
  const opened = async () => (await (await request.get('/__inspect')).json()).openedPages as string[], device = (serial: string, column: string) => f.locator('tr[data-device-row="' + serial + '"] td[data-hubble-column="' + column + '"]');
  await cell(f, 1, 'source').getByRole('button', { name: 'Open RIO 31-146 at 10.192.31.146 in Safari' }).click(); await expect.poll(opened).toEqual(['10.192.31.146']);
  // A cell with no controller has none, and a press on the link opens no list and changes nothing.
  await expect(cell(f, 3, 'source').locator('.hc-controller-open')).toHaveCount(0); await expect(f.getByRole('listbox')).toHaveCount(0); await waiting(f, 0);
  await device(s.rio2, 'connection').getByRole('button').click(); await expect.poll(opened).toEqual(['10.192.31.146', '10.192.32.19']);
  await device(s.rio2, 'lan').hover(); await device(s.rio2, 'lan').getByRole('button', { name: /^Open RIO 32-19 at 10.20.101.102/ }).click(); await expect.poll(opened).toEqual(['10.192.31.146', '10.192.32.19', '10.20.101.102']);
  // The RIO's LAN IP on Cameras opens its page at that address, and a press on it opens no editor and changes nothing.
  await cell(f, 1, 'lan').getByRole('button', { name: 'Open RIO 31-146 at 10.20.101.101 in Safari' }).click(); await expect.poll(opened).toEqual(['10.192.31.146', '10.192.32.19', '10.20.101.102', '10.20.101.101']);
  await expect(cell(f, 1, 'lan')).toHaveText('10.20.101.101'); await expect(f.locator('td[data-column="lan"] input')).toHaveCount(0); await waiting(f, 0);
});
live('each controller on Cameras and over its REMI column has a dot that says whether it is online, and it changes as it goes', {}, async (f, page, request) => {
  const dot = (number: number) => cell(f, number, 'source').locator('.cv-cell-dot'), heads = f.locator('th[data-field-header^="remi"] .cv-cell-dot');
  await expect(dot(1)).toHaveAttribute('data-tone', 'healthy'); await expect(dot(1)).toHaveAttribute('aria-label', 'Online');
  await expect(cell(f, 3, 'source').locator('.cv-cell-dot')).toHaveCount(0);
  await expect(heads.first()).toHaveAttribute('data-tone', 'healthy'); const count = await heads.count(); expect(count).toBeGreaterThan(0);
  await power(request, s.rio1, false);
  await expect(dot(1)).toHaveAttribute('data-tone', 'failure', { timeout: 15000 }); await expect(dot(1)).toHaveAttribute('aria-label', 'Offline');
  await power(request, s.rio1, true);
  await expect(dot(1)).toHaveAttribute('data-tone', 'healthy', { timeout: 15000 });
  const master = (await read(request)).master.id, head = f.locator('th[data-field-header="remiMaster"] .cv-cell-dot'), gateway = (await read(request)).controllers.find(row => row.id === master)!.serial;
  await expect(head).toHaveAttribute('data-tone', 'healthy'); await power(request, gateway, false); await expect(head).toHaveAttribute('data-tone', 'failure', { timeout: 15000 });
});
live('a RIO is cleared before it leaves Devices, so what takes its place can have its LAN IP', { extra: ['CY-RIO-32-20'] }, async (f, page, request) => {
  await f.locator('tr[data-device-row="' + s.rio1 + '"]').first().click({ button: 'right' }); await f.getByRole('menuitem', { name: 'Remove from Hubble…' }).click();
  await expect(dialog(f)).toContainText('RIO 31-146 has 1 · 1-BUR and 10.20.101.101'); await dialog(f).getByRole('button', { name: 'Clear and remove' }).click();
  await expect(f.locator('tr[data-device-row="' + s.rio1 + '"]')).toHaveCount(0, { timeout: 20000 });
  await cell(f, 1, 'source').getByRole('button', { name: 'Add RIO' }).click(); await f.locator('.cv-for-camera').getByPlaceholder(/Serial or IP/).fill('32-20'); await page.keyboard.press('Enter');
  await expect(f.locator('[data-sync-id="c1"]')).toHaveText('In sync', { timeout: 20000 }); await expect(cell(f, 1, 'source')).toHaveText('RIO 32-20'); await waiting(f, 0);
});
live('a RIO outside Devices with a LAN IP this project uses is said before anything is sent, and only the address comes off', { extra: ['CY-RIO-32-20'] }, async (f, page, request) => {
  await f.locator('tr[data-device-row="' + s.rio1 + '"]').first().click({ button: 'right' }); await f.getByRole('menuitem', { name: 'Remove from Hubble…' }).click(); await dialog(f).getByRole('button', { name: 'Remove only' }).click();
  await expect(f.locator('tr[data-device-row="' + s.rio1 + '"]')).toHaveCount(0);
  await cell(f, 1, 'source').getByRole('button', { name: 'Add RIO' }).click(); await f.locator('.cv-for-camera').getByRole('radio', { name: 'Assign only' }).click(); await f.locator('.cv-for-camera').getByPlaceholder(/Serial or IP/).fill('32-20'); await page.keyboard.press('Enter');
  const sync = f.locator('[data-sync-id="c1"]'), row = f.locator('tr[data-device-row]').filter({ hasText: '32-20' }).first(); await expect(sync).toHaveText('Same LAN IP as RIO 31-146', { timeout: 15000 }); await expect(row).toContainText('Same LAN IP as RIO 31-146');
  await expect(f.getByText('RIO 32-20 and RIO 31-146 have the same LAN IP')).toBeVisible();
  await sync.locator('button').click(); await expect(f.locator('.cv-sync-steps')).toContainText('RIO 31-146 isn’t in Devices, and has 1 · 1-BUR'); await f.locator('.cv-sync-steps').getByRole('button', { name: 'Remove 10.20.101.101 from RIO 31-146…' }).click();
  await dialog(f).getByRole('button', { name: 'Remove LAN IP only' }).click();
  await expect(sync).toHaveText('In sync', { timeout: 20000 }); await waiting(f, 0);
  const plan = await read(request), was = plan.controllers.find(item => item.serial === s.rio1); expect([was?.confirmed?.lans, was?.clearFirst]).toEqual([[], undefined]); expect(plan.controllers.find(item => item.serial === 'CY-RIO-32-20')?.confirmed?.lans.map(item => item.address)).toEqual(['10.20.101.101/16']);
  await expect(f.locator('tr[data-device-row="' + s.rio1 + '"]')).toContainText('1 existing camera');
});
live('a LAN IP given on a RIO itself that another one in Devices has is said on both, and comes off the one it isn’t set for', {}, async (f, page, request) => {
  await simulate(request, { giveLan: { device: at(s.rio2), ip: '10.20.101.101' } });
  const one = f.locator('[data-sync-id="c1"]'), two = f.locator('[data-sync-id="c2"]'); await expect(one).toHaveText('Same LAN IP as RIO 32-19', { timeout: 15000 }); await expect(two).toHaveText('Same LAN IP as RIO 31-146');
  await one.locator('button').click(); await f.locator('.cv-sync-steps').getByRole('button', { name: 'Remove 10.20.101.101 from RIO 32-19…' }).click(); await expect(dialog(f)).toContainText('Its cameras stay on it.'); await dialog(f).getByRole('button', { name: 'Remove LAN IP' }).click();
  await expect(one).toHaveText('In sync', { timeout: 20000 }); await expect(two).toHaveText('In sync'); await waiting(f, 0);
  const plan = await read(request), lans = (serial: string) => plan.controllers.find(item => item.serial === serial)?.confirmed?.lans.map(item => item.address); expect([lans(s.rio1), lans(s.rio2)]).toEqual([['10.20.101.101/16'], ['10.20.101.102/16']]);
});
live('a LAN IP left on a RIO outside Devices names it, and it can be cleared to go on', { extra: ['CY-RIO-32-20'] }, async (f, page, request) => {
  await f.locator('tr[data-device-row="' + s.rio1 + '"]').first().click({ button: 'right' }); await f.getByRole('menuitem', { name: 'Remove from Hubble…' }).click(); await dialog(f).getByRole('button', { name: 'Remove only' }).click();
  await expect(f.locator('tr[data-device-row="' + s.rio1 + '"]')).toHaveCount(0);
  await cell(f, 1, 'source').getByRole('button', { name: 'Add RIO' }).click(); await f.locator('.cv-for-camera').getByPlaceholder(/Serial or IP/).fill('32-20'); await page.keyboard.press('Enter');
  const sync = f.locator('[data-sync-id="c1"]'); await expect(sync).toHaveText('RIO 32-20 can’t have 10.20.101.101: RIO 31-146 has it', { timeout: 20000 });
  await sync.locator('button').click(); await expect(f.locator('.cv-sync-steps')).toContainText('RIO 31-146 isn’t in Devices'); await page.keyboard.press('Escape');
  await f.getByRole('button', { name: 'Remove it from RIO 31-146…' }).last().click(); await expect(dialog(f)).toContainText('It still has 1 · 1-BUR'); await dialog(f).getByRole('button', { name: 'Clear RIO 31-146' }).click();
  await expect(sync).toHaveText('In sync', { timeout: 20000 }); await expect(f.locator('tr[data-device-row="' + s.rio1 + '"] td[data-hubble-column="name"]')).toHaveText('Spare'); await waiting(f, 0);
  const plan = await read(request); expect(plan.controllers.find(row => row.serial === s.rio1)?.confirmed?.lans).toEqual([]); expect(plan.controllers.find(row => row.serial === 'CY-RIO-32-20')?.confirmed?.lans.map(row => row.address)).toEqual(['10.20.101.101/16']);
});
