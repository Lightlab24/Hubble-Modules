import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { chosen, oneMoreCamera, pickChoice } from './guide-controls.js';

// Master RCP as a camera's Source, cameras added to the master automatically, and what a new master takes over.
// The preview's rig: a RIO named Stage RIO with camera Wide, and two RCPs named Master RCP and Downstream RCP.
// Everything here is done with real clicks and keys, and what reaches the simulated controllers is read back.
const ui = (page: Page) => page.frameLocator('iframe');
const matrix = (f: FrameLocator) => f.locator('[data-controller="__all-cameras__"]');
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const named = (scope: Locator, name: string) => scope.locator('tbody tr[data-id]:has(input[data-field="name"][value="' + name + '"])');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const picker = (f: FrameLocator) => f.getByRole('combobox', { name: 'Master RCP', exact: true });
// Auto add is Hubble's switch (0.8.1), which drives the page's own tick.
const auto = (f: FrameLocator) => f.getByRole('switch', { name: 'Auto add' });
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
const pendingCount = (f: FrameLocator) => f.locator('.hc-panel:not([hidden]) [data-action="toggle-pending-sends"]');
const RIO = 'CY-RIO-1-10', FIRST = 'CY-RCP-1-20', SECOND = 'CY-RCP-1-30';
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>> } };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await fleet(request)).find(device => device.config.Product.Serial === serial)!.config.Camera).map(camera => camera.Name).sort();
const savedPlan = async (request: APIRequestContext) => (await (await request.post('/__rpc', { data: { commandId: 'read-plan' } })).json()).result?.plan;

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
  return f;
}
async function pickMaster(f: FrameLocator, name: string) {
  await picker(f).selectOption({ label: name });
}
async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
async function showMatrix(f: FrameLocator) {
  await f.locator('[data-tab="assignment"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Matrix');
  await expect(matrix(f).locator('[role="checkbox"]').first()).toBeVisible();
}
async function choose(f: FrameLocator, r: Locator, column: string, label: string) {
  await cell(r, column).click({ position: { x: 6, y: 6 } });
  await r.locator('xpath=ancestor::table[1]').press('Enter');
  await f.getByRole('dialog').getByRole('option', { name: label, exact: true }).click();
}
// A new camera with no controller, from the count box on Camera Configuration. Returns its row.
async function addCamera(f: FrameLocator) {
  const rows = setup(f).locator('tbody tr[data-id]'), before = await rows.count();
  await oneMoreCamera(setup(f));
  await expect(rows).toHaveCount(before + 1);
  const added = setup(f).locator('tbody tr[data-id="' + await rows.last().getAttribute('data-id') + '"]');
  if (!(await cell(added, 'model').innerText()).includes('Venice-IP')) await choose(f, added, 'model', 'Venice-IP');
  return added;
}
async function sendAll(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await panel(f).locator('[data-action="send-all-pending"]').click();
  await expect(panel(f)).toContainText('Nothing is waiting to send');
}

test('a camera’s Source can be Master RCP before a master exists, and it lands on the master once one is picked', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const camera = await addCamera(f), name = await cell(camera, 'name').locator('input').inputValue();
  await expect(cell(camera, 'source')).toHaveText('Choose source');
  // Master RCP is first in the Source list, and says no master is named yet.
  await cell(camera, 'source').click({ position: { x: 6, y: 6 } });
  await setup(f).locator('table[role="grid"]').press('Enter');
  await expect(f.getByRole('dialog').getByRole('option').first()).toHaveText('Master RCP · not set');
  await f.getByRole('dialog').getByRole('option', { name: 'Master RCP · not set', exact: true }).click();
  await expect(cell(camera, 'source')).toHaveText('Master RCP · not set');
  // It waits with no controller: nothing has been sent anywhere, and it has no page to open.
  await expect(cell(camera, 'source').locator('button.hc-controller-open')).toHaveCount(0);
  expect(await camerasOn(request, SECOND)).toEqual([]);
  // Picking the first master asks nothing, since nothing moves from anywhere, and the camera takes it as its Source.
  await pickMaster(f, 'Downstream RCP');
  await expect(f.getByRole('dialog', { name: /the Master RCP\?$/ })).toHaveCount(0);
  await expect(cell(camera, 'source')).toHaveText('Master RCP · Downstream RCP');
  await expect(cell(camera, 'source').locator('button.hc-controller-open')).toHaveAccessibleName(/Open Downstream RCP at 10\.192\.1\.30/);
  // The REMI Matrix shows where the camera is.
  await showMatrix(f);
  await expect(cell(named(matrix(f), name), 'source')).toHaveText('Downstream RCP');
  // Nothing reached a controller until Send, and then the camera is on the master.
  expect(await camerasOn(request, SECOND)).toEqual([]);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SECOND)).toEqual([name]);
  // It still says Master RCP after a reload.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await showSetup(f);
  await expect(cell(named(setup(f), name), 'source')).toHaveText('Master RCP · Downstream RCP');
});

