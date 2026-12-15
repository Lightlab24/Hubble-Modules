import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { typeInCell } from './sheet-cells.js';
import { oneMoreCamera, pickChoice, pickType } from './guide-controls.js';

// Lens connection is Port 1 or Port 2 on the camera's own RIO, chosen before that RIO is here or answering, and the
// RIO's own connection for that port is found when it is (Nov 19, 2026: "just set one or two on the port, and then
// when it connects, it sets it correctly"; Dec 3, 2026: "get the rio lens connection to 1 or 2 and THEN find the
// exact setting once its online so you're able to preset it"). Real clicks and keys on the preview's simulated RIO,
// and what reaches it is read back.
const ui = (page: Page) => page.frameLocator('iframe');
const cell = (row: Locator, column: string) => row.locator(`[data-column="${column}"]`);
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const blankRows = (f: FrameLocator) => f.locator('tr[data-device-blank]');
const deviceCell = (row: Locator, field: string) => row.locator('td[data-hubble-column="' + field + '"]');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
// Hubble's toasts stack, a failure card above the pill, so a message is found by its words.
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast-title]');
const RIO = 'CY-RIO-1-10', RIO_IP = '10.192.1.10';
type Camera = { Name?: string; LensModel?: string; LensInterface?: { device?: string; port?: string; status?: string } };
const inspect = async (request: APIRequestContext) => (await request.get('/__inspect')).json();
const rioCameras = async (request: APIRequestContext) => Object.values((await inspect(request)).config.Camera as Record<string, Camera>);
const savedText = async (request: APIRequestContext) => JSON.stringify((await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan ?? null);

/** Counts the page's questions to a controller for a list. */
async function countOptions(page: Page) {
  const asked = { count: 0 };
  await page.route('**/__rpc', route => { if (route.request().postDataJSON()?.commandId === 'options') asked.count++; void route.continue(); });
  return asked;
}
async function openList(f: FrameLocator, row: Locator, column: string, grid: Locator) {
  await cell(row, column).click({ position: { x: 6, y: 6 } });
  await grid.press('Enter');
  return f.getByRole('dialog');
}
async function pick(f: FrameLocator, row: Locator, column: string, grid: Locator, option: string | RegExp) {
  const dialog = await openList(f, row, column, grid);
  await dialog.getByRole('option', { name: option, exact: typeof option === 'string' }).first().click();
}
/** A reload opens the page where it was left, with the sheets already expanded. */
async function expandSheets(f: FrameLocator) {
  const expand = f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true });
  if (await expand.isVisible()) await expand.click();
}
async function showPending(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
}

test('a camera on a RIO that isn’t here yet offers Port 1 and Port 2, and the RIO that takes it over gets that port', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, defaults: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // The camera gets a RIO of its own that isn't here yet.
  await f.locator('[data-tab="setup"]').click();
  const grid = setup(f).locator('table[role="grid"]'), rows = setup(f).locator('tbody tr[data-id]');
  await expect(grid).toBeVisible();
  await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(1);
  const id = await rows.first().getAttribute('data-id'), camera = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await pickType(f, camera, 'RIO');
  await expect(cell(camera, 'source')).toHaveText('Cam 1');
  await pick(f, camera, 'lens', grid, 'B4 Generic');
  await expect(cell(camera, 'lens')).toContainText('B4 Generic');

  // Its Lens connection list opens at once with the RIO's two ports, and nothing is asked of any controller.
  const asked = await countOptions(page);
  const started = Date.now();
  const dialog = await openList(f, camera, 'connection', grid);
  for (const port of ['None', 'Port 1', 'Port 2']) await expect(dialog.getByRole('option', { name: port, exact: true })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(500);
  await expect(dialog.getByText('Loading choices…')).toHaveCount(0);
  await dialog.getByRole('option', { name: 'Port 2', exact: true }).click();
  await expect(cell(camera, 'connection')).toHaveText('Port 2');
  await expect.poll(() => savedText(request)).toContain('"lensPort":"Port 2"');
  expect(asked.count).toBe(0);
  await expect(f.locator('[data-hubble-toast]').filter({ hasText: 'controller unavailable' })).toHaveCount(0);
  await page.unroute('**/__rpc');
  expect(await rioCameras(request)).toEqual([]);

  // The real RIO arrives and takes the blank one over. The camera keeps Port 2, and Send finds the RIO's own port 2.
  await f.locator('[data-tab="setup"]').click();
  await typeInCell(deviceCell(blankRows(f).first(), 'base'), RIO_IP);
  await expect(toast(f).filter({ hasText: RIO + ' is now Cam 1.' }).last()).toContainText(RIO + ' is now Cam 1.');
  await f.locator('[data-tab="setup"]').click();
  await expect(cell(camera, 'connection')).toHaveText('Port 2');
  await pick(f, camera, 'model', grid, /Venice-IP/);
  await showPending(f);
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send', { timeout: 15000 });
  await expect.poll(async () => (await rioCameras(request)).map(row => [row.LensModel, row.LensInterface?.port, row.LensInterface?.status])).toEqual([['B4 Generic', '2', 'current']]);
  await expect(cell(camera, 'connection')).toHaveText('Port 2');
});

