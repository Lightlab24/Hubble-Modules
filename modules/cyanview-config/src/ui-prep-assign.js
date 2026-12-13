  // ── A device that isn't here yet, for the camera it serves (0.5.4) ─────────────────────────────────────────────────
  // Asked for Dec 3, 2026: in Prep mode (a mode until 0.9.0), adding a RIO or RCP gave no way to say which camera it was for, and no way to
  // give it the IP of a box that wasn't answering yet. Approved from a mock-up the same day ("Yes, build it").
  // - Not here yet on the New device row opens a dialog: the camera, the number (the camera's), the name and LAN IP from
  //   Defaults, and, if known, the box (a saved one, or its 10.192 IP). A number another device of that kind already has
  //   means that device: one with no camera of its own (or any RCP or Gateway) takes the camera, a RIO with one doesn't.
  // - The Cameras column on Devices lists the cameras a device carries and picks them, on every row: a RIO's list starts
  //   with the camera of its number and closes on a pick; an RCP's or a Gateway's takes several.
  // - A camera already sent to a controller that is here stays there until the device it was given is found, then moves
  //   (`moveTo`, kept on the camera). A camera never sent goes straight to the device, here or not yet, as Source does.
  // - A box's address typed before it answers is kept on the device (`expect`). Refresh all, and a Discover started in
  //   this window, look for it there, and the box takes the device over when it answers (Clear them or Keep them when
  //   it holds cameras of its own).
  const ownCameraRows = () => cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.removeStaged && !camera.deleting);
  const cameraSent = camera => !!(camera.elementKey || camera.createState);
  const byCameraNumber = (a, b) => (Number(a.number) || 0) - (Number(b.number) || 0) || String(a.name).localeCompare(String(b.name));
  const cameraWord = camera => 'Camera ' + camera.number;
  const deviceKindOf = target => blankDevice(target.id) ? target.kind : kindOf(target);
  const deviceNumberOf = target => blankDevice(target.id) ? target.number : deviceNumber(target.number);
  // Cameras that stay on a controller that is here until the device they were given is found.
  function movingCameras(id) { return cameras.filter(camera => camera.moveTo === id); }
  // Cameras a device carries, or will: on a device that isn't here yet, the ones waiting on it and the ones moving to it.
  function deviceHolds(target) {
    const blank = blankDevice(target.id);
    return ownCameraRows().filter(camera => blank ? cameraBlankDevice(camera) === blank || camera.moveTo === blank.id : wantedRoute(camera).source === target.id).sort(byCameraNumber);
  }
  // Where a camera is now, in a few words.
  function cameraWhere(camera) {
    const blank = cameraBlankDevice(camera);
    if (blank) return { text: 'on ' + blank.name, name: blank.name, blank };
    const source = wantedRoute(camera).source, master = masterController();
    if (camera.followMaster === true && (!source || source === master?.id)) return { text: 'on Master', name: 'Master RCP' + (masterName() ? ' · ' + masterName() : ''), master: true, here: source ? device(source) : null };
    if (source && device(source)) return { text: 'on ' + controllerName(source), name: controllerName(source), here: device(source) };
    return { text: 'no Source', name: '', none: true };
  }

  // ----- Putting a camera on a device, or taking it off -----
  function assignCameraTo(camera, target) {
    const locked = assignmentDisplay(camera, 'source', cameraSetupSheet).locked;
    if (locked) { toast(locked); return false; }
    const blank = blankDevice(target.id), cameraById = new Map(cameras.map(row => [row.id, row]));
    // Sent to a controller that is here, it stays there until the device that isn't here yet is found.
    if (blank && cameraSent(camera)) {
      if (camera.moveTo === blank.id) return false;
      camera.moveTo = blank.id;
      renderLans(); renderCameras(); remember();
      toast(cameraWord(camera) + ' stays on ' + controllerName(camera.device) + ' until ' + blank.name + ' is found, then moves to it.');
      return true;
    }
    if (camera.moveTo) delete camera.moveTo;
    // As if picked in Source on Camera Configuration: Undo, Pending sends and Auto send behave the same.
    editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: target.id }], cameraById);
    return true;
  }
  function unassignCamera(camera, target) {
    if (camera.moveTo === target.id) { delete camera.moveTo; renderLans(); renderCameras(); remember(); return true; }
    const cameraById = new Map(cameras.map(row => [row.id, row]));
    // Off the master, a camera that was never sent goes back to having no Source. One that was can only move elsewhere.
    if (target.id === masterController()?.id) {
      if (cameraSent(camera)) { toast(cameraWord(camera) + ' is on ' + target.name + '. Tick it on the device it should move to.'); return false; }
      editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: 'None' }], cameraById);
      return true;
    }
    // Off any other device, it goes back to the master.
    editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE }], cameraById);
    return true;
  }

  // ----- The Cameras column: what a device carries, picked in Hubble's list -----
  // The cell is Hubble's multi-choice cell (the page kit's sheet): it writes the names of the cameras a device carries and
  // picks them in its list, with a check circle on each. Each pick reaches the sheet's onEdit at once with the cell's whole
  // new set (ui-device-grid.js), and pickDeviceCameras puts on or takes off what changed, as Source on Camera
  // Configuration does. A pick the page doesn't take (a camera that can only move elsewhere) leaves its circle as it was.
  // Cameras on a controller that aren't this project's own (not set up by Hubble, copies, ones being removed) are listed
  // chosen, and can't be changed here, so the cell still counts them. A RIO carries one camera: its list closes after a
  // pick and puts the keyboard back on the cell (closeAfterPick, owner decision 18). It can still hold several, and taking
  // one off leaves the list open for another. An RCP's list stays open for the next pick.
  function deviceCamerasCell(target) {
    const list = ownCameraRows().sort(byCameraNumber), held = new Set(deviceHolds(target)), rio = deviceKindOf(target) === 'RIO', number = deviceNumberOf(target);
    const choice = (camera, group) => {
      const chosen = held.has(camera), locked = assignmentDisplay(camera, 'source', cameraSetupSheet).locked;
      const note = chosen ? (camera.moveTo === target.id ? 'moves here when found' : 'on ' + target.name) : camera.moveTo ? 'moving to ' + (blankDevice(camera.moveTo)?.name ?? 'another device') : cameraWhere(camera).text;
      return { value: camera.id, label: camera.number + ' · ' + (camera.name || 'Camera'), group, note, ...(locked ? { disabledReason: locked } : {}) };
    };
    const same = rio ? list.filter(camera => Number(camera.number) === number) : [], rest = list.filter(camera => !same.includes(camera));
    const choices = [...same.map(camera => choice(camera, 'Same number as ' + target.name)),
      ...rest.map(camera => choice(camera, !rio ? 'Cameras on ' + target.name + ' · pick any number' : same.length ? 'Other cameras' : 'Cameras'))];
    const others = blankDevice(target.id) ? [] : cameras.filter(camera => camera.device === target.id && !list.includes(camera)).sort(byCameraNumber);
    const otherWhy = camera => camera.foreign ? 'Not set up by Hubble' : importedCamera(camera) ? 'A copy of a camera on another controller' : 'Being removed';
    choices.push(...others.map(camera => ({ value: camera.id, label: camera.number + ' · ' + (camera.name || 'Camera'), group: 'Also on ' + target.name, note: otherWhy(camera), disabledReason: otherWhy(camera) + ': change it on Camera Configuration' })));
    const busy = !blankDevice(target.id) && deviceBusy(target.id);
    return { kind: 'multi-choice', value: sheetChoicesValue([...held, ...others].map(camera => camera.id)), choices, closeAfterPick: rio, ...(busy ? { disabledReason: 'A send to ' + target.name + ' is running' } : {}) };
  }
  // The column is wide enough for a camera's number and name.
  const deviceSheetColumnsBeforePick = deviceSheetColumns;
  deviceSheetColumns = function(...args) { return deviceSheetColumnsBeforePick(...args).map(column => column.id === 'cameras' ? { ...column, width: 180 } : column); };
  // A pick, or a set pasted, filled, cleared or undone into the cell. Returns whether anything changed.
  function pickDeviceCameras(id, value) {
    const target = device(id) ?? blankDevice(id), chosen = sheetChosenValues(value);
    if (!target) return false;
    if (chosen === undefined) { toast('Pick cameras from the list in the cell'); renderLans(); return false; }
    const want = new Set(chosen), held = deviceHolds(target), heldIds = new Set(held.map(camera => camera.id));
    let changed = false;
    for (const camera of ownCameraRows().sort(byCameraNumber)) if (want.has(camera.id) && !heldIds.has(camera.id)) changed = assignCameraTo(camera, target) || changed;
    for (const camera of held) if (!want.has(camera.id) && cameras.includes(camera)) changed = unassignCamera(camera, device(id) ?? blankDevice(id) ?? target) || changed;
    if (!changed) renderLans();
    return changed;
  }

  // ----- Camera Configuration says when a camera's Source isn't here yet, or where it is moving -----
  const assignmentCellBeforePick = assignmentCell;
  assignmentCell = function(camera, field, sheetId = allCamerasSheet) {
    const markup = assignmentCellBeforePick(camera, field, sheetId);
    if (field !== 'source' || sheetId !== cameraSetupSheet) return markup;
    const moving = camera.moveTo ? blankDevice(camera.moveTo) : null;
    const blank = cameraBlankDevice(camera), note = blank ? 'not here yet' : moving ? 'moving to ' + moving.name : '';
    const tip = blank ? blank.name + ' isn’t here yet' : moving ? 'Stays on ' + controllerName(camera.device) + ' until ' + moving.name + ' is found, then moves to it' : '';
    // Drawn beside the name (workbook-controls.css), so the cell still reads, copies and sorts as the device's name.
    return note && markup.startsWith('<span class="cv-cell-value') ? '<span data-later="' + esc(note) + '" data-hubble-tip="' + esc(tip) + '" ' + markup.slice(6) : markup;
  };

  // ----- The dialog for Not here yet -----
  let blankAdd = null;
  const lanWithMask = (text, kind) => { const [address, mask = String(defaults.devices[kind]?.mask || '16')] = String(text).trim().split('/'); return { address, mask, value: address + '/' + Number(mask), valid: ipv4(address) && /^\d{1,2}$/.test(mask) && Number(mask) <= 32 }; };
  // Who already uses an address: a device in the list, by its own addresses or a LAN one, or one that isn't here yet.
  function addressOwner(address, { lan = true, expect = true, except = null } = {}) {
    const d = devices.find(item => [item.base, item.address, item.alias].includes(address) || lans.some(row => row.device === item.id && [row.current, row.planned].some(value => plainAddress(value) === address)));
    if (d) return { name: d.name, here: true };
    const blank = blankDeviceList().find(item => item !== except && ((lan && plainAddress(item.lan) === address) || (expect && item.expect === address)));
    return blank ? { name: blank.name, here: false, expect: blank.expect === address } : null;
  }
  function blankAddFirstCamera(kind) {
    // The first camera with no device of its own yet: on the master, or with no Source.
    return ownCameraRows().sort(byCameraNumber).find(camera => !camera.moveTo && !cameraBlankDevice(camera) && (cameraWhere(camera).master || cameraWhere(camera).none)) ?? null;
  }
  function openBlankAddDialog(kind) {
    if (!deviceKinds.includes(kind)) return;
    const camera = blankAddFirstCamera(kind);
    blankAdd = { kind, camera: camera?.id ?? '', number: '', name: '', lan: '', box: '', typed: { number: false, name: false, lan: false } };
    followBlankAddCamera();
    const label = kindSingular[kind] ?? kind, field = (name, title, control, wide = true) => '<div class="hc-project-field' + (wide ? '' : ' hc-blank-add-narrow') + '">' + title + control + '<span class="hc-field-line" data-blank-add-line="' + name + '"></span></div>';
    const input = (name, extra = '') => '<input data-hubble-field data-hubble-key="blank-add:' + name + '" data-blank-add-field="' + name + '" spellcheck="false" autocomplete="off"' + extra + '>';
    const cameraOptions = ownCameraRows().sort(byCameraNumber).map(row => {
      const model = String(row.model || '').startsWith('Choose') ? '' : String(row.model || '');
      return '<option value="' + esc(row.id) + '" data-note="' + esc(row.moveTo ? 'moving to ' + (blankDevice(row.moveTo)?.name ?? 'another device') : cameraWhere(row).text) + '">' + esc(row.number + ' · ' + (row.name || 'Camera') + (model ? ' · ' + model : '')) + '</option>';
    }).join('');
    modalLayer.innerHTML = '<section class="hc-modal hc-project-modal hc-blank-add-modal" aria-label="' + esc('Add ' + aKind(label) + ' that isn’t here yet') + '"><div class="hc-modal-head"><div><h3>Add ' + esc(aKind(label)) + ' that isn’t here yet</h3><p>It waits on Devices until the real box is found. Nothing is sent now.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-project-form">' +
      field('camera', 'For camera', '<select data-hubble-field data-hubble-key="blank-add:camera" data-blank-add-field="camera" aria-label="For camera">' + (cameraOptions ? '<optgroup label="Cameras">' + cameraOptions + '</optgroup><optgroup data-separator>' : '') + '<option value="">No camera yet</option>' + (cameraOptions ? '</optgroup>' : '') + '</select>') +
      '<div class="hc-blank-add-row">' + field('number', 'Number', input('number', ' inputmode="numeric" maxlength="3"')) + field('name', 'Name', input('name', ' maxlength="160"')) + field('lan', 'LAN IP', input('lan')) + '</div>' +
      field('box', 'Which box', '<div class="hc-box-combo">' + input('box', ' placeholder="Not known yet · pick a saved ' + esc(label) + ' or type its 10.192 IP"') + '<button type="button" class="hc-box-combo-open" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="blank-add:box-list" data-action="blank-add-box-list" aria-label="' + esc('Saved and found ' + (kindPlural[kind] ?? kind)) + '" tabindex="-1">' + dropdownChevron + '</button></div>') +
      '</div><p class="hc-project-note hc-blank-add-note" data-blank-add-note></p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-blank-add"></button></div></section>';
    openPageDialog();
    icons();
    mountBoxMenu(modalLayer.querySelector('[data-action="blank-add-box-list"]'));
    const select = modalLayer.querySelector('[data-blank-add-field="camera"]');
    select.value = blankAdd.camera;
    syncBlankAdd({ fill: true });
    // The keyboard starts on the main button when everything is filled in, else on the camera list.
    const confirm = modalLayer.querySelector('[data-action="confirm-blank-add"]');
    (confirm.disabled ? modalLayer.querySelector('[data-blank-add-field="camera"]') : confirm)?.focus();
  }
  // Number, name and LAN IP follow the camera until they are typed over.
  function followBlankAddCamera() {
    const f = blankAdd, camera = cameras.find(row => row.id === f.camera), from = Number(camera?.number);
    if (!f.typed.number) f.number = String(Number.isInteger(from) && from >= 1 && from <= highestNumber ? from : nextBlankNumber(f.kind));
    followBlankAddNumber();
  }
  function followBlankAddNumber() {
    const f = blankAdd, number = Number(f.number), made = Number.isInteger(number) && number >= 1 && number <= highestNumber ? blankDefaults(f.kind, number) : null;
    if (made && !f.typed.name) f.name = made.name;
    if (made && !f.typed.lan) f.lan = made.lan;
  }
  function blankAddCheck() {
    const f = blankAdd, kind = f.kind, label = kindSingular[kind] ?? kind, camera = cameras.find(row => row.id === f.camera) ?? null;
    const out = { camera: ['', ''], number: ['', ''], name: ['', ''], lan: ['', ''], box: ['', ''], note: '', primary: '', blocked: false, owner: null, defer: false };
    const bad = (key, text) => { out[key] = [text, 'bad']; out.blocked = true; };
    const number = /^\d{1,3}$/.test(f.number.trim()) ? Number(f.number) : NaN;
    if (!Number.isInteger(number) || number < 1 || number > highestNumber) bad('number', 'Enter a number from 1 to ' + highestNumber);
    // A number a device of this kind already has means that device.
    const owner = Number.isInteger(number) ? devices.find(d => kindOf(d) === kind && deviceNumber(d.number) === number) ?? blankDeviceList().find(blank => blank.kind === kind && blank.number === number) ?? null : null;
    const ownerBlank = owner ? blankDevice(owner.id) : null, others = owner ? deviceHolds(owner).filter(row => row !== camera) : [];
    out.owner = owner;
    if (owner) {
      if (camera && deviceHolds(owner).includes(camera)) bad('camera', cameraWord(camera) + ' is already on ' + owner.name);
      else if (!camera) bad('number', label + ' ' + number + ' is already ' + owner.name + '. Type another number.');
      else if (kind === 'RIO' && others.length) bad('number', label + ' ' + number + ' is ' + owner.name + ', which has ' + cameraWord(others[0]));
      else out.number = [label + ' ' + number + ' is ' + owner.name, 'warn'];
      out.name = [ownerBlank ? 'Already on Devices, ' + (others.length ? others.length + (others.length === 1 ? ' camera' : ' cameras') : 'no camera yet') : 'Here now', 'warn'];
      out.lan = [owner.name + '’s LAN IP', ''];
    } else {
      const made = Number.isInteger(number) ? blankDefaults(kind, number) : null, row = defaults.devices[kind];
      if (Number.isInteger(number)) out.number = [camera && Number(camera.number) === number ? 'Same as camera' : '', ''];
      if (!f.name.trim()) bad('name', 'A device needs a name');
      else out.name = [made && f.name === made.name && row?.name ? 'Defaults: ' + row.name : '', ''];
      if (!f.lan.trim()) out.lan = [row?.lan ? 'No LAN IP' : 'Defaults have none for ' + (kindPlural[kind] ?? kind), ''];
      else {
        const lan = lanWithMask(f.lan, kind), taken = lan.valid ? addressOwner(lan.address, { expect: false }) : null;
        if (!lan.valid) bad('lan', 'Enter a LAN IP such as 10.20.101.105/16');
        else if (taken) bad('lan', 'Already ' + taken.name + '’s LAN IP');
        else out.lan = [made && plainAddress(f.lan) === plainAddress(made.lan) && row?.lan ? 'Defaults: ' + row.lan : '', ''];
      }
    }
    // The box: optional, and only for a device that isn't here.
    const box = f.box.trim();
    if (owner && !ownerBlank) out.box = [owner.name + ' is here', ''];
    else if (box) {
      const taken = ipv4(box) ? addressOwner(box, { lan: true, expect: true, except: ownerBlank }) : null;
      if (!ipv4(box)) bad('box', 'Enter an IP address such as 10.192.90.153');
      else if (taken?.here) bad('box', 'That is ' + taken.name + ', which is already on Devices');
      else if (taken) bad('box', taken.expect ? taken.name + ' is already waiting for that box' : 'That is ' + taken.name + '’s LAN IP');
      else out.box = ['Hubble takes it over when that box answers there.', ''];
    } else out.box = ['Optional. Hubble takes it over the moment that box answers.', ''];
    // What happens to the camera.
    const target = owner?.name ?? (f.name.trim() || label), targetHere = !!owner && !ownerBlank, where = camera ? cameraWhere(camera) : null;
    if (camera && !out.camera[0]) {
      if (cameraSent(camera) && !targetHere) { out.defer = true; out.camera = [cameraWord(camera) + ' is on ' + controllerName(camera.device) + ', which is here. It stays there until ' + target + ' is found.', 'warn']; }
      else if (cameraSent(camera)) out.camera = [cameraWord(camera) + ' moves from ' + controllerName(camera.device) + ' to ' + target + '.', 'warn'];
      else if (where.blank) out.camera = ['Waits on ' + where.blank.name + ' now. It moves to this ' + label + '.', ''];
      else if (where.master) out.camera = ['On ' + where.name + ' now. Its Source becomes this ' + label + '.', ''];
      else if (where.here) out.camera = ['On ' + where.name + ' now. Its Source becomes this ' + label + '.', ''];
      else out.camera = ['No Source yet. Its Source becomes this ' + label + '.', ''];
    } else if (!camera) out.camera = ['No camera for now. Pick one later in the Cameras column on Devices.', ''];
    // The note under the fields, and the button.
    const master = masterController() ?? masterBlank(), autoTo = camera && masterAutoAdds() && master && master.id !== owner?.id;
    if (!camera) out.note = 'Nothing is sent now.';
    else if (out.defer) out.note = 'When ' + target + ' is found, ' + cameraWord(camera) + ' moves to it from ' + controllerName(camera.device) + '. The move waits under Not sent.';
    else if (targetHere) out.note = cameraWord(camera) + '’s Source becomes ' + target + '. ' + (ui.sendMode === 'Auto send' ? 'Send mode is Auto send, so the move is sent now.' : 'The move waits under Not sent until you press Send.');
    else out.note = cameraWord(camera) + '’s Source becomes ' + target + '.' + (autoTo ? ' Auto add sends it on to ' + master.name + ', the Master, once it’s here.' : ' Nothing is sent now.');
    out.primary = owner ? 'Use ' + owner.name + (camera ? ' for ' + cameraWord(camera) : '') : 'Add ' + target + (out.defer ? ' for ' + cameraWord(camera) : '');
    return out;
  }
  function syncBlankAdd({ fill = false } = {}) {
    const layer = modalLayer, form = layer.querySelector('.hc-blank-add-modal');
    if (!blankAdd || !form) return;
    const check = blankAddCheck(), owner = check.owner, ownerBlank = owner ? blankDevice(owner.id) : null;
    const field = name => form.querySelector('[data-blank-add-field="' + name + '"]');
    // A device that is already in the list shows its own name and LAN IP, which are changed on its row.
    const shown = { number: blankAdd.number, name: owner ? owner.name : blankAdd.name, lan: owner ? (ownerBlank ? owner.lan : deviceNetwork(owner).lan[0]?.planned ?? '') : blankAdd.lan, box: owner && !ownerBlank ? '' : ownerBlank && !blankAdd.box && owner.expect ? owner.expect : blankAdd.box };
    for (const name of ['number', 'name', 'lan', 'box']) {
      const box = field(name);
      if (!box) continue;
      if ((fill || document.activeElement !== box) && box.value !== shown[name]) box.value = shown[name] ?? '';
      const fixed = !!owner && (name === 'name' || name === 'lan') || name === 'box' && !!owner && !ownerBlank;
      box.readOnly = fixed;
      box.classList.toggle('hc-mono', (name === 'lan' || name === 'box') && !!box.value);
      if (check[name][1] === 'bad') box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    }
    form.querySelector('[data-action="blank-add-box-list"]').disabled = !!owner && !ownerBlank;
    for (const name of ['camera', 'number', 'name', 'lan', 'box']) {
      const line = form.querySelector('[data-blank-add-line="' + name + '"]');
      line.textContent = check[name][0];
      setTip(line, check[name][0]);
      line.dataset.tone = check[name][1];
    }
    form.querySelector('[data-blank-add-note]').textContent = check.note;
    const confirm = form.querySelector('[data-action="confirm-blank-add"]');
    confirm.textContent = check.primary;
    confirm.disabled = check.blocked;
  }
  function confirmBlankAdd() {
    if (!blankAdd) return;
    const check = blankAddCheck();
    if (check.blocked) return;
    const f = blankAdd, camera = cameras.find(row => row.id === f.camera) ?? null, box = f.box.trim();
    let target = check.owner;
    if (!target) {
      if (blankDeviceList().length >= 128) { toast('That is as many devices as can wait at once'); return; }
      target = addBlankDevice(f.kind, Number(f.number));
      target.name = f.name.trim().slice(0, 160);
      target.lan = f.lan.trim() ? lanWithMask(f.lan, f.kind).value : '';
    }
    blankAdd = null;
    forgetBoxMenu();
    closePageDialog();
    if (camera) assignCameraTo(camera, target);
    redrawBlankDevices();
    toast((check.owner ? camera ? cameraWord(camera) + ' is on ' + target.name + '.' : '' : target.name + ' added' + (camera ? ' for ' + cameraWord(camera) : '') + '.') + (blankDevice(target.id) ? ' Nothing is sent: ' + target.name + ' isn’t here yet.' : ''));
    // A box said to be somewhere is looked for there now, and kept on the row if it doesn't answer yet.
    if (box && blankDevice(target.id) && box !== target.expect) void takeOverByAddress(target, box);
  }
  // Which box: the saved and found boxes of the kind, in Hubble's menu from the button at the end of the box. A pick puts
  // its address in the box, which can also be typed in.
  let boxMenu = null;
  function forgetBoxMenu() { boxMenu?.close(); boxMenu?.dispose?.(); boxMenu = null; }
  const savedBoxesGroup = plural => 'Saved ' + plural + ' that aren’t on Devices';
  function boxMenuItems() {
    const f = blankAdd;
    if (!f) return [];
    const label = kindSingular[f.kind] ?? f.kind, plural = kindPlural[f.kind] ?? f.kind, address = item => item.base || item.address, current = f.box.trim();
    const saved = savedNotInList().filter(item => item.kind === f.kind && (item.base || item.address)), found = foundDevices().filter(candidate => candidate.kind === f.kind);
    const pick = value => () => {
      if (!blankAdd) return;
      blankAdd.box = value;
      const input = modalLayer.querySelector('[data-blank-add-field="box"]');
      if (input) { input.value = value; input.focus(); }
      syncBlankAdd();
    };
    // The box chosen now says so at its end, after its address.
    const item = (id, name, value, group) => ({ id, label: name, group, onSelect: pick(value), ...(value || id === 'none' ? { note: [value, current === value ? 'chosen' : ''].filter(Boolean).join(' · ') } : {}) });
    return [item('none', 'Not known yet', '', 'none'),
      ...saved.map(entry => item('saved:' + address(entry), entry.serial, address(entry), savedBoxesGroup(plural))),
      ...found.map(candidate => item('found:' + address(candidate), candidate.name || candidate.serial, address(candidate), 'Found by Discover')),
      ...(!saved.length && !found.length ? [{ id: 'nothing', label: 'No saved or found ' + label, group: 'Found by Discover', disabledReason: 'Type its 10.192 IP' }] : [])];
  }
  function mountBoxMenu(button) {
    forgetBoxMenu();
    if (!button || !blankAdd) return;
    const plural = kindPlural[blankAdd.kind] ?? blankAdd.kind;
    boxMenu = mountMenu({ anchor: button, items: boxMenuItems, label: 'Saved and found ' + plural,
      groupLabels: { [savedBoxesGroup(plural)]: savedBoxesGroup(plural), 'Found by Discover': 'Found by Discover' }, onError: error => toast(error.message) });
  }
  root.addEventListener('input', event => {
    const element = event.target;
    const name = blankAdd && element.dataset?.blankAddField;
    if (!name || name === 'camera') return;
    blankAdd[name] = element.value;
    if (name in blankAdd.typed) blankAdd.typed[name] = true;
    if (name === 'number') followBlankAddNumber();
    syncBlankAdd();
  });
  root.addEventListener('change', event => {
    const element = event.target;
    if (!blankAdd || element.dataset?.blankAddField !== 'camera') return;
    blankAdd.camera = element.value;
    followBlankAddCamera();
    syncBlankAdd({ fill: true });
  });
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (!button) return;
    if (button.dataset.action === 'confirm-blank-add') confirmBlankAdd();
    else if (button.dataset.action === 'close-modal' && blankAdd) { blankAdd = null; forgetBoxMenu(); }
  });
  root.addEventListener('keydown', event => {
    if (!blankAdd || !event.target.closest?.('.hc-blank-add-modal')) return;
    if (event.key === 'Escape') { if (boxMenu?.isOpen()) return; blankAdd = null; forgetBoxMenu(); return; }
    // Enter in a box adds, as the main button does. Down in Which box opens its menu.
    if (event.key === 'Enter' && event.target.matches('input[data-blank-add-field]')) { event.preventDefault(); confirmBlankAdd(); }
    if (event.key === 'ArrowDown' && event.target.matches('[data-blank-add-field="box"]') && boxMenu && !boxMenu.isOpen()) { event.preventDefault(); boxMenu.open(); }
  });

  // ----- A box expected at an address takes its device over once it answers there -----
  let lookingForBoxes = false, scanStartedAt = 0;
  async function lookForExpectedBoxes() {
    if (lookingForBoxes || !moduleBridge || moduleBridge.preview) return;
    lookingForBoxes = true;
    try {
      for (const blank of blankDeviceList().filter(item => item.expect)) {
        if (!blankDeviceList().includes(blank) || !blank.expect || deviceAddBusy || pageDialogOpen()) break;
        if (devices.some(d => [d.base, d.address, d.alias].includes(blank.expect))) continue;
        let candidate = null;
        try { candidate = (await moduleBridge.probe(blank.expect)).device; } catch { continue; }
        if (!candidate || candidate.kind !== blank.kind || devices.some(d => d.serial === candidate.serial)) continue;
        manualDiscoveries.set(candidate.serial, candidate);
        mergeDiscoveries();
        await takeOver(blank, candidate.id);
      }
    } finally { lookingForBoxes = false; }
  }
  const refreshLiveBeforeBoxes = refreshLive;
  refreshLive = async function(...args) { const result = await refreshLiveBeforeBoxes(...args); await lookForExpectedBoxes(); return result; };
  // Discover's finds are shared by every window. Only the window that started the search takes a box over, so two
  // windows never both add it.
  const startLiveScanBeforeBoxes = startLiveScan;
  // A search started here counts for five minutes, longer than a sweep of a /16 takes.
  startLiveScan = function(...args) { scanStartedAt = Date.now(); return startLiveScanBeforeBoxes(...args); };
  const mergeDiscoveriesBeforeBoxes = mergeDiscoveries;
  mergeDiscoveries = function(...args) {
    const result = mergeDiscoveriesBeforeBoxes(...args);
    if (Date.now() - scanStartedAt < 300000 && !lookingForBoxes && !deviceAddBusy && !pageDialogOpen()) {
      for (const blank of blankDeviceList().filter(item => item.expect)) {
        const candidate = results.find(item => item.kind === blank.kind && !devices.some(d => d.serial === item.serial) && [item.base, item.address, ...(item.addresses || [])].includes(blank.expect));
        if (candidate) { queueMicrotask(() => { if (blankDeviceList().includes(blank) && !deviceAddBusy && !pageDialogOpen()) void takeOver(blank, candidate.id); }); break; }
      }
    }
    return result;
  };
