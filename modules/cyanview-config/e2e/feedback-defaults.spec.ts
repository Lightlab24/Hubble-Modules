import { test, expect, type APIRequestContext, type FrameLocator, type Page } from '@playwright/test';

// Feedback defaults (asked for Nov 29, 2026): a Feedback section at the end of Defaults lists the named
// looks Hubble keeps for Cyanview keys, per action, and changes them through the page bridge
// (module-feedback-defaults-v1), which the page requires. The preview stands in for Hubble's side.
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

test('a refused name stays in its box, outlined, and says why there, with no toast', async ({ page, request }) => {
  const f = await open(page, request);
  const box = section(f).getByRole('textbox', { name: 'Name of the Select camera default Quiet' });
  await box.fill('Studio');
  await box.press('Enter');
  // The default keeps its name; the box keeps what was typed, outlined, with Hubble's reason as its tip (Dec 14, 2026).
  await expect(box).toHaveValue('Studio');
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  await expect(box).toHaveAttribute('data-hubble-tip', /already called Studio/);
  await expect(f.locator('[data-hubble-toast]').filter({ hasText: 'already called Studio' })).toHaveCount(0);
});

test('a Looks cell asks Hubble to open its feedback editor beside it', async ({ page, request }) => {
  const f = await open(page, request);
  await section(f).getByRole('button', { name: 'Change the looks of Studio' }).click();
  await expect.poll(async () => (await inspect(request)).feedbackEdits.map(edit => edit.defaultId)).toEqual(['fd-studio0001']);
});