// A real RIO, held open by the worker as in Hubble, with a camera and a B4 lens already on it.
async function rioCamera(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, live: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-device-add]').fill(RIO_IP);
  await f.locator('[data-device-add]').press('Enter');
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true }).click();
  const group = f.locator('[data-controller="' + RIO + '"]'), row = group.locator('tbody tr[data-id]').first(), grid = group.getByRole('grid');
  const rows = group.locator('tbody tr[data-id]');
  await oneMoreCamera(group);
  await expect(rows).toHaveCount(1);
  if (!(await cell(row, 'model').innerText()).includes('Alpha-USB')) await pick(f, row, 'model', grid, 'Alpha-USB');
  await pick(f, row, 'lens', grid, 'B4 Generic');
  await group.locator('[data-action="send-controller"]').click();
  await expect(cell(row, 'sync')).toHaveText('Verified');
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Online', { timeout: 15000 });
  return { f, group, row, grid };
}

test('an Auto send to a RIO that is off waits, still waits after a reload, and goes when the RIO connects', async ({ page, request }) => {
  const { f, group, row, grid } = await rioCamera(page, request);
  await pickChoice(f, 'Send mode', 'Auto send');
  // The RIO goes off the network: its settings socket and its MQTT link both stop answering.
  await request.post('/__simulate', { data: { unreachable: true } });
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Offline', { timeout: 15000 });
  const before = (await inspect(request)).actions.length;
  const asked = await countOptions(page);

  const started = Date.now();
  const dialog = await openList(f, row, 'connection', grid);
  for (const port of ['None', 'Port 1', 'Port 2']) await expect(dialog.getByRole('option', { name: port, exact: true })).toBeVisible();
  expect(Date.now() - started).toBeLessThan(500);
  await dialog.getByRole('option', { name: 'Port 2', exact: true }).click();
  await expect(cell(row, 'connection')).toHaveText('Port 2');
  // Auto send tried it, and it waits for the RIO. The Sync column says Pending, the word of Hubble's tag in the changed
  // cell (owner decision 61): not Not sent, which the result Pending reads as, and not Waiting.
  await expect(cell(row, 'sync')).toHaveText('Pending', { timeout: 10000 });
  await expect(cell(row, 'connection')).toHaveAttribute('data-hubble-cell-not-sent', 'Pending');
  await expect(toast(f).filter({ hasText: RIO + ' isn’t answering · its changes send when it connects' }).last()).toContainText(RIO + ' isn’t answering · its changes send when it connects');
  await showPending(f);
  await expect(panel(f)).toContainText('Lens connection');
  await expect(panel(f).locator('.hc-pending-status')).toHaveText('Sends when ' + RIO + ' connects');
  await expect(panel(f).locator('[data-pending-send]')).toBeDisabled();
  expect(asked.count).toBe(0);
  await page.unroute('**/__rpc');
  await expect.poll(() => savedText(request)).toContain('"waitingFields":["lensPort"]');
  expect((await inspect(request)).actions).toHaveLength(before);

  // Still waiting after a reload, since what was sent is saved with the row.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expandSheets(f);
  await expect(cell(row, 'sync')).toHaveText('Pending');
  await expect(cell(row, 'connection')).toHaveText('Port 2');
  expect((await inspect(request)).actions).toHaveLength(before);

  // The RIO is back. Its settings socket connects, and the change goes on its own.
  await request.post('/__simulate', { data: { unreachable: false } });
  await expect(toast(f).filter({ hasText: RIO + ' is connected · sending 1 camera that waited for it' }).last()).toContainText(RIO + ' is connected · sending 1 camera that waited for it', { timeout: 10000 });
  // Verified, or In sync once the RIO's own report of the change has been read back (held sockets read it at once).
  await expect(cell(row, 'sync')).toHaveText(/^(Verified|In sync)$/, { timeout: 10000 });
  await expect.poll(async () => (await rioCameras(request)).map(camera => camera.LensInterface?.port)).toEqual(['2']);
  await expect(cell(row, 'connection')).toHaveText('Port 2');
  await expect.poll(() => savedText(request)).not.toContain('waitingFields');
  // Sent once: one connect for the port.
  expect((await inspect(request)).actions.filter((action: unknown) => JSON.stringify(action).includes('"connect"'))).toHaveLength(1);
});

