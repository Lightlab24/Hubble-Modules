// RCP panel settings: what each setting is, how the panel stores it, and how a value is read,
// written and copied between panels on different firmware. Decoded from Cyanview's front-panel
// firmware (26.10.2, 26.11.1rc1, 26.11.1rc4) on Dec 3 2026, and checked against retained topics
// that real panels published (26.10.3 and 26.11.1rc1). Unofficial: recheck when firmware changes.
//
// A panel publishes each setting as a retained topic `<host>/RCP-a-b/rcp/status/persist/<key>`
// (or `.../ij/status/persist/<key>` for the iris joystick), and only once it has been set, so a
// key it never reported is at its factory value. A setting is changed by publishing the value to
// `.../rcp/action/set/<key>`; the panel applies it and publishes the status topic again.
import { BUTTON_TABLES, ENCODER_TABLE, type ButtonFamily } from './tables.js';

export type PanelFamily = ButtonFamily;
export type SettingKind = 'bool' | 'choice' | 'level' | 'text';
export interface Choice { value: string; label: string; group?: string }
export interface SettingDef {
  id: string;
  section: string;
  label: string;
  kind: SettingKind;
  /** The topic key after the panel id: `rcp/<key>` or `ij/<key>`. */
  key: string;
  /** For a key that holds several values separated by spaces, which one this row is. */
  index?: number;
  /** How many values that key holds. */
  length?: number;
  /** The factory value of the whole key, or null where the firmware's default isn't known. */
  factory: string | null;
}

export const SECTIONS = ['System › Settings', 'Assign › Set Encoders', 'Assign › Set Buttons', 'System › Iris Joystick'] as const;

const setting = (section: string, id: string, label: string, kind: SettingKind, key: string, factory: string | null, extra: Partial<SettingDef> = {}): SettingDef => ({ id, section, label, kind, key, factory, ...extra });
const SYSTEM = SECTIONS[0], ENCODERS = SECTIONS[1], BUTTONS = SECTIONS[2], JOYSTICK = SECTIONS[3];

/** Every setting, in the panel's own words and in the order its menus show them. `rcp/post` and `ij/error/*` are left out: the first only mirrors the active camera and the second are counters. */
export const SETTINGS: readonly SettingDef[] = [
  setting(SYSTEM, 'follow_router', 'Follow router selection', 'bool', 'rcp/follow_router', '1'),
  setting(SYSTEM, 'auto_preview', 'AUTO preview on camera change', 'bool', 'rcp/auto_preview', '1'),
  setting(SYSTEM, 'disable_prevnext', 'Disable Prev / Next keys', 'bool', 'rcp/disable_prevnext', '0'),
  setting(SYSTEM, 'access_all_cams', 'Access all cameras', 'bool', 'rcp/access_all_cams', '0'),
  setting(SYSTEM, 'camera_list', 'Camera list', 'text', 'rcp/camera_list', ''),
  setting(SYSTEM, 'display_preview_menu', 'Show menu when Preview is pressed', 'bool', 'rcp/display_preview_menu', '1'),
  setting(SYSTEM, 'dual_assignables', 'Display all assignables buttons', 'bool', 'rcp/dual_assignables', '0'),
  setting(SYSTEM, 'display_green', 'Display GREEN values on main view', 'bool', 'rcp/display_green', '0'),
  setting(SYSTEM, 'nd_unit', 'ND : Transmission / Optical density', 'choice', 'rcp/nd_unit', '1'),
  setting(SYSTEM, 'white_sensitivity', 'White sensitivity', 'choice', 'rcp/exp_sensitivity', '1 1', { index: 0, length: 2 }),
  setting(SYSTEM, 'black_sensitivity', 'Black sensitivity', 'choice', 'rcp/exp_sensitivity', '1 1', { index: 1, length: 2 }),
  setting(SYSTEM, 'lcd_brightness', 'LCD Brightness', 'level', 'rcp/lcd_brightness', '10'),
  setting(SYSTEM, 'btn_act_brightness', 'Buttons brightness (lit)', 'level', 'rcp/btn_act_brightness', '100'),
  setting(SYSTEM, 'btn_pass_brightness', 'Buttons brightness (unlit)', 'level', 'rcp/btn_pass_brightness', '30'),
  setting(SYSTEM, 'oled_brightness', 'OLED brightness', 'level', 'rcp/oled_brightness', '30'),
  ...[0, 1, 2, 3].map(i => setting(ENCODERS, 'encoder_' + (i + 1), 'Encoder ' + (i + 1), 'choice', 'rcp/encoders', null, { index: i, length: 4 })),
  ...Array.from({ length: 10 }, (_, i) => setting(BUTTONS, 'button_' + (i + 1), 'Button ' + (i + 1), 'choice', 'rcp/assignables', null, { index: i, length: 11 })),
  setting(BUTTONS, 'lock_pwr', 'LOCK/PWR', 'choice', 'rcp/assignables', null, { index: 10, length: 11 }),
  // Camlock holds the camera the joystick is locked to, and nothing when it is off (RCP 1, Dec 4, 2026: the panel's
  // own menu turned it on as `uge5se`, the RCP's selected camera, and off as an empty, cleared topic).
  setting(JOYSTICK, 'camlock', 'Camlock', 'bool', 'ij/camlock', ''),
  setting(JOYSTICK, 'ring', 'Black Joystick sensitivity', 'choice', 'ij/js_ring_mult', null),
  setting(JOYSTICK, 'shaft_mode', 'Shaft mode', 'choice', 'ij/js_shaft_mode', null),
  setting(JOYSTICK, 'shaft_touch', 'Shaft touch', 'choice', 'ij/js_shaft_capa', null),
];
export const SETTING_BY_ID = new Map(SETTINGS.map(def => [def.id, def]));

