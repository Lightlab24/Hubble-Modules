// Checks the page header's connection status as Hubble draws it, with motion on, against a running preview:
//   PREVIEW_SIMULATED=2 PORT=43971 HUBBLE_RENDERER_ASSETS=<Hubble's assets> node --import tsx tools/preview.ts
//   PLAYWRIGHT=<path to @playwright/test/index.mjs> PREVIEW_ORIGIN=http://127.0.0.1:43971 node tools/status-check.mjs
// The preview's HUBBLE_RENDERER_ASSETS must be Hubble's assets with the page kit, from a Hubble where a healthy
// status is still (owner decision 31). It checks: the healthy header status is Hubble's piece, with no exception of
// the page's own; its dot is Hubble's green and nothing runs on it, at rest and a breath later; while Refresh all
// reads the units again the dot breathes, drawn by Hubble, and is still again after it; and the page has no error.
const { chromium } = await import(process.env.PLAYWRIGHT ?? '@playwright/test');
const origin = process.env.PREVIEW_ORIGIN ?? 'http://127.0.0.1:43971';
const refresh = '#refresh-units';
const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true });
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok' : 'FAIL'} - ${name}${detail ? ` — ${detail}` : ''}`);
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 820 }, reducedMotion: 'no-preference' })).newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) errors.push(message.text()); });
  await page.goto(origin);
  const frame = await (await page.waitForSelector('iframe', { timeout: 30_000 })).contentFrame();
  /** The header status as drawn: its tone, words, whether the page declared it its own, its dot and what runs on it. */
  const status = () => frame.evaluate(() => {
    const node = document.getElementById('fleet-status');
    const dot = node ? getComputedStyle(node, '::before') : null;
    return node && dot && {
      tone: node.dataset.tone ?? '', text: node.textContent, busy: node.getAttribute('data-busy'), own: node.getAttribute('data-hubble-own'),
      dot: dot.backgroundColor, healthy: getComputedStyle(document.documentElement).getPropertyValue('--hubble-status-dot-healthy').trim(),
      filter: dot.filter, running: node.getAnimations({ subtree: true }).filter(animation => animation.playState === 'running').map(animation => animation.animationName),
    };
  });
  let rest;
  for (let tries = 0; tries < 100; tries++) {
    rest = await status();
    if (rest?.tone === 'healthy' && rest.busy === null) break;
    await wait(200);
  }
  check('The header comes to a healthy status', rest?.tone === 'healthy' && rest.busy === null, JSON.stringify(rest));
  check('Hubble draws it: no exception of the page\'s own', rest?.own === null, JSON.stringify(rest?.own));
  // Hubble's green, as the page's theme names it, whatever form the name's value is written in.
  const green = await frame.evaluate(value => { const probe = document.createElement('i'); probe.style.color = value; document.body.append(probe); const colour = getComputedStyle(probe).color; probe.remove(); return colour; }, rest?.healthy ?? '');
  check('Its dot is Hubble\'s healthy green at full strength', rest?.dot === green && rest?.filter === 'none', JSON.stringify({ dot: rest?.dot, green, filter: rest?.filter }));
  check('Nothing runs on it at rest', rest?.running.length === 0, JSON.stringify(rest?.running));
  await wait(900);
  const later = await status();
  check('Nothing runs on it a breath later', later?.running.length === 0 && later?.own === null, JSON.stringify(later));
  if (refresh) {
    // Each time the page says it is still trying, what the status is and what runs on it, as the attribute appears.
    await frame.evaluate(() => {
      const node = document.getElementById('fleet-status');
      window.__busySeen = [];
      new MutationObserver(() => {
        if (node.hasAttribute('data-busy'))
          window.__busySeen.push({ own: node.getAttribute('data-hubble-own'), running: node.getAnimations({ subtree: true }).map(animation => animation.animationName) });
      }).observe(node, { attributes: true });
    });
    await frame.locator(refresh).click();
    let seen = [];
    for (let tries = 0; tries < 50 && !seen.length; tries++) { seen = await frame.evaluate(() => window.__busySeen); await wait(100); }
    check('While it reads again the dot breathes, drawn by Hubble', seen.length > 0 && seen.every(item => item.own === null && item.running.includes('hubble-kit-breathe')), JSON.stringify(seen.slice(0, 3)));
    let after;
    for (let tries = 0; tries < 100; tries++) {
      after = await status();
      if (after?.busy === null && after.tone === 'healthy') break;
      await wait(200);
    }
    await wait(300);
    after = await status();
    check('Done, it is still again and Hubble\'s', after?.tone === 'healthy' && after.own === null && after.running.length === 0, JSON.stringify(after));
  }
  check('No error on the page', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
