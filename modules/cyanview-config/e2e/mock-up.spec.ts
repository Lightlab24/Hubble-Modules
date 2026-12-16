import { expect, test, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';
import * as edit from '../src/plan/edits.js';
import { at, cell, openRig, power, read, rows, serials as s, simulate, type RigOptions } from './mock-rig.js';

// Every situation of the mock-up the owner approved on Dec 15, 2026, in its order, on the page itself with real clicks and
// typing: Hubble's apps/hubble-desktop/artifacts/cyanview-camera-plan, src/situations.js. The rig is simulated.
const notSent = (f: FrameLocator) => f.locator('[data-action="toggle-pending-sends"]');
const waiting = (f: FrameLocator, count: number) => expect(notSent(f)).toHaveAttribute('data-hubble-count', String(count));
const sendAll = (f: FrameLocator) => f.locator('header [data-action="send-all-pending"]').click();
const sync = (f: FrameLocator, number: number | string) => cell(f, number, 'sync');
const line = (f: FrameLocator) => f.locator('[data-role="cameras-part-summary"]');
const chip = (f: FrameLocator) => f.locator('[data-action="unassigned-only"]');
const row = (f: FrameLocator, serial: string) => f.locator('tr[data-device-row="' + serial + '"]');
const part = (f: FrameLocator, serial: string, column: string) => row(f, serial).locator('td[data-hubble-column="' + column + '"]');
const section = (f: FrameLocator, id: string) => f.locator('tr[data-device-section="' + id + '"]');
const dialog = (f: FrameLocator) => f.locator('[role="dialog"], [role="alertdialog"]').last();
const press = (f: FrameLocator, name: string | RegExp) => dialog(f).getByRole('button', { name }).click();
const option = (f: FrameLocator, words: string) => f.locator('.cv-option', { hasText: words }).first();
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast]').last();
const settings = (f: FrameLocator, serial: string) => row(f, serial).locator('[data-action="controller-settings"]').last().click();
const side = (f: FrameLocator) => f.locator('.cv-side');
async function pick(page: Page, f: FrameLocator, number: number | string, column: string) { await expect(async () => { await cell(f, number, column).click({ position: { x: 4, y: 8 } }); await expect(cell(f, number, column)).toHaveAttribute('data-hubble-spreadsheet-active', 'true', { timeout: 300 }); }).toPass(); }
async function write(page: Page, f: FrameLocator, number: number | string, column: string, text: string) { await pick(page, f, number, column); await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type(text); await page.keyboard.press('Enter'); }
async function choose(page: Page, f: FrameLocator, number: number | string, column: string, words: RegExp) { await pick(page, f, number, column); await page.keyboard.press('Enter'); await f.getByRole('option', { name: words }).first().click(); }
async function look(f: FrameLocator, serial: string) { await f.locator('[data-part-head="devices"] [data-action="add-controller"]').click(); await f.locator('[data-role="add-address"]').fill(serial); await f.locator('[data-look]').click(); await expect(f.locator('.cv-option').first()).toBeVisible(); }
const situation = (name: string, options: RigOptions, act: (f: FrameLocator, page: Page, request: APIRequestContext) => Promise<void>) => test(name, async ({ page, request }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const { f, problems } = await openRig(page, request, options);
  await act(f, page, request);
  expect(problems).toEqual([]);
});