/** Which button table a panel's firmware uses, from `rcp/status/volatile/version/soft`. Unknown versions get none, so their buttons show as codes and are never written by name. */
export function firmwareFamily(version: string | undefined | null): PanelFamily | null {
  const match = /(\d+)\.(\d+)(?:\.(\d+))?(?:\s*-?\s*(rc\d+))?/i.exec(version ?? '');
  if (!match) return null;
  const [, major, minor, patch, rc] = match;
  if (major === '26' && minor === '10') return 'v2610';
  if (major === '26' && minor === '11' && patch === '1') {
    const candidate = (rc ?? '').toLowerCase();
    if (candidate === 'rc1') return 'v2611rc1';
    if (candidate === 'rc3' || candidate === 'rc4') return 'v2611rc4';
  }
  // 26.12.1's front-panel firmware has the 26.11.1rc4 table: decoded from cy-rcp-cyanos-26.12.1.swu on Dec 14, 2026,
  // every code, label and menu is the same. Asked that day of an RCP on 26.12.1 whose buttons read Code 82, greyed.
  if (major === '26' && minor === '12' && patch === '1' && !rc) return 'v2611rc4';
  return null;
}

const NOT_ASSIGNED: Choice = { value: 'none', label: 'Not assigned' };
const MULTIPLIERS: Choice[] = [{ value: '1', label: '1x' }, { value: '2', label: '2x' }, { value: '4', label: '4x' }];
const STATIC_CHOICES: Record<string, Choice[]> = {
  nd_unit: [{ value: '1', label: 'Transmission (1/4)' }, { value: '0', label: 'Optical density (0.6)' }],
  white_sensitivity: MULTIPLIERS,
  black_sensitivity: MULTIPLIERS,
  ring: MULTIPLIERS,
  shaft_mode: [{ value: 'absolute', label: 'Absolute' }, { value: 'relative', label: 'Relative' }],
  shaft_touch: [{ value: 'iris', label: 'Iris' }, { value: 'preview', label: 'Preview' }],
};

/** The choices a setting offers on a panel of this firmware. Buttons depend on the firmware; an unknown one offers none. */
export function choicesFor(def: SettingDef, family: PanelFamily | null): Choice[] {
  if (def.kind !== 'choice') return [];
  if (def.key === 'rcp/encoders') return ENCODER_TABLE.map(entry => entry.code === 0 ? NOT_ASSIGNED : { value: entry.id, label: entry.label });
  if (def.key === 'rcp/assignables') {
    if (!family) return [];
    const table = BUTTON_TABLES[family];
    // The panel's own menu offers LOCK/PWR only Power or Record.
    if (def.id === 'lock_pwr') return table.filter(entry => entry.id === 'system-power' || entry.id === 'record').map(entry => ({ value: entry.id, label: entry.label }));
    return [NOT_ASSIGNED, ...table.map(entry => ({ value: entry.id, label: entry.label, group: entry.group }))];
  }
  return STATIC_CHOICES[def.id] ?? [];
}

