import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';
import { cellChoices } from './sheet-cells.js';

// Clearing an RCP or a Gateway of what an earlier job left: its LAN addresses, its WAN settings and its cameras, over
// its base address. Until 0.9.0 this was Prep mode (Setup mode, Nov 21, 2026), which cleared every one added while it
// was on. Now a box is cleared only from a review: Clear RCPs and Gateways… for the ones already here, and Add and
// clear… beside a found one. Nothing of it is saved.
const ui = (page: Page) => page.frameLocator('iframe');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const row = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
const column = (f: FrameLocator, id: string, name: string) => row(f, id).locator('[data-device-column="' + name + '"]');
const found = (f: FrameLocator, serial: string) => sheet(f).locator('tr[data-device-found]', { hasText: serial });
// Hubble's dialog around the review the page wrote. Its commands are Hubble's own buttons: Cancel (or Keep…), then Clear.
const review = (f: FrameLocator) => f.locator('[role="dialog"]:has(.hc-setup-review)');
const confirm = (f: FrameLocator) => review(f).locator('[data-hubble-dialog-actions] button').last();
const toasts = (f: FrameLocator) => f.locator('[data-hubble-toasts]');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', DOWNSTREAM = 'CY-RCP-1-30', TRUCK = 'CY-RCP-1-40', CART = 'CY-RCP-1-50';
type Device = { config: { Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> }; actions: Record<string, any>[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const addresses = (device: Device) => Object.values(device.config.IP).map(row => row.IP);

// Master RCP has three LAN addresses and a WAN inside 10.192, listed before its base address.
async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, extra: true, direct: true } });
  await request.post('/__simulate', { data: { editIp: { device: 1, rows: {
    wan: { DHCP: false, DNS1: '10.192.0.2', DNS2: '', Gateway: '10.192.0.1', IP: '10.192.77.5', Interface: 'LAN1', Locked: true, NoDelete: true, ReadOnly: false, Type: 'WAN', mask: '16' },
    second: { IP: '10.20.101.240', Interface: 'LAN1', Type: 'LAN', mask: '16', ReadOnly: false, NoDelete: false, Locked: true },
    third: { IP: '192.168.10.40', Interface: 'LAN1', Type: 'LAN', mask: '24', ReadOnly: false, NoDelete: false, Locked: true },
  } } } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-action="refresh-all"]').click();
  await expect(column(f, MASTER, 'wan')).toHaveText('10.192.77.5/16');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}

test('a WAN inside 10.192 is never taken for the base address, and is marked', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(column(f, MASTER, 'base')).toHaveText('10.192.1.20');
  await expect(column(f, MASTER, 'wan').locator('.hc-setup-inside')).toHaveAttribute('data-hubble-tip', /inside 10\.192/);
  // The first LAN address the controller lists, whichever it is, and never the WAN or the base.
  await expect(column(f, MASTER, 'lan1')).toHaveText(/^(10\.20\.101\.(201|240)\/16|192\.168\.10\.40\/24)$/);
  await expect(column(f, MASTER, 'connected')).toHaveText('Base');
});

