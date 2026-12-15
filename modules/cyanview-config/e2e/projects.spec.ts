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
const panel = (f: FrameLocator) => f.locator('[data-hubble-side-panel]:has([data-role="pending-sends"])');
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
  if (await panel(f).isHidden()) await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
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

test('in a narrow window the picker stays in the header, and the header stays on one line', async ({ page, request }) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  // Simulated adds its own mark to the header, which is as full as the header gets.
  await request.post('/__reset', { data: { simulated: true, sample: false } });
  await page.goto('/');
  const f = ui(page);
  await expect(shown(f)).toHaveText('Project 1');
  // Hubble's 48px header holds it beside the title, which gives up room in its note line; nothing reaches the tabs.
  const header = (await f.locator('[data-hubble-page-header]').boundingBox())!, title = (await f.locator('.hc-module-title h1').boundingBox())!, pick = (await picker(f).boundingBox())!;
  expect(pick.x).toBeGreaterThan(title.x + title.width);
  expect(pick.y).toBeGreaterThanOrEqual(header.y);
  expect(pick.y + pick.height).toBeLessThanOrEqual(header.y + header.height);
  // Everything else is on one line: the Setup tour button, last in the header, is level with the Master RCP.
  const master = (await f.getByRole('combobox', { name: 'Master RCP', exact: true }).boundingBox())!, tour = (await f.locator('.cv-setup-tour-toggle').boundingBox())!;
  expect(Math.abs((tour.y + tour.height / 2) - (master.y + master.height / 2))).toBeLessThan(6);
  await page.screenshot({ path: 'artifacts/projects-shots/narrow.png' });
  // It still opens and lists the projects.
  await expect(picker(f).locator('option', { hasText: 'Manage projects' })).toHaveCount(1);
});

