import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';

// Work that isn't sent yet must not be lost or misdescribed (found by walking the page, Dec 12, 2026). Each test is one
// thing the owner could do by hand that either threw typed work away, doubled a camera, or said something that wasn't so.
// The preview's rig: Stage RIO (CY-RIO-1-10) with camera 1 Wide, Master RCP (CY-RCP-1-20), Downstream RCP (CY-RCP-1-30)
// and a spare RIO, CY-RIO-1-60, that isn't in the project. Real clicks and keys; what reaches the boxes is read back.
const ui = (page: Page) => page.frameLocator('iframe');
const RIO = 'CY-RIO-1-10', SPARE = 'CY-RIO-1-60', MASTER = 'CY-RCP-1-20';
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const setupRows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const deviceRow = (f: FrameLocator, id: string) => f.locator('[data-role="device-sheet"] tr[data-device-row="' + id + '"]');
const found = (f: FrameLocator) => f.locator('[data-role="device-sheet"] tr[data-device-found]');
const blankRows = (f: FrameLocator) => f.locator('tr[data-device-blank]');
const toast = (f: FrameLocator) => f.locator('[data-role="toast"]');
const dialog = (f: FrameLocator) => f.locator('[data-role="modal-layer"] [role="dialog"]');
const outside = (f: FrameLocator) => f.locator('[data-role="outside"]');
const panel = (f: FrameLocator) => f.locator('[data-role="pending-sends"]');
const notSent = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) [data-pending-sends-count]').first();
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>> }; actions: unknown[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await fleet(request)).find(device => device.config.Product.Serial === serial)!.config.Camera).map(camera => camera.Name).sort();
const writes = async (request: APIRequestContext) => (await fleet(request)).reduce((sum, device) => sum + device.actions.length, 0);

async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, spareRio: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  return f;
}
async function pick(f: FrameLocator, r: Locator, column: string, label: RegExp) {
  await cell(r, column).click({ position: { x: 6, y: 6 } });
  await r.locator('xpath=ancestor::table[1]').press('Enter');
  await f.getByRole('dialog').getByRole('option').filter({ hasText: label }).first().click();
}
async function type(r: Locator, field: string, text: string) {
  const box = r.locator('input[data-field="' + field + '"]');
  await box.fill(text);
  await box.press('Enter');
}
// A camera made with Cameras +, named, and given a Source, model and address as asked. Nothing is sent.
async function addCamera(f: FrameLocator, name: string, source: RegExp | null, model: RegExp | null = /Venice-IP/, ip = '') {
  const before = await setupRows(f).count();
  await f.getByRole('button', { name: 'Increase Cameras' }).click();
  await expect(setupRows(f)).toHaveCount(before + 1);
  const r = setupRows(f).nth(before);
  await type(r, 'name', name);
  if (source) await pick(f, r, 'source', source);
  if (model) await pick(f, r, 'model', model);
  if (ip) await type(r, 'ip', ip);
  return r;
}
async function openPanel(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) .hc-toolbar [data-action="toggle-pending-sends"]').click();
  await expect(panel(f)).toBeVisible();
}
async function sendAll(f: FrameLocator) { await openPanel(f); await panel(f).locator('[data-action="send-all-pending"]').click(); }
const refreshAll = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) [data-action="refresh-all"]').click();
async function undo(f: FrameLocator, page: Page) { await setup(f).locator('table[role="grid"]').first().focus(); await page.keyboard.press('Meta+z'); }
const autoSend = (f: FrameLocator) => f.getByRole('radio', { name: 'Auto send' }).first().click();
const chooseMaster = (f: FrameLocator, label: string) => f.getByRole('combobox', { name: 'Master RCP', exact: true }).selectOption({ label });

test('Cancel on a camera that was never sent keeps the camera and what was typed, with no Source', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f, 'Two', /Downstream RCP/, /Venice-IP/, '10.20.20.2');
  await openPanel(f);
  await expect(notSent(f)).toHaveText('1');
  await panel(f).locator('[data-pending-cancel-line="new"]').click();
  await expect(notSent(f)).toHaveText('0');
  await expect(setupRows(f)).toHaveCount(2);
  await expect(two.locator('input[data-field="name"]')).toHaveValue('Two');
  await expect(two.locator('input[data-field="ip"]')).toHaveValue('10.20.20.2');
  await expect(cell(two, 'model')).toContainText('Venice-IP');
  await expect(cell(two, 'source')).toContainText('Choose source');
  expect(await writes(request)).toBe(0);
});