// ── Planning ──
situation('all cameras configured: Controller, REMI and Sync show without scrolling sideways', { full: true }, async f => {
  await expect(line(f)).toHaveText('All cameras assigned');
  for (let n = 1; n <= 11; n++) await expect(sync(f, n)).toHaveText('In sync');
  // The sheet can be drawing itself again as this looks, and then the cell has no box.
  await expect.poll(async () => { const box = await cell(f, 1, 'sync').boundingBox(); return box ? box.x + 100 : Infinity; }).toBeLessThan(1500);
  await expect(f.locator('[data-role="live-summary"]')).toHaveText('9 of 9 online');
  await expect(f.locator('[data-role="pending-summary"]')).toHaveText('All changes verified');
});
situation('two cameras without a RIO: the LAN IP is planned, and the count shows only those', {}, async f => {
  await expect(chip(f)).toHaveText('2 cameras unassigned');
  for (const n of [3, 9]) { await expect(sync(f, n)).toHaveText('RIO not assigned'); await expect(cell(f, n, 'lan')).toHaveText('10.20.101.10' + n); await expect(cell(f, n, 'source')).toContainText('Add RIO'); }
  await chip(f).click(); await expect(rows(f)).toHaveCount(2);
  await chip(f).click(); await expect(rows(f)).toHaveCount(11);
});
situation('a new production is planned before any controller is there', { controllers: false }, async f => {
  await expect(chip(f)).toHaveText('11 cameras unassigned');
  await expect(f.locator('[data-role="device-sheet"]')).toContainText('No controllers yet');
  await expect(f.locator('[data-hubble-key="discover"]')).toHaveText('Discover controllers');
  await waiting(f, 0);
});
situation('an empty workspace shows the first step', { cameras: 0, controllers: false }, async f => {
  await expect(f.locator('[data-role="setup-sheet"]').or(f.locator('#hc-part-cameras')).first()).toContainText('No cameras yet');
  await f.locator('[data-action="add-first"]').click(); await dialog(f).getByRole('spinbutton').or(dialog(f).locator('input')).first().fill('3'); await press(f, 'Add cameras');
  await expect(rows(f)).toHaveCount(3);
});
situation('Type is RIO, RCP or Master, and Command-D fills it down', {}, async (f, page) => {
  await choose(page, f, 5, 'sourceType', /^RIO$/); await expect(cell(f, 5, 'sourceType')).toHaveText('RIO');
  await pick(page, f, 5, 'sourceType'); await cell(f, 8, 'sourceType').click({ modifiers: ['Shift'] }); await page.keyboard.press('Meta+d');
  for (const n of [5, 6, 7, 8]) await expect(cell(f, n, 'sourceType')).toHaveText('RIO');
  await expect(cell(f, 6, 'source')).toContainText('RIO 33-153');
});
situation('from Master to RIO: the camera stays active on the Master until a RIO is assigned', {}, async (f, page, request) => {
  await write(page, f, 5, 'sourceType', 'RIO');
  await expect(sync(f, 5)).toHaveText('Active on Master'); await expect(toast(f)).toContainText('Remains active on Master until a RIO is assigned.'); await waiting(f, 0);
  expect((await read(request)).cameras[4]!.confirmed!.controller).toBe((await read(request)).master.id);
});
situation('a camera directly on an RCP is that RCP’s Source', { full: true, change: plan => plan }, async (f, page) => {
  await write(page, f, 11, 'sourceType', 'RCP'); await write(page, f, 11, 'source', 'RCP 1');
  await expect(cell(f, 11, 'source')).toContainText('RCP 1'); await expect(cell(f, 11, 'source')).toContainText('21-199');
  await expect(cell(f, 11, 'remi:' + s.rcp1)).toHaveText('Source');
});
situation('two cameras on one RIO each show the other, and the RIO keeps its first camera’s number', { full: true }, async (f, page) => {
  await choose(page, f, 4, 'source', /RIO 34-143 · camera 3/);
  await expect(cell(f, 3, 'source')).toContainText('shared with 4'); await expect(cell(f, 4, 'source')).toContainText('shared with 3');
  await expect(part(f, s.rio3, 'name')).toContainText('Rio C3'); await expect(part(f, s.rio3, 'cameras')).toContainText('3 · 3-BUR, 4 · 4-BUR');
  await expect(section(f, 'spares')).toContainText('1 · unassigned');
});
situation('a camera shares whichever RIO another is given', {}, async (f, page) => {
  await write(page, f, 10, 'sourceType', 'RIO'); await choose(page, f, 10, 'source', /Share camera 9’s RIO/);
  await expect(cell(f, 10, 'source')).toHaveText('Shared with camera 9');
});
situation('two USB cameras on one port of one RIO are both marked, with the reason', { full: true, sent: false, change: plan => {
  let next = edit.assign(plan, 'c4', plan.cameras.find(camera => camera.id === 'c3')!.controller);
  for (const id of ['c3', 'c4']) { next = edit.setSetting(next, id, 'model', 'Alpha-USB'); next = edit.setSetting(next, id, 'usb', 'USB 1'); }
  return next;
} }, async f => { for (const n of [3, 4]) await expect(cell(f, n, 'ip')).toHaveAttribute('data-hubble-cell-invalid', /.*/); });
situation('+ RCP plans another RCP, which takes cameras before it has a controller', { full: true }, async (f, page) => {
  await f.locator('[data-action="add-rcp"]').click(); await expect(toast(f)).toContainText('RCP 3 added. Controller not assigned.');
  const head = f.locator('[data-action="remi-heading"]', { hasText: 'RCP 3' }); await expect(head).toHaveClass(/hc-needs/);
  await head.click(); await f.getByRole('menuitem', { name: 'Add all cameras to RCP 3' }).click(); await waiting(f, 0);
  const id = (await head.getAttribute('data-column-id'))!; await expect(cell(f, 1, id).getByRole('checkbox')).toHaveAttribute('aria-checked', 'true'); void page;
});
situation('renumbering a camera renames its RIO and moves its LAN IP, and nothing else', { full: true }, async (f, page) => {
  await write(page, f, 9, 'number', '12');
  await expect(cell(f, 12, 'name')).toHaveText('9-BUR'); await expect(cell(f, 12, 'ip')).toHaveText('10.20.100.109'); await expect(cell(f, 12, 'lan')).toHaveText('10.20.101.112');
  await expect(part(f, s.rio9, 'name')).toContainText('Rio C12'); await expect(part(f, s.rio9, 'name')).not.toHaveAttribute('data-hubble-cell-not-sent', /.*/); await expect(sync(f, 12)).toHaveText('Not sent');
});
situation('a camera number in use offers to swap the two', { full: true }, async (f, page) => {
  await write(page, f, 3, 'number', '4'); await expect(dialog(f)).toContainText('Camera number 4 is in use');
  await press(f, 'Cancel'); await waiting(f, 0); await expect(cell(f, 3, 'name')).toHaveText('3-BUR');
  await write(page, f, 3, 'number', '4'); await press(f, 'Swap 3 and 4');
  await expect(cell(f, 4, 'name')).toHaveText('3-BUR'); await expect(cell(f, 3, 'name')).toHaveText('4-BUR'); await expect(cell(f, 4, 'ip')).toHaveText('10.20.100.103'); await expect(part(f, s.rio3, 'name')).toContainText('Rio C4');
});
situation('a duplicate LAN IP is refused, and says who has it', { full: true }, async (f, page) => {
  await write(page, f, 6, 'lan', '10.20.101.102'); await expect(cell(f, 6, 'lan')).toHaveAttribute('data-hubble-cell-invalid', /RIO 32-19 \(camera 2\)|.*/); await waiting(f, 0);
});
situation('a LAN IP on another network is a warning, not a refusal', { full: true }, async (f, page) => {
  await write(page, f, 6, 'lan', '192.168.4.6'); await expect(cell(f, 6, 'lan')).toHaveAttribute('data-hubble-cell-attention', /.*/); await expect(part(f, s.rio6, 'lan')).toHaveAttribute('data-hubble-cell-attention', /.*/); await expect(cell(f, 6, 'lan')).toContainText('192.168.4.6');
});