// Owner decision 61, in a camera's row: a change not sent yet, Send not pressed, says Not sent while its RIO answers and
// Pending while it is off, in Sync as in Hubble's tag on the changed cell (as Devices' Sync does for a device), so the row
// never says both words. Sync said Not sent beside the cell's Pending until a send had been tried (the module gate of
// Dec 13, 2026). The words are read, in both views, and nothing goes to the RIO without Send.
test('a change not sent says Pending in Sync while its RIO is off, as Hubble’s tag on its cell does, and Not sent once it is back', async ({ page, request }) => {
  const { f, group, row, grid } = await rioCamera(page, request);
  const id = (await row.getAttribute('data-id'))!;
  const both = async (word: string) => {
    await expect(cell(row, 'connection')).toHaveAttribute('data-hubble-cell-not-sent', word);
    await expect(cell(row, 'sync')).toHaveText(word);
    await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list');
    const all = setup(f).locator('tbody tr[data-id="' + id + '"]');
    await expect(cell(all, 'connection')).toHaveAttribute('data-hubble-cell-not-sent', word);
    await expect(cell(all, 'sync')).toHaveText(word);
    await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  };
  await pick(f, row, 'connection', grid, 'Port 1');
  await both('Not sent');
  const before = (await inspect(request)).actions.length;

  await request.post('/__simulate', { data: { unreachable: true } });
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Offline', { timeout: 15000 });
  await both('Pending');
  await showPending(f);
  await expect(panel(f)).toContainText('Lens connection');

  await request.post('/__simulate', { data: { unreachable: false } });
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Online', { timeout: 15000 });
  await both('Not sent');
  expect((await inspect(request)).actions).toHaveLength(before);
});

