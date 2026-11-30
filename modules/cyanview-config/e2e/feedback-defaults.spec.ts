import { test, expect, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';

// Feedback defaults (asked for Nov 29, 2026): a Feedback section at the end of Defaults lists the named
// looks Hubble keeps for Cyanview keys, per action, and changes them through the page bridge
// (module-feedback-defaults-v1). The preview stands in for Hubble's side when opened with ?feedback.
const ui = (page: Page) => page.frameLocator('iframe');
const section = (f: FrameLocator) => f.locator('[data-role="feedback-defaults"]');
const inspect = async (request: APIRequestContext) => (await (await request.get('/__inspect')).json()) as { feedbackDefaults: { id: string; actionType: string; name: string; newKeys: boolean }[]; feedbackEdits: { defaultId: string }[] };
const STUDIO = { id: 'fd-studio0001', actionType: 'select-camera', name: 'Studio', looks: { selected: { color: '#2563EB' }, online: { color: '#22C55E' } }, newKeys: true, keys: 19 };
const QUIET = { id: 'fd-quiet00001', actionType: 'select-camera', name: 'Quiet', looks: { online: { off: true }, offline: { off: true }, 'rio-offline': { off: true }, 'not-configured': { off: true } }, newKeys: false, keys: 4 };

async function open(page: Page, request: APIRequestContext, query = '?feedback', seed: unknown[] = [STUDIO, QUIET]) {
  await request.post('/__reset', { data: { sample: false, defaults: true, feedbackDefaults: seed } });
  await page.goto('/' + query);
  const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-tab="defaults"]').click();
  await expect(f.locator('#hc-defaults')).toBeVisible();
  return f;
}

test('lists each action’s defaults after Cyanview’s own, with keys and the one new keys get', async ({ page, request }) => {
  const f = await open(page, request);
  const rows = section(f).locator('tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Select camera');
  await expect(rows.nth(0)).toContainText('Cyanview’s own');
  await expect(section(f).getByRole('textbox', { name: 'Name of the Select camera default Studio' })).toHaveValue('Studio');
  await expect(section(f).getByRole('radio', { name: 'New Select camera keys get Studio' })).toBeChecked();
  // Quiet has the connection bar off, shown as such.
  await expect(section(f).locator('[data-feedback-default="fd-quiet00001"]')).toContainText('Online · off');
  await expect(section(f).locator('[data-feedback-default="fd-studio0001"] .hc-feedback-count')).toHaveText('19');
  await expect(f.locator('#hc-defaults .hc-toolbar-title span')).toHaveText('Names, addresses and key looks for new devices, cameras and keys');
});

test('renames, picks new keys, adds and removes through Hubble, each shown at once', async ({ page, request }) => {
  const f = await open(page, request);
  const name = section(f).getByRole('textbox', { name: 'Name of the Select camera default Quiet' });
  await name.fill('Dim');
  await name.press('Enter');
  await expect.poll(async () => (await inspect(request)).feedbackDefaults.find(entry => entry.id === 'fd-quiet00001')?.name).toBe('Dim');

  await section(f).getByRole('radio', { name: 'New Select camera keys get Cyanview' }).check();
  await expect.poll(async () => (await inspect(request)).feedbackDefaults.some(entry => entry.newKeys)).toBe(false);

  await section(f).getByRole('button', { name: 'Add a default' }).click();
  const box = section(f).getByRole('textbox', { name: 'Name of the new default' });
  await expect(box).toBeFocused();
  await box.fill('Night');
  await box.press('Enter');
  await expect(section(f).getByRole('textbox', { name: /default Night$/ })).toHaveValue('Night');
  expect((await inspect(request)).feedbackDefaults.map(entry => entry.name)).toEqual(['Studio', 'Dim', 'Night']);

  await section(f).getByRole('button', { name: 'Remove Studio' }).click();
  await expect(section(f).locator('[data-feedback-default="fd-studio0001"]')).toHaveCount(0);
  await expect.poll(async () => (await inspect(request)).feedbackDefaults.map(entry => entry.name)).toEqual(['Dim', 'Night']);
});

test('a refused name goes back and says why', async ({ page, request }) => {
  const f = await open(page, request);
  const name = section(f).getByRole('textbox', { name: 'Name of the Select camera default Quiet' });
  await name.fill('Studio');
  await name.press('Enter');
  await expect(f.locator('[data-role="toast"], #toast, .hc-toast').first()).toContainText('already called Studio');
  await expect(name).toHaveValue('Quiet');
});

test('a Looks cell asks Hubble to open its feedback editor beside it', async ({ page, request }) => {
  const f = await open(page, request);
  await section(f).getByRole('button', { name: 'Change the looks of Studio' }).click();
  await expect.poll(async () => (await inspect(request)).feedbackEdits.map(edit => edit.defaultId)).toEqual(['fd-studio0001']);
});

test('a Hubble without feedback defaults shows no Feedback section', async ({ page, request }) => {
  const f = await open(page, request, '');
  await expect(f.locator('#hc-defaults-cameras')).toBeVisible();
  await expect(section(f)).toHaveCount(0);
  await expect(f.locator('#hc-defaults .hc-toolbar-title span')).toHaveText('Names and addresses for new devices and cameras');
});
