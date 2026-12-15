import { test, expect, type Page, type FrameLocator } from '@playwright/test';
import { pickChoice } from './guide-controls.js';

// A sheet kept at another zoom is never shown at 100% first (DESIGN.md's opening mark; the SDK's markOpening): the page
// asks for its zoom as it first draws it, before Hubble's spreadsheet controls (a 3 MB runtime) have loaded. Camera
// Configuration and the other camera sheets used to ask only once the runtime had loaded, so a late runtime showed them
// at 100% until it came (97 frames with it 800 ms late, Dec 14, 2026).
//
// Every sheet is kept at 58% on "this Mac" (the preview's own storage). The frame records, after every frame is drawn,
// whether each sheet's table is shown (not hidden by data-hubble-sheet-opening) and at which zoom.
const KEPT = 0.58;
const KEPT_SHEETS = ['camera-configuration', 'remi-matrix', 'devices', 'panel-settings', ...['CY-RIO-1-10', 'CY-RCP-1-10', 'CY-RCP-1-20', 'CY-RCP-1-30'].map(id => 'controller:' + id)];
type Sample = { t: number; frame: number; tables: Record<string, string> };

async function sampling(page: Page, slow: { runtimeMs?: number; answerMs?: number; rpcMs?: number }) {
  await page.addInitScript(([kept, sheets, answerMs]) => {
    if (window === window.top) {
      localStorage.setItem('hubble.module-sheet-zoom.v1', JSON.stringify(Object.fromEntries(sheets.map(sheet => [sheet, kept]))));
      // HubDash's answer to the frame's zoom read, held back as a busy HubDash would hold it.
      if (answerMs) window.addEventListener('message', event => {
        if ((event.data as { type?: string; read?: boolean })?.type !== 'hubble.module.spreadsheet.zoom.v1' || (event.data as { read?: boolean }).read !== true || (event as { delayed?: boolean }).delayed) return;
        event.stopImmediatePropagation();
        setTimeout(() => { const again = new MessageEvent('message', { data: event.data, source: event.source, ports: [...event.ports], origin: event.origin }); (again as unknown as { delayed: boolean }).delayed = true; window.dispatchEvent(again); }, answerMs);
      }, true);
      return;
    }
    const samples: unknown[] = [];
    (window as unknown as { __zoomSamples: unknown[] }).__zoomSamples = samples;
    const start = performance.now();
    let frame = 0;
    const state = (table: HTMLTableElement) => {
      const box = table.closest('[data-hubble-sheet-scroll], .hc-scroll') as HTMLElement | null;
      if (box?.hasAttribute('data-hubble-sheet-opening')) return 'opening';
      if (!table.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || table.getClientRects().length === 0 || table.rows.length === 0) return 'hidden';
      return 'shown@' + (table.style.zoom || '1');
    };
    // After each frame is drawn (a task queued from the frame's rAF runs after its paint), record what that frame
    // showed. A sample is what the next paint will show unless a later task changes it first.
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      const tables: Record<string, string> = {};
      for (const table of document.querySelectorAll<HTMLTableElement>('table[data-camera-device]')) tables[table.dataset.cameraDevice!] = state(table);
      const devices = document.querySelector<HTMLTableElement>('[data-role="device-sheet"] table[data-device-sheet]');
      if (devices) tables.devices = state(devices);
      samples.push({ t: Math.round(performance.now() - start), frame, tables });
    };
    const tick = () => { frame++; channel.port2.postMessage(0); if (performance.now() - start < 10000) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }, [KEPT, KEPT_SHEETS, slow.answerMs ?? 0] as const);
  if (slow.runtimeMs) await page.route('**/api/module-controls/spreadsheet-v1.js', async route => { await new Promise(r => setTimeout(r, slow.runtimeMs)); await route.continue(); });
  if (slow.rpcMs) await page.route('**/__rpc', async route => { await new Promise(r => setTimeout(r, slow.rpcMs)); await route.continue(); });
}
// Each table that was ever shown, with how many frames it was shown at a zoom other than the kept one.
async function shownAtAnotherZoom(page: Page) {
  const samples = await page.frames()[1]!.evaluate(() => (window as unknown as { __zoomSamples: Sample[] }).__zoomSamples) as Sample[];
  const runs: string[] = [];
  let last = '';
  for (const s of samples) { const key = JSON.stringify(s.tables); if (key !== last) runs.push('f' + s.frame + ' t' + s.t + 'ms ' + key); last = key; }
  console.log(runs.join('\n'));
  const wrong: Record<string, number> = {};
  for (const s of samples) for (const [id, shown] of Object.entries(s.tables)) {
    if (!shown.startsWith('shown@')) continue;
    wrong[id] ??= 0;
    if (shown !== 'shown@' + KEPT) wrong[id]++;
  }
  return wrong;
}
const ui = (page: Page) => page.frameLocator('iframe');
const zoomLabel = (f: FrameLocator, owner: string) => f.locator('[data-sheet-zoom="' + owner + '"]').first();

