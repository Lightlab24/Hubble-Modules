import { expect, test, type Page } from '@playwright/test';
import { choose, press } from './guide-controls.js';

// Panel settings against Simulated's two RCPs: CY-RCP-1-20 runs 26.11.1rc1 and CY-RCP-1-30 26.11.1rc4, with
// settings two real panels reported. The worker reads them over each RCP's MQTT link and writes rcp/action/set.
const ui = (page: Page) => page.frameLocator('iframe');
async function pick(frame: ReturnType<typeof ui>, label: string, option: string) {
  await choose(frame, label, option);
}
async function simulatedRig(page: Page, request: Parameters<Parameters<typeof test>[2]>[0]['request']) {
  await request.post('/__reset', { data: { simulated: true } });
  await page.goto('/'); const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Simulated');
  await pick(f, 'Network range', '10.192.0.0/16');
  await f.getByRole('button', { name: 'Discover', exact: true }).click();
  await expect(f.locator('[data-role="device-sheet"] tr[data-device-found]')).toHaveCount(3);
  await f.locator('[data-action="add-all-found"]').click();
  await expect(f.locator('[data-role="device-count"]')).toHaveText('3');
  await f.locator('[data-tab="panel"]').click();
  // A panel's settings can be changed once it has said which firmware it runs, since its button list depends on it.
  for (const [serial, version] of [['CY-RCP-1-20', '26.11.1rc1'], ['CY-RCP-1-30', '26.11.1rc4']]) await expect(cell(f, '__firmware', serial)).toHaveText(version);
  return f;
}
const cell = (f: ReturnType<typeof ui>, setting: string, device: string) => f.locator(`td[data-panel-setting="${setting}"][data-panel-device="${device}"]`);