test('typing Master in a Source cell means the project’s master, and a controller picked by hand stops following it', async ({ page, request }) => {
  const f = await open(page, request);
  await pickMaster(f, 'Downstream RCP');
  await showSetup(f);
  const camera = await addCamera(f);
  await cell(camera, 'source').click({ position: { x: 6, y: 6 } });
  await page.keyboard.type('Master');
  await page.keyboard.press('Enter');
  await expect(cell(camera, 'source')).toHaveText('Master RCP · Downstream RCP');
  // Choosing a controller by name is the camera's own Source again. The first RCP here is itself called Master RCP.
  await choose(f, camera, 'source', 'Master RCP');
  await expect(cell(camera, 'source')).toHaveText('Master RCP');
  await pickMaster(f, 'Not set');
  await expect(cell(camera, 'source')).toHaveText('Master RCP');
});

test('with Auto add on, a camera on a RIO is sent on to the master and a new camera starts on it', async ({ page, request }) => {
  const f = await open(page, request);
  await pickMaster(f, 'Downstream RCP');
  await showMatrix(f);
  const wide = named(matrix(f), 'Wide');
  await expect(cell(wide, 'remiMaster')).toHaveText('None');
  // Off until it is ticked: picking a master alone filled nothing in.
  await expect(auto(f)).not.toBeChecked();
  await auto(f).check();
  // Wide is on Stage RIO with no Master RCP of its own, so it gets the project's, staged like a typed change.
  await expect(cell(wide, 'remiMaster')).toHaveText('Downstream RCP');
  await expect(cell(wide, 'remi:' + SECOND)).toHaveText('Master');
  await expect(pendingCount(f)).toHaveAttribute('data-hubble-count', '1');
  expect(await camerasOn(request, SECOND)).toEqual([]);
  expect((await savedPlan(request)).master).toEqual({ id: SECOND, autoAdd: true });
  // A new camera made with no controller starts with the master as its Source.
  await showSetup(f);
  const camera = await addCamera(f), name = await cell(camera, 'name').locator('input').inputValue();
  await expect(cell(camera, 'source')).toHaveText('Master RCP · Downstream RCP');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SECOND)).toEqual([name, 'Wide'].sort());
  // Kept across a reload.
  await page.reload();
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await expect(auto(f)).toBeChecked();
});

test('a Master RCP chosen for a camera by hand is never replaced by Auto add', async ({ page, request }) => {
  const f = await open(page, request);
  await showMatrix(f);
  const wide = named(matrix(f), 'Wide');
  await choose(f, wide, 'remiMaster', 'Master RCP');
  await expect(cell(wide, 'remiMaster')).toHaveText('Master RCP');
  await pickMaster(f, 'Downstream RCP');
  await auto(f).check();
  await expect(cell(wide, 'remiMaster')).toHaveText('Master RCP');
});

test('changing the master asks first and says what moves; Cancel changes nothing, and Change master stages the moves', async ({ page, request }) => {
  const f = await open(page, request);
  await pickMaster(f, 'Downstream RCP');
  await auto(f).check();
  await showSetup(f);
  const camera = await addCamera(f), name = await cell(camera, 'name').locator('input').inputValue();
  await sendAll(f);
  await expect.poll(() => camerasOn(request, SECOND)).toEqual([name, 'Wide'].sort());
  // One camera has Master RCP as its Source and one is sent on to the master.
  await pickMaster(f, 'Master RCP');
  const dialog = f.getByRole('dialog', { name: /the Master RCP\?$/ });
  await expect(dialog).toContainText('Make Master RCP the Master RCP?');
  await expect(dialog).toContainText('1 camera whose Source is Master RCP moves from Downstream RCP to Master RCP.');
  await expect(dialog).toContainText('1 camera that is sent on to the master is sent on to Master RCP instead.');
  await expect(dialog).toContainText('wait under Not sent until you press Send');
  // Until it is answered nothing has changed, and Cancel leaves it that way.
  await expect(chosen(picker(f))).toHaveText('Downstream RCP');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(chosen(picker(f))).toHaveText('Downstream RCP');
  await expect(cell(named(setup(f), name), 'source')).toHaveText('Master RCP · Downstream RCP');
  expect((await savedPlan(request)).master).toEqual({ id: SECOND, autoAdd: true });
  // Change master: the picker and the cells follow at once, and the controllers only once it is sent.
  await pickMaster(f, 'Master RCP');
  await dialog.getByRole('button', { name: 'Change master', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(chosen(picker(f))).toHaveText('Master RCP');
  await expect(cell(named(setup(f), name), 'source')).toHaveText('Master RCP · Master RCP');
  await expect.poll(async () => (await savedPlan(request)).master).toEqual({ id: FIRST, autoAdd: true });
  expect(await camerasOn(request, SECOND)).toEqual([name, 'Wide'].sort());
  await sendAll(f);
  await expect.poll(() => camerasOn(request, FIRST)).toEqual([name, 'Wide'].sort());
  await expect.poll(() => camerasOn(request, SECOND)).toEqual([]);
});

test('a camera already on a controller can’t follow a master that isn’t named', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  const wide = named(setup(f), 'Wide');
  await choose(f, wide, 'source', 'Master RCP · not set');
  await expect(f.locator('[data-hubble-toast]').last()).toContainText('Pick a Master RCP first');
  await expect(cell(wide, 'source')).toHaveText('Stage RIO');
});