test('there is no Prep mode: RCPs already here are cleared from a review, and nothing of it is saved', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(f.getByRole('switch', { name: 'Prep mode' })).toHaveCount(0);
  await expect(f.locator('[data-action="setup-mode"], [data-role="setup-band"]')).toHaveCount(0);

  await f.locator('[data-action="review-setup-clear"]').click();
  const dialog = review(f);
  await expect(dialog).toBeVisible();
  await expect(f.getByRole('dialog', { name: 'Clear RCPs and Gateways?' })).toBeVisible();
  await expect(dialog.locator('[data-setup-review]')).toHaveCount(4);
  // Unticking a part takes its line out of every box, and with nothing ticked there is nothing to confirm.
  await dialog.locator('[data-setup-choice="wan"]').uncheck();
  await expect(dialog).not.toContainText('WAN:');
  for (const choice of ['lans', 'cameras']) await dialog.locator('[data-setup-choice="' + choice + '"]').uncheck();
  await expect(confirm(f)).toBeDisabled();
  for (const choice of ['lans', 'wan', 'cameras']) await dialog.locator('[data-setup-choice="' + choice + '"]').check();
  const master = dialog.locator('.hc-setup-review-item').filter({ hasText: 'Master RCP' });
  // All three, in the order the sheet lists them.
  await expect(master).toContainText(/LAN: deletes (?=[^W]*10\.20\.101\.201\/16)(?=[^W]*10\.20\.101\.240\/16)(?=[^W]*192\.168\.10\.40\/24)/);
  await expect(master).toContainText('WAN: 10.192.77.5/16 (inside the factory network) → Static, no address');
  // Jib is the project's own camera, so it comes off Master RCP and waits to be sent again.
  await expect(master).toContainText('Cameras: deletes your Camera 7. Your Camera 7 stays in the project and waits under Not sent.');
  await expect(dialog).toContainText('RIOs aren’t cleared, so Stage RIO isn’t listed.');
  await expect(confirm(f)).toHaveText('Clear 4 RCPs');
  for (const id of [DOWNSTREAM, TRUCK, CART]) await dialog.locator('[data-setup-review="' + id + '"]').uncheck();
  await expect(confirm(f)).toHaveText('Clear 1 RCP');
  await confirm(f).click();

  await expect(column(f, MASTER, 'sync')).toHaveText('Cleared', { timeout: 15000 });
  const [rio, rcp, downstream] = await fleet(request);
  expect(addresses(rcp!).sort()).toEqual(['', '10.192.1.20']);
  expect(rcp!.config.IP.wan).toMatchObject({ DHCP: false, IP: '', Gateway: '', DNS1: '' });
  expect(Object.keys(rcp!.config.Camera)).toEqual([]);
  // Nothing else was touched.
  expect(addresses(rio!)).toContain('10.20.101.200');
  expect(addresses(downstream!)).toContain('10.20.101.202');
  await expect(column(f, MASTER, 'lan1')).toHaveText('');
  await expect(column(f, MASTER, 'wan')).toHaveText('Static');
  // Jib (camera 7) waits on Master RCP to be sent again, so the Cameras column still names it (0.5.3 + 0.5.4).
  // The Cameras cell is Hubble's multi-choice cell: it writes the names of the cameras the device carries.
  await expect(column(f, MASTER, 'cameras')).toHaveText('7 · Jib');
  await expect(toasts(f)).toContainText('Master RCP cleared · 1 camera deleted · Camera 7 waits under Not sent');
  const jib = (await (await request.post('/__rpc', { data: { commandId: 'read-plan', value: null } })).json()).result.plan.cameras.find((camera: { name: string }) => camera.name === 'Jib');
  expect(jib).toMatchObject({ device: MASTER, number: '7', isNew: true, pending: true });
  expect(jib.elementKey ?? null).toBeNull();
  await expect(column(f, MASTER, 'connected')).toHaveText('Base');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');

  // The workspace holds nothing of it.
  const saved = JSON.stringify((await (await request.post('/__rpc', { data: { commandId: 'read-plan', value: null } })).json()).result);
  expect(saved).toContain('CY-RCP-1-20');
  expect(saved.toLowerCase()).not.toContain('setupmode');
  expect(saved).not.toContain('setupChoices');
});

// Two RCPs are on Devices; the RIO and the other two RCPs are on the network, where a read finds them.
async function openWithFound(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, extra: true } });
  const rpc = rpcOf(request), saved = await rpc('read-plan'), keep = [MASTER, DOWNSTREAM];
  const plan = { ...saved.plan, devices: saved.plan.devices.filter((item: { id: string }) => keep.includes(item.id)), cameras: saved.plan.cameras.filter((item: { device: string }) => keep.includes(item.device)), lans: [] };
  expect((await rpc('save-plan', { revision: saved.revision, plan })).revision).toBeTruthy();
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-action="refresh-all"]').click();
  await expect(found(f, TRUCK)).toHaveCount(1, { timeout: 15000 });
  return f;
}

test('Add and clear… beside a found RCP adds it and clears it once confirmed; a RIO has only Add', async ({ page, request }) => {
  const f = await openWithFound(page, request);
  await expect(found(f, RIO)).toHaveCount(1, { timeout: 15000 });
  await expect(found(f, RIO).locator('[data-action="add-found-device"]')).toHaveCount(1);
  await expect(found(f, RIO).locator('[data-action="add-and-clear-device"]')).toHaveCount(0);
  await found(f, TRUCK).locator('[data-action="add-and-clear-device"]').click();
  const dialog = review(f);
  await expect(dialog).toBeVisible({ timeout: 15000 });
  await expect(f.getByRole('dialog', { name: /^Clear .+\?$/ })).toBeVisible();
  await expect(dialog).toContainText('is on Devices now');
  await expect(dialog.locator('[data-setup-review]')).toHaveCount(1);
  await expect(dialog.locator('.hc-setup-review-item')).toContainText('LAN: deletes 10.20.101.203/16');
  await expect(dialog.locator('[data-hubble-dialog-actions] button').first()).toHaveText('Keep it as it is');
  await expect(confirm(f)).toHaveText('Clear 1 RCP');
  // It is on Devices already, and nothing on it has changed yet.
  await expect(row(f, TRUCK)).toHaveCount(1);
  expect(addresses((await fleet(request))[3]!)).toContain('10.20.101.203');
  await confirm(f).click();
  await expect(column(f, TRUCK, 'sync')).toHaveText('Cleared', { timeout: 15000 });
  expect(addresses((await fleet(request))[3]!)).toEqual(['10.192.1.40']);
  await expect(column(f, TRUCK, 'connected')).toHaveText('Base');
  // The RCPs already in the list stay as they were.
  expect(addresses((await fleet(request))[2]!)).toContain('10.20.101.202');
});

