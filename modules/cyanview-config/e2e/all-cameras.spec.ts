import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { oneMoreCamera, pickChoice, segmentChoice } from './guide-controls.js';
import { editCell } from './sheet-cells.js';

const ui = (page: Page) => page.frameLocator('iframe');
const matrix = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const config = (f: FrameLocator, id: string) => f.locator('[data-controller="' + id + '"]');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
// A camera's row by its name, as its Camera name cell reads.
const named = (scope: Locator, name: string) => scope.locator('xpath=.//tbody/tr[@data-id][.//*[@data-field="name"][normalize-space(.)="' + name + '"]]');
const numbered = (scope: Locator) => scope.locator('xpath=.//tbody/tr[@data-id][.//*[@data-field="name"][starts-with(normalize-space(.),"Camera ")]]');
const row = (f: FrameLocator, name: string) => named(matrix(f), name);
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20', LEAF = 'CY-RCP-1-30', TRUCK = 'CY-RCP-1-40', CART = 'CY-RCP-1-50';
const on = (id: string) => 'remi:' + id;
const circle = (r: Locator, id: string) => cell(r, on(id)).locator('[role="checkbox"]');
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
const line = (f: FrameLocator, id: string) => panel(f).locator('[data-pending-line="' + id + '"]');
const group = (f: FrameLocator, name: string) => panel(f).locator('.hc-pending-camera:has(strong:text-is("' + name + '"))');
const pendingCount = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) [data-action="toggle-pending-sends"]');
// The middle of a circle's cell is the circle, so select the cell from its corner.
// Clicked halfway down its left edge, clear of the circle in its middle. Hubble draws the −, C and
// + fill handles across the selection's lower edge, so a cell's corners can be under one of them
// (the cell below the selection, or the selected cell itself); the middle of its left edge never is.
const select = async (r: Locator, column: string) => {
  const target = cell(r, column), box = (await target.boundingBox())!;
  await target.click({ position: { x: 4, y: box.height / 2 } });
};

const gridOf = (r: Locator) => r.locator('xpath=ancestor::table[1]');

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await showMatrix(f);
  // The page saves once or twice as it opens; a test that rewrites the saved plan waits for those.
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  return f;
}
async function showMatrix(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list');
  await expect(matrix(f).locator('[role="checkbox"]').first()).toBeVisible();
}
// The matrix's Delete still marks a camera for Pending sends. A row's bin clears it from its controller at once.
async function stageDelete(f: FrameLocator, name: string) {
  await showMatrix(f);
  await cell(row(f, name), 'name').click();
  await f.locator('[data-action="delete-controller"][data-id="__camera-setup__"]').click();
  await expect(row(f, name)).toHaveClass(/hc-remove-staged/);
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
// The sheets of each controller: Configuration's Devices part, View › By controller.
async function showConfig(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  const expand = f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true });
  if (await expand.isVisible()) await expand.click();
}
// A device in a list says what it already carries after its name ("Stage RIO · 1 camera", "Master RCP · master"), so a
// choice is found by its name alone or by its name before that. ("Master RCP · Master RCP" is another entry: the project's
// master, whichever device that is.)
const optionNamed = (f: FrameLocator, label: string) => f.getByRole('dialog').getByRole('option', { name: new RegExp('^' + label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '( · master)?( · \\d+ cameras?)?$') }).first();
async function choose(f: FrameLocator, r: Locator, column: string, label: string) {
  await cell(r, column).click();
  await gridOf(r).press('Enter');
  await optionNamed(f, label).click();
}
async function setMaster(f: FrameLocator, name: string, label: string) {
  await showMatrix(f);
  await choose(f, row(f, name), 'remiMaster', label);
}
async function setSource(f: FrameLocator, name: string, label: string) {
  await showSetup(f);
  await choose(f, named(setup(f), name), 'source', label);
  // Since 0.6.12 giving a camera that is on a controller another one asks first (device-swap.spec.ts). These tests
  // move only the camera.
  const ask = f.locator('[role="dialog"]:has(.hc-reassign-review)');
  if (await ask.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
    const only = ask.getByRole('radio', { name: /^Move only camera/ });
    if (await only.count()) await only.check();
    await ask.getByRole('button', { name: /^Move camera/ }).click();
    await expect(ask).toBeHidden();
  }
}
async function showPending(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(panel(f)).toBeVisible();
}
async function sendAll(f: FrameLocator) {
  await showPending(f);
  await panel(f).locator('[data-action="send-all-pending"]').click();
}
// The count box adds a row at the end, named for its number. The Add camera menu it replaced also
// chose a model, so a test that wants one picks it. Since 0.1.105 the default name carries the model's
// type, so the row is found by its id and the name it ends up with is returned.
async function addCamera(f: FrameLocator, scope: Locator, model = 'Venice-IP') {
  const rows = scope.locator('tbody tr[data-id]'), before = await rows.count();
  await oneMoreCamera(scope);
  await expect(rows).toHaveCount(before + 1);
  const added = scope.locator('tbody tr[data-id="' + await rows.last().getAttribute('data-id') + '"]');
  if (!(await cell(added, 'model').innerText()).includes(model)) await choose(f, added, 'model', model);
  await expect(cell(added, 'model')).toContainText(model);
  return await cell(added, 'name').locator('[data-field]').innerText();
}
const settle = (f: FrameLocator) => expect(panel(f)).toContainText('Nothing is waiting to send');
type Device = { config: { Camera: Record<string, Record<string, any>> }; actions: Record<string, any>[] };
async function fleet(request: APIRequestContext) {
  return (await (await request.get('/__inspect')).json()).fleet as Device[];
}
const names = (device: Device) => Object.values(device.config.Camera).map(camera => camera.Name);
const realNames = (device: Device) => Object.values(device.config.Camera).filter(camera => camera.Model !== 'Cyan - Imported').map(camera => camera.Name);
const rpcOf = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
// The page saves as it opens and after reads, so a plan a test writes can meet a newer revision. Under load that
// write was refused and the test went on with nothing changed (Nov 20, 2026). It is written over the newer one,
// since the test's change is the point, and a write that never lands fails the test here.
async function writePlan(request: APIRequestContext, revision: string | null, plan: unknown) {
  const rpc = rpcOf(request);
  for (let attempt = 0, latest = revision; attempt < 5; attempt++, latest = (await rpc('read-plan')).revision) {
    const saved = await rpc('save-plan', { revision: latest, plan });
    if (saved?.revision) return saved;
  }
  throw new Error('The test could not write the plan');
}

