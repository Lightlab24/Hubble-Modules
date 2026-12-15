import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { retypeCell } from './sheet-cells.js';

// Nov 23, 2026: a LAN IP change left RCPs with two LAN1 addresses and the sheet listed one of them; a third
// address had no column at all; nothing could take an address off a device; and RCPs brought in while Setup mode (a mode until 0.9.0)
// was on kept their addresses. Every address is typed with real key presses, as it is on a shoot.
const ui = (page: Page) => page.frameLocator('iframe');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const rows = (f: FrameLocator) => sheet(f).locator('tr[data-device-row]');
const row = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
const column = (f: FrameLocator, id: string, name: string) => row(f, id).locator('[data-device-column="' + name + '"]');
// A cell of Hubble's sheet, which holds its value as text; Hubble's editor opens over it to type in.
const cell = (f: FrameLocator, id: string, field: string) => sheet(f).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
const text = async (cell: Locator) => (await cell.innerText()).trim();
// A group's fold: the page's own button, or the box in the lane header Hubble draws (0.8.0).
const group = (f: FrameLocator, name: string) => sheet(f).locator('thead [data-action="toggle-device-group"][data-group="' + name + '"], thead th[data-device-group-header="' + name + '"] button:is([aria-label^="Expand "], [aria-label^="Collapse "])');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
// Hubble's toasts stack, a failure card above the pill, so a message is found by its words.
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast-title]');
const head = (f: FrameLocator) => sheet(f).locator('thead').innerText();
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', DOWNSTREAM = 'CY-RCP-1-30', TRUCK = 'CY-RCP-1-40', CART = 'CY-RCP-1-50';
type Device = { config: { Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> }; actions: Record<string, any>[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const addresses = (device: Device) => Object.values(device.config.IP).map(item => item.IP).sort();
const made = (device: Device) => device.actions.filter(action => action.new || action.delete);
const rpc = async (request: APIRequestContext, commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const lan = (ip: string, mask = '16') => ({ IP: ip, Interface: 'LAN1', Type: 'LAN', mask, ReadOnly: false, NoDelete: false, Locked: true });
// A blank entry as a real RCP reported one on Nov 23, 2026: a WAN by type, with nothing on it.
const blank = { DHCP: false, DNS1: '', DNS2: '', Gateway: '', IP: '', Interface: '', Locked: false, NoDelete: false, ReadOnly: false, Type: 'WAN', mask: '' };
const realWan = { DHCP: false, DNS1: '', DNS2: '', Gateway: '', IP: '', Interface: 'LAN1', Locked: true, NoDelete: true, ReadOnly: false, Type: 'WAN', mask: '' };

// A RIO and four RCPs, each with one LAN address, read from the simulated controllers.
async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}, before?: () => Promise<void>) {
  await request.post('/__reset', { data: { sample: false, remi: true, extra: true, ...data } });
  await before?.();
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(rows(f).first()).toBeVisible();
  await f.locator('[data-action="refresh-all"]').click();
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveText('10.20.101.202/16');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}
async function showPending(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('#hc-setup [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(panel(f)).toBeVisible();
}
async function sendAll(f: FrameLocator) {
  await showPending(f);
  await panel(f).locator('[data-action="send-all-pending"]').click();
}
// Real keys: the cell is clicked (the grid selects it), typing replaces what it holds in Hubble's editor, and Enter
// commits it. Emptying one opens the editor on what it holds (F2), takes it all out and commits.
async function typeOver(cell: Locator, words: string) {
  await cell.click();
  await cell.page().keyboard.type(words);
  await cell.page().keyboard.press('Enter');
}
const empty = (f: FrameLocator, cell: Locator) => retypeCell(f, cell, '');

test('typing over a LAN IP changes that address on the device, which never holds two', async ({ page, request }) => {
  const f = await open(page, request);
  await typeOver(cell(f, DOWNSTREAM, 'lan1'), '10.20.101.222');
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveText('10.20.101.222/16');
  await expect(column(f, DOWNSTREAM, 'lan1')).toHaveClass(/hc-changed/);
  await showPending(f);
  await expect(panel(f).locator('[data-pending-lan-line]')).toContainText('10.20.101.202/16 → 10.20.101.222/16');
  expect((await fleet(request))[2]!.actions).toHaveLength(0);

  await sendAll(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  const downstream = (await fleet(request))[2]!;
  expect(addresses(downstream)).toEqual(['10.192.1.30', '10.20.101.222']);
  expect(downstream.config.IP.old.IP, 'the element the device already had').toBe('10.20.101.222');
  expect(made(downstream), 'nothing was made and nothing deleted').toEqual([]);
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveText('10.20.101.222/16');
  await expect(column(f, DOWNSTREAM, 'lan1')).not.toHaveClass(/hc-changed/);
  // A read afterwards agrees, and there is no second address.
  await f.locator('[data-action="refresh-all"]').click();
  await expect(toast(f).filter({ hasText: 'Settings refreshed' }).last()).toContainText('Settings refreshed');
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveText('10.20.101.222/16');
  await expect(cell(f, DOWNSTREAM, 'lan2')).toHaveText('');
});

// Owner decision 61: a change waiting for a device that is offline says Pending, in the device's Sync column as in Hubble's
// tag on the changed cell, and the tag's tip still names the device. The result Pending reads Not sent, so a wrong mapping
// would still show a plausible tag: the word is read, not only that there is a tag.
test('a LAN IP change waiting for an RCP that is switched off says Pending in Sync, as Hubble’s tag on its cell does', async ({ page, request }) => {
  const f = await open(page, request);
  await typeOver(cell(f, DOWNSTREAM, 'lan1'), '10.20.101.222');
  await expect(column(f, DOWNSTREAM, 'sync')).toHaveText('Not sent');
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveAttribute('data-hubble-cell-not-sent', 'Not sent');

  await request.post('/__simulate', { data: { power: { device: 2, on: false } } });
  await expect(column(f, DOWNSTREAM, 'sync')).toHaveText('Pending', { timeout: 15000 });
  await expect(column(f, DOWNSTREAM, 'sync').locator('[data-hubble-tag]')).toHaveAttribute('data-hubble-tip', /^Not sent\. Waiting for \S/);
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveAttribute('data-hubble-cell-not-sent', 'Pending');

  // Back on, it is Not sent again, and nothing went to the RCP without Send.
  await request.post('/__simulate', { data: { power: { device: 2, on: true } } });
  await expect(column(f, DOWNSTREAM, 'sync')).toHaveText('Not sent', { timeout: 15000 });
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveAttribute('data-hubble-cell-not-sent', 'Not sent');
  expect((await fleet(request))[2]!.actions).toHaveLength(0);
});

test('an address another controller has is refused before anything is written', async ({ page, request }) => {
  const f = await open(page, request);
  // Master RCP has 10.20.101.201. This is what left two addresses behind before.
  await typeOver(cell(f, DOWNSTREAM, 'lan1'), '10.20.101.201');
  // The address is kept; its cell says whose it is in the warning colour, with no toast (Dec 14, 2026).
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveAttribute('data-hubble-cell-attention', 'true');
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveAttribute('title', '10.20.101.201 is already set on Master RCP');
  await expect(toast(f).filter({ hasText: '10.20.101.201 is already set on Master RCP' })).toHaveCount(0);
  await sendAll(f);
  await expect(toast(f).filter({ hasText: '10.20.101.201 is already CY-RCP-1-20’s address, so nothing was changed' }).last()).toContainText('10.20.101.201 is already CY-RCP-1-20’s address, so nothing was changed');
  const [, master, downstream] = await fleet(request);
  expect(addresses(downstream!)).toEqual(['10.192.1.30', '10.20.101.202']);
  expect(downstream!.actions).toEqual([]);
  expect(master!.actions).toEqual([]);
  await expect(panel(f).locator('[data-pending-lan-line]')).toContainText('Could not be confirmed');
  // The change is still there to correct, and a free address goes through.
  await typeOver(cell(f, DOWNSTREAM, 'lan1'), '10.20.101.223');
  await sendAll(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  expect(addresses((await fleet(request))[2]!)).toEqual(['10.192.1.30', '10.20.101.223']);
});

test('every LAN address a device has is listed, with a column to spare', async ({ page, request }) => {
  const f = await open(page, request, {}, async () => {
    await request.post('/__simulate', { data: { editIp: { device: 1, rows: { second: lan('10.20.101.240'), third: lan('192.168.10.40', '24') } } } });
  });
  // Each address has a lane of its own, and the addresses sit where the others do.
  // Both read at once: the sheet is drawn again each time the worker's state changes, and a cell read on one side of a
  // redraw and the other on the far side is gone (Nov 26, 2026).
  const lefts = await sheet(f).evaluate((element, ids) => ids.map(id => element.querySelector('td[data-hubble-row="' + id + '"][data-hubble-column="lan1"]')!.getBoundingClientRect().x), [MASTER, DOWNSTREAM]);
  expect(lefts[0]).toBe(lefts[1]);

  await expect(sheet(f).locator('thead th[data-device-group-header^="lan"]')).toHaveCount(4);
  for (const label of ['LAN IP 2', 'LAN IP 3', 'LAN IP 4']) expect(await head(f)).toContain(label);
  expect(await head(f)).not.toContain('LAN IP 5');
  const listed = async (id: string) => (await Promise.all(['lan1', 'lan2', 'lan3', 'lan4'].map(field => text(cell(f, id, field))))).filter(Boolean).sort();
  expect(await listed(MASTER)).toEqual(['10.20.101.201/16', '10.20.101.240/16', '192.168.10.40/24']);
  expect(await listed(DOWNSTREAM)).toEqual(['10.20.101.202/16']);

  // The spare column adds another address to any device, as its next one.
  await typeOver(cell(f, DOWNSTREAM, 'lan4'), '10.20.101.232');
  await expect(cell(f, DOWNSTREAM, 'lan2')).toHaveText('10.20.101.232/16');
  await showPending(f);
  await expect(panel(f).locator('[data-pending-lan-line]')).toContainText('LAN IP 2');
  await sendAll(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  expect(addresses((await fleet(request))[2]!)).toEqual(['10.192.1.30', '10.20.101.202', '10.20.101.232']);

  // An address put on a device outside Hubble is on the sheet after a read, and the sheet grows a column for it.
  await request.post('/__simulate', { data: { editIp: { device: 1, rows: { fourth: lan('172.16.5.5') } } } });
  await f.locator('[data-action="refresh-all"]').click();
  await expect.poll(() => listed(MASTER)).toContain('172.16.5.5/16');
  expect(await head(f)).toContain('LAN IP 5');
});

test('emptying a LAN IP takes that address off the device once sent, and typing it back cancels', async ({ page, request }) => {
  const f = await open(page, request, {}, async () => {
    await request.post('/__simulate', { data: { editIp: { device: 1, rows: { second: lan('10.20.101.240'), third: lan('192.168.10.40', '24') } } } });
  });
  const values = async () => Promise.all(['lan1', 'lan2', 'lan3'].map(field => text(cell(f, MASTER, field))));
  const field = 'lan' + ((await values()).indexOf('192.168.10.40/24') + 1);
  await empty(f, cell(f, MASTER, field));
  // The address stays readable in its cell, struck through, until it is sent.
  await expect(cell(f, MASTER, field).locator('.hc-device-removing')).toHaveText('192.168.10.40');
  await expect(column(f, MASTER, field)).toHaveClass(/hc-changed/);
  await showPending(f);
  const line = panel(f).locator('[data-pending-lan-line]');
  await expect(line).toContainText('192.168.10.40/24 → Removed');
  expect((await fleet(request))[1]!.actions, 'nothing goes until Send').toEqual([]);

  // Typing the address back puts it as it was.
  await typeOver(cell(f, MASTER, field), '192.168.10.40/24');
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  await expect(column(f, MASTER, field)).not.toHaveClass(/hc-changed/);

  await empty(f, cell(f, MASTER, field));
  await expect(line).toContainText('192.168.10.40/24 → Removed');
  await sendAll(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  const master = (await fleet(request))[1]!;
  expect(addresses(master)).toEqual(['10.192.1.20', '10.20.101.201', '10.20.101.240']);
  expect(master.actions).toEqual([{ delete: ['third'] }]);
  // The addresses left close up, and the sheet needs one column fewer.
  await expect.poll(async () => (await values()).filter(Boolean).sort()).toEqual(['10.20.101.201/16', '10.20.101.240/16']);
  await expect(cell(f, MASTER, 'lan3')).toHaveText('');
  expect(await head(f)).not.toContain('LAN IP 4');
});

test('an address an earlier version left behind mid-change is listed, not hidden', async ({ page, request }) => {
  const f = await open(page, request);
  // What a failed change left: the old address, a second one beside it, and the row still pointing at the second.
  const saved = await rpc(request, 'read-plan');
  const old = saved.plan.lans.find((item: any) => item.device === DOWNSTREAM && item.elementKey === 'old');
  expect(old, 'the saved row for Downstream RCP’s LAN address').toBeTruthy();
  old.newElementKey = 'halfway';
  await request.post('/__simulate', { data: { editIp: { device: 2, rows: { halfway: lan('10.20.101.209') } } } });
  expect((await (await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: saved.revision, plan: saved.plan } } })).json()).result?.revision).toBeTruthy();
  await page.reload();
  const again = ui(page);
  await expect(again.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await again.locator('[data-action="refresh-all"]').click();
  await expect(cell(again, DOWNSTREAM, 'lan2')).not.toHaveText('');
  const listed = (await Promise.all(['lan1', 'lan2'].map(field => text(cell(again, DOWNSTREAM, field))))).sort();
  expect(listed).toEqual(['10.20.101.202/16', '10.20.101.209/16']);
});

test('a blank entry is listed apart from the WAN and can be removed', async ({ page, request }) => {
  // Listed before the device's real WAN, as a controller lists its rows in no fixed order.
  const f = await open(page, request, {}, async () => {
    await request.post('/__simulate', { data: { editIp: { device: 1, rows: { leftover: blank, wan: realWan } } } });
  });
  await expect(column(f, MASTER, 'wan')).toHaveText('Static');
  // A blank entry holds no address: its cell is Hubble's button that removes it. It comes after the device's
  // addresses, so the first column is still an address.
  const entry = cell(f, MASTER, 'lan2'), remove = entry.getByRole('button', { name: 'Remove blank entry' });
  await expect(remove).toBeVisible();
  await expect(cell(f, MASTER, 'lan1')).toHaveText('10.20.101.201/16');
  await expect(entry).toHaveAttribute('data-hubble-tip', /blank address entry/);
  await remove.click();
  await expect(entry.locator('.hc-device-removing')).toHaveText('Blank entry');
  await expect(remove).toHaveCount(0);
  await showPending(f);
  await expect(panel(f).locator('[data-pending-lan-line]')).toContainText('Blank entry → Removed');
  expect((await fleet(request))[1]!.actions).toEqual([]);
  await sendAll(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  const master = (await fleet(request))[1]!;
  expect(Object.keys(master.config.IP).sort()).toEqual(['old', 'protected', 'wan']);
  expect(master.actions).toEqual([{ delete: ['leftover'] }]);
  await expect(row(f, MASTER).getByRole('button', { name: 'Remove blank entry' })).toHaveCount(0);
  await expect(row(f, MASTER).locator('.hc-device-removing')).toHaveCount(0);
  await expect(cell(f, MASTER, 'lan1')).toHaveText('10.20.101.201/16');
  await expect(column(f, MASTER, 'wan')).toHaveText('Static');
});

test('a clear takes an RCP’s addresses off even when one of its cameras can’t be deleted', async ({ page, request }) => {
  const f = await open(page, request, { direct: true }, async () => {
    await request.post('/__simulate', { data: { editIp: { device: 1, rows: { leftover: blank, wan: { ...realWan, IP: '10.30.1.5', mask: '16', Gateway: '10.30.0.1' } } } } });
  });
  await request.post('/__simulate', { data: { refuseCameraDeletes: { device: 1 } } });
  await f.locator('[data-action="review-setup-clear"]').click();
  const dialog = f.locator('[role="dialog"]:has(.hc-setup-review)');
  await expect(dialog.locator('.hc-setup-review-item').filter({ hasText: 'Master RCP' })).toContainText('LAN: deletes 10.20.101.201/16 and 1 blank entry');
  for (const id of [DOWNSTREAM, TRUCK, CART]) await dialog.locator('[data-setup-review="' + id + '"]').uncheck();
  await dialog.locator('[data-hubble-dialog-actions] button').last().click();
  const sync = column(f, MASTER, 'sync');
  await expect(sync).toHaveText('Not cleared', { timeout: 15000 });
  await expect(sync.locator('span')).toHaveAttribute('data-hubble-tip', /1 camera is still on it; its addresses were cleared/);
  const master = (await fleet(request))[1]!;
  expect(Object.keys(master.config.IP).sort(), 'only its base address and its WAN are left').toEqual(['protected', 'wan']);
  expect(master.config.IP.wan).toMatchObject({ DHCP: false, IP: '', Gateway: '' });
  expect(Object.keys(master.config.Camera)).toEqual(['direct']);
  await expect(cell(f, MASTER, 'lan1')).toHaveText('');
  await expect(column(f, MASTER, 'wan')).toHaveText('Static');
});

test('nothing joins the list by itself, an RCP added is left as it is, and Add and clear… clears the one it adds', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, remi: true, extra: true } });
  // Only the RIO and one RCP are in the list. The other three RCPs are on the network, where each controller lists them.
  const saved = await rpc(request, 'read-plan'), keep = [RIO, DOWNSTREAM];
  const plan = { ...saved.plan, devices: saved.plan.devices.filter((item: any) => keep.includes(item.id)), cameras: saved.plan.cameras.filter((item: any) => keep.includes(item.device)), lans: [] };
  expect((await (await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision: saved.revision, plan } } })).json()).result?.revision).toBeTruthy();
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(rows(f)).toHaveCount(2);

  // Typed in, an RCP is added as it is: nothing on it is cleared (until 0.9.0 Prep mode cleared it by itself).
  const add = sheet(f).locator('[data-device-add]');
  await add.click();
  await add.pressSequentially('10.20.101.201');
  await add.press('Enter');
  await expect(row(f, MASTER)).toHaveCount(1, { timeout: 15000 });
  await expect(column(f, MASTER, 'sync')).not.toHaveText('Cleared');
  expect(addresses((await fleet(request))[1]!)).toContain('10.20.101.201');
  // The others it lists are found, not added (0.6.12).
  const found = (serial: string) => sheet(f).locator('tr[data-device-found]', { hasText: serial });
  await expect(found(TRUCK)).toHaveCount(1, { timeout: 15000 });
  await expect(rows(f)).toHaveCount(3);

  // Add and clear… adds the one beside it and asks what to clear. Confirmed, that box alone is cleared.
  await found(TRUCK).locator('[data-action="add-and-clear-device"]').click();
  const dialog = f.locator('[role="dialog"]:has(.hc-setup-review)'), clear = dialog.locator('[data-hubble-dialog-actions] button').last();
  await expect(dialog).toBeVisible({ timeout: 15000 });
  await expect(dialog.locator('[data-setup-review]')).toHaveCount(1);
  await expect(clear).toHaveText('Clear 1 RCP');
  await clear.click();
  await expect(column(f, TRUCK, 'sync')).toHaveText('Cleared', { timeout: 15000 });
  expect(addresses((await fleet(request))[3]!)).toEqual(['10.192.1.40']);
  expect(addresses((await fleet(request))[1]!)).toContain('10.20.101.201');

  // Plain Add leaves the last one as it was.
  await f.locator('[data-action="refresh-all"]').click();
  await expect(found(CART)).toHaveCount(1, { timeout: 15000 });
  await found(CART).locator('[data-action="add-found-device"]').click();
  await expect(row(f, CART)).toHaveCount(1, { timeout: 15000 });
  expect(addresses((await fleet(request))[4]!)).toEqual(['10.192.1.50', '10.20.101.204']);
});