test('Keep it as it is, or Escape, leaves the box added and untouched', async ({ page, request }) => {
  const f = await openWithFound(page, request);
  await found(f, TRUCK).locator('[data-action="add-and-clear-device"]').click();
  await expect(review(f)).toBeVisible({ timeout: 15000 });
  await review(f).getByRole('button', { name: 'Keep it as it is', exact: true }).click();
  await expect(review(f)).toBeHidden();
  await expect(row(f, TRUCK)).toHaveCount(1);
  await expect(column(f, TRUCK, 'sync')).toHaveText('In sync', { timeout: 15000 });
  expect(addresses((await fleet(request))[3]!)).toContain('10.20.101.203');

  await expect(found(f, CART)).toHaveCount(1, { timeout: 15000 });
  await found(f, CART).locator('[data-action="add-and-clear-device"]').click();
  await expect(review(f)).toBeVisible({ timeout: 15000 });
  await page.keyboard.press('Escape');
  await expect(review(f)).toBeHidden();
  await expect(row(f, CART)).toHaveCount(1);
  expect(addresses((await fleet(request))[4]!)).toContain('10.20.101.204');
  // The sheet takes adds again.
  await expect(sheet(f).locator('[data-device-add]')).toBeEnabled();
});

test('an RCP typed in is added as it is', async ({ page, request }) => {
  const f = await open(page, request);
  await row(f, CART).locator('[data-action="remove-device"]').click();
  const add = sheet(f).locator('[data-device-add]');
  await add.fill('10.192.1.50');
  await add.press('Enter');
  await expect(row(f, CART)).toHaveCount(1);
  await expect(column(f, CART, 'sync')).toHaveText('In sync');
  await expect(review(f)).toBeHidden();
  expect(addresses((await fleet(request))[4]!)).toContain('10.20.101.204');
});

test('an RCP whose base address doesn’t answer is not cleared, and says why', async ({ page, request }) => {
  const f = await open(page, request);
  await row(f, CART).locator('[data-action="remove-device"]').click();
  // Its own address isn't on it, so the clear can only go through its LAN address, which it would delete.
  await request.post('/__simulate', { data: { editIp: { device: 4, rows: { protected: { IP: '10.192.9.9', Interface: 'LAN1', Type: 'Local', mask: '16', ReadOnly: true, NoDelete: true } } } } });
  const add = sheet(f).locator('[data-device-add]');
  await add.fill('10.20.101.204');
  await add.press('Enter');
  await expect(row(f, CART)).toHaveCount(1, { timeout: 15000 });
  await f.locator('[data-action="review-setup-clear"]').click();
  for (const id of [MASTER, DOWNSTREAM, TRUCK]) await review(f).locator('[data-setup-review="' + id + '"]').uncheck();
  await confirm(f).click();
  await expect(column(f, CART, 'sync')).toHaveText('Not cleared', { timeout: 15000 });
  await expect(column(f, CART, 'sync').locator('[data-hubble-tip]')).toHaveAttribute('data-hubble-tip', /didn’t answer on its base address 10\.192\.1\.50/);
  expect(addresses((await fleet(request))[4]!)).toContain('10.20.101.204');
});