/** A panel as its retained topics describe it: the key (`rcp/<key>` or `ij/<key>`) to the payload. */
export interface PanelTopics {
  version?: string;
  joystickVersion?: string;
  /** The camera the RCP has selected (`rcp/status/volatile/active_camera`): what Camlock locks the joystick to. */
  activeCamera?: string;
  values: Record<string, string>;
}
export interface SettingValue {
  /** Choice value, `true`/`false`, a level 0–100 or the text. Null when it can't be known. */
  value: string | boolean | number | null;
  /** The label shown for a choice. */
  label: string;
  /** False when the panel never published the key and this is the factory value (or nothing). */
  reported: boolean;
}

const parts = (payload: string) => payload.trim().split(/\s+/).filter(Boolean);
function rawPart(def: SettingDef, topics: PanelTopics): { raw: string | null; reported: boolean } {
  const payload = topics.values[def.key];
  const reported = payload !== undefined;
  const whole = reported ? payload : def.factory;
  if (whole === null || whole === undefined) return { raw: null, reported };
  if (def.index === undefined) return { raw: whole.trim(), reported };
  return { raw: parts(whole)[def.index] ?? null, reported };
}

/** One setting's value on a panel, decoded to what the sheet shows. */
export function readSetting(def: SettingDef, topics: PanelTopics): SettingValue {
  const { raw, reported } = rawPart(def, topics);
  if (raw === null) return { value: null, label: '', reported };
  if (def.id === 'camlock') { const on = raw !== ''; return { value: on, label: on ? 'On' : 'Off', reported: reported || topics.joystickVersion !== undefined }; }
  if (def.kind === 'bool') return { value: raw === '1', label: raw === '1' ? 'On' : 'Off', reported };
  if (def.kind === 'level') { const level = Number(raw); return Number.isFinite(level) ? { value: level, label: String(level), reported } : { value: null, label: raw, reported }; }
  if (def.kind === 'text') return { value: raw, label: raw, reported };
  const family = firmwareFamily(topics.version);
  if (def.key === 'rcp/encoders') {
    const entry = ENCODER_TABLE.find(item => String(item.code) === raw);
    return entry ? { value: entry.code === 0 ? 'none' : entry.id, label: entry.code === 0 ? NOT_ASSIGNED.label : entry.label, reported } : { value: 'code:' + raw, label: 'Code ' + raw, reported };
  }
  if (def.key === 'rcp/assignables') {
    if (raw === '0') return { value: 'none', label: NOT_ASSIGNED.label, reported };
    const entry = family ? BUTTON_TABLES[family].find(item => String(item.code) === raw) : undefined;
    return entry ? { value: entry.id, label: entry.label, reported } : { value: 'code:' + raw, label: 'Code ' + raw, reported };
  }
  const choice = choicesFor(def, family).find(item => item.value === raw);
  return { value: raw, label: choice?.label ?? raw, reported };
}

/** What a value becomes in the panel's payload, or why that panel can't take it. */
export function encodeValue(def: SettingDef, value: string | boolean | number, topics: PanelTopics): { raw: string } | { error: string } {
  const family = firmwareFamily(topics.version);
  if (def.id === 'camlock') {
    const on = value === true || value === '1' || value === 'true' || value === 'TRUE';
    if (!on) return { raw: '' };
    return topics.activeCamera ? { raw: topics.activeCamera } : { error: 'The RCP has no camera selected to lock the joystick to' };
  }
  if (def.kind === 'bool') return { raw: value === true || value === '1' || value === 'true' || value === 'TRUE' ? '1' : '0' };
  if (def.kind === 'level') {
    const level = Math.round(Number(value));
    if (!Number.isFinite(level) || level < 0 || level > 100) return { error: 'Use a number from 0 to 100' };
    return { raw: String(level) };
  }
  if (def.kind === 'text') {
    const text = String(value).trim().replace(/\s+/g, ' ');
    if (!/^[0-9 ]*$/.test(text)) return { error: 'Use camera numbers separated by spaces' };
    if (text.length > 128) return { error: 'At most 128 characters' };
    return { raw: text };
  }
  const wanted = String(value);
  if (def.key === 'rcp/encoders') {
    const entry = wanted === 'none' ? ENCODER_TABLE[0] : ENCODER_TABLE.find(item => item.id === wanted || item.label.toLowerCase() === wanted.toLowerCase());
    return entry ? { raw: String(entry.code) } : { error: 'Not an encoder function' };
  }
  if (def.key === 'rcp/assignables') {
    if (wanted === 'none') return def.id === 'lock_pwr' ? { error: 'LOCK/PWR is Power or Record' } : { raw: '0' };
    if (!family) return { error: 'Firmware ' + (topics.version || 'unknown') + ' has no known button list' };
    const choice = choicesFor(def, family).find(item => item.value === wanted || item.label.toLowerCase() === wanted.toLowerCase());
    const entry = choice && BUTTON_TABLES[family].find(item => item.id === choice.value);
    if (!entry) {
      const name = Object.values(BUTTON_TABLES).flat().find(item => item.id === wanted)?.label ?? wanted;
      return { error: def.id === 'lock_pwr' ? 'LOCK/PWR is Power or Record' : 'Not on ' + (topics.version ?? 'this firmware') + ': no ' + name };
    }
    return { raw: String(entry.code) };
  }
  const choice = choicesFor(def, family).find(item => item.value === wanted || item.label.toLowerCase() === wanted.toLowerCase());
  return choice ? { raw: choice.value } : { error: 'Not a choice for ' + def.label };
}

