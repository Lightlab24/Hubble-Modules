import { expect, test, type Page } from '@playwright/test';
import { cellEditor } from './sheet-cells.js';
import { choose, pickChoice } from './guide-controls.js';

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
  await expect(f.locator('[data-role="devices-part-name"]')).toHaveAttribute('data-hubble-count', '3');
  await f.locator('[data-tab="panel"]').click();
  // A panel's settings can be changed once it has said which firmware it runs, since its button list depends on it.
  for (const [serial, version] of [['CY-RCP-1-20', '26.11.1rc1'], ['CY-RCP-1-30', '26.11.1rc4']]) await expect(cell(f, '__firmware', serial)).toHaveText(version);
  return f;
}
const cell = (f: ReturnType<typeof ui>, setting: string, device: string) => f.locator(`td[data-panel-setting="${setting}"][data-panel-device="${device}"]`);

test('every RCP’s panel settings show side by side, named as the panel names them, from what each panel reports', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await simulatedRig(page, request);
  await expect(f.locator('#hc-tab-panel')).toHaveAttribute('data-hubble-count', '2');
  await expect(cell(f, '__firmware', 'CY-RCP-1-20')).toHaveText('26.11.1rc1');
  await expect(cell(f, '__firmware', 'CY-RCP-1-30')).toHaveText('26.11.1rc4');
  // CyanOS is a row of its own: the panel's own software doesn't follow it.
  await expect(cell(f, '__cyanos', 'CY-RCP-1-20')).toHaveText('26.11.1rc1');
  await expect(cell(f, '__cyanos', 'CY-RCP-1-30')).toHaveText('26.11.1rc4');
  await expect(f.locator('tr[data-panel-row="__firmware"] .cv-panel-label-text')).toHaveText('Panel software');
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
  await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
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
  await pickChoice(f, 'Send mode', 'Auto send');
  const lcd = cell(f, 'lcd_brightness', 'CY-RCP-1-20');
  await expect(lcd.locator('.hubble-slider-value')).toHaveText('40');
  await lcd.click({ position: { x: 225, y: 18 } });
  await page.keyboard.type('55');
  await page.keyboard.press('Enter');
  await expect(lcd.locator('.hubble-slider-value')).toHaveText('55');
  await expect(lcd).not.toHaveClass(/hc-changed/);
  // A number past the end is refused and nothing goes out. The cell says why, red, with no toast (Dec 14, 2026).
  await lcd.click({ position: { x: 225, y: 18 } });
  await page.keyboard.type('140');
  await page.keyboard.press('Enter');
  await expect(lcd).toHaveAttribute('data-hubble-cell-invalid', 'true');
  await expect(lcd).toHaveAttribute('title', /0 to 100/);
  await expect(f.locator('[data-hubble-toast]').filter({ hasText: '0 to 100' })).toHaveCount(0);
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
  await pickChoice(f, 'Send mode', 'Auto send');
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
  // The thumb keeps the keyboard through the redraw: an arrow steps it, and F2 (or Enter) opens Hubble's editor on its
  // cell, on the level it holds, to type another.
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: 'CY-RCP-1-20', edits: [{ id: 'lcd_brightness', value: pressed + 1 }] });
  await expect(number).toHaveText(String(pressed + 1));
  await page.keyboard.press('F2');
  await expect(cellEditor(f)).toHaveValue(String(pressed + 1));
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('66');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: 'CY-RCP-1-20', edits: [{ id: 'lcd_brightness', value: 66 }] });
  await expect(number).toHaveText('66');
  await expect(lcd).not.toHaveClass(/hc-changed/);
  // A digit typed on the thumb opens Hubble's editor typed over with it, as a digit typed on any cell does.
  await thumb.focus();
  await page.keyboard.press('7');
  await expect(cellEditor(f)).toHaveValue('7');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: 'CY-RCP-1-20', edits: [{ id: 'lcd_brightness', value: 72 }] });
  await expect(number).toHaveText('72');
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
  await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(f.locator('[data-pending-panel-line="lcd_brightness"] .hc-pending-change')).toHaveText('25 → ' + level);
  expect(sent).toEqual([]);
  await f.locator('[data-pending-panel="CY-RCP-1-30"]').getByRole('button', { name: /Send panel settings/ }).click();
  await expect.poll(() => sent).toEqual([{ deviceId: 'CY-RCP-1-30', edits: [{ id: 'lcd_brightness', value: level }] }]);
  await expect(lcd).not.toHaveClass(/hc-changed/);
  await expect(lcd.locator('.hubble-slider-value')).toHaveText(String(level));
  expect(errors).toEqual([]);
});

