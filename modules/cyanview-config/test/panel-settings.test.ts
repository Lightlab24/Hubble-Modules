import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SETTING_BY_ID, actionTopic, choicesFor, copyPlan, firmwareFamily, persistKey, planWrites, readSetting, unreportedKey, type PanelTopics } from '../src/panel-settings/model.js';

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
  // 26.12.1 was decoded and has the 26.11.1rc4 table.
  assert.equal(firmwareFamily('26.12.1'), 'v2611rc4');
  assert.equal(firmwareFamily('26.12.1rc1'), null);
  assert.equal(firmwareFamily('26.12.2'), null);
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
  assert.match(planWrites(rc1, [{ id: 'button_1', value: 'iris-joystick' }]).refused[0]!.error, /Not on 26\.11\.1rc1: no Iris Joystick/);
  assert.deepEqual(planWrites(rcp1, [{ id: 'lcd_brightness', value: 101 }]).refused, [{ id: 'lcd_brightness', error: 'Use a number from 0 to 100' }]);
  assert.deepEqual(planWrites(rcp1, [{ id: 'camera_list', value: '1, 2' }]).refused, [{ id: 'camera_list', error: 'Use camera numbers separated by spaces' }]);
  assert.deepEqual(planWrites(rc1, [{ id: 'lock_pwr', value: 'white' }]).refused, [{ id: 'lock_pwr', error: 'LOCK/PWR is Power or Record' }]);
});

// RCP 1 after 26.11.1rc4 was installed on Dec 4, 2026: its settings started afresh, and it published only what was set since.
const reset: PanelTopics = { version: '26.11.1rc3', activeCamera: 'uge5se', values: { 'rcp/btn_pass_brightness': '42', 'rcp/disable_prevnext': '0', 'rcp/dual_assignables': '0', 'rcp/exp_sensitivity': '1 1', 'rcp/lcd_brightness': '100', 'rcp/oled_brightness': '29', 'ij/js_shaft_capa': 'iris', 'ij/js_shaft_mode': 'relative' } };

test('a panel whose encoders or buttons are unreported takes one at a time, the rest as Not assigned, and a single-value setting at once', () => {
  assert.deepEqual(unreportedKey(def('encoder_2'), reset), { count: 4, message: 'The panel hasn’t reported its encoders. The ones you don’t choose are sent as Not assigned' });
  assert.deepEqual(unreportedKey(def('button_1'), reset), { count: 11, message: 'The panel hasn’t reported its buttons. The ones you don’t choose are sent as Not assigned, and LOCK/PWR as Power' });
  assert.equal(unreportedKey(def('encoder_2'), rc1), null);
  assert.equal(unreportedKey(def('white_sensitivity'), reset), null, 'sensitivity has a factory value');
  assert.equal(unreportedKey(def('camlock'), reset), null, 'one value needs nothing else');
  // Three of four encoders go, and the fourth as Not assigned.
  const three = planWrites(reset, [{ id: 'encoder_1', value: 'nd' }, { id: 'encoder_2', value: 'tint' }, { id: 'encoder_3', value: 'shutter' }]);
  assert.deepEqual(three.refused, []);
  assert.deepEqual(three.writes, [{ key: 'rcp/encoders', payload: '3 7 8 0' }]);
  // RCP 1 on Dec 4, 2026: Button 1 to Scene Menu goes on its own, the other buttons as Not assigned and LOCK/PWR as Power.
  const one = planWrites(reset, [{ id: 'button_1', value: 'scene-menu' }]);
  assert.deepEqual(one.refused, []);
  assert.deepEqual(one.writes, [{ key: 'rcp/assignables', payload: '2 0 0 0 0 0 0 0 0 0 145' }]);
  assert.deepEqual(planWrites(reset, [{ id: 'button_2', value: 'gain' }, { id: 'lock_pwr', value: 'record' }]).writes, [{ key: 'rcp/assignables', payload: '0 61 0 0 0 0 0 0 0 0 120' }]);
  // A firmware with no known button list still sends no buttons.
  assert.match(planWrites({ ...reset, version: '27.1.0' }, [{ id: 'button_1', value: 'scene-menu' }]).refused[0]!.error, /no known button list/);
  // All eleven buttons go as one write, by rc3's numbers; another setting in the batch still goes.
  const buttons = ['white', 'black', 'gain', 'shutter', 'scenes-files', 'preview', 'iris-joystick', 'remote-support', 'toggle-the-test-pattern', 'ip-configuration'];
  const whole = planWrites(reset, [...buttons.map((value, index) => ({ id: 'button_' + (index + 1), value })), { id: 'lock_pwr', value: 'record' }, { id: 'camlock', value: true }]);
  assert.deepEqual(whole.refused, []);
  assert.deepEqual(whole.writes, [{ key: 'rcp/assignables', payload: '60 63 61 64 40 22 147 149 605 148 120' }, { key: 'ij/camlock', payload: 'uge5se' }]);
  // Copying from a panel that reported its buttons stages all of them, so it can be sent.
  const copied = copyPlan(rc4, reset, [...buttons.map((_, index) => 'button_' + (index + 1)), 'lock_pwr', 'encoder_1', 'encoder_2', 'encoder_3', 'encoder_4']);
  assert.deepEqual(copied.refused, []);
  assert.deepEqual(planWrites(reset, copied.changes.map(line => ({ id: line.id, value: line.from.value! }))).writes.map(write => write.key), ['rcp/assignables', 'rcp/encoders']);
});

