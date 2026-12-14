import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { oneMoreCamera, pickChoice } from './guide-controls.js';
import { cameraRow } from './sheet-cells.js';

// Nov 21, 2026: "i can't just delete cameras, they have to be staged ... i need to be able to work on cameras
// when RCPs aren't connected". On Configuration every camera row has one bin. A camera never sent just goes. A camera
// on a device is asked about: Delete from Hubble only, which sends nothing (what the eye did), or Delete from the
// devices too, which deletes it there at once (what the old bin did). Clear workspace deletes every camera from Hubble.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const matrix = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const named = (scope: Locator, name: string) => cameraRow(scope, name);
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const bin = (r: Locator) => r.locator('[data-action="delete-camera-row"]');
// The bin's question about a camera that is on a device, and its two answers.
const deleteDialog = (f: FrameLocator, number: string) => f.getByRole('dialog', { name: new RegExp('^Delete camera ' + number + '\\b') });
const hubbleOnly = (dialog: Locator) => dialog.getByRole('radio', { name: /^Delete from Hubble only/ });
const devicesToo = (dialog: Locator) => dialog.getByRole('radio', { name: /^Delete from the devices too/ });
// Delete from Hubble only, the answer already chosen: the camera leaves Hubble and nothing is sent.
async function deleteFromHubble(f: FrameLocator, r: Locator, number: string) {
  await bin(r).click();
  const dialog = deleteDialog(f, number);
  await expect(hubbleOnly(dialog)).toBeChecked();
  await dialog.getByRole('button', { name: 'Delete from Hubble', exact: true }).click();
  await expect(dialog).toBeHidden();
}
const outside = (f: FrameLocator) => f.locator('[data-role="outside"]');
const outsideRows = (f: FrameLocator) => outside(f).locator('tbody tr');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
// Hubble's toasts stack, a failure card above the pill, so a message is found by its words.
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast-title]');
const MASTER = 'CY-RCP-1-20';
type Device = { config: { Camera: Record<string, Record<string, any>> }; actions: Record<string, any>[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const names = (device: Device) => Object.values(device.config.Camera).map(camera => camera.Name);
const written = async (request: APIRequestContext) => (await fleet(request)).map(device => device.actions.length);

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, direct: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await showSetup(f);
  return f;
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
async function showPending(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(panel(f)).toBeVisible();
}
async function sendAll(f: FrameLocator) {
  await showPending(f);
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
}
// Wide, on the RIO, gets a REMI copy on Master RCP.
async function copyWideToMaster(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'All cameras');
  await named(matrix(f), 'Wide').locator('[data-column="remi:' + MASTER + '"] [role="checkbox"]').click();
  await sendAll(f);
  await showSetup(f);
}

test('Delete from Hubble only deletes a camera from Hubble with its controller off, sends nothing, and ⌘Z puts it back', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(named(setup(f), 'Jib')).toHaveCount(1);
  // The row has one bin, and no eye or old bin beside it.
  await expect(bin(named(setup(f), 'Jib'))).toHaveAccessibleName('Delete camera 7');
  await expect(bin(named(setup(f), 'Jib'))).toHaveAttribute('data-hubble-tip', 'Delete camera 7. It asks whether to delete it from Master RCP too.');
  await expect(named(setup(f), 'Jib').locator('[data-action="clear-workspace-row"], [data-action="clear-rcp-row"]')).toHaveCount(0);
  await request.post('/__simulate', { data: { power: { device: 1, on: false } } });
  const before = await written(request);
  // The bin asks where, with Hubble only already chosen, and says nothing on Master RCP changes.
  await bin(named(setup(f), 'Jib')).click();
  const dialog = deleteDialog(f, '7');
  await expect(dialog.locator('h3')).toHaveText('Delete camera 7 · Jib?');
  await expect(hubbleOnly(dialog)).toBeChecked();
  await expect(dialog).toContainText('It stays on Master RCP, and is listed under Not set up by Hubble. Nothing is sent, and ⌘Z puts it back.');
  await dialog.getByRole('button', { name: 'Delete from Hubble', exact: true }).click();
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  await expect(toast(f).filter({ hasText: 'Camera 7 deleted from Hubble. Nothing on Master RCP changed · ⌘Z puts it back' }).last()).toHaveText('Camera 7 deleted from Hubble. Nothing on Master RCP changed · ⌘Z puts it back');
  // Nothing is staged or sent.
  await showPending(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  expect(await written(request)).toEqual(before);
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await page.reload();
  await showSetup(f);
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  await expect(named(setup(f), 'Wide')).toHaveCount(1);

  // ⌘Z works from the sheet it was deleted on, while the page is open.
  await deleteFromHubble(f, named(setup(f), 'Wide'), '1');
  await expect(named(setup(f), 'Wide')).toHaveCount(0);
  await expect(f.locator('[data-action="clear-workspace"]')).toBeDisabled();
  await setup(f).locator('table[role="grid"]').focus();
  await page.keyboard.press('Meta+z');
  await expect(named(setup(f), 'Wide')).toHaveCount(1);
  await page.keyboard.press('Meta+Shift+z');
  await expect(named(setup(f), 'Wide')).toHaveCount(0);
  await page.keyboard.press('Meta+z');
  await expect(named(setup(f), 'Wide')).toHaveCount(1);
  expect(await written(request)).toEqual(before);
});

test('Clear workspace empties Configuration’s cameras at once, and Refresh all lists what the controllers still have apart', async ({ page, request }) => {
  const f = await open(page, request);
  await copyWideToMaster(f);
  const before = await written(request);
  const clear = f.locator('[data-action="clear-workspace"]');
  await expect(clear).toBeEnabled();
  await clear.click();
  await expect(setup(f).locator('tbody tr[data-id]')).toHaveCount(0);
  await expect(toast(f).filter({ hasText: '2 cameras deleted from Hubble. Nothing on the devices changed · ⌘Z puts them back' }).last()).toHaveText('2 cameras deleted from Hubble. Nothing on the devices changed · ⌘Z puts them back');
  await expect(clear).toBeDisabled();
  await expect(f.locator('[data-role="cameras-part-name"]')).toHaveAttribute('data-hubble-count', '0');
  expect(await written(request)).toEqual(before);
  await expect(outside(f)).toBeHidden();

  // Read again, the cameras are listed under Not set up by Hubble, and Move brings one back.
  await f.locator('[data-action="refresh-all"]').click();
  await expect(outsideRows(f)).toHaveCount(2);
  await expect(outside(f).locator('[data-role="outside-summary"]')).toHaveText('2 cameras');
  await expect(setup(f).locator('tbody tr[data-id]')).toHaveCount(0);
  expect(await written(request)).toEqual(before);
  await outside(f).getByRole('button', { name: 'Move 7 Jib to my cameras' }).click();
  await expect(named(setup(f), 'Jib')).toHaveCount(1);
  await expect(outsideRows(f)).toHaveCount(1);
});

// The read that follows one of Hubble's own sends takes what it finds as Hubble's, so a cleared camera needs
// remembering, or it would come back as if it were never cleared.
test('a send to the controller a cleared camera is on does not take it back into the workspace', async ({ page, request }) => {
  const f = await open(page, request);
  await deleteFromHubble(f, named(setup(f), 'Jib'), '7');
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  // A reload keeps it remembered.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await copyWideToMaster(f);
  expect(names((await fleet(request))[1]!).sort()).toEqual(['Jib', 'Wide']);
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  await expect(outsideRows(f)).toHaveCount(1);
  await expect(outsideRows(f).first()).toContainText('Jib');
});

test('Delete from the devices too deletes a camera from its controller at once, with its copies, in Manual send mode', async ({ page, request }) => {
  const f = await open(page, request);
  await copyWideToMaster(f);
  expect(names((await fleet(request))[1]!).sort()).toEqual(['Jib', 'Wide']);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Manual');
  await bin(named(setup(f), 'Wide')).click();
  const dialog = deleteDialog(f, '1');
  await expect(dialog.locator('h3')).toHaveText('Delete camera 1 · Wide?');
  await expect(dialog).toContainText('It is on Stage RIO, with its REMI copy on Master RCP.');
  // The button says what it will do: Hubble only until the devices are chosen too.
  await expect(dialog.getByRole('button', { name: 'Delete from Hubble', exact: true })).toBeVisible();
  await devicesToo(dialog).check();
  await expect(dialog).toContainText('It is deleted from Stage RIO, with its REMI copy on Master RCP as soon as you press Delete. Nothing waits under Not sent');
  await dialog.getByRole('button', { name: 'Delete from the devices', exact: true }).click();
  await expect(named(setup(f), 'Wide')).toHaveCount(0);
  await expect(toast(f).filter({ hasText: 'Camera 1 cleared from Stage RIO' }).last()).toHaveText('Camera 1 cleared from Stage RIO');
  const devices = await fleet(request);
  expect(names(devices[0]!)).toEqual([]);
  expect(names(devices[1]!)).toEqual(['Jib']);
  await showPending(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  await expect(outside(f)).toBeHidden();
});

// Since 0.6.12 removing the RIO keeps its camera, with no Device, and a copy that leads back to no camera of the project's
// is listed under Not set up by Hubble, where Clear stages taking it off and Send does (asked Dec 4, 2026).
test('a REMI copy whose camera is no longer in the workspace is listed apart, and Clear then Send takes it off its controller', async ({ page, request }) => {
  const f = await open(page, request);
  await copyWideToMaster(f);
  await f.locator('[data-tab="setup"]').click();
  await f.getByRole('button', { name: 'Remove Stage RIO from this list' }).click();
  await showSetup(f);
  await expect(named(setup(f), 'Wide')).toHaveCount(1);
  await expect(cell(named(setup(f), 'Wide'), 'source')).toHaveText('Not set · was Stage RIO (1-10)');
  const copy = outsideRows(f).filter({ hasText: 'Copy on Master RCP' });
  await expect(copy).toHaveCount(1);
  await expect(copy.getByRole('button', { name: /^Move/ })).toBeDisabled();
  await copy.getByRole('button', { name: /^Clear/ }).click();
  await sendAll(f);
  await expect(outside(f)).toBeHidden();
  await expect.poll(async () => names((await fleet(request))[1]!)).toEqual(['Jib']);
  expect(names((await fleet(request))[0]!)).toEqual(['Wide']);
});

test('with its controller off the bin says so and deletes nothing there, and Delete from Hubble only still works', async ({ page, request }) => {
  const f = await open(page, request);
  await request.post('/__simulate', { data: { power: { device: 1, on: false } } });
  const dialog = deleteDialog(f, '7');
  // Asked again until the page has seen that Master RCP is off: then the devices can't be chosen.
  await expect.poll(async () => {
    await bin(named(setup(f), 'Jib')).click();
    await expect(dialog).toBeVisible();
    const blocked = await devicesToo(dialog).isDisabled();
    if (!blocked) await dialog.getByRole('button', { name: 'Cancel' }).click();
    return blocked;
  }, { timeout: 25000, intervals: [1000] }).toBe(true);
  await expect(dialog).toContainText('Master RCP reads Offline, so it can’t be deleted from there now.');
  await expect(devicesToo(dialog)).toBeDisabled();
  await expect(hubbleOnly(dialog)).toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(named(setup(f), 'Jib')).toHaveCount(1);
  expect(names((await fleet(request))[1]!)).toEqual(['Jib']);
  await deleteFromHubble(f, named(setup(f), 'Jib'), '7');
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  expect(names((await fleet(request))[1]!)).toEqual(['Jib']);
});

// Nov 21, 2026: "i just added a RIO and the camera not configured by myself showed up in my workspace".
test('a controller added by hand brings what is on it in under Not set up by Hubble, not as your cameras', async ({ page, request }) => {
  const f = await open(page, request);
  // Jib is deleted from Hubble only, so it isn't one of the project's cameras (removing Master RCP would keep it, and
  // adding the box back would bring it back as yours, device-swap.spec.ts).
  await deleteFromHubble(f, named(setup(f), 'Jib'), '7');
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  // Master RCP, which has Jib on it, goes out of Devices and is added back by typing its address.
  await f.locator('[data-tab="setup"]').click();
  await f.getByRole('button', { name: 'Remove Master RCP from this list' }).click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-row]')).toHaveCount(2);
  const before = await written(request);
  const add = f.locator('[data-role="device-sheet"] [data-device-add]');
  await add.fill('10.192.1.20');
  await add.press('Enter');
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-row]')).toHaveCount(3);
  await showSetup(f);
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  await expect(outsideRows(f)).toHaveCount(1);
  await expect(outsideRows(f).first()).toContainText('Jib');
  expect(await written(request)).toEqual(before);
  // Move makes it yours.
  await outside(f).getByRole('button', { name: 'Move 7 Jib to my cameras' }).click();
  await expect(named(setup(f), 'Jib')).toHaveCount(1);
});

