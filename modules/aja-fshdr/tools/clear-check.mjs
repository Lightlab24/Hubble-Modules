// Checks Delete on a unit's Mode in Setup with real keys, against a running preview:
//   PREVIEW_SIMULATED=2 PORT=43971 HUBBLE_RENDERER_ASSETS=<Hubble's assets> node --import tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> PREVIEW_ORIGIN=http://127.0.0.1:43971 node tools/clear-check.mjs
// Delete leaves the Mode unset, which is what a new unit holds, so the cell shows the mode such a unit is planned in,
// HD/SD 4 Ch, and nothing is raised: no cell marked not valid, no toast, no failure on the status line. Start the
// preview afresh for each run.
const { chromium } = await import(process.env.PLAYWRIGHT ?? '@playwright/test');
const origin = process.env.PREVIEW_ORIGIN ?? 'http://127.0.0.1:43971';
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok' : 'FAIL'} - ${name}${!ok && detail ? ` — ${detail}` : ''}`);
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  const page = await (await browser.newContext({ viewport: { width: 1500, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  const frame = await (await page.waitForSelector('iframe', { timeout: 30_000 })).contentFrame();
  const mode = frame.locator('td[data-hubble-row="sim-1"][data-hubble-column="unit-mode"]');
  await mode.waitFor({ timeout: 30_000 });
  const text = () => mode.evaluate(node => node.textContent ?? '');
  const until = async (read, want, ms = 5000) => { const end = Date.now() + ms; let last; while (Date.now() < end) { last = await read(); if (want(last)) return last; await wait(50); } return last; };
  const said = () => frame.evaluate(() => ({
    invalid: [...document.querySelectorAll('td[aria-invalid="true"]')].map(td => td.getAttribute('aria-label') ?? td.textContent),
    toasts: [...document.querySelectorAll('[data-hubble-toast="card"]')].map(node => node.innerText.replace(/\n/g, ' · ')),
    save: document.getElementById('save-status')?.textContent ?? '',
    saveTone: document.getElementById('save-status')?.dataset.tone ?? '',
  }));
  const quiet = async what => {
    const state = await said();
    check(what + ': no cell is marked not valid', state.invalid.length === 0, state.invalid.join(', '));
    check(what + ': no toast is raised', state.toasts.length === 0, state.toasts.join(' | '));
    check(what + ': the status line shows no failure', state.saveTone !== 'failure', `"${state.save}"`);
  };

  // Delete on a Mode already at its default: nothing changes and nothing is said.
  await mode.click();
  await page.keyboard.press('Delete');
  await wait(500);
  check('Delete on a Mode at its default leaves HD/SD 4 Ch', (await text()) === 'HD/SD 4 Ch', await text());
  await quiet('at the default');

  // Pick the other mode, then Delete: back to the default.
  await mode.click();
  await page.keyboard.press('Enter');
  await frame.getByRole('option', { name: '4K/UHD 1 Ch' }).click();
  check('the other mode is picked', (await until(text, value => value === '4K/UHD 1 Ch')) === '4K/UHD 1 Ch', await text());
  await mode.click();
  await page.keyboard.press('Delete');
  check('Delete puts the Mode back to HD/SD 4 Ch', (await until(text, value => value === 'HD/SD 4 Ch')) === 'HD/SD 4 Ch', await text());
  await quiet('after Delete');
  await page.keyboard.press('ControlOrMeta+z');
  check('Undo puts back 4K/UHD 1 Ch', (await until(text, value => value === '4K/UHD 1 Ch')) === '4K/UHD 1 Ch', await text());
  await page.keyboard.press('ControlOrMeta+Shift+z');
  check('Redo clears it to HD/SD 4 Ch again', (await until(text, value => value === 'HD/SD 4 Ch')) === 'HD/SD 4 Ch', await text());
  check('the page raised no error', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
