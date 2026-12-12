import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { choose, oneMoreCamera, pickChoice } from './guide-controls.js';
import { editCell } from './sheet-cells.js';

// Asked for Dec 4, 2026: "there's no way to default them right? how do we do that". A camera name pattern only
// names new cameras, so Defaults has Rename cameras to this pattern: a review of every camera whose name the
// pattern would change, each ticked, that renames the ticked ones as typed name edits would. Driven with real
// clicks against the simulated controllers.
const ui = (page: Page) => page.frameLocator('iframe');
const tab = (f: FrameLocator) => f.locator('#hc-defaults');
const box = (f: FrameLocator, name: string) => tab(f).getByRole('textbox', { name, exact: true });
const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const names = (f: FrameLocator) => setup(f).locator('tbody tr[data-id] [data-field="name"]');
const review = (f: FrameLocator) => f.locator('[role="dialog"]:has(.hc-rename-review)');
const reviewRow = (f: FrameLocator, text: string) => review(f).locator('.hc-rename-list > label', { hasText: text });
const done = (f: FrameLocator) => tab(f).locator('[data-role="camera-renames-done"]');
const RIO = 'CY-RIO-1-10', MASTER = 'CY-RCP-1-20';
const rpc = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
type Device = { config: { Camera: Record<string, Record<string, any>> }; actions: Record<string, any>[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
// The names each simulated controller holds: the Stage RIO, the Master RCP and the Downstream RCP.
const heldNames = async (request: APIRequestContext) => (await fleet(request)).map(device => Object.values(device.config.Camera).map(camera => camera.Name));
const savedNames = async (request: APIRequestContext) => {
  const plan = (await rpc(request)('read-plan')).plan;
  return [...plan.cameras, ...(plan.uiState?.privateContent?.remiView?.unassigned ?? [])].filter((camera: any) => !camera.remi).map((camera: any) => camera.name).sort();
};

// The Stage RIO has one camera, Wide (a Venice-IP, number 1). Two more are added on Camera Configuration with no
// Source; their names come from the pattern, %type% %number%, before Venice-IP has a type, so Venice-IP 2 and 3.
// Then Venice-IP is given the type V2 on Defaults, and none of the three has the name the pattern gives now.
async function open(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { sample: false, remi: true, defaults: true } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
  await expect(names(f)).toHaveCount(1);
  await oneMoreCamera(setup(f));
  await oneMoreCamera(setup(f));
  await expect(names(f)).toHaveCount(3);
  // A new camera has no model until one is chosen (0.6.12). Chosen, its name follows the pattern.
  for (const index of [1, 2]) {
    await setup(f).locator('tbody tr[data-id]').nth(index).locator('[data-column="model"]').click({ position: { x: 6, y: 6 } });
    await setup(f).locator('table[role="grid"]').press('Enter');
    await f.getByRole('dialog').getByRole('option', { name: 'Venice-IP', exact: true }).click();
  }
  await expect.poll(() => names(f).evaluateAll(list => list.map(name => (name as HTMLElement).innerText.trim()))).toEqual(['Wide', 'Venice-IP 2', 'Venice-IP 3']);
  await f.locator('[data-tab="defaults"]').click();
  await expect(tab(f)).toBeVisible();
  await tab(f).getByRole('button', { name: 'Add a camera model' }).click();
  await choose(tab(f), 'Camera model 1', 'Venice-IP');
  await type(box(f, '%type% for Venice-IP'), 'V2');
  await settled(request);
  return f;
}
async function type(input: Locator, value: string) {
  await editCell(input, value, 'Enter');
}
async function pendingSends(f: FrameLocator) {
  const panel = f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
  if (await panel.isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(panel).toBeVisible();
  return panel;
}

test('the review lists each camera the pattern renames, an unticked one keeps its name, and the rest wait in Pending sends until Send', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(box(f, 'Camera name')).toHaveValue('%type% %number%');
  await tab(f).getByRole('button', { name: 'Rename cameras to this pattern…' }).click();
  await expect(review(f)).toBeVisible();
  await expect(review(f).locator('h3')).toHaveText('Rename cameras to %type% %number%?');
  await expect(review(f)).toContainText('3 cameras would get a new name.');
  await expect(review(f).locator('.hc-rename-list > label')).toHaveCount(3);
  await expect(reviewRow(f, 'Stage RIO · 1')).toContainText('Wide');
  await expect(reviewRow(f, 'Stage RIO · 1').locator('.hc-after')).toHaveText('V2 1');
  await expect(reviewRow(f, '· 2').locator('.hc-rename-where')).toHaveText('No Source yet · 2');
  await expect(reviewRow(f, '· 2').locator('.hc-after')).toHaveText('V2 2');
  await expect(reviewRow(f, '· 3').locator('.hc-after')).toHaveText('V2 3');
  await expect(review(f)).toContainText('The new names wait under Not sent until you press Send.');
  await expect(review(f)).toContainText('2 cameras that aren’t on a controller yet are renamed here, with nothing to send.');
  // Hubble's dialog starts on its first box (All), and Rename is its last action.
  const confirm = review(f).getByRole('button', { name: 'Rename 3 cameras' });
  await expect(confirm).toBeEnabled();
  await expect(review(f).locator('[data-camera-rename-all]')).toBeFocused();

  // Each starts ticked. Unticking one says so on the button and on All; ticking All again takes them all.
  const all = review(f).locator('[data-camera-rename-all]');
  await expect(all).toBeChecked();
  await reviewRow(f, '· 3').locator('input').uncheck();
  await expect(review(f).getByRole('button', { name: 'Rename 2 cameras' })).toBeEnabled();
  await expect(all).not.toBeChecked();
  expect(await all.evaluate(input => (input as HTMLInputElement).indeterminate)).toBe(true);
  // All, partly ticked, ticks every camera; again, it unticks them all.
  await all.check();
  await expect(review(f).getByRole('button', { name: 'Rename 3 cameras' })).toBeEnabled();
  await expect(reviewRow(f, '· 3').locator('input')).toBeChecked();
  await all.uncheck();
  await expect(review(f).getByRole('button', { name: 'Rename 0 cameras' })).toBeDisabled();
  await expect(reviewRow(f, 'Stage RIO · 1').locator('input')).not.toBeChecked();
  await all.check();
  await expect(review(f).getByRole('button', { name: 'Rename 3 cameras' })).toBeEnabled();
  await reviewRow(f, '· 3').locator('input').uncheck();
  await review(f).getByRole('button', { name: 'Rename 2 cameras' }).click();
  await expect(review(f)).toBeHidden();
  await expect(done(f)).toContainText('2 cameras renamed. The new names wait under Not sent.');
  await expect(done(f).getByRole('button', { name: 'Undo' })).toBeFocused();

  // Renamed as typed names are: on the sheet at once, saved, and Wide's waits in Pending sends while its RIO
  // still has the old name.
  await f.locator('[data-tab="setup"]').click();
  await expect.poll(() => names(f).evaluateAll(list => list.map(name => (name as HTMLElement).innerText.trim()))).toEqual(['V2 1', 'V2 2', 'Venice-IP 3']);
  await settled(request);
  expect(await savedNames(request)).toEqual(['V2 1', 'V2 2', 'Venice-IP 3']);
  expect((await heldNames(request))[0]).toEqual(['Wide']);
  const panel = await pendingSends(f);
  await expect(panel).toContainText('Wide → V2 1');
  await panel.locator('[data-action="send-all-pending"]').click();
  await expect(panel).toContainText('Nothing is waiting to send');
  await expect.poll(async () => (await heldNames(request))[0]).toEqual(['V2 1']);
  // Nothing else went to the RIO: the two cameras with no Source aren't on it.
  expect(Object.keys((await fleet(request))[0]!.config.Camera)).toHaveLength(1);
});

test('Undo takes back names not sent yet, so nothing is left in Pending sends', async ({ page, request }) => {
  const f = await open(page, request);
  await tab(f).getByRole('button', { name: 'Rename cameras to this pattern…' }).click();
  await review(f).getByRole('button', { name: 'Rename 3 cameras' }).click();
  await expect(done(f)).toContainText('3 cameras renamed.');
  await settled(request);
  expect(await savedNames(request)).toEqual(['V2 1', 'V2 2', 'V2 3']);
  await done(f).getByRole('button', { name: 'Undo' }).click();
  await expect(done(f)).toHaveCount(0);
  await expect(f.locator('[data-hubble-toast-title]').filter({ hasText: '3 cameras back to their old names' }).last()).toHaveText('3 cameras back to their old names');
  await settled(request);
  expect(await savedNames(request)).toEqual(['Venice-IP 2', 'Venice-IP 3', 'Wide']);
  await f.locator('[data-tab="setup"]').click();
  await expect.poll(() => names(f).evaluateAll(list => list.map(name => (name as HTMLElement).innerText.trim()))).toEqual(['Wide', 'Venice-IP 2', 'Venice-IP 3']);
  const panel = await pendingSends(f);
  await expect(panel).toContainText('Nothing is waiting to send');
  expect((await fleet(request))[0]!.actions.filter(action => JSON.stringify(action).includes('V2'))).toHaveLength(0);
});

test('in Auto send the names go to the controller at once, a REMI copy follows its camera, and Undo sends the old name back', async ({ page, request }) => {
  const f = await open(page, request);
  // Wide is REMI'd to the Master RCP, which then holds a copy of it named after it.
  await pickChoice(f, 'Send mode', 'Auto send');
  await f.locator('[data-tab="assignment"]').click().then(() => pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller'));
  const masterSheet = f.locator('[data-controller="' + MASTER + '"]');
  if (!await masterSheet.locator('[data-control="camera-count"]').locator('xpath=..').isVisible()) await masterSheet.locator('[data-action="toggle-controller"]').click();
  await masterSheet.locator('[data-action="open-remi-panel"]').click();
  const remi = masterSheet.locator('[data-remi-panel]');
  await expect(remi.locator('[data-remi-source]')).toHaveValue(RIO);
  await remi.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.poll(async () => (await heldNames(request))[1]).toEqual(['Wide']);

  await f.locator('[data-tab="defaults"]').click();
  await tab(f).getByRole('button', { name: 'Rename cameras to this pattern…' }).click();
  await expect(review(f).locator('.hc-rename-list > label')).toHaveCount(3);
  await expect(review(f)).not.toContainText('Master RCP');
  await expect(review(f)).toContainText('A REMI copy isn’t listed: it takes its name from the camera it copies.');
  await expect(review(f)).toContainText('Send mode is Auto send, so the new names are sent to their controllers when you rename.');
  await review(f).getByRole('button', { name: 'Rename 3 cameras' }).click();
  await expect(done(f)).toContainText('3 cameras renamed. Auto send sends the new names, and any it can’t send wait under Not sent.');
  await expect.poll(async () => (await heldNames(request))[0]).toEqual(['V2 1']);
  await expect.poll(async () => (await heldNames(request))[1]).toEqual(['V2 1']);
  await f.locator('[data-tab="setup"]').click();
  await expect(await pendingSends(f)).toContainText('Nothing is waiting to send');

  // Undo: Wide's new name has reached its RIO, so the old one is sent back; the two with no Source just go back.
  await f.locator('[data-tab="defaults"]').click();
  await done(f).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await heldNames(request))[0]).toEqual(['Wide']);
  await expect.poll(async () => (await heldNames(request))[1]).toEqual(['Wide']);
  await settled(request);
  expect(await savedNames(request)).toEqual(['Venice-IP 2', 'Venice-IP 3', 'Wide']);
});

test('with the Camera name box empty, it says what that names cameras, and the review offers Camera and the number', async ({ page, request }) => {
  const f = await open(page, request);
  const name = box(f, 'Camera name');
  await type(name, '');
  await expect(name).toHaveAttribute('placeholder', 'Empty: Camera 1, 2, 3…');
  await expect(tab(f).locator('[data-role="defaults-camera-problems"]')).toHaveText('Camera name is empty, so cameras are named Camera 1, Camera 2 and so on, and no model’s %type% is used');
  await tab(f).getByRole('button', { name: 'Rename cameras to this pattern…' }).click();
  await expect(review(f).locator('h3')).toHaveText('Rename cameras to Camera %number%?');
  await expect(review(f)).toContainText('The Camera name box is empty, so cameras are named Camera and their number, and no model’s %type% is used.');
  await expect(reviewRow(f, 'Stage RIO · 1').locator('.hc-after')).toHaveText('Camera 1');
  // Cancel renames nothing.
  await review(f).getByRole('button', { name: 'Cancel' }).click();
  await expect(review(f)).toBeHidden();
  await expect(done(f)).toHaveCount(0);
  await settled(request);
  expect(await savedNames(request)).toEqual(['Venice-IP 2', 'Venice-IP 3', 'Wide']);

  // Typed back, the pattern gives each camera its name, and a camera that already has it isn't listed.
  await type(name, '%type% %number%');
  await expect(tab(f).locator('[data-role="defaults-camera-problems"]')).toHaveText('');
  await tab(f).getByRole('button', { name: 'Rename cameras to this pattern…' }).click();
  await review(f).getByRole('button', { name: 'Rename 3 cameras' }).click();
  await tab(f).getByRole('button', { name: 'Rename cameras to this pattern…' }).click();
  await expect(review(f)).toContainText('Every camera already has the name this pattern gives it.');
  await expect(review(f).getByRole('button', { name: /^Rename/ })).toHaveCount(0);
  await review(f).getByRole('button', { name: 'Close' }).click();
  await expect(review(f)).toBeHidden();
});