// Nov 21, 2026: the browser's own hover text "takes way too long to show up for both trash and hide".
test('the bin and Clear workspace show their hover text at once, and it moves nothing', async ({ page, request }) => {
  const f = await open(page, request);
  const jib = named(setup(f), 'Jib'), tip = f.locator('[data-hubble-tip-bubble]');
  await expect(bin(jib)).not.toHaveAttribute('title', /./);
  const before = await cell(jib, 'model').boundingBox();
  const started = Date.now();
  await bin(jib).hover();
  await expect(tip).toBeVisible({ timeout: 1000 });
  expect(Date.now() - started).toBeLessThan(800);
  await expect(tip).toHaveText('Delete camera 7. It asks whether to delete it from Master RCP too.');
  expect(await cell(jib, 'model').boundingBox()).toEqual(before);
  await f.locator('[data-action="clear-workspace"]').hover();
  await expect(tip).toContainText('Clear every camera from this workspace.');
  await f.locator('[data-tab="setup"]').hover();
  await expect(tip).toBeHidden();
});

// Where a row's frozen cells are drawn (#, Camera name, then the bin), the first cell after them, and what
// the page finds at the middle of the bin and at the left edge of that first cell.
async function frozenStrip(r: Locator) {
  return r.evaluate(tr => {
    const cells = [...(tr as HTMLTableRowElement).cells], frozen = cells.filter(td => td.classList.contains('hc-camera-frozen'));
    const next = cells.find(td => !td.classList.contains('hc-camera-frozen'))!, nextBox = next.getBoundingClientRect();
    const hit = (x: number, y: number) => document.elementFromPoint(x, y);
    const middle = (element: Element) => { const box = element.getBoundingClientRect(); return hit(box.left + box.width / 2, box.top + box.height / 2); };
    const bin = tr.querySelector('[data-action="delete-camera-row"]')!;
    return {
      frozen: frozen.map(td => { const box = td.getBoundingClientRect(); return { column: td.dataset.column ?? 'bin', position: getComputedStyle(td).position, left: Math.round(box.left), right: Math.round(box.right) }; }),
      next: { column: next.dataset.column, left: Math.round(nextBox.left) },
      binHit: bin.contains(middle(bin)),
      nextEdgeHit: next.contains(hit(nextBox.left + 4, nextBox.top + nextBox.height / 2)),
    };
  });
}