// Dec 3, 2026: a Gateway added in Prep mode kept every camera of an earlier job, because Prep mode cleared RCPs only.
// A Gateway is cleared the same way as an RCP, and the cameras of the project on it or waiting for it stay in the project.
const GATEWAY = 'CY-GWY-1-10';
const rpcOf = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
async function openGateway(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, gateway: true } });
  const rpc = rpcOf(request), { revision, plan } = await rpc('read-plan');
  plan.devices.find((device: { id: string }) => device.id === GATEWAY).name = 'Gateway 1';
  expect((await rpc('save-plan', { revision, plan })).revision).toBeTruthy();
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-action="refresh-all"]').click();
  await expect(column(f, GATEWAY, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}

test('a Gateway already here is cleared from the review, and your cameras on it wait to be sent again', async ({ page, request }) => {
  const f = await openGateway(page, request), rpc = rpcOf(request);
  // One camera put on the Gateway outside Hubble, beside Wide, which Hubble set up.
  await request.post('/__simulate', { data: { addCamera: { device: 0, key: 'old', row: { Number: '9', Name: 'Old 9', Model: 'Sony - Venice-IP', IP: '10.20.20.9', Port: '80', Enabled: '1' } } } });
  await f.locator('[data-action="refresh-all"]').click();
  await expect.poll(() => cellChoices(column(f, GATEWAY, 'cameras'))).toHaveLength(2);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // And one of yours that is only waiting to be sent to it.
  const { revision, plan } = await rpc('read-plan');
  const { elementKey, ...wide } = plan.cameras.find((camera: { name: string; device: string }) => camera.name === 'Wide' && camera.device === GATEWAY);
  plan.cameras.push({ ...wide, id: 'new-camera-planned', number: '5', name: 'Planned', ip: '10.20.20.5', isNew: true, pending: true, result: 'Pending', dirty: ['number', 'name', 'model', 'ip'], revision: 0 });
  expect((await rpc('save-plan', { revision, plan })).revision).toBeTruthy();
  await page.reload();
  await expect.poll(() => cellChoices(column(f, GATEWAY, 'cameras'))).toHaveLength(3);

  await f.locator('[data-action="review-setup-clear"]').click();
  const dialog = review(f);
  await expect(f.getByRole('dialog', { name: 'Clear RCPs and Gateways?' })).toBeVisible();
  const gateway = dialog.locator('.hc-setup-review-item').filter({ hasText: 'Gateway 1' });
  // With a Gateway listed, Delete its LAN addresses starts unticked. Ticked, it says what goes.
  const lans = dialog.locator('[data-setup-choice="lans"]');
  await expect(lans).not.toBeChecked();
  await expect(gateway).not.toContainText('LAN:');
  await lans.check();
  await expect(gateway).toContainText('LAN: deletes 10.20.101.200/16');
  await expect(gateway).toContainText('Cameras: deletes 1 not set up by Hubble and your Camera 1. Your Cameras 1 and 5 stay in the project and wait under Not sent.');
  for (const id of [MASTER, DOWNSTREAM]) await dialog.locator('[data-setup-review="' + id + '"]').uncheck();
  await expect(confirm(f)).toHaveText('Clear 1 Gateway');
  await confirm(f).click();

  await expect(column(f, GATEWAY, 'sync')).toHaveText('Cleared', { timeout: 15000 });
  await expect(toasts(f)).toContainText('Gateway 1 cleared · 2 cameras deleted · Cameras 1 and 5 wait under Not sent');
  const box = (await fleet(request))[0]!;
  expect(Object.keys(box.config.Camera)).toEqual([]);
  expect(addresses(box).filter(Boolean)).toEqual(['10.192.1.10']);
  // The RCPs left out of the review are as they were.
  expect(addresses((await fleet(request))[1]!)).toContain('10.20.101.201');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const kept = (await rpc('read-plan')).plan.cameras.filter((camera: { device: string }) => camera.device === GATEWAY);
  expect(kept.map((camera: { name: string }) => camera.name).sort()).toEqual(['Planned', 'Wide']);
  expect(kept.every((camera: { elementKey?: string; pending: boolean }) => !camera.elementKey && camera.pending)).toBe(true);
});

test('a Gateway cleared as the review opens keeps its LAN addresses (asked Dec 14, 2026)', async ({ page, request }) => {
  const f = await openGateway(page, request);
  await f.locator('[data-action="review-setup-clear"]').click();
  const dialog = review(f);
  await expect(dialog.locator('[data-setup-choice="lans"]')).not.toBeChecked();
  await expect(dialog.locator('[data-setup-choice="wan"]')).toBeChecked();
  await expect(dialog.locator('[data-setup-choice="cameras"]')).toBeChecked();
  for (const id of [MASTER, DOWNSTREAM]) await dialog.locator('[data-setup-review="' + id + '"]').uncheck();
  await confirm(f).click();
  await expect(column(f, GATEWAY, 'sync')).toHaveText('Cleared', { timeout: 15000 });
  const box = (await fleet(request))[0]!;
  expect(Object.keys(box.config.Camera)).toEqual([]);
  expect(addresses(box)).toContain('10.20.101.200');
  await expect(column(f, GATEWAY, 'lan1')).toHaveText('10.20.101.200/16');
});

test('a Gateway typed in is added as it is, with its cameras and addresses', async ({ page, request }) => {
  const f = await openGateway(page, request);
  await row(f, GATEWAY).locator('[data-action="remove-device"]').click();
  await expect(row(f, GATEWAY)).toHaveCount(0);
  const add = sheet(f).locator('[data-device-add]');
  await add.fill('10.20.101.200');
  await add.press('Enter');
  await expect(row(f, GATEWAY)).toHaveCount(1, { timeout: 15000 });
  await expect(column(f, GATEWAY, 'sync')).not.toHaveText('Cleared');
  const box = (await fleet(request))[0]!;
  expect(Object.keys(box.config.Camera).length).toBeGreaterThan(0);
  expect(addresses(box)).toContain('10.20.101.200');
  await expect(column(f, GATEWAY, 'base')).toHaveText('10.192.1.10');
});
