  // ── A device that isn't here yet, for the camera it serves (0.5.4) ─────────────────────────────────────────────────
  // Asked for Dec 3, 2026: in Prep mode, adding a RIO or RCP gave no way to say which camera it was for, and no way to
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

  // ----- One list in Hubble's look, opened from a button that keeps the keyboard -----
  // Items: { group } | { separator: true } | { value, label, note, chosen, disabled, placeholder }.
  let pickList = null;
  function closePickList(focus = false) {
    if (!pickList) return;
    const { menu, button } = pickList;
    pickList = null;
    menu.remove();
    button?.setAttribute('aria-expanded', 'false');
    button?.closest('td')?.classList.remove('hc-camera-pick-open');
    if (focus) button?.focus({ preventScroll: true });
  }
  function paintPickList() {
    if (!pickList) return;
    const { menu, items } = pickList;
    let index = -1;
    menu.innerHTML = items.map(item => {
      if (item.group) return '<div class="hc-dropdown-group" role="presentation">' + esc(item.group) + '</div>';
      if (item.separator) return '<div class="hc-dropdown-separator" role="presentation"></div>';
      index++;
      return '<div class="hc-dropdown-option' + (item.placeholder ? ' hc-dropdown-placeholder' : '') + (index === pickList.active ? ' hc-dropdown-active' : '') + '" role="option" data-index="' + index + '" aria-selected="' + !!item.chosen + '"' + (item.disabled ? ' aria-disabled="true" data-hubble-tip="' + esc(item.disabled) + '"' : '') + '><span>' + esc(item.label) + (item.note ? '<span class="hc-dropdown-note">' + esc(item.note) + '</span>' : '') + '</span>' + (item.chosen ? dropdownCheck : '') + '</div>';
    }).join('');
  }
  const pickOptions = () => pickList ? pickList.items.filter(item => item.value !== undefined) : [];
  function openPickList(button, items, onPick, { minWidth = 220, active } = {}) {
    closePickList();
    const menu = document.createElement('div');
    menu.className = 'hc-dropdown-menu hc-pick-menu';
    // A declared exception: several cameras are picked at once from a sheet cell, and the list keeps up with the cell as
    // it is redrawn. Hubble's menu holds one anchor and its sheet has no cell of several choices.
    menu.setAttribute('data-hubble-own', 'A list of several cameras picked at once from a sheet cell: the kit has no multi-choice cell');
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', button.getAttribute('aria-label') || 'Choose');
    pickList = { menu, button, items, onPick, active: 0, typed: '', typedAt: 0 };
    const options = pickOptions();
    pickList.active = Math.max(0, active ?? options.findIndex(item => item.chosen && !item.placeholder));
    paintPickList();
    root.append(menu);
    const box = button.getBoundingClientRect(), height = Math.min(menu.scrollHeight, 420);
    const below = window.innerHeight - box.bottom - 12, top = below >= height || below >= box.top ? box.bottom + 4 : box.top - height - 4;
    Object.assign(menu.style, { top: Math.max(8, top) + 'px', left: Math.max(8, Math.min(box.left, window.innerWidth - Math.max(box.width, minWidth) - 8)) + 'px', minWidth: Math.max(box.width, minWidth) + 'px', maxHeight: height + 'px' });
    button.setAttribute('aria-expanded', 'true');
    button.closest('td')?.classList.add('hc-camera-pick-open');
    menu.querySelector('.hc-dropdown-active')?.scrollIntoView({ block: 'nearest' });
    menu.addEventListener('pointerdown', event => event.preventDefault());
    menu.addEventListener('pointermove', event => { const item = event.target.closest('.hc-dropdown-option'); if (item && pickList && Number(item.dataset.index) !== pickList.active) { pickList.active = Number(item.dataset.index); paintPickList(); } });
    menu.addEventListener('click', event => { const item = event.target.closest('.hc-dropdown-option'); if (item) choosePick(Number(item.dataset.index)); });
  }
  function choosePick(index) {
    const item = pickOptions()[index];
    if (!pickList || !item || item.disabled) return;
    pickList.active = index;
    pickList.onPick(item);
  }
  document.addEventListener('pointerdown', event => { if (pickList && !pickList.menu.contains(event.target) && !pickList.button.contains(event.target)) closePickList(); }, true);
  root.addEventListener('keydown', event => {
    if (!pickList || !pickList.button.contains(event.target)) return;
    // In a box being typed in, only the list's own keys are the list's; letters and digits are the box's.
    const typing = event.target.tagName === 'INPUT';
    const options = pickOptions(), usable = index => options[index] && !options[index].disabled;
    const step = direction => { let index = pickList.active; for (let tries = 0; tries < options.length; tries++) { index = (index + direction + options.length) % options.length; if (usable(index)) break; } pickList.active = index; paintPickList(); pickList.menu.querySelector('.hc-dropdown-active')?.scrollIntoView({ block: 'nearest' }); };
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); step(event.key === 'ArrowDown' ? 1 : -1); }
    else if (event.key === 'Enter' || event.key === ' ' && !typing) { event.preventDefault(); event.stopPropagation(); choosePick(pickList.active); }
    else if (event.key === 'Escape' || event.key === 'Tab') { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); } closePickList(event.key === 'Escape'); }
    else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !typing) {
      // Typing jumps to the first choice that starts with what was typed, a camera's number included.
      const now = Date.now(); pickList.typed = (now - pickList.typedAt < 900 ? pickList.typed : '') + event.key.toLowerCase(); pickList.typedAt = now;
      const found = options.findIndex((item, index) => usable(index) && String(item.label).toLowerCase().startsWith(pickList.typed));
      if (found >= 0) { pickList.active = found; paintPickList(); pickList.menu.querySelector('.hc-dropdown-active')?.scrollIntoView({ block: 'nearest' }); }
      event.preventDefault(); event.stopPropagation();
    }
  }, true);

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

  // ----- The Cameras column: what a device carries, and a list to change it -----
  function cameraPickButton(target, total = 0) {
    const held = deviceHolds(target), count = Math.max(total, held.length), none = !count;
    const label = none ? 'Choose camera' : held.length === 1 && count === 1 ? held[0].number + ' · ' + (held[0].name || 'Camera') : count + (count === 1 ? ' camera' : ' cameras');
    const busy = !blankDevice(target.id) && deviceBusy(target.id);
    return '<button type="button" class="hc-dropdown hc-dropdown-cell hc-camera-pick' + (none ? ' hc-dropdown-placeholder' : '') + '" data-camera-pick="' + esc(target.id) + '" aria-haspopup="listbox" aria-expanded="false" aria-label="' + esc('Cameras on ' + target.name + ': ' + label) + '"' + (busy ? ' disabled' : '') + '><span class="hc-dropdown-value">' + esc(label) + '</span>' + dropdownChevron + '</button>';
  }
  // The column is wide enough for a camera's number and name beside Clear all.
  const deviceSheetColumnsBeforePick = deviceSheetColumns;
  deviceSheetColumns = function(...args) { return deviceSheetColumnsBeforePick(...args).map(column => column.id === 'cameras' ? { ...column, width: 212 } : column); };
  const deviceCamerasMarkupBeforePick = deviceCamerasMarkup;
  deviceCamerasMarkup = function(d) {
    // Clear all stays beside the list; the count it showed is in the list's label.
    const clear = deviceCamerasMarkupBeforePick(d).replace(/^<span class="hc-device-camera-count">\d+<\/span>/, '');
    return '<span class="hc-camera-cell">' + cameraPickButton(d, deviceCameraCount(d)) + clear + '</span>';
  };
  function cameraPickItems(target) {
    const list = ownCameraRows().sort(byCameraNumber), held = new Set(deviceHolds(target)), rio = deviceKindOf(target) === 'RIO', number = deviceNumberOf(target);
    const item = camera => {
      const chosen = held.has(camera), locked = assignmentDisplay(camera, 'source', cameraSetupSheet).locked;
      const note = chosen ? (camera.moveTo === target.id ? 'moves here when found' : 'on ' + target.name) : camera.moveTo ? 'moving to ' + (blankDevice(camera.moveTo)?.name ?? 'another device') : cameraWhere(camera).text;
      return { value: camera.id, label: camera.number + ' · ' + (camera.name || 'Camera'), note, chosen, disabled: locked || '' };
    };
    if (!list.length) return [{ group: 'There are no cameras on Camera Configuration yet' }];
    if (!rio) return [{ group: 'Cameras on ' + target.name + ' · pick any number' }, ...list.map(item)];
    const same = list.filter(camera => Number(camera.number) === number), rest = list.filter(camera => !same.includes(camera));
    return [...(same.length ? [{ group: 'Same number as ' + target.name }, ...same.map(item)] : []), ...(rest.length ? [{ group: same.length ? 'Other cameras' : 'Cameras' }, ...rest.map(item)] : [])];
  }
  function openCameraPick(button) {
    const id = button.dataset.cameraPick, target = device(id) ?? blankDevice(id);
    if (!target || button.disabled) return;
    const rio = deviceKindOf(target) === 'RIO';
    openPickList(button, cameraPickItems(target), item => {
      const now = device(id) ?? blankDevice(id), camera = cameras.find(row => row.id === item.value);
      if (!now || !camera) { closePickList(); return; }
      const changed = item.chosen ? unassignCamera(camera, now) : assignCameraTo(camera, now);
      // A RIO usually carries one camera, so its list closes on a pick. An RCP's stays open for the next.
      const again = root.querySelector('[data-camera-pick="' + CSS.escape(id) + '"]');
      if (again) refreshCameraPick(again, now);
      if (rio && changed && !item.chosen) { closePickList(); again?.focus({ preventScroll: true }); return; }
      if (!pickList) return;
      if (again && pickList.button !== again) { pickList.button = again; again.setAttribute('aria-expanded', 'true'); again.closest('td')?.classList.add('hc-camera-pick-open'); again.focus({ preventScroll: true }); }
      pickList.items = cameraPickItems(now);
      paintPickList();
    }, { minWidth: 240 });
  }
  // The label follows at once, even in a cell kept through a redraw because the list is open on it.
  function refreshCameraPick(button, target) {
    const total = blankDevice(target.id) ? 0 : deviceCameraCount(target), next = document.createElement('div');
    next.innerHTML = cameraPickButton(target, total);
    const fresh = next.firstElementChild;
    button.querySelector('.hc-dropdown-value').textContent = fresh.querySelector('.hc-dropdown-value').textContent;
    button.classList.toggle('hc-dropdown-placeholder', fresh.classList.contains('hc-dropdown-placeholder'));
    button.setAttribute('aria-label', fresh.getAttribute('aria-label'));
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-camera-pick]');
    if (!button) return;
    if (pickList?.button === button) { closePickList(true); return; }
    button.focus({ preventScroll: true });
    openCameraPick(button);
  });
  // On the grid, F2, a double-click or typing on a Cameras cell opens its list, as on a list cell.
  const startDeviceEditBeforePick = startDeviceEdit;
  startDeviceEdit = function(td, replacement) {
    const button = td?.querySelector('button[data-camera-pick]:enabled');
    if (!button) return startDeviceEditBeforePick(td, replacement);
    button.focus({ preventScroll: true });
    openCameraPick(button);
    return true;
  };
  const switchTabBeforePick = setTab;
  setTab = function(...args) { closePickList(); return switchTabBeforePick(...args); };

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
      field('box', 'Which box', '<div class="hc-box-combo">' + input('box', ' placeholder="Not known yet · pick a saved ' + esc(label) + ' or type its 10.192 IP"') + '<button type="button" class="hc-box-combo-open" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="blank-add:box-list" data-action="blank-add-box-list" aria-label="' + esc('Saved and found ' + (kindPlural[kind] ?? kind)) + '" aria-haspopup="listbox" aria-expanded="false" tabindex="-1">' + dropdownChevron + '</button></div>') +
      '</div><p class="hc-project-note hc-blank-add-note" data-blank-add-note></p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-blank-add"></button></div></section>';
    openPageDialog();
    icons();
    const select = modalLayer.querySelector('[data-blank-add-field="camera"]');
    select.value = blankAdd.camera;
    syncBlankAdd({ fill: true });
    // The keyboard starts on the main button when everything is filled in, else on the camera list.
    const confirm = modalLayer.querySelector('[data-action="confirm-blank-add"]');
    (confirm.disabled ? modalLayer.querySelector('[data-blank-add-field="camera"] + .hc-dropdown') : confirm)?.focus();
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
    closePageDialog();
    if (camera) assignCameraTo(camera, target);
    redrawBlankDevices();
    toast((check.owner ? camera ? cameraWord(camera) + ' is on ' + target.name + '.' : '' : target.name + ' added' + (camera ? ' for ' + cameraWord(camera) : '') + '.') + (blankDevice(target.id) ? ' Nothing is sent: ' + target.name + ' isn’t here yet.' : ''));
    // A box said to be somewhere is looked for there now, and kept on the row if it doesn't answer yet.
    if (box && blankDevice(target.id) && box !== target.expect) void takeOverByAddress(target, box);
  }
  function openBoxList(button) {
    const f = blankAdd;
    if (!f) return;
    const label = kindSingular[f.kind] ?? f.kind, plural = kindPlural[f.kind] ?? f.kind;
    const saved = savedNotInList().filter(item => item.kind === f.kind && (item.base || item.address)), found = foundDevices().filter(candidate => candidate.kind === f.kind);
    const current = f.box.trim(), address = item => item.base || item.address;
    const items = [{ value: '', label: 'Not known yet', placeholder: true, chosen: !current },
      ...(saved.length ? [{ group: 'Saved ' + plural + ' that aren’t on Devices' }, ...saved.map(item => ({ value: address(item), label: item.serial, note: address(item), chosen: current === address(item) }))] : []),
      { group: found.length ? 'Found by Discover' : 'Found by Discover: none now' }, ...found.map(candidate => ({ value: candidate.base || candidate.address, label: candidate.name || candidate.serial, note: candidate.base || candidate.address, chosen: current === (candidate.base || candidate.address) }))];
    if (!saved.length && !found.length) items.splice(1, 0, { group: 'No saved ' + label + ' to pick. Type its 10.192 IP.' });
    const combo = button.closest('.hc-box-combo');
    openPickList(combo, items, item => {
      if (!blankAdd) { closePickList(); return; }
      blankAdd.box = item.value;
      closePickList();
      const input = modalLayer.querySelector('[data-blank-add-field="box"]');
      if (input) { input.value = item.value; input.focus(); }
      syncBlankAdd();
    }, { minWidth: combo.getBoundingClientRect().width });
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
    else if (button.dataset.action === 'blank-add-box-list') { if (pickList?.button.contains(button)) closePickList(); else openBoxList(button); }
    else if (button.dataset.action === 'close-modal' && blankAdd) { blankAdd = null; closePickList(); }
  });
  root.addEventListener('keydown', event => {
    if (!blankAdd || !event.target.closest?.('.hc-blank-add-modal')) return;
    if (event.key === 'Escape') { blankAdd = null; closePickList(); return; }
    // Enter in a box adds, as the main button does; the list keys are the list's.
    if (event.key === 'Enter' && !pickList && event.target.matches('input[data-blank-add-field]')) { event.preventDefault(); confirmBlankAdd(); }
    if (event.key === 'ArrowDown' && event.target.matches('[data-blank-add-field="box"]') && !pickList) { event.preventDefault(); openBoxList(modalLayer.querySelector('[data-action="blank-add-box-list"]')); }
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
