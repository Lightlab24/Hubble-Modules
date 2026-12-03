import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETTING_BY_ID, actionTopic, choicesFor, copyPlan, firmwareFamily, persistKey, planWrites, readSetting, type PanelTopics } from '../src/panel-settings/model.js';

// Retained topics two real panels published (Oct 29, 2026 capture): RCP 1 on 26.10.3, the other on 26.11.1rc1.
const rcp1: PanelTopics = { version: '26.10.3', values: { 'rcp/access_all_cams': '0', 'rcp/btn_pass_brightness': '30', 'rcp/dual_assignables': '0', 'rcp/encoders': '5 7 4 3', 'rcp/follow_router': '1', 'rcp/lcd_brightness': '82', 'rcp/nd_unit': '0', 'rcp/oled_brightness': '30', 'ij/js_shaft_capa': 'iris', 'ij/js_shaft_mode': 'relative' } };
const rc1: PanelTopics = { version: '26.11.1rc1', values: { 'rcp/assignables': '60 0 0 0 0 61 62 64 120 7 145', 'rcp/dual_assignables': '0', 'rcp/encoders': '5 7 8 3', 'rcp/follow_router': '1', 'rcp/nd_unit': '0', 'ij/js_shaft_mode': 'relative' } };
const rc4: PanelTopics = { version: '26.11.1rc4', values: { 'rcp/assignables': '60 63 61 64 40 22 147 149 605 148 120', 'rcp/encoders': '5 7 4 3' } };
const def = (id: string) => SETTING_BY_ID.get(id)!;

test('firmware versions pick their button table, and an unknown one gets none', () => {
  assert.equal(firmwareFamily('26.10.3'), 'v2610');
  assert.equal(firmwareFamily('26.11.1rc1'), 'v2611rc1');
  assert.equal(firmwareFamily('26.11.1rc4'), 'v2611rc4');
  assert.equal(firmwareFamily('26.11.1rc3'), 'v2611rc4');
  assert.equal(firmwareFamily('26.11.1'), null);
  assert.equal(firmwareFamily('26.12.0'), null);
  assert.equal(firmwareFamily(undefined), null);
});

test('settings read from what the panel published, and from the factory value when it published nothing', () => {
  assert.deepEqual(readSetting(def('lcd_brightness'), rcp1), { value: 82, label: '82', reported: true });
  assert.deepEqual(readSetting(def('auto_preview'), rcp1), { value: true, label: 'On', reported: false });
  assert.equal(readSetting(def('nd_unit'), rcp1).label, 'Optical density (0.6)');
  assert.equal(readSetting(def('white_sensitivity'), rcp1).label, '1x');
  assert.deepEqual(readSetting(def('encoder_3'), rcp1), { value: 'saturation', label: 'SATURATION', reported: true });
  assert.equal(readSetting(def('encoder_3'), rc1).label, 'SHUTTER');
  assert.equal(readSetting(def('shaft_touch'), rcp1).label, 'Iris');
  // Encoders and buttons have no known factory value, so an unreported one is unknown.
  assert.equal(readSetting(def('button_1'), rcp1).value, null);
});

test('a button reads by its own firmware: code 147 is IP Configuration on rc1 and Iris Joystick on rc4', () => {
  assert.equal(readSetting(def('button_1'), rc1).label, 'White');
  assert.equal(readSetting(def('button_8'), rc1).label, 'Shutter');
  assert.equal(readSetting(def('button_10'), rc1).label, 'System Menu');
  assert.equal(readSetting(def('button_7'), rc4).label, 'Iris Joystick');
  assert.equal(readSetting(def('button_8'), rc4).label, 'Remote Support');
  assert.equal(readSetting(def('button_10'), rc4).label, 'IP Configuration');
  assert.equal(readSetting(def('lock_pwr'), rc1).label, 'System › Power');
  assert.equal(readSetting(def('button_2'), rc1).label, 'Not assigned');
  // An unknown firmware shows the code and offers nothing to pick.
  const unknown: PanelTopics = { version: '26.12.0', values: { 'rcp/assignables': '60 0 0 0 0 61 62 64 120 7 145' } };
  assert.equal(readSetting(def('button_1'), unknown).label, 'Code 60');
  assert.deepEqual(choicesFor(def('button_1'), null), []);
});

test('each firmware offers its own buttons, grouped by the panel menus, and LOCK/PWR only Power or Record', () => {
  const old = choicesFor(def('button_1'), 'v2610').map(choice => choice.label), newer = choicesFor(def('button_1'), 'v2611rc4').map(choice => choice.label);
  assert.ok(!old.includes('Remote Support') && !old.includes('Iris Joystick') && !old.includes('Advanced'));
  assert.ok(newer.includes('Remote Support') && newer.includes('Iris Joystick') && newer.includes('PTZ Joystick'));
  assert.ok(choicesFor(def('button_1'), 'v2611rc1').some(choice => choice.label === 'Joystick' && choice.value === 'ptz-joystick'));
  assert.deepEqual(choicesFor(def('lock_pwr'), 'v2611rc1').map(choice => choice.label).sort(), ['Record', 'System › Power']);
  assert.equal(choicesFor(def('button_1'), 'v2611rc1').find(choice => choice.label === 'Remote Support')?.group, 'Advanced');
});

