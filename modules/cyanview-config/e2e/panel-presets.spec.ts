import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { choose } from './guide-controls.js';

// Panel settings presets (0.6.11, asked for Dec 4, 2026), against Simulated's two RCPs: CY-RCP-1-20 runs 26.11.1rc1
// and CY-RCP-1-30 26.11.1rc4. A preset is saved from one RCP, kept with the workspace, and applied to others by what
// each setting is, so a button lands on the number the other RCP's firmware gives it.
const ui = (page: Page) => page.frameLocator('iframe');
const rpc = (request: APIRequestContext) => async (commandId: string, value: unknown = null) => (await (await request.post('/__rpc', { data: { commandId, value } })).json()).result;
const settled = (request: APIRequestContext) => expect.poll(async () => (await (await request.get('/__inspect')).json()).planSavePending).toBe(0);
const cell = (f: ReturnType<typeof ui>, setting: string, device: string) => f.locator(`td[data-panel-setting="${setting}"][data-panel-device="${device}"]`);
async function panelTab(page: Page) {
  const f = ui(page);
  await f.locator('[data-tab="panel"]').click();
  for (const [serial, version] of [['CY-RCP-1-20', '26.11.1rc1'], ['CY-RCP-1-30', '26.11.1rc4']]) await expect(cell(f, '__firmware', serial)).toHaveText(version);
  return f;
}
async function simulatedRig(page: Page, request: APIRequestContext) {
  await request.post('/__reset', { data: { simulated: true } });
  await page.goto('/'); const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Simulated');
  await choose(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-found]')).toHaveCount(3);
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '3');
  return panelTab(page);
}

test('a preset saved from one RCP is kept with the workspace and applied to another by what each button does', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  let f = await simulatedRig(page, request);
  // The RCP whose heading is selected is the one to save from.
  await f.locator('th[data-panel-heading="CY-RCP-1-30"]').click();
  await f.locator('[data-action="panel-presets"]').click();
  let dialog = f.getByRole('dialog', { name: 'Panel presets' });
  await expect(dialog).toBeVisible();
  // Hubble's wide dialog: the table of presets needs more than 380px.
  await expect(dialog).toHaveAttribute('data-hubble-dialog', 'wide');
  await expect(dialog.locator('[data-preset-source]')).toHaveValue('CY-RCP-1-30');
  await expect(dialog.locator('.hc-list-empty')).toContainText('No presets yet');
  await expect(dialog.locator('[data-preset-save]')).toBeDisabled();
  // Typing the name enables Save; the preset shows at once, with the RCP and firmware it came from.
  await dialog.locator('[data-preset-name]').fill('Studio A');
  await dialog.locator('[data-preset-save]').click();
  const row = dialog.locator('tr[data-preset-row]');
  await expect(row).toHaveCount(1);
  // The row's last button is inside the dialog (at 380px Delete ran 54px past its edge).
  const edge = async (item: typeof row) => (await item.boundingBox())!;
  const last = await edge(row.getByRole('button').last()), box = await edge(dialog);
  expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width);
  await expect(row.locator('td').nth(0)).toHaveText('Studio A');
  await expect(row.locator('td').nth(2)).toContainText(/26\.11\.1rc4/);
  await expect(f.locator('[data-action="panel-presets"]')).toHaveAttribute('data-hubble-count', '1');
  // The same name again replaces it rather than making a second.
  await dialog.locator('[data-preset-name]').fill('studio a');
  await expect(dialog.locator('[data-preset-save]')).toHaveText('Replace Studio A');
  await dialog.locator('[data-preset-name]').fill('');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Saved with the workspace, and there after the page opens again.
  await settled(request);
  const plan = (await rpc(request)('read-plan')).plan;
  expect(plan.panelPresets).toHaveLength(1);
  expect(plan.panelPresets[0]).toMatchObject({ name: 'Studio A', from: expect.any(String), version: '26.11.1rc4' });
  expect(plan.panelPresets[0].values.button_7).toBe('iris-joystick');
  expect(plan.panelPresets[0].values.button_10).toBe('ip-configuration');
  await page.reload();
  f = await panelTab(page);
  await expect(f.locator('[data-action="panel-presets"]')).toHaveAttribute('data-hubble-count', '1');

  // Applied to the rc1 RCP: IP Configuration goes under rc1's own number, and Iris Joystick, which rc1 hasn't, is named.
  await f.locator('[data-action="panel-presets"]').click();
  dialog = f.getByRole('dialog', { name: 'Panel presets' });
  await dialog.locator('tr[data-preset-row]').getByRole('button', { name: 'Apply…' }).click();
  const apply = f.getByRole('dialog', { name: 'Apply Studio A to RCPs' });
  await expect(apply).toBeVisible();
  // The same review as Copy to other RCPs: Hubble's wide dialog, each change on its one line.
  await expect(apply).toHaveAttribute('data-hubble-dialog', 'wide');
  expect(await apply.locator('.cv-copy-line').evaluateAll(lines => lines.filter(line => line.getBoundingClientRect().height > 30).length)).toBe(0);
  await expect(apply.locator('[data-preset-review]')).toHaveCount(2);
  await apply.locator('input[data-preset-target="CY-RCP-1-30"]').uncheck();
  await expect(apply.locator('[data-preset-review="CY-RCP-1-30"]')).toHaveCount(0);
  const target = apply.locator('[data-preset-review="CY-RCP-1-20"]');
  await expect(target.locator('.cv-copy-line:not(.cv-copy-refused)').filter({ hasText: 'Button 10' })).toContainText('System Menu → IP Configuration');
  await expect(target.locator('.cv-copy-refused').filter({ hasText: 'Button 7' })).toContainText('Not on 26.11.1rc1: no Iris Joystick');
  await apply.getByRole('button', { name: 'Apply preset', exact: true }).click();
  await expect(apply).toHaveCount(0);
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveText('IP Configuration');
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveClass(/hc-changed/);
  await expect(cell(f, 'button_7', 'CY-RCP-1-20')).toHaveText('Filters');
  await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await f.locator('[data-action="send-all-pending"]').click();
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).not.toHaveClass(/hc-changed/);
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveText('IP Configuration');
  await expect(cell(f, 'lcd_brightness', 'CY-RCP-1-20').locator('.hubble-slider-value')).toHaveText('25');

  // Renamed, then deleted, each shown at once and saved.
  await f.locator('[data-action="panel-presets"]').click();
  dialog = f.getByRole('dialog', { name: 'Panel presets' });
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await dialog.locator('[data-preset-rename]').fill('Studio A main');
  await dialog.locator('[data-preset-rename]').press('Enter');
  await expect(dialog.locator('tr[data-preset-row] td').nth(0)).toHaveText('Studio A main');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog.locator('.cv-preset-confirm')).toHaveText('Delete Studio A main?');
  await dialog.locator('[data-preset-delete-confirm]').click();
  await expect(dialog.locator('tr[data-preset-row]')).toHaveCount(0);
  await expect(f.locator('[data-action="panel-presets"]')).not.toHaveAttribute('data-hubble-count', /./);
  await settled(request);
  expect((await rpc(request)('read-plan')).plan.panelPresets).toEqual([]);
  expect(errors).toEqual([]);
});