// RCP 1 on Dec 4, 2026: 26.11.1rc4 went on from the Firmware tab, and the RCP came back with its settings started
// afresh, its panel software on 26.11.1rc3. The page went on showing settings the panel no longer had, read CyanOS's
// version as the panel's, and couldn't change the encoders, buttons or camlock the panel hadn't reported again.
test('an RCP whose settings start afresh shows only what it reports, tells CyanOS apart, and takes the rest when chosen', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const sent: { deviceId: string; edits: { id: string; value: unknown }[] }[] = [];
  page.on('request', item => { const body = item.postData(); if (body?.includes('"panel-settings-send"')) sent.push(JSON.parse(body).value); });
  const simulate = (data: object) => request.post('/__simulate', { data });
  // Master RCP restarts as a firmware install restarts it: its broker drops the link and answers again a moment later.
  const restart = async (panel: object) => {
    await simulate({ mqttControls: panel, power: { device: 1, on: false } });
    await simulate({ power: { device: 1, on: true } });
  };
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await restart({ panelSettings: { 'rcp/encoders': '5 7 8 12', 'rcp/assignables': '0 0 0 0 0 62 61 64 120 7 145', 'rcp/dual_assignables': '1', 'rcp/lcd_brightness': '40', 'ij/camlock': 'a' }, panelVersion: '26.11.1rc1', osVersion: 'CyanOS 26.11.1rc1', activeCamera: 'a' });
  await page.goto('/'); const f = ui(page);
  await expect(f.locator('[data-role="saved-label"]')).toContainText('Workspace saved');
  await f.locator('[data-tab="panel"]').click();
  const rcp = 'CY-RCP-1-20';
  await expect(cell(f, '__firmware', rcp)).toHaveText('26.11.1rc1', { timeout: 10000 });
  await expect(cell(f, '__cyanos', rcp)).toHaveText('26.11.1rc1');
  await expect(cell(f, 'encoder_4', rcp)).toHaveText('CONTRAST');
  await expect(cell(f, 'dual_assignables', rcp).locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'true');
  // 26.11.1rc4 goes on, and the panel's settings start afresh.
  await restart({ panelSettings: { 'rcp/lcd_brightness': '100', 'rcp/btn_pass_brightness': '42', 'rcp/oled_brightness': '29', 'ij/js_shaft_capa': 'iris', 'ij/js_shaft_mode': 'relative' }, panelVersion: '26.11.1rc3', osVersion: 'CyanOS 26.11.1rc4', activeCamera: 'a' });
  await expect(cell(f, '__cyanos', rcp)).toHaveText('26.11.1rc4', { timeout: 10000 });
  await expect(cell(f, '__firmware', rcp)).toHaveText('26.11.1rc3');
  // Nothing the panel no longer has is shown: Display all assignables is back to its factory Off, and the encoders
  // and buttons, whose factory values aren't known, say so and can still be chosen. Camlock, which the joystick
  // clears when it is off, reads Off.
  await expect(cell(f, 'dual_assignables', rcp).locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'false');
  await expect(cell(f, 'lcd_brightness', rcp).locator('.hubble-slider-value')).toHaveText('100');
  for (const setting of ['encoder_4', 'button_6', 'lock_pwr']) {
    await expect(cell(f, setting, rcp)).toHaveText('Not reported');
    await expect(cell(f, setting, rcp)).not.toHaveAttribute('aria-readonly', 'true');
  }
  await expect(cell(f, 'camlock', rcp).locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'false');
  await pickChoice(f, 'Send mode', 'Auto send');
  const choose = async (setting: string, option: string) => {
    await cell(f, setting, rcp).click();
    await page.keyboard.press('Enter');
    await f.getByRole('listbox').getByRole('option', { name: option, exact: true }).click();
  };
  // Camlock goes at once. On locks the joystick to the camera the RCP has selected, as the panel's own menu does,
  // and Off clears it rather than sending the "0" the joystick takes as a camera (RCP 1, Dec 4, 2026).
  await cell(f, 'camlock', rcp).locator('[role="checkbox"]').click();
  await expect.poll(() => sent).toEqual([{ deviceId: rcp, edits: [{ id: 'camlock', value: true }] }]);
  await expect(cell(f, 'camlock', rcp).locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'true');
  await expect(cell(f, 'camlock', rcp)).not.toHaveClass(/hc-changed/);
  await cell(f, 'camlock', rcp).locator('[role="checkbox"]').click();
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: rcp, edits: [{ id: 'camlock', value: false }] });
  await expect(cell(f, 'camlock', rcp).locator('[role="checkbox"]')).toHaveAttribute('aria-checked', 'false');
  await expect(cell(f, 'camlock', rcp)).not.toHaveClass(/hc-changed/);
  // The four encoders are one setting on the panel, and it hasn't reported them: one chosen goes at once, the
  // others as Not assigned, and the panel then reports all four.
  await choose('encoder_1', 'ND');
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: rcp, edits: [{ id: 'encoder_1', value: 'nd' }] });
  for (const [setting, label] of [['encoder_1', 'ND'], ['encoder_2', 'Not assigned'], ['encoder_3', 'Not assigned'], ['encoder_4', 'Not assigned']]) {
    await expect(cell(f, setting, rcp)).toHaveText(label);
    await expect(cell(f, setting, rcp)).not.toHaveClass(/hc-changed/);
  }
  await choose('encoder_2', 'TINT');
  await expect(cell(f, 'encoder_2', rcp)).toHaveText('TINT');
  await expect(cell(f, 'encoder_1', rcp)).toHaveText('ND');
  // Button 1 to Scene Menu on RCP 1 (Dec 4, 2026). In Manual, the change waits and says what else it sends.
  await pickChoice(f, 'Send mode', 'Manual');
  await choose('button_1', 'Scene Menu');
  await expect(cell(f, 'button_1', rcp)).toHaveClass(/hc-changed/);
  await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await expect(f.locator('[data-pending-panel-line="button_1"] .hc-pending-change')).toHaveText('Not reported → Scene Menu');
  await expect(f.locator('[data-pending-panel-line="button_1"] .hc-pending-status')).toHaveText('The panel hasn’t reported its buttons. The ones you don’t choose are sent as Not assigned, and LOCK/PWR as Power');
  await f.locator('[data-pending-panel-send="' + rcp + '"]').click();
  await expect.poll(() => sent.at(-1)).toEqual({ deviceId: rcp, edits: [{ id: 'button_1', value: 'scene-menu' }] });
  await expect(cell(f, 'button_1', rcp)).toHaveText('Scene Menu');
  await expect(cell(f, 'button_1', rcp)).not.toHaveClass(/hc-changed/);
  await expect(cell(f, 'button_2', rcp)).toHaveText('Not assigned');
  await expect(cell(f, 'lock_pwr', rcp)).toHaveText('System › Power');
  expect(errors).toEqual([]);
});

