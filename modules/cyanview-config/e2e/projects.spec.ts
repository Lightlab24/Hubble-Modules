import { test, expect, type Page, type APIRequestContext, type FrameLocator, type Locator } from '@playwright/test';
import { cameraRow, typeInCell } from './sheet-cells.js';
import { chosen, oneMoreCamera, pickChoice } from './guide-controls.js';

// Projects (0.5.0): whole Cyanview setups switched between from the header's Project picker and the Projects tab.
// These use real clicks and keys on the preview's rig: a RIO named Stage RIO with a camera called Wide, and two RCPs.
const ui = (page: Page) => page.frameLocator('iframe');
// The picker is a plain select, which opens Hubble's list.
const picker = (f: FrameLocator) => f.getByRole('combobox', { name: 'Project', exact: true });
const shown = (f: FrameLocator) => chosen(picker(f));
const rpc = async (request: APIRequestContext, commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const projects = (request: APIRequestContext) => rpc(request, 'projects', { op: 'list' });

async function open(page: Page, request: APIRequestContext, data: Record<string, unknown> = {}) {
  await request.post('/__reset', { data: { sample: false, remi: true, ...data } });
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  return f;
}

const setup = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const cameraRows = (f: FrameLocator) => setup(f).locator('tbody tr[data-id]');
const cell = (r: Locator, column: string) => r.locator('[data-column="' + column + '"]');
const nameOf = (r: Locator) => cell(r, 'name').locator('[data-field]');
const panel = (f: FrameLocator) => f.locator('[data-hubble-popover]:has([data-role="pending-sends"])');
const deviceRows = (f: FrameLocator) => f.locator('tr[data-device-row]');
const projectRows = (f: FrameLocator) => f.locator('#hc-projects tr[data-project-row]');
const projectRow = (f: FrameLocator, name: string) => f.locator('#hc-projects tr[data-project-row]').filter({ has: f.locator('input[data-project-name][value="' + name + '"]') });
// Hubble's toasts stack, a failure card above the pill, so a message is found by its words.
const toast = (f: FrameLocator) => f.locator('[data-hubble-toast-title]');
const RIO = 'CY-RIO-1-10';
// How many devices the open project has: the summary on Configuration's Devices line (the Devices tab and its count are gone).
// How many devices the Devices part holds: Hubble's count on its name.
const devicesSummary = (f: FrameLocator) => f.locator('[data-role="devices-part-name"]');
type Device = { config: { Product: { Serial: string }; Camera: Record<string, Record<string, any>> }; actions: unknown[] };
const fleet = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()).fleet as Device[];
const camerasOn = async (request: APIRequestContext, serial: string) => Object.values((await fleet(request)).find(device => device.config.Product.Serial === serial)!.config.Camera).map(camera => camera.Name).sort();
const sent = async (request: APIRequestContext) => (await fleet(request)).reduce((count, device) => count + device.actions.length, 0);
const savedPlan = async (request: APIRequestContext) => (await rpc(request, 'read-plan'))?.plan;
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);

async function showSetup(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await expect(setup(f).locator('table[role="grid"]')).toBeVisible();
}
async function showProjects(f: FrameLocator) {
  await f.locator('[data-tab="projects"]').click();
  await expect(f.locator('#hc-projects')).toBeVisible();
}
async function pick(f: FrameLocator, name: string) {
  await picker(f).selectOption({ label: name });
}
async function newProject(f: FrameLocator, name: string, start: 'Nothing' | 'The same devices, no cameras' | 'A copy of') {
  await pick(f, 'New project…');
  const dialog = f.getByRole('dialog', { name: 'New project' });
  await dialog.locator('[data-role="new-project-name"]').fill(name);
  await dialog.locator('label.hc-project-choice').filter({ hasText: start }).click();
  await dialog.getByRole('button', { name: 'Create and open' }).click();
  await expect(shown(f)).toHaveText(name);
  await expect(dialog).toBeHidden();
}
async function typeCell(page: Page, r: Locator, column: string, text: string) {
  await cell(r, column).click({ position: { x: 6, y: 6 } });
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}
async function sendAll(f: FrameLocator) {
  if (await panel(f).isHidden()) await f.locator('header [data-action="toggle-pending-sends"]').click();
  await expect(panel(f)).toBeVisible();
  await panel(f).locator('[data-action="send-all-pending"]').click();
}