test('one button is written as the whole list with only that position changed', () => {
  const { writes, refused } = planWrites(rc1, [{ id: 'button_8', value: 'toggle-wb-5600k' }]);
  assert.deepEqual(refused, []);
  assert.deepEqual(writes, [{ key: 'rcp/assignables', payload: '60 0 0 0 0 61 62 604 120 7 145' }]);
  assert.equal(actionTopic(writes[0]!.key), 'rcp/action/set/assignables');
  // Two edits to one key become one write; a value already there writes nothing.
  assert.deepEqual(planWrites(rcp1, [{ id: 'encoder_1', value: 'tint' }, { id: 'encoder_4', value: 'nd' }]).writes, [{ key: 'rcp/encoders', payload: '7 7 4 3' }]);
  assert.deepEqual(planWrites(rcp1, [{ id: 'lcd_brightness', value: 82 }]).writes, []);
  assert.deepEqual(planWrites(rcp1, [{ id: 'white_sensitivity', value: '2' }]).writes, [{ key: 'rcp/exp_sensitivity', payload: '2 1' }]);
  assert.deepEqual(planWrites(rcp1, [{ id: 'shaft_mode', value: 'absolute' }]).writes, [{ key: 'ij/js_shaft_mode', payload: 'absolute' }]);
});

test('a write the panel can’t take is refused with the reason and sends nothing', () => {
  assert.deepEqual(planWrites(rcp1, [{ id: 'button_1', value: 'white' }]).refused, [{ id: 'button_1', error: 'The panel hasn’t reported its buttons yet' }]);
  assert.match(planWrites(rc1, [{ id: 'button_1', value: 'iris-joystick' }]).refused[0]!.error, /Not on 26\.11\.1rc1: no Iris Joystick/);
  assert.deepEqual(planWrites(rcp1, [{ id: 'lcd_brightness', value: 101 }]).refused, [{ id: 'lcd_brightness', error: 'Use a number from 0 to 100' }]);
  assert.deepEqual(planWrites(rcp1, [{ id: 'camera_list', value: '1, 2' }]).refused, [{ id: 'camera_list', error: 'Use camera numbers separated by spaces' }]);
  assert.deepEqual(planWrites(rc1, [{ id: 'lock_pwr', value: 'white' }]).refused, [{ id: 'lock_pwr', error: 'LOCK/PWR is Power or Record' }]);
});

test('copying goes by function, so a button moves to the number the other firmware gives it', () => {
  const plan = copyPlan(rc4, rc1, ['button_7', 'button_8', 'button_10', 'encoder_3']);
  assert.deepEqual(plan.refused.map(line => [line.id, line.error]), [['button_7', 'Not on 26.11.1rc1: no Iris Joystick']]);
  assert.deepEqual(plan.changes.map(line => [line.id, line.to.label, line.from.label]), [['button_8', 'Shutter', 'Remote Support'], ['button_10', 'System Menu', 'IP Configuration'], ['encoder_3', 'SHUTTER', 'SATURATION']]);
  const { writes } = planWrites(rc1, plan.changes.map(line => ({ id: line.id, value: line.from.value! })));
  assert.deepEqual(writes.find(write => write.key === 'rcp/assignables'), { key: 'rcp/assignables', payload: '60 0 0 0 0 61 62 148 120 147 145' });
});

test('only real settings are taken from the panel’s topics', () => {
  assert.equal(persistKey('rcp/status/persist/encoders'), 'rcp/encoders');
  assert.equal(persistKey('ij/status/persist/js_shaft_mode'), 'ij/js_shaft_mode');
  assert.equal(persistKey('rcp/status/persist/post'), null);
  assert.equal(persistKey('ij/status/persist/error/47'), null);
  assert.equal(persistKey('rcp/status/volatile/active_camera'), null);
});

test('an RCP’s panel settings arrive over its MQTT link with its firmware, and a write goes to its own panel and comes back', async () => {
  const { createConnection } = await import('node:net');
  const { setTimeout: delay } = await import('node:timers/promises');
  const { broker, closeBrokers } = await import('./control-broker.js');
  const { RcpSession } = await import('../src/control/rcp-session.js');
  const network = await broker();
  network.controls.panelSettings = { 'rcp/encoders': '5 7 8 3', 'rcp/assignables': '60 0 0 0 0 61 62 64 120 7 145', 'rcp/lcd_brightness': '40', 'rcp/post': '4', 'ij/js_shaft_mode': 'relative' };
  network.controls.panelVersion = '26.11.1rc1';
  const session = new RcpSession({ connectionId: 'rcp', name: 'RCP', serial: 'CY-RCP-1-10', host: '127.0.0.1', port: network.port, requestTimeoutMs: 500 }, () => undefined, true,
    () => createConnection({ host: '127.0.0.1', port: network.port }));
  const eventually = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i++) await delay(5); assert.ok(check()); };
  try {
    await eventually(() => session.panelSettings()?.values['rcp/lcd_brightness'] === '40');
    const settings = session.panelSettings()!;
    assert.equal(settings.panel, 'unit/RCP');
    assert.equal(settings.version, '26.11.1rc1');
    assert.equal(settings.values['rcp/post'], undefined, 'the active camera’s mirror is not a setting');
    assert.equal(settings.values['ij/js_shaft_mode'], 'relative');
    const { writes } = planWrites({ version: settings.version!, values: { ...settings.values } }, [{ id: 'button_8', value: 'remote-support' }, { id: 'lcd_brightness', value: 55 }]);
    for (const write of writes) await session.setPanelSetting(write.key, write.payload);
    assert.deepEqual(network.commands.filter(command => command.topic.includes('/action/set/')).map(command => [command.topic, command.value]),
      [['unit/RCP/rcp/action/set/assignables', '60 0 0 0 0 61 62 148 120 7 145'], ['unit/RCP/rcp/action/set/lcd_brightness', '55']]);
    await eventually(() => session.panelSettings()?.values['rcp/lcd_brightness'] === '55');
    await assert.rejects(session.setPanelSetting('camhead/foo', '1'), /Not a panel setting/);
  } finally { session.stop(); await closeBrokers(); }
});