test('Cancel all keeps cameras that were never sent, and takes back the edits to the ones that were', async ({ page, request }) => {
  const f = await open(page, request);
  await addCamera(f, 'Two', /Downstream RCP/);
  await addCamera(f, 'Three', /Stage RIO/);
  await type(setupRows(f).first(), 'name', 'Wide X');
  await openPanel(f);
  await expect(notSent(f)).toHaveText('3');
  await panel(f).locator('[data-action="cancel-all-pending"]').click();
  await expect(notSent(f)).toHaveText('0');
  await expect(setupRows(f)).toHaveCount(3);
  await expect(setupRows(f).nth(0).locator('input[data-field="name"]')).toHaveValue('Wide');
  await expect(setupRows(f).nth(1).locator('input[data-field="name"]')).toHaveValue('Two');
  await expect(setupRows(f).nth(2).locator('input[data-field="name"]')).toHaveValue('Three');
  await expect(cell(setupRows(f).nth(1), 'source')).toContainText('Choose source');
  await expect(cell(setupRows(f).nth(2), 'source')).toContainText('Choose source');
});

test('Cameras − on a camera that was never sent says so, and ⌘Z or Cameras + brings it back as it was', async ({ page, request }) => {
  const f = await open(page, request);
  await addCamera(f, 'Two', null, /Venice-IP/, '10.20.20.2');
  await f.getByRole('button', { name: 'Decrease Cameras' }).click();
  await expect(setupRows(f)).toHaveCount(1);
  await expect(toast(f)).toContainText('Camera 2 removed · ⌘Z puts it back');
  await undo(f, page);
  await expect(setupRows(f)).toHaveCount(2);
  await expect(setupRows(f).nth(1).locator('input[data-field="name"]')).toHaveValue('Two');
  await expect(setupRows(f).nth(1).locator('input[data-field="ip"]')).toHaveValue('10.20.20.2');
  // And the count box itself: down, then up again.
  await f.getByRole('button', { name: 'Decrease Cameras' }).click();
  await expect(setupRows(f)).toHaveCount(1);
  await f.getByRole('button', { name: 'Increase Cameras' }).click();
  await expect(setupRows(f)).toHaveCount(2);
  await expect(setupRows(f).nth(1).locator('input[data-field="name"]')).toHaveValue('Two');
  await expect(cell(setupRows(f).nth(1), 'model')).toContainText('Venice-IP');
});

test('Refresh all asks before it drops changes that aren’t sent, and Cancel keeps them', async ({ page, request }) => {
  const f = await open(page, request);
  const two = await addCamera(f, 'Two', /Downstream RCP/, /Venice-IP/, '10.20.20.2');
  await type(setupRows(f).first(), 'name', 'Wide X');
  await expect(notSent(f)).toHaveText('2');
  await refreshAll(f);
  await expect(dialog(f)).toContainText('Refresh all and drop 2 changes that aren’t sent?');
  await expect(dialog(f)).toContainText('Camera 2 was never sent: it keeps what you typed and loses its Source');
  await dialog(f).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(f)).toBeHidden();
  await expect(notSent(f)).toHaveText('2');
  await expect(setupRows(f).first().locator('input[data-field="name"]')).toHaveValue('Wide X');
  await expect(cell(two, 'source')).toContainText('Downstream RCP');
  // Going ahead reads the controllers again and starts from what they say.
  await refreshAll(f);
  await dialog(f).getByRole('button', { name: 'Refresh and drop them' }).click();
  await expect(setupRows(f).first().locator('input[data-field="name"]')).toHaveValue('Wide');
  await expect(notSent(f)).toHaveText('0');
  await expect(setupRows(f)).toHaveCount(2);
});

test('Refresh all with nothing waiting asks nothing', async ({ page, request }) => {
  const f = await open(page, request);
  await refreshAll(f);
  await expect(toast(f)).toContainText(/Settings refreshed|Found 1 controller/);
  await expect(dialog(f)).toBeHidden();
});

test('after a box takes an offline one’s place, Cancel on the old box’s delete doesn’t double the camera', async ({ page, request }) => {
  const f = await open(page, request);
  await f.locator('[data-tab="devices"]').click();
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await refreshAll(f);
  await expect(found(f).filter({ hasText: SPARE })).toHaveCount(1);
  await found(f).filter({ hasText: SPARE }).locator('select[data-use-as]').selectOption({ index: 1 });
  await f.locator('.hc-reassign-review').getByRole('button', { name: 'Use in place of Stage RIO' }).click();
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SPARE)).toEqual(['Wide']);
  await expect(panel(f)).toContainText('Deleted from Unassigned RIO 1');
  await expect(panel(f)).toContainText('It moved to Stage RIO. Cancel leaves this one on Unassigned RIO 1, outside the project.');
  await panel(f).locator('[data-pending-cancel-line="delete"]').click();
  await expect(notSent(f)).toHaveText('0');
  await f.locator('[data-tab="setup"]').click();
  await expect(setupRows(f)).toHaveCount(1);
  await expect(cell(setupRows(f).first(), 'source')).toContainText('Stage RIO');
  // The one still on the old box is listed apart, to move in or clear.
  await expect(outside(f).locator('tbody tr')).toHaveCount(1);
  await expect(outside(f).locator('tbody tr').first()).toContainText('Unassigned RIO 1');
});

