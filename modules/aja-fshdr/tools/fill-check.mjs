// Checks that a fill dragged onto a refused value settles it, with real mouse input, against a running preview with
// two of the module's own simulated units:
//   PORT=43971 PREVIEW_SIMULATED=2 HUBBLE_RENDERER_ASSETS=<Hubble's assets> node --import tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> PREVIEW_ORIGIN=http://127.0.0.1:43971 node tools/fill-check.mjs
// It types an address the page refuses into the second simulated unit's Address cell, which has none saved, then drags
// the fill pill's C from the first simulated unit's empty Address cell onto it: the refused value and its red outline
// go, and the cell is empty as the plan has it. Before the fix this file came with, Hubble sent the empty value and the
// page dropped it as no change to the plan, so the refused value stayed. It leaves the plan as it found it.
const { chromium } = await import(process.env.PLAYWRIGHT ?? '@playwright/test');
const origin = process.env.PREVIEW_ORIGIN ?? 'http://127.0.0.1:43971';
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok' : 'FAIL'} - ${name}${detail ? ` — ${detail}` : ''}`);
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const rows = ['sim-1', 'sim-2'];
const hostCell = row => `td[data-hubble-row="${row}"][data-hubble-column="unit-host"]`;
const handle = mode => `.hubble-spreadsheet-fill-handle[data-fill-mode="${mode}"]:visible`;
try {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 820 } })).newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text()); });
  await page.goto(origin);
  const element = await page.waitForSelector('iframe', { timeout: 30_000 });
  const frame = await element.contentFrame();
  const offset = await element.boundingBox();
  await frame.waitForSelector(hostCell('sim-2'), { timeout: 30_000 });
  /** The two Address cells as drawn, with "!" after one drawn refused. */
  const hosts = () => frame.evaluate(cells => cells.map(selector => { const cell = document.querySelector(selector); return (cell?.textContent ?? '?') + (cell?.getAttribute('aria-invalid') === 'true' ? '!' : ''); }).join(' | '), rows.map(hostCell));
  const center = async selector => { const box = await frame.locator(selector).boundingBox(); if (!box) throw Error('Not drawn: ' + selector); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

  check('The preview starts with two simulated units and no addresses', await hosts() === ' | ', await hosts());
  await frame.locator(hostCell('sim-2')).click();
  await page.keyboard.type('bad host!');
  await page.keyboard.press('Enter');
  await wait(250);
  check('An address that is none is refused and kept as typed', await hosts() === ' | bad host!!', await hosts());

  await frame.locator(hostCell('sim-1')).click();
  // The pill grows as the pointer comes near, which moves its parts: aim again once it has.
  let at = await center(handle('copy'));
  await page.mouse.move(at.x, at.y);
  await wait(150);
  at = await center(handle('copy'));
  await page.mouse.move(at.x, at.y);
  const pressed = await frame.evaluate(point => document.elementFromPoint(point.x, point.y)?.getAttribute('data-fill-mode') ?? 'no part of the pill', { x: at.x - offset.x, y: at.y - offset.y });
  const end = await center(hostCell('sim-2'));
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  await wait(350);
  check('The press landed on C', pressed === 'copy', pressed);
  check('C from the empty address above settles the refused one', await hosts() === ' | ', await hosts());

  check('No error on the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