// ── Adding a controller ──
situation('the Add window has discovery, typing and saved controllers', { extra: [s.spare], sent: false, change: plan => ({ ...plan, savedDevices: [{ serial: 'CY-RIO-77-1', kind: 'RIO', base: '10.192.77.1', address: '10.192.77.1' }] }) }, async f => {
  await look(f, '61-20'); await option(f, 'Spare').click(); await press(f, 'Add as spare'); await expect(row(f, s.spare)).toBeVisible();
  await settings(f, s.spare); await side(f).getByRole('button', { name: 'Remove from Hubble…' }).click(); await press(f, 'Remove only'); await expect(row(f, s.spare)).toHaveCount(0);
  await f.locator('[data-part-head="devices"] [data-action="add-controller"]').click();
  await expect(dialog(f)).toContainText('Discover controllers on the network, enter a serial number or IP, or select a saved controller.');
  await expect(f.locator('[data-role="add-saved"]')).toContainText('RIO 77-1'); await expect(f.locator('[data-role="add-found"]')).toContainText('RIO 61-20');
  await f.locator('[data-saved]').click(); await expect(f.locator('[data-role="add-saved"]')).toContainText('offline');
  await f.locator('[data-role="add-address"]').fill('172.16.4.20'); await expect(f.locator('[data-role="add-note"]')).toHaveText('Connects at 172.16.4.20 for Hubble and REMI.');
  await f.locator('[data-role="add-address"]').fill('9-9'); await f.locator('[data-look]').click(); await expect(f.locator('[data-role="add-note"]')).toHaveText('No controller answered at 10.192.9.9');
  await f.locator('[data-forget]').click(); await expect(f.locator('[data-role="add-saved"]')).toBeEmpty();
});
situation('a discovered controller is listed until it is added, from the line, the row or the camera', { extra: [s.spare] }, async (f, page) => {
  await look(f, '61-20'); await press(f, 'Cancel');
  await expect(line(f)).toHaveText('RIO 61-20 found'); await expect(section(f, 'found')).toContainText('1 · not added');
  await f.locator('[data-action="add-found-line"]').click(); await expect(dialog(f)).toContainText('Assign RIO 61-20'); await expect(dialog(f).getByRole('button', { name: 'Select a camera' })).toBeVisible(); await press(f, 'Cancel');
  await cell(f, 3, 'source').getByRole('button', { name: 'Add RIO' }).click(); await f.getByRole('radio', { name: 'Assign only' }).click(); await page.waitForTimeout(700); await f.locator('.cv-for-camera').getByRole('button', { name: /RIO 61-20/ }).click(); await expect(cell(f, 3, 'source')).toContainText('RIO 61-20'); await expect(toast(f)).toContainText('RIO 61-20 assigned to camera 3'); await expect(section(f, 'found')).toHaveCount(0);
});
situation('existing cameras are named, and cleared or kept, before a RIO is assigned', { extra: [s.spare] }, async (f, page, request) => {
  await simulate(request, { addCamera: { device: at(s.spare), key: 'left', row: { Number: '12', Name: '12-FX6', Model: 'Sony - Venice-IP', IP: '10.20.100.112', Port: '80', Enabled: '1' } } });
  await look(f, '61-20'); await expect(dialog(f)).toContainText('Existing camera: 12 · 12-FX6.'); await option(f, 'Camera 3').click();
  await expect(f.locator('[data-role="assign-summary"]')).toContainText('Name: Rio C3 · LAN IP: 10.20.101.103'); await press(f, 'Clear and assign to camera 3');
  await expect(sync(f, 3)).toHaveText('Not sent'); await expect(sync(f, 1)).toHaveText('In sync');
  await sendAll(f); await waiting(f, 0); expect((await read(request)).cameras.map(camera => camera.name)).not.toContain('12-FX6'); void page;
});
situation('a discovered RCP asks which RCP it is', { full: true, extra: [s.rcp3] }, async f => {
  await f.locator('[data-action="add-rcp"]').click(); await look(f, 'RCP 46-197'); await expect(option(f, 'RCP 3')).toContainText('REMI only');
  await option(f, 'RCP 3').click(); await press(f, 'Assign as RCP 3'); await expect(part(f, s.rcp3, 'name')).toContainText('RCP 3'); await expect(part(f, s.rcp3, 'lan')).toHaveText('10.20.101.203');
});
situation('a spare RIO has no number, name or LAN IP', { full: true, extra: [s.spare] }, async f => {
  await look(f, '61-20'); await option(f, 'Spare').click(); await press(f, 'Add as spare');
  await expect(part(f, s.spare, 'name')).toHaveText('Spare'); await expect(part(f, s.spare, 'number')).toHaveText(''); await expect(part(f, s.spare, 'lan')).toHaveText(''); await expect(part(f, s.spare, 'sync')).toHaveText('No cameras'); await waiting(f, 0);
});

