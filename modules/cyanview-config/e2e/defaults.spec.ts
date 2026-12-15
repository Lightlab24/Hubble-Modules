import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { choose, oneMoreCamera } from './guide-controls.js';
import { cameraRow, cellEditor, typeInCell } from './sheet-cells.js';
import { addModel, deviceDefault, expectDefault, modelCell, pickModel, typeDefault } from './defaults-cells.js';

// Defaults (0.1.105, asked for Nov 21, 2026): RCPs, RIOs and Gateways numbered separately with gaps,
// names and LAN IPs from %number% patterns, and new cameras named %type% %number% with their address.
const ui = (page: Page) => page.frameLocator('iframe');
const sheet = (f: FrameLocator) => f.locator('[data-role="device-sheet"]');
const rows = (f: FrameLocator) => sheet(f).locator('tr[data-device-row]');
const row = (f: FrameLocator, id: string) => sheet(f).locator('tr[data-device-row="' + id + '"]');
// A Devices cell of Hubble's sheet: it holds its value as text, typed in with Hubble's editor.
const cell = (f: FrameLocator, id: string, field: string) => sheet(f).locator('td[data-hubble-row="' + id + '"][data-hubble-column="' + field + '"]');
const tab = (f: FrameLocator) => f.locator('#hc-defaults');
const box = (f: FrameLocator, name: string) => tab(f).getByRole('textbox', { name, exact: true });
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const named = (scope: Locator, name: string) => cameraRow(scope, name);
const cameraCell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const gridOf = (r: Locator) => r.locator('xpath=ancestor::table[1]');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30';
const rpc = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
type Device = { config: { Camera: Record<string, Record<string, any>> }; actions: Record<string, any>[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const order = (f: FrameLocator) => rows(f).evaluateAll(list => list.map(item => (item as HTMLElement).dataset.deviceRow));
const sections = (f: FrameLocator) => sheet(f).locator('tr[data-device-section]').evaluateAll(list => list.map(item => (item as HTMLElement).dataset.deviceSection));

// Opens on the Devices tab with each controller's addresses read from it.
async function open(page: Page, request: APIRequestContext) {
  // The defaults a new workspace starts with, not the empty ones older specs use.
  await request.post('/__reset', { data: { sample: false, remi: true, defaults: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(rows(f).first()).toBeVisible();
  await f.locator('[data-action="refresh-all"]').click();
  await expect(cell(f, RIO, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await settled(request);
  return f;
}
async function showDefaults(f: FrameLocator) {
  await f.locator('[data-tab="defaults"]').click();
  await expect(tab(f)).toBeVisible();
}
// Types into a box (Hubble's field), or over a cell of the Devices sheet in Hubble's editor, and presses Enter.
async function type(target: Locator, value: string) {
  if (await target.evaluate(element => element.tagName === 'TD')) { await typeInCell(target, value); return; }
  await target.fill(value);
  await target.press('Enter');
}

test('RCPs and RIOs are numbered separately with gaps, and a new number brings the name and LAN IP that follow it', async ({ page, request }) => {
  const f = await open(page, request);
  // Each kind has its own section and numbers: an RCP 1 and a RIO 1.
  expect(await sections(f)).toEqual(['RCP', 'RIO']);
  expect(await order(f)).toEqual([MASTER, LEAF, RIO]);
  await expect(cell(f, MASTER, 'row')).toHaveText('1');
  await expect(cell(f, LEAF, 'row')).toHaveText('2');
  await expect(cell(f, RIO, 'row')).toHaveText('1');
  await expect(sheet(f).locator('tr[data-device-section="RIO"]')).toContainText('Name Cam %number% · LAN IP 10.20.101.1%number%');

  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  // RCP 2's LAN IP is what its number makes, so it follows the new number and waits to be sent. Its name was typed, so it stays.
  await type(cell(f, LEAF, 'row'), '5');
  await expect(cell(f, LEAF, 'row')).toHaveText('5');
  await expect(cell(f, LEAF, 'lan1')).toHaveText('10.20.101.205/16');
  await expect(row(f, LEAF).locator('[data-device-column="lan1"]')).toHaveClass(/hc-changed/);
  await expect(cell(f, LEAF, 'name')).toHaveText('Downstream RCP');
  // A number its kind already has is refused and says whose it is. The RIO can still be 5.
  await type(cell(f, MASTER, 'row'), '5');
  // The refused number stays in its cell as typed, outlined with the reason under it, and the device keeps its own.
  // No toast says it (the owner's rule, Dec 14, 2026).
  await expect(cell(f, MASTER, 'row')).toHaveText('5');
  await expect(cell(f, MASTER, 'row')).toHaveAttribute('data-hubble-cell-invalid', 'true');
  await expect(cell(f, MASTER, 'row')).toHaveAttribute('title', 'RCP 5 is already Downstream RCP');
  await expect(f.locator('[data-hubble-toast]').filter({ hasText: 'RCP 5 is already Downstream RCP' })).toHaveCount(0);
  await expect.poll(async () => (await rpc(request)('read-plan')).plan.devices.find((d: { id: string }) => d.id === MASTER)?.number).toBe(1);
  // A name that fits the pattern renumbers the device, and the LAN IP its old number made follows.
  await type(cell(f, MASTER, 'name'), 'RCP 12');
  await expect(cell(f, MASTER, 'row')).toHaveText('12');
  await expect(cell(f, MASTER, 'lan1')).toHaveText('10.20.101.212/16');
  // Numbers sort within each kind, with gaps.
  await expect.poll(() => order(f)).toEqual([LEAF, MASTER, RIO]);
  // The RIO's LAN IP was set by hand, so a new number leaves it alone.
  await type(cell(f, RIO, 'row'), '5');
  await expect(cell(f, RIO, 'row')).toHaveText('5');
  await expect(cell(f, RIO, 'lan1')).toHaveText('10.20.101.200/16');
  await expect(cell(f, LEAF, 'row')).toHaveText('5');
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  // The saves held behind the first one go out one after another, so the plan is read until the last lands.
  const numbers = async () => Object.fromEntries((await rpc(request)('read-plan')).plan.devices.map((d: { id: string; number: number }) => [d.id, d.number]));
  await expect.poll(numbers).toEqual({ [RIO]: 5, [MASTER]: 12, [LEAF]: 5 });
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // Nothing went to a controller: the address changes wait in Pending sends.
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
  const panel = f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
  if (await panel.isHidden()) await f.locator('#hc-setup [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(panel).toContainText('10.20.101.205/16');
  await expect(panel).toContainText('10.20.101.212/16');
  await page.reload();
  await expect(rows(f).first()).toBeVisible();
  await expect(cell(f, MASTER, 'row')).toHaveText('12');
  await expect.poll(() => order(f)).toEqual([LEAF, MASTER, RIO]);
});

test('a device added by hand takes the next number of its kind and keeps its serial, and its number typed in # brings the name and LAN IP', async ({ page, request }) => {
  const f = await open(page, request);
  await showDefaults(f);
  await typeDefault(f, deviceDefault(f, 'RCP', 'lan'), '10.20.102.2%number%');
  await f.locator('[data-tab="setup"]').click();
  await row(f, LEAF).locator('[data-action="remove-device"]').click();
  await expect(rows(f)).toHaveCount(2);
  await type(cell(f, MASTER, 'row'), '7');
  await sheet(f).getByRole('textbox', { name: 'IP address of a device to add' }).fill('10.192.1.30');
  await sheet(f).getByRole('textbox', { name: 'IP address of a device to add' }).press('Enter');
  await expect(rows(f)).toHaveCount(3);
  // The next RCP after 7 is 8.
  await expect(cell(f, LEAF, 'row')).toHaveText('8');
  // It is not named as it is added (0.9.0), and nothing waits to be sent.
  await expect(cell(f, LEAF, 'name')).toHaveText(LEAF);
  await expect(cell(f, LEAF, 'lan1')).not.toHaveAttribute('data-hubble-cell-not-sent', /.+/);
  // Its own number typed in # is its first naming.
  await type(cell(f, LEAF, 'row'), '8');
  await expect(cell(f, LEAF, 'name')).toHaveText('RCP 8');
  await expect(cell(f, LEAF, 'lan1')).toHaveText('10.20.102.208/16');
  await expect(row(f, LEAF).locator('[data-device-column="lan1"]')).toHaveClass(/hc-changed/);
  await settled(request);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

test('the Defaults tab: + puts a wildcard where the caret is, a pattern that can’t make an address says why, and all of it is saved', async ({ page, request }) => {
  const f = await open(page, request);
  await showDefaults(f);
  // + %number% in the tab's toolbar goes where the caret is in what is being typed, and typing goes on there.
  const chip = tab(f).getByRole('toolbar', { name: 'Defaults tools' }).getByRole('button', { name: 'Insert %number%' });
  await deviceDefault(f, 'RIO', 'name').click();
  await page.keyboard.type('RIO cam');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await chip.click();
  await expect(cellEditor(f)).toHaveValue('RIO %number%cam');
  await expect(cellEditor(f)).toBeFocused();
  await page.keyboard.type(' ');
  await expect(cellEditor(f)).toHaveValue('RIO %number% cam');
  // Nothing is saved until the typing is kept.
  await expect(deviceDefault(f, 'RIO', 'name')).not.toContainText('RIO');
  await page.keyboard.press('Enter');
  await expectDefault(deviceDefault(f, 'RIO', 'name'), 'RIO %number% cam');
  // With nothing being typed, it opens Hubble's editor on the Name or LAN IP cell selected last (Enter moved on to
  // Gateway's) with the wildcard after what it holds. The editor's Undo takes the wildcard out and leaves what the
  // cell holds, as after typing, and Escape leaves the cell as it was.
  await deviceDefault(f, 'RIO', 'name').click();
  await chip.click();
  await expect(cellEditor(f)).toHaveValue('RIO %number% cam%number%');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cellEditor(f)).toHaveValue('RIO %number% cam');
  await chip.click();
  await expect(cellEditor(f)).toHaveValue('RIO %number% cam%number%');
  await page.keyboard.press('Escape');
  await expectDefault(deviceDefault(f, 'RIO', 'name'), 'RIO %number% cam');
  // From the keyboard too: with the keyboard on it, Enter presses it.
  await chip.focus();
  await page.keyboard.press('Enter');
  await expect(cellEditor(f)).toHaveValue('RIO %number% cam%number%');
  for (let typed = 0; typed < 12; typed += 1) await page.keyboard.press('Backspace');
  await expect(cellEditor(f)).toHaveValue('RIO %number%');
  await page.keyboard.press('Enter');
  await expectDefault(deviceDefault(f, 'RIO', 'name'), 'RIO %number%');
  // Straight after typing, with the caret where the typing left it, one Undo takes out the wildcard and not the typing.
  await deviceDefault(f, 'RCP', 'name').click();
  await page.keyboard.type('Cam ');
  await chip.click();
  await expect(cellEditor(f)).toHaveValue('Cam %number%');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(cellEditor(f)).toHaveValue('Cam ');
  await page.keyboard.press('Escape');
  // The same buttons write into the Camera name box while the keyboard is in it, where the cursor is, and %type% goes
  // there from anywhere: it means something in a camera's name alone.
  const cameraName = box(f, 'Camera name');
  await cameraName.fill(' cam');
  await cameraName.evaluate(input => (input as HTMLInputElement).setSelectionRange(0, 0));
  await chip.click();
  await expect(cameraName).toHaveValue('%number% cam');
  await expect(cameraName).toBeFocused();
  await deviceDefault(f, 'RCP', 'mask').click();
  await tab(f).getByRole('button', { name: 'Insert %type%' }).click();
  await expect(cameraName).toHaveValue('%number% cam%type%');
  // The box used last takes %number% once the keyboard has left it, after what it holds.
  await f.locator('[data-role="defaults-note"]').click();
  await chip.click();
  await expect(cameraName).toHaveValue('%number% cam%type%%number%');
  await cameraName.fill('%number% cam');
  await cameraName.press('Enter');

  // A pattern that can't make an address is marked and said on its part's line, and nothing moves.
  const cameras = tab(f).locator('#hc-defaults-cameras'), before = await cameras.boundingBox();
  await typeDefault(f, deviceDefault(f, 'RIO', 'lan'), '10.20.101.123%number%');
  await expect(deviceDefault(f, 'RIO', 'lan')).toHaveAttribute('data-hubble-cell-invalid', 'true');
  await expect(tab(f).locator('[data-role="defaults-device-problems"]')).toContainText('RIOs LAN IP: Put at most two digits beside %number% in an address');
  expect((await cameras.boundingBox())?.y).toBe(before?.y);
  await typeDefault(f, deviceDefault(f, 'RIO', 'lan'), '10.20.101.1%number%');
  await expect(deviceDefault(f, 'RIO', 'lan')).not.toHaveAttribute('data-hubble-cell-invalid', 'true');
  await expect(tab(f).locator('[data-role="defaults-device-problems"]')).toHaveText('');

  // A camera model's row: its type, and a login shown as typed. A new row opens its Camera model list.
  await addModel(f, 'Burano');
  await typeDefault(f, modelCell(f, 'Burano', 'type'), 'BUR');
  await typeDefault(f, modelCell(f, 'Burano', 'password'), 'Burano2026');
  // A model's Camera IP being typed in takes + %number% too, where its caret is.
  await modelCell(f, 'Burano', 'ip').click();
  await page.keyboard.type('10.9.8.1');
  await chip.click();
  await expect(cellEditor(f)).toHaveValue('10.9.8.1%number%');
  await page.keyboard.press('Escape');
  await tab(f).getByLabel('A camera added to a RIO takes the RIO’s number').uncheck();
  // Priority for a new camera starts on Post, the post processor first (Dec 7, 2026).
  const priority = tab(f).getByRole('combobox', { name: 'Priority for a new camera' });
  await expect(priority).toHaveValue('post');
  await priority.selectOption({ label: 'Camera · the camera has priority' });
  // Each change saves on its own, so the plan is read until the last one lands.
  await expect.poll(async () => (await rpc(request)('read-plan')).plan.defaults?.camera?.priority).toBe('camera');
  const plan = (await rpc(request)('read-plan')).plan;
  expect(plan.defaults.devices.RIO).toEqual({ name: 'RIO %number%', lan: '10.20.101.1%number%', mask: '16' });
  expect(plan.defaults.camera).toEqual({ name: '%number% cam', ip: '10.20.100.1%number%', login: 'admin', rioNumber: false, priority: 'camera' });
  expect(plan.cameraLogins).toEqual([{ model: 'Burano', login: '', password: 'Burano2026', type: 'BUR' }]);
  await page.reload();
  await expect(rows(f).first()).toBeVisible();
  await showDefaults(f);
  await expectDefault(deviceDefault(f, 'RIO', 'name'), 'RIO %number%');
  await expectDefault(modelCell(f, 'Burano', 'type'), 'BUR');
  await expectDefault(modelCell(f, 'Burano', 'password'), 'Burano2026');
  // Its Username is empty, so it shows the one every model falls back on.
  await expectDefault(modelCell(f, 'Burano', 'login'), 'admin', false);
  await expect(tab(f).getByLabel('A camera added to a RIO takes the RIO’s number')).not.toBeChecked();
  expect((await fleet(request)).map(device => device.actions.length)).toEqual([0, 0, 0]);
});

// The grid holds the pointer from the first press, so the browser reports a double-click on the grid and not on the
// cell. The page's own boxes read the cell from that report and found none, so a double-click never edited (0.8.3,
// fixed for 0.8.4 on claude/cyanview-fixes). Hubble's sheet finds the cell under the pointer and opens its editor on it.
test('a double-click on a Defaults cell opens Hubble’s editor on it, after its text', async ({ page, request }) => {
  const f = await open(page, request);
  await showDefaults(f);
  const name = deviceDefault(f, 'RIO', 'name'), before = (await name.innerText()).trim();
  expect(before).not.toBe('');
  await name.dblclick();
  await expect(cellEditor(f)).toBeFocused();
  await expect(cellEditor(f)).toHaveValue(before);
  expect(await cellEditor(f).evaluate(input => [(input as HTMLInputElement).selectionStart, (input as HTMLInputElement).selectionEnd])).toEqual([before.length, before.length]);
  await page.keyboard.type(' B');
  await page.keyboard.press('Enter');
  await expect(cellEditor(f)).toBeHidden();
  await expect(name).toHaveText(before + ' B');
  await settled(request);
  expect((await rpc(request)('read-plan')).plan.defaults.devices.RIO.name).toBe(before + ' B');
});

test('a camera gets its type and number in its name, its address and its login; a RIO gives it its own number', async ({ page, request }) => {
  const f = await open(page, request);
  await showDefaults(f);
  await addModel(f, 'Venice-IP');
  await typeDefault(f, modelCell(f, 'Venice-IP', 'type'), 'V2');
  await typeDefault(f, modelCell(f, 'Venice-IP', 'login'), 'operator');
  await typeDefault(f, modelCell(f, 'Venice-IP', 'password'), 'venice1');
  // The RIO becomes RIO 14.
  await f.locator('[data-tab="setup"]').click();
  await type(cell(f, RIO, 'row'), '14');

  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  const list = setup(f).locator('tbody tr[data-id]'), before = await list.count();
  await oneMoreCamera(setup(f));
  await expect(list).toHaveCount(before + 1);
  // It starts with no model (0.6.12). Venice-IP gives it its type, V2, and it has the next number on the list.
  await cameraCell(list.last(), 'model').click({ position: { x: 6, y: 6 } });
  await gridOf(list.last()).press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: 'Venice-IP', exact: true }).click();
  await expect(cameraCell(list.last(), 'name').locator('[data-field]')).toHaveText(/^V2 /);
  const first = await cameraCell(list.last(), 'name').locator('[data-field]').innerText();
  const number = await cameraCell(list.last(), 'number').locator('[data-field]').innerText();
  expect(first).toBe('V2 ' + number);
  const added = named(setup(f), first);
  await expect(cameraCell(added, 'ip').locator('[data-field]')).toHaveText('10.20.100.1' + number.padStart(2, '0'));
  await expect(cameraCell(added, 'login').locator('[data-field]')).toHaveText('operator');
  await expect(cameraCell(added, 'password').locator('[data-field]')).toHaveText('venice1');
  // Choosing the RIO as its Device gives it the RIO's number, and its name and address follow. The RIO's option
  // says what it already carries after its name, so it is found by how its name starts.
  await cameraCell(added, 'source').click();
  await gridOf(added).press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: /^Stage RIO/ }).click();
  await expect(named(setup(f), 'V2 14')).toHaveCount(1);
  // Found by its id from here, since its name is about to be typed over.
  const onRio = setup(f).locator('tbody tr[data-id="' + await named(setup(f), 'V2 14').getAttribute('data-id') + '"]');
  await expect(cameraCell(onRio, 'number').locator('[data-field]')).toHaveText('14');
  await expect(cameraCell(onRio, 'ip').locator('[data-field]')).toHaveText('10.20.100.114');
  // A name typed by hand stays when the number changes; the address still follows.
  await cameraCell(onRio, 'name').click();
  await gridOf(onRio).press('Enter');
  await f.locator('input:focus').fill('Jib');
  await f.locator('input:focus').press('Enter');
  const jib = onRio;
  await expect(cameraCell(jib, 'name').locator('[data-field]')).toHaveText('Jib');
  await cameraCell(jib, 'number').click();
  await gridOf(jib).press('Enter');
  await f.locator('input:focus').fill('15');
  await f.locator('input:focus').press('Enter');
  // The camera was numbered after its RIO, RIO 14, which is here, so Hubble asks before renumbering and re-addressing
  // the RIO too (0.4.0). Left alone, the RIO stays RIO 14.
  const renumber = f.getByRole('dialog', { name: /^Renumber (its|their) RIOs? too\?$/ });
  await expect(renumber).toContainText('14 → 15');
  await expect(renumber).toContainText('One that is here gets its new address as a change that waits under Not sent.');
  await renumber.getByRole('button', { name: 'Leave it', exact: true }).click();
  await expect(renumber).toBeHidden();
  await expect(cameraCell(jib, 'ip').locator('[data-field]')).toHaveText('10.20.100.115');
  await expect(cameraCell(jib, 'name').locator('[data-field]')).toHaveText('Jib');

  // Sent, it reaches the RIO with all of that.
  const panel = f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
  if (await panel.isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await panel.locator('[data-action="send-all-pending"]').click();
  await expect(panel).toContainText('Nothing is waiting to send');
  const sent = async () => Object.values((await fleet(request))[0]!.config.Camera).find(camera => camera.Name === 'Jib');
  await expect.poll(async () => (await sent())?.Number).toBe('15');
  expect((await sent())?.IP).toBe('10.20.100.115');
  expect((await sent())?.Login).toBe('operator');
  expect((await sent())?.Password).toBe('venice1');
});

// Asked for Nov 24, 2026: virtual cameras, such as Cyan - Generic ones made to connect to LiveLab, have no
// address, and a camera had to have one before it could be sent.
test('a camera with no address can be added and sent, and None in a model’s Camera IP gives its cameras none', async ({ page, request }) => {
  const f = await open(page, request);
  await showDefaults(f);
  await addModel(f, 'Venice-IP');
  await typeDefault(f, modelCell(f, 'Venice-IP', 'ip'), 'none');
  await expectDefault(modelCell(f, 'Venice-IP', 'ip'), 'None');
  await typeDefault(f, modelCell(f, 'Venice-IP', 'login'), 'NONE');
  await expectDefault(modelCell(f, 'Venice-IP', 'login'), 'None');
  await expect(tab(f).locator('[data-role="defaults-camera-problems"]')).toHaveText('');
  await expect.poll(async () => (await rpc(request)('read-plan')).plan.cameraLogins?.[0]?.ip).toBe('None');

  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  const list = setup(f).locator('tbody tr[data-id]'), before = await list.count();
  await oneMoreCamera(setup(f));
  await expect(list).toHaveCount(before + 1);
  const added = setup(f).locator('tbody tr[data-id="' + await list.last().getAttribute('data-id') + '"]');
  // It starts with no model (0.6.12).
  await cameraCell(added, 'model').click({ position: { x: 6, y: 6 } });
  await gridOf(added).press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: 'Venice-IP', exact: true }).click();
  const name = await cameraCell(added, 'name').locator('[data-field]').innerText();
  // No address, and it waits to be sent rather than for more typing.
  await expect(cameraCell(added, 'ip').locator('[data-field]')).toHaveText('');
  await expect(cameraCell(added, 'login').locator('[data-field]')).toHaveText('');
  await expect(cameraCell(added, 'sync')).not.toHaveText('Incomplete');
  await cameraCell(added, 'source').click();
  await gridOf(added).press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: /^Stage RIO/ }).click();
  const sentName = await cameraCell(added, 'name').locator('[data-field]').innerText();
  await expect(cameraCell(added, 'ip').locator('[data-field]')).toHaveText('');

  const panel = f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
  if (await panel.isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await panel.locator('[data-action="send-all-pending"]').click();
  await expect(panel).toContainText('Nothing is waiting to send');
  const sent = async () => Object.values((await fleet(request))[0]!.config.Camera).find(camera => camera.Name === sentName);
  await expect.poll(async () => (await sent())?.Model).toBeTruthy();
  expect((await sent())?.IP ?? '').toBe('');
  expect((await sent())?.Login ?? '').toBe('');
  await expect(cameraCell(added, 'sync')).not.toHaveText(/Incomplete|Error|Invalid/);
  expect(name).toBeTruthy();

  // An address that isn't one is still refused, and says why.
  await cameraCell(added, 'ip').click();
  await gridOf(added).press('Enter');
  await f.locator('input:focus').fill('10.20.300');
  await f.locator('input:focus').press('Enter');
  await panel.locator('[data-action="send-all-pending"]').click();
  await expect(cameraCell(added, 'sync')).toHaveText('Invalid IP');
  expect((await sent())?.IP ?? '').toBe('');
});

// Asked for Nov 24, 2026: "add other camera defaults like the FX3 over USB, i should just be able to name it".
test('a USB camera model has a Defaults row that names its cameras, with no address or login to fill', async ({ page, request }) => {
  const f = await open(page, request);
  await showDefaults(f);
  await addModel(f, 'Alpha-USB');
  await typeDefault(f, modelCell(f, 'Alpha-USB', 'type'), 'FX3');
  // A camera on USB has no address or login: those cells can't be changed, say why, and show no fallback.
  for (const column of ['ip', 'login', 'password']) {
    await expect(modelCell(f, 'Alpha-USB', column)).toHaveAttribute('data-hubble-cell-disabled', 'true');
    await expect(modelCell(f, 'Alpha-USB', column)).toHaveText('');
  }
  await expect.poll(async () => (await rpc(request)('read-plan')).plan.cameraLogins).toEqual([{ model: 'Alpha-USB', login: '', password: '', type: 'FX3' }]);

  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  const list = setup(f).locator('tbody tr[data-id]'), before = await list.count();
  await oneMoreCamera(setup(f));
  await expect(list).toHaveCount(before + 1);
  const added = setup(f).locator('tbody tr[data-id="' + await list.last().getAttribute('data-id') + '"]');
  const number = await cameraCell(added, 'number').locator('[data-field]').innerText();
  // Its model becomes the USB one, and the name follows with the row's type.
  await cameraCell(added, 'model').click();
  await gridOf(added).press('Enter');
  const dialog = f.getByRole('dialog', { name: 'Select Camera model' });
  await dialog.getByRole('option', { name: 'Alpha-USB', exact: true }).click();
  await expect(cameraCell(added, 'name').locator('[data-field]')).toHaveText('FX3 ' + number);
  await expect(cameraCell(added, 'sync')).not.toHaveText('Incomplete');
});

// The redesign (Dec 14, 2026): the tab is laid out as Configuration is. The owner's words: "The defaults page has some
// really old zooming, and it has some problems. It's still stuttery. We should really make this look more like
// everything else." Until then it was a form that scrolled as one, with each table's box growing as the table zoomed,
// so a pinch slid the row from under the fingers and pushed everything under the table down the tab at each step.
test('the Defaults tab is a toolbar and a part for each sheet, and a sheet zooms in its own box without moving anything else', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await open(page, request);
  await showDefaults(f);
  // One toolbar of Hubble's, with the wildcards and the page's text size at its end.
  const bar = tab(f).locator(':scope > [data-hubble-strip="toolbar"]');
  await expect(bar).toHaveCount(1);
  await expect(bar.getByRole('button', { name: 'Insert %number%' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Insert %type%' })).toBeVisible();
  await expect(bar.locator('[data-text-size]').getByLabel('Workbook text size value')).toHaveText('13');
  // A line for each part, with its name as the strip's title and its sheet's zoom on it.
  for (const [part, name, zoom] of [['devices', 'Devices', 'defaults-devices'], ['cameras', 'Cameras', 'defaults-camera-models']]) {
    const line = tab(f).locator('[data-part-head="defaults-' + part + '"]');
    await expect(line).toHaveAttribute('data-hubble-strip', 'actions');
    await expect(line.locator('[data-hubble-strip-title]')).toHaveText(name);
    await expect(line.locator('[data-sheet-zoom="' + zoom + '"]')).toContainText('100%');
  }
  // What every new camera gets is on a strip of its own, over the camera models.
  const fields = tab(f).locator('[data-role="defaults-camera-fields"]');
  for (const name of ['Camera name', 'Camera IP', 'Username']) await expect(fields.getByRole('textbox', { name, exact: true })).toBeVisible();
  await expect(fields.getByRole('combobox', { name: 'Priority for a new camera' })).toBeVisible();
  // A table is as wide as its columns, not stretched across the window.
  const devices = tab(f).locator('[data-defaults-table="devices"]'), devicesBox = tab(f).locator('[data-defaults-grid="devices"] .hc-scroll');
  expect((await devices.boundingBox())!.width).toBeLessThan(800);

  // The text size draws both sheets, and Device defaults' box follows its rows.
  const height = (await devicesBox.boundingBox())!.height;
  await bar.locator('[data-text-size]').getByRole('button', { name: 'Increase text size' }).click();
  await expect(bar.locator('[data-text-size]').getByLabel('Workbook text size value')).toHaveText('14');
  await expect.poll(() => deviceDefault(f, 'RCP', 'name').evaluate(element => getComputedStyle(element).fontSize)).toBe('14px');
  await bar.locator('[data-text-size]').getByRole('button', { name: 'Decrease text size' }).click();
  await expect.poll(() => deviceDefault(f, 'RCP', 'name').evaluate(element => getComputedStyle(element).fontSize)).toBe('13px');
  await expect.poll(async () => (await devicesBox.boundingBox())!.height).toBe(height);

  // A pinch over Device defaults (Control-scroll) zooms it about the pointer, in a box that keeps its size: the
  // Cameras line under it does not move at any step, and the row under the pointer is the one it started on.
  const cell = deviceDefault(f, 'RIO', 'lan'), at = (await cell.boundingBox())!, x = at.x + 30, y = at.y + at.height / 2;
  // While the pinch runs Hubble draws the sheet's box as a picture, scaled about the pointer; the sheet's place holds it.
  const place = tab(f).locator('[data-defaults-grid="devices"]');
  expect(await place.evaluate(element => getComputedStyle(element).overflow)).toBe('hidden');
  const line = tab(f).locator('#hc-defaults-cameras'), lineAt = await line.boundingBox(), boxAt = await place.boundingBox();
  const point = await framePoint(page, x, y);
  const under = () => f.locator('body').evaluate((_, at) => { const td = document.elementFromPoint(at.x, at.y)?.closest('td'); return (td?.getAttribute('data-hubble-row') ?? '') + ':' + (td?.getAttribute('data-hubble-column') ?? ''); }, point);
  expect(await under()).toBe('RIO:lan');
  await page.mouse.move(x, y);
  await page.keyboard.down('Control');
  for (let step = 0; step < 12; step += 1) {
    await page.mouse.wheel(0, -10);
    await page.waitForTimeout(30);
    expect(await line.boundingBox()).toEqual(lineAt);
    expect(await place.boundingBox()).toEqual(boxAt);
  }
  await page.keyboard.up('Control');
  await expect(tab(f).locator('[data-sheet-zoom="defaults-devices"]')).not.toContainText('100%');
  // The row under the pointer is still under it. Sideways, a table narrower than its box grows from its left edge, as
  // on every sheet of Hubble's, until it is wider than the box.
  await expect.poll(async () => (await under()).split(':')[0]).toBe('RIO');
  expect(await line.boundingBox()).toEqual(lineAt);
  // At rest the sheet is laid out at its zoom in the same box, larger than it, and scrolls in it.
  await expect.poll(async () => (await devicesBox.boundingBox())?.height).toBe(height);
  expect(await devicesBox.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  // Camera models keeps its own zoom.
  await expect(tab(f).locator('[data-sheet-zoom="defaults-camera-models"]')).toContainText('100%');
  await tab(f).locator('[data-sheet-zoom="defaults-devices"] [data-hubble-sheet-zoom-reset]').click();
  await expect(tab(f).locator('[data-sheet-zoom="defaults-devices"]')).toContainText('100%');
  expect(errors).toEqual([]);
});
// A point of the page, as the module's frame counts it.
async function framePoint(page: Page, x: number, y: number) {
  const frame = (await page.locator('iframe').boundingBox())!;
  return { x: x - frame.x, y: y - frame.y };
}