export interface PanelWrite { key: string; payload: string }
export interface PanelEdit { id: string; value: string | boolean | number }

/**
 * A key that holds several values (the four encoders, the eleven buttons) the panel hasn't reported, as after a
 * firmware install starts its settings afresh: how many settings make it up, and what a choice in it sends. Its
 * factory values aren't known, so a choice sends the parts nobody chose as Not assigned, and LOCK/PWR as Power
 * (asked for Dec 4, 2026: set the buttons from Hubble rather than wait for the panel to report them). Null for a key
 * the panel has reported, or one that holds a single value.
 */
export function unreportedKey(def: SettingDef, topics: PanelTopics): { count: number; message: string } | null {
  if (def.index === undefined || def.length === undefined) return null;
  const current = topics.values[def.key] ?? def.factory;
  if (current !== null && current !== undefined && parts(current).length === def.length) return null;
  const message = def.key === 'rcp/encoders' ? 'The panel hasn’t reported its encoders. The ones you don’t choose are sent as Not assigned'
    : def.key === 'rcp/assignables' ? 'The panel hasn’t reported its buttons. The ones you don’t choose are sent as Not assigned, and LOCK/PWR as Power'
    : 'The panel hasn’t reported this setting. Choose every part of it to send it';
  return { count: def.length, message };
}

/** What an unchosen part of an unreported key is sent as: Not assigned, or Power for LOCK/PWR. Null where there is no such value. */
function unchosenPart(key: string, index: number, topics: PanelTopics): string | null {
  const def = SETTINGS.find(item => item.key === key && item.index === index);
  if (!def) return null;
  const encoded = encodeValue(def, def.id === 'lock_pwr' ? 'system-power' : 'none', topics);
  return 'raw' in encoded ? encoded.raw : null;
}

/**
 * The writes a batch of edits needs on one panel. Edits to one key (the four encoders, the eleven
 * buttons, white and black sensitivity) become one payload, built from what the panel holds now,
 * so a write never changes a position nobody asked about. A key the panel hasn't reported has
 * nothing to build from, so the positions nobody chose go as Not assigned (LOCK/PWR as Power). An
 * edit the panel can't take is returned with its reason and sends nothing.
 */
export function planWrites(topics: PanelTopics, edits: readonly PanelEdit[]): { writes: PanelWrite[]; refused: { id: string; error: string }[] } {
  const byKey = new Map<string, (string | null)[] | string>(), editsOf = new Map<string, string[]>(), refused: { id: string; error: string }[] = [];
  for (const edit of edits) {
    const def = SETTING_BY_ID.get(edit.id);
    if (!def) { refused.push({ id: edit.id, error: 'Unknown setting' }); continue; }
    const encoded = encodeValue(def, edit.value, topics);
    if ('error' in encoded) { refused.push({ id: edit.id, error: encoded.error }); continue; }
    if (def.index === undefined) { byKey.set(def.key, encoded.raw); continue; }
    let positions = byKey.get(def.key);
    if (!Array.isArray(positions)) {
      positions = unreportedKey(def, topics) ? Array.from({ length: def.length! }, () => null) : parts((topics.values[def.key] ?? def.factory)!);
      byKey.set(def.key, positions);
    }
    positions[def.index] = encoded.raw;
    editsOf.set(def.key, [...(editsOf.get(def.key) ?? []), edit.id]);
  }
  for (const [key, positions] of byKey) {
    if (!Array.isArray(positions)) continue;
    positions.forEach((part, index) => { if (part === null) positions[index] = unchosenPart(key, index, topics); });
    if (positions.every(part => part !== null)) continue;
    const message = unreportedKey(SETTINGS.find(def => def.key === key)!, topics)!.message;
    for (const id of editsOf.get(key) ?? []) refused.push({ id, error: message });
    byKey.delete(key);
  }
  const writes = [...byKey].map(([key, payload]) => ({ key, payload: Array.isArray(payload) ? payload.join(' ') : payload }))
    .filter(write => (topics.values[write.key] ?? null) !== write.payload);
  return { writes, refused };
}