test('Configuration is one list of every camera with its settings, its controller and REMI', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await showSetup(f);
  await expect(f.locator('[data-tab="setup"]')).toContainText('Configuration');
  // Devices and the REMI Matrix are parts of this page now: their tabs are gone from the row.
  await expect(f.locator('.hc-tabs [role="tab"]:visible')).toHaveText(['Configuration', 'Panel settings', 'Firmware', 'Support capture', 'Defaults', 'Projects']);
  await expect(setup(f).locator('tbody tr[data-id]')).toHaveCount(2);
  const headings = await setup(f).locator('thead').allInnerTexts().then(text => text.join(' '));
  for (const label of ['Camera name', 'Camera model', 'Username', 'Password', 'Controller', 'Type', 'Device', 'REMI', 'Master RCP', 'Recording status', 'Lens model', 'Sync']) expect(headings).toContain(label);
  // Camera Control Enabled is off this page.
  expect(headings).not.toContain('Control Enabled');
  await expect(cell(named(setup(f), 'Wide'), 'source')).toHaveText('Stage RIO');
  await expect(cell(named(setup(f), 'Jib'), 'source')).toHaveText('Master RCP');
  await expect(cell(named(setup(f), 'Jib'), 'ip').locator('[data-field]')).toHaveText('10.20.20.7');
  await expect(named(setup(f), 'Jib').locator('[data-action="delete-camera-row"]')).toBeVisible();
  // The sheets of each controller are no longer a tab of their own.
  await expect(f.locator('[data-tab="cameras"]')).toHaveCount(0);
  const jib = named(setup(f), 'Jib');
  await cell(jib, 'source').click();
  await gridOf(jib).press('Enter');
  for (const name of ['Stage RIO', 'Master RCP', 'Downstream RCP']) await expect(optionNamed(f, name)).toBeVisible();
  // A device that already carries a camera says so.
  await expect(optionNamed(f, 'Stage RIO')).toHaveText('Stage RIO · 1 camera');
  // A camera already on a controller can move, or come off it: Not set is in its list too (Dec 14, 2026,
  // e2e/take-off-controller.spec.ts). Until then it could not go back to being nowhere, and the list left it out.
  await expect(f.getByRole('dialog').getByRole('option', { name: 'Not set', exact: true })).toHaveCount(1);
});

test('a new camera needs no controller, and choosing its Device then Send creates it there', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const before = (await fleet(request)).map(device => device.actions.length);
  const newName = await addCamera(f, setup(f));
  const added = named(setup(f), newName);
  await expect(cell(added, 'source')).toHaveText('Not set');
  await expect(cell(added, 'sync')).toHaveText('No controller');
  // The Cameras line counts every camera and says how many have no controller yet.
  await expect(f.locator('[data-role="cameras-part-name"]')).toHaveAttribute('data-hubble-count', '2');
  await expect(f.locator('[data-role="cameras-part-summary"]')).toHaveText('1 needs a controller');
  await editCell(cell(added, 'ip').locator('[data-field]'), '10.20.20.42', 'Enter');
  await showPending(f);
  await settle(f);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await showSetup(f);
  await expect(cell(named(setup(f), newName), 'ip').locator('[data-field]')).toHaveText('10.20.20.42');
  await expect(cell(named(setup(f), newName), 'sync')).toHaveText('No controller');
  // It isn't on anything yet, so the worker never sees it.
  expect((await rpcOf(request)('read-plan')).plan.cameras.map((camera: { name: string }) => camera.name)).toEqual(['Wide']);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);

  await setSource(f, newName, 'Downstream RCP');
  await expect(line(f, 'new')).toContainText('Created on Downstream RCP');
  await sendAll(f);
  await settle(f);
  await expect(cell(named(setup(f), newName), 'sync')).toHaveText('Verified');
  const made = Object.values((await fleet(request))[2]!.config.Camera).find(camera => camera.Name === newName)!;
  expect(made.IP).toBe('10.20.20.42');
  await showMatrix(f);
  await expect(cell(row(f, newName), 'source')).toHaveText('Downstream RCP');
});

test('a new camera with no controller yet can be any camera Cyanview supports', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(before + 1);
  const added = named(setup(f), await cell(rows.last(), 'name').locator('[data-field]').innerText());
  await expect(cell(added, 'source')).toHaveText('Not set');
  await cell(added, 'model').click();
  await gridOf(added).press('Enter');
  const dialog = f.getByRole('dialog', { name: 'Select Camera model' });
  // Not just the handful of Sony models the page used to fall back on.
  await expect.poll(() => dialog.getByRole('option').count()).toBeGreaterThan(150);
  for (const brand of ['Sony', 'Canon', 'Panasonic', 'RED', 'ARRI', 'Blackmagic']) await expect(dialog.getByRole('group', { name: brand, exact: true })).toHaveCount(1);
  await expect(dialog.getByRole('option', { name: 'Cyan - Imported', exact: true })).toHaveCount(0);
  await dialog.getByRole('combobox').fill('burano');
  await expect(dialog.getByRole('option')).toHaveText(['Burano']);
  await dialog.getByRole('combobox').press('Enter');
  await expect(cell(added, 'model')).toContainText('Burano');
});

test('a new camera with lens None has no lens change to send, even one saved by an earlier version', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(before + 1);
  const name = await cell(rows.last(), 'name').locator('[data-field]').innerText(), added = () => named(setup(f), name);
  await expect(cell(added(), 'lens')).toHaveText('None');
  for (const column of ['lens', 'connection']) await expect(cell(added(), column)).not.toHaveClass(/hc-changed/);
  await expect(cell(added(), 'name')).toHaveClass(/hc-changed/);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);

  // Earlier versions saved new rows with their lens cells marked as changed.
  const rpc = rpcOf(request), { revision, plan } = await rpc('read-plan');
  const saved = plan.uiState.privateContent.remiView.unassigned.find((row: { name: string }) => row.name === name);
  expect(saved.dirty).not.toContain('lens');
  saved.dirty = [...saved.dirty, 'lens', 'lensPort'];
  await writePlan(request, revision, plan);
  await page.reload();
  await showSetup(f);
  for (const column of ['lens', 'connection']) await expect(cell(added(), column)).not.toHaveClass(/hc-changed/);

  // Picking None again changes nothing, and Send creates the camera with no lens command.
  await cell(added(), 'lens').click();
  await gridOf(added()).press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: 'None', exact: true }).click();
  await expect(cell(added(), 'lens')).not.toHaveClass(/hc-changed/);
  // A new camera has no model until one is chosen (0.6.12), and can't be sent without one.
  await choose(f, added(), 'model', 'Venice-IP');
  await expect(cell(added(), 'lens')).not.toHaveClass(/hc-changed/);
  await editCell(cell(added(), 'ip').locator('[data-field]'), '10.20.20.43', 'Enter');
  await setSource(f, name, 'Downstream RCP');
  await sendAll(f);
  await settle(f);
  await expect(cell(added(), 'sync')).toHaveText('Verified');
  const made = Object.values((await fleet(request))[2]!.config.Camera).find(camera => camera.Name === name)!;
  expect(made.IP).toBe('10.20.20.43');
  expect(JSON.stringify((await fleet(request))[2]!.actions)).not.toContain('lens-');
});

test('Configuration can switch its devices to the sheets of each controller, the tab keeps the view, and a reload keeps it', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await expect(matrix(f)).toBeVisible();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  // Each controller's sheet is in the Devices part, in place of the devices' sheet; the Cameras sheet stays above.
  await expect(f.locator('#hc-part-controllers ' + '[data-controller="' + MASTER + '"]')).toBeVisible();
  await expect(matrix(f).locator('tbody tr[data-id]')).toHaveCount(2);
  await expect(f.locator('[data-role="device-sheet"]')).toBeHidden();
  await expect(f.locator('[data-tab="setup"]')).toHaveAttribute('aria-selected', 'true');
  // The tab, opened again, keeps the view.
  await showSetup(f);
  await expect(config(f, MASTER)).toBeVisible();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list');
  await expect(config(f, MASTER)).toBeHidden();
  await expect(f.locator('[data-role="device-sheet"]')).toBeVisible();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  await expect(config(f, MASTER)).toBeVisible();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await expect(segmentChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller')).toHaveAttribute('aria-checked', 'true');
  await expect(config(f, MASTER)).toBeVisible();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list');
  await expect(matrix(f).locator('tbody tr[data-id]')).toHaveCount(2);
});

