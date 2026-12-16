import { deviceNumber, numberFromName, initialDefaults } from '../defaults-model.js';
import { object, type Plan, type RecordValue } from '../model.js';
import { isRemiModel } from '../remi-model.js';
import { automaticLan, linksOf, withPrefix } from './derive.js';
import { settle } from './edits.js';
import { sentFields } from './status.js';
import type { CameraType, ConfirmedCamera, ConfirmedLan, ControllerKind, Links, PlanCamera, PlanController, Removal, ShowPlan, WanSettings } from './types.js';

// A plan saved before format 2, as a format 2 plan. Nothing is sent by it: what was waiting to be sent still is, and
// what wasn't isn't. What the old plan knew of a controller becomes `confirmed`; what it didn't know is marked as
// different where it was marked as changed, and left out where it was not.

const text = (value: unknown) => value === undefined || value === null ? '' : String(value);
const own = ['id', 'device', 'number', 'name', 'elementKey', 'newElementKey', 'createState', 'needsInitialization', 'dirty', 'pending', 'result', 'revision', 'sentValues', 'isNew', 'waitingFields', 'routeDraft', 'remiMaster', 'masterAuto',
  'removeStaged', 'leftBehind', 'movedAway', 'takenOff', 'moveTo', 'blankDevice', 'wantedKind', 'followMaster', 'preset', 'wasOn', 'foreign', 'removedHere', 'cameraEnabled', 'remi', 'remiPeer', 'jobs', 'deleting', 'online'];
const imported = (row: RecordValue) => !!row.remi || isRemiModel(row.modelLabel) || isRemiModel(row.model);
const sorted = (links: Links) => JSON.stringify(Object.entries(links).sort(([a], [b]) => a.localeCompare(b)));