test('in Auto send, the questions about moving a camera say it waits under Not sent, which is what happens', async ({ page, request }) => {
  const f = await open(page, request);
  await chooseMaster(f, 'Master RCP');
  await autoSend(f);
  await pick(f, setupRows(f).first(), 'sourceType', /^Master/);
  await expect(dialog(f)).toContainText('Take camera 1 off Stage RIO?');
  await expect(dialog(f)).not.toContainText('sent now');
  await expect(dialog(f)).toContainText('waits under Not sent until you press Send, also in Auto send');
  await dialog(f).getByRole('button', { name: 'Take it off the RIO' }).click();
  await expect(notSent(f)).toHaveText('1');
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
});

test('in Auto send, changing the Master RCP says the camera changes wait under Not sent', async ({ page, request }) => {
  const f = await open(page, request);
  await chooseMaster(f, 'Master RCP');
  await addCamera(f, 'Two', /^Master RCP/, /Venice-IP/, '10.20.20.2');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, MASTER)).toEqual(['Two']);
  await autoSend(f);
  await chooseMaster(f, 'Downstream RCP');
  await expect(dialog(f)).toContainText('Make Downstream RCP the Master RCP?');
  await expect(dialog(f)).not.toContainText('sent now');
  await expect(dialog(f)).toContainText('wait under Not sent until you press Send, also in Auto send');
});

test('with no Master RCP chosen, Source type Master says to pick one and asks nothing it would refuse', async ({ page, request }) => {
  const f = await open(page, request);
  await pick(f, setupRows(f).first(), 'sourceType', /^Master/);
  await expect(toast(f)).toContainText('Pick a Master RCP first');
  await expect(dialog(f)).toBeHidden();
});

test('Send all counts only what it can send, and a camera with no model says what it needs', async ({ page, request }) => {
  const f = await open(page, request);
  await addCamera(f, 'Two', /Downstream RCP/, null);
  await openPanel(f);
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toHaveText('Send all');
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeDisabled();
  await expect(panel(f)).toContainText('Choose its camera model first');
  await addCamera(f, 'Three', /Stage RIO/, /Venice-IP/, '10.20.20.3');
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toHaveText('Send all (1)');
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Three', 'Wide']);
  await expect(panel(f)).toContainText('Choose its camera model first');
});

test('moving in a camera whose number one of yours already has says so', async ({ page, request }) => {
  const f = await open(page, request);
  await request.post('/__simulate', { data: { addCamera: { device: 2, key: 'tele', row: { Number: '1', Name: 'Other', Model: 'Sony - Venice-IP', IP: '10.20.20.9', Port: '80', Enabled: '1' } } } });
  await refreshAll(f);
  await expect(outside(f).locator('tbody tr')).toHaveCount(1);
  await outside(f).getByRole('button', { name: 'Move 1 Other to my cameras' }).click();
  await expect(toast(f)).toContainText('1 Other is now one of your cameras · you now have two cameras numbered 1');
});

test('a camera Hubble didn’t set up that shares a number is called that, not the controller’s own', async ({ page, request }) => {
  const f = await open(page, request);
  await request.post('/__simulate', { data: { addCamera: { device: 0, key: 'tele', row: { Number: '1', Name: 'Other', Model: 'Sony - Venice-IP', IP: '10.20.20.9', Port: '80', Enabled: '1' } } } });
  await refreshAll(f);
  await expect(outside(f).locator('tbody tr')).toHaveCount(1);
  await f.locator('[data-action="toggle-number-conflicts"]:visible').first().click();
  const list = f.locator('[aria-label="Numbers used twice"]');
  await expect(list).toContainText('not set up by Hubble');
  await expect(list.locator('text=its own camera')).toHaveCount(1);
});

test('a device that isn’t here yet says when its name or LAN IP is one another device has', async ({ page, request }) => {
  const f = await open(page, request);
  await f.locator('[data-tab="devices"]').click();
  await refreshAll(f);
  await expect(deviceRow(f, MASTER).locator('input[data-device-cell="' + MASTER + ':lan1"]')).toHaveValue('10.20.101.201/16');
  await f.locator('[data-tab="setup"]').click();
  const two = await addCamera(f, 'Two', null, /Venice-IP/);
  await pick(f, two, 'sourceType', /^RIO/);
  await f.locator('[data-tab="devices"]').click();
  const blank = blankRows(f).first(), box = (field: string) => blank.locator('[data-device-cell$=":' + field + '"]');
  await box('name').fill('Stage RIO');
  await box('name').press('Enter');
  await expect(toast(f)).toContainText('Stage RIO is also the name of CY-RIO-1-10');
  await box('lan1').fill('10.20.101.201/16');
  await box('lan1').press('Enter');
  await expect(toast(f)).toContainText('10.20.101.201 is already set on Master RCP');
});

test('removing the device that is the Master RCP says the Master RCP is now not set', async ({ page, request }) => {
  const f = await open(page, request);
  await chooseMaster(f, 'Master RCP');
  await f.locator('[data-tab="devices"]').click();
  await deviceRow(f, MASTER).locator('[data-action="remove-device"]').click();
  await expect(toast(f)).toContainText('Master RCP removed from managed list · Master RCP is Not set until it is back or you choose another');
});
