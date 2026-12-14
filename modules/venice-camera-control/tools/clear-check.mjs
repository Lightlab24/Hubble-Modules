// Checks Delete and Backspace on the Cameras and Presets sheets with real keys, against a running preview:
//   PORT=43975 PREVIEW_ROLE_PRESET=1 HUBBLE_RENDERER_ASSETS=<Hubble's assets> node --import tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> PREVIEW_ORIGIN=http://127.0.0.1:43975 node tools/clear-check.mjs
// A camera's name may be blank, as its address may, so Delete on one is an edit like any other: it shows at once, saves,
// undoes, and holds neither the plan's save nor Send. A value a cell refuses is said by the cell and the status line, and
// by no toast; "The plan could not be saved" is said only when the workspace refused a save. A preset's name may be blank
// too, and a nameless preset is called by its place. Start the preview afresh for each run: the checks change the plan.
const { chromium } = await import(process.env.PLAYWRIGHT ?? '@playwright/test');
const origin = process.env.PREVIEW_ORIGIN ?? 'http://127.0.0.1:43975';
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok' : 'FAIL'} - ${name}${!ok && detail ? ` — ${detail}` : ''}`);
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const fixture = async (path, data) => (await fetch(origin + '/fixture/' + path, data ? { method: 'POST', body: JSON.stringify(data) } : { method: 'POST' })).json();
const plan = async () => (await (await fetch(origin + '/fixture/state')).json()).plan;
const presets = async () => (await (await fetch(origin + '/fixture/state')).json()).presets;
const savedName = async id => (await plan()).cameras.find(camera => camera.id === id)?.values['camera-name'];
try {
  const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  const frame = await (await page.waitForSelector('iframe', { timeout: 30_000 })).contentFrame();
  const cell = (row, column, grid = '#camera-area') => frame.locator(`${grid} td[data-hubble-row="${row}"][data-hubble-column="${column}"]`);
  await cell('cam-1', 'camera-name').waitFor({ timeout: 30_000 });
  /** What the page says: the cells marked not valid, the toasts, the status line and why Send all is off. */
  const said = () => frame.evaluate(() => ({
    invalid: [...document.querySelectorAll('td[aria-invalid="true"]')].map(td => td.getAttribute('aria-label')),
    toasts: [...document.querySelectorAll('[data-hubble-toast="card"]')].map(node => node.innerText.replace(/\n/g, ' · ')),
    save: document.getElementById('save-status')?.textContent ?? '',
    saveTone: document.getElementById('save-status')?.dataset.tone ?? '',
    send: document.getElementById('send-all-bar')?.getAttribute('data-hubble-tip') ?? document.getElementById('send-all-bar')?.title ?? '',
  }));
  const until = async (read, want, ms = 5000) => { const end = Date.now() + ms; let last; while (Date.now() < end) { last = await read(); if (want(last)) return last; await wait(50); } return last; };
  const text = locator => locator.evaluate(node => node.textContent ?? '');

  // ----- Delete on a camera's name, with the save held -----
  await fixture('hold-saves');
  await cell('cam-1', 'camera-name').click();
  await page.keyboard.press('Delete');
  let now = await until(() => text(cell('cam-1', 'camera-name')), value => value === '');
  check('Delete empties the camera name at once, while its save waits', now === '', `the cell shows "${now}"`);
  check('the held save has not landed', (await savedName('cam-1')) === 'Camera 1');
  let state = await said();
  check('no cell is marked not valid', state.invalid.length === 0, state.invalid.join(', '));
  check('no toast is raised', state.toasts.length === 0, state.toasts.join(' | '));
  check('the status line says Saving, with no failure', state.save === 'Saving' && state.saveTone !== 'failure', `"${state.save}" (${state.saveTone})`);
  // A second edit before the first save is released.
  await cell('cam-2', 'camera-name').click();
  await page.keyboard.type('Jib');
  await page.keyboard.press('Enter');
  now = await until(() => text(cell('cam-2', 'camera-name')), value => value === 'Jib');
  check('a second edit shows while the first save waits', now === 'Jib', `the cell shows "${now}"`);
  await fixture('release-saves');
  check('both are saved once the save is released', (await until(async () => [await savedName('cam-1'), await savedName('cam-2')].join('|'), value => value === '|Jib')) === '|Jib');
  state = await until(said, value => value.save === 'Workspace saved');
  check('the status line says Workspace saved', state.save === 'Workspace saved', `"${state.save}"`);
  check('Send all is not held for a draft to correct', !/Correct the highlighted/.test(state.send), state.send);
  check('still no cell marked and no toast', state.invalid.length === 0 && state.toasts.length === 0, [...state.invalid, ...state.toasts].join(' | '));

  // ----- Undo and Redo -----
  await cell('cam-1', 'camera-name').click();
  await page.keyboard.press('ControlOrMeta+z');
  now = await until(() => text(cell('cam-2', 'camera-name')), value => value === 'Camera 2');
  check('Undo puts back the typed name', now === 'Camera 2', `"${now}"`);
  await page.keyboard.press('ControlOrMeta+z');
  now = await until(() => text(cell('cam-1', 'camera-name')), value => value === 'Camera 1');
  check('Undo puts back the cleared name', now === 'Camera 1', `"${now}"`);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  now = await until(() => text(cell('cam-1', 'camera-name')), value => value === '');
  check('Redo clears it again', now === '', `"${now}"`);
  check('and that is saved', (await until(() => savedName('cam-1'), value => value === '')) === '');
  await page.keyboard.press('ControlOrMeta+z');
  await until(() => savedName('cam-1'), value => value === 'Camera 1');

  // ----- A range: name, address and login of two cameras -----
  await cell('cam-1', 'camera-name').click();
  await cell('cam-2', 'camera-password').click({ modifiers: ['Shift'] });
  await page.keyboard.press('Backspace');
  const cleared = await until(async () => (await plan()).cameras.filter(camera => camera.id !== 'cam-offline').map(camera => Object.values(camera.values).join('')).join('|'), value => value === '|');
  check('Backspace on a range empties every editable cell in it', cleared === '|', cleared);
  state = await said();
  check('nothing in the range is refused', state.invalid.length === 0 && state.toasts.length === 0, [...state.invalid, ...state.toasts].join(' | '));
  await page.keyboard.press('ControlOrMeta+z');
  check('Undo puts the whole range back', (await until(() => savedName('cam-2'), value => value === 'Camera 2')) === 'Camera 2');

  // ----- A value a cell refuses, on a cell the plan holds empty -----
  await cell('cam-1', 'camera-host').click();
  await page.keyboard.press('Delete');
  await until(async () => (await plan()).cameras[0].values['camera-host'], value => value === '');
  await page.keyboard.type('not a host!');
  await page.keyboard.press('Enter');
  state = await until(said, value => value.invalid.length === 1);
  check('a wrong address is marked on its cell, with the reason', state.invalid.length === 1 && /Host \/ IP: Enter a valid hostname/.test(state.invalid[0] ?? ''), state.invalid.join(', '));
  check('the status line says the reason', /valid hostname/.test(state.save) && state.saveTone === 'failure', `"${state.save}"`);
  check('no toast says a save failed', state.toasts.length === 0, state.toasts.join(' | '));
  check('Send all waits for the draft, which is real', /Correct the highlighted/.test(state.send), state.send);
  await cell('cam-1', 'camera-host').click();
  await page.keyboard.press('Delete');
  state = await until(said, value => value.invalid.length === 0);
  check('Delete lets go of the refused value', state.invalid.length === 0 && (await text(cell('cam-1', 'camera-host'))) === '', state.invalid.join(', '));
  check('the status line lets go of it too', !/valid hostname/.test(state.save), `"${state.save}"`);

  // ----- A save the workspace refuses is still said as one -----
  await fixture('fail-next-save');
  await cell('cam-2', 'camera-name').click();
  await page.keyboard.type('Crane');
  await page.keyboard.press('Enter');
  state = await until(said, value => value.toasts.length > 0);
  check('a refused save raises the failure toast', /The plan could not be saved/.test(state.toasts[0] ?? ''), state.toasts.join(' | '));

  // ----- Presets: a preset's name may be blank too -----
  await frame.locator('#tab-presets').click();
  const name = cell('preset-name', 'preset-a-cam', '#preset-area');
  await name.waitFor({ timeout: 15_000 });
  const savedPresetName = async () => (await presets()).presets[1].name;
  const marked = () => frame.evaluate(() => [...document.querySelectorAll('#preset-area td[aria-invalid="true"]')].map(td => td.textContent));
  const presetToasts = () => frame.evaluate(() => [...document.querySelectorAll('[data-hubble-toast="card"]')].map(node => node.innerText).filter(words => /Presets could not be saved/.test(words)));
  await name.click();
  await page.keyboard.press('Delete');
  check('Delete empties a preset\'s name', (await until(() => text(name), value => value === '')) === '', await text(name));
  check('and the blank is saved', (await until(savedPresetName, value => value === '')) === '', await savedPresetName());
  check('nothing is marked and no toast says the presets could not be saved', (await marked()).length === 0 && (await presetToasts()).length === 0, [...(await marked()), ...(await presetToasts())].join(' | '));
  const header = await frame.evaluate(() => document.querySelector('#preset-area')?.textContent ?? '');
  check('the nameless preset is called by its place, Preset 2', /Preset 2/.test(header));
  await page.keyboard.press('ControlOrMeta+z');
  check('Undo puts the name back', (await until(savedPresetName, value => value === 'A Cam')) === 'A Cam', await savedPresetName());
  // A name another preset has is still refused, on its cell and by no toast; Delete lets go of it and leaves the name blank.
  await name.click();
  await page.keyboard.type('Base');
  await page.keyboard.press('Enter');
  const refused = await until(marked, value => value.length === 1);
  check('a name another preset has is refused on its cell', refused.length === 1 && refused[0] === 'Base', refused.join(', '));
  check('with no toast saying the presets could not be saved', (await presetToasts()).length === 0, (await presetToasts()).join(' | '));
  check('and the preset keeps the name it had', (await savedPresetName()) === 'A Cam', await savedPresetName());
  await name.click();
  await page.keyboard.press('Delete');
  const after = await until(marked, value => value.length === 0);
  check('Delete lets go of the refused name and leaves the name blank', after.length === 0 && (await until(savedPresetName, value => value === '')) === '', await savedPresetName());

  // ----- A camera with no name, when the page opens: Presets still opens, and names the camera by its address -----
  await frame.locator('#tab-cameras').click();
  await cell('cam-1', 'camera-host').click();
  await page.keyboard.type('192.0.2.77');
  await page.keyboard.press('Enter');
  await cell('cam-1', 'camera-name').click();
  await page.keyboard.press('Delete');
  await until(async () => { const camera = (await plan()).cameras[0]; return camera.values['camera-name'] + '|' + camera.values['camera-host']; }, value => value === '|192.0.2.77');
  await page.reload();
  const reopened = await (await page.waitForSelector('iframe', { timeout: 30_000 })).contentFrame();
  await reopened.locator('#camera-area td[data-hubble-row="cam-1"][data-hubble-column="camera-name"]').waitFor({ timeout: 30_000 });
  await reopened.locator('#tab-presets').click();
  const opened = await until(() => reopened.evaluate(() => ({
    failed: document.getElementById('preset-failed-reason')?.textContent ?? '',
    cells: document.querySelectorAll('#preset-area td[data-hubble-row="preset-name"]').length,
  })), value => !!value.failed || value.cells > 0, 15_000);
  check('Presets opens with a nameless camera in the plan', !opened.failed && opened.cells > 0, opened.failed);
  await reopened.locator('#pick-camera').click();
  const listed = await until(() => reopened.evaluate(() => [...document.querySelectorAll('[role="menuitem"], [role="option"], [role="menuitemradio"]')].map(node => node.textContent ?? '')), value => value.length > 0);
  check('the Send box lists the nameless camera by its address', listed.some(words => words.includes('192.0.2.77')), listed.join(' | ').slice(0, 200));
  await page.keyboard.press('Escape');

  check('the page raised no error', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