test('a page saved on the old Camera Configuration opens on the new one', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const rpc = rpcOf(request), { revision, plan } = await rpc('read-plan');
  plan.uiState.privateContent.tab = 'cameras';
  delete plan.uiState.privateContent.remiView;
  await writePlan(request, revision, plan);
  await page.reload();
  await expect(f.locator('[data-tab="setup"]')).toHaveAttribute('aria-selected', 'true');
  await expect(setup(f).locator('tbody tr[data-id]')).toHaveCount(1);
  await f.locator('[data-tab="setup"]').click();
  await expect(matrix(f).locator('tbody tr[data-id]')).toHaveCount(1);
});

test('the REMI lane lists every camera once with its device, master and a circle per RCP', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await expect(matrix(f).locator('tbody tr[data-id]')).toHaveCount(2);
  const headings = () => matrix(f).locator('thead').allInnerTexts().then(text => text.join(' '));
  for (const label of ['Camera name', 'Device', 'Master RCP', 'REMI', 'Downstream RCP']) expect(await headings()).toContain(label);
  // A RIO is somewhere a camera starts, not somewhere it goes.
  await expect(cell(row(f, 'Wide'), on(RIO))).toHaveCount(0);
  await expect(cell(row(f, 'Wide'), 'source')).toHaveText('Stage RIO');
  await expect(cell(row(f, 'Wide'), 'remiMaster')).toHaveText('None');
  await expect(cell(row(f, 'Jib'), on(MASTER))).toHaveText('Source');
  expect(await circle(row(f, 'Wide'), MASTER).evaluate(element => getComputedStyle(element).borderTopLeftRadius)).toBe('50%');
  // The Device is chosen on the same sheet.
  await cell(row(f, 'Jib'), 'source').click();
  await gridOf(row(f, 'Jib')).press('Enter');
  await expect(f.getByRole('dialog').getByRole('option', { name: 'Downstream RCP', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  // Its own controller isn't offered as its master.
  await cell(row(f, 'Jib'), 'remiMaster').click();
  await f.getByRole('grid').press('Enter');
  await expect(f.getByRole('dialog').getByRole('option', { name: 'Master RCP', exact: true })).toHaveCount(0);
  await expect(f.getByRole('dialog').getByRole('option', { name: 'Downstream RCP', exact: true })).toBeVisible();
  await f.getByRole('grid').press('Escape');

  await showConfig(f);
  const jib = named(config(f, MASTER), 'Jib');
  await expect(cell(jib, 'remiMaster')).toHaveText('None');
  await expect(jib.locator('[data-action="clear-rcp-row"]')).toBeVisible();
  // Camera Control Enabled is off the page.
  await expect(jib.locator('[data-field="controlEnabled"]')).toHaveCount(0);
});

test('a master set on the matrix routes the camera through it to the clicked RCPs', async ({ page, request }) => {
  const f = await open(page, request, { direct: true, extra: true });
  const before = (await fleet(request)).map(device => device.actions.length);
  await setMaster(f, 'Jib', 'Downstream RCP');
  const jib = row(f, 'Jib');
  await expect(cell(jib, 'remiMaster')).toHaveClass(/hc-changed/);
  await expect(cell(jib, 'remiMaster')).toHaveText('Downstream RCP');
  await expect(cell(jib, on(LEAF))).toHaveText('Master');
  await circle(jib, TRUCK).click();
  await expect(circle(jib, TRUCK)).toBeChecked();
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);
  await showPending(f);
  await expect(line(f, 'master')).toContainText('None → Downstream RCP');
  await expect(line(f, on(TRUCK))).toContainText('Off → On');
  await expect(panel(f)).toContainText('Master RCP → Downstream RCP → Truck RCP');
  await sendAll(f);
  await settle(f);
  await expect(cell(jib, 'sync')).toHaveText('Verified');
  const after = await fleet(request);
  expect(names(after[2]!)).toEqual(['Jib']);
  expect(names(after[3]!)).toEqual(['Jib']);
  expect(names(after[4]!)).toEqual([]);

  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await showMatrix(f);
  await expect(cell(row(f, 'Jib'), on(LEAF))).toHaveText('Master');
  await expect(circle(row(f, 'Jib'), TRUCK)).toBeChecked();
  await expect(cell(row(f, 'Jib'), 'remiMaster')).not.toHaveClass(/hc-changed/);
  // A master with nothing after it is still that camera's master.
  await circle(row(f, 'Jib'), TRUCK).click();
  await sendAll(f);
  await settle(f);
  await expect(cell(row(f, 'Jib'), on(LEAF))).toHaveText('Master');
  expect(names((await fleet(request))[3]!)).toEqual([]);
});

test('a RIO camera goes RIO, master, then each RCP, and with no master straight from the RIO', async ({ page, request }) => {
  const f = await open(page, request, { extra: true });
  await setMaster(f, 'Wide', 'Master RCP');
  const wide = row(f, 'Wide');
  await circle(wide, LEAF).click();
  await circle(wide, CART).click();
  await showPending(f);
  await expect(panel(f)).toContainText('Stage RIO → Master RCP → Downstream RCP, Cart RCP');
  await sendAll(f);
  await settle(f);
  let after = await fleet(request);
  expect(names(after[0]!)).toEqual(['Wide']);
  for (const index of [1, 2, 4]) expect(names(after[index]!)).toEqual(['Wide']);
  expect(names(after[3]!)).toEqual([]);
  await showConfig(f);
  await expect(config(f, LEAF).locator('[data-remi-model-source]')).toHaveText('Stage RIO');

  await setMaster(f, 'Wide', 'None');
  await expect(circle(row(f, 'Wide'), MASTER)).not.toBeChecked();
  await expect(line(f, 'master')).toContainText('Master RCP → None');
  await sendAll(f);
  await settle(f);
  after = await fleet(request);
  expect(names(after[1]!)).toEqual([]);
  expect(names(after[2]!)).toEqual(['Wide']);
  expect(names(after[4]!)).toEqual(['Wide']);
});

test('the bin clears a camera from its controller with its copies after a check, and the matrix still marks one for Pending sends', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await circle(row(f, 'Jib'), LEAF).click();
  await sendAll(f);
  await settle(f);
  const before = (await fleet(request)).map(device => device.actions.length);

  await showConfig(f);
  const jib = named(config(f, MASTER), 'Jib');
  await jib.locator('[data-action="clear-rcp-row"]').click();
  const dialog = f.getByRole('dialog');
  await expect(dialog.locator('h3')).toHaveText('Clear camera 7 from Master RCP?');
  await expect(dialog).toContainText('Its REMI copy on Downstream RCP comes off first.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);

  // The matrix's Delete marks it, and the row's bin then keeps it.
  await stageDelete(f, 'Jib');
  await expect(cell(row(f, 'Jib'), 'sync')).toHaveText('Delete');
  await expect(line(f, 'delete')).toContainText('Deleted from Master RCP');
  await expect(line(f, 'delete')).toContainText('REMI copies on Downstream RCP come off first');
  await showConfig(f);
  await expect(jib.locator('[data-action="stage-remove"]')).toHaveAttribute('aria-label', 'Keep camera 7');
  await jib.locator('[data-action="stage-remove"]').click();
  await expect(jib).not.toHaveClass(/hc-remove-staged/);
  await expect(line(f, 'delete')).toHaveCount(0);
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);

  await jib.locator('[data-action="clear-rcp-row"]').click();
  await f.getByRole('dialog').getByRole('button', { name: 'Clear from Master RCP' }).click();
  await expect(jib).toHaveCount(0);
  const after = await fleet(request);
  expect(names(after[1]!)).toEqual([]);
  expect(names(after[2]!)).toEqual([]);
  await showMatrix(f);
  await expect(row(f, 'Jib')).toHaveCount(0);
});