/** Where every camera's copies come from, read off the copies the old plan listed. */
function routesOf(devices: RecordValue[], cameras: RecordValue[]) {
  const bySerial = new Map(devices.map(device => [text(device.serial).toLowerCase(), device])), byKey = new Map(cameras.filter(row => row.elementKey).map(row => [row.device + '\n' + row.elementKey, row])), children = new Map<RecordValue, RecordValue[]>();
  for (const row of cameras) {
    const info = object(row.remi), owner = row.remi && bySerial.get(text(info.peer).toLowerCase());
    if (!owner) continue;
    let parent = info.sourceKey ? byKey.get(owner.id + '\n' + info.sourceKey) : undefined;
    if (!info.sourceKey && info.label) {
      const named = cameras.filter(camera => camera.device === owner.id && camera.elementKey && (text(camera.number) + ' ' + text(camera.name)).trim() === info.label);
      if (named.length === 1) parent = named[0];
    }
    if (parent && parent !== row) children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  return (camera: RecordValue) => {
    const links: Links = {}, copies: Record<string, string> = {}, seen = new Set([camera]);
    const walk = (row: RecordValue) => { for (const copy of children.get(row) ?? []) if (!seen.has(copy)) { seen.add(copy); links[copy.device] = row.device; if (copy.elementKey) copies[copy.device] = text(copy.elementKey); walk(copy); } };
    walk(camera);
    return { links, copies };
  };
}

/**
 * The page's look as an older version saved it. The Cameras sheet was arranged for other columns, so it opens as the new
 * page draws it: its lanes' order, folds and column widths go. Its text size, hidden columns and everything else stay.
 */
function lookOf(content: RecordValue): RecordValue {
  const sheet = '__camera-setup__', layouts = object(content.cameraLayouts), folds = object(content.axisGroupsByDevice);
  const { [sheet]: layout, ...others } = layouts, { [sheet]: gone, ...kept } = folds; void gone;
  return { ...content, ...(content.axisGroupsByDevice ? { axisGroupsByDevice: kept } : {}), ...(layout ? { cameraLayouts: { ...others, [sheet]: { version: 2, columns: {}, rows: object(object(layout).rows), groups: {}, hiddenGroups: object(layout).hiddenGroups ?? [], ...(object(layout).textSize ? { textSize: object(layout).textSize } : {}) } } } : {}) };
}

export function convertPlan(old: Plan, at = new Date().toISOString()): ShowPlan {
  const devices = old.devices, blanks = old.blankDevices ?? [], aliases = { ...(old.aliases ?? {}) }, means = (id: unknown) => { const value = text(id); return aliases[value] ?? value; };
  const content = object(object(old.uiState).privateContent), remiView = object(content.remiView);
  const unassigned: RecordValue[] = Array.isArray(remiView.unassigned) ? remiView.unassigned : [], rows = [...old.cameras, ...unassigned];
  const routeOf = routesOf(devices, old.cameras), deviceOf = new Map(devices.map(device => [device.id, device])), blankOf = new Map(blanks.map(blank => [blank.id, blank]));
  const history: ShowPlan['history'] = [];
  const base: ShowPlan = { formatVersion: 2, cameras: [], controllers: [], removals: [], master: { id: means(old.master?.id), autoAdd: old.master?.autoAdd === true }, waiting: [], history, aliases,
    defaults: { ...(old.defaults ?? initialDefaults()), camera: { ...(old.defaults ?? initialDefaults()).camera, rioNumber: false } },
    ...(old.cameraLogins ? { cameraLogins: old.cameraLogins } : {}), ...(old.savedDevices ? { savedDevices: old.savedDevices } : {}), ...(old.panelPresets ? { panelPresets: old.panelPresets } : {}), uiState: old.uiState };

  // ----- Cameras -----
  const confirmedOf = (row: RecordValue): ConfirmedCamera | null => {
    if (!row.elementKey || !row.device) return null;
    const dirty = new Set<string>(Array.isArray(row.dirty) ? row.dirty : []), was = object(row.sentValues), values: RecordValue = {};
    // A changed setting whose earlier value wasn't kept is null, which is never what was typed, so it is still not sent.
    for (const field of sentFields) if (dirty.has(field)) values[field] = field in was ? was[field] ?? '' : null; else if (row[field] !== undefined) values[field] = row[field];
    return { controller: text(row.device), key: text(row.elementKey), values, ...routeOf(row), ...(row.needsInitialization || row.isNew ? { partial: true as const } : {}) };
  };
  // A camera taken off its controller was two rows: the sheet's, and the one the controller still has.
  const heldBy = new Map<string, RecordValue>(), listed = new Set(rows.filter(row => !row.leftBehind).map(row => row.id));
  const removals: Removal[] = [];
  const toRemove = (row: RecordValue) => { const confirmed = confirmedOf(row); if (confirmed) removals.push({ controller: confirmed.controller, key: confirmed.key, number: text(row.number), name: text(row.name), copies: confirmed.copies }); };
  for (const row of rows) if (row.leftBehind) {
    const sheet = object(row.takenOff).row;
    // The sheet's row may have been sent to another controller since, and then the old one is only to be deleted.
    if (sheet && listed.has(sheet) && !rows.find(other => other.id === sheet)!.elementKey) heldBy.set(sheet, row); else toRemove(row);
  }
  const firstOn = new Map<string, string>(), typedLan = new Map<string, string>();
  const cameras: PlanCamera[] = [];
  for (const row of rows) {
    if (row.leftBehind || row.foreign || imported(row)) continue;
    if (row.removeStaged) { toRemove(row); continue; }
    const held = heldBy.get(row.id), confirmed = held ? confirmedOf(held) : confirmedOf(row), draft = object(row.routeDraft), actual = row.device ? routeOf(row).links : {};
    const planned = blankOf.get(row.moveTo) ?? blankOf.get(row.blankDevice), moving = !planned && row.moveTo ? means(row.moveTo) : '';
    const source = planned ? '' : moving || means(draft.source ?? row.device), preset = object(row.preset);
    const links: Links = Object.fromEntries(Object.entries(object(draft.links ?? (held || !row.device ? {} : actual))).map(([to, from]) => [means(to), means(from)]));
    // The one everything went through: the only copy taken straight from the camera, when others come after it or it was chosen.
    const direct = Object.keys(links).filter(id => links[id] === source), hub = direct.length === 1 && (Object.keys(links).length > 1 || means(row.remiMaster) === direct[0] || direct[0] === base.master.id) ? direct[0]! : '';
    const presetTo: string[] = Array.isArray(preset.to) ? preset.to.map(means) : [], presetMaster = means(preset.master);
    let type: CameraType = '', controller = '', shareWith: string | undefined, lanIp: string | undefined;
    if (planned?.kind === 'RIO') {
      type = 'RIO';
      const first = firstOn.get(planned.id);
      if (first) shareWith = first; else { firstOn.set(planned.id, row.id); if (planned.lan && planned.lan !== automaticLan(base, 'RIO', deviceNumber(row.number))) lanIp = planned.lan; typedLan.set(planned.id, row.id); }
    } else if (planned) { type = planned.id === base.master.id ? 'Master' : 'RCP'; controller = type === 'Master' ? '' : planned.id; }
    else if (row.followMaster === true || source && source === base.master.id) type = 'Master';
    else if (source && deviceOf.has(source)) { type = deviceOf.get(source)!.kind === 'RIO' ? 'RIO' : 'RCP'; controller = source; }
    else if (['RIO', 'RCP'].includes(row.wantedKind)) type = row.wantedKind;
    const settings = Object.fromEntries(Object.entries(row).filter(([field]) => !own.includes(field)));
    // A new row held 80 as a placeholder, which nobody typed and was never sent. On a Burano it takes the control off.
    if (!confirmed && 'port' in settings && !(Array.isArray(row.dirty) && row.dirty.includes('port'))) settings.port = '';
    const waits = !source;
    const camera: PlanCamera = { id: text(row.id), number: text(row.number), name: text(row.name), settings, type, controller, ...(shareWith ? { shareWith } : {}), ...(lanIp ? { lanIp } : {}),
      master: waits ? !!presetMaster && presetMaster === base.master.id : !!hub && hub === base.master.id,
      rcps: waits ? [...new Set([...presetTo, ...(presetMaster && presetMaster !== base.master.id ? [presetMaster] : [])])] : Object.keys(links).filter(id => id !== base.master.id),
      // Planned on one that isn't here it works on where it is. Taken off to nothing, it was to be deleted there.
      ...(held && !object(held.takenOff).stays && !planned ? { released: true as const } : {}), confirmed };
    if (!waits && sorted(links) !== sorted(linksOf({ ...base, controllers: devices.map(device => ({ id: device.id, kind: device.kind, serial: device.serial, extraLans: [], confirmed: null, info: {} })) }, camera, { id: source, kind: 'RCP', serial: source, extraLans: [], confirmed: null, info: {} }))) camera.customLinks = links;
    cameras.push(camera);
  }

  // ----- Controllers -----
  const controllers: PlanController[] = devices.map(device => {
    const kind: ControllerKind = device.kind === 'RIO' ? 'RIO' : device.kind === 'Gateway' ? 'Gateway' : 'RCP', mine = old.lans.filter(row => row.device === device.id), lans = mine.filter(row => row.type !== 'WAN' && !row.readOnly && !row.blank), wan = mine.find(row => row.type === 'WAN' && !row.blank);
    const confirmedLans: ConfirmedLan[] = lans.filter(row => row.elementKey && row.current).map(row => ({ key: text(row.elementKey), address: withPrefix(text(row.current)), iface: text(row.iface) || 'LAN1' }));
    const wanted = lans.filter(row => row.operation !== 'Delete').map(row => ({ id: text(row.id), address: withPrefix(text(row.planned || row.current).trim()), iface: text(row.iface) || 'LAN1' })).filter(row => row.address);
    const asWan = (row: RecordValue, value: unknown, dirty: boolean): WanSettings => { const address = text(value), dhcp = address === 'DHCP'; return { dhcp, address: dhcp ? '' : address, ...Object.fromEntries((['gateway', 'dns1', 'dns2'] as const).map(field => [field, dirty && Array.isArray(row.dirty) && row.dirty.includes(field) ? '\u0000' : text(row[field])])) as Pick<WanSettings, 'gateway' | 'dns1' | 'dns2'> }; };
    const on = cameras.filter(camera => camera.controller === device.id), numbered = on.find(camera => deviceNumber(camera.number) === deviceNumber(device.number)) ?? [...on].sort((a, b) => Number(a.number) - Number(b.number))[0];
    const number = kind === 'RIO' ? numbered ? deviceNumber(numbered.number) : null : deviceNumber(device.number), automatic = automaticLan(base, kind, number), name = text(device.name).trim();
    const { id, serial, name: n, kind: k, number: m, online, ...info } = device; void n; void k; void m; void online;
    // Its addresses were never read. What the first read finds is taken as what it is to have.
    if (!mine.length && automatic) info.lansUnknown = true;
    return { id: text(id), kind, serial: text(serial), ...(kind === 'RIO' ? numbered ? { numberedBy: numbered.id } : {} : number !== null ? { number } : {}),
      // A controller that still has its serial for a name was never named. Any other name that isn't Defaults' was typed.
      ...(name && name !== text(serial) && (number === null || numberFromName((base.defaults!.devices[kind]).name, name) !== number) ? { name } : {}),
      ...(!mine.length || (wanted[0]?.address ?? '') === automatic ? {} : { lanIp: wanted[0]?.address ?? '' }),
      extraLans: wanted.slice(1), ...(wan ? { wan: asWan(wan, wan.planned ?? wan.current, false) } : {}),
      confirmed: mine.length ? { lans: confirmedLans, ...(wan ? { wan: asWan(wan, wan.current, true) } : {}) } : null, info };
  });
  for (const blank of blanks) if (blank.kind !== 'RIO') controllers.push({ id: blank.id, kind: blank.kind, serial: '', number: blank.number, ...(blank.name && numberFromName(base.defaults!.devices[blank.kind].name, blank.name) !== blank.number ? { name: blank.name } : {}), ...(blank.lan && withPrefix(blank.lan) !== automaticLan(base, blank.kind, blank.number) ? { lanIp: withPrefix(blank.lan) } : {}), extraLans: [], confirmed: null, info: {} });

  const note = (words: string) => history.push({ at, text: words, by: 'Hubble' });
  const spareRios = blanks.filter(blank => blank.kind === 'RIO' && !firstOn.has(blank.id));
  if (spareRios.length) note('Planned RIOs with no camera were left out: ' + spareRios.map(blank => blank.name).join(', '));
  const drafts = Array.isArray(content.remiDrafts) ? content.remiDrafts.length : Object.keys(object(content.remiDrafts)).length;
  if (drafts) note('REMI changes typed in By controller and not sent were left out');
  if (old.uiState) { const { remiDrafts, ...kept } = content; void remiDrafts; const { unassigned: gone, ...view } = remiView; void gone; base.uiState = { ...old.uiState, privateContent: { ...lookOf(kept), ...(content.remiView ? { remiView: view } : {}) } }; }
  return settle({ ...base, cameras, controllers, removals });
}