test('every RCP’s panel settings show side by side, named as the panel names them, from what each panel reports', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await simulatedRig(page, request);
  await expect(f.locator('[data-role="panel-rcp-count"]')).toHaveText('2');
  await expect(cell(f, '__firmware', 'CY-RCP-1-20')).toHaveText('26.11.1rc1');
  await expect(cell(f, '__firmware', 'CY-RCP-1-30')).toHaveText('26.11.1rc4');
  await expect(f.locator('tr[data-panel-row="dual_assignables"] .cv-panel-label-text')).toHaveText('Display all assignables buttons');
  await expect(cell(f, 'button_7', 'CY-RCP-1-20')).toHaveText('Filters');
  // Code 147 is Iris Joystick on 26.11.1rc4, and the rc1 panel's 64 is Shutter.
  await expect(cell(f, 'button_7', 'CY-RCP-1-30')).toHaveText('Iris Joystick');
  await expect(cell(f, 'button_8', 'CY-RCP-1-20')).toHaveText('Shutter');
  await expect(cell(f, 'encoder_3', 'CY-RCP-1-20')).toHaveText('SHUTTER');
  await expect(cell(f, 'lcd_brightness', 'CY-RCP-1-30').locator('.hubble-slider-value')).toHaveText('25');
  await expect(f.locator('tr[data-panel-row="lcd_brightness"] .cv-pill')).toHaveText('Differs');
  await expect(f.locator('tr[data-panel-row="follow_router"] .cv-pill')).toHaveCount(0);
  // Only differences leaves the rows where the RCPs disagree, and the firmware.
  await f.getByRole('switch', { name: 'Only differences' }).click();
  await expect(f.locator('tr[data-panel-row="follow_router"]')).toHaveCount(0);
  await expect(f.locator('tr[data-panel-row="lcd_brightness"]')).toHaveCount(1);
  await expect(f.locator('tr[data-panel-row="__firmware"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('one button on one RCP waits in Pending sends, goes to its panel, and is confirmed when the panel reports it', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await simulatedRig(page, request);
  const button8 = cell(f, 'button_8', 'CY-RCP-1-20');
  await button8.click();
  await page.keyboard.press('Enter');
  const list = f.getByRole('listbox');
  // The list is the rc1 panel's own: Remote Support is there, Iris Joystick isn't.
  await expect(list.getByRole('option', { name: 'Remote Support', exact: true })).toHaveCount(1);
  await expect(list.getByRole('option', { name: 'Iris Joystick', exact: true })).toHaveCount(0);
  await list.getByRole('option', { name: 'Toggle WB 5600K', exact: true }).click();
  await expect(button8).toHaveText('Toggle WB 5600K');
  await expect(button8).toHaveClass(/hc-changed/);
  await f.locator('.hc-panel:not([hidden]) .hc-toolbar [data-action="toggle-pending-sends"]').click();
  const group = f.locator('[data-pending-panel="CY-RCP-1-20"]');
  await expect(f.locator('[data-pending-panel-line="button_8"] .hc-pending-change')).toHaveText('Shutter → Toggle WB 5600K');
  await group.getByRole('button', { name: /Send panel settings/ }).click();
  await expect(button8).not.toHaveClass(/hc-changed/);
  await expect(button8).toHaveText('Toggle WB 5600K');
  await expect(group).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a level is typed or dragged, and Auto send sends it at once', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await simulatedRig(page, request);
  await press(f.locator('[data-action="send-mode"][data-mode="Auto send"]'));
  const lcd = cell(f, 'lcd_brightness', 'CY-RCP-1-20');
  await expect(lcd.locator('.hubble-slider-value')).toHaveText('40');
  await lcd.click({ position: { x: 225, y: 18 } });
  await page.keyboard.type('55');
  await page.keyboard.press('Enter');
  await expect(lcd.locator('.hubble-slider-value')).toHaveText('55');
  await expect(lcd).not.toHaveClass(/hc-changed/);
  // A number past the end is refused and nothing goes out.
  await lcd.click({ position: { x: 225, y: 18 } });
  await page.keyboard.type('140');
  await page.keyboard.press('Enter');
  await expect(f.locator('[data-role="toast"]')).toContainText('0 to 100');
  await expect(lcd.locator('.hubble-slider-value')).toHaveText('55');
  expect(errors).toEqual([]);
});

// Hubble's sheet took a press on a slider as the start of a cell selection and captured the pointer, so the slider
// never saw its drag or its release: it sent nothing and kept showing where it was pressed (0.6.0 to 0.6.4).
test('a brightness slider drags, sends where it is let go, and keeps the keyboard for the arrows and typing', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const sent: { deviceId: string; edits: { id: string; value: unknown }[] }[] = [];
  page.on('request', item => { const body = item.postData(); if (body?.includes('"panel-settings-send"')) sent.push(JSON.parse(body).value); });
  const f = await simulatedRig(page, request);
  await press(f.locator('[data-action="send-mode"][data-mode="Auto send"]'));
  const lcd = cell(f, 'lcd_brightness', 'CY-RCP-1-20'), thumb = lcd.locator('[role="slider"]'), number = lcd.locator('.hubble-slider-value');
  await expect(number).toHaveText('40');
  const start = (await thumb.boundingBox())!, track = (await lcd.locator('.hubble-slider-track').boundingBox())!;
  const y = start.y + start.height / 2;
  // While it is dragged, the thumb and its number follow the pointer and nothing is sent.
  await page.mouse.move(start.x + start.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.8, y, { steps: 8 });
  const dragged = Number(await number.textContent());
  expect(dragged).toBeGreaterThan(70);
  expect((await thumb.boundingBox())!.x).toBeGreaterThan(start.x + track.width * 0.3);
  await expect(lcd).toHaveClass(/cv-panel-has-slider/);
  expect(sent).toEqual([]);
  // Let go, it sends that level once, and the panel's report confirms it.
  await page.mouse.up();
  await expect.poll(() => sent).toEqual([{ deviceId: 'CY-RCP-1-20', edits: [{ id: 'lcd_brightness', value: dragged }] }]);
  await expect(lcd).not.toHaveClass(/hc-changed/);
  await expect(number).toHaveText(String(dragged));
  await expect(lcd).toHaveAttribute('data-hubble-spreadsheet-active', 'true');
  // A press on the track sets the level there.
  await page.mouse.click(track.x + track.width * 0.2, track.y + track.height / 2);
  await expect.poll(() => sent.length).toBe(2);
  const pressed = sent[1]!.edits[0]!.value as number;
  expect(pressed).toBeLessThan(30);
  await expect(number).toHaveText(String(pressed));
  await expect(lcd).not.toHaveClass(/hc-changed/);
  // The thumb keeps the keyboard through the redraw: an arrow steps it, and digits type into its cell.
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: 'CY-RCP-1-20', edits: [{ id: 'lcd_brightness', value: pressed + 1 }] });
  await expect(number).toHaveText(String(pressed + 1));
  await page.keyboard.type('66');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: 'CY-RCP-1-20', edits: [{ id: 'lcd_brightness', value: 66 }] });
  await expect(number).toHaveText('66');
  await expect(lcd).not.toHaveClass(/hc-changed/);
  // The other three brightnesses drag the same way.
  for (const setting of ['btn_act_brightness', 'btn_pass_brightness', 'oled_brightness']) {
    const level = cell(f, setting, 'CY-RCP-1-30'), bar = (await level.locator('.hubble-slider-track').boundingBox())!;
    await page.mouse.move(bar.x + bar.width * 0.5, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width * 0.9, bar.y + bar.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => sent.at(-1)?.edits[0]?.id).toBe(setting);
    const value = sent.at(-1)!.edits[0]!.value as number;
    expect(value).toBeGreaterThan(80);
    await expect(level.locator('.hubble-slider-value')).toHaveText(String(value));
    await expect(level).not.toHaveClass(/hc-changed/);
  }
  expect(errors).toEqual([]);
});