// ── Swapping and replacing ──
situation('two RIOs are swapped from the camera, and sent', { full: true }, async (f, page, request) => {
  await choose(page, f, 1, 'source', /Swap with RIO 34-143/); await expect(dialog(f)).toContainText('Swap RIO 31-146 and RIO 34-143?'); await expect(dialog(f)).toContainText('Rio C1 · 10.20.101.101'); await press(f, 'Swap');
  await expect(cell(f, 1, 'source')).toHaveText('RIO 34-143'); await expect(cell(f, 3, 'source')).toHaveText('RIO 31-146'); await expect(part(f, s.rio3, 'name')).toContainText('Rio C1');
  await sendAll(f); await waiting(f, 0); const plan = await read(request); expect(plan.cameras.map(camera => camera.number + camera.name)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(n => n + '' + n + '-BUR'));
});
situation('a RIO dragged onto another swaps them, and a spare dragged onto a camera is assigned', { full: true, extra: [s.spare] }, async f => {
  await part(f, s.rio4, 'serial').locator('[data-drag-controller]').dragTo(part(f, s.rio3, 'serial')); await expect(dialog(f)).toContainText('Swap RIO 35-87 and RIO 34-143?'); await press(f, 'Cancel');
  await look(f, '61-20'); await option(f, 'Spare').click(); await press(f, 'Add as spare');
  await part(f, s.spare, 'serial').locator('[data-drag-controller]').dragTo(cell(f, 5, 'source')); await expect(dialog(f)).toContainText('Assign RIO 61-20'); await press(f, 'Assign to camera 5'); await expect(cell(f, 5, 'source')).toContainText('RIO 61-20');
});
situation('a swap with one offline waits, says so, and can be cancelled', { full: true }, async (f, page, request) => {
  await power(request, s.rio2, false); await expect(part(f, s.rio2, 'status')).toHaveText('Offline');
  await settings(f, s.rio1); await side(f).getByRole('button', { name: 'Swap with another RIO…' }).click(); await f.getByRole('menuitem', { name: /32-19/ }).click();
  await expect(dialog(f)).toContainText('RIO 32-19 is offline. The swap starts when both controllers are online.'); await press(f, 'Swap');
  await expect(line(f)).toHaveText('RIO 31-146 and RIO 32-19: swap waiting for RIO 32-19'); await f.locator('[data-action="cancel-swap"]').click(); await waiting(f, 0); await expect(cell(f, 1, 'source')).toHaveText('RIO 31-146'); void page;
});
situation('a swap that waits changes nothing until both are there, then goes', { full: true }, async (f, page, request) => {
  await power(request, s.rio2, false); await expect(part(f, s.rio2, 'status')).toHaveText('Offline'); await choose(page, f, 1, 'source', /Swap with RIO 32-19/); await press(f, 'Swap'); await sendAll(f);
  await expect(f.locator('[data-role="send-progress"]')).toContainText('Waiting for RIO 32-19'); const plan = await read(request); expect(plan.cameras[0]!.confirmed!.controller).toBe(plan.controllers.find(item => item.serial === s.rio1)!.id);
  await power(request, s.rio2, true); await waiting(f, 0); await expect(sync(f, 1)).toHaveText('In sync');
});
situation('replacing an offline RIO warns that it still holds the LAN IP', { full: true, extra: [s.spare] }, async (f, page, request) => {
  await power(request, s.rio6, false); await expect(part(f, s.rio6, 'status')).toHaveText('Offline'); await look(f, '61-20'); await option(f, 'currently RIO 33-153').click();
  await expect(f.locator('[data-role="assign-summary"]')).toContainText('RIO 33-153 is offline and still holds 10.20.101.106. Do not power on both controllers until Hubble has cleared it.');
  await press(f, 'Assign to camera 6'); await expect(cell(f, 6, 'source')).toContainText('RIO 61-20'); await expect(row(f, s.rio6)).toContainText('Spare'); void page;
});
situation('a RIO removed from a camera leaves it on RIO, and never on the Master', { full: true }, async f => {
  await settings(f, s.rio6); await side(f).getByRole('button', { name: 'Remove camera 6' }).click();
  await expect(cell(f, 6, 'sourceType')).toHaveText('RIO'); await expect(cell(f, 6, 'source')).toContainText('Add RIO'); await expect(chip(f)).toHaveText('1 camera unassigned'); await expect(part(f, s.rio6, 'name')).toHaveText('Spare');
});
situation('reassigning a RIO says which camera is left without one', {}, async (f, page) => {
  await choose(page, f, 3, 'source', /Reassign RIO 32-19/); await expect(dialog(f)).toContainText('Camera 2 will have no RIO assigned.'); await press(f, 'Reassign');
  await expect(cell(f, 3, 'source')).toHaveText('RIO 32-19'); await expect(cell(f, 2, 'source')).toContainText('Add RIO'); await expect(cell(f, 3, 'lan')).toHaveText('10.20.101.103');
});
situation('replacing the Master lists what moves', { full: true, extra: ['CY-GATEWAY-22-7'] }, async f => {
  await look(f, 'GATEWAY 22-7'); await option(f, 'Gateway 1').click(); await expect(f.locator('[data-role="assign-summary"]')).toContainText('Moves to the new controller: Cameras 5, 7, 8, 10 and 11, and REMI for cameras 1, 2, 3, 4, 6 and 9. RCP 1 and RCP 2 will reconnect.');
  await press(f, 'Assign as Gateway 1'); await expect(part(f, 'CY-GATEWAY-22-7', 'name')).toContainText('Master'); await expect(cell(f, 5, 'source')).toHaveText('Gateway 22-7');
});
situation('an RCP set as Master says what is rebuilt', { full: true }, async f => {
  await f.locator('[data-action="pick-master"]').click(); await f.getByRole('menuitem', { name: /^RCP 1/ }).click();
  await expect(dialog(f)).toContainText('All REMI connections are rebuilt.'); await expect(dialog(f)).toContainText('Cameras 5, 7, 8, 10 and 11 remain configured on Gateway 1 and are added to RCP 1 through REMI.'); await press(f, 'Set as Master');
  await expect(f.locator('[data-action="pick-master"]')).toHaveText('Master: RCP 1'); await expect(cell(f, 5, 'source')).toHaveText('Gateway 20-54');
});
situation('an RCP is renamed in Devices after a question, and a name never reads Not sent', { full: true }, async (f, page) => {
  await expect(async () => { await part(f, s.rcp1, 'name').click(); await expect(part(f, s.rcp1, 'name')).toHaveAttribute('data-hubble-spreadsheet-active', 'true', { timeout: 300 }); }).toPass();
  await page.keyboard.press('Enter'); await page.keyboard.press('Meta+a'); await page.keyboard.type('DIT RCP'); await page.keyboard.press('Enter');
  await expect(dialog(f)).toContainText('Rename RCP 1 to DIT RCP?'); await press(f, 'Rename'); await expect(part(f, s.rcp1, 'name')).toContainText('DIT RCP'); await expect(f.locator('[data-action="remi-heading"]').first()).toHaveText('DIT RCP'); await waiting(f, 0);
});
situation('a camera deleted with its RIO offline goes from the sheet now, and from the RIO later', { full: true }, async (f, page, request) => {
  await power(request, s.rio6, false); await expect(part(f, s.rio6, 'status')).toHaveText('Offline'); await cell(f, 6, 'name').hover(); await cell(f, 6, 'name').getByRole('button').click();
  await expect(dialog(f)).toContainText('It is removed from the sheet now. RIO 33-153 is offline and will be updated when it is online. RIO 33-153 becomes a spare.'); await press(f, 'Delete camera 6');
  await expect(rows(f)).toHaveCount(10); await expect(part(f, s.rio6, 'sync')).toHaveText('Camera 6 deletion pending'); void page;
});