// Nov 20, 2026 the user had hide taken out. Nov 21 they asked for it back as Clear from workspace: an eye on every
// row beside the bin, and a camera it clears is listed under Not set up by Hubble when a read finds it again.
test('every camera row has one bin, right-click offers the same, and it asks where to delete the camera', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await showSetup(f);
  const jib = named(setup(f), 'Jib');
  await expect(jib.locator('td.hc-row-remove button')).toHaveCount(1);
  await expect(jib.locator('[data-action="delete-camera-row"]')).toHaveAttribute('aria-label', 'Delete camera 7');
  await cell(jib, 'name').click({ button: 'right' });
  await expect(f.getByRole('menuitem', { name: 'Clear from workspace' })).toHaveCount(0);
  await f.getByRole('menuitem', { name: 'Delete camera…' }).click();
  // From Hubble only is chosen to begin with, and nothing is sent.
  const ask = f.getByRole('dialog', { name: 'Delete camera 7 · Jib?' });
  await expect(ask.getByRole('radio', { name: /^Delete from Hubble only/ })).toBeChecked();
  await expect(ask).toContainText('It stays on Master RCP, and is listed under Not set up by Hubble.');
  await ask.getByRole('button', { name: 'Delete from Hubble', exact: true }).click();
  await expect(jib).toHaveCount(0);
  expect((await fleet(request)).map(names)).toEqual([['Wide'], ['Jib'], []]);
  await showPending(f);
  await expect(panel(f)).toContainText('Nothing is waiting to send');
});

test('Refresh all clears everything waiting to be sent and shows what the controllers have', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  const before = (await fleet(request)).map(device => device.actions.length);
  await circle(row(f, 'Jib'), LEAF).click();
  await setMaster(f, 'Wide', 'Master RCP');
  await showSetup(f);
  await stageDelete(f, 'Jib');
  await showSetup(f);
  await editCell(cell(named(setup(f), 'Wide'), 'name').locator('[data-field]'), 'Renamed here', 'Enter');
  await showConfig(f);
  const newName = await addCamera(f, config(f, MASTER));
  await showSetup(f);
  await showPending(f);
  await expect(panel(f).locator('.hc-pending-item').first()).toBeVisible();
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);

  await f.locator('[data-action="refresh-all"]').click();
  // Changes that aren’t sent are asked about first (Dec 12, 2026).
  await f.getByRole('dialog', { name: 'Refresh all' }).getByRole('button', { name: /^Refresh and drop/ }).click();
  await settle(f);
  await expect(f.locator('[data-hubble-toasts]')).toContainText('cleared');
  await expect(named(setup(f), 'Jib')).not.toHaveClass(/hc-remove-staged/);
  await expect(named(setup(f), 'Wide')).toHaveCount(1);
  await expect(cell(named(setup(f), 'Wide'), 'name')).not.toHaveClass(/hc-changed/);
  // What was typed for a camera that never reached a controller isn't thrown away.
  await expect(cell(named(setup(f), newName), 'sync')).toHaveText('No controller');
  await showMatrix(f);
  await expect(circle(row(f, 'Jib'), LEAF)).not.toBeChecked();
  await expect(cell(row(f, 'Wide'), 'remiMaster')).toHaveText('None');
  expect((await fleet(request)).map(device => device.actions.length)).toEqual(before);
  await expect(f.locator('.hc-global-foot')).toContainText('All changes verified');
});

test('a controller saved on a LAN address moves to its base address when the page opens', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const rpc = rpcOf(request), { revision, plan } = await rpc('read-plan');
  const device = plan.devices[0];
  expect(device.alias).toMatch(/^10\.20\./);
  device.address = device.alias;
  await writePlan(request, revision, plan);
  await page.reload();
  // Nothing is pressed.
  await expect.poll(async () => (await rpc('read-plan')).plan.devices[0].address, { timeout: 10000 }).toBe(device.base);
  expect((await fleet(request)).map(item => item.actions.length)).toEqual([0, 0, 0]);
});

test('an unfinished REMI refresh is listed in Pending sends and can be dismissed', async ({ page, request }) => {
  const f = await open(page, request);
  await circle(row(f, 'Wide'), MASTER).click();
  await sendAll(f);
  await settle(f);
  // Master RCP drops off the network, then the camera it has a copy of is renamed on its RIO.
  const rpc = rpcOf(request), { revision, plan } = await rpc('read-plan');
  Object.assign(plan.devices.find((device: { id: string }) => device.id === MASTER), { base: '10.99.99.99', alias: '', address: '10.99.99.99' });
  await writePlan(request, revision, plan);
  await page.reload();
  await showSetup(f);
  const name = cell(named(setup(f), 'Wide'), 'name').locator('[data-field]');
  await editCell(name, 'Wide two', 'Enter');
  await sendAll(f);
  const job = panel(f).locator('[data-pending-job]');
  await expect(job).toContainText('Unfinished REMI refresh');
  await expect(job).toContainText('Wide two');
  await job.getByRole('button', { name: /Dismiss/ }).click();
  await expect(job).toHaveCount(0);
  await expect(f.locator('[data-hubble-toasts]')).toContainText('dismissed');
  expect((await rpc('remi-send', { operation: 'jobs' })).jobs).toEqual([]);
});

test('REMI changes staged on a controller are listed in Pending sends, and Refresh all clears them', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  const seed = async () => {
    const rpc = rpcOf(request), { revision, plan } = await rpc('read-plan');
    plan.uiState.privateContent.remiDrafts = { [LEAF]: { drafts: [{ id: 'remove:gone', kind: 'remove', key: 'gone', enable: false, selector: 's', connection: 'c', label: 'FX3 16-35' }], overrides: {} } };
    await writePlan(request, revision, plan);
    await page.reload();
    await showSetup(f);
    await showPending(f);
  };
  await seed();
  const stale = panel(f).locator('[data-pending-remi-line="remove:gone"]');
  await expect(stale).toContainText('FX3 16-35');
  await expect(pendingCount(f)).toHaveAttribute('data-hubble-count', '1');
  await stale.getByRole('button').click();
  await settle(f);
  await seed();
  await f.locator('[data-action="refresh-all"]').click();
  // Changes that aren’t sent are asked about first (Dec 12, 2026).
  await f.getByRole('dialog', { name: 'Refresh all' }).getByRole('button', { name: /^Refresh and drop/ }).click();
  await settle(f);
  await expect(f.locator('.hc-global-foot')).toContainText('All changes verified');
  await page.reload();
  await showSetup(f);
  await showPending(f);
  await settle(f);
});

