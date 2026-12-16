  // ── The Cameras sheet: where each camera is, its LAN IP and its REMI circles ──
  // What a cell says is worked out from the plan (page/rows.ts). What is typed, picked, pasted or filled in one is an edit.
  const MASTER_SOURCE = 'master-rcp';
  const configurationParts = { cameras: true, devices: true };
  let devicesPartHeight = null, remiByController = false, unassignedOnly = false;
  const tabStrip = (label, start, end = '') => '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="' + label + '"><div data-hubble-group data-strip="start">' + start + '</div><div data-hubble-group data-strip="commands"></div><span data-hubble-spacer></span><div data-hubble-group data-strip="view">' + end + '</div></div>';
  (function createCameraTabs() {
    const configTab = root.querySelector('#hc-tab-cameras');
    configTab.dataset.tab = 'setup'; configTab.setAttribute('aria-controls', 'hc-setup');
    const panel = document.createElement('section');
    Object.assign(panel, { id: 'hc-setup', className: 'hc-panel cv-tab', hidden: true });
    panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'hc-tab-cameras');
    panel.innerHTML = tabStrip('Configuration tools', cameraCountControl(cameraSetupSheet)) + '<div class="hc-assignment-body cv-work cv-sheet-work" data-pending-host="setup"><div class="hc-controller-list cv-sheet-fill"><section class="hc-controller cv-sheet-fill" data-role="setup-group"><div class="cv-sheet-fill" data-role="setup-sheet"></div></section></div></div>';
    const cameraPanel = root.querySelector('#hc-cameras');
    cameraPanel.before(panel); cameraPanel.setAttribute('aria-labelledby', 'hc-tab-cameras');
    $('cameras-strip').outerHTML = tabStrip('Cameras by controller tools', '<button type="button" data-hubble-button="quiet" data-hubble-key="toggle-all-controllers" data-action="toggle-all-controllers" aria-label="Expand all device spreadsheets">' + icon('chevrons-up-down') + '<span data-role="expand-all-label">Expand all</span></button>');
  })();
  function remiColumnReceivers() { return remiReceivers(show).map(row => ({ id: row.id, name: showName(show, row), here: !!row.serial })); }
  function assignmentRows() { return cameras; }
  const matrixRows = () => cameras;
  function sheetCameras(id) {
    if (id === cameraSetupSheet) { const none = unassignedOnly ? new Set(needsController(show).map(row => row.id)) : null; return none?.size ? cameras.filter(row => none.has(row.id)) : cameras; }
    return id === allCamerasSheet ? [] : cameras.filter(row => row.device === id);
  }
  const removalStaged = () => false;
  function routeChanged(row, field) { return !!row.marks?.has(field); }
  /** The port a row shows: the one typed, or the one its controller has or will load with the model. */
  const cameraPort = row => portText({ settings: { model: row.model, port: row.port }, confirmed: planCamera(row.id)?.confirmed ?? null }).text;
  /** A controller's own web page, from beside its name. It never takes the keyboard, so the cell keeps it. */
  function controllerOpener(row) {
    const address = row?.serial ? openableAddress(hubbleAddress(row)) : '';
    return address ? '<button type="button" class="hc-controller-open" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="open-controller:' + esc(row.id) + '" tabindex="-1" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + spokenName(show, row) + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + spokenName(show, row) + '’s page in Safari') + '">' + icon('external-link') + '</button>' : '';
  }
  /** The LAN IP's own web page, from beside it, once its controller has it. It never takes the keyboard, so the cell keeps it. */
  function lanOpener(row, text) {
    const host = row ? hostOf(show, row) : null, address = host?.serial && host.confirmed?.lans.some(lan => ipOf(lan.address) === text) ? openableAddress(text) : '';
    return address ? '<button type="button" class="hc-controller-open" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="open-lan-ip:' + esc(row.id) + '" tabindex="-1" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + spokenName(show, host) + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '">' + icon('external-link') + '</button>' : '';
  }
  /** Whether a controller of the sheet answers: the dot Hubble's lists draw, beside its name. Nothing for one not assigned yet. */
  function controllerDot(row) {
    if (!row?.serial) return '';
    const status = statusOf(device(row.id)?.online);
    return '<span class="cv-cell-dot" data-cv-dot="' + esc(row.id) + '" data-tone="' + status.tone + '" role="img" aria-label="' + status.text + '" data-hubble-tip="' + status.text + '"></span>';
  }
  /** The dots in the REMI lane's headings, which aren't drawn again when a controller comes or goes. */
  function paintControllerDots() {
    for (const dot of root.querySelectorAll('th [data-cv-dot]')) { const status = statusOf(device(dot.dataset.cvDot)?.online); if (dot.dataset.tone !== status.tone) { dot.dataset.tone = status.tone; dot.setAttribute('aria-label', status.text); dot.dataset.hubbleTip = status.text; } }
  }
  /** Online, Offline or Not checked, for a controller in a list to pick from. */
  const onlineText = id => connectionText(device(id)?.online);
  /** Whether a controller answers, as Hubble's lists and menus draw it: a green dot, or a red one with its word. */
  const statusOf = online => online == null ? { tone: 'off', text: 'Not checked' } : online ? { tone: 'healthy', text: 'Online' } : { tone: 'failure', text: 'Offline' };
  function cellWords(row, field) {
    const camera = planCamera(row.id);
    if (!camera) return { text: '' };
    if (field === 'sourceType') return { text: typeLabels[camera.type] || 'Not set', none: !camera.type };
    return field === 'source' ? controllerText(show, camera) : lanText(show, camera);
  }
  function assignmentCell(row, field) {
    const camera = planCamera(row.id);
    if (!camera) return '';
    if (field === 'remiMaster' || field.startsWith('remi:')) {
      const cell = remiCell(show, camera, field === 'remiMaster' ? 'master' : field.slice(5)), tip = cell.tip ? ' data-hubble-tip="' + esc(cell.tip) + '"' : '';
      return cell.source ? '<span class="hc-route-text hc-route-none"' + tip + '>Source</span>' : '<span data-hubble-boolean data-field="' + esc(field) + '" data-row="' + esc(row.id) + '"' + tip + '></span>';
    }
    const words = cellWords(row, field), tip = words.tip ? ' data-hubble-tip="' + esc(words.tip) + '"' : '', note = words.note ? ' <small class="hc-cell-note">' + esc(words.note) + '</small>' : '';
    if (field === 'lan') return '<span class="cv-cell-value hc-mono' + (words.locked || words.planned ? ' hc-route-none' : '') + '" data-row="' + esc(row.id) + '" data-field="lan"' + (words.locked ? ' data-cv-off' : '') + tip + '>' + sheetText(words.text) + note + '</span>' + (words.invalid || words.planned ? '' : lanOpener(camera, words.text));
    return '<span class="cv-cell-value hc-choice-cell' + (words.none ? ' hc-route-none' : '') + (words.ask ? ' hc-choice-ask' : '') + '" data-row="' + esc(row.id) + '" data-field="' + field + '" data-camera-choice' + tip + '>' + (words.ask ? '<button type="button" tabindex="-1" data-hubble-own="What an empty Controller cell asks for, in the height of its row" data-action="camera-controller" data-camera-id="' + esc(row.id) + '">' + icon('plus') + esc(words.text) + '</button>' : (field === 'source' ? controllerDot(hostOf(show, camera)) : '') + esc(words.text)) + note + '</span>' + (field === 'source' ? controllerOpener(hostOf(show, camera)) : '');
  }
  const typeChoices = [{ value: 'RIO', label: 'RIO' }, { value: 'RCP', label: 'RCP' }, { value: 'Master', label: 'Master' }, { value: 'None', label: 'Not set' }];
  const foundControllers = () => results.filter(row => /^CY-(RIO|RCP|GATEWAY|GWY)-/i.test(row.serial ?? '') && !show.controllers.some(item => item.serial.toUpperCase() === String(row.serial).toUpperCase()));
  function assignmentSheetCell(row, field) {
    const camera = planCamera(row.id);
    if (!camera) return null;
    if (field === 'remiMaster' || field.startsWith('remi:')) { const cell = remiCell(show, camera, field === 'remiMaster' ? 'master' : field.slice(5)); return cell.source ? { value: 'Source', readOnly: true } : { kind: 'boolean', value: cell.on ? 'TRUE' : 'FALSE' }; }
    if (field === 'sourceType') return { value: camera.type || 'None', choices: typeChoices };
    const words = cellWords(row, field);
    if (field === 'lan') return words.locked ? { value: words.text, readOnly: true } : { value: words.text, ...(words.invalid ? { invalid: words.invalid } : words.text && offCameraNetwork(words.text) ? { attention: offCameraNetwork(words.text) } : {}) };
    return { value: words.ask ? '' : words.text, ...cellProblem(row, 'source'), choices: planControllerChoices(show, camera).map(({ controller, ...choice }) => controller ? { ...choice, status: statusOf(device(controller)?.online) } : choice) };
  }
  const assignmentSortValue = (row, field) => { const words = field === 'remiMaster' || field.startsWith('remi:') ? { text: '' } : cellWords(row, field); return words.ask ? '' : words.text; };

  /** What a pasted or typed word means in the Controller cell: one of its choices, a serial's numbers, or a whole serial. */
  function controllerTyped(camera, value) {
    const text = value.trim(), choices = planControllerChoices(show, camera, foundControllers()), lower = text.toLowerCase();
    if (!text || lower === 'none') return 'remove';
    if (choices.some(row => row.value === text)) return text;
    const bare = lower.replace(/^cy-/, '').replace(/^(rio|rcp|gateway)[ -]/, ''), named = show.controllers.find(row => [row.serial, spokenName(show, row), showName(show, row)].some(word => word && word.toLowerCase() === lower) || row.serial && row.serial.toLowerCase().endsWith('-' + bare));
    if (named) return 'assign:' + named.id;
    const found = foundControllers().find(row => String(row.serial).toLowerCase().endsWith('-' + bare));
    if (found) return 'found:' + found.id;
    return /^\d{1,3}[-.]\d{1,3}$/.test(bare) || ipv4(text) ? 'look:' + text : null;
  }
  function assignmentEdit(plan, camera, field, value) {
    const text = String(value ?? '').trim();
    if (field === 'remiMaster' || field.startsWith('remi:')) {
      const on = /^(true|1|yes|on)$/i.test(text);
      if (remiCell(plan, camera, field === 'remiMaster' ? 'master' : field.slice(5)).source) return plan;
      return setCopy(plan, camera.id, field === 'remiMaster' ? 'master' : field.slice(5), on);
    }
    if (field === 'sourceType') {
      const type = { rio: 'RIO', rcp: 'RCP', master: 'Master', 'master rcp': 'Master', '': '', none: '', 'not set': '' }[text.toLowerCase()];
      if (type === undefined) throw new EditRefused('Choose RIO, RCP, Master or Not set');
      return setType(plan, camera.id, type);
    }
    if (field === 'lan') {
      const address = text.split('/')[0];
      if (address && !ipv4(address)) throw new EditRefused('Enter an address such as 10.20.101.101');
      const holder = address && addressHolder(plan, address, { camera: camera.id, controller: hostOf(plan, camera)?.id });
      if (holder) throw new EditRefused(address + ' is already assigned to ' + holder);
      return setCameraLan(plan, camera.id, address && (text.includes('/') ? text : address));
    }
    const choice = controllerTyped(camera, text);
    if (choice === null) throw new EditRefused('“' + text + '” isn’t a controller. Pick one from the list, or type a serial such as 32-19');
    const [kind, id] = [choice.slice(0, choice.indexOf(':') < 0 ? undefined : choice.indexOf(':')), choice.slice(choice.indexOf(':') + 1)];
    if (kind === 'remove') return hostOf(plan, camera) || camera.shareWith ? unassignCamera(plan, camera.id) : plan;
    if (kind === 'assign') return assignCamera(plan, camera.id, id);
    if (kind === 'swap') return swapControllers(plan, hostOf(plan, camera).id, id);
    if (kind === 'share') return shareController(plan, camera.id, id);
    return plan;
  }
  /** A change of type, controller, LAN IP or REMI in words, for History and for the message that has its Undo. */
  function routeWords(field, ids, next) {
    if (ids.length !== 1) { const word = historyWords(ids, { sourceType: 'Type of', source: 'Controller of', lan: 'LAN IP of' }[field] ?? 'REMI of').replace(/^(.*) of (\d+ cameras)$/, '$2: $1 changed'); return { history: word, toast: field === 'sourceType' || field === 'source' ? word : '' }; }
    const was = planCamera(ids[0]), now = next.cameras.find(row => row.id === ids[0]), name = 'Camera ' + now.number, host = hostOf(next, now), before = hostOf(show, was), say = row => row.kind === 'RIO' ? spokenName(next, row) : row.id === next.master.id ? 'Master' : showName(next, row);
    if (field === 'sourceType') {
      const type = now.type || 'not set', active = now.confirmed && !host && planController(now.confirmed.controller);
      return { history: name + ' type set to ' + type, toast: name + (now.type === 'Master' ? ' assigned to Master.' : now.type ? ' type set to ' + type + '.' + (active ? ' Remains active on ' + say(active) + ' until ' + (now.type === 'RIO' ? 'a RIO' : 'an RCP') + ' is assigned.' : now.type === 'RCP' && !host ? ' Select an RCP.' : '') : ' type cleared.') };
    }
    if (field === 'source') {
      const others = host?.kind === 'RIO' ? camerasOn(next, host.id).filter(row => row.id !== now.id) : [], text = host ? name + ' assigned to ' + say(host) + (others.length ? ', shared with ' + camerasWord(others) : '') : now.shareWith ? name + ' will share the RIO assigned to camera ' + next.cameras.find(row => row.id === now.shareWith)?.number : before ? say(before) + ' removed from camera ' + now.number : name + ' has no controller';
      return { history: text, toast: text + '.' };
    }
    if (field === 'lan') return { history: name + ': RIO LAN IP set to ' + (lanText(next, now).text || 'Defaults') };
    const to = field === 'remiMaster' ? 'the Master' : controllerName(field.slice(5)), on = remiCell(next, now, field === 'remiMaster' ? 'master' : field.slice(5)).on;
    return { history: name + (on ? ' added to ' : ' removed from ') + to };
  }
  function editCameraRoutes(edits) {
    // The Controller cell can ask for a controller that isn't in Devices yet, which takes a moment.
    const asking = edits.length === 1 && edits[0].columnId === 'source' ? controllerTyped(planCamera(edits[0].rowId) ?? { type: '' }, String(edits[0].value ?? '')) : '';
    if (asking === 'add') { renderCameras(); openCameraController(edits[0].rowId); return; }
    if (asking?.startsWith('swap:')) { const own = hostOf(show, planCamera(edits[0].rowId)); renderCameras(); if (own) void askSwap(own.id, asking.slice(5)); return; }
    if (asking?.startsWith('take:')) { renderCameras(); void askTake(edits[0].rowId, asking.slice(5)); return; }
    if (asking?.startsWith('settings:')) { renderCameras(); openControllerPanel(asking.slice(9)); return; }
    if (asking?.startsWith('found:')) { const found = results.find(row => row.id === asking.slice(6)); if (found) void addFoundController(found, { camera: edits[0].rowId }); return; }
    if (asking?.startsWith('look:')) { void lookUpController(asking.slice(5), edits[0].rowId); return; }
    const order = { sourceType: 0, source: 1, lan: 2, remiMaster: 3 };
    let next = show; const touched = new Set();
    for (const { rowId, columnId, value } of [...edits].sort((a, b) => (order[a.columnId] ?? 4) - (order[b.columnId] ?? 4))) {
      const camera = next.cameras.find(row => row.id === rowId);
      if (!camera) continue;
      try { next = assignmentEdit(next, camera, columnId, value); touched.add(rowId); }
      catch (error) { if (!(error instanceof EditRefused)) throw error; refuseCameraCell(rowId, columnId, value, error.message); }
    }
    const field = edits[0]?.columnId, ids = [...touched];
    if (!samePlans(next, show)) { const words = routeWords(field, ids, next); editPlan(words.history, () => next); if (words.toast) toastWithUndo(words.toast); }
    else { renderCameras(); }
  }

  // ── A camera's state: what its controller says of the camera itself ──
  function cameraStateCell(row) {
    const camera = planCamera(row.id), host = camera && hostOf(show, camera), recording = cameraControlState.cameras?.[row.id]?.recording === 'recording';
    const [text, tone] = recording ? ['Recording', 'failure'] : !host?.serial || !camera.confirmed ? ['–', 'off'] : device(host.id)?.online === false ? ['Unknown', 'off'] : row.online ? ['Online', 'healthy'] : row.online === false ? ['Offline', 'off'] : ['Not checked', 'off'];
    return '<span class="hc-status" data-hubble-status data-tone="' + tone + '">' + text + '</span>';
  }

  // ── Deleting a camera, and its right-click menu ──
  function stageRemoval(rows, on) { if (on) { const ids = new Set(rows.map(row => row.id)); cameras = cameras.filter(row => !ids.has(row.id)); renderCameras(); remember(); } }
  async function deleteCameraRows(rows) {
    if (!rows.length) return;
    const one = rows.length === 1 ? planCamera(rows[0].id) : null, name = one ? 'camera ' + one.number : countOf(rows.length, 'camera');
    const there = rows.map(row => planCamera(row.id)).filter(camera => camera?.confirmed), hosts = [...new Set(there.map(camera => camera.confirmed.controller))].map(planController).filter(Boolean), off = hosts.filter(host => device(host.id)?.online === false);
    const spare = hosts.filter(host => host.kind === 'RIO' && camerasOn(show, host.id).every(camera => rows.some(row => row.id === camera.id)));
    const it = rows.length === 1 ? 'It' : 'They', words = [!there.length ? it + (rows.length === 1 ? ' is' : ' are') + ' not configured on any controller.' : off.length ? it + (rows.length === 1 ? ' is' : ' are') + ' removed from the sheet now. ' + listWords(off.map(host => spokenName(show, host))) + (off.length === 1 ? ' is offline and will be updated when it is online.' : ' are offline and will be updated when they are online.') : it + ' will be deleted from ' + listWords(hosts.map(host => spokenName(show, host))) + ' and the RCPs on Send all.', spare.length ? listWords(spare.map(host => spokenName(show, host))) + (spare.length === 1 ? ' becomes a spare.' : ' become spares.') : ''];
    if (!await askFirst({ title: 'Delete ' + name + '?', message: words.filter(Boolean).join(' '), confirmLabel: 'Delete ' + name, danger: true })) return;
    editPlan(historyWords(rows.map(row => row.id), 'Deleted'), plan => rows.reduce((next, row) => deletePlanCamera(next, row.id), plan), { undo: true });
  }
  /** The bin at the end of a camera's name, which shows as the pointer is over the row. */
  function rowBin(row) { return '<button type="button" class="cv-row-bin" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-camera-row:' + esc(row.id) + '" tabindex="-1" data-action="delete-camera-row" data-clear-row="' + esc(row.id) + '" aria-label="Delete camera ' + esc(row.number) + '"' + (row.jobs ? ' disabled' : '') + '>' + icon('trash-2') + '</button>'; }
  function removeCell(row, column) {
    const number = esc(row.number), id = esc(row.id);
    return '<td class="hc-camera-frozen hc-row-remove"' + frozenMark(column) + '><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-camera-row:' + id + '" type="button" class="hc-row-remove-button" data-action="delete-camera-row" data-clear-row="' + id + '" aria-label="Delete camera ' + number + '" data-hubble-tip="Delete camera ' + number + '"' + (row.jobs ? ' disabled' : '') + '>' + icon('trash-2') + '</button></td>';
  }
  function cameraMenuItems(row) {
    const camera = planCamera(row.id), host = camera && hostOf(show, camera), items = [];
    if (cameraNotSent(show, camera)) items.push({ id: 'send-camera', label: 'Send camera ' + row.number, run: () => void startSend({ cameras: [row.id] }) });
    if (host?.serial) items.push({ id: 'open-page', label: 'Open ' + spokenName(show, host) + '’s web page', run: () => openDevicePage(hubbleAddress(host)) }, { id: 'remove-controller', label: 'Remove from ' + (host.kind === 'RIO' ? spokenName(show, host) : showName(show, host)), run: () => editPlan('Removed camera ' + row.number + ' from ' + spokenName(show, host), plan => unassignCamera(plan, row.id), { undo: true }) });
    if (host?.kind === 'RIO') items.push({ id: 'clear-controller', label: 'Clear ' + spokenName(show, host) + '…', run: () => void askClearController(host.id) });
    items.push({ id: 'refresh-camera', label: 'Refresh camera', disabled: !row.elementKey || !!row.jobs || cameraEnabledSent.has(row.id) || !!cameraEnabledJob(row), run: () => runCameraEnabled(row, 'refresh') });
    items.push({ id: 'delete-camera', label: 'Delete camera', icon: 'delete', danger: true, disabled: !!row.jobs, run: () => void deleteCameraRows([row]) });
    return items;
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="delete-camera-row"]'), row = button && !button.disabled && cameras.find(item => item.id === button.dataset.clearRow);
    if (row) void deleteCameraRows([row]);
  });

  // ── Drawing the sheet ──
  function drawVirtualSheet(sheetId) {
    const host = $('setup-sheet'), left = host.querySelector('.hc-scroll')?.scrollLeft || 0, rows = sheetCameras(sheetId), tools = host.closest('.hc-panel').querySelector('[data-strip="view"]');
    if (!tools.querySelector('[data-camera-selection]')) tools.insertAdjacentHTML('afterbegin', cameraSelectionStrip(sheetId));
    const empty = planLoaded && !cameras.length;
    if (empty) { host.innerHTML = '<div class="cv-empty"><b>No cameras yet</b><span>Add the cameras for this production. Numbers, names and IPs are filled in from Defaults.</span><div><button type="button" data-hubble-button="other" data-hubble-key="add-first" data-action="add-first">' + icon('plus') + 'Add cameras…</button><button type="button" data-hubble-button="quiet" data-hubble-key="discover-empty" data-action="add-controller">Discover controllers</button></div></div>'; return; }
    const kept = host.querySelector(':scope > .hc-sheet > .hc-scroll > table[data-camera-device="' + sheetId + '"]');
    if (kept) kept.innerHTML = cameraGrid(rows, sheetId);
    else host.innerHTML = '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" role="grid" data-hubble-sheet data-camera-device="' + sheetId + '" aria-label="Cameras">' + cameraGrid(rows, sheetId) + '</table></div></div>';
    const scroll = host.querySelector('.hc-scroll');
    if (scroll && scroll.scrollLeft !== left) scroll.scrollLeft = left;
  }
  const renderControllerSheets = renderCameras;
  renderCameras = function() {
    const current = virtualSheet(tab);
    if (!current) { $('setup-sheet').innerHTML = ''; delete $('setup-group').dataset.controller; renderControllerSheets(); return; }
    $('setup-group').dataset.controller = current;
    const focus = cameraSheetFocus();
    if (remiByController) renderControllerSheets(); else $('controllers').innerHTML = '';
    drawVirtualSheet(current);
    paintSync(); syncSummary(); icons(); refreshCameraSheets(focus); paintSending();
  };
  const showTab = setTab;
  setTab = function(next, save = true) {
    const crossing = virtualSheet(tab) !== virtualSheet(next);
    showTab(next, false);
    if (next === 'cameras') setAttr(root.querySelector('#hc-tab-cameras'), 'aria-selected', 'true');
    if (crossing) renderCameras();
    paintPendingSends(); paintSidePanel();
    if (save) remember();
  };
  const ignoredControllers = new Set(), notOursControllers = new Set();
  const saveRemiView = () => ({ byController: remiByController, parts: { ...configurationParts }, ...(devicesPartHeight === null ? {} : { devicesHeight: devicesPartHeight }), devices: saveDeviceSheet(), ignored: [...ignoredControllers].slice(0, 256), notOurs: [...notOursControllers].slice(0, 256) });
  function restoreRemiView(data) {
    const view = data.remiView;
    restoreDeviceSheet(view?.devices); remiByController = view?.byController === true;
    for (const part of Object.keys(configurationParts)) configurationParts[part] = view?.parts?.[part] !== false;
    devicesPartHeight = typeof view?.devicesHeight === 'number' && Number.isFinite(view.devicesHeight) && view.devicesHeight > 0 ? Math.round(view.devicesHeight) : null;
    for (const [kept, saved] of [[ignoredControllers, view?.ignored], [notOursControllers, view?.notOurs]]) { kept.clear(); for (const serial of Array.isArray(saved) ? saved : []) if (typeof serial === 'string' && serial && serial.length <= 160) kept.add(serial); }
    if (data.tab !== 'cameras' && data.tab !== 'setup' && ['devices', 'assignment', 'discovery'].includes(data.tab)) data.tab = 'setup';
  }
  const saveRemiDrafts = () => [], restoreRemiDrafts = () => {};
  const syncBeforeCells = syncSummary;
  syncSummary = function() { syncBeforeCells(); setTabCount(root.querySelector('#hc-tab-cameras'), cameras.length); schedulePendingSends(); };

  // ── The REMI lane's headings: the Master, each RCP, and + RCP ──
  function remiHeading(column) {
    if (column.id === 'remiMaster') return '<span class="cv-remi-name">' + controllerDot(planController(show.master.id)) + 'Master</span>';
    const row = planController(column.id.slice(5)), tip = row?.serial ? spokenName(show, row) + ' · ' + shortSerial(row.serial) : column.label + ': controller not assigned';
    return '<button type="button" class="hc-remi-heading' + (row?.serial ? '' : ' hc-needs') + '" data-hubble-own="A column’s heading that opens a menu" data-hubble-key="remi-heading:' + esc(column.id) + '" data-action="remi-heading" data-column-id="' + esc(column.id) + '" aria-haspopup="menu" data-hubble-tip="' + esc(tip) + '">' + controllerDot(row) + esc(column.label) + '</button>';
  }
  /** The show's Master, in the REMI lane's header. */
  function masterPicker() {
    const row = planController(show.master.id);
    return '<button type="button" class="cv-master-pick" data-hubble-own="A list in a lane’s header, at the height of the header’s other pieces" data-hubble-key="master" data-action="pick-master" aria-haspopup="menu"><span>' + (row ? 'Master: ' + esc(showName(show, row)) : 'Select Master') + '</span><i aria-hidden="true"></i></button>';
  }
  function openMasterMenu(button) {
    const items = show.controllers.filter(row => row.kind !== 'RIO' && !row.spare).sort((a, b) => Number(b.id === show.master.id) - Number(a.id === show.master.id) || showName(show, a).localeCompare(showName(show, b), undefined, { numeric: true })).map(row => ({ id: 'master:' + row.id, label: showName(show, row), group: 'master', ...(row.serial ? { status: statusOf(device(row.id)?.online) } : {}), note: !row.serial ? 'not assigned' : row.id === show.master.id ? 'current' : shortSerial(row.serial), run: () => void askMaster(row.id) }));
    if (show.master.id) items.push({ id: 'none', label: 'No Master', group: 'more', run: () => void askMaster('') });
    else if (!items.length) items.push({ id: 'find', label: 'Add a controller…', group: 'more', run: () => openAddController() });
    popMenu(button, 'Master', items, { master: 'Master' });
  }
  function openRemiMenu(button) {
    const row = planController(button.dataset.columnId.slice(5)), name = row && showName(show, row), items = [];
    if (!row) return;
    if (!row.serial) {
      for (const found of foundControllers().filter(item => /^CY-RCP-/i.test(item.serial))) items.push({ id: 'found:' + found.id, label: 'Assign RCP ' + shortSerial(found.serial), note: 'found', group: 'assign', run: () => void openAssign({ found }, 'r:' + row.id) });
      items.push({ id: 'assign', label: 'Assign a controller…', group: 'assign', run: () => openAddController('', row.id) });
    }
    const copies = (on, label) => editPlan(label, plan => plan.cameras.reduce((next, camera) => remiCell(next, camera, row.id).source || on && remiCell(next, camera, row.id).locked ? next : setCopy(next, camera.id, row.id, on), plan), { undo: true });
    items.push({ id: 'all', label: 'Add all cameras to ' + name, group: 'cameras', run: () => copies(true, 'All cameras added to ' + name) }, { id: 'no-cameras', label: 'Remove all cameras from ' + name, group: 'cameras', run: () => copies(false, 'All cameras removed from ' + name) });
    if (row.serial) items.push({ id: 'settings', label: 'Settings for ' + name + '…', group: 'row', run: () => openControllerPanel(row.id) });
    else items.push({ id: 'remove', label: 'Remove ' + name, danger: true, group: 'row', run: () => void askRemoveController(row.id) });
    popMenu(button, name, items);
  }
  function addPlannedRcp() { let name = ''; editPlan('Added an RCP', plan => { const id = 'rcp-' + crypto.randomUUID().slice(0, 8), next = addRcp(plan, id); name = showName(next, next.controllers.find(row => row.id === id)); return next; }, {}); if (name) toastWithUndo(name + ' added. Controller not assigned.'); }
  async function askMaster(id) {
    if (id === show.master.id) return;
    const old = planController(show.master.id), next = planController(id), moving = show.cameras.filter(camera => camera.master && camera.confirmed).length, on = old ? camerasOn(show, old.id) : [];
    const stay = old && on.length ? (on.length === 1 ? 'Camera ' + on[0].number + ' remains' : 'Cameras ' + listWords(on.map(camera => camera.number)) + ' remain') + ' configured on ' + showName(show, old) + (next ? ' and ' + (on.length === 1 ? 'is' : 'are') + ' added to ' + showName(show, next) + ' through REMI. ' : '. ') : '';
    if (old?.serial && (moving || on.length) && !await askFirst({ title: next ? 'Set ' + showName(show, next) + ' as Master?' : 'Use no Master?', message: 'All REMI connections are rebuilt. Camera control on the RCPs is interrupted during the change. ' + stay + (next ? 'Button Matrix keys that reference the Master will control ' + showName(show, next) + '.' : 'Button Matrix keys that reference the Master will control nothing.'), confirmLabel: next ? 'Set as Master' : 'Use no Master' })) return;
    editPlan(next ? showName(show, next) + ' set as Master' : 'No Master', plan => setPlanMaster(plan, id), { undo: true });
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action]');
    if (button?.dataset.action === 'remi-heading') { event.stopPropagation(); openRemiMenu(button); }
    else if (button?.dataset.action === 'pick-master') { event.stopPropagation(); openMasterMenu(button); }
    else if (button?.dataset.action === 'add-rcp') addPlannedRcp();
  });