test('the setup that was there is Project 1, and the picker is in the header of every tab', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(shown(f)).toHaveText('Project 1');
  // Devices, Camera Configuration and REMI Matrix are the one Configuration tab now.
  for (const tab of ['setup', 'panel', 'firmware', 'capture', 'defaults', 'projects']) {
    await f.locator('[data-tab="' + tab + '"]').click();
    await expect(picker(f)).toBeVisible();
    await expect(shown(f)).toHaveText('Project 1');
  }
  await expect(picker(f).locator('option')).toHaveText(['Project 1', 'New project…', 'Duplicate Project 1', 'Manage projects']);
  await expect(picker(f).locator('option').first()).toHaveAttribute('data-note', '3 devices · 1 camera');
  await picker(f).selectOption({ label: 'Manage projects' });
  await expect(f.locator('#hc-projects')).toBeVisible();
  await expect(f.locator('[data-tab="projects"]')).toHaveAttribute('aria-selected', 'true');
  await expect(f.locator('[data-tab="projects"]')).toHaveAttribute('data-hubble-count', '1');
  await expect(f.locator('[data-role="projects-summary"]')).toHaveText('1 project · Project 1 is open');
  await expect(projectRows(f)).toHaveCount(1);
  await expect(projectRows(f).first()).toContainText('Open');
  await expect(projectRows(f).first().locator('td').nth(2)).toHaveText('3');
  await expect(projectRows(f).first().locator('td').nth(3)).toHaveText('1');
  // The picker stays on the open project after a choice that isn't a project.
  await expect(shown(f)).toHaveText('Project 1');
  // Looking at the list saved nothing and sent nothing.
  expect(await sent(request)).toBe(0);
});

test('a project is renamed by typing over its name, and the name shows in the header at once', async ({ page, request }) => {
  const f = await open(page, request);
  await showProjects(f);
  const name = projectRows(f).first().locator('input[data-project-name]');
  await request.post('/__simulate', { data: { holdPlanWrites: false } });
  await name.fill('Goats');
  await name.press('Enter');
  await expect(shown(f)).toHaveText('Goats');
  await expect(f.locator('[data-role="projects-summary"]')).toHaveText('1 project · Goats is open');
  await expect.poll(async () => (await projects(request)).projects[0].name).toBe('Goats');
  // An emptied name goes back to the one it had, which says it all: no toast (Dec 14, 2026).
  await name.fill('   ');
  await name.press('Enter');
  await expect(projectRows(f).first().locator('input[data-project-name]')).toHaveValue('Goats');
  await expect(toast(f).filter({ hasText: 'Give the project a name' })).toHaveCount(0);
  await projectRows(f).first().getByRole('button', { name: 'Duplicate Goats' }).click();
  await expect(projectRows(f)).toHaveCount(2);
  await expect(projectRows(f).nth(1).locator('input[data-project-name]')).toHaveValue('Goats copy');
  const copy = projectRows(f).nth(1).locator('input[data-project-name]');
  await copy.fill('goats');
  await copy.press('Enter');
  // A name another project has stays in its box as typed, outlined, with why as its tip; no toast. Nothing is renamed.
  await expect(copy).toHaveValue('goats');
  await expect(copy).toHaveAttribute('aria-invalid', 'true');
  await expect(copy).toHaveAttribute('data-hubble-tip', 'There is already a project called goats');
  await expect(toast(f).filter({ hasText: 'There is already a project called goats' })).toHaveCount(0);
  expect((await projects(request)).projects.map((project: { name: string }) => project.name)).toContain('Goats copy');
  // Escape leaves the name as it was.
  await copy.fill('Something else');
  await copy.press('Escape');
  await expect(projectRows(f).nth(1).locator('input[data-project-name]')).toHaveValue('Goats copy');
  expect((await projects(request)).projects.map((project: { name: string }) => project.name)).toEqual(['Goats', 'Goats copy']);
});