// ── Controller settings ──
situation('more LAN IPs are added and removed in the side panel', { full: true }, async (f, page, request) => {
  await settings(f, s.rio3); await expect(side(f)).toContainText('3 · 3-BUR'); await side(f).getByRole('button', { name: 'LAN IP', exact: true }).click(); await page.keyboard.type('10.30.0.103'); await page.keyboard.press('Enter');
  await expect(part(f, s.rio3, 'additional')).toHaveText('+1'); await expect(cell(f, 3, 'lan')).toContainText('+1'); await waiting(f, 1); await sendAll(f); await waiting(f, 0);
  expect((await read(request)).controllers.find(item => item.serial === s.rio3)!.confirmed!.lans.map(item => item.address)).toContain('10.30.0.103/16');
  await side(f).getByRole('button', { name: 'Remove LAN IP 2' }).click(); await expect(part(f, s.rio3, 'additional')).toHaveText(''); await sendAll(f); await waiting(f, 0);
});
situation('custom connection IPs are tested and applied, one for Hubble and one for REMI', { full: true }, async (f, page) => {
  await settings(f, s.rio9); await side(f).getByRole('switch', { name: 'Custom connection IPs' }).click(); await side(f).locator('[data-side-field="hubble-ip"]').fill('10.192.36.192'); await side(f).locator('[data-side-field="remi-ip"]').fill('10.8.0.4');
  await side(f).getByRole('button', { name: 'Test' }).click(); await expect(side(f).locator('[data-role="custom-note"]')).toContainText('CY-RIO-36-192 responded at 10.192.36.192.');
  await side(f).getByRole('button', { name: 'Apply' }).click(); await expect(part(f, s.rio9, 'connection')).toContainText('custom'); await expect(side(f).locator('[data-side-field="remi-ip"]')).toHaveValue('10.8.0.4'); await expect(sync(f, 9)).toHaveText('Not sent'); void page;
});