test('a large delete goes out over one socket per controller', async ({ page, request }) => {
  const f = await open(page, request);
  const rpc = rpcOf(request);
  await showSetup(f);
  for (let index = 0; index < 8; index++) await addCamera(f, setup(f), 'Alpha-USB');
  for (let index = 0; index < 8; index++) await choose(f, numbered(setup(f)).nth(index), 'source', 'Master RCP');
  await sendAll(f);
  await settle(f);
  expect(names((await fleet(request))[1]!)).toHaveLength(8);
  const rows = numbered(setup(f));
  await showMatrix(f);
  const listed = numbered(matrix(f));
  for (let index = 0; index < 8; index++) {
    await cell(listed.nth(index), 'name').click();
    await f.locator('[data-action="delete-controller"][data-id="__camera-setup__"]').click();
  }
  await expect(line(f, 'delete')).toHaveCount(8);
  const inspect = async () => (await (await request.get('/__inspect')).json()) as { opened: number[] };
  const opened = (await inspect()).opened;
  await sendAll(f);
  await settle(f);
  await expect(rows).toHaveCount(0);
  expect(names((await fleet(request))[1]!)).toEqual([]);
  const after = (await inspect()).opened;
  expect(after[1]! - opened[1]!).toBe(1);
  expect((await rpc('read-plan')).plan.cameras.map((camera: { name: string }) => camera.name)).toEqual(['Wide']);
});

test('clearing a copy from its RCP takes its circle off at once, after a check', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await circle(row(f, 'Jib'), LEAF).click();
  await sendAll(f);
  await settle(f);
  await showConfig(f);
  const copy = config(f, LEAF).locator('tbody tr[data-id]').first();
  await cell(copy, 'name').click({ button: 'right' });
  await f.getByRole('menuitem', { name: 'Clear from RCP', exact: true }).click();
  const dialog = f.getByRole('dialog');
  await expect(dialog.locator('h3')).toHaveText('Clear the REMI copy of camera 7 from Downstream RCP?');
  await expect(dialog).toContainText('Its camera stays on Master RCP.');
  expect(names((await fleet(request))[2]!)).toEqual(['Jib']);
  await dialog.getByRole('button', { name: 'Clear from Downstream RCP' }).click();
  await expect(config(f, LEAF).locator('tbody tr[data-id]')).toHaveCount(0);
  expect(names((await fleet(request))[2]!)).toEqual([]);
  expect(names((await fleet(request))[1]!)).toEqual(['Jib']);
  await showMatrix(f);
  await expect(circle(row(f, 'Jib'), LEAF)).not.toBeChecked();
  await settle(f);
});

test('each change can be cancelled, and each camera sent on its own', async ({ page, request }) => {
  const f = await open(page, request, { direct: true, extra: true });
  const wide = row(f, 'Wide'), jib = row(f, 'Jib');
  await circle(jib, LEAF).click();
  await circle(jib, TRUCK).click();
  await circle(wide, MASTER).click();
  await showPending(f);
  await expect(pendingCount(f)).toHaveAttribute('data-hubble-count', '3');
  await line(f, on(TRUCK)).getByRole('button').click();
  await expect(circle(jib, TRUCK)).not.toBeChecked();
  await expect(cell(jib, on(TRUCK))).not.toHaveClass(/hc-changed/);
  await expect(circle(jib, LEAF)).toBeChecked();
  await group(f, '7 · Jib').getByRole('button', { name: 'Send all changes' }).click();
  await expect(cell(jib, 'sync')).toHaveText('Verified');
  await expect(cell(wide, 'sync')).toHaveText('Not sent');
  await group(f, '1 · Wide').getByRole('button', { name: 'Cancel all changes' }).click();
  await expect(circle(wide, MASTER)).not.toBeChecked();
  await settle(f);
  // Pending sends is the same list on Camera Configuration.
  await circle(wide, LEAF).click();
  await showConfig(f);
  await expect(panel(f)).toBeVisible();
  await expect(group(f, '1 · Wide')).toBeVisible();
  await panel(f).locator('[data-action="cancel-all-pending"]').click();
  await settle(f);
});

test('changing a Device moves a camera between controllers and carries its settings', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await setMaster(f, 'Jib', 'Downstream RCP');
  await sendAll(f);
  await settle(f);
  await setSource(f, 'Jib', 'Stage RIO');
  await expect(cell(named(setup(f), 'Jib'), 'source')).toHaveClass(/hc-changed/);
  await expect(line(f, 'source')).toContainText('Master RCP → Stage RIO');
  await expect(line(f, 'source')).toContainText('then deleted from Master RCP');
  await sendAll(f);
  await settle(f);
  const after = await fleet(request);
  const moved = Object.values(after[0]!.config.Camera).find(camera => camera.Name === 'Jib')!;
  expect([moved.Number, moved.IP, moved.Port, moved.Model]).toEqual(['7', '10.20.20.7', '80', 'Sony - Venice-IP']);
  expect(realNames(after[1]!)).toEqual([]);
  expect(names(after[2]!)).toEqual(['Jib']);
  await showMatrix(f);
  await expect(cell(row(f, 'Jib'), 'source')).toHaveText('Stage RIO');
  await expect(cell(row(f, 'Jib'), on(LEAF))).toHaveText('Master');
});

test('a move carries every setting: login, lens, lens axis, connection and camera control', async ({ page, request }) => {
  const f = await open(page, request);
  await showConfig(f);
  const sheet = config(f, MASTER);
  const newName = await addCamera(f, sheet);
  const added = named(sheet, newName);
  const type = async (column: string, value: string) => {
    const input = cell(added, column).locator('[data-field]').first();
    await editCell(input, value, 'Enter');
  };
  await type('ip', '10.20.20.42');
  await type('port', '8080');
  await type('login', 'operator');
  await type('password', 'fixture-pass');
  await choose(f, added, 'lens', 'Tilta - Nucleus-M');
  // A controller only lists its lens connections for a camera it already has.
  await sendAll(f);
  await expect(cell(added, 'sync')).toHaveText('Verified');
  // The camera is on an RCP, so its lens is on another device's port and keeps that device's name.
  await choose(f, added, 'connection', 'RIO-1-10 : 2');
  await sheet.getByRole('button', { name: 'Expand Iris', exact: true }).click();
  await added.locator('[data-lens-axis="iris"] [role="checkbox"]').click();
  for (const [column, value] of [['irisMotor', '7'], ['irisMin', '1.6'], ['irisMax', '22']] as const) await type(column, value);
  await sendAll(f);
  await expect(cell(added, 'sync')).toHaveText('Verified');
  // Camera Control Enabled is off the page; the worker takes it as the Button Matrix gives it.
  const rpc = rpcOf(request);
  await rpc('camera-control-mutate', { mutations: [{ kind: 'camera', controllerId: MASTER, cameraId: await added.getAttribute('data-id'), enabled: true }] });
  await setSource(f, newName, 'Downstream RCP');
  await sendAll(f);
  await settle(f);
  const after = await fleet(request);
  expect(names(after[1]!)).toEqual([]);
  const moved = Object.values(after[2]!.config.Camera).find(camera => camera.Name === newName)!;
  expect([moved.IP, moved.Port, moved.Login, moved.Password, moved.LensModel, moved.LensParams]).toEqual(['10.20.20.42', '8080', 'operator', 'fixture-pass', 'Tilta - Nucleus-M', '7:I:1.6:22']);
  expect(moved.LensInterface.port).toBe('2');
  // Camera Control Enabled goes with it.
  await showConfig(f);
  const movedId = await named(config(f, LEAF), newName).getAttribute('data-id');
  await expect.poll(async () => (await rpc('camera-control-state')).enabled[movedId!]).toBe(true);
});

