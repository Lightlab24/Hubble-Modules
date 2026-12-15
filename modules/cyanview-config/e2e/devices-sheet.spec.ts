import { test, expect, type Page, type APIRequestContext, type FrameLocator } from '@playwright/test';
import { choose, pickChoice } from './guide-controls.js';
import { cellChoices, cellDisabled, cellEditor, chooseInCell, clearCell, typeInCell } from './sheet-cells.js';

const ui = (page: Page) => page.frameLocator('iframe');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const rows = (f: FrameLocator) => sheet(f).locator('tr[data-device-row]');
const row = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
// A cell of Hubble's sheet: it holds its value as text, and Hubble's editor opens over it to type in.
const cell = (f: FrameLocator, id: string, field: string) => sheet(f).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
// The cell itself, by its column. A click selects it, as in every grid.
const pick = (f: FrameLocator, id: string, field: string) => row(f, id).locator('td[data-device-column="' + field + '"]');
// Where the keyboard is: the cell Hubble's editor is open on, or else the grid's cell in use.
const keyboardAt = (f: FrameLocator) => f.locator('body').evaluate(() => {
  const active = document.activeElement as HTMLElement | null, grid = document.querySelector('[data-role="device-sheet"]');
  if (active !== grid && !active?.classList.contains('hubble-spreadsheet-cell-editor')) return active?.tagName;
  const cell = grid?.querySelector<HTMLElement>('td[data-hubble-spreadsheet-active="true"]');
  return cell ? cell.dataset.hubbleRow + ':' + cell.dataset.hubbleColumn : active?.tagName;
});
// The names in a device's Cameras cell, which Hubble's list of check circles picks.
const camerasOn = (f: FrameLocator, id: string) => cellChoices(cell(f, id, 'cameras'));
const clearAll = (f: FrameLocator, id: string) => cell(f, id, 'clearCameras').getByRole('button', { name: 'Clear all', exact: true });
// A group's fold: the page's own button, or the box in the lane header Hubble draws (0.8.0), which has the same name and state.
const group = (f: FrameLocator, name: string) => sheet(f).locator('[data-action="toggle-device-group"][data-group="' + name + '"], th[data-device-group-header="' + name + '"] button:is([aria-label^="Expand "], [aria-label^="Collapse "])');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30';
type Device = { config: { Camera: Record<string, Record<string, any>>; IP: Record<string, Record<string, any>> }; actions: Record<string, any>[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const names = (device: Device) => Object.values(device.config.Camera).map(camera => camera.Name);
const rpcOf = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const order = (f: FrameLocator) => rows(f).evaluateAll(list => list.map(item => (item as HTMLElement).dataset.deviceRow));

// Opens on the Devices tab with each controller's addresses read from it.
async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(rows(f).first()).toBeVisible();
  await f.locator('[data-action="refresh-all"]').click();
  await expect(cell(f, RIO, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}
// A copy made here through the worker, as these specs make them, is new to the page, so it reads as not set up by
// Hubble. This makes it one of yours, as Move under Not set up by Hubble would.
async function makeOurs(page: Page, request: APIRequestContext, device: string, name: string) {
  const rpc = rpcOf(request), { revision, plan } = await rpc('read-plan');
  const copy = plan.cameras.find((camera: { device: string; name: string }) => camera.device === device && camera.name === name);
  expect(copy?.foreign).toBe(true);
  delete copy.foreign;
  expect((await rpc('save-plan', { revision, plan })).revision).toBeTruthy();
  await page.reload();
  await expect(rows(ui(page)).first()).toBeVisible();
}
async function showPending(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('#hc-setup [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(panel(f)).toBeVisible();
}

test('Devices is one sheet with a row per controller, and its groups and sort are remembered', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(rows(f)).toHaveCount(3);
  const head = () => sheet(f).locator('thead').innerText();
  for (const label of ['Name', 'Type', 'Serial', 'Status', 'Base IP', 'LAN IP settings', 'WAN settings', 'Connected on', 'Cameras', 'Sync']) expect(await head()).toContain(label);
  await expect(row(f, RIO).locator('[data-device-column="base"]')).toHaveText('10.192.1.10');
  await expect(row(f, RIO).locator('[data-device-column="connected"]')).toHaveText('Base');
  // The Cameras column names the one camera a device carries, or counts them (0.5.4).
  expect(await camerasOn(f, RIO)).toEqual(['1 · Wide']);
  // The sheet is the only view: no Sheet/Details switch, no per-device cards and no finder card.
  await expect(f.locator('[data-device-view]')).toHaveCount(0);
  await expect(f.locator('[data-network-controller]')).toHaveCount(0);
  await expect(f.locator('[data-role="device-discovery"]')).toHaveCount(0);

  // Each group opens on its own.
  expect(await head()).not.toContain('LAN IP 2');
  await expect(group(f, 'lan')).toHaveAttribute('aria-expanded', 'false');
  await group(f, 'lan').click();
  await expect(group(f, 'lan')).toHaveAttribute('aria-expanded', 'true');
  expect(await head()).toContain('LAN IP 2');
  expect(await head()).not.toContain('Gateway');
  await group(f, 'wan').click();
  await expect(group(f, 'wan')).toHaveAttribute('aria-expanded', 'true');
  for (const label of ['Mode', 'WAN IP', 'Gateway', 'DNS 1', 'DNS 2']) expect(await head()).toContain(label);
  await group(f, 'lan').click();
  await expect(group(f, 'lan')).toHaveAttribute('aria-expanded', 'false');
  expect(await head()).not.toContain('LAN IP 2');

  // Sorting reorders the devices, a second click reverses it, and the REMI Matrix follows. RCPs and RIOs
  // keep their own sections (0.1.105), so each section is sorted on its own, and they start in number order.
  expect(await order(f)).toEqual([MASTER, LEAF, RIO]);
  await expect(sheet(f).locator('[data-device-sort="row"]')).toHaveAttribute('data-hubble-sort', 'ascending');
  await sheet(f).locator('[data-device-sort="name"]').click();
  expect(await order(f)).toEqual([LEAF, MASTER, RIO]);
  await sheet(f).locator('[data-device-sort="base"]').click();
  expect(await order(f)).toEqual([MASTER, LEAF, RIO]);
  await sheet(f).locator('[data-device-sort="base"]').click();
  expect(await order(f)).toEqual([LEAF, MASTER, RIO]);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await expect(rows(f).first()).toBeVisible();
  expect(await order(f)).toEqual([LEAF, MASTER, RIO]);
  await expect(group(f, 'wan')).toHaveAttribute('aria-expanded', 'true');
  await expect(group(f, 'lan')).toHaveAttribute('aria-expanded', 'false');
});

// A number typed in # renumbers the device since 0.1.105; defaults.spec.ts covers it, with the save held.

test('Device, LAN IP settings, WAN settings and State are each a lane, with bare sheet between (asked Dec 14, 2026)', async ({ page, request }) => {
  const f = await open(page, request);
  const table = sheet(f).locator('table[data-device-sheet]');
  // A gap before every lane after Device, in every row but the headings over each kind, which are bare sheet already,
  // and the New device and found rows, whose last cell lies across the other lanes after the Device lane's gap.
  const perRow = await table.evaluate(element => [...(element as HTMLTableElement).rows].filter(row => !row.querySelector('[data-hubble-lane-heading]') && !row.matches('.hc-device-add, .hc-device-found')).map(row => row.querySelectorAll(':scope > [data-hubble-lane-gap]').length));
  expect(new Set(perRow)).toEqual(new Set([3]));
  const look = await table.evaluate(element => {
    const row = (element as HTMLTableElement).querySelector('tr[data-device-row]') as HTMLTableRowElement, gaps = [...row.querySelectorAll<HTMLElement>(':scope > [data-hubble-lane-gap]')];
    const heads = [...(element as HTMLTableElement).tHead!.rows[0].querySelectorAll<HTMLElement>('th[data-device-group-header]')];
    return {
      gapWidths: gaps.map(gap => Math.round(gap.getBoundingClientRect().width)), gapBackground: getComputedStyle(gaps[0]).backgroundColor,
      laneBackground: getComputedStyle(gaps[0].nextElementSibling as HTMLElement).backgroundColor,
      around: gaps.map(gap => [(gap.previousElementSibling as HTMLElement).getAttribute('data-hubble-lane'), (gap.nextElementSibling as HTMLElement).getAttribute('data-hubble-lane')]),
      heads: heads.map(head => [head.dataset.deviceGroupHeader, head.getAttribute('data-hubble-lane'), getComputedStyle(head).borderTopLeftRadius]),
    };
  });
  expect(look.gapWidths).toEqual([12, 12, 12]);
  expect(look.gapBackground).not.toBe(look.laneBackground);
  for (const [before, after] of look.around) { expect(before).toContain('end'); expect(after).toContain('start'); }
  expect(look.heads.map(([lane]) => lane)).toEqual(['device', 'lan', 'wan', 'state']);
  for (const [, mark, radius] of look.heads) { expect(mark).toBe('start end top'); expect(radius).not.toBe('0px'); }
  // The New device row still takes an address, after the Device lane's gap.
  await expect(sheet(f).locator('tr.hc-device-add [data-hubble-lane-gap]')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('devices-lanes.png'), clip: { x: 0, y: 0, width: 1600, height: 620 } });
});

test('a device is renamed in its Name cell, with the save held', async ({ page, request }) => {
  const f = await open(page, request);
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await typeInCell(cell(f, MASTER, 'name'), 'Truck A');
  await expect(cell(f, MASTER, 'name')).toHaveText('Truck A');
  // A second edit lands while the first save is still held.
  await typeInCell(cell(f, LEAF, 'name'), 'Truck B');
  await expect(cell(f, LEAF, 'name')).toHaveText('Truck B');
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const plan = (await rpcOf(request)('read-plan')).plan;
  expect(plan.devices.map((device: { name: string }) => device.name).sort()).toEqual(['Stage RIO', 'Truck A', 'Truck B']);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

test('an address typed into LAN IP 2 waits in Pending sends, can be cancelled, and Send adds it', async ({ page, request }) => {
  const f = await open(page, request);
  await group(f, 'lan').click();
  await typeInCell(cell(f, MASTER, 'lan2'), '10.20.101.212');
  // The mask comes from the address it sits beside.
  await expect(cell(f, MASTER, 'lan2')).toHaveText('10.20.101.212/16');
  await expect(cell(f, MASTER, 'lan2')).toHaveAttribute('data-hubble-cell-not-sent', /.+/);
  await expect(row(f, MASTER).locator('[data-device-column="lan2"]')).toHaveClass(/hc-changed/);
  await expect(row(f, MASTER).locator('[data-device-column="sync"]')).toHaveText('Not sent');
  await showPending(f);
  const line = panel(f).locator('[data-pending-lan-line]');
  await expect(line).toContainText('LAN IP 2');
  await expect(line).toContainText('Blank → 10.20.101.212/16');
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);

  // Collapsed, the group still says something is waiting: More counts the address folded away, under Not sent.
  await group(f, 'lan').click();
  await expect(cell(f, MASTER, 'lanMore').getByRole('button')).toHaveText('+1 more');
  await expect(cell(f, MASTER, 'lanMore')).toHaveAttribute('data-hubble-cell-not-sent', /.+/);
  await expect(cell(f, LEAF, 'lanMore').getByRole('button')).toHaveCount(0);
  // More opens the folded addresses, from the keyboard as from a press.
  await cell(f, MASTER, 'lanMore').click();
  await page.keyboard.press('Enter');
  await expect(group(f, 'lan')).toHaveAttribute('aria-expanded', 'true');

  await line.getByRole('button').click();
  await expect(cell(f, MASTER, 'lan2')).toHaveText('');
  await expect(panel(f)).toContainText('Nothing is waiting to send');

  // A bad address is refused: it stays in its cell as typed, outlined with the reason, and nothing waits to send.
  await typeInCell(cell(f, MASTER, 'lan2'), '10.20.999.1');
  await expect(cell(f, MASTER, 'lan2')).toHaveText('10.20.999.1');
  await expect(cell(f, MASTER, 'lan2')).toHaveAttribute('data-hubble-cell-invalid', 'true');
  await expect(cell(f, MASTER, 'lan2')).toHaveAttribute('title', /Enter an address such as/);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  // No toast says it: the cell does (the owner's rule, Dec 14, 2026).
  await expect(f.locator('[data-hubble-toast]').filter({ hasText: 'Enter an address such as' })).toHaveCount(0);
  // Enter, Enter asks again, and it is refused again until it is mended: the cell still says why.
  await cell(f, MASTER, 'lan2').click();
  await page.keyboard.press('Enter');
  await expect(cellEditor(f)).toHaveValue('10.20.999.1');
  await page.keyboard.press('Enter');
  await expect(cell(f, MASTER, 'lan2')).toHaveAttribute('title', /Enter an address such as/);
  await expect(f.locator('[data-hubble-toast]').filter({ hasText: 'Enter an address such as' })).toHaveCount(0);
  await expect(cell(f, MASTER, 'lan2')).toHaveText('10.20.999.1');
  await expect(cell(f, MASTER, 'lan2')).toHaveAttribute('data-hubble-cell-invalid', 'true');
  // Auto send doesn't send an address by itself.
  await pickChoice(f, 'Send mode', 'Auto send');
  await typeInCell(cell(f, MASTER, 'lan2'), '10.20.101.212/16');
  await expect(cell(f, MASTER, 'lan2')).not.toHaveAttribute('data-hubble-cell-invalid', 'true');
  await expect(line).toBeVisible();
  expect((await fleet(request))[1]!.actions).toHaveLength(0);

  await panel(f).locator('[data-pending-lan-send]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  await expect(cell(f, MASTER, 'lan2')).toHaveText('10.20.101.212/16');
  await expect(row(f, MASTER).locator('[data-device-column="lan2"]')).not.toHaveClass(/hc-changed/);
  const after = await fleet(request);
  expect(Object.values(after[1]!.config.IP).map(item => item.IP)).toContain('10.20.101.212');
  expect(after[0]!.actions).toHaveLength(0);

  // Refresh all throws away an address still waiting.
  await typeInCell(cell(f, LEAF, 'lan2'), '10.20.101.213');
  await expect(line).toBeVisible();
  await f.locator('[data-action="refresh-all"]').click();
  // Changes that aren’t sent are asked about first (Dec 12, 2026).
  await f.getByRole('dialog', { name: 'Refresh all' }).getByRole('button', { name: /^Refresh and drop/ }).click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  await expect(cell(f, LEAF, 'lan2')).toHaveText('');
});

// The RIO's WAN starts on DHCP, and the commands are the ones a real RIO WAN's own page sent on Nov 17, 2026.
test('a WAN goes Static with an address and gateway through Pending sends, and back to DHCP', async ({ page, request }) => {
  const f = await open(page, request, { wan: true });
  await group(f, 'wan').click();
  const mode = cell(f, RIO, 'wanMode'), address = cell(f, RIO, 'wanIp'), gateway = cell(f, RIO, 'gateway');
  await expect(mode).toHaveText('DHCP');
  expect(await cellDisabled(address)).toBe(true);
  expect(await cellDisabled(gateway)).toBe(true);
  await expect(address).toHaveAttribute('title', 'WAN Mode is DHCP');

  await chooseInCell(f, mode, 'Static');
  await expect.poll(() => cellDisabled(address)).toBe(false);
  await expect(row(f, RIO).locator('[data-device-column="wanMode"]')).toHaveClass(/hc-changed/);
  await typeInCell(address, '10.20.101.102');
  // The mask comes from the LAN address beside it.
  await expect(address).toHaveText('10.20.101.102/16');
  await typeInCell(gateway, '10.20.100.1');
  await showPending(f);
  const line = panel(f).locator('[data-pending-lan-line]');
  await expect(line).toContainText('WAN');
  await expect(line).toContainText('DHCP → 10.20.101.102/16 · gateway 10.20.100.1');
  expect((await fleet(request))[0]!.actions).toHaveLength(0);

  await panel(f).locator('[data-pending-lan-send]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  let rio = (await fleet(request))[0]!;
  expect(rio.config.IP.wan).toMatchObject({ DHCP: false, IP: '10.20.101.102', mask: '16', Gateway: '10.20.100.1' });
  expect(rio.actions).toEqual([
    { update: { changes: { dhcp: 'no' }, key: 'wan' } },
    { update: { key: 'wan', changes: { ip: '10.20.101.102' } } },
    { update: { key: 'wan', changes: { mask: '16' } } },
    { update: { key: 'wan', changes: { gateway: '10.20.100.1' } } },
  ]);
  await expect(mode).toHaveText('Static');
  await expect(row(f, RIO).locator('[data-device-column="wanMode"]')).not.toHaveClass(/hc-changed/);
  await expect(row(f, RIO).locator('[data-device-column="wanIp"]')).not.toHaveClass(/hc-changed/);

  // DHCP blanks the address and gateway at once. Picking Static again before sending drops the change.
  await chooseInCell(f, mode, 'DHCP');
  await expect(address).toHaveText('');
  await expect(gateway).toHaveText('');
  expect(await cellDisabled(gateway)).toBe(true);
  await expect(line).toContainText('10.20.101.102/16 → DHCP · gateway blank');
  await chooseInCell(f, mode, 'Static');
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  await expect(address).toHaveText('10.20.101.102/16');
  await expect(gateway).toHaveText('10.20.100.1');

  await chooseInCell(f, mode, 'DHCP');
  await panel(f).locator('[data-pending-lan-send]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  rio = (await fleet(request))[0]!;
  expect(rio.config.IP.wan).toMatchObject({ DHCP: true, IP: '', mask: '', Gateway: '' });
  expect(rio.actions.slice(4)).toEqual([{ update: { changes: { dhcp: 'yes', dns: '', dns2: '', gateway: '', ip: '', mask: '' }, key: 'wan' } }]);
  await expect(mode).toHaveText('DHCP');
  await group(f, 'wan').click();
  await expect(row(f, RIO).locator('[data-device-column="wan"]')).toHaveText('DHCP');
});

// Every change redraws the sheet. Committing it while the focus was moving left nothing focused, so
// typing after Tab or a click went nowhere, and Enter dropped the focus on purpose (Nov 17, 2026).
test('Tab, a click and Enter keep the keyboard in the sheet, and Enter moves down', async ({ page, request }) => {
  const f = await open(page, request, { wan: true });
  await group(f, 'wan').click();
  await group(f, 'lan').click();
  const focusedCell = () => keyboardAt(f);
  await chooseInCell(f, cell(f, RIO, 'wanMode'), 'Static');
  await pick(f, RIO, 'wanIp').click();
  await page.keyboard.type('10.20.101.102');
  await page.keyboard.press('Tab');
  await expect.poll(focusedCell).toBe(RIO + ':gateway');
  await page.keyboard.type('10.20.100.1');
  await expect(cellEditor(f)).toHaveValue('10.20.100.1');
  await expect(cell(f, RIO, 'wanIp')).toHaveText('10.20.101.102/16');
  // A click on another cell keeps what was typed, and the keyboard.
  await pick(f, RIO, 'dns1').click();
  await expect.poll(focusedCell).toBe(RIO + ':dns1');
  await page.keyboard.type('10.20.100.2');
  await expect(cell(f, RIO, 'gateway')).toHaveText('10.20.100.1');
  await expect(row(f, RIO).locator('[data-device-column="gateway"]')).toHaveClass(/hc-changed/);
  // Enter commits and moves down the column.
  await pick(f, MASTER, 'lan2').click();
  await expect(cell(f, RIO, 'dns1')).toHaveText('10.20.100.2');
  await page.keyboard.type('10.20.101.212');
  await page.keyboard.press('Enter');
  await expect.poll(focusedCell).toBe(LEAF + ':lan2');
  await expect(cell(f, MASTER, 'lan2')).toHaveText('10.20.101.212/16');
  await page.keyboard.type('10.20.101.213');
  await page.keyboard.press('Enter');
  // Enter goes on past the RIOs' section heading to the RIO, the last row, which keeps its cell.
  await expect.poll(focusedCell).toBe(RIO + ':lan2');
  await expect(cell(f, LEAF, 'lan2')).toHaveText('10.20.101.213/16');
  await page.keyboard.type('10.20.101.214');
  await page.keyboard.press('Enter');
  await expect.poll(focusedCell).toBe(RIO + ':lan2');
  await expect(cell(f, RIO, 'lan2')).toHaveText('10.20.101.214/16');
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

// A controller reports every change to its settings, and each report redraws the sheet. The redraw used
// to rebuild the cell being typed in, which made the browser commit the half-typed text: an unfinished
// address was refused and cleared, and a name was saved half-typed and lost the keyboard (Nov 17, 2026).
async function controllerReportsAChange(request: APIRequestContext, name: string) {
  const key = Object.keys((await fleet(request))[0]!.config.Camera)[0]!;
  await request.post('/__simulate', { data: { editCamera: { device: 0, key, fields: { Name: name } } } });
  // The page has read the change, redrawn and saved once the new name is in the saved plan.
  await expect.poll(async () => ((await rpcOf(request)('read-plan')).plan.cameras as { name: string }[]).some(camera => camera.name === name)).toBe(true);
}
const focusedCell = (f: FrameLocator) => keyboardAt(f);

test('a change reported by a controller leaves the cell being typed in alone', async ({ page, request }) => {
  const f = await open(page, request, { wan: true, live: true });
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).openSockets).toEqual([1, 1, 1]);
  await group(f, 'wan').click();
  await chooseInCell(f, cell(f, RIO, 'wanMode'), 'Static');
  await expect.poll(() => cellDisabled(cell(f, RIO, 'wanIp'))).toBe(false);
  // No message interrupts the typing. (Opening with live controllers says Settings refreshed, which Hubble's toast
  // keeps for its six seconds.)
  const toast = f.locator('[data-hubble-toast]').filter({ hasNotText: 'Settings refreshed' });
  for (const [index, [field, start, rest, committed]] of ([['wanIp', '10.20.', '101.102', '10.20.101.102/16'], ['name', 'Cam 1', ' Rio', 'Cam 1 Rio'], ['gateway', '10.20.', '100.1', '10.20.100.1'], ['lan1', '10.20.10', '1.210', '10.20.101.210/16']] as const).entries()) {
    await pick(f, RIO, field).click();
    await page.keyboard.type(start);
    // Hubble's editor lies over the sheet and is never redrawn with it, so the caret and the text stay exactly where
    // they were.
    await cellEditor(f).evaluate(element => { (window as any).__typingIn = element; });
    await controllerReportsAChange(request, 'Reported ' + index);
    expect(await focusedCell(f)).toBe(RIO + ':' + field);
    expect(await cellEditor(f).evaluate(element => element === (window as any).__typingIn)).toBe(true);
    await expect(cellEditor(f)).toHaveValue(start);
    expect(await cellEditor(f).evaluate(element => (element as HTMLInputElement).selectionStart)).toBe(start.length);
    await expect(toast).toHaveCount(0);
    // Nothing was committed from the half-typed text.
    const half = (await rpcOf(request)('read-plan')).plan;
    expect(half.devices.find((device: { id: string }) => device.id === RIO).name).not.toBe('Cam 1');
    await page.keyboard.type(rest);
    await page.keyboard.press('Tab');
    await expect(cell(f, RIO, field)).toHaveText(committed);
  }
  // Tab from the name goes on to the next cell, Type, and stays there: the remove button is not a cell.
  await pick(f, MASTER, 'name').click();
  await page.keyboard.type('Truck A');
  await page.keyboard.press('Tab');
  await expect(cell(f, MASTER, 'name')).toHaveText('Truck A');
  await expect.poll(() => focusedCell(f)).toBe(MASTER + ':type');
  // A cell nobody is typing in follows what its controller reports.
  await pick(f, LEAF, 'name').click();
  await controllerReportsAChange(request, 'Reported last');
  expect(await focusedCell(f)).toBe(LEAF + ':name');
  await expect.poll(async () => (await rpcOf(request)('read-plan')).plan.devices.map((device: { name: string }) => device.name)).toEqual(['Cam 1 Rio', 'Truck A', 'Downstream RCP']);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

// Every report from a controller draws the sheet again under the cell being typed in. On the page's own boxes (0.8.3)
// the redraw took the box's mark as the one being typed in: Enter then went into the next device's name with its text
// selected, so the next key typed over it; Tab went to the remove button; Escape left the keyboard in the box; and a
// click in the text selected the cell (fixed for 0.8.4 on claude/cyanview-fixes). Here Hubble's editor lies over the
// sheet, so the redraw leaves it as it is, and Enter, Tab, Escape and the mouse stay its own.
async function drawnAgain(f: FrameLocator, request: APIRequestContext, typedIn: string, report: string) {
  const other = typedIn === LEAF ? MASTER : LEAF;
  await row(f, other).evaluate(element => element.setAttribute('data-e2e-drawn', 'before'));
  await controllerReportsAChange(request, report);
  await expect(row(f, other)).not.toHaveAttribute('data-e2e-drawn', 'before');
}

test('a cell being typed in stays in use while the sheet is drawn again', async ({ page, request }) => {
  const f = await open(page, request, { live: true });
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).openSockets).toEqual([1, 1, 1]);
  let reports = 0;
  const typeInto = async (id: string, text: string) => {
    await pick(f, id, 'name').click();
    await page.keyboard.type(text);
    await cellEditor(f).evaluate(element => { (window as any).__typingIn = element; });
    await drawnAgain(f, request, id, 'Drawn again ' + reports++);
    await expect(cellEditor(f)).toBeFocused();
    expect(await cellEditor(f).evaluate(element => element === (window as any).__typingIn)).toBe(true);
    await expect(cellEditor(f)).toHaveValue(text);
    expect(await focusedCell(f)).toBe(id + ':name');
  };
  // Enter puts the name in and moves down. The grid has the keyboard there, and the next device's name is left alone.
  await typeInto(MASTER, 'Truck A');
  await page.keyboard.press('Enter');
  await expect.poll(() => focusedCell(f)).toBe(LEAF + ':name');
  await expect(cellEditor(f)).toBeHidden();
  await expect(cell(f, MASTER, 'name')).toHaveText('Truck A');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => focusedCell(f)).toBe(LEAF + ':type');
  await expect(cell(f, LEAF, 'name')).toHaveText('Downstream RCP');
  // Tab puts it in and moves to the next cell, Type: the remove button is not a cell.
  await typeInto(MASTER, 'Truck B');
  await page.keyboard.press('Tab');
  await expect.poll(() => focusedCell(f)).toBe(MASTER + ':type');
  await expect(cellEditor(f)).toBeHidden();
  await expect(cell(f, MASTER, 'name')).toHaveText('Truck B');
  // Escape puts the name back, and the grid has the keyboard again.
  await typeInto(LEAF, 'Not this');
  await page.keyboard.press('Escape');
  await expect(cellEditor(f)).toBeHidden();
  await expect(cell(f, LEAF, 'name')).toHaveText('Downstream RCP');
  await expect.poll(() => focusedCell(f)).toBe(LEAF + ':name');
  // A click in the text puts the caret there: the editor still takes the mouse.
  await typeInto(RIO, 'tage');
  await expect(cellEditor(f)).toHaveCSS('pointer-events', 'auto');
  await cellEditor(f).click({ position: { x: 1, y: 8 } });
  await page.keyboard.type('S');
  await expect(cellEditor(f)).toHaveValue('Stage');
  await expect(cellEditor(f)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cell(f, RIO, 'name')).toHaveText('Stage');
  await expect.poll(async () => (await rpcOf(request)('read-plan')).plan.devices.map((device: { name: string }) => device.name)).toEqual(['Stage', 'Truck B', 'Downstream RCP']);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

// The grid holds the pointer from the first press, so the browser reports a double-click on the grid and not on the
// cell. The page's own boxes read the cell from that report and found none, so a double-click never edited (0.8.3,
// fixed for 0.8.4 on claude/cyanview-fixes). Hubble's sheet finds the cell under the pointer and opens its editor on it.
test('a double-click on a cell opens Hubble’s editor on it, after its text', async ({ page, request }) => {
  const f = await open(page, request);
  const caret = () => cellEditor(f).evaluate(element => [(element as HTMLInputElement).selectionStart, (element as HTMLInputElement).selectionEnd]);
  await pick(f, MASTER, 'name').dblclick();
  await expect(cellEditor(f)).toBeFocused();
  expect(await focusedCell(f)).toBe(MASTER + ':name');
  await expect(cellEditor(f)).toHaveValue('Master RCP');
  expect(await caret()).toEqual([10, 10]);
  await page.keyboard.type(' 2');
  await expect(cellEditor(f)).toHaveValue('Master RCP 2');
  // A double-click in the editor is the editor's own: it picks a word, and the text stays.
  await cellEditor(f).dblclick();
  await expect(cellEditor(f)).toBeFocused();
  await expect(cellEditor(f)).toHaveValue('Master RCP 2');
  await page.keyboard.press('Enter');
  await expect.poll(() => focusedCell(f)).toBe(LEAF + ':name');
  await expect(cellEditor(f)).toBeHidden();
  await expect(cell(f, MASTER, 'name')).toHaveText('Master RCP 2');
  // An address cell is edited the same way.
  await pick(f, RIO, 'lan1').dblclick();
  await expect(cellEditor(f)).toBeFocused();
  expect(await focusedCell(f)).toBe(RIO + ':lan1');
  await expect(cellEditor(f)).toHaveValue('10.20.101.200/16');
  expect(await caret()).toEqual(['10.20.101.200/16'.length, '10.20.101.200/16'.length]);
  await page.keyboard.press('Escape');
  await expect(cellEditor(f)).toBeHidden();
  await expect(cell(f, RIO, 'lan1')).toHaveText('10.20.101.200/16');
  // What a device reports can't be typed in: a double-click there selects the cell and no more.
  await pick(f, RIO, 'serial').dblclick();
  await expect.poll(() => focusedCell(f)).toBe(RIO + ':serial');
  await expect(cellEditor(f)).toBeHidden();
  await expect.poll(async () => (await rpcOf(request)('read-plan')).plan.devices.map((device: { name: string }) => device.name)).toEqual(['Stage RIO', 'Master RCP 2', 'Downstream RCP']);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

test('typing goes on in the next cell while a save is held, and after it lands', async ({ page, request }) => {
  const f = await open(page, request, { wan: true });
  await group(f, 'wan').click();
  await chooseInCell(f, cell(f, RIO, 'wanMode'), 'Static');
  await expect.poll(() => cellDisabled(cell(f, RIO, 'wanIp'))).toBe(false);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await pick(f, RIO, 'name').click();
  await page.keyboard.type('Cam 1 Rio');
  await pick(f, RIO, 'wanIp').click();
  await page.keyboard.type('10.20.1');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Saving');
  expect(await focusedCell(f)).toBe(RIO + ':wanIp');
  await expect(cellEditor(f)).toHaveValue('10.20.1');
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  expect(await focusedCell(f)).toBe(RIO + ':wanIp');
  await page.keyboard.type('01.102');
  await expect(cellEditor(f)).toHaveValue('10.20.101.102');
  await page.keyboard.press('Enter');
  await expect(cell(f, RIO, 'wanIp')).toHaveText('10.20.101.102/16');
  await expect(cell(f, RIO, 'name')).toHaveText('Cam 1 Rio');
  // Escape puts back what a cell held.
  await pick(f, RIO, 'gateway').click();
  await page.keyboard.type('10.99');
  await page.keyboard.press('Escape');
  await expect(cellEditor(f)).toBeHidden();
  await expect(cell(f, RIO, 'gateway')).toHaveText('');
  await page.keyboard.press('Tab');
  await expect(row(f, RIO).locator('[data-device-column="gateway"]')).not.toHaveClass(/hc-changed/);
  await expect(f.locator('[data-hubble-toast]').filter({ hasNotText: 'Settings refreshed' })).toHaveCount(0);
});

test('a cell typed in while its device is sending keeps the keyboard, and its text goes in after the send', async ({ page, request }) => {
  const f = await open(page, request, { wan: true });
  await group(f, 'wan').click();
  await chooseInCell(f, cell(f, RIO, 'wanMode'), 'Static');
  await pick(f, RIO, 'wanIp').click();
  await page.keyboard.type('10.20.101.102');
  await page.keyboard.press('Tab');
  await showPending(f);
  await expect(panel(f).locator('[data-pending-lan-line]')).toContainText('10.20.101.102/16');
  await request.post('/__simulate', { data: { holdAction: 'update' } });
  await pick(f, RIO, 'gateway').click();
  await page.keyboard.type('10.20.');
  // A send reaches this device while the cell is in use, as one queued behind other devices does.
  // Starting it from the page leaves the keyboard where it is.
  await panel(f).locator('[data-pending-lan-send]').evaluate(button => (button as HTMLElement).click());
  // The rest of the row waits for the send, and says why. The cell in use doesn't.
  await expect.poll(() => cellDisabled(cell(f, RIO, 'dns2'))).toBe(true);
  await expect(cell(f, RIO, 'dns2')).toHaveAttribute('title', 'A send to Stage RIO is running');
  expect(await cellDisabled(cell(f, RIO, 'gateway'))).toBe(false);
  expect(await focusedCell(f)).toBe(RIO + ':gateway');
  await page.keyboard.type('100.1');
  await expect(cellEditor(f)).toHaveValue('10.20.100.1');
  await page.keyboard.press('Enter');
  // Committed mid-send, it shows and waits for the send to finish.
  await expect(cell(f, RIO, 'gateway')).toHaveText('10.20.100.1');
  await expect(row(f, RIO).locator('[data-device-column="gateway"]')).toHaveClass(/hc-changed/);
  expect(await focusedCell(f)).toBe(RIO + ':gateway');
  await request.post('/__simulate', { data: { holdAction: '', releaseReplies: true } });
  await expect.poll(async () => (await fleet(request))[0]!.config.IP.wan).toMatchObject({ DHCP: false, IP: '10.20.101.102' });
  // Then it is an edit like any other, waiting in Pending sends.
  await expect(panel(f).locator('[data-pending-lan-line]')).toContainText('gateway 10.20.100.1');
  await expect(cell(f, RIO, 'gateway')).toHaveText('10.20.100.1');
  await expect.poll(() => cellDisabled(cell(f, RIO, 'dns2'))).toBe(false);
  expect((await fleet(request))[0]!.config.IP.wan.Gateway ?? '').not.toBe('10.20.100.1');
  await panel(f).locator('[data-pending-lan-send]').click();
  await expect.poll(async () => (await fleet(request))[0]!.config.IP.wan).toMatchObject({ Gateway: '10.20.100.1' });
});

test('a WAN on Static can be sent with no address', async ({ page, request }) => {
  const f = await open(page, request, { wan: true });
  await group(f, 'wan').click();
  await chooseInCell(f, cell(f, RIO, 'wanMode'), 'Static');
  await expect(cell(f, RIO, 'wanIp')).toHaveText('');
  await showPending(f);
  const line = panel(f).locator('[data-pending-lan-line]');
  await expect(line).toContainText('DHCP → Blank');
  await panel(f).locator('[data-pending-lan-send]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
  const rio = (await fleet(request))[0]!;
  expect(rio.config.IP.wan).toMatchObject({ DHCP: false, IP: '' });
  expect(rio.actions).toEqual([{ update: { changes: { dhcp: 'no' }, key: 'wan' } }]);
  await expect(cell(f, RIO, 'wanMode')).toHaveText('Static');
  await expect(row(f, RIO).locator('[data-device-column="wanMode"]')).not.toHaveClass(/hc-changed/);
});

test('a device is added by typing its IP in the last row', async ({ page, request }) => {
  const f = await open(page, request);
  await row(f, LEAF).locator('[data-action="remove-device"]').click();
  await expect(rows(f)).toHaveCount(2);
  const add = sheet(f).locator('[data-device-add]'), note = sheet(f).locator('[data-role="device-add-note"]');
  await add.fill('not an ip');
  await add.press('Enter');
  await expect(note).toContainText('not a valid IP address');
  await sheet(f).locator('[data-device-add]').fill('10.192.1.20');
  await sheet(f).locator('[data-device-add]').press('Enter');
  await expect(note).toContainText('already in the list as Master RCP');
  await expect(rows(f)).toHaveCount(2);
  await sheet(f).locator('[data-device-add]').fill('10.192.1.30');
  await sheet(f).locator('[data-device-add]').press('Enter');
  await expect(rows(f)).toHaveCount(3);
  await expect(row(f, LEAF).locator('[data-device-column="base"]')).toHaveText('10.192.1.30');
  await expect(cell(f, LEAF, 'lan1')).toHaveText('10.20.101.202/16');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  expect((await rpcOf(request)('read-plan')).plan.devices.map((device: { id: string }) => device.id)).toContain(LEAF);
  // Several pasted at once are each looked up.
  await row(f, LEAF).locator('[data-action="remove-device"]').click();
  await row(f, RIO).locator('[data-action="remove-device"]').click();
  await expect(rows(f)).toHaveCount(1);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText('10.192.1.30\n10.192.1.10'));
  await sheet(f).locator('[data-device-add]').click();
  await page.keyboard.press((await page.evaluate(() => /Mac/.test(navigator.platform)) ? 'Meta' : 'Control') + '+v');
  await expect(rows(f)).toHaveCount(3);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

test('Clear all cameras asks first, then All cameras deletes every camera on that controller', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  // Jib lives on Master RCP and is also sent on to Downstream RCP.
  const reply = await request.post('/__rpc', { data: { commandId: 'remi-send', value: { receiver: LEAF, items: [{ id: 'direct', kind: 'camera', source: MASTER, key: 'direct', enable: true }] } } });
  expect((await reply.json()).result.results[0].verified).toBe(true);
  await f.locator('[data-action="refresh-all"]').click();
  await expect.poll(() => camerasOn(f, LEAF)).toHaveLength(1);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await makeOurs(page, request, LEAF, 'Jib');
  const clear = clearAll(f, LEAF);

  // A controller that only holds a copy loses the copy, and the camera stays where it lives.
  await expect(clear).toHaveText('Clear all');
  const before = (await fleet(request)).map(device => device.actions.length);
  await clear.click();
  const dialog = f.getByRole('dialog', { name: 'Clear cameras on Downstream RCP?' });
  // Nothing on it was put there outside Hubble, so All cameras is the one that can be chosen.
  await expect(dialog.getByRole('radio', { name: /^Only cameras not set up by Hubble/ })).toBeDisabled();
  await expect(dialog.getByRole('radio', { name: /^All cameras, yours too/ })).toBeChecked();
  await expect(dialog.locator('.hc-device-clear-list')).toContainText('Camera 7’s copy · from Master RCP');
  await expect(dialog.locator('.hc-device-clear-list')).toContainText('Copy removed · Camera 7 stays on Master RCP');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);
  await clear.click();
  await dialog.getByRole('button', { name: 'Clear 1 camera', exact: true }).click();
  await expect(f.locator('[data-hubble-toasts]')).toContainText('All cameras cleared from Downstream RCP');
  await expect.poll(() => camerasOn(f, LEAF)).toEqual([]);
  let after = await fleet(request);
  expect(names(after[2]!)).toEqual([]);
  expect(names(after[1]!)).toEqual(['Jib']);

  // Put the copy back, then clear the controller the camera lives on: the copy goes with it.
  const again = await request.post('/__rpc', { data: { commandId: 'remi-send', value: { receiver: LEAF, items: [{ id: 'direct', kind: 'camera', source: MASTER, key: 'direct', enable: true }] } } });
  expect((await again.json()).result.results[0].verified).toBe(true);
  await f.locator('[data-action="refresh-all"]').click();
  await expect.poll(() => camerasOn(f, LEAF)).toHaveLength(1);
  await clearAll(f, MASTER).click();
  const master = f.getByRole('dialog', { name: 'Clear cameras on Master RCP?' });
  await expect(master).toContainText('With All cameras, Camera 7 also comes off the other RCPs it is on.');
  await master.getByRole('button', { name: 'Clear 1 camera', exact: true }).click();
  await expect(f.locator('[data-hubble-toasts]')).toContainText('All cameras cleared from Master RCP');
  after = await fleet(request);
  expect(names(after[1]!)).toEqual([]);
  expect(names(after[2]!)).toEqual([]);
  expect(names(after[0]!)).toEqual(['Wide']);
  // Nothing is left on Master RCP to clear. Jib is still the project's camera, waiting to be sent to it again.
  await expect(clearAll(f, MASTER)).toHaveCount(0);
  expect((await rpcOf(request)('read-plan')).plan.cameras.map((camera: { name: string }) => camera.name).sort()).toEqual(['Jib', 'Wide']);
});

test('Clear all cameras also clears a copy whose camera can’t be reached, and one nothing imports any more', async ({ page, request }) => {
  const f = await open(page, request);
  const rpc = rpcOf(request);
  const sent = await rpc('remi-send', { receiver: MASTER, items: [{ id: 'wide', kind: 'camera', source: RIO, key: 'wide', enable: true }] });
  expect(sent.results[0].verified).toBe(true);
  // An imported camera that no REMI connection on the controller points at any more.
  await request.post('/__simulate', { data: { addCamera: { device: 1, key: 'stray', row: { Number: '9', Name: 'Stray', Model: 'Cyan - Imported' } } } });
  await f.locator('[data-action="refresh-all"]').click();
  await expect.poll(() => camerasOn(f, MASTER)).toHaveLength(2);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // The RIO the first copy comes from drops off the network.
  const { revision, plan } = await rpc('read-plan');
  Object.assign(plan.devices.find((device: { id: string }) => device.id === RIO), { base: '10.99.99.99', alias: '', address: '10.99.99.99' });
  await rpc('save-plan', { revision, plan });
  await page.reload();
  await expect(rows(f).first()).toBeVisible();
  await clearAll(f, MASTER).click();
  await f.getByRole('dialog').getByRole('radio', { name: /^All cameras, yours too/ }).check();
  await f.getByRole('dialog').getByRole('button', { name: 'Clear 2 cameras', exact: true }).click();
  await expect(f.locator('[data-hubble-toasts]')).toContainText('All cameras cleared from Master RCP', { timeout: 15000 });
  const after = await fleet(request);
  expect(names(after[1]!)).toEqual([]);
  // The camera itself is untouched on its own controller.
  expect(names(after[0]!)).toEqual(['Wide']);
});

// Dec 3, 2026: Clear all on a Gateway took the cameras of the project waiting to be sent to it out of Camera
// Configuration without a word. Clear now asks: only the cameras not set up by Hubble, or all of them, yours too.
test('Clear asks which cameras go: only the ones not set up by Hubble, or all of them, yours too', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  const rpc = rpcOf(request);
  // On Master RCP: Jib, set up by Hubble; a copy of Wide from Stage RIO; and two cameras put there outside Hubble.
  expect((await rpc('remi-send', { receiver: MASTER, items: [{ id: 'wide', kind: 'camera', source: RIO, key: 'wide', enable: true }] })).results[0].verified).toBe(true);
  for (const number of ['11', '12']) await request.post('/__simulate', { data: { addCamera: { device: 1, key: 'old' + number, row: { Number: number, Name: 'Old ' + number, Model: 'Sony - Venice-IP', IP: '10.20.20.' + number, Port: '80', Enabled: '1' } } } });
  await f.locator('[data-action="refresh-all"]').click();
  await expect.poll(() => camerasOn(f, MASTER)).toHaveLength(4);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await makeOurs(page, request, MASTER, 'Wide');
  // And a camera of yours that is only waiting to be sent to Master RCP.
  const { revision, plan } = await rpc('read-plan');
  const jib = plan.cameras.find((camera: { name: string }) => camera.name === 'Jib');
  const { elementKey, ...settings } = jib;
  plan.cameras.push({ ...settings, id: 'new-camera-planned', number: '5', name: 'Planned', ip: '10.20.20.5', isNew: true, pending: true, result: 'Pending', dirty: ['number', 'name', 'model', 'ip'], revision: 0 });
  expect((await rpc('save-plan', { revision, plan })).revision).toBeTruthy();
  await page.reload();
  await expect.poll(() => camerasOn(f, MASTER)).toHaveLength(5);

  await clearAll(f, MASTER).click();
  const dialog = f.getByRole('dialog', { name: 'Clear cameras on Master RCP?' }), list = dialog.locator('.hc-device-clear-list > div');
  await expect(dialog.getByRole('radio', { name: /^Only cameras not set up by Hubble/ })).toBeChecked();
  await expect(list).toHaveText([/2 not set up by Hubble · on Master RCP\s*Deleted from Master RCP/, /Camera 1’s copy · from Stage RIO\s*Stays/, /Cameras 5 and 7 · yours\s*Stays/]);
  const confirm = dialog.locator('[data-hubble-dialog-actions] button').last();
  await expect(confirm).toHaveText('Clear 2 cameras');
  // Choosing the other moves nothing in the dialog: only the words change.
  // Hubble's dialog arrives over 110ms; what must not move is measured once it has landed.
  await dialog.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => undefined))));
  const box = await dialog.boundingBox();
  await dialog.getByRole('radio', { name: /^All cameras, yours too/ }).check();
  // Four are on Master RCP. Camera 5 only waits to be sent to it, so there is nothing of it to delete.
  await expect(confirm).toHaveText('Clear 4 cameras');
  await expect(list).toHaveText([/Deleted from Master RCP/, /Copy removed · Camera 1 stays on Stage RIO/, /Deleted from Master RCP · stays in the project, not sent/]);
  expect(await dialog.boundingBox()).toEqual(box);
  await dialog.getByRole('radio', { name: /^Only cameras not set up by Hubble/ }).check();
  await confirm.click();
  await expect(f.locator('[data-hubble-toasts]')).toContainText('The 2 cameras not set up by Hubble are cleared from Master RCP. Yours stay.', { timeout: 15000 });
  let after = await fleet(request);
  expect(names(after[1]!).sort()).toEqual(['Jib', 'Wide']);
  await expect.poll(() => camerasOn(f, MASTER)).toHaveLength(3);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  expect((await rpc('read-plan')).plan.cameras.map((camera: { name: string }) => camera.name).sort()).toEqual(['Jib', 'Planned', 'Wide', 'Wide']);

  // All cameras, yours too: everything on Master RCP goes from it. No device action takes a camera out of the project
  // (Dec 12, 2026): Jib, which was on it, waits to be sent again, and the camera that was only waiting stays as it was.
  // Until then both left the project.
  await clearAll(f, MASTER).click();
  await expect(dialog.getByRole('radio', { name: /^Only cameras not set up by Hubble/ })).toBeDisabled();
  await expect(confirm).toHaveText('Clear 2 cameras');
  await confirm.click();
  await expect(f.locator('[data-hubble-toasts]')).toContainText('All cameras cleared from Master RCP · Camera 7 waits under Not sent', { timeout: 15000 });
  after = await fleet(request);
  expect(names(after[1]!)).toEqual([]);
  expect(names(after[0]!)).toEqual(['Wide']);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const kept = (await rpc('read-plan')).plan.cameras as { name: string; device: string; elementKey?: string; pending?: boolean }[];
  expect(kept.map(camera => camera.name).sort()).toEqual(['Jib', 'Planned', 'Wide']);
  // Both of the project's cameras that were for Master RCP are still for it, with nothing on it yet.
  expect(kept.filter(camera => camera.device === MASTER).every(camera => !camera.elementKey && camera.pending)).toBe(true);
});

test('finding devices is one line in the toolbar, and a found device lists as a row to add', async ({ page, request }) => {
  const f = await open(page, request);
  await row(f, LEAF).locator('[data-action="remove-device"]').click();
  await expect(rows(f)).toHaveCount(2);
  // The finder's controls sit in the toolbar, and there is no other finder.
  await expect(f.locator('[data-role="scan-bar"] [data-role="scan-range"]')).toHaveCount(1);
  await expect(f.locator('[data-role="scan-bar"] [data-action="scan"]')).toBeVisible();
  await expect(f.locator('[data-action="add-ip"]')).toHaveCount(0);
  await f.locator('[data-device-add]').fill('10.192.1.30');
  await f.locator('[data-device-add]').press('Enter');
  await expect(rows(f)).toHaveCount(3);
  await row(f, LEAF).locator('[data-action="remove-device"]').click();
  // A search lists what it finds as rows in the sheet, each with its own Add, and Add all.
  await choose(f, 'Network range', 'Custom range…');
  await f.getByRole('textbox', { name: 'Custom CIDR range', exact: true }).fill('10.192.1.30/32');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  const found = sheet(f).locator('tr[data-device-found]');
  await expect(found).toHaveCount(1);
  await expect(found).toContainText('CY-RCP-1-30');
  await expect(f.locator('[data-action="add-all-found"]')).toHaveText('Add all 1');
  await found.getByRole('button', { name: /^Add / }).click();
  await expect(rows(f)).toHaveCount(3);
  await expect(found).toHaveCount(0);
});

const openedPages = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).openedPages as string[];

test('a controller’s address opens its own web page: the Base IP is the link, a typed address has a button', async ({ page, request }) => {
  const f = await open(page, request);
  const base = row(f, MASTER).locator('[data-device-column="base"] button');
  await expect(base).toHaveText('10.192.1.20');
  await expect(base).toHaveAttribute('data-hubble-tip', 'Open 10.192.1.20 in Safari');
  await base.click();
  await expect.poll(() => openedPages(request)).toEqual(['10.192.1.20']);
  // The click also picks the row, as any click in it does.
  await expect(row(f, MASTER)).toHaveClass(/hc-device-selected/);

  // A LAN address stays a box to type in. Its button only shows with the pointer or the keyboard in the cell.
  const lan = row(f, RIO).locator('[data-device-column="lan1"]'), opener = lan.locator('button.hc-ip-open');
  await expect(opener).toBeHidden();
  await pick(f, RIO, 'lan1').click();
  await expect.poll(() => keyboardAt(f)).toBe(RIO + ':lan1');
  expect(await openedPages(request)).toEqual(['10.192.1.20']);
  // The cell in use shows it even once the pointer has gone.
  await page.mouse.move(0, 0);
  await expect(opener).toBeVisible();
  await expect(opener).toHaveAttribute('data-hubble-tip', 'Open 10.20.101.200 in Safari');
  await opener.click();
  await expect.poll(() => openedPages(request)).toEqual(['10.192.1.20', '10.20.101.200']);
  // Opening it leaves the keyboard on that cell, and Tab never stops on the button.
  await expect.poll(() => keyboardAt(f)).toBe(RIO + ':lan1');
  await page.keyboard.press('Tab');
  expect(await f.locator('body').evaluate(() => (document.activeElement as HTMLElement)?.className ?? '')).not.toContain('hc-ip-open');

  // The keyboard reaches the link too.
  await row(f, LEAF).locator('[data-device-column="base"] button').focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => openedPages(request)).toEqual(['10.192.1.20', '10.20.101.200', '10.192.1.30']);
  // Nothing was sent to a controller and nothing waits to be.
  await expect(panel(f)).toBeHidden();
  expect((await fleet(request)).flatMap(device => device.actions)).toEqual([]);
});

test('an address that is typed but not sent yet opens the one the device still has, and a browser that won’t open says so', async ({ page, request }) => {
  const f = await open(page, request);
  await typeInCell(cell(f, RIO, 'lan1'), '10.20.101.250/16', null);
  await pick(f, RIO, 'name').click();
  await expect(row(f, RIO).locator('[data-device-column="lan1"]')).toHaveClass(/hc-changed/);
  await row(f, RIO).locator('[data-device-column="lan1"]').hover();
  await row(f, RIO).locator('[data-device-column="lan1"] button.hc-ip-open').click();
  await expect.poll(() => openedPages(request)).toEqual(['10.20.101.200']);

  await request.post('/__simulate', { data: { openPageError: 'The browser could not be opened' } });
  await row(f, MASTER).locator('[data-device-column="base"] button').click();
  await expect(f.locator('[data-hubble-toast-title]').filter({ hasText: 'The browser could not be opened' }).last()).toHaveText('The browser could not be opened');
  expect(await openedPages(request)).toEqual(['10.20.101.200']);
  // The sheet is as it was: the typed address still waits, and the link is still there.
  await expect(cell(f, RIO, 'lan1')).toHaveText('10.20.101.250/16');
  await expect(row(f, MASTER).locator('[data-device-column="base"] button')).toHaveText('10.192.1.20');
});
