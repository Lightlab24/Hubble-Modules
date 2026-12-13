// Owner decisions 28, 38, 39, 43 and 45, through real clicks and keys on the real page: Setup and Master are view pills in the tab
// row under the header and the settings sheets are worksheet tabs under the sheet; an FS-HDR's name and a channel's name can be
// cleared to blank and stay blank, wait for a unit that is not live, and give way to the names of another unit put on the row.
// Runs against tools/preview.ts with two simulated units; nothing reaches a real unit.
//   PREVIEW_SIMULATED=2 PREVIEW_STATE_MS=300 node --import tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> node tools/qa-views.mjs
// ONLY=views or ONLY=names runs one half. CLASSIC=1 shows scrollbars as a Mac with a mouse does. SHOTS=<folder> keeps pictures.
import assert from 'node:assert/strict';
const { chromium, expect } = await import(process.env.PLAYWRIGHT ?? '@playwright/test');
const origin = process.env.PREVIEW_ORIGIN ?? 'http://127.0.0.1:43971', shots = process.env.SHOTS, only = process.env.ONLY;
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true, ...(process.env.CLASSIC === '1' ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}) });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 2 })).newPage();
const errors = [], missing = []; page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
page.on('response', response => { if (response.status() >= 400) missing.push(response.status() + ' ' + new URL(response.url()).pathname); });
const state = async () => (await fetch(origin + '/fixture/state')).json();
const unitOf = async id => (await state()).document.units.find(unit => unit.id === id);
/** What the worker last published about each unit, the name it reports included. */
const liveUnits = async () => (await state()).published.values.units;
const check = text => console.log('ok - ' + text);
const f = page.frameLocator('iframe');
const frame = async () => (await page.$('iframe')).contentFrame();
const views = f.getByRole('tablist', { name: 'FS-HDR views' }), worksheets = f.getByRole('tablist', { name: 'Worksheets' });
const pill = name => views.getByRole('tab', { name: new RegExp('^' + name) });
const sheetTab = name => worksheets.getByRole('tab', { name: new RegExp('^' + name) });
const cell = (row, column) => f.locator(`.sheet-scroll:not([hidden]) td[data-hubble-row="${row}"][data-hubble-column="${column}"]`);
const failureToast = f.locator('[data-hubble-toast=card][data-tone=failure]');
const nameField = f.getByRole('textbox', { name: 'Sheet name' }), refused = f.getByRole('alert');
const shot = async name => { if (shots) await page.screenshot({ path: shots + '/' + name + '.png' }); };
const loaded = async () => { await expect(f.locator('#fleet-status')).toHaveText('2 units / 2 simulated', { timeout: 20000 }); await expect(f.locator('#save-status')).toHaveText('Workspace saved'); };
/**
 * From a real input to the first frame that shows its result: a loop reads the page once per frame, in a task posted from
 * each requestAnimationFrame (after the paint), from before the input. `done` is a test of the page run in each frame.
 */