test('click, keyboard, drag and paste all work on the circles', async ({ page, request }) => {
  const f = await open(page, request, { direct: true, extra: true });
  const wide = row(f, 'Wide'), jib = row(f, 'Jib');
  await select(wide, on(LEAF));
  await f.getByRole('grid').press(' ');
  await expect(circle(wide, LEAF)).toBeChecked();
  await f.getByRole('grid').press('Delete');
  await expect(circle(wide, LEAF)).not.toBeChecked();
  await circle(wide, LEAF).click();
  await select(wide, on(LEAF));
  const handle = (await f.locator('.hubble-spreadsheet-fill-handle[data-fill-mode="copy"]:visible').boundingBox())!, target = (await cell(jib, on(LEAF)).boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(circle(jib, LEAF)).toBeChecked();
  await expect(cell(jib, on(LEAF))).toHaveClass(/hc-changed/);
  if (await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).then(() => true, () => false)) {
    await select(wide, on(LEAF));
    await f.getByRole('grid').press('Meta+c');
    await select(jib, on(TRUCK));
    await f.getByRole('grid').press('Meta+v');
    await expect(circle(jib, TRUCK)).toBeChecked();
  }
});

test('an edit shows at once and a second can follow while the first save is held', async ({ page, request }) => {
  const f = await open(page, request, { extra: true });
  const wide = row(f, 'Wide');
  await request.post('/__simulate', { data: { holdPlanWrites: true } });
  await circle(wide, LEAF).click();
  await expect(circle(wide, LEAF)).toBeChecked();
  await circle(wide, TRUCK).click();
  await expect(circle(wide, TRUCK)).toBeChecked();
  await stageDelete(f, 'Wide');
  await request.post('/__simulate', { data: { releasePlanWrites: true } });
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await showMatrix(f);
  await expect(circle(row(f, 'Wide'), LEAF)).toBeChecked();
  await expect(row(f, 'Wide')).toHaveClass(/hc-remove-staged/);
  await showPending(f);
  await expect(line(f, 'delete')).toBeVisible();
});

test('undo takes back a circle, a master and a delete', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  const jib = row(f, 'Jib');
  await circle(jib, LEAF).click();
  await select(jib, on(LEAF));
  await f.getByRole('grid').press('Meta+z');
  await expect(circle(jib, LEAF)).not.toBeChecked();
  await setMaster(f, 'Jib', 'Downstream RCP');
  await showConfig(f);
  const configured = named(config(f, MASTER), 'Jib');
  await expect(cell(configured, 'remiMaster')).toHaveText('Downstream RCP');
  await cell(configured, 'number').click();
  await config(f, MASTER).locator('[data-action="delete-controller"]').click();
  await expect(configured).toHaveClass(/hc-remove-staged/);
  await cell(configured, 'number').click();
  const grid = gridOf(configured);
  await grid.press('Meta+z');
  await expect(configured).not.toHaveClass(/hc-remove-staged/);
  // Undo belongs to the view the edit was made on.
  await showMatrix(f);
  await cell(row(f, 'Jib'), 'name').click();
  await f.getByRole('grid').press('Meta+z');
  await expect(cell(row(f, 'Jib'), 'remiMaster')).toHaveText('None');
  // The count stays in its place, at 0.
  await expect(pendingCount(f)).toHaveAttribute('data-hubble-count', '0');
});

test('Auto send sends a circle at once, and a master, move or delete waits to be sent', async ({ page, request }) => {
  const f = await open(page, request, { direct: true, extra: true });
  await pickChoice(f, 'Send mode', 'Auto send');
  await circle(row(f, 'Jib'), LEAF).click();
  await expect(cell(row(f, 'Jib'), 'sync')).toHaveText('Verified');
  expect(names((await fleet(request))[2]!)).toEqual(['Jib']);
  await setMaster(f, 'Jib', 'Truck RCP');
  await showPending(f);
  await expect(line(f, 'master')).toBeVisible();
  await stageDelete(f, 'Jib');
  await expect(line(f, 'delete')).toBeVisible();
  const after = await fleet(request);
  expect(names(after[1]!)).toEqual(['Jib']);
  expect(names(after[2]!)).toEqual(['Jib']);
});

test('a setting edited on Configuration is listed with its old value, after a reload too', async ({ page, request }) => {
  const f = await open(page, request);
  await showConfig(f);
  const newName = await addCamera(f, config(f, MASTER));
  await showSetup(f);
  const added = named(setup(f), newName);
  await showPending(f);
  await expect(line(f, 'new')).toContainText('Created on Master RCP');
  const ip = cell(added, 'ip').locator('[data-field]'), port = cell(added, 'port').locator('[data-field]');
  await editCell(ip, '10.20.20.7', 'Enter');
  await sendAll(f);
  await expect(cell(added, 'sync')).toHaveText('Verified');
  await editCell(ip, '10.20.20.42', 'Enter');
  await editCell(port, '8080', 'Enter');
  await expect(line(f, 'setting:ip')).toContainText('10.20.20.7 → 10.20.20.42');
  await line(f, 'setting:ip').getByRole('button').click();
  await expect(ip).toHaveText('10.20.20.7');
  await expect(cell(added, 'ip')).not.toHaveClass(/hc-changed/);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await expect(line(f, 'setting:port')).toContainText('→ 8080');
  await line(f, 'setting:port').getByRole('button').click();
  await settle(f);
  await expect(cell(named(setup(f), newName), 'port').locator('[data-field]')).not.toHaveText('8080');
});

test('an edit saved before this version can be cancelled, and the controller says what it was', async ({ page, request }) => {
  const f = await open(page, request);
  const rpc = rpcOf(request);
  const { revision, plan } = await rpc('read-plan');
  Object.assign(plan.cameras[0], { name: 'Staged long ago', dirty: ['name'], pending: true, result: 'Pending' });
  await writePlan(request, revision, plan);
  await page.reload();
  await showMatrix(f);
  await showPending(f);
  await expect(line(f, 'setting:name')).toContainText('Now Staged long ago');
  await line(f, 'setting:name').getByRole('button').click();
  await expect(row(f, 'Wide')).toHaveCount(1);
  await settle(f);
});

test('a camera added on a controller’s own sheet is listed as new, and its bin takes it away', async ({ page, request }) => {
  const f = await open(page, request);
  await showConfig(f);
  const sheet = config(f, MASTER);
  const newName = await addCamera(f, sheet);
  await named(sheet, newName).locator('[data-action="clear-rcp-row"]').click();
  await expect(named(sheet, newName)).toHaveCount(0);
  await addCamera(f, sheet);
  await showPending(f);
  await line(f, 'new').getByRole('button').click();
  await expect(named(sheet, newName)).toHaveCount(0);
  expect((await fleet(request)).map(names)).toEqual([['Wide'], [], []]);
});

test('a move to a controller that already has that camera number says so, is not sent, and leaves the camera where it was', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await showConfig(f);
  const jib = named(config(f, MASTER), 'Jib');
  // Stage RIO already has a camera 1, so it will refuse this one.
  await editCell(cell(jib, 'number').locator('[data-field]'), '1', 'Enter');
  await setSource(f, 'Jib', 'Stage RIO');
  // Until Dec 12, 2026 the move was sent and Stage RIO refused it. Now the line says why before anything goes.
  await showPending(f);
  await expect(panel(f).locator('.hc-pending-status[data-kind="failed"]')).toContainText('Number 1 is taken on Stage RIO');
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeDisabled();
  await expect(line(f, 'source')).toBeVisible();
  const after = await fleet(request);
  expect(names(after[1]!)).toEqual(['Jib']);
  expect(names(after[0]!)).toEqual(['Wide']);
});