test('copying an RCP’s settings shows what changes on each other RCP, by what a button does on its firmware', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const f = await simulatedRig(page, request);
  await f.locator('th[data-panel-heading="CY-RCP-1-30"]').click();
  await f.locator('[data-action="panel-copy"]').click();
  const dialog = f.getByRole('dialog', { name: /Copy .*settings to other RCPs/ });
  await expect(dialog).toBeVisible();
  // A review read before pressing is Hubble's wide dialog, each change on its one line (at 380px 14 of 18 wrapped).
  await expect(dialog).toHaveAttribute('data-hubble-dialog', 'wide');
  await expect(dialog.locator('.cv-copy-line').first()).toBeVisible();
  expect(await dialog.locator('.cv-copy-line').evaluateAll(lines => lines.filter(line => line.getBoundingClientRect().height > 30).length)).toBe(0);
  // Iris Joystick isn't on 26.11.1rc1, so it is shown and not copied; IP Configuration is, under rc1's own number.
  await expect(dialog.locator('.cv-copy-refused').filter({ hasText: 'Button 7' })).toContainText('Not on 26.11.1rc1: no Iris Joystick');
  await expect(dialog.locator('.cv-copy-line:not(.cv-copy-refused)').filter({ hasText: 'Button 10' })).toContainText('System Menu → IP Configuration');
  await dialog.getByRole('button', { name: 'Copy settings' }).click();
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveText('IP Configuration');
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveClass(/hc-changed/);
  await expect(cell(f, 'button_7', 'CY-RCP-1-20')).toHaveText('Filters');
  await f.locator('.hc-panel:not([hidden]) [data-hubble-strip="toolbar"] [data-action="toggle-pending-sends"]').click();
  await f.locator('[data-action="send-all-pending"]').click();
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).not.toHaveClass(/hc-changed/);
  await expect(cell(f, 'button_10', 'CY-RCP-1-20')).toHaveText('IP Configuration');
  await expect(cell(f, 'lcd_brightness', 'CY-RCP-1-20').locator('.hubble-slider-value')).toHaveText('25');
  expect(errors).toEqual([]);
});