async function framesTo(event, done, act) {
  const target = await frame();
  await target.evaluate(([event, done]) => {
    const test = new Function('return (' + done + ')()');
    const seen = window.__seen = { input: 0, shown: 0, frames: 0 };
    addEventListener(event, e => { if (!seen.input) seen.input = e.timeStamp; }, { capture: true, once: true });
    const step = () => requestAnimationFrame(() => setTimeout(() => {
      if (seen.input) seen.frames++;
      if (seen.input && !seen.shown && test()) { seen.shown = performance.now(); return; }
      if (performance.now() - (seen.input || performance.now()) < 2000) step();
    }));
    step();
  }, [event, done.toString()]);
  await act();
  await page.waitForTimeout(400);
  const seen = await target.evaluate(() => window.__seen);
  assert.ok(seen.input && seen.shown, 'the result showed within 2 s of the ' + event);
  return { ms: Math.round(seen.shown - seen.input), frames: seen.frames };
}
try {
  await page.goto(origin);
  await loaded();

  if (only !== 'names') {
    // The tab row under the header holds Setup and Master as one pill group; the plan opens on Setup.
    await expect(views.getByRole('tab')).toHaveCount(2);
    await expect(pill('Setup')).toHaveAttribute('aria-selected', 'true'); await expect(pill('Master')).toHaveAttribute('aria-selected', 'false');
    await expect(pill('Setup')).toHaveAttribute('aria-label', 'Setup, 2'); await expect(pill('Master')).toHaveAttribute('aria-label', 'Master, 8');
    const rows = await (await frame()).evaluate(() => ['[data-hubble-page-header]', '#view-tabs', '#toolbar'].map(selector => Math.round(document.querySelector(selector).getBoundingClientRect().top)));
    assert.ok(rows[0] < rows[1] && rows[1] < rows[2], 'the pills sit between the header and the toolbar: ' + rows);
    check('Setup and Master are pills in the tab row under the header, with Setup open and their counts');
    // Each pill controls its view's panel, which its pill names, as the skill's view tabs have it.
    for (const name of ['Setup', 'Master']) {
      const id = await pill(name).getAttribute('id'), panel = f.locator('#viewport-' + name.toLowerCase());
      assert.ok(id, name + '’s pill has an id');
      await expect(pill(name)).toHaveAttribute('aria-controls', 'viewport-' + name.toLowerCase());
      await expect(panel).toHaveAttribute('role', 'tabpanel'); await expect(panel).toHaveAttribute('aria-labelledby', id);
    }
    await expect(f.getByRole('tabpanel', { name: /^Setup/ })).toBeVisible();
    check('each pill controls its view’s tab panel, which the pill names');
    // The bar under the sheet keeps + and the settings sheets, none chosen while Setup is open.
    await expect(worksheets.getByRole('tab')).toHaveCount(1);
    await expect(sheetTab('HDR')).toHaveAttribute('aria-selected', 'false');
    await expect(worksheets.getByRole('tab', { name: /^(Setup|Master)/ })).toHaveCount(0);
    await expect(f.getByRole('button', { name: 'Add sheet' })).toBeVisible();
    check('the worksheet bar holds + and HDR only, with no worksheet chosen while Setup is open');
    await shot('views-setup');

    // A press on Master opens Master, lit in the frame after the press.
    const toMaster = await framesTo('click', () => document.querySelector('[data-hubble-key="view-master"]')?.getAttribute('aria-selected') === 'true' && !document.getElementById('viewport-master').hidden && getComputedStyle(document.querySelector('[data-hubble-key="view-master"]')).backgroundColor !== getComputedStyle(document.querySelector('[data-hubble-key="view-setup"]')).backgroundColor, () => pill('Master').click());
    await expect(pill('Master')).toHaveAttribute('aria-selected', 'true'); await expect(pill('Setup')).toHaveAttribute('aria-selected', 'false');
    await expect(f.locator('#viewport-master')).toBeVisible(); await expect(f.locator('#master-summary')).toBeVisible();
    await expect(f.getByRole('tabpanel', { name: /^Master/ })).toBeVisible();
    await expect.poll(async () => (await state()).document.activeSheetId).toBe('master');
    check(`a press on Master opens the Master sheet and lights its pill (${toMaster.ms} ms, ${toMaster.frames} frame(s) from the click), and the plan saves it`);

    // A press on HDR opens it: HDR is chosen in the bar and neither pill is.
    await sheetTab('HDR').click();
    await expect(sheetTab('HDR')).toHaveAttribute('aria-selected', 'true');
    await expect(pill('Setup')).toHaveAttribute('aria-selected', 'false'); await expect(pill('Master')).toHaveAttribute('aria-selected', 'false');
    await expect(f.locator('#viewport-channels')).toBeVisible();
    const lit = await (await frame()).evaluate(() => [...document.querySelectorAll('#view-tabs [role=tab]')].map(tab => getComputedStyle(tab).backgroundColor));
    assert.equal(lit[0], lit[1], 'no pill is lit while a settings sheet is open');
    check('with HDR open no pill is chosen or lit');
    await shot('views-hdr');

    // The keys: Hubble makes the pills one Tab stop; Left and Right move and open, as a click would.
    await pill('Setup').focus();
    await page.keyboard.press('ArrowRight');
    await expect(pill('Master')).toHaveAttribute('aria-selected', 'true'); await expect(pill('Master')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(pill('Setup')).toHaveAttribute('aria-selected', 'true'); await expect(f.locator('#viewport-setup')).toBeVisible();
    await expect(pill('Setup')).toHaveAttribute('tabindex', '0'); await expect(pill('Master')).toHaveAttribute('tabindex', '-1');
    check('Right and Left move between the pills and open them, and the open one is the Tab stop');

    // The open view is saved with the plan, so the page opens on it again.
    await pill('Master').click();
    await expect.poll(async () => (await state()).document.activeSheetId).toBe('master');
    await page.reload(); await loaded();
    await expect(pill('Master')).toHaveAttribute('aria-selected', 'true'); await expect(f.locator('#viewport-master')).toBeVisible();
    check('the page opens again on the view the plan has open');

    // + still adds a settings sheet, which opens in the bar. Setup's and Master's names are kept off it by Hubble's sheet name
    // dialog (the page hands them over as reservedNames): refused under the field, in any case, with the typed name kept and
    // the dialog open, and no toast.
    await f.getByRole('button', { name: 'Add sheet' }).click(); await nameField.fill('setup'); await nameField.press('Enter');
    await expect(refused).toHaveText('This name is reserved on this page.');
    await expect(nameField).toHaveValue('setup'); await expect(f.getByRole('dialog', { name: 'New sheet' })).toBeVisible();
    await expect(failureToast).toHaveCount(0);
    assert.equal((await state()).document.sheets.map(sheet => sheet.name).join(), 'Setup,Master,HDR', 'nothing is added');
    await nameField.fill('Levels'); await expect(refused).toHaveCount(0); await nameField.press('Enter');
    await expect(sheetTab('Levels')).toHaveAttribute('aria-selected', 'true');
    await expect(pill('Master')).toHaveAttribute('aria-selected', 'false');
    await expect.poll(async () => (await state()).document.sheets.map(sheet => sheet.name).join()).toBe('Setup,Master,HDR,Levels');
    check('+ adds a settings sheet that opens in the bar; Hubble’s dialog refuses Setup’s name in it with the name kept, and no toast');
    // Rename, move and remove, from the tab's own menu.
    await f.getByRole('button', { name: 'Levels options' }).click(); await f.getByRole('menuitem', { name: 'Rename sheet…' }).click();
    await nameField.fill(' MASTER '); await nameField.press('Enter');
    await expect(refused).toHaveText('This name is reserved on this page.');
    await expect(nameField).toHaveValue(' MASTER '); await expect(f.getByRole('dialog', { name: 'Rename sheet' })).toBeVisible();
    await expect(failureToast).toHaveCount(0);
    await nameField.fill('Crop'); await nameField.press('Enter');
    await expect(sheetTab('Crop')).toBeVisible();
    await f.getByRole('button', { name: 'HDR options' }).click(); await f.getByRole('menuitem', { name: 'Move sheet to end' }).click();
    await expect.poll(async () => (await state()).document.sheets.map(sheet => sheet.name).join()).toBe('Setup,Master,Crop,HDR');
    await expect(worksheets.getByRole('tab')).toHaveText([/^Crop/, /^HDR/]);
    await f.getByRole('button', { name: 'Crop options' }).click(); await f.getByRole('menuitem', { name: 'Remove sheet' }).click();
    await expect.poll(async () => (await state()).document.sheets.map(sheet => sheet.name).join()).toBe('Setup,Master,HDR');
    await expect(sheetTab('HDR')).toHaveAttribute('aria-selected', 'true');
    // The settings sheets are optional beside Setup and Master (minSheets 0): the last one's Remove is on, with no "Keep at
    // least one sheet". It is removed at the end, once the names half has used HDR.
    await f.getByRole('button', { name: 'HDR options' }).click();
    await expect(f.getByRole('menuitem', { name: 'Remove sheet' })).not.toHaveAttribute('aria-disabled', 'true');
    await expect(f.getByText('Keep at least one sheet')).toHaveCount(0);
    await page.keyboard.press('Escape');
    check('a settings sheet renames (Master refused in the dialog), moves to the end and is removed from its tab’s menu; the last one can go too');
    await pill('Setup').click(); await expect(f.locator('#viewport-setup')).toBeVisible();
  }

  if (only !== 'views') {
    if (only === 'names') await f.getByRole('tab', { name: /^Setup/ }).first().click();
    await expect(f.locator('#viewport-setup')).toBeVisible();
    // Delete on an FS-HDR name: blank at once, in the frame after the key.
    await cell('sim-1', 'unit-name').click();
    const cleared = await framesTo('keydown', () => document.querySelector('.sheet-scroll:not([hidden]) td[data-hubble-row="sim-1"][data-hubble-column="unit-name"]')?.textContent.trim() === '', () => page.keyboard.press('Delete'));
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    // It shows nothing, not Hubble's dash for an empty cell, and is heard as nothing (decision 38).
    await expect(cell('sim-1', 'unit-name').locator('[data-hubble-cell-empty]')).toHaveCount(0);
    assert.doesNotMatch(await cell('sim-1', 'unit-name').ariaSnapshot(), /Empty/);
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-name']).toBe('');
    assert.equal('SystemName' in (await unitOf('sim-1')).values, false, 'nothing is staged for the unit');
    // The simulated unit's own name is kept beside the blank, so a rename outside the plan can be followed (decision 39).
    await expect.poll(async () => (await unitOf('sim-1')).cleared?.['unit-name']).toBe('Simulated 1');
    check(`Delete on an FS-HDR name leaves it blank (${cleared.ms} ms, ${cleared.frames} frame(s) from the key), showing nothing, and saves it blank with the unit's own name kept beside it`);
    // An emptied edit, committed with Enter, on a channel's name.
    await cell('sim-2', 'ChannelName1').dblclick();
    const editor = f.locator('input:focus'); await expect(editor).toHaveValue('Video 1');
    await editor.fill(''); await editor.press('Enter');
    await expect(cell('sim-2', 'ChannelName1')).toHaveText('');
    await expect.poll(async () => (await unitOf('sim-2')).values.ChannelName1).toBe('');
    // Backspace on another.
    await cell('sim-2', 'ChannelName2').click(); await page.keyboard.press('Backspace');
    await expect(cell('sim-2', 'ChannelName2')).toHaveText('');
    await expect.poll(async () => (await unitOf('sim-2')).values.ChannelName2).toBe('');
    for (const label of ['ChannelName1', 'ChannelName2']) await expect(cell('sim-2', label).locator('[data-hubble-cell-empty]')).toHaveCount(0);
    check('an emptied edit with Enter and Backspace leave a channel’s name blank, saved blank, and both show nothing');
    // Nothing waits to send: the unit can't hold a blank name, and keeps its own.
    await expect(f.locator('#pending-status')).toHaveText('Nothing waiting to send'); await expect(f.locator('#send-all-bar')).toBeDisabled();
    check('a blank name is not sent: nothing waits in Not sent');
    await shot('names-blank');
    // Setting details: the blank is Hubble's own, and the length it gives is the unit's limit, not Hubble's.
    await cell('sim-1', 'unit-name').click(); await f.locator('#details-toggle').click();
    const detailRows = f.getByRole('list', { name: 'FS-HDR name' }).getByRole('listitem');
    await expect(detailRows).toHaveText([/^Row\s*FS-HDR 1$/, /^Unit has\s*Simulated 1$/, /^Staged\s*Blank here, not sent$/, /^Unit allows\s*1 to 20 characters$/]);
    await f.locator('#details-toggle').click(); await expect(f.getByRole('list', { name: 'FS-HDR name' })).toHaveCount(0);
    check('Setting details says the name is blank here, not sent, and that 1 to 20 characters is what the unit allows');

    // Undo takes the blank away and the channel shows the unit's name again; Redo makes it blank again.
    await cell('sim-2', 'ChannelName2').click(); await page.keyboard.press('Meta+z');
    await expect(cell('sim-2', 'ChannelName2')).toHaveText('Video 2');
    await expect.poll(async () => 'ChannelName2' in (await unitOf('sim-2')).values).toBe(false);
    await page.keyboard.press('Meta+Shift+z');
    await expect(cell('sim-2', 'ChannelName2')).toHaveText('');
    await expect.poll(async () => (await unitOf('sim-2')).values.ChannelName2).toBe('');
    check('Undo brings the unit’s own name back to the cell, and Redo clears it again');

    // Neither the unit's own names, the state that keeps arriving, Refresh all nor a reload fills them again.
    await page.waitForTimeout(1500);
    await expect(cell('sim-1', 'unit-name')).toHaveText(''); await expect(cell('sim-2', 'ChannelName1')).toHaveText('');
    await f.locator('#refresh-units').click();
    await expect(f.locator('#refresh-units')).not.toHaveAttribute('aria-busy', 'true', { timeout: 15000 });
    await expect(f.locator('#fleet-status')).toHaveText('2 units / 2 simulated', { timeout: 15000 });
    await page.waitForTimeout(800);
    await expect(cell('sim-1', 'unit-name')).toHaveText(''); await expect(cell('sim-2', 'ChannelName1')).toHaveText('');
    await page.reload(); await loaded();
    await expect(cell('sim-1', 'unit-name')).toHaveText(''); await expect(cell('sim-2', 'ChannelName1')).toHaveText(''); await expect(cell('sim-2', 'ChannelName2')).toHaveText('');
    const kept = await unitOf('sim-1'), live = await liveUnits();
    assert.equal(kept.values['unit-name'], ''); assert.equal(live['sim-1'].name, 'Simulated 1', 'the simulated unit keeps its own name');
    check('the blanks stay through the state that keeps arriving, Refresh all and a reload; the unit keeps its own name');

    // On HDR the name and channel cells are blank; the line over the unit's rows names it by its place in Setup.
    await f.getByRole('tab', { name: /^HDR/ }).click();
    await expect(cell('sim-1#1', 'row-unit')).toHaveText(''); await expect(cell('sim-2#1', 'row-label')).toHaveText(''); await expect(cell('sim-2#3', 'row-label')).toHaveText('Video 3');
    await expect(f.locator('.sheet-scroll:not([hidden]) .unit-heading-row').first()).toContainText('FS-HDR 1');
    check('on HDR the blank names stay blank, and the line over the unit says FS-HDR 1');
    await shot('names-hdr');
    // With channels in columns there is no line over a unit's channels: the FS-HDR row is what says which unit a column is,
    // so a blank name shows its place there, unsaved. A blank channel name stays blank in the Input label row.
    const across = (setting, channel) => f.locator(`.sheet-scroll:not([hidden]) td[data-hubble-row="${setting}"][data-hubble-column="${channel}"]`);
    await f.getByRole('radio', { name: 'In columns' }).click();
    for (const channel of [1, 2, 3, 4]) { await expect(across('row-unit', 'sim-1#' + channel)).toHaveText('FS-HDR 1'); await expect(across('row-unit', 'sim-2#' + channel)).toHaveText('Simulated 2'); }
    await expect(across('row-label', 'sim-2#1')).toHaveText(''); await expect(across('row-label', 'sim-2#3')).toHaveText('Video 3');
    assert.equal((await unitOf('sim-1')).values['unit-name'], '', 'the stand-in is not saved');
    check('with channels in columns the FS-HDR row names a blank unit FS-HDR 1, unsaved, and a blank channel name stays blank');
    await shot('names-columns');
    await f.getByRole('radio', { name: 'In rows' }).click();
    await expect(cell('sim-1#1', 'row-unit')).toHaveText('');

    // Typing a name again stages it, and Send all writes it to the unit, which confirms it.
    await f.getByRole('tab', { name: /^Setup/ }).first().click();
    await cell('sim-1', 'unit-name').dblclick();
    await f.locator('input:focus').fill('CAM A'); await f.locator('input:focus').press('Enter');
    await expect(cell('sim-1', 'unit-name')).toHaveText('CAM A');
    await expect(f.locator('#send-all-bar')).toHaveAttribute('data-hubble-count', '1');
    await f.locator('#send-all-bar').click();
    await expect(f.locator('#pending-status')).toHaveText('Nothing waiting to send', { timeout: 15000 });
    await expect.poll(async () => (await liveUnits())['sim-1'].name).toBe('CAM A');
    await expect(cell('sim-1', 'unit-name')).toHaveText('CAM A');
    check('a name typed again is staged and sent, and the unit takes it');
    // Undo after that send brings the blank back, and it stays: the unit's name is now the one Hubble sent it, which is no
    // rename at the unit (decision 39). Redo brings the name back with nothing to send.
    await cell('sim-1', 'unit-name').click(); await page.keyboard.press('Meta+z');
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    await page.waitForTimeout(1500);
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    await expect.poll(async () => (await unitOf('sim-1')).cleared?.['unit-name']).toBe('CAM A');
    assert.equal((await unitOf('sim-1')).values['unit-name'], '');
    await page.keyboard.press('Meta+Shift+z');
    await expect(cell('sim-1', 'unit-name')).toHaveText('CAM A');
    await expect(f.locator('#pending-status')).toHaveText('Nothing waiting to send');
    check('Undo after a name typed over a blank is sent brings the blank back to stay beside the name the unit took, and Redo the name with nothing to send');
    // A channel's name typed over a blank and sent leaves nothing of itself in Undo: the next Undo is the edit before it.
    await cell('sim-2', 'unit-allow').click(); await expect.poll(async () => (await unitOf('sim-2')).values['unit-allow']).toBe('FALSE');
    await page.keyboard.press('Space'); await expect.poll(async () => (await unitOf('sim-2')).values['unit-allow']).toBe('TRUE');
    await cell('sim-2', 'ChannelName2').click(); await page.keyboard.type('Wide'); await page.keyboard.press('Enter');
    await expect(cell('sim-2', 'ChannelName2')).toHaveText('Wide');
    await f.locator('#send-all-bar').click();
    await expect(f.locator('#pending-status')).toHaveText('Nothing waiting to send', { timeout: 15000 });
    await cell('sim-2', 'ChannelName2').click(); await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await unitOf('sim-2')).values['unit-allow']).toBe('FALSE');
    await expect(cell('sim-2', 'ChannelName2')).toHaveText('Wide');
    await page.keyboard.press('Meta+Shift+z'); await expect.poll(async () => (await unitOf('sim-2')).values['unit-allow']).toBe('TRUE');
    check('after a channel name typed over a blank is sent, the first Undo is the edit before it (Allow sends)');
    // A Mode chosen in Setup builds the simulated unit again, in which Ch 1's name is another of its settings: its blank name
    // and blank Ch 1 stay blank in 4K/UHD and back in HD/SD (decision 39: no rename).
    await cell('sim-2', 'unit-name').click(); await page.keyboard.press('Delete');
    await expect.poll(async () => (await unitOf('sim-2')).cleared?.['unit-name']).toBe('Simulated 2');
    for (const [typed, mode] of [['4K', '2'], ['HD', '1']]) {
      await cell('sim-2', 'unit-mode').click(); await page.keyboard.type(typed); await page.waitForTimeout(300); await page.keyboard.press('Enter');
      await expect.poll(async () => (await liveUnits())['sim-2']?.modeValue, { timeout: 15000 }).toBe(mode);
      await page.waitForTimeout(1500);
      await expect(cell('sim-2', 'unit-name')).toHaveText(''); await expect(cell('sim-2', 'ChannelName1')).toHaveText('');
      const unit = await unitOf('sim-2');
      assert.equal(unit.values['unit-name'], ''); assert.equal(unit.values.ChannelName1, ''); assert.equal((await liveUnits())['sim-2'].name, 'Simulated 2');
    }
    check('a Mode chosen in Setup is no rename: a simulated unit’s blank name and blank Ch 1 stay blank in 4K/UHD and back in HD/SD');
    // With Auto send: the name cleared, a name typed over the blank (sent as it is committed), then Undo twice. The first puts the
    // blank back beside the name the unit took; the second undoes the clear and is not refused, though the name kept beside
    // the blank has changed since the clear (it is the unit's, not the operator's). The plan then takes the unit's own name.
    const sendMode = name => f.locator('#send-mode').getByRole('radio', { name });
    await sendMode('Auto send').click(); await expect.poll(async () => (await state()).document.autoSend).toBe(true);
    await cell('sim-1', 'unit-name').click(); await page.keyboard.press('Delete');
    await expect.poll(async () => (await unitOf('sim-1')).cleared?.['unit-name']).toBe('CAM A');
    await cell('sim-1', 'unit-name').dblclick(); await f.locator('input:focus').fill('CAM U'); await f.locator('input:focus').press('Enter');
    await expect.poll(async () => (await liveUnits())['sim-1'].name, { timeout: 15000 }).toBe('CAM U');
    await expect(f.locator('#pending-status')).toHaveText('Nothing waiting to send', { timeout: 15000 });
    await cell('sim-1', 'unit-name').click(); await page.keyboard.press('Meta+z');
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    await expect.poll(async () => (await unitOf('sim-1')).cleared?.['unit-name']).toBe('CAM U');
    await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-name']).not.toBe('');
    await page.waitForTimeout(1000);
    await expect(cell('sim-1', 'unit-name')).toHaveText('CAM U'); await expect(cell('sim-1', 'unit-name')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(f.locator('#save-status')).toHaveText('Workspace saved'); await expect(failureToast).toHaveCount(0);
    assert.equal((await unitOf('sim-1')).values['unit-name'], 'CAM U'); assert.equal((await unitOf('sim-1')).cleared, undefined);
    await sendMode('Manual').click(); await expect.poll(async () => (await state()).document.autoSend).toBe(false);
    check('with Auto send, a name typed over a blank and sent, then Undo twice: the blank comes back, then the clear is undone with nothing refused');
    // A name typed and not sent, then Delete: the page asks to keep the unit's own name beside the blank, not the typed one, in
    // the clear's own save (decision 39, ui-grid.ts keepCleared), and the blank stays over the states that follow.
    const saves = [], onSave = request => { if (request.url().endsWith('/fixture/call') && request.postDataJSON()?.commandId === 'save') saves.push(request.postDataJSON().value.operation); };
    page.on('request', onSave);
    await cell('sim-1', 'unit-name').dblclick(); await f.locator('input:focus').fill('CAM T'); await f.locator('input:focus').press('Enter');
    await expect.poll(async () => (await unitOf('sim-1')).values.SystemName).toBe('CAM T');
    await cell('sim-1', 'unit-name').click(); await page.keyboard.press('Delete');
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    await expect.poll(() => saves.some(operation => operation.edits?.some(item => item.rowId === 'sim-1' && item.columnId === 'unit-name' && item.value === ''))).toBe(true);
    page.off('request', onSave);
    const clear = saves.find(operation => operation.edits?.some(item => item.rowId === 'sim-1' && item.columnId === 'unit-name' && item.value === ''));
    assert.deepEqual(clear.edits.find(item => item.columnId === 'cleared:unit-name'), { rowId: 'sim-1', columnId: 'cleared:unit-name', value: 'CAM U', expected: '' }, 'the clear itself keeps the unit’s own name');
    await expect.poll(async () => (await unitOf('sim-1')).cleared?.['unit-name']).toBe('CAM U');
    await page.waitForTimeout(1000);
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    const blanked = await unitOf('sim-1');
    assert.equal(blanked.values['unit-name'], ''); assert.equal(blanked.cleared?.['unit-name'], 'CAM U'); assert.equal('SystemName' in blanked.values, false);
    await expect(f.locator('#pending-status')).toHaveText('Nothing waiting to send');
    check('a name typed and not sent, then Delete: the clear keeps the unit’s own name, not the typed one, and the blank stays');
    // Cleared again and then made a real unit: the name the simulated unit took is not staged for the real one.
    await cell('sim-1', 'unit-name').click(); await page.keyboard.press('Delete');
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    // A press on the tick turns it off.
    await cell('sim-1', 'unit-simulated').click();
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-simulated']).toBe('FALSE');
    await expect(cell('sim-1', 'unit-name')).toHaveText('');
    const real = await unitOf('sim-1');
    assert.equal(real.values['unit-name'], ''); assert.equal('SystemName' in real.values, false, 'the simulated unit’s name is not staged for the real one');
    // Another unit is at the row now (decision 45): its blank gives way to the first name that unit reports, none yet here.
    assert.equal(real.cleared, undefined); assert.deepEqual(real.followFirst, ['unit-name']);
    await expect(cell('sim-1', 'unit-name')).not.toHaveAttribute('data-hubble-cell-not-sent', /.+/);
    check('a blank name stays blank when the unit stops being simulated, marked to take the name of the unit there once it reports one');
    // Decision 43: the row's unit is not live (no address), so a name cleared now waits for it, with the Waiting look a setting
    // staged for it has, in the frame after the key, and keeps nothing until the unit reports.
    // A name typed there takes the mark away, and Cmd+Z puts it back with the blank; Cmd+Shift+Z types the name again.
    await cell('sim-1', 'unit-name').dblclick(); await f.locator('input:focus').fill('Desk'); await f.locator('input:focus').press('Enter');
    await expect(cell('sim-1', 'unit-name')).toHaveAttribute('data-hubble-cell-not-sent', 'Waiting');
    await expect.poll(async () => (await unitOf('sim-1')).followFirst).toBe(undefined);
    await cell('sim-1', 'unit-name').click(); await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await unitOf('sim-1')).followFirst).toEqual(['unit-name']);
    await expect(cell('sim-1', 'unit-name')).toHaveText(''); await expect(cell('sim-1', 'unit-name')).not.toHaveAttribute('data-hubble-cell-not-sent', /.+/);
    await page.keyboard.press('Meta+Shift+z');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-name']).toBe('Desk'); assert.equal((await unitOf('sim-1')).followFirst, undefined);
    check('a name typed over that blank takes the mark away, Cmd+Z puts the blank back marked, and Cmd+Shift+Z the name');
    const waited = await framesTo('keydown', () => { const td = document.querySelector('.sheet-scroll:not([hidden]) td[data-hubble-row="sim-1"][data-hubble-column="unit-name"]'); return td?.textContent.trim() === '' && td.getAttribute('data-hubble-cell-not-sent') === 'Waiting'; }, () => page.keyboard.press('Delete'));
    // A screen reader is told which unit it waits for, in the cell's description; the pointer gets no bubble or title, as for
    // any cell Not sent (decision 26: Hubble from 30a9de6c gives none, an older one a title), so the title is not checked.
    const describedAs = locator => locator.evaluate(td => td.getAttribute('aria-description') ?? (td.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map(id => td.ownerDocument.getElementById(id)?.textContent ?? '').join(' '));
    await expect.poll(() => describedAs(cell('sim-1', 'unit-name'))).toContain('Not sent. Waiting for FS-HDR 1');
    await expect(cell('sim-1', 'unit-name')).toHaveAttribute('data-hubble-cell-not-sent', 'Waiting');
    await expect(cell('sim-1', 'unit-name').locator('[data-hubble-cell-empty]')).toHaveCount(0);
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-name']).toBe('');
    const pending = await unitOf('sim-1');
    assert.equal(pending.cleared, undefined); assert.equal(pending.followFirst, undefined); assert.equal('SystemName' in pending.values, false);
    await shot('names-waiting');
    check(`a name cleared while its unit is not live shows nothing and waits for it, as a staged setting does (${waited.ms} ms, ${waited.frames} frame(s) from the key)`);
    // It is a change not sent, as a setting staged for its unit is (review of 2a958cd, finding 2): Not sent counts and lists it,
    // and Discard all takes it back, so the name is the unit's own again, called by its place until the unit says its name.
    // Cmd+Z puts the blank back, waiting.
    await expect(f.locator('#pending-status')).toHaveText('1 waiting for FS-HDR 1'); await expect(f.locator('#pending-count')).toHaveText('1');
    await f.locator('#pending-toggle').click();
    const clearItem = f.locator('#pending-list [data-row-id="sim-1"][data-setting-id="unit-name"]');
    await expect(clearItem).toContainText('FS-HDR name: no value → blank'); await expect(clearItem).toContainText('Stays blank when FS-HDR 1 connects');
    await expect(f.locator('#pending-summary')).toHaveText('1 blank name waits for FS-HDR 1 to connect, and stays blank then. ');
    await f.locator('#cancel-all').click();
    await expect(cell('sim-1', 'unit-name')).toHaveText('FS-HDR 1'); await expect(cell('sim-1', 'unit-name')).not.toHaveAttribute('data-hubble-cell-not-sent', /.+/);
    await expect(f.locator('#pending-status')).toHaveText('Nothing waiting to send'); await expect(f.locator('#pending-summary')).toHaveText('Nothing is waiting to send.');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-name']).toBe('FS-HDR 1');
    await f.locator('#pending-toggle').click();
    await cell('sim-1', 'unit-name').click(); await page.keyboard.press('Meta+z');
    await expect(cell('sim-1', 'unit-name')).toHaveText(''); await expect(cell('sim-1', 'unit-name')).toHaveAttribute('data-hubble-cell-not-sent', 'Waiting');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-name']).toBe('');
    await expect(f.locator('#pending-status')).toHaveText('1 waiting for FS-HDR 1');
    check('Not sent counts and lists that name, Discard all takes it back to the unit’s own (FS-HDR 1 until it says its name), and Cmd+Z leaves it waiting again');
    // The row has no unit yet (no address, the tick off), so the first one it reaches is the unit that clear waits for (review
    // of 2a958cd, finding 1): the Simulated tick puts one there, and the clear takes effect when it reports. The blank stays,
    // beside the name it reports, and the Waiting tag goes. Cmd+Z takes the unit away again, and the clear waits as before.
    await cell('sim-1', 'unit-simulated').click();
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-simulated']).toBe('TRUE');
    assert.equal((await unitOf('sim-1')).followFirst, undefined, 'not another unit: the row had none');
    await expect.poll(async () => (await liveUnits())['sim-1']?.state, { timeout: 15000 }).toBe('live');
    const firstName = (await liveUnits())['sim-1'].name;
    await expect.poll(async () => (await unitOf('sim-1')).cleared?.['unit-name'], { timeout: 15000 }).toBe(firstName);
    await expect(cell('sim-1', 'unit-name')).toHaveText(''); await expect(cell('sim-1', 'unit-name')).not.toHaveAttribute('data-hubble-cell-not-sent', /.+/);
    assert.equal((await unitOf('sim-1')).values['unit-name'], '');
    await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-simulated']).not.toBe('TRUE');
    await expect(cell('sim-1', 'unit-name')).toHaveAttribute('data-hubble-cell-not-sent', 'Waiting');
    const waitingAgain = await unitOf('sim-1');
    assert.equal(waitingAgain.values['unit-name'], ''); assert.equal(waitingAgain.cleared, undefined); assert.equal(waitingAgain.followFirst, undefined);
    check(`a name cleared on a row with no unit yet takes effect on the first unit put there: the Simulated tick keeps its name ("${firstName}") beside the blank, which stays, and Cmd+Z leaves the clear waiting again`);
    // So does a first address typed into Host / IP: the clear waits for the unit there, which does not answer here. A unit put
    // on the row after that is another unit (decision 45): the Simulated tick then shows the simulated unit's name once it
    // reports it, and Cmd+Z takes it away, the clear waiting for the unit at the address again.
    await cell('sim-1', 'unit-host').dblclick(); await f.locator('input:focus').fill('127.0.0.1:9'); await f.locator('input:focus').press('Enter');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-host']).toBe('127.0.0.1:9');
    assert.equal((await unitOf('sim-1')).followFirst, undefined);
    await expect(cell('sim-1', 'unit-name')).toHaveAttribute('data-hubble-cell-not-sent', 'Waiting'); await expect(cell('sim-1', 'unit-name')).toHaveText('');
    await cell('sim-1', 'unit-simulated').click();
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-simulated']).toBe('TRUE');
    await expect.poll(async () => (await liveUnits())['sim-1']?.state, { timeout: 15000 }).toBe('live');
    const simulatedName = (await liveUnits())['sim-1'].name;
    await expect(cell('sim-1', 'unit-name')).toHaveText(simulatedName, { timeout: 15000 });
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-name']).toBe(simulatedName);
    assert.equal((await unitOf('sim-1')).followFirst, undefined);
    await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-simulated']).not.toBe('TRUE');
    await expect(cell('sim-1', 'unit-name')).toHaveText(''); await expect(cell('sim-1', 'unit-name')).toHaveAttribute('data-hubble-cell-not-sent', 'Waiting');
    assert.equal((await unitOf('sim-1')).values['unit-name'], ''); assert.equal((await unitOf('sim-1')).cleared, undefined);
    // The address taken away too: no unit again, and the clear still waits.
    await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await unitOf('sim-1')).values['unit-host']).toBe('');
    await expect(cell('sim-1', 'unit-name')).toHaveAttribute('data-hubble-cell-not-sent', 'Waiting');
    assert.equal((await unitOf('sim-1')).followFirst, undefined);
    check(`a first address keeps the clear waiting for its unit, and the Simulated tick after it, another unit, shows the simulated unit's name ("${simulatedName}") once it reports it; Cmd+Z twice brings the blank back, waiting again`);
    // Undo of the tick brings back a blank with the name kept beside it: sim-2's, cleared while it was live (the Mode check).
    const before = await unitOf('sim-2'), blanks = ['unit-name', 'ChannelName1', 'ChannelName2', 'ChannelName3', 'ChannelName4'].filter(id => before.values[id] === '');
    assert.equal(before.cleared?.['unit-name'], 'Simulated 2'); assert.ok(blanks.includes('ChannelName1'));
    await cell('sim-2', 'unit-simulated').click();
    await expect.poll(async () => (await unitOf('sim-2')).values['unit-simulated']).toBe('FALSE');
    assert.equal((await unitOf('sim-2')).cleared, undefined); assert.deepEqual((await unitOf('sim-2')).followFirst, blanks);
    await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await unitOf('sim-2')).values['unit-simulated']).toBe('TRUE');
    await expect.poll(async () => (await liveUnits())['sim-2']?.state, { timeout: 15000 }).toBe('live');
    await page.waitForTimeout(1500);
    await expect(cell('sim-2', 'unit-name')).toHaveText(''); await expect(cell('sim-2', 'ChannelName1')).toHaveText('');
    assert.deepEqual((await unitOf('sim-2')).cleared, before.cleared); assert.equal((await unitOf('sim-2')).followFirst, undefined);
    assert.equal((await liveUnits())['sim-2'].name, 'Simulated 2');
    await expect(failureToast).toHaveCount(0); await expect(f.locator('#save-status')).toHaveText('Workspace saved');
    check('Cmd+Z of the Simulated tick brings back the blank name and Ch 1 with the names kept beside them, and they stay blank');
  }

  if (only !== 'names') {
    // The last settings sheet goes: the bar keeps only +, a view opens, and + brings a settings sheet back.
    await f.getByRole('tab', { name: /^HDR/ }).click();
    await f.getByRole('button', { name: 'HDR options' }).click(); await f.getByRole('menuitem', { name: 'Remove sheet' }).click();
    await expect.poll(async () => (await state()).document.sheets.map(sheet => sheet.name).join()).toBe('Setup,Master');
    await expect(worksheets.getByRole('tab')).toHaveCount(0);
    await expect(f.getByRole('button', { name: 'Add sheet' })).toBeVisible();
    await expect(pill('Master')).toHaveAttribute('aria-selected', 'true'); await expect(f.locator('#viewport-master')).toBeVisible();
    await shot('views-no-sheets');
    await f.getByRole('button', { name: 'Add sheet' }).click(); await nameField.fill('Levels'); await nameField.press('Enter');
    await expect(sheetTab('Levels')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => (await state()).document.sheets.map(sheet => sheet.name).join()).toBe('Setup,Master,Levels');
    check('the last settings sheet is removed, Master opens with only + in the bar, and + adds one again');
  }

  await expect(failureToast).toHaveCount(0, { timeout: 8000 });
  assert.deepEqual(missing, [], 'every file the page asks for loads');
  assert.deepEqual(errors, []);
  check('no page errors');
} finally { await browser.close(); }