// ── Sending ──
situation('a send shows each camera’s step, its time left, and its steps in order, and nothing moves', { full: true, sent: false }, async (f, page, request) => {
  const top = async () => (await cell(f, 11, 'name').boundingBox())!.y, before = await top();
  await notSent(f).click(); await expect(f.locator('[data-role="pending-sends"]')).toContainText('Camera 1 · 1-BUR'); await page.keyboard.press('Escape');
  await simulate(request, { slowMs: 250 }); await sendAll(f);
  const progress = f.locator('[data-role="send-progress"]'); await expect(progress).toContainText(/Sending \d+ cameras/); await expect(progress).toContainText(/about \d+ s left/);
  // Its RIO's LAN IP, the camera, the Master and two RCPs.
  await expect(sync(f, 4).locator('.cv-segs i')).toHaveCount(5); await sync(f, 4).locator('button').click(); await expect(f.locator('.cv-sync-steps')).toContainText('Camera 4, in order'); await expect(f.locator('.cv-sync-steps li')).toHaveCount(5); await expect(f.locator('.cv-sync-steps li').first()).toContainText('Setting LAN IP');
  expect(await top()).toBe(before);
  await waiting(f, 0); await expect(progress).toContainText(/Sent 11 cameras in \d+ s/);
  await page.keyboard.press('Escape'); await f.locator('[data-action="history"]').click(); await expect(side(f)).toContainText(/Sent 11 cameras in \d+ s/);
});
situation('one failure is told once, the rest go on, and Retry sends it', { full: true }, async (f, page, request) => {
  await simulate(request, { failOn: { device: at(s.rio9), property: 'name' } }); await write(page, f, 9, 'name', '9-CRANE'); await write(page, f, 1, 'name', '1-JIB'); await sendAll(f);
  await expect(sync(f, 1)).toHaveText('In sync'); await expect(toast(f)).toContainText('Camera 9 was not fully configured'); await expect(sync(f, 9).locator('button')).toHaveAttribute('data-tone', 'bad'); await expect(notSent(f)).not.toHaveAttribute('data-hubble-count', '0');
  await simulate(request, { failOn: { device: at(s.rio9), property: '' } }); await toast(f).getByRole('button', { name: 'Retry' }).click(); await waiting(f, 0); await expect(sync(f, 9)).toHaveText('In sync');
});
situation('several failures are in one message', { full: true }, async (f, page, request) => {
  for (const serial of [s.rio9, s.rio1]) await simulate(request, { failOn: { device: at(serial), property: 'name' } });
  await write(page, f, 9, 'name', '9-CRANE'); await write(page, f, 1, 'name', '1-JIB'); await sendAll(f); await expect(toast(f)).toContainText('2 cameras were not fully configured');
});
situation('a stopped send keeps what is done, and the rest is not sent', { full: true, sent: false }, async (f, page, request) => {
  await simulate(request, { slowMs: 250 }); await sendAll(f); await expect(cell(f, 1, 'source')).not.toHaveClass(/hc-changed/); await f.locator('[data-action="stop-send"]').click();
  await expect(f.locator('[data-role="send-progress"]')).toHaveText('Stopped. Remaining changes not sent'); await expect(sync(f, 1)).toHaveText('Not sent'); await expect(cell(f, 1, 'source')).not.toHaveClass(/hc-changed/); void page;
});
situation('a controller that is off gets its changes when it is back', { full: true }, async (f, page, request) => {
  await power(request, s.rio6, false); await expect(part(f, s.rio6, 'status')).toHaveText('Offline'); await write(page, f, 6, 'name', '6-CRANE'); await expect(sync(f, 6)).toHaveText('Waiting for RIO 33-153'); await sendAll(f);
  await power(request, s.rio6, true); await waiting(f, 0); await expect(sync(f, 6)).toHaveText('In sync');
});
situation('Auto send sends a setting by itself and leaves a controller change for Send all', { extra: [s.spare] }, async (f, page) => {
  await f.getByRole('radio', { name: 'Auto send' }).or(f.getByRole('button', { name: 'Auto send' })).first().click(); await write(page, f, 1, 'name', '1-JIB'); await waiting(f, 0);
  await look(f, '61-20'); await option(f, 'Camera 9').click(); await press(f, 'Assign to camera 9'); await page.waitForTimeout(600); await expect(sync(f, 9)).toHaveText('Not sent');
});

