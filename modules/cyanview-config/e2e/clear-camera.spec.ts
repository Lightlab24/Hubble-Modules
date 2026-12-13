import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { oneMoreCamera, pickChoice } from './guide-controls.js';
import { cameraRow } from './sheet-cells.js';

// Nov 21, 2026: "i can't just delete cameras, they have to be staged ... i need to be able to work on cameras
// when RCPs aren't connected". Every camera row has an eye, which clears it from the workspace only, and a bin,
// which clears it from its controller at once. Clear workspace clears every camera from the workspace.
const ui = (page: Page) => page.frameLocator('iframe');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const matrix = (f: FrameLocator) => f.locator('[data-controller="__all-cameras__"]');
const named = (scope: Locator, name: string) => cameraRow(scope, name);
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const eye = (r: Locator) => r.locator('[data-action="clear-workspace-row"]');
const bin = (r: Locator) => r.locator('[data-action="clear-rcp-row"]');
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
  await f.locator('[data-tab="assignment"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Matrix');
  await named(matrix(f), 'Wide').locator('[data-column="remi:' + MASTER + '"] [role="checkbox"]').click();
  await sendAll(f);
  await showSetup(f);
}

test('the eye clears a camera from the workspace with its controller off, sends nothing, and ⌘Z puts it back', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(named(setup(f), 'Jib')).toHaveCount(1);
  await expect(eye(named(setup(f), 'Jib'))).toHaveAttribute('data-hubble-tip', /Nothing on Master RCP changes/);
  await expect(bin(named(setup(f), 'Jib'))).toHaveAttribute('data-hubble-tip', 'Clear camera 7 from Master RCP. It is deleted there, with its REMI copies.');
  await request.post('/__simulate', { data: { power: { device: 1, on: false } } });
  const before = await written(request);
  await eye(named(setup(f), 'Jib')).click();
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  await expect(toast(f).filter({ hasText: 'Camera 7 cleared from the workspace. Nothing on Master RCP changed · ⌘Z puts it back' }).last()).toHaveText('Camera 7 cleared from the workspace. Nothing on Master RCP changed · ⌘Z puts it back');
  // Nothing is staged or sent.
  await showPending(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  expect(await written(request)).toEqual(before);
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await page.reload();
  await showSetup(f);
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  await expect(named(setup(f), 'Wide')).toHaveCount(1);

  // ⌘Z works from the sheet it was cleared on, while the page is open.
  await eye(named(setup(f), 'Wide')).click();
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

test('Clear workspace empties Camera Configuration at once, and Refresh all lists what the controllers still have apart', async ({ page, request }) => {
  const f = await open(page, request);
  await copyWideToMaster(f);
  const before = await written(request);
  const clear = f.locator('[data-action="clear-workspace"]');
  await expect(clear).toBeEnabled();
  await clear.click();
  await expect(setup(f).locator('tbody tr[data-id]')).toHaveCount(0);
  await expect(toast(f).filter({ hasText: '2 cameras cleared from the workspace. Nothing on the RCPs changed · ⌘Z puts them back' }).last()).toHaveText('2 cameras cleared from the workspace. Nothing on the RCPs changed · ⌘Z puts them back');
  await expect(clear).toBeDisabled();
  await expect(f.locator('[data-tab="setup"]')).toHaveAttribute('data-hubble-count', '0');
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
  await eye(named(setup(f), 'Jib')).click();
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

test('the bin clears a camera from its controller at once, copies first, in Manual send mode', async ({ page, request }) => {
  const f = await open(page, request);
  await copyWideToMaster(f);
  expect(names((await fleet(request))[1]!).sort()).toEqual(['Jib', 'Wide']);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Manual');
  await bin(named(setup(f), 'Wide')).click();
  const dialog = f.getByRole('dialog');
  await expect(dialog.locator('h3')).toHaveText('Clear camera 1 from Stage RIO?');
  await expect(dialog).toContainText('Its REMI copy on Master RCP comes off first.');
  await expect(dialog).toContainText('Nothing waits under Not sent.');
  await dialog.getByRole('button', { name: 'Clear from Stage RIO' }).click();
  await expect(named(setup(f), 'Wide')).toHaveCount(0);
  await expect(toast(f).filter({ hasText: 'Camera 1 cleared from Stage RIO' }).last()).toHaveText('Camera 1 cleared from Stage RIO');
  const devices = await fleet(request);
  expect(names(devices[0]!)).toEqual([]);
  expect(names(devices[1]!)).toEqual(['Jib']);
  await showPending(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  await expect(outside(f)).toBeHidden();
});

// Since 0.6.12 removing the RIO keeps its camera, with no Source, and a copy that leads back to no camera of the project's
// is listed under Not set up by Hubble, where Clear stages taking it off and Send does (asked Dec 4, 2026).
test('a REMI copy whose camera is no longer in the workspace is listed apart, and Clear then Send takes it off its controller', async ({ page, request }) => {
  const f = await open(page, request);
  await copyWideToMaster(f);
  await f.locator('[data-tab="devices"]').click();
  await f.getByRole('button', { name: 'Remove Stage RIO from this list' }).click();
  await showSetup(f);
  await expect(named(setup(f), 'Wide')).toHaveCount(1);
  await expect(cell(named(setup(f), 'Wide'), 'source')).toHaveText('Unassigned · was Stage RIO (1-10)');
  const copy = outsideRows(f).filter({ hasText: 'Copy on Master RCP' });
  await expect(copy).toHaveCount(1);
  await expect(copy.getByRole('button', { name: /^Move/ })).toBeDisabled();
  await copy.getByRole('button', { name: /^Clear/ }).click();
  await sendAll(f);
  await expect(outside(f)).toBeHidden();
  await expect.poll(async () => names((await fleet(request))[1]!)).toEqual(['Jib']);
  expect(names((await fleet(request))[0]!)).toEqual(['Wide']);
});

test('with its controller off the bin says so and clears nothing, and the eye still works', async ({ page, request }) => {
  const f = await open(page, request);
  await request.post('/__simulate', { data: { power: { device: 1, on: false } } });
  await expect.poll(async () => {
    await bin(named(setup(f), 'Jib')).click();
    const blocked = await f.locator('[data-role="clear-rcp-blocked"]').count();
    if (!blocked) await f.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    return blocked;
  }, { timeout: 25000, intervals: [1000] }).toBe(1);
  const dialog = f.getByRole('dialog');
  await expect(dialog.locator('[data-role="clear-rcp-blocked"]')).toHaveText('Master RCP reads Offline, so it can’t be cleared from there now. The eye clears it from the workspace without it.');
  await expect(dialog.getByRole('button', { name: 'Clear from Master RCP' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await eye(named(setup(f), 'Jib')).click();
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  expect(names((await fleet(request))[1]!)).toEqual(['Jib']);
});

// Nov 21, 2026: "i just added a RIO and the camera not configured by myself showed up in my workspace".
test('a controller added by hand brings what is on it in under Not set up by Hubble, not as your cameras', async ({ page, request }) => {
  const f = await open(page, request);
  // Jib is cleared from the workspace, so it isn't one of the project's cameras (removing Master RCP would keep it, and
  // adding the box back would bring it back as yours, device-swap.spec.ts).
  await eye(named(setup(f), 'Jib')).click();
  await expect(named(setup(f), 'Jib')).toHaveCount(0);
  // Master RCP, which has Jib on it, goes out of Devices and is added back by typing its address.
  await f.locator('[data-tab="devices"]').click();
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
test('the eye, the bin and Clear workspace show their hover text at once, and it moves nothing', async ({ page, request }) => {
  const f = await open(page, request);
  const jib = named(setup(f), 'Jib'), tip = f.locator('[data-hubble-tip-bubble]');
  await expect(eye(jib)).not.toHaveAttribute('title', /./);
  const before = await cell(jib, 'model').boundingBox();
  const started = Date.now();
  await eye(jib).hover();
  await expect(tip).toBeVisible({ timeout: 1000 });
  expect(Date.now() - started).toBeLessThan(800);
  await expect(tip).toContainText('Clear camera 7 from the workspace. Nothing on Master RCP changes');
  expect(await cell(jib, 'model').boundingBox()).toEqual(before);
  await bin(jib).hover();
  await expect(tip).toHaveText('Clear camera 7 from Master RCP. It is deleted there, with its REMI copies.');
  await f.locator('[data-action="clear-workspace"]').hover();
  await expect(tip).toContainText('Clear every camera from this workspace.');
  await f.locator('[data-tab="setup"]').hover();
  await expect(tip).toBeHidden();
});

// Where a row's frozen cells are drawn (#, Camera name, then the eye and the bin), the first cell after them, and what
// the page finds at the middle of the eye and the bin and at the left edge of that first cell.
async function frozenStrip(r: Locator) {
  return r.evaluate(tr => {
    const cells = [...(tr as HTMLTableRowElement).cells], frozen = cells.filter(td => td.classList.contains('hc-camera-frozen'));
    const next = cells.find(td => !td.classList.contains('hc-camera-frozen'))!, nextBox = next.getBoundingClientRect();
    const hit = (x: number, y: number) => document.elementFromPoint(x, y);
    const middle = (element: Element) => { const box = element.getBoundingClientRect(); return hit(box.left + box.width / 2, box.top + box.height / 2); };
    const eye = tr.querySelector('[data-action="clear-workspace-row"]')!, bin = tr.querySelector('[data-clear-row]:not([data-action="clear-workspace-row"])')!;
    return {
      frozen: frozen.map(td => { const box = td.getBoundingClientRect(); return { column: td.dataset.column ?? 'eye and bin', position: getComputedStyle(td).position, left: Math.round(box.left), right: Math.round(box.right) }; }),
      next: { column: next.dataset.column, left: Math.round(nextBox.left) },
      eyeHit: eye.contains(middle(eye)), binHit: bin.contains(middle(bin)),
      nextEdgeHit: next.contains(hit(nextBox.left + 4, nextBox.top + nextBox.height / 2)),
    };
  });
}

// Dec 11, 2026, on 0.8.2: "big issue with cyanview the trash icon is going over EVERYTHING else". A cell too narrow for
// Hubble's Not sent tag (# always, Camera name once narrower than 130 px) was given position: relative by the page's own
// narrow Not sent fill (gone since Hubble fits the tag to the cell), which took a frozen cell out of sticky: # and the name slid right by their own left and scrolled away with the sheet, and the eye
// and the bin were left over the camera's model, between a clipped model and the rest of it.
test('a camera whose changes are not sent keeps #, its name, the eye and the bin frozen side by side', async ({ page, request }) => {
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
  for (const column of ['number', 'name']) await expect(cell(added, column)).toHaveAttribute('data-hubble-cell-not-sent', /Not sent|Waiting/);

  const expectStrip = async (strip: Awaited<ReturnType<typeof frozenStrip>>) => {
    expect(strip.frozen.map(cell => [cell.column, cell.position])).toEqual([['row', 'sticky'], ['number', 'sticky'], ['name', 'sticky'], ['eye and bin', 'sticky']]);
    for (const [index, cell] of strip.frozen.entries()) if (index) expect(Math.abs(cell.left - strip.frozen[index - 1]!.right), cell.column + ' starts where the cell before it ends').toBeLessThanOrEqual(1);
    expect(strip.eyeHit && strip.binHit, 'nothing covers the eye or the bin').toBe(true);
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

  // The eye and the bin still answer: their hover text, the eye clears the camera, and ⌘Z puts it back as it was.
  await eye(added).hover();
  await expect(tip).toContainText('from the workspace');
  await eye(added).click();
  await expect(added).toHaveCount(0);
  await expect(toast(f).filter({ hasText: '⌘Z puts it back' }).last()).toBeVisible();
  await sheet.locator('table[role="grid"]').focus();
  await page.keyboard.press('Meta+z');
  await expect(added).toHaveCount(1);
  await expectStrip(await frozenStrip(added));
  // Jib, renamed and not sent, keeps its bin, which asks before it clears anything from Master RCP.
  const renamed = sheet.locator('tbody tr[data-id="' + await named(sheet, 'Jib').getAttribute('data-id') + '"]');
  await cell(renamed, 'name').dblclick();
  await page.keyboard.press('Meta+a');
  await page.keyboard.type('Jib wide');
  await page.keyboard.press('Enter');
  await expect(cell(renamed, 'name').locator('[data-field]')).toHaveText('Jib wide');
  await expect(cell(renamed, 'name')).toHaveAttribute('data-hubble-cell-not-sent', /Not sent|Waiting/);
  await expectStrip(await frozenStrip(renamed));
  await bin(renamed).click();
  const dialog = f.getByRole('dialog');
  await expect(dialog.locator('h3')).toHaveText('Clear camera 7 from Master RCP?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(renamed).toHaveCount(1);
});