for (const [name, slow] of [
  ['no delay', {}],
  ['runtime 800ms late', { runtimeMs: 800 }],
  ['HubDash zoom answer 300ms late', { answerMs: 300 }],
  ['requests 150ms late', { rpcMs: 150, runtimeMs: 150 }],
] as const) test('Camera Configuration is never shown at 100% before its kept zoom: ' + name, async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await sampling(page, slow);
  await page.goto('/');
  const f = ui(page);
  await expect(f.locator('#hc-setup [data-sheet-zoom="__camera-setup__"]')).toContainText('58%', { timeout: 15000 });
  await expect(zoomLabel(f, 'devices')).toContainText('58%');
  await page.waitForTimeout(300);
  const wrong = await shownAtAnotherZoom(page);
  console.log(name + ': frames shown not at 58%: ' + JSON.stringify(wrong));
  expect(wrong['__camera-setup__'], 'Camera Configuration was never shown').toBeDefined();
  expect.soft(wrong.devices ?? 0, 'Devices frames shown at another zoom').toBe(0);
  expect(wrong['__camera-setup__'], 'Camera Configuration frames shown at another zoom').toBe(0);
});

// Each controller's sheet (Configuration, By controller), opened while the runtime is still loading.
test('a controller’s sheet opened while the controls load is never shown at 100% before its kept zoom', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await sampling(page, { runtimeMs: 2500 });
  await page.goto('/');
  const f = ui(page);
  await f.locator('[data-tab="setup"]').click();
  await pickChoice(f.locator('.hc-panel:not([hidden])'), 'View', 'By controller');
  const expand = f.getByRole('button', { name: 'Expand all device spreadsheets', exact: true });
  if (await expand.isVisible()) await expand.click();
  await expect(f.locator('[data-role="controllers"] > [data-controller] [data-sheet-zoom]').first()).toContainText('58%', { timeout: 15000 });
  await page.waitForTimeout(300);
  const wrong = await shownAtAnotherZoom(page);
  const controllers = Object.keys(wrong).filter(id => !id.startsWith('__') && id !== 'devices');
  console.log('by controller: frames shown not at 58%: ' + JSON.stringify(wrong));
  expect(controllers.length, 'no controller sheet was shown').toBeGreaterThan(0);
  for (const id of controllers) expect.soft(wrong[id], id + ' frames shown at another zoom').toBe(0);
});

// Panel settings, opened while the runtime is still loading. Its sheet is drawn as the page opens, behind its tab.
test('Panel settings opened while the controls load is never shown at 100% before its kept zoom', async ({ page, request }) => {
  await request.post('/__reset', { data: { sample: false, remi: true } });
  await sampling(page, { runtimeMs: 2500 });
  await page.goto('/');
  const f = ui(page);
  await f.locator('[data-tab="panel"]').click();
  await expect(zoomLabel(f, 'panel-settings')).toContainText('58%', { timeout: 15000 });
  await page.waitForTimeout(300);
  const wrong = await shownAtAnotherZoom(page);
  console.log('panel settings: frames shown not at 58%: ' + JSON.stringify(wrong));
  expect(wrong['__panel-settings__'], 'Panel settings was never shown').toBeDefined();
  expect(wrong['__panel-settings__'], 'Panel settings frames shown at another zoom').toBe(0);
});