// Dec 15, 2026: "i need to be able to add and delete Lan IPs and each LAN ip shoud be in its own lane", and a delete
// is one device's address, not the lane's. Each address has a lane with the button for it beside the address.
const lanButton = (f: FrameLocator, id: string, index: number) => column(f, id, 'lan' + index + 'Action').getByRole('button');
test('each LAN IP has a lane, with a button that adds or removes it for that one device while a save is held', async ({ page, request }) => {
  const f = await open(page, request, {}, async () => {
    await request.post('/__simulate', { data: { editIp: { device: 1, rows: { second: lan('10.20.101.240'), third: lan('192.168.10.40', '24') } } } });
  });
  // A lane for each address of the device with the most, and one to add the next in.
  await expect(sheet(f).locator('thead th[data-device-group-header^="lan"]')).toHaveCount(4);
  const values = async () => Promise.all(['lan1', 'lan2', 'lan3'].map(field => text(cell(f, MASTER, field))));
  const index = (await values()).indexOf('192.168.10.40/24') + 1, field = 'lan' + index;
  await expect(lanButton(f, MASTER, index)).toHaveAttribute('aria-label', 'Remove 192.168.10.40 from Master RCP');
  // A device adds in its own first empty lane, and has no button past it.
  await expect(lanButton(f, DOWNSTREAM, 2)).toHaveAttribute('aria-label', 'Add LAN IP 2 to Downstream RCP');
  await expect(lanButton(f, DOWNSTREAM, 3)).toHaveCount(0);
  await expect(lanButton(f, MASTER, 4)).toHaveAttribute('aria-label', 'Add LAN IP 4 to Master RCP');

  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await lanButton(f, MASTER, index).click();
  // At once, with the save held: the address is struck through on that device, and its button keeps it instead.
  await expect(cell(f, MASTER, field).locator('.hc-device-removing')).toHaveText('192.168.10.40');
  await expect(lanButton(f, MASTER, index)).toHaveAttribute('aria-label', 'Keep 192.168.10.40 on Master RCP');
  // The other devices' addresses in the same lane are as they were.
  await expect(cell(f, DOWNSTREAM, 'lan1')).toHaveText('10.20.101.202/16');
  await expect(cell(f, DOWNSTREAM, 'lan1').locator('.hc-device-removing')).toHaveCount(0);
  // A second edit while the first save is still held: Add opens that device's cell, and the address is typed in.
  await lanButton(f, DOWNSTREAM, 2).click();
  await page.keyboard.type('10.20.101.222');
  await page.keyboard.press('Enter');
  await expect(cell(f, DOWNSTREAM, 'lan2')).toHaveText('10.20.101.222/16');
  await expect(lanButton(f, DOWNSTREAM, 2)).toHaveAttribute('aria-label', 'Remove 10.20.101.222 from Downstream RCP');
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await showPending(f);
  await expect(panel(f)).toContainText('192.168.10.40/24 → Removed');
  await expect(panel(f)).toContainText('Blank → 10.20.101.222/16');
  expect((await fleet(request)).flatMap(made), 'nothing goes until Send').toEqual([]);

  // Keep puts the address back, and the button removes again.
  await lanButton(f, MASTER, index).click();
  await expect(cell(f, MASTER, field)).toHaveText('192.168.10.40/24');
  await expect(column(f, MASTER, field)).not.toHaveClass(/hc-changed/);
  await expect(panel(f)).not.toContainText('Removed');
  // An address that was only typed here just goes.
  await lanButton(f, DOWNSTREAM, 2).click();
  await expect(cell(f, DOWNSTREAM, 'lan2')).toHaveText('');
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  // Undo brings it back, as it does a cell emptied by hand.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cell(f, DOWNSTREAM, 'lan2')).toHaveText('10.20.101.222/16');

  await lanButton(f, MASTER, index).click();
  await sendAll(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  const after = await fleet(request);
  expect(addresses(after[1]!)).toEqual(['10.192.1.20', '10.20.101.201', '10.20.101.240']);
  expect(made(after[1]!)).toEqual([{ delete: ['third'] }]);
  expect(addresses(after[2]!)).toEqual(['10.192.1.30', '10.20.101.202', '10.20.101.222']);
  expect(made(after[2]!)).toEqual([{ new: ['CyElement.LanIp'] }]);
  // Nothing was taken off any other device.
  for (const other of [after[0]!, after[3]!, after[4]!]) expect(made(other)).toEqual([]);
});