test('in Manual, a dragged level waits in Pending sends, and RCPs in rows drag the same way', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const sent: unknown[] = [];
  page.on('request', item => { const body = item.postData(); if (body?.includes('"panel-settings-send"')) sent.push(JSON.parse(body).value); });
  const f = await simulatedRig(page, request);
  await f.getByRole('radio', { name: 'RCPs in rows' }).click();
  const lcd = cell(f, 'lcd_brightness', 'CY-RCP-1-30');
  await lcd.scrollIntoViewIfNeeded();
  await expect(lcd.locator('.hubble-slider-value')).toHaveText('25');
  const bar = (await lcd.locator('.hubble-slider-track').boundingBox())!;
  await page.mouse.move(bar.x + bar.width * 0.25, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width * 0.6, bar.y + bar.height / 2, { steps: 6 });
  await page.mouse.up();
  const level = Number(await lcd.locator('.hubble-slider-value').textContent());
  expect(level).toBeGreaterThan(45);
  await expect(lcd).toHaveClass(/hc-changed/);
  await f.locator('.hc-panel:not([hidden]) .hc-toolbar [data-action="toggle-pending-sends"]').click();
  await expect(f.locator('[data-pending-panel-line="lcd_brightness"] .hc-pending-change')).toHaveText('25 → ' + level);
  expect(sent).toEqual([]);
  await f.locator('[data-pending-panel="CY-RCP-1-30"]').getByRole('button', { name: /Send panel settings/ }).click();
  await expect.poll(() => sent).toEqual([{ deviceId: 'CY-RCP-1-30', edits: [{ id: 'lcd_brightness', value: level }] }]);
  await expect(lcd).not.toHaveClass(/hc-changed/);
  await expect(lcd.locator('.hubble-slider-value')).toHaveText(String(level));
  expect(errors).toEqual([]);
});

test('copying an RCP’s settings shows what changes on each other RCP, by what a button does on its firmware', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await simulatedRig(page, request);
  await f.locator('th[data-panel-heading="CY-RCP-1-30"]').click();
  await f.locator('[data-action="panel-copy"]').click();
  const dialog = f.getByRole('dialog', { name: /Copy .*settings to other RCPs/ });
  await expect(dialog).toBeVisible();
  // Iris Joystick isn't on 26.11.1rc1, so it is shown and not copied; IP Configuration is, under rc1's own number.
  await expect(dialog.locator('.cv-copy-refused').filter({ hasText: 'Button 7' })).toContainText('Not on 26.11.1rc1: no Iris Joystick');
  await expect(dialog.locator('.cv-copy-line:not(.cv-copy-refused)').filter({ hasText: 'Button 10' })).toContainText('System Menu → IP Configuration');
  await dialog.getByRole('button', { name: 'Copy settings' }).click();
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveText('IP Configuration');
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveClass(/hc-changed/);
  await expect(cell(f, 'button_7', 'CY-RCP-1-20')).toHaveText('Filters');
  await f.locator('.hc-panel:not([hidden]) .hc-toolbar [data-action="toggle-pending-sends"]').click();
  await f.locator('[data-action="send-all-pending"]').click();
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).not.toHaveClass(/hc-changed/);
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveText('IP Configuration');
  await expect(cell(f, 'lcd_brightness', 'CY-RCP-1-20').locator('.hubble-slider-value')).toHaveText('25');
  expect(errors).toEqual([]);
});