test('a Lens connection saved by an earlier version as the RIO’s own name reads Port 1', async ({ page, request }) => {
  const { f, group, row } = await rioCamera(page, request);
  await f.locator('[data-tab="setup"]').click();
  // A camera row as 0.6.1 saved it, before this version: RIO-1-10 : 1 on RIO-1-10 itself.
  const plan = JSON.parse(await savedText(request)), revision = (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result.revision;
  plan.cameras[0].lensPort = RIO.replace(/^CY-/, '') + ' : 1';
  plan.cameras[0].dirty = ['lensPort'];
  plan.cameras[0].pending = true;
  plan.cameras[0].result = 'Pending';
  const written = await (await request.post('/__rpc', { data: { commandId: 'save-plan', value: { revision, plan } } })).json();
  expect(written.error).toBeUndefined();
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  // The Configuration tab came back to All cameras, and the reload reopened that view: the RIO's own sheet is under
  // By controller.
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  await expandSheets(f);
  await expect(cell(row, 'connection')).toHaveText('Port 1');
  await group.locator('[data-action="send-controller"]').click();
  await expect(cell(row, 'sync')).toHaveText('Verified');
  await expect.poll(async () => (await rioCameras(request)).map(camera => camera.LensInterface?.port)).toEqual(['1']);
});

test('two open copies of the page both see the RIO connect, and the change that waited goes once', async ({ page, request }) => {
  const { f, group, row, grid } = await rioCamera(page, request);
  await pickChoice(f, 'Send mode', 'Auto send');
  await request.post('/__simulate', { data: { unreachable: true } });
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Offline', { timeout: 15000 });
  await pick(f, row, 'connection', grid, 'Port 2');
  await expect(cell(row, 'sync')).toHaveText('Pending', { timeout: 10000 });
  await expect.poll(() => savedText(request)).toContain('"waitingFields":["lensPort"]');
  await expect.poll(async () => (await inspect(request)).planSavePending).toBe(0);
  // A second HubDash window on the same Cyanview page.
  const second = await page.context().newPage();
  await second.goto('/');
  const g = ui(second);
  await expect(g.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await g.locator('[data-tab="setup"]').click();
  await pickChoice(g.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  await expandSheets(g);
  const other = g.locator('[data-controller="' + RIO + '"] tbody tr[data-id]').first();
  await expect(cell(other, 'sync')).toHaveText('Pending');

  await request.post('/__simulate', { data: { unreachable: false } });
  // Whichever copy sent it reads Verified; the other follows its save and the RIO's report, and reads In sync or Verified.
  await expect.poll(() => savedText(request), { message: 'the plan saved without the wait', timeout: 10000 }).not.toContain('waitingFields');
  await expect(cell(row, 'sync'), 'first window').toHaveText(/^(Verified|In sync)$/, { timeout: 10000 });
  await expect(cell(other, 'sync'), 'second window').toHaveText(/^(Verified|In sync)$/, { timeout: 10000 });
  await expect(cell(row, 'connection')).toHaveText('Port 2');
  await expect(cell(other, 'connection')).toHaveText('Port 2');
  await expect.poll(async () => (await rioCameras(request)).map(camera => camera.LensInterface?.port)).toEqual(['2']);
  await expect.poll(() => savedText(request)).not.toContain('waitingFields');
  // One copy sent it: one connect for the port.
  expect((await inspect(request)).actions.filter((action: unknown) => JSON.stringify(action).includes('"connect"'))).toHaveLength(1);
  await second.close();
});

test('with no settings socket held, a Send the RIO can’t take waits and goes when the RIO reads Online again', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-device-add]').fill(RIO_IP);
  await f.locator('[data-device-add]').press('Enter');
  await expect(f.locator('#hc-tab-devices')).toHaveAttribute('data-hubble-count', '1');
  await f.locator('[data-tab="setup"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  await expandSheets(f);
  const group = f.locator('[data-controller="' + RIO + '"]'), row = group.locator('tbody tr[data-id]').first(), grid = group.getByRole('grid');
  await oneMoreCamera(group);
  await expect(group.locator('tbody tr[data-id]')).toHaveCount(1);
  if (!(await cell(row, 'model').innerText()).includes('Alpha-USB')) await pick(f, row, 'model', grid, 'Alpha-USB');
  await pick(f, row, 'lens', grid, 'B4 Generic');
  await group.locator('[data-action="send-controller"]').click();
  await expect(cell(row, 'sync')).toHaveText('Verified');
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Online', { timeout: 15000 });

  // Manual: Port 1 waits in Pending sends until Send. The RIO is off when Send is pressed, so it waits for the RIO. Before
  // Send, the change waits for the RIO as well: Hubble's tag on its cell says Pending, and so does Sync.
  await request.post('/__simulate', { data: { unreachable: true } });
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Offline', { timeout: 15000 });
  await pick(f, row, 'connection', grid, 'Port 1');
  await expect(cell(row, 'connection')).toHaveAttribute('data-hubble-cell-not-sent', 'Pending');
  await expect(cell(row, 'sync')).toHaveText('Pending');
  await group.locator('[data-action="send-controller"]').click();
  await expect(cell(row, 'sync')).toHaveText('Pending', { timeout: 10000 });
  await expect(toast(f).filter({ hasText: RIO + ' isn’t answering · its changes send when it connects' }).last()).toContainText(RIO + ' isn’t answering · its changes send when it connects');
  await request.post('/__simulate', { data: { unreachable: false } });
  await expect(group.locator('.hc-controller-header > .hc-status')).toHaveText('Online', { timeout: 15000 });
  await expect(cell(row, 'sync')).toHaveText('Verified', { timeout: 10000 });
  await expect.poll(async () => (await rioCameras(request)).map(camera => camera.LensInterface?.port)).toEqual(['1']);
});

test('with no port to pick, None says Port 1 needs a RIO, and says nothing once the camera is on one', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, defaults: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-tab="setup"]').click();
  const grid = setup(f).locator('table[role="grid"]'), rows = setup(f).locator('tbody tr[data-id]');
  await expect(grid).toBeVisible();
  await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(1);
  const id = await rows.first().getAttribute('data-id'), camera = setup(f).locator('tbody tr[data-id="' + id + '"]');
  await pick(f, camera, 'lens', grid, 'B4 Generic');
  // Asked Dec 14, 2026, of a camera on a Gateway that was offline: "why cant i set it to port 1?", "lets put a
  // little note about that", "in the none field".
  let dialog = await openList(f, camera, 'connection', grid);
  await expect(dialog.getByRole('option')).toHaveCount(1);
  await expect(dialog.getByRole('option').first()).toHaveText('None · Port 1 needs a RIO');
  if (process.env.CYANVIEW_SHOT) await dialog.screenshot({ path: process.env.CYANVIEW_SHOT });
  // Picked, the cell still reads None.
  await dialog.getByRole('option').first().click();
  await expect(cell(camera, 'connection')).toHaveText('None');
  await pickType(f, camera, 'RIO');
  dialog = await openList(f, camera, 'connection', grid);
  for (const port of ['None', 'Port 1', 'Port 2']) await expect(dialog.getByRole('option', { name: port, exact: true })).toBeVisible();
  await expect(dialog.getByText('needs a RIO')).toHaveCount(0);
});