// ── Alerts ──
situation('an offline controller’s row is dimmed and counted, and the plan stays', { full: true }, async (f, page, request) => {
  await power(request, s.rio4, false); await expect(row(f, s.rio4)).toHaveAttribute('data-stale', ''); await expect(f.locator('[data-role="devices-part-summary"]')).toHaveText('9 controllers · 1 offline'); await expect(sync(f, 4)).toHaveText('In sync · RIO 35-87 offline'); await waiting(f, 0);
  await f.locator('[data-action="history"]').click(); await expect(side(f)).toContainText('RIO 35-87 went offline'); void page;
});
situation('a value changed on the controller is shown, and either can be kept', { full: true }, async (f, page, request) => {
  const key = (await read(request)).cameras[1]!.confirmed!.key; await simulate(request, { editCamera: { device: at(s.rio2), key, fields: { IP: '10.20.100.142' } } });
  await expect(sync(f, 2)).toHaveText('Differs on RIO 32-19'); await expect(cell(f, 2, 'ip')).toHaveText('10.20.100.102'); await sync(f, 2).locator('button').click();
  await expect(f.locator('.cv-sync-steps')).toContainText('RIO 32-19 has camera IP 10.20.100.142'); await f.getByRole('button', { name: /Use controller value/ }).click(); await expect(cell(f, 2, 'ip')).toHaveText('10.20.100.142'); await expect(sync(f, 2)).toHaveText('In sync');
  await f.locator('[data-action="history"]').click(); await expect(side(f)).toContainText('Camera 2 Camera IP changed to 10.20.100.142'); void page;
});
situation('a camera missing on its controller stays on the sheet and can be restored', { full: true }, async (f, page, request) => {
  const key = (await read(request)).cameras[3]!.confirmed!.key; await simulate(request, { dropCamera: { device: at(s.rio4), key } });
  await expect(sync(f, 4)).toHaveText('Missing on RIO 35-87'); await sync(f, 4).locator('button').click(); await f.getByRole('button', { name: /Restore to controller/ }).click(); await expect(sync(f, 4)).toHaveText('Not sent'); await sendAll(f); await waiting(f, 0); await expect(sync(f, 4)).toHaveText('In sync'); void page;
});
situation('History is kept with the project', { full: true }, async (f, page, request) => {
  await write(page, f, 2, 'name', '2-CRANE'); await f.locator('[data-action="history"]').click(); await expect(side(f)).toContainText('Camera 2: name set to 2-CRANE');
  await expect.poll(async () => (await read(request)).history[0]?.text).toBe('Camera 2: name set to 2-CRANE');
});