test('a controller that cannot be reached leaves that camera pending and the others go', async ({ page, request }) => {
  const f = await open(page, request, { direct: true, extra: true });
  const rpc = rpcOf(request);
  const { revision, plan } = await rpc('read-plan');
  Object.assign(plan.devices.find((device: { id: string }) => device.id === TRUCK), { base: '10.99.99.99', alias: '', address: '10.99.99.99' });
  await writePlan(request, revision, plan);
  await page.reload();
  await showMatrix(f);
  await circle(row(f, 'Jib'), TRUCK).click();
  await circle(row(f, 'Wide'), MASTER).click();
  await sendAll(f);
  await expect(cell(row(f, 'Wide'), 'sync')).toHaveText('Verified');
  await expect(cell(row(f, 'Jib'), 'sync')).toHaveText('Error');
  await expect(line(f, on(TRUCK)).locator('.hc-pending-status')).toContainText('Cannot reach Truck RCP');
  expect(names((await fleet(request))[1]!).sort()).toEqual(['Jib', 'Wide']);
});

test('while one camera is sending, a queued one can still be cancelled', async ({ page, request }) => {
  const f = await open(page, request, { direct: true });
  await showConfig(f);
  const sheet = config(f, MASTER);
  const newName = await addCamera(f, sheet);
  await editCell(cell(named(sheet, newName), 'ip').locator('[data-field]'), '10.20.20.8', 'Enter');
  await sendAll(f);
  await settle(f);
  for (const name of ['Jib', newName]) await setSource(f, name, 'Stage RIO');
  await request.post('/__simulate', { data: { holdAction: 'new' } });
  await sendAll(f);
  const second = panel(f).locator('.hc-pending-camera:has(strong:has-text("' + newName + '"))');
  await expect(panel(f).locator('.hc-pending-status').first()).toHaveText('Sending…');
  await expect(panel(f).locator('.hc-pending-status').nth(1)).toHaveText('Sends next');
  await second.getByRole('button', { name: 'Cancel all changes' }).click();
  await request.post('/__simulate', { data: { releaseReplies: true } });
  await settle(f);
  const after = await fleet(request);
  expect(realNames(after[1]!)).toEqual([newName]);
  expect(names(after[0]!).sort()).toEqual(['Jib', 'Wide']);
});

test('a camera that needs an offline controller says so and is left out of Send all', async ({ page, request }) => {
  const f = await open(page, request);
  await circle(row(f, 'Wide'), MASTER).click();
  await request.post('/__simulate', { data: { closeBroker: true } });
  await showPending(f);
  await expect(panel(f).locator('.hc-pending-status[data-kind="offline"]')).toContainText('offline', { timeout: 20000 });
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeDisabled();
  await expect(group(f, '1 · Wide').getByRole('button', { name: 'Cancel all changes' })).toBeEnabled();
});

test('copies already sent straight from a RIO show as they are and survive another click', async ({ page, request }) => {
  const f = await open(page, request, { extra: true });
  for (const receiver of [MASTER, LEAF]) {
    const reply = await request.post('/__rpc', { data: { commandId: 'remi-send', value: { receiver, items: [{ id: 'wide', kind: 'camera', source: RIO, key: 'wide', enable: true }] } } });
    expect((await reply.json()).result.results[0].verified).toBe(true);
  }
  await f.locator('[data-action="refresh-all"]').click();
  const wide = row(f, 'Wide');
  await expect(circle(wide, MASTER)).toBeChecked();
  await expect(circle(wide, LEAF)).toBeChecked();
  await expect(cell(wide, 'remiMaster')).toHaveText('None');
  await circle(wide, TRUCK).click();
  await showPending(f);
  await expect(line(f, on(TRUCK))).toBeVisible();
  await expect(line(f, 'route')).toHaveCount(0);
  await expect(pendingCount(f)).toHaveAttribute('data-hubble-count', '1');
});

test('its layout and the open list come back after a reload', async ({ page, request }) => {
  const f = await open(page, request);
  await matrix(f).locator('[data-sort-field="source"]').click();
  await expect(matrix(f).locator('[data-sort-header="source"]')).toHaveAttribute('aria-sort', 'ascending');
  await pickChoice(f.locator('#hc-setup'), 'Layout', 'Cameras in columns');
  await expect(matrix(f).locator('tr[data-setting="source"]')).toBeVisible();
  await showPending(f);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await page.reload();
  await expect(matrix(f).locator('tr[data-setting="source"]')).toBeVisible();
  await expect(panel(f)).toBeVisible();
  await pickChoice(f.locator('#hc-setup'), 'Layout', 'Cameras in rows');
  await expect(matrix(f).locator('[data-sort-header="source"]')).toHaveAttribute('aria-sort', 'ascending');
  await showConfig(f);
  await expect(config(f, RIO).locator('[data-field-header="source"]')).toHaveCount(0);
});

// Since 0.6.12 a copy that leads back to no camera of the project's is listed under Not set up by Hubble, on Camera
// Configuration, and not as a camera of the project's (asked Dec 4, 2026). Clear there stages its removal.
const outsideCopy = (f: FrameLocator, name: string) => f.locator('[data-role="outside"] tbody tr', { hasText: name });
test('a copy whose source is not known yet is listed apart, and Clear then Send takes it off', async ({ page, request }) => {
  const f = await open(page, request);
  const rpc = rpcOf(request);
  const { revision, plan } = await rpc('read-plan');
  plan.cameras.push({ id: 'old-copy', device: MASTER, elementKey: 'copy', number: '5', name: 'Old copy', model: 'Cyan - Imported', modelLabel: 'Cyan - Imported', dirty: [], isNew: false, result: 'In sync' });
  await writePlan(request, revision, plan);
  await page.reload();
  await showMatrix(f);
  await expect(row(f, 'Old copy')).toHaveCount(0);
  await showSetup(f);
  const copy = outsideCopy(f, 'Old copy');
  await expect(copy).toContainText('Copy on Master RCP');
  await expect(copy.getByRole('button', { name: /^Move/ })).toBeDisabled();
  await copy.getByRole('button', { name: /^Clear/ }).click();
  await showPending(f);
  await expect(panel(f).locator('[data-pending-remi-line="remove:copy"]')).toContainText('Remove REMI copy');
  await sendAll(f);
  await settle(f);
  await expect(copy).toHaveCount(0);
});

// Nov 20, 2026: a RIO went off with camera 8 REMI'd from it. Its copy stayed on the Gateway, and once the RIO
// was out of Devices nothing could delete the copy.
test('a copy left on an RCP by a RIO that went off comes off from Pending sends', async ({ page, request }) => {
  const f = await open(page, request);
  await circle(row(f, 'Wide'), MASTER).click();
  await sendAll(f);
  await settle(f);
  expect(names((await fleet(request))[1]!)).toEqual(['Wide']);
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  // The RIO is taken out of Devices, and the copy's source is no longer known.
  const rpc = rpcOf(request);
  const { revision, plan } = await rpc('read-plan');
  plan.devices = plan.devices.filter((device: { id: string }) => device.id !== RIO);
  plan.cameras = plan.cameras.filter((camera: { device: string }) => camera.device !== RIO).map(({ remi: _remi, ...camera }: Record<string, unknown>) => camera);
  await writePlan(request, revision, plan);
  await page.reload();
  // The copy leads back to no camera of the project's, so it is listed under Not set up by Hubble (0.6.12).
  await showSetup(f);
  const copy = outsideCopy(f, 'Wide');
  await expect(copy).toHaveCount(1);
  await expect(copy).toContainText('Copy on Master RCP');
  await copy.getByRole('button', { name: /^Clear/ }).click();
  await sendAll(f);
  await settle(f);
  await expect(copy).toHaveCount(0);
  expect(names((await fleet(request))[1]!)).toEqual([]);
  await expect(f.locator('[data-hubble-toast]').filter({ hasText: 'Refresh' })).toHaveCount(0);
});

