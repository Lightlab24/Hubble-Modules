  // ── Defaults ───────────────────────────────────────────────────────────────
  // One tab for what a new device or camera is called and where it is (asked for Nov 21, 2026): a name
  // and LAN IP pattern for RCPs, RIOs and Gateways, a camera name and IP pattern, and a row per camera
  // model with the type %type% puts in its name, its own IP pattern if it needs one, and its login.
  // It replaced the Camera logins pop-up. RCPs, RIOs and Gateways are numbered separately, so there can
  // be an RCP 1 and a RIO 1, and numbers can have gaps. A device's number is saved on the device.
  // Patterns are read by defaults-model.ts, which the worker shares. A name or address only changes
  // while it still matches what its pattern made, so anything typed over by hand stays.
  let defaults = initialDefaults();
  // One row per camera model: { model, type, ip, login, password }, saved as the plan's cameraLogins.
  let cameraTypes = [];
  let defaultsPanel = null, defaultsWork = null;
  // The cameras listed by Rename cameras to this pattern, and the last rename, which Undo takes back.
  let cameraRenames = [], cameraRenamesDone = null;
  // Cameras whose number was typed. Choosing a RIO as their Source leaves that number alone.
  const typedCameraNumbers = new Set();
  const defaultsText = value => String(value ?? '').slice(0, 160);
  const kindSingular = { RCP: 'RCP', RIO: 'RIO', Gateway: 'Gateway' };
  const kindPlural = { RCP: 'RCPs', RIO: 'RIOs', Gateway: 'Gateways' };
  // A device's kind as Defaults groups it. One Hubble can't place has its own numbers and no defaults.
  const kindOf = d => deviceKinds.includes(d?.kind) ? d.kind : String(d?.kind || 'Other');
  const kindRank = kind => { const index = deviceKinds.indexOf(kind); return index < 0 ? deviceKinds.length : index; };
  const kindDefaults = d => defaults.devices[kindOf(d)] ?? null;

  function restoreDefaults(plan) {
    try { defaults = validateDefaults(plan?.defaults) ?? initialDefaults(); } catch { defaults = initialDefaults(); }
    cameraTypes = Array.isArray(plan?.cameraLogins) ? plan.cameraLogins.slice(0, 128).map(item => ({ model: defaultsText(item.model), type: defaultsText(item.type), ip: defaultsText(item.ip), login: defaultsText(item.login), password: defaultsText(item.password) })) : [];
    renderDefaults();
  }
  const restoreSavedListsBeforeDefaults = restoreSavedLists;
  restoreSavedLists = function(plan) { restoreSavedListsBeforeDefaults(plan); restoreDefaults(plan); };
  function savedDefaults() { return JSON.parse(JSON.stringify(defaults)); }
  function savedCameraLogins() {
    return cameraTypes.slice(0, 128).map(item => ({ model: item.model, login: item.login, password: item.password, ...(item.type ? { type: item.type } : {}), ...(item.ip ? { ip: item.ip } : {}) }));
  }

  // ----- Device numbers -----
  function numberTaken(d, number, kind = kindOf(d)) { return devices.find(other => other !== d && kindOf(other) === kind && deviceNumber(other.number) === number) ?? null; }
  // Kinds in their own order, then by number, so every list of devices follows the Devices sheet.
  function numberOrder() {
    return orderedDevices().map((d, index) => ({ d, index })).sort((a, b) => kindRank(kindOf(a.d)) - kindRank(kindOf(b.d)) || kindOf(a.d).localeCompare(kindOf(b.d)) ||
      (deviceNumber(a.d.number) ?? highestNumber + 1) - (deviceNumber(b.d.number) ?? highestNumber + 1) || a.index - b.index).map(entry => entry.d.id);
  }
  // Every device has a number. One saved before numbers existed keeps the number in its name when that is
  // free ("Cam 12" is RIO 12, "Cam 6 Tally" RIO 6), and one with none, like a device just added, takes the
  // next number after the highest of its kind. A number two devices share stays with the first.
  function ensureDeviceNumbers() {
    const list = orderedDevices(), used = new Map(), key = (kind, number) => kind + ':' + number;
    let changed = false;
    for (const d of list) {
      const number = deviceNumber(d.number);
      if (number !== null && !used.has(key(kindOf(d), number))) used.set(key(kindOf(d), number), d);
      if (number !== null && d.number !== number) d.number = number;
    }
    const waiting = list.filter(d => used.get(key(kindOf(d), deviceNumber(d.number))) !== d);
    for (const d of waiting) {
      const kind = kindOf(d), named = d.name && d.name !== d.serial ? numberFromName(kindDefaults(d)?.name, d.name) ?? firstNumberIn(d.name) : null;
      if (named !== null && !used.has(key(kind, named))) { d.number = named; used.set(key(kind, named), d); changed = true; }
    }
    for (const d of waiting) {
      const kind = kindOf(d);
      if (used.get(key(kind, deviceNumber(d.number))) === d) continue;
      let number = Math.max(0, ...[...used.values()].filter(other => kindOf(other) === kind).map(other => deviceNumber(other.number) ?? 0)) + 1;
      while (used.has(key(kind, number)) && number < highestNumber) number++;
      d.number = number;
      used.set(key(kind, number), d);
      changed = true;
    }
    return changed;
  }
  // Number order is the list's own order, shown as a sort on #.
  function orderByNumber() { deviceOrder = numberOrder(); deviceSheet.sort = { field: 'row', direction: 'asc' }; }
  let orderByNumberAfterRestore = false;
  const renderLansBeforeDefaults = renderLans;
  renderLans = function(...args) {
    // A device that has just come in, or a workspace saved before numbers, is put in its place by number.
    if (ensureDeviceNumbers()) { orderByNumber(); orderByNumberAfterRestore = true; }
    return renderLansBeforeDefaults(...args);
  };
  // A workspace saved before numbers brings back its old order and sort after its devices are read, so the
  // numbers given out then put the list in number order again.
  const restoreBeforeDefaults = restore;
  restore = function(...args) {
    const restored = restoreBeforeDefaults(...args);
    if (orderByNumberAfterRestore) { orderByNumberAfterRestore = false; orderByNumber(); renderLans(); }
    return restored;
  };

  // ----- Device names and LAN IPs -----
  function deviceDefaultName(d, number = deviceNumber(d.number)) {
    const pattern = kindDefaults(d)?.name;
    return pattern && number !== null ? fillName(pattern, { number }) : '';
  }
  function deviceDefaultAddress(d, number = deviceNumber(d.number)) {
    const pattern = kindDefaults(d)?.lan;
    return pattern && number !== null ? fillAddress(pattern, number) : { address: '', problem: '' };
  }
  // A name or LAN IP follows the defaults while it is still what its pattern made from the old number.
  const deviceNameFollows = (d, number) => d.name === d.serial || (!!deviceDefaultName(d, number) && d.name === deviceDefaultName(d, number));
  function deviceLanFollows(d, number) {
    const row = deviceNetwork(d).lan[0];
    if (!row) return true;
    const { address } = deviceDefaultAddress(d, number);
    return !!address && plainAddress(row.planned) === address;
  }
  // The LAN IP the device's number makes goes in as an address change, which waits under Not sent.
  function stageDefaultLan(d) {
    const { address, problem } = deviceDefaultAddress(d);
    if (problem) { toast(d.name + ': ' + problem + '. Its LAN IP is left as it is.'); return; }
    if (!address) return;
    const row = deviceNetwork(d).lan[0];
    if (row && plainAddress(row.planned) === address) return;
    commitDeviceCell(d.id, 'lan1', address + '/' + (kindDefaults(d)?.mask || maskOf(row?.current, '16')));
  }
  // A box added to Devices keeps the name it came with, its serial, until it is named (asked Dec 11, 2026: "add RCPs on
  // here without auto assigning them a name"). Its first naming is where Defaults come in: a number typed in #, or a
  // name that fits the pattern, gives it the name and the LAN IP that number makes.
  const deviceUnnamed = d => String(d.name ?? '').trim() === String(d.serial ?? '').trim();
  function renumberDevice(d, number, keepName = false, first = !keepName && deviceUnnamed(d)) {
    const previous = deviceNumber(d.number), nameFollows = !keepName && (first || deviceNameFollows(d, previous)), lanFollows = first || deviceLanFollows(d, previous);
    d.number = number;
    if (nameFollows) d.name = deviceDefaultName(d) || d.name;
    if (lanFollows) stageDefaultLan(d);
    orderByNumber();
    syncFilter();
    renderLans();
    renderCameras();
    remember();
  }
  // # takes a number now, not a place in the list. A name that fits its pattern ("Cam 20") renumbers too.
  const commitDeviceCellBeforeDefaults = commitDeviceCell;
  commitDeviceCell = function(id, field, raw) {
    const d = device(id);
    if (!d || (field !== 'row' && field !== 'name')) return commitDeviceCellBeforeDefaults(id, field, raw);
    const kind = kindOf(d), label = kindSingular[kind] ?? kind;
    if (field === 'row') {
      const value = String(raw).trim(), number = /^\d{1,3}$/.test(value) ? Number(value) : NaN;
      if (!Number.isInteger(number) || number < 1) { refuseDeviceCell(id, field, raw, 'Enter a number from 1 to ' + highestNumber); return; }
      // Its own number typed on a box that has no name yet names it.
      if (number === deviceNumber(d.number) && !deviceUnnamed(d)) { renderLans(); return; }
      const other = numberTaken(d, number);
      if (other) { refuseDeviceCell(id, field, raw, label + ' ' + number + ' is already ' + other.name); return; }
      renumberDevice(d, number);
      return;
    }
    const before = d.name, first = deviceUnnamed(d);
    commitDeviceCellBeforeDefaults(id, field, raw);
    if (d.name === before) return;
    const number = numberFromName(kindDefaults(d)?.name, d.name);
    if (number === null) return;
    if (number === deviceNumber(d.number)) { if (first) { stageDefaultLan(d); renderLans(); remember(); } return; }
    const other = numberTaken(d, number);
    if (other) { toast(label + ' ' + number + ' is already ' + other.name + ', so ' + d.name + ' stays ' + label + ' ' + d.number); return; }
    renumberDevice(d, number, true, first);
  };
  // A device added by hand takes the next number of its kind, so the sheet can list it, and nothing else: it keeps the
  // name it came with and its addresses until it is named (until 0.9.0 it took Defaults' name and LAN IP as it was
  // added). This runs after Add and clear… has cleared a box (ui-box-clear.js).
  const addBeforeDefaults = addLiveResults;
  addLiveResults = async function() {
    const before = new Set(devices.map(d => d.id));
    await addBeforeDefaults();
    const added = devices.filter(d => !before.has(d.id));
    if (!added.length) return;
    ensureDeviceNumbers();
    orderByNumber();
    syncFilter();
    renderLans();
    renderCameras();
    remember();
  };
  // What the Devices sheet says above each kind's rows.
  function deviceSectionNote(kind) {
    const row = defaults.devices[kind];
    if (!row) return 'No defaults';
    const parts = [row.name ? 'Name ' + row.name : '', row.lan ? 'LAN IP ' + row.lan : 'no default LAN IP'].filter(Boolean);
    return parts.join(' · ');
  }

  // ----- Cameras -----
  const usbCamera = model => model === 'Alpha-USB';
  const cameraTypeRow = model => { const key = String(model ?? ''); return key && key !== 'Choose model…' ? cameraTypes.find(item => item.model === key) ?? null : null; };
  // What %type% puts in a camera's name: its model's type, otherwise the model itself.
  function cameraTypeLabel(model) {
    const row = cameraTypeRow(model), key = String(model ?? '');
    return row?.type || (key && key !== 'Choose model…' ? key : 'Camera');
  }
  function cameraDefaultName(model, number) {
    const pattern = defaults.camera.name;
    return pattern ? fillName(pattern, { number, type: cameraTypeLabel(model) }) : 'Camera ' + number;
  }
  // None in a model's Camera IP means its cameras have no address, such as a virtual camera (Nov 24, 2026).
  const noCameraIp = value => /^none$/i.test(String(value ?? '').trim());
  const modelHasNoIp = model => noCameraIp(cameraTypeRow(model)?.ip);
  function cameraDefaultIp(model, number) {
    if (usbCamera(model) || modelHasNoIp(model)) return '';
    const pattern = cameraTypeRow(model)?.ip || defaults.camera.ip, value = Number(number);
    return pattern && Number.isInteger(value) ? fillAddress(pattern, value).address : '';
  }
  // "Camera 7" is what new cameras were called before Defaults, so it counts as following them too.
  const cameraNameFollows = camera => !camera.name || camera.name === cameraDefaultName(camera.model, camera.number) || camera.name === 'Camera ' + camera.number;
  const cameraIpFollows = camera => !camera.ip || camera.ip === cameraDefaultIp(camera.model, camera.number);
  /** Fills a camera's Username and Password from its model's row. A USB camera has neither. */
  function applyCameraLogin(camera, fields) {
    if (!camera || usbCamera(camera.model)) return false;
    const row = cameraTypeRow(camera.model);
    if (!row) return false;
    // None in a model's Username means its cameras have none, where an empty box takes the Username above.
    const values = { login: noCameraIp(row.login) ? '' : row.login || defaults.camera.login, password: row.password };
    for (const field of ['login', 'password']) {
      camera[field] = values[field];
      camera.dirty?.add(field);
      if (fields && !fields.includes(field)) fields.push(field);
    }
    return true;
  }
  // The number a camera added to this RIO takes: the RIO's own, if nothing on the RIO has it yet.
  function rioCameraNumber(deviceId, except = null) {
    const d = device(deviceId);
    if (!d || kindOf(d) !== 'RIO' || !defaults.camera.rioNumber) return null;
    const number = deviceNumber(d.number);
    return number !== null && !cameras.some(camera => camera !== except && camera.device === deviceId && Number(camera.number) === number) ? number : null;
  }
  /** A new camera row's name, address and login. Its number is already set. */
  function applyCameraDefaults(row) {
    row.name = cameraDefaultName(row.model, row.number);
    if (!usbCamera(row.model)) {
      row.ip = cameraDefaultIp(row.model, row.number) || row.ip;
      if (defaults.camera.login) row.login = defaults.camera.login;
    }
    applyCameraLogin(row);
  }
  // A model or number change carries the name and address along while they still follow the defaults.
  const stageCellBeforeDefaults = stageCell;
  stageCell = function(item, field, value, isLan) {
    if (isLan || (field !== 'model' && field !== 'number') || importedCamera(item) || item.foreign) return stageCellBeforeDefaults(item, field, value, isLan);
    const nameFollows = cameraNameFollows(item), ipFollows = cameraIpFollows(item);
    const fields = stageCellBeforeDefaults(item, field, value, isLan);
    if (!fields.length) return fields;
    if (field === 'number') typedCameraNumbers.add(item.id);
    if (field === 'model') applyCameraLogin(item, fields);
    const put = (key, next) => { if (!next || next === item[key]) return; item[key] = next; item.dirty?.add(key); if (!fields.includes(key)) fields.push(key); };
    if (nameFollows) put('name', cameraDefaultName(item.model, item.number));
    if (ipFollows) put('ip', cameraDefaultIp(item.model, item.number));
    // A model with no address takes away the one that came from Defaults.
    if (ipFollows && field === 'model' && modelHasNoIp(item.model) && item.ip) { item.ip = ''; item.dirty?.add('ip'); if (!fields.includes('ip')) fields.push('ip'); }
    return fields;
  };
  // A camera made on Camera Configuration has no controller until its Source is chosen. Choosing a RIO
  // gives it the RIO's number, unless its number, name or address was typed.
  const applyWantedRouteBeforeDefaults = applyWantedRoute;
  applyWantedRoute = function(camera, wanted) {
    const from = camera.device, nameFollows = cameraNameFollows(camera), ipFollows = cameraIpFollows(camera);
    applyWantedRouteBeforeDefaults(camera, wanted);
    if (camera.device === from || camera.elementKey || importedCamera(camera) || camera.foreign || typedCameraNumbers.has(camera.id) || !nameFollows || !ipFollows) return;
    const number = rioCameraNumber(camera.device, camera);
    if (number === null || String(number) === String(camera.number)) return;
    camera.number = String(number);
    camera.dirty?.add('number');
    camera.name = cameraDefaultName(camera.model, camera.number);
    camera.dirty?.add('name');
    const ip = cameraDefaultIp(camera.model, camera.number);
    if (ip) { camera.ip = ip; camera.dirty?.add('ip'); }
  };

  // ----- The Defaults tab -----
  // Laid out as Configuration is (redesign, Dec 14, 2026: "make this look more like everything else"): one toolbar, then
  // a part for Devices, Cameras and Feedback, each under its own line with the tools that act on it and its sheet's zoom,
  // each sheet scrolling and zooming in a box of its own. Until then the tab was a form that scrolled as one, with the two
  // tables in it growing as they zoomed: a pinch slid the row out from under the fingers and pushed everything below the
  // table down the page at every step.
  const code = value => '<code class="hc-defaults-code">' + esc(value) + '</code>';
  const wildcardTips = {
    '%number%': 'Puts %number%, the device or camera number, where the cursor is, in the cell or box you are in. In an address, %number% and the digits next to it always make three digits: 10.20.101.1%number% gives RIO 5 the address 10.20.101.105 and RIO 21 the address 10.20.101.121, and 10.20.101.%number% gives RIO 21 10.20.101.21.',
    '%type%': 'Puts %type%, the camera type, where the cursor is in Camera name. A model’s type is its %type% in the list of camera models, or the model’s own name when it has no row.',
  };
  const chip = token => '<button data-hubble-button="quiet" data-hubble-key="insert-wildcard:' + esc(token) + '" type="button" data-action="insert-wildcard" data-insert="' + esc(token) + '" aria-label="Insert ' + esc(token) + '" data-hubble-tip="' + esc(wildcardTips[token] ?? '') + '">' + icon('plus') + esc(token) + '</button>';
  // A box outside the tables is Hubble's field, in the Cameras part's own strip. The tables' cells are Hubble's sheet
  // (ui-defaults-grid.js).
  function defaultsInput(key, value, label, { placeholder = '', mono = true, pattern = false, problem = '', tip = '', disabled = false } = {}) {
    return '<input class="' + (mono ? 'hc-mono' : '') + (problem ? ' hc-defaults-invalid' : '') + '" data-hubble-field data-hubble-key="defaults:' + esc(key) + '" data-defaults-field="' + esc(key) + '"' + (pattern ? ' data-pattern' : '') + ' value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" aria-label="' + esc(label) + '"' +
      (problem ? ' aria-invalid="true"' : '') + (problem || tip ? ' data-hubble-tip="' + esc(problem || tip) + '"' : '') + (tip ? ' data-defaults-tip="' + esc(tip) + '"' : '') + (disabled ? ' disabled' : '') + ' maxlength="160" spellcheck="false" autocomplete="off">';
  }
  // A model row's Camera model is a choice of Hubble's sheet: every model, less those another row already has.
  function typeModelChoices(current) {
    const taken = new Set(cameraTypes.map(item => item.model).filter(model => model && model !== current));
    const list = everyModelChoice().filter(option => !taken.has(option.value)).map(option => ({ value: option.value, label: option.label, ...(option.group ? { group: option.group } : {}) }));
    return current && !list.some(option => option.value === current) ? [{ value: current, label: current }, ...list] : list;
  }
  // What is wrong with each pattern, said on its part's line.
  function defaultsProblems() {
    const devicesFound = [], camerasFound = [];
    for (const kind of deviceKinds) {
      const row = defaults.devices[kind], problem = addressPatternProblem(row.lan);
      if (problem) devicesFound.push({ key: 'device:' + kind + ':lan', text: kindPlural[kind] + ' LAN IP: ' + problem });
      if (row.name && !/%number%/i.test(row.name)) devicesFound.push({ key: 'device:' + kind + ':name', text: kindPlural[kind] + ' name has no %number%, so every one gets the same name', warning: true });
    }
    const ip = addressPatternProblem(defaults.camera.ip);
    if (ip) camerasFound.push({ key: 'camera:ip', text: 'Camera IP: ' + ip });
    if (defaults.camera.name && !/%number%/i.test(defaults.camera.name)) camerasFound.push({ key: 'camera:name', text: 'Camera name has no %number%, so cameras get the same name', warning: true });
    // An empty name box looks like one with nothing to do, but it names cameras Camera 1, Camera 2 (Dec 4, 2026).
    if (!defaults.camera.name && cameraTypes.some(row => row.type)) camerasFound.push({ key: 'camera:name', text: 'Camera name is empty, so cameras are named Camera 1, Camera 2 and so on, and no model’s %type% is used', warning: true });
    cameraTypes.forEach((row, index) => { const problem = noCameraIp(row.ip) || usbCamera(row.model) ? '' : addressPatternProblem(row.ip); if (problem) camerasFound.push({ key: 'type:' + index + ':ip', text: (row.model || 'Row ' + (index + 1)) + ' camera IP: ' + problem }); });
    return { devices: devicesFound, cameras: camerasFound };
  }
  const problemFor = (list, key) => list.find(item => item.key === key && !item.warning)?.text ?? '';
  const problemLine = (list, role) => '<span class="hc-defaults-problem" data-hubble-strip-text data-role="' + role + '" aria-live="polite">' + list.map(item => '<span class="' + (item.warning ? 'hc-defaults-warning' : 'hc-error-text') + '">' + esc(item.text) + '</span>').join('') + '</span>';
  // A part's own line, as Configuration's parts have (partHead, ui-configuration.js): its name as the strip's title, a
  // sentence about it, what is wrong with its patterns, its tools, and its sheet's zoom at the end.
  const defaultsPartHead = (part, name, pieces) => '<div class="cv-part-head" data-hubble-strip="actions" data-part-head="defaults-' + part + '"><h2 class="cv-part-name" data-hubble-strip-title id="hc-defaults-' + part + '">' + name + '</h2>' + pieces + '</div>';
  const defaultsSheet = (table, label, columns, body) => '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid hc-defaults-table" data-hubble-sheet data-defaults-table="' + table + '" aria-label="' + label + '"><colgroup>' + columns.map(width => '<col style="width:' + width + 'px">').join('') + '</colgroup>' + body + '</table></div></div>';
  // The tab's toolbar is drawn once (initializeDefaultsTab): the wildcards, which go into the cell or box in use, and the
  // page's text size at its end, as on Configuration.
  function defaultsToolbarMarkup() {
    return '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Defaults tools">' +
      '<div data-hubble-group data-strip="start" data-role="defaults-wildcards"><span data-hubble-label>Insert</span>' + chip('%number%') + chip('%type%') + '</div>' +
      '<span data-hubble-strip-text data-role="defaults-note" data-hubble-tip="Saved and exported with the workspace. Changing a default leaves the devices and cameras you already have as they are; Rename cameras… puts the cameras you have on the Camera name pattern.">A name or address made here follows its device or camera to a new number. One you typed is never replaced.</span>' +
      '<span data-hubble-spacer></span><div data-hubble-group data-role="page-text-size">' + textSizeSlot() + '</div></div>';
  }
  function defaultsMarkup() {
    const problems = defaultsProblems();
    // Each table is a sheet Hubble draws (ui-defaults-grid.js): a cell holds its value as text, or the words for what an
    // empty one means in quieter text, and Hubble's editor opens over it to type in.
    const deviceRows = deviceKinds.map(kind => '<tr data-defaults-kind="' + kind + '">' + ['type', 'name', 'lan', 'mask'].map(column => defaultsCellMarkup('devices', kind, column)).join('') + '</tr>').join('');
    const typeRows = cameraTypes.map((row, index) => {
      const named = row.model || 'row ' + (index + 1), id = cameraTypeId(row);
      return '<tr data-defaults-type="' + index + '">' + ['model', 'type', 'ip', 'login', 'password'].map(column => defaultsCellMarkup('types', id, column)).join('') +
        '<td class="hc-defaults-remove"><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-camera-type:' + index + '" type="button" class="hc-row-remove-button" data-action="remove-camera-type" data-index="' + index + '" aria-label="Remove the row for ' + esc(named) + '" data-hubble-tip="Remove this row. Cameras already set up keep their names, addresses and logins.">' + icon('trash-2') + '</button></td></tr>';
    }).join('');
    const field = (label, control) => '<div data-hubble-group><span data-hubble-label>' + esc(label) + '</span>' + control + '</div>';
    return '<div class="hc-defaults cv-defaults-parts">' +
      '<section class="cv-defaults-part" data-defaults-part="devices" aria-labelledby="hc-defaults-devices">' +
      defaultsPartHead('devices', 'Devices', '<span data-hubble-strip-text>RCPs, RIOs and Gateways are numbered separately, so RCP 1 and RIO 1 can both exist.</span>' + problemLine(problems.devices, 'defaults-device-problems') + '<span data-hubble-spacer></span><div data-hubble-group data-strip="size">' + sheetZoomSlot('defaults-devices') + '</div>') +
      defaultsSheet('devices', 'Device defaults', defaultsColumnWidths.devices, '<thead><tr>' + defaultsHeadings('devices') + '</tr></thead><tbody>' + deviceRows + '</tbody>') + '</section>' +
      '<section class="cv-defaults-part" data-defaults-part="cameras" aria-labelledby="hc-defaults-cameras">' +
      defaultsPartHead('cameras', 'Cameras',
        '<div data-hubble-group data-strip="start"><button data-hubble-button="quiet" data-hubble-key="add-camera-type" type="button" data-action="add-camera-type" data-hubble-tip="A model’s row gives its cameras a type for %type%, an address pattern of their own and a login. A model without a row uses its own name for %type%. Usernames and passwords show as typed."' + (cameraTypes.length >= 128 ? ' disabled' : '') + '>' + icon('plus') + 'Add a camera model</button>' +
        '<button data-hubble-button="quiet" data-hubble-key="review-camera-renames" type="button" data-action="review-camera-renames" data-hubble-tip="Lists every camera whose name the Camera name pattern would change, each ticked, and renames the ticked ones.">Rename cameras to this pattern…</button></div>' +
        cameraRenamesDoneLine() + problemLine(problems.cameras, 'defaults-camera-problems') + '<span data-hubble-spacer></span><div data-hubble-group data-strip="size">' + sheetZoomSlot('defaults-camera-models') + '</div>') +
      // What every new camera gets, on a line of its own above the models that differ.
      '<div class="cv-defaults-fields" data-hubble-strip="actions" data-role="defaults-camera-fields">' +
      field('Camera name', defaultsInput('camera:name', defaults.camera.name, 'Camera name', { placeholder: 'Empty: Camera 1, 2, 3…', pattern: true, tip: 'What a new camera is called, such as %type% %number%. Empty names cameras Camera 1, Camera 2 and so on.' })) +
      field('Camera IP', defaultsInput('camera:ip', defaults.camera.ip, 'Camera IP', { placeholder: 'No default', pattern: true, problem: problemFor(problems.cameras, 'camera:ip'), tip: 'A new camera’s address, such as 10.20.100.1%number%. A model’s own Camera IP below is used instead; None there means its cameras have no address.' })) +
      field('Username', defaultsInput('camera:login', defaults.camera.login, 'Username', { mono: false, tip: 'Used when a model’s row has none. None in a model’s Username means its cameras have none.' })) +
      field('Priority', '<select data-hubble-field data-hubble-key="defaults:camera:priority" data-defaults-field="camera:priority" aria-label="Priority for a new camera" data-hubble-tip="Set on each camera Hubble adds, once it reports in. Change the cameras you have in Configuration’s Priority column.">' +
        [['post', 'Post · the post processor has priority'], ['camera', 'Camera · the camera has priority'], ['keep', 'Leave as the camera has it']].map(([value, label]) => '<option value="' + value + '"' + (defaults.camera.priority === value ? ' selected' : '') + '>' + label + '</option>').join('') + '</select>') +
      '<div data-hubble-group><label class="hc-defaults-check"><input type="checkbox" data-hubble-check data-defaults-field="camera:rioNumber"' + (defaults.camera.rioNumber ? ' checked' : '') + '>A camera added to a RIO takes the RIO’s number</label></div></div>' +
      defaultsSheet('types', 'Camera models', defaultsColumnWidths.types, '<thead><tr>' + defaultsHeadings('types', true) + '<th scope="col" data-hubble-column-heading="end"><span class="hc-visually-hidden">Remove</span></th></tr></thead><tbody>' +
        (typeRows || '<tr><td colspan="6" class="hc-muted hc-defaults-empty">No camera models yet. Add one to give it a type, an address or a login.</td></tr>') + '</tbody>') + '</section></div>';
  }
  function renderDefaults() {
    if (!defaultsPanel) return;
    // A list's button stands for the select under it.
    const focused = document.activeElement, source = focused;
    const key = defaultsWork.contains(focused) ? source?.dataset?.defaultsField || (focused.dataset.action ? 'action:' + focused.dataset.action : '') : '';
    const caret = key && focused.tagName === 'INPUT' && focused.setSelectionRange ? [focused.selectionStart, focused.selectionEnd] : null;
    // Only the work area is drawn again: the toolbar, with the text size Hubble drew in it, stays.
    defaultsWork.innerHTML = defaultsMarkup();
    icons();
    if (!key) return;
    const element = key.startsWith('action:') ? defaultsPanel.querySelector('[data-action="' + key.slice(7) + '"]') : defaultsPanel.querySelector('[data-defaults-field="' + CSS.escape(key) + '"]');
    const target = element?.tagName === 'SELECT' ? defaultsDropdown(element) : element;
    target?.focus?.({ preventScroll: true });
    if (caret) try { element.setSelectionRange(caret[0], caret[1]); } catch { /* Not a text box. */ }
  }
  const defaultsDropdown = select => select;
  // Only the problem lines and markings change while typing, so the box in use is never redrawn.
  function paintDefaultsProblems() {
    if (!defaultsPanel) return;
    const problems = defaultsProblems();
    for (const [list, role] of [[problems.devices, 'defaults-device-problems'], [problems.cameras, 'defaults-camera-problems']]) {
      const line = defaultsPanel.querySelector('[data-role="' + role + '"]');
      if (line) line.outerHTML = problemLine(list, role);
    }
    for (const input of defaultsPanel.querySelectorAll('[data-pattern]')) {
      const problem = problemFor([...problems.devices, ...problems.cameras], input.dataset.defaultsField);
      input.classList.toggle('hc-defaults-invalid', !!problem);
      setAttr(input, 'aria-invalid', problem ? 'true' : null); setTip(input, problem || input.dataset.defaultsTip || '');
    }
    paintDefaultsCells();
  }
  function commitDefaultsField(element) {
    const key = element.dataset.defaultsField;
    if (!key) return;
    const kept = commitDefaultsValue(key, element.type === 'checkbox' ? element.checked : element.value);
    // A box shows what was kept: the mask it had, or None for an address or login typed as nothing.
    if (kept !== undefined && element.type !== 'checkbox' && element.value !== String(kept)) element.value = kept;
  }
  // Takes one value of Defaults, by its key, from a box or a cell of the tables. Returns what is kept, or undefined
  // when nothing is.
  // A value a Defaults table would not take stays in its cell as typed, red, with why under it, until it is typed again
  // or the cell changes another way (defaults-grid getCell). No toast (the owner's rule, Dec 14, 2026).
  const defaultsRefused = new Map();
  function refuseDefaultsCell(key, raw, reason, over) { defaultsRefused.set(key, { text: String(raw ?? ''), reason, over: String(over ?? '') }); }
  function commitDefaultsValue(key, raw) {
    defaultsRefused.delete(key);
    const [scope, first, second] = key.split(':'), value = typeof raw === 'boolean' ? raw : defaultsText(raw).trim();
    let kept = value;
    if (scope === 'device') {
      const row = defaults.devices[first];
      if (!row || !(second in row)) return undefined;
      if (second === 'mask' && value !== '' && (!/^\d{1,2}$/.test(value) || Number(value) > 32)) { refuseDefaultsCell(key, raw, 'A mask is a number from 0 to 32, such as 16', row.mask); return row.mask; }
      if (row[second] === value) return value;
      row[second] = value;
      renderLans();
    } else if (scope === 'camera') {
      if (!(first in defaults.camera) || defaults.camera[first] === value) return value;
      defaults.camera[first] = value;
      // The model rows show the camera IP and username as what an empty cell of theirs means.
      if (first === 'ip' || first === 'login') paintDefaultsCells();
    } else if (scope === 'type') {
      const row = cameraTypes[Number(first)];
      if (!row || !(second in row)) return undefined;
      kept = (second === 'ip' || second === 'login') && noCameraIp(value) ? 'None' : value;
      if (row[second] === kept) return kept;
      row[second] = kept;
      // What was typed for another model doesn't stay behind cells that are now off.
      if (second === 'model' && usbCamera(kept)) row.ip = row.login = row.password = '';
      if (second === 'model') renderDefaults();
    } else return undefined;
    paintDefaultsProblems();
    remember();
    return kept;
  }
  // A wildcard goes in where the cursor is, in the cell or box in use: the cell being typed in (a device's Name or LAN
  // IP, a model's Camera IP), else the Camera name or Camera IP box with the keyboard in it, else the place of those used
  // last. With none used yet, Hubble's editor opens on the first device name (ui-defaults-grid.js). %type% only means
  // something in Camera name, so it always goes there.
  let lastPatternBox = null;
  function insertWildcard(button) {
    const token = button.dataset.insert;
    if (token !== '%type%' && insertCellPattern(token)) return;
    const focused = document.activeElement, inBox = focused?.matches?.('#hc-defaults input[data-pattern]') ? focused.dataset.defaultsField : null;
    const key = token === '%type%' ? 'camera:name' : inBox ?? lastPatternBox;
    if (!key) { insertDevicePattern(token); return; }
    const input = defaultsPanel.querySelector('[data-defaults-field="' + CSS.escape(key) + '"]');
    if (!input) return;
    const at = input === focused, start = at ? input.selectionStart ?? input.value.length : input.value.length, end = at ? input.selectionEnd ?? start : start;
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    input.focus({ preventScroll: true });
    input.setSelectionRange(start + token.length, start + token.length);
    commitDefaultsField(input);
  }
  function showDefaults() { root.querySelector('.hc-tabs [data-tab="defaults"]')?.click(); }
  function initializeDefaultsTab() {
    const nav = root.querySelector('.hc-tabs'), main = root.querySelector('.hc-main');
    if (!nav || !main || defaultsPanel) return;
    const tab = pageTab('defaults', 'Defaults', 'hc-defaults');
    nav.appendChild(tab);
    const panel = document.createElement('section');
    panel.id = 'hc-defaults'; panel.className = 'hc-panel cv-tab'; panel.setAttribute('data-hubble-region', ''); panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'hc-tab-defaults'); panel.hidden = true;
    main.insertBefore(panel, main.querySelector('.hc-global-foot'));
    defaultsPanel = panel;
    // The toolbar once, then the work area the parts are drawn in: a sheet work area, as Panel settings' is.
    panel.innerHTML = defaultsToolbarMarkup() + '<div class="cv-work cv-sheet-work" data-hubble-region data-role="defaults-work"></div>';
    defaultsWork = panel.querySelector('[data-role="defaults-work"]');
    // The same switching as the Firmware tab: the page's own tabs don't know this one.
    const setSelected = (element, value) => { if (element.getAttribute('aria-selected') !== value) element.setAttribute('aria-selected', value); };
    const show = on => {
      if (!on && panel.hidden) return;
      panel.hidden = !on;
      setSelected(tab, String(on));
      if (on) {
        nav.querySelectorAll('[data-tab]').forEach(element => { if (element !== tab) setSelected(element, 'false'); });
        root.querySelectorAll('.hc-panel').forEach(element => { if (element !== panel && !element.hidden) element.hidden = true; });
      }
    };
    tab.addEventListener('click', () => { show(true); mountTextSizeTools(); sizeDefaultsSheets(); });
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== tab) show(false); });
    new MutationObserver(() => { if (!panel.hidden && nav.querySelector('[data-tab]:not([data-tab="defaults"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    // A + button never takes the keyboard from the box it writes into: beside a box, from that box; under the device
    // table, from Hubble's editor, which would close and keep what was typed (ui-defaults-grid.js).
    panel.addEventListener('mousedown', event => {
      if (event.button === 0 && event.target.closest('[data-action="insert-wildcard"]')) event.preventDefault();
    });
    panel.addEventListener('change', event => { if (event.target.dataset?.defaultsField) commitDefaultsField(event.target); });
    // The pattern box used last is where + %number% writes once the keyboard has left it.
    panel.addEventListener('focusin', event => { if (event.target.matches?.('input[data-pattern]')) { lastPatternBox = event.target.dataset.defaultsField; lastDevicePatternCell = null; } });
    panel.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.tagName === 'INPUT' && event.target.dataset?.defaultsField) { event.preventDefault(); commitDefaultsField(event.target); } });
    panel.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button || button.disabled) return;
      if (button.dataset.action === 'insert-wildcard') insertWildcard(button);
      else if (button.dataset.action === 'add-camera-type') {
        if (cameraTypes.length >= 128) return;
        cameraTypes.push({ model: '', type: '', ip: '', login: '', password: '' });
        renderDefaults();
        remember();
      } else if (button.dataset.action === 'remove-camera-type') {
        cameraTypes.splice(Number(button.dataset.index), 1);
        renderDefaults();
        remember();
      } else if (button.dataset.action === 'review-camera-renames') reviewCameraRenames();
      else if (button.dataset.action === 'undo-camera-renames') undoCameraRenames();
    });
    renderDefaults();
  }
  // ----- Putting the cameras you have on the pattern -----
  // Asked for Dec 4, 2026: "there's no way to default them right? how do we do that". A pattern only names new
  // cameras, so Rename cameras to this pattern lists every camera whose name it would change, each ticked, and
  // renames the ticked ones as typed name edits: they wait under Not sent, or go at once in Auto send. A REMI
  // copy takes its name from the camera it copies, and a camera Hubble didn't set up is left alone until it is
  // moved in, so neither is listed. A camera with no Source yet is renamed on the page, with nothing to send.
  const renameCount = count => count + ' camera' + (count === 1 ? '' : 's');
  function cameraRenameCandidates() {
    const order = new Map(orderedDevices().map((d, index) => [d.id, index])), left = { remi: 0, outside: 0 }, list = [];
    for (const camera of cameras) {
      if (camera.leftBehind || camera.deleting) continue;
      if (importedCamera(camera)) { left.remi++; continue; }
      if (camera.foreign) { left.outside++; continue; }
      const number = Number(camera.number);
      if (!Number.isInteger(number) || number < 1 || number > highestNumber) continue;
      const from = String(camera.name ?? ''), to = cameraDefaultName(camera.model, number);
      if (to && to !== from) list.push({ camera, from, to, number, ticked: true });
    }
    const place = camera => order.get(camera.device) ?? order.size;
    list.sort((a, b) => place(a.camera) - place(b.camera) || a.number - b.number);
    return { list, left };
  }
  function cameraRenameWhere(camera) {
    if (device(camera.device)) return device(camera.device).name;
    const blank = camera.device === '' ? cameraBlankDevice(camera) : null;
    return blank ? blank.name + ' (planned)' : 'No controller yet';
  }
  function reviewCameraRenames() {
    const { list, left } = cameraRenameCandidates(), pattern = defaults.camera.name, auto = ui.sendMode === 'Auto send';
    cameraRenames = list;
    const lines = list.map((item, index) => '<label><input type="checkbox" data-hubble-check data-camera-rename="' + index + '" checked aria-label="' + esc('Rename ' + (item.from || 'camera ' + item.number) + ' on ' + cameraRenameWhere(item.camera) + ' to ' + item.to) + '">' +
      '<span class="hc-rename-where">' + esc(cameraRenameWhere(item.camera)) + ' · ' + item.number + '</span>' +
      '<span class="hc-diff hc-rename-names"><span class="hc-before">' + esc(item.from || 'No name') + '</span>' + icon('arrow-right') + '<span class="hc-after">' + esc(item.to) + '</span></span></label>').join('');
    const notes = [];
    if (!pattern) notes.push('<b>The Camera name box is empty</b>, so cameras are named Camera and their number, and no model’s %type% is used. To use it, close this, type a pattern such as ' + code('%type% %number%') + ' in Camera name and press Enter, then come back here.');
    if (list.length) notes.push(auto ? 'Send mode is <b>Auto send</b>, so the new names are sent to their controllers when you rename.' : 'The new names wait under <b>Not sent</b> until you press Send.');
    const away = list.filter(item => !device(item.camera.device)).length;
    if (away) notes.push((away === 1 ? 'A camera that isn’t on a controller yet is' : away + ' cameras that aren’t on a controller yet are') + ' renamed here, with nothing to send.');
    if (left.remi) notes.push((left.remi === 1 ? 'A REMI copy isn’t listed: it takes' : left.remi + ' REMI copies aren’t listed: each takes') + ' its name from the camera it copies.');
    if (left.outside) notes.push((left.outside === 1 ? 'A camera' : left.outside + ' cameras') + ' not set up by Hubble ' + (left.outside === 1 ? 'isn’t' : 'aren’t') + ' listed until moved in on Configuration.');
    const title = 'Rename cameras to ' + (pattern || 'Camera %number%') + '?';
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review hc-rename-review" aria-label="' + esc(title) + '"><div class="hc-modal-head"><div><h3>' + esc(title) + '</h3><p>' +
      (list.length ? renameCount(list.length) + ' would get a new name. Untick any to leave as ' + (list.length === 1 ? 'it is.' : 'they are.') : 'Every camera already has the name this pattern gives it.') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + (list.length ? '<label class="hc-rename-all"><input type="checkbox" data-hubble-check data-camera-rename-all checked>All ' + list.length + '</label><div class="hc-rename-list">' + lines + '</div>' : '') +
      notes.map(note => '<p class="hc-takeover-note">' + note + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">' + (list.length ? 'Cancel' : 'Close') + '</button>' + (list.length ? '<button class="hc-primary" data-hubble-button="main" data-action="confirm-camera-renames">Rename ' + renameCount(list.length) + '</button>' : '') + '</div></section>';
    openPageDialog();
    icons();
    (modalLayer.querySelector('[data-action="confirm-camera-renames"]') ?? modalLayer.querySelector('.hc-modal-foot [data-action="close-modal"]'))?.focus();
  }
  function syncCameraRenameTicks() {
    const layer = modalLayer, ticked = cameraRenames.filter(item => item.ticked).length, all = layer.querySelector('[data-camera-rename-all]');
    if (all) { all.checked = ticked === cameraRenames.length; all.indeterminate = ticked > 0 && ticked < cameraRenames.length; }
    const button = layer.querySelector('[data-action="confirm-camera-renames"]');
    if (button) { button.disabled = !ticked; button.textContent = 'Rename ' + renameCount(ticked); }
  }
  root.addEventListener('change', event => {
    const box = event.target;
    if (!box?.closest?.('.hc-rename-review')) return;
    if (box.hasAttribute('data-camera-rename-all')) {
      for (const item of cameraRenames) item.ticked = box.checked;
      for (const input of modalLayer.querySelectorAll('[data-camera-rename]')) input.checked = box.checked;
    } else if (box.dataset.cameraRename !== undefined) {
      const item = cameraRenames[Number(box.dataset.cameraRename)];
      if (item) item.ticked = box.checked;
    }
    syncCameraRenameTicks();
  });
  function confirmCameraRenames() {
    // A camera renamed or deleted while the review was open keeps what it has now.
    const chosen = cameraRenames.filter(item => item.ticked && cameras.includes(item.camera) && !item.camera.deleting && String(item.camera.name ?? '') === item.from);
    cameraRenames = [];
    closePageDialog();
    if (!chosen.length) return;
    const auto = ui.sendMode === 'Auto send';
    const entries = chosen.map(({ camera, from, to }) => ({ camera, from, to, wasPending: camera.dirty.has('name'), result: camera.result }));
    // The same path as names typed into the sheet: staged, kept for the sheet's undo, and sent in Auto send.
    applyCameraGridEdits(entries.map(({ camera, to }) => ({ rowId: camera.id, columnId: 'name', value: to })), new Map(entries.map(({ camera }) => [camera.id, camera])));
    const renamed = entries.filter(entry => entry.camera.name === entry.to);
    cameraRenamesDone = renamed.length ? { entries: renamed, auto } : null;
    renderDefaults();
    defaultsPanel?.querySelector('[data-action="undo-camera-renames"]')?.focus({ preventScroll: true });
    toast(renameCount(renamed.length) + ' renamed' + (auto ? ' · sending' : ' · waiting under Not sent'));
  }
  function cameraRenamesDoneLine() {
    const done = cameraRenamesDone;
    if (!done) return '';
    return '<div data-hubble-group data-role="camera-renames-done" role="status"><span data-hubble-strip-text>' + esc(renameCount(done.entries.length) + ' renamed. ' + (done.auto ? 'Auto send sends the new names, and any it can’t send wait under Not sent.' : 'The new names wait under Not sent.')) +
      '</span><button data-hubble-button="quiet" data-hubble-key="undo-camera-renames" type="button" data-action="undo-camera-renames">Undo</button></div>';
  }
  function undoCameraRenames() {
    const done = cameraRenamesDone;
    cameraRenamesDone = null;
    if (!done) return;
    const changed = [], busy = [], unsent = [], sent = [];
    for (const entry of done.entries) {
      const { camera } = entry;
      if (!cameras.includes(camera) || camera.deleting || String(camera.name ?? '') !== entry.to) changed.push(entry);
      else if (camera.jobs) busy.push(entry);
      else (camera.dirty.has('name') ? unsent : sent).push(entry);
    }
    // A new name not sent yet is taken back, so nothing of it is left under Not sent.
    for (const { camera, from, wasPending, result } of unsent) {
      camera.name = from;
      if (!wasPending) { camera.dirty.delete('name'); if (camera.sentValues) delete camera.sentValues.name; stopWaiting(camera, ['name']); }
      camera.pending = !!camera.isNew || camera.dirty.size > 0;
      camera.result = camera.pending ? 'Pending' : result;
      camera.revision++;
    }
    if (unsent.length) { renderCameras(); remember(); }
    // A name its controller has already taken goes back the way it went: as a name edit, sent at once in Auto send.
    if (sent.length) applyCameraGridEdits(sent.map(({ camera, from }) => ({ rowId: camera.id, columnId: 'name', value: from })), new Map(sent.map(({ camera }) => [camera.id, camera])));
    renderDefaults();
    const back = unsent.length + sent.length, notes = [];
    if (changed.length) notes.push(renameCount(changed.length) + ' changed since, so ' + (changed.length === 1 ? 'it keeps its' : 'they keep their') + ' name');
    if (busy.length) notes.push(renameCount(busy.length) + ' still sending, so ' + (busy.length === 1 ? 'it keeps its' : 'they keep their') + ' new name');
    (back ? toast : failureToast)([back ? renameCount(back) + ' back to ' + (back === 1 ? 'its old name' : 'their old names') : 'No camera was renamed back', ...notes].join(' · '));
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="confirm-camera-renames"]');
    if (button && !button.disabled) confirmCameraRenames();
  });

  root.addEventListener('click', event => { if (event.target.closest?.('[data-action="open-defaults"]')) showDefaults(); });
  // The tab goes after Firmware.
  const initializeFirmwareBeforeDefaults = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeDefaults(); initializeDefaultsTab(); };
