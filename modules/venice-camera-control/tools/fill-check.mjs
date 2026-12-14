// Checks what dragging the fill pill's −, C and + writes on the Cameras sheet, with real mouse input, against a running
// preview with its default cameras (Camera 1, Camera 2 and the offline Camera 3):
//   PORT=43975 HUBBLE_RENDERER_ASSETS=<Hubble's assets> node --import tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> PREVIEW_ORIGIN=http://127.0.0.1:43975 node tools/fill-check.mjs
// It checks: + dragged from "Camera 1" onto a name the page refuses (one longer than 96 characters, kept as typed with a
// red outline while the plan still holds "Camera 2"; a blank name is allowed since 0.5.1, so clearing one refuses
// nothing), gives "Camera 2" and settles the refused draft, alone, inside a longer
// run, and with the sheet zoomed; − dragged up from "Camera 3" onto it does the same; C copies "Camera 1" there; and each
// press lands on the part of the pill it names; and on Presets, C dragged onto a refused value from an empty setting
// settles it too. Before the fix this file came with, Hubble sent "Camera 2" for the cleared cell and the page dropped it
// as no change to the plan, so the blank and its outline stayed and only C wrote. It leaves the plan and the presets as
// it found them.
const { chromium } = await import(process.env.PLAYWRIGHT ?? '@playwright/test');
const origin = process.env.PREVIEW_ORIGIN ?? 'http://127.0.0.1:43975';
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok' : 'FAIL'} - ${name}${detail ? ` — ${detail}` : ''}`);
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const rows = ['cam-1', 'cam-2', 'cam-offline'];
const nameCell = row => `td[data-hubble-row="${row}"][data-hubble-column="camera-name"]`;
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
  // The page opens on the tab it was left on.
  const tab = name => frame.locator('[role="tab"]', { hasText: name });
  await tab('Cameras').click({ timeout: 30_000 });
  await frame.waitForSelector(nameCell('cam-offline'), { timeout: 30_000 });
  /** The Camera column as drawn: each name, with "!" after one drawn refused. */
  const names = () => frame.evaluate(cells => cells.map(selector => { const cell = document.querySelector(selector); return (cell?.textContent ?? '?') + (cell?.getAttribute('aria-invalid') === 'true' ? '!' : ''); }).join(' | '), rows.map(nameCell));
  const center = async selector => { const box = await frame.locator(selector).boundingBox(); if (!box) throw Error('Not drawn: ' + selector); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  /** A name the page refuses: one character over the 96 a camera name may have. */
  const tooLong = 'N'.repeat(97);
  /** Types that name over Camera 2's. The page refuses it, so the cell keeps it as typed and refused while the plan keeps "Camera 2". */
  const clearSecond = async () => {
    await frame.locator(nameCell('cam-2')).click();
    await page.keyboard.type(tooLong);
    await page.keyboard.press('Enter');
    await wait(250);
    return names();
  };
  /** Presses a part of the pill under the cell at `from` and lets go over the cell at `to`. Says which part the press landed on. */
  const drag = async (mode, from, to, cellOf = nameCell) => {
    await frame.locator(cellOf(from)).click();
    // The pill grows as the pointer comes near, which moves its parts: aim again once it has.
    let at = await center(handle(mode));
    await page.mouse.move(at.x, at.y);
    await wait(150);
    at = await center(handle(mode));
    await page.mouse.move(at.x, at.y);
    const pressed = await frame.evaluate(point => document.elementFromPoint(point.x, point.y)?.getAttribute('data-fill-mode') ?? 'no part of the pill', { x: at.x - offset.x, y: at.y - offset.y });
    const end = await center(cellOf(to));
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await page.mouse.up();
    await wait(350);
    return pressed;
  };
  /** What the header says of the plan once it has had a moment to save: "Workspace saved", or what is left to correct. */
  const saved = async () => {
    let text = '';
    for (let tries = 0; tries < 20; tries++) {
      text = await frame.evaluate(() => document.getElementById('save-status')?.textContent ?? '');
      if (text === 'Workspace saved') break;
      await wait(100);
    }
    return text;
  };

  check('The preview starts with Camera 1, Camera 2 and Camera 3', await names() === 'Camera 1 | Camera 2 | Camera 3', await names());

  check('A name over 96 characters is refused and kept as typed', await clearSecond() === 'Camera 1 | ' + tooLong + '! | Camera 3', await names());
  let pressed = await drag('increment', 'cam-1', 'cam-2');
  check('The press landed on +', pressed === 'increment', pressed);
  check('+ from Camera 1 onto the refused name gives Camera 2 and settles it', await names() === 'Camera 1 | Camera 2 | Camera 3', await names());
  const status = await saved();
  check('Nothing is left to correct', status === 'Workspace saved', status);

  await clearSecond();
  await drag('increment', 'cam-1', 'cam-offline');
  check('+ over a run with the refused name in it counts through it', await names() === 'Camera 1 | Camera 2 | Camera 3', await names());

  await clearSecond();
  pressed = await drag('decrement', 'cam-offline', 'cam-2');
  check('The press landed on −', pressed === 'decrement', pressed);
  check('− dragged up from Camera 3 onto the refused name gives Camera 2 and settles it', await names() === 'Camera 1 | Camera 2 | Camera 3', await names());

  await clearSecond();
  pressed = await drag('copy', 'cam-1', 'cam-2');
  check('The press landed on C', pressed === 'copy', pressed);
  check('C from Camera 1 onto the refused name copies Camera 1', await names() === 'Camera 1 | Camera 1 | Camera 3', await names());
  await drag('increment', 'cam-1', 'cam-2');
  check('+ from Camera 1 over the copy gives Camera 2', await names() === 'Camera 1 | Camera 2 | Camera 3', await names());

  // A trackpad pinch is a wheel with Control held. The sheet zooms under the pointer.
  const zoom = () => frame.evaluate(() => [...document.querySelectorAll('[aria-label$="Reset to 100%"]')].find(control => control.getClientRects().length)?.textContent?.trim() ?? '');
  const over = await center(nameCell('cam-1'));
  await page.mouse.move(over.x, over.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -1.5);
  await page.keyboard.up('Control');
  await wait(400);
  check('The sheet is zoomed', /^\d+%$/.test(await zoom()) && await zoom() !== '100%', await zoom());
  await clearSecond();
  pressed = await drag('increment', 'cam-1', 'cam-2');
  check('Zoomed, the press landed on +', pressed === 'increment', pressed);
  check('Zoomed, + onto the refused name gives Camera 2 and settles it', await names() === 'Camera 1 | Camera 2 | Camera 3', await names());

  // Presets: a value typed into the Base preset's white balance that is no number is refused and kept as typed, while the
  // preset holds none. C dragged down from the empty setting above it puts the empty value back, which settles it.
  await tab('Presets').click();
  const presetCell = setting => `td[data-hubble-row="${setting}"][data-hubble-column="base"]:visible`;
  const preset = () => frame.evaluate(selector => { const cell = document.querySelector(selector.replace(':visible', '')); return (cell?.textContent ?? '?') + (cell?.getAttribute('aria-invalid') === 'true' ? '!' : ''); }, presetCell('wb-temperature'));
  await frame.locator(presetCell('wb-temperature')).click();
  await page.keyboard.type('abc');
  await page.keyboard.press('Enter');
  await wait(250);
  check('Presets: a white balance that is no number is refused and kept as typed', await preset() === 'abc!', await preset());
  pressed = await drag('copy', 'L3_AXS_MAIN_REC_FORMAT', 'wb-temperature', presetCell);
  check('Presets: the press landed on C', pressed === 'copy', pressed);
  check('Presets: C from the empty setting above settles the refused value', await preset() === '', await preset());
  await tab('Cameras').click();

  check('No error on the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
