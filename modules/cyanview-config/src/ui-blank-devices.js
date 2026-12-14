  // Blank devices: RCPs and RIOs planned for a show before the equipment is there. A blank device has a kind, a
  // number, a name and the LAN IP it will get, and no serial or address, so nothing is ever sent to one. It is a row
  // on the Devices sheet that reads Not here yet. A camera can have one as its Source, and waits there with the
  // cameras that have no controller. When the real controller arrives it takes the blank one over, by its IP typed
  // on the row or from Discover's list, and gets the name, number, LAN IP and cameras that were waiting.
  // Source type on Camera Configuration makes a camera's RIO or RCP this way, numbered after the camera.
  // Declared with var because the sheets, set up before this file runs, ask for them each time they draw.
  var blankDevices = [];
  // Whether the saved plan holds a list at all. A copy that has none writes none, so it can't empty another window's.
  let blankKnown = false;
  function blankDeviceList() { return blankDevices ?? []; }
  function blankDevice(id) { return typeof id === 'string' && id.startsWith('blank-') ? blankDeviceList().find(blank => blank.id === id) ?? null : null; }
  // The controller each blank device became, so a key set up on the blank one still finds it (model.ts).
  var deviceAliases = {};
  function savedAliases() { return deviceAliases && Object.keys(deviceAliases).length ? { ...deviceAliases } : undefined; }
  function savedBlankDevices() { return blankKnown ? blankDeviceList().map(blank => ({ id: blank.id, kind: blank.kind, number: blank.number, name: blank.name, lan: blank.lan, ...(blank.expect ? { expect: blank.expect } : {}) })) : undefined; }
  const blankCameras = id => cameras.filter(camera => camera.device === '' && camera.blankDevice === id);
  // The blank device a camera is waiting on, if it still exists.
  function cameraBlankDevice(camera) { return camera.device === '' && camera.blankDevice ? blankDevice(camera.blankDevice) : null; }
  function restoreBlankDevices(plan) {
    const saved = plan?.blankDevices;
    blankKnown = Array.isArray(saved);
    deviceAliases = plan?.aliases && typeof plan.aliases === 'object' && !Array.isArray(plan.aliases) ? { ...plan.aliases } : {};
    blankDevices = blankKnown ? saved.filter(row => typeof row?.id === 'string' && row.id.startsWith('blank-') && deviceKinds.includes(row.kind)).map(row => ({ id: row.id, kind: row.kind, number: Number(row.number) || 1, name: String(row.name ?? ''), lan: String(row.lan ?? ''), ...(typeof row.expect === 'string' && ipv4(row.expect) ? { expect: row.expect } : {}) })) : [];
  }
  const restoreSavedListsBeforeBlank = restoreSavedLists;
  restoreSavedLists = function(plan) { restoreSavedListsBeforeBlank(plan); restoreBlankDevices(plan); };
  const snapshotPlanBeforeBlank = snapshotPlan;
  snapshotPlan = function(uiState) { const list = savedBlankDevices(), aliases = savedAliases(); return { ...snapshotPlanBeforeBlank(uiState), ...(list ? { blankDevices: list } : {}), ...(aliases ? { aliases } : {}) }; };
  // Another copy's saved list is drawn into this one unless this copy has changed its own since the plan it held.
  function adoptSavedBlankDevices(from, to) {
    const of = plan => JSON.stringify([Array.isArray(plan?.blankDevices) ? plan.blankDevices : [], plan?.aliases ?? {}]);
    if (of(from) === of(to) || from && JSON.stringify([savedBlankDevices() ?? [], savedAliases() ?? {}]) !== of(from)) return;
    restoreBlankDevices(to);
  }

  // ----- Names, numbers and LAN IPs from Defaults -----
  function blankDefaults(kind, number) {
    const row = defaults.devices[kind], name = row?.name ? fillName(row.name, { number }) : '';
    let lan = '';
    if (row?.lan) { const { address, problem } = fillAddress(row.lan, number); if (address && !problem) lan = address + '/' + (row.mask || '16'); }
    return { name: name || (kindSingular[kind] ?? kind) + ' ' + number, lan };
  }
  // Two devices may share a name, and a LAN IP may be typed that another device has: neither is refused, since the
  // other one may be about to change, but both are said. Until Dec 12, 2026 a device that isn't here yet said nothing.
  function sameNamedDevice(name, except) {
    const wanted = String(name ?? '').trim().toLocaleLowerCase(), same = item => item !== except && String(item.name ?? '').trim().toLocaleLowerCase() === wanted;
    return wanted ? devices.find(same) ?? blankDeviceList().find(same) ?? null : null;
  }
  const sameNameNote = (name, other) => name + ' is also the name of ' + (other.serial || 'a planned device');
  function lanOwnerName(address, except) {
    const plain = String(address ?? '').split('/')[0];
    if (!plain) return '';
    const row = lans.find(other => other.device !== except?.id && other.operation !== 'Delete' && String(other.planned ?? '').split('/')[0] === plain);
    if (row) return device(row.device)?.name ?? 'another device';
    return blankDeviceList().find(blank => blank !== except && String(blank.lan ?? '').split('/')[0] === plain)?.name ?? '';
  }
  const blankNumberOwner = (kind, number, except = null) => devices.find(d => kindOf(d) === kind && deviceNumber(d.number) === number) ?? blankDeviceList().find(blank => blank !== except && blank.kind === kind && blank.number === number) ?? null;
  function addBlankDevice(kind, number) {
    const blank = { id: 'blank-' + kind.toLowerCase() + '-' + crypto.randomUUID(), kind, number, ...blankDefaults(kind, number) };
    blankDevices = [...blankDeviceList(), blank];
    blankKnown = true;
    return blank;
  }
  function removeBlankDevice(blank) { blankDevices = blankDeviceList().filter(item => item !== blank); blankKnown = true; }
  function redrawBlankDevices() { renderLans(); renderCameras(); remember(); }

  // ----- The Devices sheet -----
  // A blank device's row is a row of Hubble's sheet like any other (ui-device-grid.js): its number, name, LAN IP and the
  // address of the real box are typed in Hubble's editor, its Cameras are picked in Hubble's list, and what is typed
  // comes back through commitDeviceCell below.
  function blankDeviceRow(blank, columns) {
    const id = esc(blank.id), tip = words => ' data-hubble-tip="' + esc(words) + '"';
    const cell = (column, content, extra = '') => '<td data-device-column="' + column.id + '"' + (column.id === 'remove' ? '' : ' data-hubble-row="' + id + '" data-hubble-column="' + esc(column.id) + '"') + deviceFrozen(column) + extra + '>' + content + '</td>';
    const model = column => blankDeviceCellModel(blank, column.id);
    return '<tr class="hc-device-blank-row" data-device-row="' + id + '" data-device-blank="' + esc(blank.kind) + '">' + columns.map(column => {
      // A value the page refused stays in its cell as it was typed, until it is mended (ui-device-grid.js).
      const refused = deviceRefused.get(blank.id + ':' + column.id);
      if (refused) return cell(column, sheetText(refused.text));
      switch (column.id) {
        case 'name': return cell(column, '<span class="hc-device-name">' + sheetText(blank.name) + '</span>' + (masterBlank() === blank ? '<span class="hc-master-mark" data-hubble-tag data-master-mark>Master</span>' : ''));
        case 'remove': return cell(column, '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-blank-device:' + id + '" type="button" class="hc-row-remove-button" data-action="remove-blank-device" data-id="' + id + '" aria-label="' + esc('Remove ' + blank.name + ' from this list') + '" data-hubble-tip="' + esc('Remove ' + blank.name + '. It isn’t here yet, so nothing is deleted anywhere.') + '">' + icon('trash-2') + '</button>');
        // A box said to be at an address that hasn't answered there yet reads Not answering (0.5.4).
        case 'status': return cell(column, sheetText(model(column).value), blank.expect ? tip('Nothing answers at ' + blank.expect + ' yet. ' + blank.name + ' takes that box over when Refresh all or Discover finds it.') : '');
        // Typing the real controller's address here makes it this device. One that doesn't answer yet is kept, quieter.
        case 'base': return cell(column, sheetText(model(column).value), tip('Type the IP of the real ' + (kindSingular[blank.kind] ?? blank.kind) + ' to make it ' + blank.name));
        // The cameras it will carry, read-only: a camera is given its device in its own row (ui-prep-assign.js).
        case 'cameras': return cell(column, sheetText(deviceCamerasText(blank)), ' data-device-cameras="' + id + '"' + tip(camerasCellReason));
        default: return cell(column, sheetText(model(column)?.value ?? ''));
      }
    }).join('') + '</tr>';
  }
  /** What a blank device's cell holds, for Hubble's sheet. */
  function blankDeviceCellModel(blank, column) {
    switch (column) {
      case 'row': return { value: String(blank.number) };
      case 'name': return { value: blank.name };
      case 'type': return { value: blank.kind, readOnly: true };
      case 'status': return { value: blank.expect ? 'Not answering' : 'Planned', readOnly: true };
      // A box expected at an address shows it in quieter text until it answers.
      case 'base': return { value: blank.expect ?? '', ...(blank.expect ? { inherited: true } : {}), ...(deviceAddBusy ? { disabledReason: 'Looking for a device' } : {}) };
      case 'lan1': return { value: blank.lan };
      case 'cameras': return deviceCamerasCell(blank);
      case 'sync': return { value: 'Waiting', readOnly: true };
      default: return { value: '', readOnly: true };
    }
  }
  // Beside Add on a device Discover found: the blank devices of its kind it could be.
  function blankUseAs(candidate) {
    const kind = deviceKinds.includes(candidate.kind) ? candidate.kind : '', waiting = blankDeviceList().filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number);
    if (!waiting.length) return '';
    return '<select class="hc-use-as" data-hubble-field data-hubble-key="use-as:' + esc(candidate.id) + '" data-use-as="' + esc(candidate.id) + '" aria-label="' + esc('Use ' + (candidate.name || candidate.serial) + ' as') + '"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Use as…</option>' +
      waiting.map(blank => { const count = blankCameras(blank.id).length; return '<option value="' + esc(blank.id) + '">' + esc(blank.name + (count ? ' · ' + count + (count === 1 ? ' camera' : ' cameras') : '')) + '</option>'; }).join('') + '</select>';
  }
  // On the New device row: a device that isn't here yet, of the kind picked, with the next number of that kind.
  function blankAddControl() {
    return '<select class="hc-blank-add" data-hubble-field data-hubble-key="blank-add" data-blank-add aria-label="Plan a device"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Plan a device…</option>' + deviceKinds.map(kind => '<option value="' + esc(kind) + '">' + esc(kindSingular[kind] ?? kind) + '</option>').join('') + '</select>';
  }
  // Devices that aren't here yet can always be added. They were only made in Prep mode from 0.5.1 until 0.6.7, when the
  // user asked to tie a RIO to a camera without turning it on (Dec 4, 2026). Prep mode itself went in 0.9.0
  // (ui-box-clear.js).
  function nextBlankNumber(kind) {
    let number = Math.max(0, ...devices.filter(d => kindOf(d) === kind).map(d => deviceNumber(d.number) ?? 0), ...blankDeviceList().filter(blank => blank.kind === kind).map(blank => blank.number)) + 1;
    while (blankNumberOwner(kind, number) && number < highestNumber) number++;
    return number;
  }
  function renumberBlankDevice(blank, number) {
    const was = blankDefaults(blank.kind, blank.number), now = blankDefaults(blank.kind, number);
    // A name or LAN IP that came from Defaults follows the number. One that was typed stays.
    if (blank.name === was.name) blank.name = now.name;
    if (blank.lan === was.lan) blank.lan = now.lan;
    blank.number = number;
    blankKnown = true;
  }
  const commitDeviceCellBeforeBlank = commitDeviceCell;
  // A box on Devices given the name or the number of a device that isn't here yet is that device (asked Dec 11, 2026:
  // "when we have a camera and its assigned to RCP 1 and we name an RCP that name how do we add the camera to the RCP").
  // Either can come first: the camera and its RCP 1 set up ahead and the box named later, or the box named RCP 1 and
  // the camera given it as its Source.
  function waitingDeviceFor(d, field, text) {
    const kind = kindOf(d), waiting = blankDeviceList().filter(blank => blank.kind === kind);
    if (!waiting.length || !text) return null;
    if (field === 'row') return /^\d{1,3}$/.test(text) ? waiting.find(blank => blank.number === Number(text)) ?? null : null;
    const same = value => String(value ?? '').trim().toLowerCase() === text.toLowerCase();
    const number = numberFromName(defaults.devices[kind]?.name, text);
    return waiting.find(blank => same(blank.name)) ?? (number === null ? null : waiting.find(blank => blank.number === number) ?? null);
  }
  commitDeviceCell = function(id, field, raw) {
    const blank = blankDevice(id), here = blank ? null : device(id);
    if (here && (field === 'name' || field === 'row')) {
      const waiting = waitingDeviceFor(here, field, String(raw ?? '').trim());
      if (waiting) { takeOverHere(waiting, here, field, raw); return; }
    }
    if (!blank) return commitDeviceCellBeforeBlank(id, field, raw);
    const text = String(raw ?? '').trim(), label = kindSingular[blank.kind] ?? blank.kind;
    if (field === 'base') {
      if (text) void takeOverByAddress(blank, text);
      // Emptying it forgets the address the box was expected at.
      else if (blank.expect) { delete blank.expect; blankKnown = true; redrawBlankDevices(); }
      else renderLans();
      return;
    }
    if (field === 'name') {
      if (!text) { refuseDeviceCell(id, field, raw, 'A device needs a name'); return; }
      // A name another device has is kept; its cell says so (deviceCellWarning).
      blank.name = text.slice(0, 160);
    } else if (field === 'row') {
      const number = /^\d{1,3}$/.test(text) ? Number(text) : NaN, other = Number.isInteger(number) && number >= 1 ? blankNumberOwner(blank.kind, number, blank) : null;
      if (!Number.isInteger(number) || number < 1) { refuseDeviceCell(id, field, raw, 'Enter a number from 1 to ' + highestNumber); return; }
      if (other) { refuseDeviceCell(id, field, raw, label + ' ' + number + ' is already ' + other.name); return; }
      renumberBlankDevice(blank, number);
    } else if (field === 'lan1') {
      if (!text) blank.lan = '';
      else {
        const [address, mask = String(defaults.devices[blank.kind]?.mask || '16')] = text.split('/');
        if (!ipv4(address) || !/^\d{1,2}$/.test(mask) || Number(mask) > 32) { refuseDeviceCell(id, field, raw, 'Enter a LAN IP such as 10.20.101.105/16'); return; }
        blank.lan = address + '/' + Number(mask);
        // An address another device has is kept; its cell says so (deviceCellWarning).
      }
    }
    blankKnown = true;
    redrawBlankDevices();
  };
  // Removing one sends its cameras back to the master, as choosing Master RCP for them does.
  function discardBlankDevice(blank) {
    const waiting = blankCameras(blank.id);
    removeBlankDevice(blank);
    for (const camera of waiting) delete camera.blankDevice;
    for (const camera of movingCameras(blank.id)) delete camera.moveTo;
    renamePresetTarget(blank.id, '');
    redrawBlankDevices();
    if (waiting.length) editCameraRoutes(waiting.map(camera => ({ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE })), new Map(cameras.map(camera => [camera.id, camera])), true);
  }

  // ----- A real controller takes a blank one over -----
  let takeoverPending = null;
  // An RCP, a RIO, a Gateway: RCP is said letter by letter.
  const aKind = kind => (kind === 'RCP' ? 'an ' : 'a ') + kind;
  async function takeOverByAddress(blank, address) {
    const label = kindSingular[blank.kind] ?? blank.kind;
    if (deviceAddBusy) { renderLans(); return; }
    // An address the page won't take stays in Base, red, with why under it: no toast (the owner's rule, Dec 14, 2026).
    const refuse = reason => refuseDeviceCell(blank.id, 'base', address, reason);
    if (!ipv4(address)) { refuse('Enter an IP address such as 10.192.1.20'); return; }
    const known = devices.find(d => [d.base, d.address, d.alias].includes(address) || lans.some(row => row.device === d.id && plainAddress(row.current) === address));
    if (known) { refuse(address + ' is already in the list as ' + known.name); return; }
    const other = blankDeviceList().find(item => item !== blank && item.expect === address);
    if (other) { refuse(other.name + ' is already waiting for the box at ' + address); return; }
    // The address is kept at once, so the row shows it while Hubble looks, and stays if nothing answers yet (0.5.4).
    const had = blank.expect;
    blank.expect = address;
    blankKnown = true;
    remember();
    // Nothing answers yet: the address waits on the row, and its Status says so (blankDeviceRow). Nothing failed.
    if (!moduleBridge || moduleBridge.preview) { renderLans(); return; }
    deviceAddBusy = true;
    deviceAddNote = 'Looking for a ' + label + ' at ' + address + '…';
    renderDeviceSheet();
    let candidate = null, note = '', refused = '';
    try {
      candidate = (await moduleBridge.probe(address)).device;
      const existing = devices.find(d => d.serial === candidate.serial);
      if (existing) { refused = address + ' is ' + existing.name + ', which is already in the list'; candidate = null; }
      else if (candidate.kind !== blank.kind) { refused = address + ' is ' + aKind(candidate.kind) + ', and ' + blank.name + ' is ' + aKind(label); candidate = null; }
      else { manualDiscoveries.set(candidate.serial, candidate); mergeDiscoveries(); }
      // A box that answers as something else is not the one expected there.
      if (!candidate) { if (had) blank.expect = had; else delete blank.expect; remember(); }
    } catch (error) {
      // Nothing answers there yet: the address waits on the row for the box (0.5.4).
      note = 'Nothing answers at ' + address + ' yet. ' + blank.name + ' takes that box over when Refresh all or Discover finds it.';
    }
    deviceAddBusy = false;
    // Said where it was typed: a box that is not this one is the Base cell red with why, and nothing answering yet is
    // the add row's note and the row's Status. No toast.
    deviceAddNote = note;
    if (refused) refuse(refused); else renderLans();
    if (candidate) await takeOver(blank, candidate.id);
  }
  // Adds the real controller, then asks about cameras it already holds before anything of the blank one is put on it.
  async function takeOver(blank, candidateId) {
    if (!blankDeviceList().includes(blank) || deviceAddBusy) return;
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(candidateId); }
    catch (error) { failureToast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    if (added.kind !== blank.kind) { failureToast(added.name + ' was added as ' + aKind(added.kind) + '. ' + blank.name + ' is still waiting for ' + aKind(blank.kind) + '.'); renderLans(); return; }
    // The box this name was on before finds its cameras (ui-box-off-name.js).
    const own = reclaimNameCameras(blank, added);
    const held = cameras.filter(camera => camera.device === added.id && camera.elementKey && !own.has(camera));
    if (!held.length) { finishTakeOver(blank, added); return; }
    takeoverPending = { blank: blank.id, device: added.id };
    reviewTakeoverCameras(blank, added, held);
  }
  // The box is on Devices already, so nothing is added and Cancel leaves it there.
  // From a Name or # typed on the box: one it can't take now stays in that cell, red, with why (no toast).
  function takeOverHere(blank, d, field = '', raw = '') {
    if (deviceBusy(d.id) || deviceAddBusy) { const why = d.name + ' is busy. Try again when its send is done.'; if (field) refuseDeviceCell(d.id, field, raw, why); else renderLans(); return; }
    reclaimNameCameras(blank, d);
    const held = cameras.filter(camera => camera.device === d.id && camera.elementKey && (camera.foreign || importedCamera(camera)));
    if (!held.length) { finishTakeOver(blank, d); return; }
    takeoverPending = { blank: blank.id, device: d.id, here: true };
    reviewTakeoverCameras(blank, d, held);
  }
  function reviewTakeoverCameras(blank, d, held) {
    const label = kindSingular[blank.kind] ?? blank.kind, count = held.length, noun = count === 1 ? 'camera' : 'cameras';
    const rows = held.slice().sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).map(camera => '<div><span class="hc-mono">' + esc(camera.number) + '</span><b>' + esc(camera.name || 'Camera') + '</b><span>' + esc(importedCamera(camera) ? 'A copy from another controller' : cameraModelName(camera)) + '</span><span class="hc-mono">' + esc(camera.ip || '') + '</span></div>').join('');
    const waiting = blankCameras(blank.id), brings = [blank.name + '’s name', 'number', ...(blank.lan ? ['LAN IP'] : []), ...(waiting.length ? [waiting.length === 1 ? 'Camera ' + waiting[0].number : waiting.length + ' cameras'] : [])];
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review" aria-label="Cameras already on this ' + esc(label) + '"><div class="hc-modal-head"><div><h3>This ' + esc(label) + ' already has ' + count + ' ' + noun + ' on it</h3><p>' + esc(d.serial + ' at ' + (d.address || d.base) + ' is about to become ' + blank.name + '.') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel-takeover" data-action="cancel-takeover" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras">' + rows + '</div><p class="hc-takeover-note"><b>Clear them</b> deletes ' + (count === 1 ? 'this camera' : 'these ' + count + ' cameras') + ' from the ' + esc(label) + '.<br><b>Keep them</b> leaves ' + (count === 1 ? 'it' : 'them') + ' on the ' + esc(label) + ' and lists ' + (count === 1 ? 'it' : 'them') + ' under Not set up by Hubble on Configuration.<br>Either way the ' + esc(label) + ' takes ' + esc(brings.slice(0, -1).join(', ') + (brings.length > 1 ? ' and ' : '') + brings.at(-1)) + ', which wait under Not sent.</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-takeover">Cancel</button><button class="hc-button" data-hubble-button="quiet" data-action="keep-takeover-cameras">Keep them</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-action="clear-takeover-cameras">Clear them</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="keep-takeover-cameras"]').focus();
  }
  function cameraModelName(camera) { return String(camera.modelLabel || camera.model || ''); }
  // The real controller gets the blank one's number, name and LAN IP, and its cameras get it as their Source.
  function finishTakeOver(blank, d) {
    const waiting = blankCameras(blank.id), label = kindSingular[blank.kind] ?? blank.kind;
    const wasMaster = masterBlank() === blank;
    removeBlankDevice(blank);
    for (const camera of waiting) delete camera.blankDevice;
    // Keys set up on the blank device find the real one from now on.
    deviceAliases = { ...deviceAliases, [blank.id]: d.id };
    renamePresetTarget(blank.id, d.id);
    const other = numberTaken(d, blank.number);
    if (other) failureToast(label + ' ' + blank.number + ' is already ' + other.name + ', so ' + d.serial + ' keeps number ' + d.number + '.');
    else d.number = blank.number;
    d.name = blank.name;
    orderByNumber();
    syncFilter();
    renderLans();
    renderCameras();
    remember();
    // The LAN IP goes in as an address change, which waits under Not sent like any other.
    if (blank.lan && plainAddress(deviceNetwork(d).lan[0]?.planned) !== plainAddress(blank.lan)) commitDeviceCellBeforeBlank(d.id, 'lan1', blank.lan);
    // Cameras that stayed on a device that is here until this one arrived move to it now (0.5.4).
    const moving = movingCameras(blank.id);
    for (const camera of moving) delete camera.moveTo;
    if (waiting.length || moving.length) editCameraRoutes([...waiting, ...moving].map(camera => ({ rowId: camera.id, columnId: 'source', value: d.id })), new Map(cameras.map(camera => [camera.id, camera])), true);
    // The master was waiting for this one: it is the master now, and the cameras that follow it take it as their Source.
    if (wasMaster) setMaster(d.id, masterMoves(d.id));
    // REMI that was set ahead for this device, or for cameras that now have a Source that is here.
    applyPresets();
    toast(d.serial + ' is now ' + d.name + '.' + (waiting.length || moving.length || blank.lan ? ' What it needs waits under Not sent.' : ''));
  }
  function settleTakeover(answer) {
    const pending = takeoverPending, blank = pending && blankDevice(pending.blank), d = pending && device(pending.device);
    takeoverPending = null;
    closePageDialog();
    if (!pending || !d) return;
    // Cancel takes the controller back off the list. Nothing was sent to it, and the blank device still waits, no longer
    // expecting that box, so Refresh all doesn't ask again.
    if (answer === 'cancel' || !blank) {
      if (pending.here) renderLans();
      else if (answer === 'cancel') {
        if (blank?.expect && [d.base, d.address, d.alias].includes(blank.expect)) { delete blank.expect; blankKnown = true; }
        removeManagedDevice(d.id);
      }
      return;
    }
    if (answer === 'clear') { void Promise.resolve(clearDeviceCameras(d.id, pending.here ? 'outside' : 'all')).finally(() => { if (blankDeviceList().includes(blank) && device(d.id)) finishTakeOver(blank, d); }); return; }
    finishTakeOver(blank, d);
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'remove-blank-device') { const blank = blankDevice(button.dataset.id); if (blank) discardBlankDevice(blank); }
    else if (action === 'cancel-takeover') settleTakeover('cancel');
    else if (action === 'keep-takeover-cameras') settleTakeover('keep');
    else if (action === 'clear-takeover-cameras') settleTakeover('clear');
    else if (action === 'confirm-leave-rio') { const camera = cameras.find(row => row.id === button.dataset.camera); closePageDialog(); if (camera) editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE }], new Map(cameras.map(row => [row.id, row])), true); }
  });
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName === 'SELECT' && select.hasAttribute('data-blank-add')) {
      const kind = select.value;
      if (!deviceKinds.includes(kind)) return;
      if (blankDeviceList().length >= 128) { failureToast('A project holds 128 planned devices at most. Remove one to plan another.'); renderLans(); return; }
      // Which camera it is for, its number, name, LAN IP and box are asked first (ui-prep-assign.js).
      select.value = '';
      openBlankAddDialog(kind);
      return;
    }
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs) return;
    const blank = blankDevice(select.value);
    if (blank) void takeOver(blank, select.dataset.useAs);
  });

  // ----- Controller type on Configuration -----
  // A camera's controller is two cells: Type (RIO, RCP, Master or Not set) and Device, which one. Both can be changed
  // at any time (asked Dec 11, 2026: "we need to be able to set if its a RIO or on an RCP or on the master. and also be
  // able to change it"). A new camera starts as Not set.
  // - RIO gives the camera a RIO of its own, numbered after it: the one in Devices with that number, or else a planned
  //   one made from Defaults. A camera that already has a RIO keeps it. Device can then name any RIO, one that already
  //   carries a camera too: a RIO can carry several.
  // - RCP puts it on an RCP or Gateway that is chosen in Device, since those are shared. The only one besides the
  //   master is chosen at once. Otherwise the camera says RCP and its Device waits to be chosen (wantedKind), and when
  //   one cell was changed by hand the Device list opens on it.
  // - Master puts it on the project's Master RCP, and it follows when that changes.
  // - Not set takes the camera off its device, and so do Delete, Backspace and Cut on Type or Device. One its device
  //   holds stays in the sheet with no controller, and deleting it there waits under Not sent (takeOffController).
  // It was a list until 0.5.0, then a switch with three sides until Configuration, where every choice is a drop-down.
  const sourceTypeNames = { master: 'Master', RIO: 'RIO', RCP: 'RCP', Gateway: 'Gateway' };
  const sourceTypeLabel = type => type ? sourceTypeNames[type] ?? type : 'Not set';
  // The word each choice carries, which is also what its cell holds, copies and lists.
  const sourceTypeWord = type => type === 'master' ? 'Master' : type || 'Not set';
  // The device a camera is on, here or not yet.
  function cameraOwnDevice(camera) { return cameraBlankDevice(camera) ?? device(wantedRoute(camera).source) ?? null; }
  const ownDeviceKind = own => own ? (blankDeviceList().includes(own) ? own.kind : kindOf(own)) : '';
  const ownDeviceNumber = own => blankDeviceList().includes(own) ? own.number : deviceNumber(own.number);
  // The kind a camera with no device was given, which its Device then waits on.
  const wantedKinds = ['RCP'];
  function cameraSourceType(camera) {
    const own = cameraOwnDevice(camera);
    if (camera.followMaster === true && (!own || own.id === masterController()?.id)) return 'master';
    return ownDeviceKind(own) || (camera.device === '' && wantedKinds.includes(camera.wantedKind) ? camera.wantedKind : '');
  }
  function sourceTypeChoices(camera) {
    const type = cameraSourceType(camera), offered = ['RIO', 'RCP', 'master', ''];
    return [...offered, ...(type && !offered.includes(type) ? [type] : [])].map(value => ({ value: sourceTypeWord(value), label: sourceTypeLabel(value) }));
  }
  // What a typed or pasted cell means. Emptying the cell is Not set.
  function sourceTypeTarget(text) {
    if (text === 'rio') return 'RIO';
    if (text === 'rcp') return 'RCP';
    if (['master', 'master rcp'].includes(text)) return 'master';
    if (['', 'none', 'not set', 'not assigned', 'neither', 'off'].includes(text)) return '';
    return text === 'gateway' ? 'Gateway' : undefined;
  }
  // The RCPs and Gateways a camera whose Type is RCP could go on, the project's master apart: Master is how a camera
  // goes there and follows it.
  const sharedControllers = camera => orderedDevices().filter(d => canBeMaster(d) && d.id !== masterController()?.id && d.id !== wantedRoute(camera).source);
  // The camera whose Device list should open once the sheet is drawn: its Type was set to RCP and there is more than
  // one to choose from (editCameraRoutes opens it when that was the only cell changed).
  let deviceListWanted = '';
  // Takes the camera off a blank device, and removes the device if that leaves it with no camera.
  function leaveBlankDevice(camera) {
    const blank = cameraBlankDevice(camera);
    delete camera.blankDevice;
    // A planned device that still reads as Defaults made it goes with its last camera. One whose name, LAN IP or box
    // was typed is kept, planned, with no camera: what was typed is not thrown away (Dec 12, 2026). ⌘Z puts it back:
    // the edit's step keeps it (`planned`, further down).
    if (blank && plannedSpare(blank)) removeBlankDevice(blank);
  }
  const plannedSpare = blank => !blankCameras(blank.id).length && !blankEdited(blank);
  function blankEdited(blank) {
    const made = blankDefaults(blank.kind, blank.number);
    return blank.name !== made.name || String(blank.lan ?? '') !== String(made.lan ?? '') || !!blank.expect;
  }
  function setSourceType(camera, type) {
    const own = cameraOwnDevice(camera), current = cameraSourceType(camera), number = Number(camera.number), sent = !!(camera.elementKey || camera.createState);
    if (type === current || type === 'Gateway') return false;
    if (type === '') {
      // A camera its device holds comes off it as a step of its own (takeOffController, from editCameraRoutes).
      if (sent) return false;
      leaveBlankDevice(camera);
      delete camera.followMaster;
      delete camera.wantedKind;
      if (camera.device !== '') stageRoute(camera, 'source', '');
      return true;
    }
    if (type === 'master') {
      // A device that is here is asked about first, since the camera moves off it. With no Master RCP chosen the
      // camera comes off its device and has no controller until one is (takeOffController). From Dec 12 to Dec 14,
      // 2026 that was refused in a toast, and before that the question was asked and its answer refused.
      if (own && !blankDeviceList().includes(own) && own.id !== masterController()?.id) { reviewLeaveDevice(camera, own); return false; }
      leaveBlankDevice(camera);
      delete camera.wantedKind;
      camera.followMaster = true;
      const master = masterController();
      if (master) stageRoute(camera, 'source', master.id);
      return true;
    }
    if (type === 'RCP') {
      const others = sharedControllers(camera), planned = blankDeviceList().filter(blank => ['RCP', 'Gateway'].includes(blank.kind) && blank.id !== camera.blankDevice);
      // The only one there is besides the master is the one meant.
      if (others.length === 1 && !planned.length) {
        leaveBlankDevice(camera);
        delete camera.followMaster;
        delete camera.wantedKind;
        stageRoute(camera, 'source', others[0].id);
        placeOnMaster(camera);
        return true;
      }
      deviceListWanted = camera.id;
      // A camera on a device stays there until another is chosen in Device, whose list opens for RCPs.
      if (sent) { controllerListKind.set(camera.id, 'RCP'); return false; }
      leaveBlankDevice(camera);
      delete camera.followMaster;
      if (camera.device !== '') stageRoute(camera, 'source', '');
      camera.wantedKind = 'RCP';
      return true;
    }
    const label = kindSingular[type] ?? type;
    if (!Number.isInteger(number) || number < 1 || number > highestNumber) { toast('Give ' + (camera.name || 'the camera') + ' a number from 1 to ' + highestNumber + ' first. Its ' + label + ' is numbered after it.'); return false; }
    const real = devices.find(d => kindOf(d) === type && deviceNumber(d.number) === number);
    if (real) { leaveBlankDevice(camera); delete camera.followMaster; delete camera.wantedKind; stageRoute(camera, 'source', real.id); return true; }
    if (sent) { toast('Camera ' + camera.number + ' is already on ' + controllerName(camera.device) + '. Choose its ' + label + ' in Device once the ' + label + ' is in Devices.'); controllerListKind.set(camera.id, type); deviceListWanted = camera.id; return false; }
    const waiting = blankDeviceList().find(item => item.kind === type && item.number === number);
    const blank = waiting ?? addBlankDevice(type, number);
    if (cameraBlankDevice(camera) !== blank) leaveBlankDevice(camera);
    delete camera.followMaster;
    delete camera.wantedKind;
    if (camera.device !== '') stageRoute(camera, 'source', '');
    camera.blankDevice = blank.id;
    presetAutoMaster(camera);
    return true;
  }
  function reviewLeaveDevice(camera, own) {
    const master = masterController(), kind = kindSingular[kindOf(own)] ?? kindOf(own);
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review" aria-label="Take the camera off its ' + esc(kind) + '"><div class="hc-modal-head"><div><h3>Take camera ' + esc(camera.number) + ' off ' + esc(own.name) + '?</h3><p>' + esc(own.name) + ' is ' + esc(aKind(kind)) + ' that is here.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><p class="hc-master-review-line">' + esc(camera.name || 'The camera') + '’s Device becomes the Master RCP' + (master ? ', which is ' + esc(master.name) : ', which isn’t chosen yet: the camera has no controller until it is') + '. ' + esc(own.name) + ' stays on Devices.</p><p class="hc-master-review-line">' +
        (master ? (ui.sendMode === 'Auto send' ? 'The move waits under Not sent until you press Send, also in Auto send: a move between controllers is never sent on its own.' : 'The move waits under Not sent until you press Send.')
          : (ui.sendMode === 'Auto send' ? 'Deleting it from ' + esc(own.name) + ' waits under Not sent until you press Send, also in Auto send.' : 'Deleting it from ' + esc(own.name) + ' waits under Not sent until you press Send.')) + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-leave-rio" data-camera="' + esc(camera.id) + '">Take it off the ' + esc(kind) + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-leave-rio"]').focus();
  }

  // ----- Taking a camera off its controller (Dec 14, 2026) -----
  // Asked with "this is the camera configuration i should just be able to delete". Not set in Type or Device, and
  // Delete, Backspace or Cut on either cell, take a camera off its controller: it stays in the sheet as Not set, with
  // everything it was set to, and counts under "need a controller". Until then a camera its device held could move
  // or be deleted but not be nowhere, and a toast said so.
  // - A camera never sent only loses its Source (setSourceType, editCameraRoutes).
  // - A camera its device holds becomes two rows. The project's camera is a new row with no controller, as when its
  //   device is removed (cameraWithoutDevice): its settings, and where its REMI went, are kept for the device it is
  //   given next. The one on the device leaves the sheets and waits under Not sent to be deleted there, with its REMI
  //   copies, as a camera deleted while its controller is off does (leaveBehind). It names the project's row and how
  //   that row was left (`takenOff`). Nothing reaches the device until Send is pressed, also in Auto send, so the
  //   device never loses a camera the plan still has, and never keeps one the plan has dropped without saying so.
  // - ⌘Z, or Cancel on that delete under Not sent, puts the camera back on its device while the project's row is
  //   as it was left. Once that row was changed or given a device, Cancel leaves the one on the device outside the
  //   project, listed under Not set up by Hubble, as cancelling the delete behind a move does.
  // - Given its own device again while it is as it was left, the camera is back on it, as after Cancel. Given another
  //   device, or its own after it was changed, the project's row is a new camera there and the old one is still
  //   deleted: deletes go first, so the same device takes it back under the same number.
  // - What can't come off right now is not a toast: its cell is marked with why until it can (takeOffBlock).
  const onController = camera => !!(camera.elementKey || camera.createState);
  // The cells whose camera couldn't come off its controller when asked, by camera: { field, why }.
  const refusedRoutes = new Map();
  /** Why a camera can't come off its controller right now, or ''. */
  function takeOffBlock(camera) {
    if (camera.deleting) return 'Camera ' + camera.number + ' is being deleted.';
    if (camera.jobs || queuedSends.has(camera) || movesInFlight.has(camera)) return 'Camera ' + camera.number + ' is being sent. Take it off ' + controllerName(camera.device) + ' once that has finished.';
    // A create that was never confirmed: there is nothing known on the device to delete.
    if (!camera.elementKey) return 'Hubble can’t tell whether camera ' + camera.number + ' reached ' + controllerName(camera.device) + '. Press Refresh all, then take it off.';
    return '';
  }
  /** What a cell that was refused says, while its reason still holds. */
  function refusedRoute(camera, field) {
    const refused = refusedRoutes.get(camera.id);
    if (!refused || refused.field !== field) return '';
    const why = onController(camera) && !camera.leftBehind ? takeOffBlock(camera) : '';
    if (!why) refusedRoutes.delete(camera.id);
    return why;
  }
  /** What the Cameras line says of the cameras that couldn't come off their device when asked. */
  function refusedRoutesLine() {
    const held = cameras.filter(camera => refusedRoutes.has(camera.id) && refusedRoute(camera, refusedRoutes.get(camera.id).field));
    return held.length === 1 ? 'Camera ' + held[0].number + ' can’t come off ' + controllerName(held[0].device) + ' yet' : held.length ? held.length + ' cameras can’t come off their device yet' : '';
  }
  // How the project's row reads, to tell whether it was changed since the camera came off.
  const takenOffSettings = row => JSON.stringify(Object.entries(cameraDraftSnapshot([row])[0].values).sort(([a], [b]) => a.localeCompare(b)));
  // A sheet's selection is by row, and the row under it is another one now. Hubble's sheet drops a selection whose row
  // has gone, so the same cell of the new row is chosen again once the sheet is drawn (showFollowedRows).
  let followedRows = [];
  function followCameraRow(from, to) {
    for (const [id, address] of cameraAddresses) if (address.rowId === from || address.columnId === from) followedRows.push({ id, address: { ...address, ...(address.rowId === from ? { rowId: to } : { columnId: to }) } });
  }
  function showFollowedRows() {
    const follows = followedRows;
    followedRows = [];
    if (!follows.length) return;
    // After Hubble's sheet has read its rows again, which it does once the edit or the step it reported returns.
    setTimeout(() => {
      for (const { id, address } of follows) for (const [table, sheet] of cameraSheets) if (table.dataset.cameraDevice === id && table.isConnected) sheet.controls?.select?.(address, address, { focus: false });
    }, 0);
  }
  /**
   * Takes a camera its device holds off that device. `follow` leaves it following the project's Master RCP, which isn't
   * chosen. `row` is the project's row from the last time, when a step is done again. Returns both rows.
   */
  function takeOffController(camera, follow = false, row = null) {
    const index = cameras.indexOf(camera);
    if (!row) {
      row = cameraWithoutDevice(camera, '');
      for (const field of ['wasOn', 'wantedKind', 'waitingFields', 'followMaster', 'removedHere']) delete row[field];
      // Its lists are its own: the row on the device keeps the ones it had.
      for (const [field, value] of Object.entries(row)) if (value && typeof value === 'object' && !(value instanceof Set)) row[field] = copyPresentation(value);
      if (follow) row.followMaster = true;
    }
    const kept = { ...(camera.routeDraft ? { routeDraft: camera.routeDraft } : {}), ...(camera.waitingFields ? { waitingFields: camera.waitingFields } : {}) };
    cameras.splice(index, 1, row, camera);
    leaveBehind(camera);
    delete camera.waitingFields;
    camera.takenOff = { row: row.id, settings: takenOffSettings(row), ...kept };
    queuedSends.delete(camera);
    refusedRoutes.delete(camera.id);
    followCameraRow(camera.id, row.id);
    routeTreeMemo = null;
    return { camera, row };
  }
  /** The project's row of a camera taken off its device, while it is still as it was left. */
  function takenOffRow(camera) {
    const row = camera.takenOff && cameras.find(item => item.id === camera.takenOff.row);
    return row && row.device === '' && !row.jobs && !row.deleting && takenOffSettings(row) === camera.takenOff.settings ? row : null;
  }
  /** The row its device still holds, for a project's row that is as it was left when it came off. */
  const takenOffFrom = row => cameras.find(camera => camera.takenOff?.row === row.id && canPutBack(camera)) ?? null;
  const canPutBack = camera => cameras.includes(camera) && !!camera.leftBehind && !!camera.takenOff && !camera.jobs && !camera.deleting && !queuedSends.has(camera) && !!device(camera.device) && !!takenOffRow(camera);
  const canTakeOffAgain = ({ camera, row }) => cameras.includes(camera) && !cameras.includes(row) && !camera.leftBehind && !camera.removeStaged && onController(camera) && !takeOffBlock(camera);
  /** Puts a camera taken off its device back on it, in place of the project's row. */
  function putBackOnController(camera) {
    const row = takenOffRow(camera), { routeDraft, waitingFields: waiting } = camera.takenOff;
    cameras = cameras.filter(item => item !== camera);
    cameras.splice(cameras.indexOf(row), 1, camera);
    for (const field of ['removeStaged', 'leftBehind', 'takenOff']) delete camera[field];
    if (routeDraft) camera.routeDraft = routeDraft;
    if (waiting) camera.waitingFields = waiting;
    routeErrors.delete(camera.id);
    if (camera.result === 'Error') camera.result = camera.pending ? 'Pending' : 'In sync';
    followCameraRow(row.id, camera.id);
    routeTreeMemo = null;
    return { camera, row };
  }
  /** Cancel on the delete behind cameras taken off their devices: each is back on its device, as one step to undo. */
  function putBackCameras(rows, sheetId) {
    const entries = rows.filter(canPutBack).map(putBackOnController);
    if (entries.length) recordCameraHistory(sheetId, { kind: 'taken-off', off: false, entries });
    showFollowedRows();
    return entries.length;
  }
  // ⌘Z and ⇧⌘Z. A step that also changed cameras never sent carries their cells, and does both or neither.
  const historyStepBeforeTakeOff = cameraHistoryStep;
  cameraHistoryStep = function(id, direction) {
    const history = cameraHistory(id), forward = direction === 'redo', from = history[forward ? 'redo' : 'undo'], to = history[forward ? 'undo' : 'redo'];
    const entry = from.at(-1);
    if (entry?.kind !== 'taken-off') return historyStepBeforeTakeOff(id, direction);
    const off = forward === entry.off;
    if (!entry.entries.every(item => off ? canTakeOffAgain(item) : canPutBack(item.camera))) { toast('This camera has changed since the edit; its current settings are retained'); return; }
    if (entry.patches?.length) {
      const cells = { kind: 'cells', patches: entry.patches };
      from[from.length - 1] = cells;
      historyStepBeforeTakeOff(id, direction);
      const done = from.at(-1) !== cells;
      if (done) to.pop(); else from.pop();
      from.push(entry);
      if (!done) return;
    }
    for (const item of entry.entries) { if (off) takeOffController(item.camera, false, item.row); else putBackOnController(item.camera); }
    from.pop();
    to.push(entry);
    renderLans();
    renderCameras();
    showFollowedRows();
    schedulePendingSends();
    remember();
  };

  // ----- ⌘Z and the planned devices an edit made or removed (Dec 14, 2026) -----
  // Type makes a camera's planned RIO, Plan an RCP its planned RCP, and Type removes the planned device a camera
  // leaves when Defaults made it and no camera is left on it (leaveBlankDevice). The sheet's step held the camera's
  // cells only, so ⌘Z after Type → Not set, Master, RCP or RIO gave the camera back a device that was gone: Type and
  // Device stayed Not set, the row was not back on Devices, and nothing said so. A step now also holds the planned
  // devices its edit removed and made, as they were: `planned: { gone, made }`, each { blank, index }.
  // - ⌘Z puts back the ones the edit removed, with their name, number, LAN IP and box address, and takes away the
  //   ones it made. ⇧⌘Z does the reverse. Before this, ⌘Z after Type → RIO left the RIO it made on Devices with no
  //   camera, where it then held the number against the one ⌘Z should bring back.
  // - One that has a camera, or whose name, LAN IP or box was typed since, is never taken away: the rule a camera
  //   leaving it follows (plannedSpare). Nor is one the project's master or another camera's REMI names by then.
  // - One can't come back while another planned device of its kind has its number: making it would have used that
  //   one. The step is refused and says so, and nothing of it is done.
  // Device alone never removes a planned device, so its steps hold none.
  const editCameraRoutesBeforePlanned = editCameraRoutes;
  editCameraRoutes = function(edits, cameraById, hold = false) {
    const before = blankDeviceList(), tops = new Map([...cameraHistories].map(([id, history]) => [id, history.undo.at(-1)]));
    const result = editCameraRoutesBeforePlanned(edits, cameraById, hold);
    const now = blankDeviceList();
    const gone = before.map((blank, index) => ({ blank: { ...blank }, index })).filter(item => !now.some(blank => blank.id === item.blank.id));
    const made = now.map((blank, index) => ({ blank: { ...blank }, index })).filter(item => !before.some(blank => blank.id === item.blank.id));
    if (!gone.length && !made.length) return result;
    // The steps this edit recorded, newest first, on whichever sheets it changed cameras of.
    const steps = [];
    for (const [id, history] of cameraHistories) for (let at = history.undo.length - 1; at >= 0 && history.undo[at] !== tops.get(id); at--) steps.push(history.undo[at]);
    // Each device goes with the step that holds the camera that left it, or was given it.
    const stepOf = (side, id) => steps.find(step => step.patches?.some(patch => patch[side].values.blankDevice === id));
    for (const item of gone) { const step = stepOf('before', item.blank.id); if (step) ((step.planned ??= { gone: [], made: [] }).gone).push(item); }
    for (const item of made) { const step = stepOf('after', item.blank.id); if (step) ((step.planned ??= { gone: [], made: [] }).made).push(item); }
    return result;
  };
  // Whether anything but its own cameras names a planned device: the project's master, a camera that moves to it
  // when it arrives, or REMI set ahead. A step never takes such a device away.
  const plannedNamed = blank => masterBlank() === blank || cameras.some(camera => camera.moveTo === blank.id || presetOf(camera).master === blank.id || presetOf(camera).to.includes(blank.id));
  const historyStepBeforePlanned = cameraHistoryStep;
  cameraHistoryStep = function(id, direction) {
    const history = cameraHistory(id), forward = direction === 'redo', from = history[forward ? 'redo' : 'undo'];
    const entry = from.at(-1);
    if (!entry?.planned) return historyStepBeforePlanned(id, direction);
    const back = entry.planned[forward ? 'made' : 'gone'].filter(item => !blankDevice(item.blank.id)), away = entry.planned[forward ? 'gone' : 'made'];
    for (const { blank } of back) {
      // Another planned one only: a planned RCP may share its number with an RCP that is here (Plan an RCP).
      const other = blankDeviceList().find(item => item.kind === blank.kind && item.number === blank.number);
      if (other && !away.some(item => item.blank.id === other.id)) { toast('Devices has ' + aKind(kindSingular[blank.kind] ?? blank.kind) + ' ' + blank.number + ' again, so this can’t be ' + (forward ? 'redone' : 'undone')); return; }
    }
    // They are back before the cameras' cells are, so no camera names a device that isn't there, drawn or saved.
    const list = blankDeviceList(), known = blankKnown;
    if (back.length) {
      const next = [...list];
      for (const item of [...back].sort((a, b) => a.index - b.index)) next.splice(Math.min(item.index, next.length), 0, { ...item.blank });
      blankDevices = next;
      blankKnown = true;
    }
    historyStepBeforePlanned(id, direction);
    // The cells were refused, as when a camera has changed since: the devices are as they were too.
    if (from.at(-1) === entry) { blankDevices = list; blankKnown = known; return; }
    for (const item of away) {
      const blank = blankDevice(item.blank.id);
      if (!blank || !plannedSpare(blank) || plannedNamed(blank)) continue;
      // As it is now, for the next time it comes back.
      item.index = blankDeviceList().indexOf(blank);
      item.blank = { ...blank };
      removeBlankDevice(blank);
    }
    redrawBlankDevices();
  };

  // ----- Renumbering a camera whose RIO or RCP is numbered after it -----
  // The device keeps its number unless you say so: its name and LAN IP come from that number, so changing it
  // re-addresses the device. Asked once for everything renumbered in one edit.
  let rioRenumbers = [];
  const applyCameraGridEditsBeforeBlank = applyCameraGridEdits;
  applyCameraGridEdits = function(edits, cameraById) {
    const numbered = [...new Set(edits.filter(edit => edit.columnId === 'number').map(edit => cameraById.get(edit.rowId)).filter(Boolean))].map(camera => ({ camera, was: Number(camera.number) }));
    const result = applyCameraGridEditsBeforeBlank(edits, cameraById);
    const moves = [];
    for (const { camera, was } of numbered) {
      const now = Number(camera.number), own = cameraOwnDevice(camera), kind = ownDeviceKind(own), rio = ['RIO', 'RCP'].includes(kind) && cameraSourceType(camera) !== 'master' ? own : null, blank = !!rio && blankDeviceList().includes(rio);
      if (!rio || now === was || !Number.isInteger(now) || now < 1 || now > highestNumber || moves.some(move => move.rio === rio)) continue;
      // Only a device still numbered after the camera follows it, and only to a number no other of its kind has.
      if (ownDeviceNumber(rio) !== was) continue;
      // An RCP is the camera's own only when this is the one camera on it and it isn't the master: an RCP holding
      // several cameras is not numbered after any one of them.
      if (kind === 'RCP' && (rio.id === masterRcp.id || cameras.filter(row => !importedCamera(row) && cameraOwnDevice(row) === rio).length !== 1)) continue;
      if (blank ? blankNumberOwner(kind, now, rio) : numberTaken(rio, now) ?? blankDeviceList().find(item => item.kind === kind && item.number === now)) continue;
      moves.push({ rio, blank, kind, from: was, to: now });
    }
    if (moves.length) reviewRioRenumber(moves);
    return result;
  };
  function reviewRioRenumber(moves) {
    rioRenumbers = moves;
    const one = moves.length === 1, lanOf = move => move.blank ? plainAddress(move.rio.lan) : plainAddress(deviceNetwork(move.rio).lan[0]?.planned);
    const kinds = [...new Set(moves.map(move => move.kind))], what = kinds.length === 1 ? kinds[0] : 'device', whats = kinds.length === 1 ? kinds[0] + 's' : 'devices';
    const lines = moves.map(move => {
      const next = blankDefaults(move.kind, move.to), was = blankDefaults(move.kind, move.from), name = move.rio.name === was.name ? next.name : move.rio.name;
      const lan = lanOf(move), follows = !!lan && lan === plainAddress(was.lan) && !!next.lan;
      return '<div><span class="hc-mono">' + move.from + ' → ' + move.to + '</span><b>' + esc(move.rio.name) + (name !== move.rio.name ? ' becomes ' + esc(name) : ' keeps its name') + '</b><span class="hc-mono">' + (follows ? esc(lan + ' → ' + plainAddress(next.lan)) : lan ? esc(lan) + ' stays' : '') + '</span></div>';
    }).join('');
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review" aria-label="Renumber the ' + esc(what) + ' too"><div class="hc-modal-head"><div><h3>Renumber ' + (one ? 'its ' + esc(what) : 'their ' + esc(whats)) + ' too?</h3><p>' + (one ? 'This camera’s ' + esc(what) + ' is numbered after it.' : 'These cameras’ ' + esc(whats) + ' are numbered after them.') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras hc-rio-renumbers">' + lines + '</div><p class="hc-takeover-note">A device’s name and LAN IP from Defaults follow its number. ' + (moves.some(move => !move.blank) ? 'One that is here gets its new address as a change that waits under Not sent.' : 'Nothing is sent: ' + (one ? 'this ' + esc(what) + ' isn’t' : 'these ' + esc(whats) + ' aren’t') + ' here yet.') + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Leave ' + (one ? 'it' : 'them') + '</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-rio-renumber">Renumber</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-rio-renumber"]').focus();
  }
  root.addEventListener('click', event => {
    if (!event.target.closest('button[data-action="confirm-rio-renumber"]')) return;
    const moves = rioRenumbers;
    rioRenumbers = [];
    closePageDialog();
    for (const move of moves) {
      if (move.blank) { if (blankDeviceList().includes(move.rio) && !blankNumberOwner(move.kind, move.to, move.rio)) renumberBlankDevice(move.rio, move.to); }
      else if (device(move.rio.id) && !numberTaken(move.rio, move.to)) renumberDevice(move.rio, move.to);
    }
    redrawBlankDevices();
  });

  // ----- REMI set ahead -----
  // A camera's REMI can be set before the devices are there: which RCP it goes through and which RCPs get it. For a
  // camera that waits on a blank device, all of it is kept on the camera as `preset` ({ master, to, auto }). For a camera
  // on a controller that is here, only what names a blank device is. Nothing is staged or sent for a preset. When a
  // blank device is taken over, its id in every preset becomes the real controller's, and each camera that has a real
  // Source by then gets what was set for it as ordinary changes that wait under Not sent.
  let applyingPresets = false;
  const blankReceivers = () => blankDeviceList().filter(blank => ['RCP', 'Gateway'].includes(blank.kind)).sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.number - b.number);
  // Waiting: no controller yet, and something named to wait for.
  function cameraWaits(camera) { return camera.device === '' && (!!cameraBlankDevice(camera) || camera.followMaster === true && (!!masterBlank() || !!masterController())); }
  function cameraWaitsOn(camera) { const blank = cameraBlankDevice(camera); return blank ? blank.name : 'Master RCP' + (masterName() ? ' · ' + masterName() : ''); }
  const presetOf = camera => ({ master: typeof camera.preset?.master === 'string' ? camera.preset.master : '', to: Array.isArray(camera.preset?.to) ? camera.preset.to.filter(id => typeof id === 'string') : [], auto: camera.preset?.auto === true });
  function setPreset(camera, preset) {
    const to = [...new Set(preset.to)].filter(id => id && id !== preset.master);
    if (!preset.master && !to.length) delete camera.preset;
    else camera.preset = { master: preset.master, to, ...(preset.auto && preset.master ? { auto: true } : {}) };
  }
  const targetName = id => blankDevice(id)?.name ?? controllerName(id);
  // The place a waiting camera will be on, which can't also receive it.
  const waitingSource = camera => camera.blankDevice ?? (camera.followMaster === true ? masterRcp.id : '');
  function presetDisplay(camera, field, wanted, locked) {
    const waits = !wanted.source && cameraWaits(camera), preset = presetOf(camera);
    if (field === 'remiMaster') {
      if (!waits && !blankDevice(preset.master)) return null;
      return { value: preset.master, label: preset.master ? targetName(preset.master) : 'None', none: !preset.master, locked };
    }
    if (!field.startsWith('remi:')) return null;
    const rcp = field.slice(5), blank = blankDevice(rcp);
    if (!waits && !blank) return null;
    if (rcp === (waits ? waitingSource(camera) : wanted.source)) return { label: 'Source', locked: 'This is the device the camera is on.' };
    if (rcp === preset.master) return { label: 'Master', master: true, locked: 'This is the camera’s Master RCP. Change it in the Master RCP column.' };
    return { circle: true, on: preset.to.includes(rcp), locked };
  }
  // Returns null when the edit isn't a preset, otherwise whether it changed anything.
  function presetEdit(camera, columnId, next, auto) {
    const waits = !wantedRoute(camera).source && cameraWaits(camera), preset = presetOf(camera);
    if (columnId === 'remiMaster') {
      if (!waits && !blankDevice(next)) {
        // A master that is here replaces one that was set ahead.
        if (blankDevice(preset.master)) setPreset(camera, { ...preset, master: '', auto: false });
        return null;
      }
      if (next === waitingSource(camera) && waits) next = '';
      if (preset.master === next) return false;
      setPreset(camera, { master: next, to: preset.to.filter(id => id !== next), auto });
      return true;
    }
    if (!columnId.startsWith('remi:')) return null;
    const rcp = columnId.slice(5);
    if (!waits && !blankDevice(rcp)) return null;
    if (rcp === preset.master || rcp === (waits ? waitingSource(camera) : wantedRoute(camera).source) || preset.to.includes(rcp) === !!next) return false;
    setPreset(camera, { ...preset, to: next ? [...preset.to, rcp] : preset.to.filter(id => id !== rcp) });
    return true;
  }
  // What was set ahead for a camera goes in as ordinary changes once its Source and the devices named are here.
  function applyPresets() {
    if (applyingPresets) return;
    const edits = [];
    for (const camera of cameras) {
      if (!camera.preset) continue;
      const source = wantedRoute(camera).source, preset = presetOf(camera);
      if (!source || !device(source)) continue;
      const keep = { master: preset.master, to: [], auto: preset.auto };
      if (preset.master && device(preset.master)) { if (preset.master !== source) edits.push({ rowId: camera.id, columnId: 'remiMaster', value: preset.master, auto: preset.auto }); keep.master = ''; }
      for (const id of preset.to) { if (device(id)) { if (id !== source) edits.push({ rowId: camera.id, columnId: 'remi:' + id, value: 'TRUE' }); } else if (blankDevice(id)) keep.to.push(id); }
      if (keep.master && !blankDevice(keep.master)) keep.master = '';
      setPreset(camera, keep);
    }
    if (!edits.length) { renderCameras(); remember(); return; }
    applyingPresets = true;
    try { editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true); } finally { applyingPresets = false; }
  }
  // A blank device that became a controller is that controller in every preset; one that was removed is dropped.
  function renamePresetTarget(from, to) {
    for (const camera of cameras) {
      if (!camera.preset) continue;
      const preset = presetOf(camera), swap = id => id === from ? to : id;
      setPreset(camera, { master: swap(preset.master), to: preset.to.map(swap).filter(Boolean), auto: preset.auto });
    }
  }
  // With cameras added to the master automatically, one on a RIO or its own RCP is set to go through the master ahead
  // of time too, when either of them isn't here yet.
  function presetAutoMaster(camera) {
    if (!masterAutoAdds() || !masterRcp.id || importedCamera(camera)) return false;
    const master = masterRcp.id, waits = cameraWaits(camera), source = wantedRoute(camera).source, preset = presetOf(camera);
    if (!waits && !(source && blankDevice(master))) return false;
    if (waits && (waitingSource(camera) === master || camera.followMaster === true)) return false;
    if (!waits && (source === master || masterOf(wantedRoute(camera), camera.remiMaster))) return false;
    if (preset.master) return false;
    setPreset(camera, { master, to: preset.to.filter(id => id !== master), auto: true });
    return true;
  }
