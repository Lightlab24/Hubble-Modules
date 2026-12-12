import test from 'node:test';
import assert from 'node:assert/strict';
import type { SpreadsheetViewportControls, SpreadsheetViewportOptions } from '@hubble/module-sdk/spreadsheet-controls';
import { sheetZoom } from '../src/sheet-zoom.js';

/** Stands in for Hubble's viewport mount: records each mount, and how many are mounted at once. */
function fakeHubble({ fail = new Set<string>() } = {}) {
  const mounts: { sheet?: string; slot?: HTMLElement; disposed: boolean }[] = [];
  let mountedNow = 0, mostAtOnce = 0;
  const mount = async (options: SpreadsheetViewportOptions): Promise<SpreadsheetViewportControls> => {
    await new Promise(resolve => setTimeout(resolve, 5));
    if (options.sheet && fail.has(options.sheet)) throw Error('Hubble refused ' + options.sheet);
    const record = { sheet: options.sheet, slot: options.zoomControl, disposed: false };
    mounts.push(record); mostAtOnce = Math.max(mostAtOnce, ++mountedNow);
    return {
      refresh() {}, ratio: () => 1, zoomTo: ratio => ratio, zoomBy: () => 1, reset: () => 1,
      dispose() { if (record.disposed) return false; record.disposed = true; mountedNow--; return true; },
    };
  };
  return { mount, mounts, live: () => mounts.filter(item => !item.disposed).map(item => item.sheet), mostAtOnce: () => mostAtOnce };
}
const slot = {} as HTMLElement, root = {} as HTMLElement, viewport = {} as HTMLElement;

test('each tab is mounted under its own name with Hubble\'s control in the slot, once per change of tab', async () => {
  const hubble = fakeHubble(), zooms: number[][] = [];
  const zoom = sheetZoom({ root, viewport, zoomControl: slot, onZoom: (ratio, laid) => zooms.push([ratio, laid]), onError: error => assert.fail(String(error)) }, hubble.mount);
  await zoom.show('cameras:settings');
  await zoom.show('cameras:settings');
  assert.deepEqual(hubble.mounts.map(item => item.sheet), ['cameras:settings']);
  assert.equal(hubble.mounts[0]!.slot, slot);
  // Another tab: the first goes back to 100% (its zoom is kept under its own name) and the new one is mounted.
  await zoom.show('presets');
  assert.deepEqual(hubble.live(), ['presets']);
  assert.deepEqual(zooms, [[1, 1]]);
  assert.equal(zoom.sheet, 'presets');
});

test('tabs opened quickly one after another never mount two at once, and the last one asked for is the one mounted', async () => {
  const hubble = fakeHubble();
  const zoom = sheetZoom({ root, viewport, zoomControl: slot, onZoom() {}, onError: error => assert.fail(String(error)) }, hubble.mount);
  void zoom.show('a'); void zoom.show('b'); void zoom.show('c');
  await zoom.show('c');
  assert.deepEqual(hubble.live(), ['c']);
  assert.equal(hubble.mostAtOnce(), 1);
  // 'b' was asked for and left before its turn came: it was never mounted.
  assert.ok(!hubble.mounts.some(item => item.sheet === 'b'));
});

test('a mount that finishes after the grid is gone is taken down, and nothing is mounted afterwards', async () => {
  const hubble = fakeHubble();
  const zoom = sheetZoom({ root, viewport, zoomControl: slot, onZoom() {}, onError: error => assert.fail(String(error)) }, hubble.mount);
  const shown = zoom.show('a');
  // Hubble is still mounting 'a' when the grid goes.
  await new Promise(resolve => setTimeout(resolve, 1));
  zoom.dispose();
  await shown;
  assert.deepEqual(hubble.mounts.map(item => [item.sheet, item.disposed]), [['a', true]]);
  await zoom.show('b');
  assert.deepEqual(hubble.live(), []);
  assert.ok(!hubble.mounts.some(item => item.sheet === 'b'));
});

test('a mount Hubble refuses is reported, and the next tab still mounts', async () => {
  const hubble = fakeHubble({ fail: new Set(['a']) }), errors: string[] = [];
  const zoom = sheetZoom({ root, viewport, zoomControl: slot, onZoom() {}, onError: error => errors.push(String(error)) }, hubble.mount);
  await zoom.show('a');
  await zoom.show('b');
  assert.deepEqual(errors, ['Error: Hubble refused a']);
  assert.deepEqual(hubble.live(), ['b']);
});