/** The action topic that sets a key on a panel, after `<host>/<panel id>/`. */
export const actionTopic = (key: string) => key.replace(/^(rcp|ij)\//, '$1/action/set/');

export interface CopyLine { id: string; from: SettingValue; to: SettingValue; error?: string }
/**
 * What copying settings from one panel to another would change. Values go across by what they
 * are, not by their number, so a button keeps its function on a panel whose firmware numbers it
 * differently, and one the other firmware doesn't have is reported, not sent.
 */
export function copyPlan(source: PanelTopics, target: PanelTopics, ids: readonly string[]): { changes: CopyLine[]; refused: CopyLine[]; same: number } {
  const changes: CopyLine[] = [], refused: CopyLine[] = [];
  let same = 0;
  for (const id of ids) {
    const def = SETTING_BY_ID.get(id);
    if (!def) continue;
    const from = readSetting(def, source), to = readSetting(def, target);
    if (from.value === null) continue;
    if (String(from.value) === String(to.value)) { same++; continue; }
    const encoded = encodeValue(def, from.value, target);
    if ('error' in encoded) refused.push({ id, from, to, error: encoded.error });
    else changes.push({ id, from, to });
  }
  return { changes, refused, same };
}

/** Topic → setting key, for a topic under `<host>/<panel>/`: `rcp/status/persist/encoders` → `rcp/encoders`. */
export function persistKey(rest: string): string | null {
  const match = /^(rcp|ij)\/status\/persist\/(.+)$/.exec(rest);
  if (!match) return null;
  const key = match[1] + '/' + match[2];
  return key === 'rcp/post' || key.startsWith('ij/error/') ? null : key;
}

// ── Presets (Dec 4, 2026) ──
// A preset is an RCP's panel settings saved by what each one is, not by its number, so it applies to an RCP on other
// firmware as Copy to other RCPs does: a button keeps its function where that firmware numbers it differently.
export type PresetValue = string | boolean | number;
/** The settings a preset takes from one panel: each one whose value is known, by id. A button known only by its code isn't kept. */
export function presetValues(topics: PanelTopics, ids: readonly string[] = SETTINGS.map(def => def.id)): Record<string, PresetValue> {
  const values: Record<string, PresetValue> = {};
  for (const id of ids) {
    const def = SETTING_BY_ID.get(id);
    if (!def) continue;
    const { value } = readSetting(def, topics);
    if (value === null || (typeof value === 'string' && value.startsWith('code:'))) continue;
    values[id] = value;
  }
  return values;
}
/** What a preset value reads as on one panel. A button that panel's firmware hasn't is named from whichever firmware has it. */
export function presetLabel(def: SettingDef, value: PresetValue, topics: PanelTopics): string {
  if (def.kind === 'bool') return value === true ? 'On' : 'Off';
  if (def.kind === 'level' || def.kind === 'text') return String(value);
  const choice = choicesFor(def, firmwareFamily(topics.version)).find(item => item.value === String(value));
  if (choice) return choice.label;
  if (def.key === 'rcp/encoders') return ENCODER_TABLE.find(entry => entry.id === value)?.label ?? String(value);
  if (def.key === 'rcp/assignables') return value === 'none' ? NOT_ASSIGNED.label : Object.values(BUTTON_TABLES).flat().find(entry => entry.id === value)?.label ?? String(value);
  return STATIC_CHOICES[def.id]?.find(item => item.value === String(value))?.label ?? String(value);
}
/** What applying a preset's settings `ids` to one panel would change, as copyPlan says it for copying. */
export function presetPlan(values: Readonly<Record<string, PresetValue>>, target: PanelTopics, ids: readonly string[] = Object.keys(values)): { changes: CopyLine[]; refused: CopyLine[]; same: number } {
  const changes: CopyLine[] = [], refused: CopyLine[] = [];
  let same = 0;
  for (const def of SETTINGS) {
    if (!ids.includes(def.id) || !(def.id in values)) continue;
    const value = values[def.id]!, to = readSetting(def, target);
    if (to.value !== null && String(to.value) === String(value)) { same++; continue; }
    const from: SettingValue = { value, label: presetLabel(def, value, target), reported: true };
    const encoded = encodeValue(def, value, target);
    if ('error' in encoded) refused.push({ id: def.id, from, to, error: encoded.error });
    else changes.push({ id: def.id, from, to });
  }
  return { changes, refused, same };
}