// Dec 11, 2026, on 0.8.2: "big issue with cyanview the trash icon is going over EVERYTHING else". A cell too narrow for
// Hubble's Not sent tag (# always, Camera name once narrower than 130 px) was given position: relative by the page's own
// narrow Not sent fill (gone since Hubble fits the tag to the cell), which took a frozen cell out of sticky: # and the name slid right by their own left and scrolled away with the sheet, and the eye
// and the bin (one bin now) were left over the camera's model, between a clipped model and the rest of it.
test('a camera whose changes are not sent keeps #, its name and the bin frozen side by side', async ({ page, request }) => {
  const f = await open(page, request);
  const sheet = setup(f), tip = f.locator('[data-hubble-tip-bubble]');
  // Camera name narrowed with Hubble's handle, below the width the Not sent tag needs.
  const handle = await f.locator('.hubble-column-resize-handle[aria-label="Resize Camera name"]:visible').boundingBox();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2 - 46, handle!.y + handle!.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => sheet.locator('col[data-hubble-column="name"]').evaluate(col => parseFloat((col as HTMLElement).style.width))).toBeLessThan(130);
  // A new camera: every cell of it waits under Not sent, so # and its name carry Hubble's Not sent tag, fitted to them.
  const rows = sheet.locator('tbody tr[data-id]'), count = await rows.count();
  await oneMoreCamera(sheet);
  await expect(rows).toHaveCount(count + 1);
  const added = sheet.locator('tbody tr[data-id="' + await rows.nth(count).getAttribute('data-id') + '"]');
  for (const column of ['number', 'name']) await expect(cell(added, column)).toHaveAttribute('data-hubble-cell-not-sent', /Not sent|Pending/);

  const expectStrip = async (strip: Awaited<ReturnType<typeof frozenStrip>>) => {
    expect(strip.frozen.map(cell => [cell.column, cell.position])).toEqual([['row', 'sticky'], ['number', 'sticky'], ['name', 'sticky'], ['bin', 'sticky']]);
    for (const [index, cell] of strip.frozen.entries()) if (index) expect(Math.abs(cell.left - strip.frozen[index - 1]!.right), cell.column + ' starts where the cell before it ends').toBeLessThanOrEqual(1);
    expect(strip.binHit, 'nothing covers the bin').toBe(true);
  };
  const before = await frozenStrip(added);
  await expectStrip(before);
  // Nothing of the frozen cells reaches over the model, which takes its own clicks.
  expect(before.next.column).toBe('model');
  expect(before.next.left).toBeGreaterThanOrEqual(before.frozen.at(-1)!.right - 1);
  expect(before.nextEdgeHit, 'the left edge of Camera model is the model’s own').toBe(true);

  // Scrolled sideways, the frozen cells move together, by no more than the sheet's margin, and the rest passes under them.
  await sheet.locator('.hc-scroll').hover();
  await page.mouse.wheel(90, 0);
  await expect.poll(() => sheet.locator('.hc-scroll').evaluate(scroll => scroll.scrollLeft)).toBeGreaterThan(40);
  const scrolled = await frozenStrip(added), scrollLeft = await sheet.locator('.hc-scroll').evaluate(scroll => scroll.scrollLeft);
  await expectStrip(scrolled);
  const shift = before.frozen[0]!.left - scrolled.frozen[0]!.left;
  expect(shift).toBeLessThan(scrollLeft / 2);
  expect(scrolled.frozen.map(cell => [cell.column, cell.left + shift, cell.right + shift])).toEqual(before.frozen.map(cell => [cell.column, cell.left, cell.right]));

  // The bin still answers: its hover text, and a camera never sent just goes, with no question, and ⌘Z puts it back as it was.
  await bin(added).hover();
  await expect(tip).toContainText('Delete camera');
  await bin(added).click();
  await expect(f.getByRole('dialog')).toHaveCount(0);
  await expect(added).toHaveCount(0);
  await expect(toast(f).filter({ hasText: '⌘Z puts it back' }).last()).toBeVisible();
  await sheet.locator('table[role="grid"]').focus();
  await page.keyboard.press('Meta+z');
  await expect(added).toHaveCount(1);
  await expectStrip(await frozenStrip(added));
  // Jib, renamed and not sent, keeps its bin, which asks before it deletes anything from Hubble or from Master RCP.
  const renamed = sheet.locator('tbody tr[data-id="' + await named(sheet, 'Jib').getAttribute('data-id') + '"]');
  await cell(renamed, 'name').dblclick();
  await page.keyboard.press('Meta+a');
  await page.keyboard.type('Jib wide');
  await page.keyboard.press('Enter');
  await expect(cell(renamed, 'name').locator('[data-field]')).toHaveText('Jib wide');
  await expect(cell(renamed, 'name')).toHaveAttribute('data-hubble-cell-not-sent', /Not sent|Pending/);
  await expectStrip(await frozenStrip(renamed));
  await bin(renamed).click();
  const dialog = deleteDialog(f, '7');
  await expect(dialog.locator('h3')).toHaveText('Delete camera 7 · Jib wide?');
  await expect(dialog).toContainText('It is on Master RCP.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(renamed).toHaveCount(1);
});