test('a new empty project opens with nothing in it and sends nothing, and the first one comes back whole', async ({ page, request }) => {
  const f = await open(page, request);
  await expect(deviceRows(f)).toHaveCount(3);
  const before = await sent(request);
  await newProject(f, 'Arena Show', 'Nothing');
  await expect(toast(f).filter({ hasText: 'Arena Show is open. Nothing was sent to any controller.' }).last()).toHaveText('Arena Show is open. Nothing was sent to any controller.');
  await expect(deviceRows(f)).toHaveCount(0);
  await expect(devicesSummary(f)).toHaveAttribute('data-hubble-count', '0');
  await showSetup(f);
  await expect(cameraRows(f)).toHaveCount(0);
  await settled(request);
  expect((await savedPlan(request)).devices).toEqual([]);
  // The first project is kept as it was, and opening it from the picker puts it back.
  await pick(f, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  await expect(cameraRows(f)).toHaveCount(1);
  await expect(nameOf(cameraRows(f).first())).toHaveText('Wide');
  await f.locator('[data-tab="setup"]').click();
  await expect(deviceRows(f)).toHaveCount(3);
  await expect(f.locator('tr[data-device-row="' + RIO + '"] .hc-device-name')).toHaveText('Stage RIO');
  // Nothing was written to a controller by any of it, and nothing waits to be sent: the controllers hold what the project says.
  expect(await sent(request)).toBe(before);
  await expect(f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]')).toHaveAttribute('data-hubble-count', '0');
  await settled(request);
  // Each controller has been compared with the project, so none is still marked for it.
  await expect.poll(async () => (await savedPlan(request)).devices.some((device: { projectOpened?: boolean }) => device.projectOpened)).toBe(false);
  expect((await projects(request)).projects.map((project: { name: string; current: boolean }) => [project.name, project.current])).toEqual([['Project 1', true], ['Arena Show', false]]);
});

test('a setting the controller holds differently waits in Pending sends when its project is opened, and nothing is sent until Send', async ({ page, request }) => {
  const f = await open(page, request);
  await newProject(f, 'Arena Show', 'A copy of');
  await showSetup(f);
  await expect(cameraRows(f)).toHaveCount(1);
  await typeCell(page, cameraRows(f).first(), 'name', 'Tight');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Tight']);
  await settled(request);
  const before = await sent(request);
  // Project 1 still says Wide. Opening it sends nothing: the name waits.
  await pick(f, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  const camera = cameraRows(f).first();
  await expect(nameOf(camera)).toHaveText('Wide');
  await expect(cell(camera, 'name')).toHaveClass(/hc-changed/);
  await expect(cell(camera, 'sync')).toHaveText('Not sent');
  await expect(toast(f).filter({ hasText: 'Nothing was sent. 1 thing this project wants is not on the controllers yet, and waits under Not sent.' }).last()).toHaveText('Nothing was sent. 1 thing this project wants is not on the controllers yet, and waits under Not sent.');
  expect(await camerasOn(request, RIO)).toEqual(['Tight']);
  expect(await sent(request)).toBe(before);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Wide']);
  await expect(cell(camera, 'sync')).toHaveText(/Verified|In sync/);
  // Arena Show kept its own name for the camera, which now waits there.
  await settled(request);
  await pick(f, 'Arena Show');
  await expect(shown(f)).toHaveText('Arena Show');
  await expect(nameOf(cameraRows(f).first())).toHaveText('Tight');
  await expect(cell(cameraRows(f).first(), 'sync')).toHaveText('Not sent');
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
});

test('a camera its controller no longer has is one to add again, and one the project doesn’t know is listed apart', async ({ page, request }) => {
  const f = await open(page, request);
  await newProject(f, 'Bench', 'The same devices, no cameras');
  await expect(deviceRows(f)).toHaveCount(3);
  await showSetup(f);
  await expect(cameraRows(f)).toHaveCount(0);
  // The RIO still has Wide, which this project didn't set up.
  const outside = f.locator('[data-role="outside"]');
  await expect(outside).toBeVisible();
  await expect(outside.locator('tr[data-outside-row]')).toHaveCount(1);
  await expect(outside.locator('tr[data-outside-row]')).toContainText('Wide');
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
  await outside.locator('[data-outside-clear]').click();
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual([]);
  await settled(request);
  // Project 1 has Wide. Its controller doesn't any more, so it is added again when sent.
  await pick(f, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  await expect(cameraRows(f)).toHaveCount(1);
  await expect(nameOf(cameraRows(f).first())).toHaveText('Wide');
  await expect(cell(cameraRows(f).first(), 'sync')).toHaveText('Not sent');
  expect(await camerasOn(request, RIO)).toEqual([]);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Wide']);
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
  await expect(devicesSummary(f)).toHaveAttribute('data-hubble-count', '3');
  await undo.click();
  await expect(shown(f)).toHaveText('Arena Show');
  await expect(projectRows(f)).toHaveCount(2);
  await expect(devicesSummary(f)).toHaveAttribute('data-hubble-count', '0');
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
  await expect(devicesSummary(f)).toHaveAttribute('data-hubble-count', '0');
  await expect(projectRows(f).first().locator('td').nth(2)).toHaveText('0');
  const undo = f.locator('#hc-projects [data-action="undo-project"]');
  await expect(undo).toHaveText('Undo clear');
  await undo.click();
  await expect(devicesSummary(f)).toHaveAttribute('data-hubble-count', '3');
  await expect(projectRows(f).first().locator('td').nth(3)).toHaveText('1');
  await showSetup(f);
  await expect(nameOf(cameraRows(f).first())).toHaveText('Wide');
  expect(await sent(request)).toBe(before);
  expect(await camerasOn(request, RIO)).toEqual(['Wide']);
});

test('a second window follows when a project is opened in the first, and its edit goes into the project it shows', async ({ page, request, context }) => {
  const f = await open(page, request);
  const other = await context.newPage();
  await other.goto('/');
  const g = ui(other);
  await expect(g.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await g.locator('[data-tab="setup"]').click();
  await expect(cameraRows(g)).toHaveCount(1);
  await newProject(f, 'Arena Show', 'Nothing');
  // The other window shows the new project where it is, on the tab it was on.
  await expect(shown(g)).toHaveText('Arena Show');
  await expect(cameraRows(g)).toHaveCount(0);
  await expect(g.locator('[data-tab="setup"]')).toHaveAttribute('aria-selected', 'true');
  await expect(devicesSummary(g)).toHaveAttribute('data-hubble-count', '0');
  // A camera added there is saved into Arena Show, not into the project that window opened on.
  await oneMoreCamera(setup(g));
  await expect(cameraRows(g)).toHaveCount(1);
  await showSetup(f);
  await expect(cameraRows(f)).toHaveCount(1);
  await settled(request);
  await pick(g, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  await expect(nameOf(cameraRows(f).first())).toHaveText('Wide');
  await expect(nameOf(cameraRows(g).first())).toHaveText('Wide');
  const list = (await projects(request)).projects as { name: string; cameras: number }[];
  expect(list.map(project => [project.name, project.cameras])).toEqual([['Project 1', 1], ['Arena Show', 1]]);
  await other.close();
});

const matrix = (f: FrameLocator) => f.locator('[data-controller="__camera-setup__"]');
const matrixRow = (f: FrameLocator, name: string) => cameraRow(matrix(f), name);
const circle = (r: Locator, id: string) => cell(r, 'remi:' + id).locator('[role="checkbox"]');
const MASTER = 'CY-RCP-1-20';
const cameraCount = async (request: APIRequestContext, serial: string) => (await camerasOn(request, serial)).length;
const addressesOn = async (request: APIRequestContext, serial: string) => Object.values(((await fleet(request)).find(device => device.config.Product.Serial === serial)!.config as unknown as { IP: Record<string, { IP: string }> }).IP).map(row => row.IP);
async function showMatrix(f: FrameLocator) {
  await f.locator('[data-tab="setup"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'Device list');
  await expect(matrix(f).locator('table[role="grid"]')).toBeVisible();
}

test('REMI the project wants and the controllers no longer hold waits in Pending sends too', async ({ page, request }) => {
  const f = await open(page, request);
  await showMatrix(f);
  await circle(matrixRow(f, 'Wide'), MASTER).click();
  await sendAll(f);
  await expect.poll(() => cameraCount(request, MASTER)).toBe(1);
  await settled(request);
  // Another project on the same devices clears the camera, and its copy goes with it.
  await newProject(f, 'Bench', 'The same devices, no cameras');
  await showSetup(f);
  const outside = f.locator('[data-role="outside"]');
  await expect(outside.locator('tr[data-outside-row]')).toHaveCount(1);
  await outside.locator('[data-outside-clear]').click();
  await sendAll(f);
  await expect.poll(() => cameraCount(request, RIO)).toBe(0);
  await expect.poll(() => cameraCount(request, MASTER)).toBe(0);
  await settled(request);
  const before = await sent(request);
  // Project 1 has the camera on the RIO and sent on to the Master RCP. Both wait: nothing is sent by opening it.
  await pick(f, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  await showMatrix(f);
  const wide = matrixRow(f, 'Wide');
  await expect(wide).toHaveCount(1);
  await expect(circle(wide, MASTER)).toHaveAttribute('aria-checked', 'true');
  await expect(cell(wide, 'remi:' + MASTER)).toHaveClass(/hc-changed/);
  await expect(cell(wide, 'sync')).toHaveText('Not sent');
  expect(await sent(request)).toBe(before);
  expect(await cameraCount(request, RIO)).toBe(0);
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Wide']);
  await expect.poll(() => cameraCount(request, MASTER)).toBe(1);
});

test('a LAN address the project has and the controller no longer holds is a pending address change', async ({ page, request }) => {
  const f = await open(page, request);
  const lan = (g: FrameLocator) => g.locator('tr[data-device-row="' + RIO + '"] td[data-hubble-column="lan1"]');
  // The preview's plan starts without the controllers' addresses, so they are read in first.
  await f.locator('[data-action="refresh-all"]').click();
  await expect(lan(f)).toHaveText('10.20.101.200/16');
  await settled(request);
  await newProject(f, 'Arena Show', 'A copy of');
  await f.locator('[data-tab="setup"]').click();
  await expect(lan(f)).toHaveText('10.20.101.200/16');
  await typeInCell(lan(f), '10.20.60.9');
  await sendAll(f);
  await expect.poll(() => addressesOn(request, RIO)).toContain('10.20.60.9');
  expect(await addressesOn(request, RIO)).not.toContain('10.20.101.200');
  await settled(request);
  const before = await sent(request);
  await pick(f, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  await expect(lan(f)).toHaveText('10.20.101.200/16');
  await expect(f.locator('tr[data-device-row="' + RIO + '"] td[data-device-column="sync"]')).toContainText('Not sent');
  expect(await sent(request)).toBe(before);
  expect(await addressesOn(request, RIO)).toContain('10.20.60.9');
  await sendAll(f);
  await expect.poll(() => addressesOn(request, RIO)).toContain('10.20.101.200');
  expect(await addressesOn(request, RIO)).not.toContain('10.20.60.9');
});

test('a controller that is off when its project opens is compared with it when it is next read', async ({ page, request }) => {
  const f = await open(page, request);
  await newProject(f, 'Arena Show', 'A copy of');
  await showSetup(f);
  await typeCell(page, cameraRows(f).first(), 'name', 'Tight');
  await sendAll(f);
  await expect.poll(() => camerasOn(request, RIO)).toEqual(['Tight']);
  await settled(request);
  await request.post('/__simulate', { data: { power: { device: 0, on: false } } });
  await pick(f, 'Project 1');
  await expect(shown(f)).toHaveText('Project 1');
  const camera = cameraRows(f).first();
  await expect(nameOf(camera)).toHaveText('Wide');
  // The two RCPs answered. The RIO didn't, so it is still to be compared, and the project shows as it was saved.
  await expect.poll(async () => (await savedPlan(request)).devices.filter((device: { projectOpened?: boolean }) => device.projectOpened).map((device: { id: string }) => device.id)).toEqual([RIO]);
  await expect(cell(camera, 'name')).not.toHaveClass(/hc-changed/);
  await request.post('/__simulate', { data: { power: { device: 0, on: true } } });
  await f.locator('[data-action="refresh-all"]').click();
  await expect(cell(camera, 'name')).toHaveClass(/hc-changed/);
  await expect(nameOf(camera)).toHaveText('Wide');
  await expect(cell(camera, 'sync')).toHaveText('Not sent');
  expect(await camerasOn(request, RIO)).toEqual(['Tight']);
  await expect.poll(async () => (await savedPlan(request)).devices.some((device: { projectOpened?: boolean }) => device.projectOpened)).toBe(false);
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

test('the open project’s devices and cameras are counted as they change', async ({ page, request }) => {
  const f = await open(page, request);
  await showSetup(f);
  await oneMoreCamera(setup(f));
  await expect(cameraRows(f)).toHaveCount(2);
  await expect(picker(f).locator('option').first()).toHaveAttribute('data-note', '3 devices · 2 cameras');
  await showProjects(f);
  await expect(projectRows(f).first().locator('td').nth(3)).toHaveText('2');
});