test('Delete asks first, opens the next project when the open one goes, and Undo brings it back', async ({ page, request }) => {
  const f = await open(page, request);
  await newProject(f, 'Arena Show', 'Nothing');
  await showProjects(f);
  await expect(projectRows(f)).toHaveCount(2);
  const before = await sent(request);
  // A project that isn't open.
  await projectRow(f, 'Project 1').getByRole('button', { name: 'Delete Project 1' }).click();
  const dialog = f.getByRole('dialog', { name: /^Delete .*\?$/ });
  await expect(dialog).toContainText('Delete Project 1?');
  await expect(dialog).toContainText('3 devices · 1 camera');
  await expect(dialog).toContainText('Nothing is sent to any controller');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(projectRows(f)).toHaveCount(2);
  await projectRow(f, 'Project 1').getByRole('button', { name: 'Delete Project 1' }).click();
  await dialog.getByRole('button', { name: 'Delete project' }).click();
  await expect(projectRows(f)).toHaveCount(1);
  await expect(shown(f)).toHaveText('Arena Show');
  const undo = f.locator('#hc-projects [data-action="undo-project"]');
  await expect(undo).toBeVisible();
  await expect(undo).toHaveText('Undo delete');
  await undo.click();
  await expect(projectRows(f)).toHaveCount(2);
  await expect(undo).toBeHidden();
  // The open project: the other one opens in its place.
  await projectRow(f, 'Arena Show').getByRole('button', { name: 'Delete Arena Show' }).click();
  await expect(dialog).toContainText('Project 1 opens in its place.');
  await dialog.getByRole('button', { name: 'Delete project' }).click();
  await expect(shown(f)).toHaveText('Project 1');
  await expect(projectRows(f)).toHaveCount(1);
  await expect(devicesSummary(f)).toHaveAttribute('data-count', '3');
  await undo.click();
  await expect(shown(f)).toHaveText('Arena Show');
  await expect(projectRows(f)).toHaveCount(2);
  await expect(devicesSummary(f)).toHaveAttribute('data-count', '0');
  expect(await sent(request)).toBe(before);
});

test('Clear asks first, empties the open project and keeps its name, and Undo puts it all back', async ({ page, request }) => {
  const f = await open(page, request);
  await showProjects(f);
  const before = await sent(request);
  await projectRows(f).first().getByRole('button', { name: 'Clear Project 1' }).click();
  const dialog = f.getByRole('dialog', { name: /^Clear .*\?$/ });
  await expect(dialog).toContainText('Clear Project 1?');
  await expect(dialog).toContainText('Its name and its Defaults stay.');
  await dialog.getByRole('button', { name: 'Clear project' }).click();
  await expect(toast(f).filter({ hasText: 'Project 1 was cleared. Nothing was sent.' }).last()).toHaveText('Project 1 was cleared. Nothing was sent.');
  await expect(shown(f)).toHaveText('Project 1');
  await expect(devicesSummary(f)).toHaveAttribute('data-count', '0');
  await expect(projectRows(f).first().locator('td').nth(2)).toHaveText('0');
  const undo = f.locator('#hc-projects [data-action="undo-project"]');
  await expect(undo).toHaveText('Undo clear');
  await undo.click();
  await expect(devicesSummary(f)).toHaveAttribute('data-count', '3');
  await expect(projectRows(f).first().locator('td').nth(3)).toHaveText('1');
  await showSetup(f);
  await expect(nameOf(cameraRows(f).first())).toHaveText('Wide');
  expect(await sent(request)).toBe(before);
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
});

test('in Auto send too, opening a project sends nothing', async ({ page, request }) => {
  const f = await open(page, request);
  await pickChoice(f, 'Send mode', 'Auto send');
  await settled(request);
  await newProject(f, 'Arena Show', 'A copy of');
  await showSetup(f);
  // Auto send is part of the project, so the copy has it and a typed name goes out by itself.
  await typeCell(page, cameraRows(f).first(), 'name', 'Tight');
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Tight']);
  await settled(request);
  const before = await sent(request);
  await pick(f, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  const camera = cameraRows(f).first();
  await expect(nameOf(camera)).toHaveText('Wide');
  await expect(cell(camera, 'sync')).toHaveText('Not sent');
  // Long enough for an automatic send to have gone, had there been one.
  await page.waitForTimeout(1200);
  expect(await sent(request)).toBe(before);
  expect(await camerasOn(request, RIO)).toEqual(['Tight']);
});