test('a camera moves to another controller while its RIO is off, and deleting it from the RIO waits for the RIO', async ({ page, request }) => {
  const f = await open(page, request, { extra: true });
  await setMaster(f, 'Wide', 'Master RCP');
  await circle(row(f, 'Wide'), LEAF).click();
  await sendAll(f);
  await settle(f);
  let devices = await fleet(request);
  expect(names(devices[1]!)).toEqual(['Wide']);
  expect(names(devices[2]!)).toEqual(['Wide']);

  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await setSource(f, 'Wide', 'Truck RCP');
  await showPending(f);
  await expect(line(f, 'source').locator('.hc-pending-status')).toContainText('Stage RIO is offline. The camera moves now', { timeout: 20000 });
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeEnabled();
  await sendAll(f);
  await expect(line(f, 'delete')).toContainText('Deleted from Stage RIO', { timeout: 20000 });
  // The move is done once the RIO's delete is the only thing left, and it says why it waits.
  await expect(panel(f).locator('.hc-pending-status')).toHaveText(['Waits until Stage RIO is back online'], { timeout: 20000 });
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeDisabled();

  // Created on Truck RCP with its settings, and REMI'd again the same way: through Master RCP to Downstream RCP.
  devices = await fleet(request);
  const moved = Object.values(devices[3]!.config.Camera).find(camera => camera.Name === 'Wide')!;
  expect([moved.Number, moved.IP, moved.Port, moved.Model]).toEqual(['1', '10.20.20.1', '80', 'Sony - Venice-IP']);
  expect(Object.values(devices[1]!.config.Camera).map(camera => camera.Interface?.device)).toEqual(['(D)cy-rcp-1-40']);
  expect(Object.values(devices[2]!.config.Camera).map(camera => camera.Interface?.device)).toEqual(['(D)cy-rcp-1-20']);
  // The RIO is off, so it still has the camera.
  expect(realNames(devices[0]!)).toEqual(['Wide']);
  await showMatrix(f);
  await expect(row(f, 'Wide')).toHaveCount(1);
  await expect(cell(row(f, 'Wide'), 'source')).toHaveText('Truck RCP');
  await expect(cell(row(f, 'Wide'), 'remiMaster')).toHaveText('Master RCP');
  await expect(circle(row(f, 'Wide'), LEAF)).toBeChecked();
  await showSetup(f);
  await expect(named(setup(f), 'Wide')).toHaveCount(1);
  await showConfig(f);
  await expect(named(config(f, RIO), 'Wide')).toHaveCount(0);

  // A reload keeps the camera out of the sheets and its delete waiting. The page is drawn once its saved place is read.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(f.locator('#hc-part-controllers')).toBeVisible();
  await showPending(f);
  await expect(line(f, 'delete')).toContainText('Deleted from Stage RIO');
  await showMatrix(f);
  await expect(row(f, 'Wide')).toHaveCount(1);

  // Back online, the delete goes when it is sent.
  await request.post('/__simulate', { data: { power: { device: 0, on: true } } });
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeEnabled({ timeout: 20000 });
  await sendAll(f);
  await settle(f);
  devices = await fleet(request);
  expect(realNames(devices[0]!)).toEqual([]);
  expect(realNames(devices[3]!)).toEqual(['Wide']);
});

test('a camera deleted while its RIO is off loses its copies now, and Cancel puts it back', async ({ page, request }) => {
  const f = await open(page, request);
  await circle(row(f, 'Wide'), MASTER).click();
  await sendAll(f);
  await settle(f);
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await cell(row(f, 'Wide'), 'name').click();
  await f.locator('[data-action="delete-controller"][data-id="__camera-setup__"]').click();
  await showPending(f);
  await expect(line(f, 'delete').locator('.hc-pending-status')).toContainText('Stage RIO is offline. Its REMI copies come off now', { timeout: 20000 });
  await sendAll(f);
  await expect(panel(f).locator('.hc-pending-status')).toHaveText(['Waits until Stage RIO is back online'], { timeout: 20000 });
  expect(names((await fleet(request))[1]!)).toEqual([]);
  await expect(row(f, 'Wide')).toHaveCount(0);
  // Cancel keeps it on the RIO, so it is back in the sheets, without its copy.
  await group(f, '1 · Wide').getByRole('button', { name: 'Cancel all changes' }).click();
  await expect(row(f, 'Wide')).toHaveCount(1);
  await expect(circle(row(f, 'Wide'), MASTER)).not.toBeChecked();
  await settle(f);
});

test('a circle can come off while the RIO it starts from is off', async ({ page, request }) => {
  const f = await open(page, request);
  await circle(row(f, 'Wide'), MASTER).click();
  await sendAll(f);
  await settle(f);
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await circle(row(f, 'Wide'), MASTER).click();
  await showPending(f);
  await expect(line(f, on(MASTER)).locator('.hc-pending-status')).toContainText('Its REMI copies can still come off', { timeout: 20000 });
  await sendAll(f);
  await settle(f);
  expect(names((await fleet(request))[1]!)).toEqual([]);
  // Putting a copy back needs the RIO, since it comes straight from it.
  await circle(row(f, 'Wide'), MASTER).click();
  await expect(line(f, on(MASTER)).locator('.hc-pending-status')).toHaveText('Won’t send while Stage RIO is offline. Master RCP takes its copy straight from Stage RIO');
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeDisabled();
});

// Nov 23, 2026: cameras 12 and 13 were on RIOs that were off, with their copies on the Gateway as Master RCP.
// A circle for another RCP waited for the RIO, though that copy comes from the Gateway, which still had them.
test('a copy from the Master RCP goes ahead while the RIO the camera is on is off', async ({ page, request }) => {
  const f = await open(page, request);
  await setMaster(f, 'Wide', 'Master RCP');
  await sendAll(f);
  await settle(f);
  expect(names((await fleet(request))[1]!)).toEqual(['Wide']);
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await circle(row(f, 'Wide'), LEAF).click();
  await showPending(f);
  await expect(line(f, on(LEAF)).locator('.hc-pending-status')).toHaveText('Stage RIO is offline. Downstream RCP gets its copy from Master RCP, so it can still be sent.', { timeout: 20000 });
  await expect(line(f, on(LEAF)).locator('.hc-pending-status')).toHaveAttribute('data-kind', 'offline');
  await expect(panel(f).locator('[data-action="send-all-pending"]')).toBeEnabled();
  await sendAll(f);
  await settle(f);
  const devices = await fleet(request);
  // Made on Downstream RCP from Master RCP's copy. The RIO is never asked, and keeps its camera.
  expect(names(devices[2]!)).toEqual(['Wide']);
  expect(Object.values(devices[2]!.config.Camera).map(camera => camera.Interface?.device)).toEqual(['(D)cy-rcp-1-20']);
  expect(realNames(devices[0]!)).toEqual(['Wide']);
  await expect(cell(row(f, 'Wide'), 'remiMaster')).toHaveText('Master RCP');
  await expect(circle(row(f, 'Wide'), LEAF)).toBeChecked();
  await expect(cell(row(f, 'Wide'), 'sync')).not.toContainText('Error');
});