test('Camlock is the camera the joystick is locked to: On sends the RCP’s selected camera, Off clears it', () => {
  // RCP 1 on Dec 4, 2026: the panel's own menu turned Camlock on as camera 6's id, and off by clearing the topic.
  const joystick: PanelTopics = { version: '26.11.1rc3', joystickVersion: '26.11.1rc2', activeCamera: 'uge5se', values: {} };
  assert.deepEqual(readSetting(def('camlock'), joystick), { value: false, label: 'Off', reported: true });
  assert.deepEqual(readSetting(def('camlock'), { ...joystick, values: { 'ij/camlock': 'uge5se' } }), { value: true, label: 'On', reported: true });
  // A camera id that isn't the selected one, or the "0" an older Hubble sent, still means locked.
  assert.equal(readSetting(def('camlock'), { ...joystick, values: { 'ij/camlock': '0' } }).value, true);
  assert.deepEqual(planWrites(joystick, [{ id: 'camlock', value: true }]).writes, [{ key: 'ij/camlock', payload: 'uge5se' }]);
  assert.deepEqual(planWrites({ ...joystick, values: { 'ij/camlock': 'uge5se' } }, [{ id: 'camlock', value: false }]).writes, [{ key: 'ij/camlock', payload: '' }]);
  assert.deepEqual(planWrites({ ...joystick, values: { 'ij/camlock': '0' } }, [{ id: 'camlock', value: false }]).writes, [{ key: 'ij/camlock', payload: '' }]);
  // Off never sends "0", which the joystick takes as a camera to lock to.
  assert.ok(planWrites(joystick, [{ id: 'camlock', value: false }]).writes.every(write => write.payload !== '0'));
  assert.deepEqual(planWrites({ ...joystick, activeCamera: undefined }, [{ id: 'camlock', value: true }]).refused, [{ id: 'camlock', error: 'The RCP has no camera selected to lock the joystick to' }]);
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

test('after an RCP restarts with its settings started afresh, only what it publishes again is shown, with its CyanOS', async () => {
  const { createConnection } = await import('node:net');
  const { setTimeout: delay } = await import('node:timers/promises');
  const { broker, closeBrokers } = await import('./control-broker.js');
  const { RcpSession } = await import('../src/control/rcp-session.js');
  const network = await broker();
  network.controls.panelSettings = { 'rcp/encoders': '5 7 8 12', 'rcp/assignables': '0 0 0 0 0 62 61 64 120 7 145', 'rcp/dual_assignables': '1', 'rcp/lcd_brightness': '40' };
  network.controls.panelVersion = '26.11.1rc1';
  network.controls.osVersion = 'CyanOS 26.11.1rc1';
  const session = new RcpSession({ connectionId: 'rcp', name: 'RCP', serial: 'CY-RCP-1-10', host: '127.0.0.1', port: network.port, requestTimeoutMs: 500 }, () => undefined, true,
    () => createConnection({ host: '127.0.0.1', port: network.port }));
  const eventually = async (check: () => boolean) => { for (let i = 0; i < 800 && !check(); i++) await delay(5); assert.ok(check()); };
  try {
    await eventually(() => session.panelSettings()?.osVersion === 'CyanOS 26.11.1rc1');
    assert.equal(session.panelSettings()!.values['rcp/encoders'], '5 7 8 12');
    // 26.11.1rc4 goes on: the panel's software says rc3, CyanOS says rc4, and the settings start afresh.
    network.controls.panelSettings = { 'rcp/lcd_brightness': '100', 'rcp/oled_brightness': '29' };
    network.controls.panelVersion = '26.11.1rc3';
    network.controls.osVersion = 'CyanOS 26.11.1rc4';
    network.disconnect();
    await eventually(() => session.panelSettings()?.osVersion === 'CyanOS 26.11.1rc4');
    const settings = session.panelSettings()!;
    assert.equal(settings.version, '26.11.1rc3');
    assert.deepEqual(settings.values, { 'rcp/lcd_brightness': '100', 'rcp/oled_brightness': '29' });
  } finally { session.stop(); await closeBrokers(); }
});
