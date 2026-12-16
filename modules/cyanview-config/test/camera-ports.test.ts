import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelPort } from '../src/camera-ports.js';
import { portText } from '../src/page/rows.js';
import * as edit from '../src/plan/edits.js';
import { cameraDifference } from '../src/plan/status.js';
import { emptyShow } from '../src/plan/types.js';

const show = (settings: Record<string, unknown>) => edit.addCamera(emptyShow(), { id: 'c', number: '12', name: '12-V2', settings });

test('a model has the port RIO 33-156 loads with it, by the sheet’s name for it or the controller’s', () => {
  assert.deepEqual(['Venice-IP', 'Sony - Venice-IP', 'Burano', 'FX6', 'Alpha-IP', 'FR7', 'Panasonic - AW-UE150', 'RED - Komodo'].map(modelPort), ['80', '80', '22', '22', '22', '7700.80', '80', '9998']);
  assert.deepEqual(['Venice-Legacy', 'Alpha-USB', 'Blackmagic - SDI', '', undefined, 'No such camera'].map(modelPort), ['', '', '', '', '', '']);
  // Two models that differ only in how they are connected are two models.
  assert.deepEqual([modelPort('Proton - PROTON 4K/IP'), modelPort('Proton - PROTON 4K')], ['80', '']);
});

test('the sheet says a camera’s port before it is sent, what its controller confirmed after, and what was typed over both', () => {
  const plan = show({ model: 'Venice-IP', port: '' }), camera = plan.cameras[0]!;
  assert.deepEqual(portText(camera), { text: '80', own: true });
  const confirmed = { ...camera, confirmed: { controller: 'r', key: 'k', values: { model: 'Venice-IP', port: '8080' }, links: {}, copies: {} } };
  assert.equal(portText(confirmed).text, '8080');
  assert.deepEqual(portText({ ...confirmed, settings: { model: 'Venice-IP', port: '81' } }), { text: '81' });
  // A new model isn't on the old one's port.
  assert.equal(portText({ ...confirmed, settings: { model: 'Burano', port: '' } }).text, '22');
  // Showing it changes nothing to send.
  assert.deepEqual(cameraDifference(plan, confirmed).fields, cameraDifference(plan, { ...confirmed, settings: { ...confirmed.settings, port: '8080' } }).fields);
});

test('changing the model drops the old model’s own port and keeps one that was typed', () => {
  const port = (from: string) => edit.setSetting(show({ model: 'Burano', port: from }), 'c', 'model', 'Venice-IP').cameras[0]!.settings.port;
  assert.deepEqual([port('22'), port('2022'), port('')], ['', '2022', '']);
});
