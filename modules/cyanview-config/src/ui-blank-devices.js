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
  const sameNameNote = (name, other) => name + ' is also the name of ' + (other.serial || 'a device that isn’t here yet');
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
  // A blank device's row. Its boxes are the sheet's own, so typing, Enter and a redraw treat them as any other cell;
  // what is typed comes back through commitDeviceCell below.
  function blankDeviceRow(blank, columns) {
    const id = esc(blank.id), quiet = text => '<span class="hc-muted">' + esc(text) + '</span>';
    const input = (field, value, label, extra = '') => '<input class="hc-cell-input hc-mono" data-device-cell="' + id + ':' + field + '" value="' + esc(value ?? '') + '" aria-label="' + esc(label + ' for ' + blank.name) + '"' + extra + ' spellcheck="false" autocomplete="off">';
    const cell = (column, content, changed = false) => '<td data-device-column="' + column.id + '"' + (changed ? ' class="hc-changed"' : '') + '>' + content + '</td>';
    return '<tr class="hc-device-blank-row" data-device-row="' + id + '" data-device-blank="' + esc(blank.kind) + '">' + columns.map(column => {
      switch (column.id) {
        case 'row': return cell(column, '<input class="hc-cell-input hc-mono hc-device-position" data-device-cell="' + id + ':row" value="' + blank.number + '" inputmode="numeric" maxlength="3" aria-label="' + esc('Number of ' + blank.name) + '" spellcheck="false" autocomplete="off">');
        case 'name': return '<td data-device-column="name">' + '<input class="hc-cell-input hc-device-name" data-device-cell="' + id + ':name" value="' + esc(blank.name) + '" aria-label="' + esc('Device name for the ' + (kindSingular[blank.kind] ?? blank.kind) + ' that isn’t here yet, ' + blank.name) + '" maxlength="160">' + (masterBlank() === blank ? '<span class="hc-master-mark" data-master-mark>Master</span>' : '') + '</td>';
        case 'remove': return cell(column, '<button type="button" class="hc-row-remove-button" data-action="remove-blank-device" data-id="' + id + '" aria-label="' + esc('Remove ' + blank.name + ' from this list') + '" data-tip="' + esc('Remove ' + blank.name + '. It isn’t here yet, so nothing is deleted anywhere.') + '">' + icon('trash-2') + '</button>');
        case 'type': return cell(column, quiet(blank.kind));
        case 'serial': return cell(column, '<span class="hc-mono hc-muted">—</span>');
        // A box said to be at an address that hasn't answered there yet reads Not answering (0.5.4).
        case 'status': return cell(column, blank.expect ? '<span class="hc-blank-status" title="' + esc('Nothing answers at ' + blank.expect + ' yet. ' + blank.name + ' takes that box over when Refresh all or Discover finds it.') + '">Not answering</span>' : '<span class="hc-blank-status">Not here yet</span>');
        // Typing the real controller's address here makes it this device. One that doesn't answer yet is kept, greyed.
        case 'base': return cell(column, input('base', blank.expect ?? '', 'IP address of the real ' + (kindSingular[blank.kind] ?? blank.kind), ' placeholder="Type its IP"' + (blank.expect ? ' data-blank-expect' : '') + (deviceAddBusy ? ' disabled' : '')));
        case 'lan1': return cell(column, input('lan1', blank.lan, 'LAN IP'), !!blank.lan);
        // The cameras it will carry, and a list to pick them (ui-prep-assign.js).
        case 'cameras': return cell(column, '<span class="hc-camera-cell">' + cameraPickButton(blank) + '</span>');
        case 'sync': return cell(column, quiet('Waiting'));
        case 'wan': case 'connected': return cell(column, quiet('—'));
        default: return cell(column, '');
      }
    }).join('') + '</tr>';
  }
  // Beside Add on a device Discover found: the blank devices of its kind it could be.
  function blankUseAs(candidate) {
    const kind = deviceKinds.includes(candidate.kind) ? candidate.kind : '', waiting = blankDeviceList().filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number);
    if (!waiting.length) return '';
    return '<select class="hc-use-as" data-use-as="' + esc(candidate.id) + '" aria-label="' + esc('Use ' + (candidate.name || candidate.serial) + ' as') + '"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Use as…</option>' +
      waiting.map(blank => { const count = blankCameras(blank.id).length; return '<option value="' + esc(blank.id) + '">' + esc(blank.name + (count ? ' · ' + count + (count === 1 ? ' camera' : ' cameras') : '')) + '</option>'; }).join('') + '</select>';
  }
  // On the New device row: a device that isn't here yet, of the kind picked, with the next number of that kind.
  function blankAddControl() {
    return '<select class="hc-blank-add" data-blank-add aria-label="Add a device that isn’t here yet"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Not here yet…</option>' + deviceKinds.map(kind => '<option value="' + esc(kind) + '">' + esc(kindSingular[kind] ?? kind) + '</option>').join('') + '</select>';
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
      if (waiting) { takeOverHere(waiting, here); return; }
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
      if (!text) toast('A device needs a name');
      else {
        const other = text.slice(0, 160) !== blank.name ? sameNamedDevice(text.slice(0, 160), blank) : null;
        blank.name = text.slice(0, 160);
        if (other) toast(sameNameNote(blank.name, other));
      }
    } else if (field === 'row') {
      const number = /^\d{1,3}$/.test(text) ? Number(text) : NaN, other = Number.isInteger(number) && number >= 1 ? blankNumberOwner(blank.kind, number, blank) : null;
      if (!Number.isInteger(number) || number < 1) toast('Enter a number from 1 to ' + highestNumber);
      else if (other) toast(label + ' ' + number + ' is already ' + other.name);
      else renumberBlankDevice(blank, number);
    } else if (field === 'lan1') {
      if (!text) blank.lan = '';
      else {
        const [address, mask = String(defaults.devices[blank.kind]?.mask || '16')] = text.split('/');
        if (!ipv4(address) || !/^\d{1,2}$/.test(mask) || Number(mask) > 32) toast('Enter a LAN IP such as 10.20.101.105/16');
        else {
          blank.lan = address + '/' + Number(mask);
          const owner = lanOwnerName(address, blank);
          if (owner) toast(address + ' is already set on ' + owner);
        }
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
    if (!ipv4(address)) { toast(address + ' is not a valid IP address'); renderLans(); return; }
    const known = devices.find(d => [d.base, d.address, d.alias].includes(address) || lans.some(row => row.device === d.id && plainAddress(row.current) === address));
    if (known) { toast(address + ' is already in the list as ' + known.name + '.'); renderLans(); return; }
    const other = blankDeviceList().find(item => item !== blank && item.expect === address);
    if (other) { toast(other.name + ' is already waiting for the box at ' + address + '.'); renderLans(); return; }
    // The address is kept at once, so the row shows it while Hubble looks, and stays if nothing answers yet (0.5.4).
    const had = blank.expect;
    blank.expect = address;
    blankKnown = true;
    remember();
    if (!moduleBridge || moduleBridge.preview) { toast('Nothing answers at ' + address + ' yet. ' + blank.name + ' takes that box over when it is found there.'); renderLans(); return; }
    deviceAddBusy = true;
    deviceAddNote = 'Looking for a ' + label + ' at ' + address + '…';
    renderDeviceSheet();
    let candidate = null, note = '';
    try {
      candidate = (await moduleBridge.probe(address)).device;
      const existing = devices.find(d => d.serial === candidate.serial);
      if (existing) { note = address + ' is ' + existing.name + ', which is already in the list.'; candidate = null; }
      else if (candidate.kind !== blank.kind) { note = address + ' is ' + aKind(candidate.kind) + ', and ' + blank.name + ' is ' + aKind(label) + '. Nothing was changed.'; candidate = null; }
      else { manualDiscoveries.set(candidate.serial, candidate); mergeDiscoveries(); }
      // A box that answers as something else is not the one expected there.
      if (!candidate) { if (had) blank.expect = had; else delete blank.expect; remember(); }
    } catch (error) {
      // Nothing answers there yet: the address waits on the row for the box (0.5.4).
      note = 'Nothing answers at ' + address + ' yet. ' + blank.name + ' takes that box over when Refresh all or Discover finds it.';
    }
    deviceAddBusy = false;
    deviceAddNote = note;
    if (note) toast(note);
    renderLans();
    if (candidate) await takeOver(blank, candidate.id);
  }
  // Adds the real controller, then asks about cameras it already holds before anything of the blank one is put on it.
  async function takeOver(blank, candidateId) {
    if (!blankDeviceList().includes(blank) || deviceAddBusy) return;
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(candidateId); }
    catch (error) { toast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    if (added.kind !== blank.kind) { toast(added.name + ' was added as ' + aKind(added.kind) + '. ' + blank.name + ' is still waiting for ' + aKind(blank.kind) + '.'); renderLans(); return; }
    const held = cameras.filter(camera => camera.device === added.id && camera.elementKey);
    if (!held.length) { finishTakeOver(blank, added); return; }
    takeoverPending = { blank: blank.id, device: added.id };
    reviewTakeoverCameras(blank, added, held);
  }
  // The box is on Devices already, so nothing is added and Cancel leaves it there.
  function takeOverHere(blank, d) {
    if (deviceBusy(d.id) || deviceAddBusy) { toast(d.name + ' is busy. Try again when its send is done.'); renderLans(); return; }
    const held = cameras.filter(camera => camera.device === d.id && camera.elementKey && (camera.foreign || importedCamera(camera)));
    if (!held.length) { finishTakeOver(blank, d); return; }
    takeoverPending = { blank: blank.id, device: d.id, here: true };
    reviewTakeoverCameras(blank, d, held);
  }
  function reviewTakeoverCameras(blank, d, held) {
    const label = kindSingular[blank.kind] ?? blank.kind, count = held.length, noun = count === 1 ? 'camera' : 'cameras';
    const rows = held.slice().sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).map(camera => '<div><span class="hc-mono">' + esc(camera.number) + '</span><b>' + esc(camera.name || 'Camera') + '</b><span>' + esc(importedCamera(camera) ? 'A copy from another controller' : cameraModelName(camera)) + '</span><span class="hc-mono">' + esc(camera.ip || '') + '</span></div>').join('');
    const waiting = blankCameras(blank.id), brings = [blank.name + '’s name', 'number', ...(blank.lan ? ['LAN IP'] : []), ...(waiting.length ? [waiting.length === 1 ? 'Camera ' + waiting[0].number : waiting.length + ' cameras'] : [])];
    $('modal-layer').innerHTML = '<section class="hc-modal hc-takeover-review" role="dialog" aria-modal="true" aria-label="Cameras already on this ' + esc(label) + '"><div class="hc-modal-head"><div><h3>This ' + esc(label) + ' already has ' + count + ' ' + noun + ' on it</h3><p>' + esc(d.serial + ' at ' + (d.address || d.base) + ' is about to become ' + blank.name + '.') + '</p></div><button data-action="cancel-takeover" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras">' + rows + '</div><p class="hc-takeover-note"><b>Clear them</b> deletes ' + (count === 1 ? 'this camera' : 'these ' + count + ' cameras') + ' from the ' + esc(label) + '.<br><b>Keep them</b> leaves ' + (count === 1 ? 'it' : 'them') + ' on the ' + esc(label) + ' and lists ' + (count === 1 ? 'it' : 'them') + ' under Not set up by Hubble on Camera Configuration.<br>Either way the ' + esc(label) + ' takes ' + esc(brings.slice(0, -1).join(', ') + (brings.length > 1 ? ' and ' : '') + brings.at(-1)) + ', which wait under Not sent.</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-action="cancel-takeover">Cancel</button><button class="hc-button" data-action="keep-takeover-cameras">Keep them</button><button class="hc-danger hc-danger-solid" data-action="clear-takeover-cameras">Clear them</button></div></section>';
    $('modal-layer').hidden = false;
    icons();
    $('modal-layer').querySelector('[data-action="keep-takeover-cameras"]').focus();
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
    if (other) toast(label + ' ' + blank.number + ' is already ' + other.name + ', so ' + d.serial + ' keeps number ' + d.number + '.');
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
    $('modal-layer').hidden = true;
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
    else if (action === 'confirm-leave-rio') { const camera = cameras.find(row => row.id === button.dataset.camera); $('modal-layer').hidden = true; if (camera) editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE }], new Map(cameras.map(row => [row.id, row])), true); }
  });
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName === 'SELECT' && select.hasAttribute('data-blank-add')) {
      const kind = select.value;
      if (!deviceKinds.includes(kind)) return;
      if (blankDeviceList().length >= 128) { toast('That is as many devices as can wait at once'); renderLans(); return; }
      // Which camera it is for, its number, name, LAN IP and box are asked first (ui-prep-assign.js).
      select.value = '';
      openBlankAddDialog(kind);
      return;
    }
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs) return;
    const blank = blankDevice(select.value);
    if (blank) void takeOver(blank, select.dataset.useAs);
  });

  // ----- Source type on Camera Configuration -----
  // A switch with three sides, in the order the user asked for (Dec 2, 2026): Master, RCP and RIO. Master puts the camera on the project's Master RCP. RIO or RCP
  // gives it one of its own, numbered after it: the one on Devices with that number if there is one, or else a
  // device that isn't here yet is made for it. A camera with no
  // Source yet has no side lit. It was a list until 0.5.0, and a switch between RIO and RCP alone in the first 0.5.0.
  const sourceTypeNames = { master: 'Master RCP', RIO: 'RIO', RCP: 'RCP', Gateway: 'Gateway' };
  const sourceTypeLabel = type => type ? sourceTypeNames[type] ?? type : '';
  // The word each side of the switch carries, which is also what its cell holds, copies and lists.
  const sourceTypeWord = type => type === 'master' ? 'Master' : type || '';
  function sourceTypeSwitch(camera, shown) {
    const why = shown.locked, lit = ['master', 'RIO', 'RCP'].includes(shown.value) ? shown.value : '', other = shown.value === 'Gateway' ? 'on a Gateway' : 'not chosen';
    const ahead = ' If there is none on Devices, one that isn’t here yet is added.';
    const tip = type => type === 'master' ? 'Put this camera on the project’s Master RCP.' : 'Give this camera ' + (type === 'RIO' ? 'a RIO' : 'an RCP') + ' of its own, numbered after it.' + ahead;
    const side = type => '<button type="button" tabindex="-1" data-action="source-type" data-source-type="' + type + '" data-field="sourceType" data-row="' + esc(camera.id) + '" aria-pressed="' + String(lit === type) + '"' +
      (why ? ' disabled' : ' data-tip="' + esc(tip(type)) + '"') + '>' + sourceTypeWord(type) + '</button>';
    return '<span class="hc-segment hc-source-type-switch' + (why ? ' hc-locked' : '') + '" role="group" aria-label="' + esc('Source type for camera ' + camera.number + ' · ' + (lit ? sourceTypeNames[lit] : other)) + '"' + (why ? ' title="' + esc(why) + '"' : '') + '>' + side('master') + side('RCP') + side('RIO') + '</span>';
  }
  // The device a camera is on, here or not yet.
  function cameraOwnDevice(camera) { return cameraBlankDevice(camera) ?? device(wantedRoute(camera).source) ?? null; }
  const ownDeviceKind = own => own ? (blankDeviceList().includes(own) ? own.kind : kindOf(own)) : '';
  const ownDeviceNumber = own => blankDeviceList().includes(own) ? own.number : deviceNumber(own.number);
  function cameraSourceType(camera) {
    const own = cameraOwnDevice(camera);
    if (camera.followMaster === true && (!own || own.id === masterController()?.id)) return 'master';
    return ownDeviceKind(own);
  }
  function sourceTypeChoices(camera) {
    const type = cameraSourceType(camera), offered = ['master', 'RCP', 'RIO'];
    return [...offered, ...(type && !offered.includes(type) ? [type] : [])].map(value => ({ value: sourceTypeWord(value), label: sourceTypeWord(value) }));
  }
  // What a typed or pasted cell means. Emptying the cell, or the words for the master, turn the switch off.
  function sourceTypeTarget(text) {
    if (['rio'].includes(text)) return 'RIO';
    if (['rcp'].includes(text)) return 'RCP';
    if (['master', 'master rcp', 'none', 'neither', 'off', ''].includes(text)) return 'master';
    return text === 'gateway' ? 'Gateway' : undefined;
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="source-type"]');
    if (!button || button.disabled) return;
    const camera = cameras.find(row => row.id === button.dataset.row);
    if (!camera) return;
    // The side that is lit stays lit. Another side goes the way a typed cell does, so Undo covers it.
    if (button.getAttribute('aria-pressed') === 'true') return;
    const type = button.dataset.sourceType === 'master' ? 'Master RCP' : button.dataset.sourceType;
    editCameraRoutes([{ rowId: camera.id, columnId: 'sourceType', value: type }], new Map(cameras.map(row => [row.id, row])), true);
  });
  // Takes the camera off a blank device, and removes the device if that leaves it with no camera.
  function leaveBlankDevice(camera) {
    const blank = cameraBlankDevice(camera);
    delete camera.blankDevice;
    if (blank && !blankCameras(blank.id).length) removeBlankDevice(blank);
  }
  function setSourceType(camera, type) {
    const own = cameraOwnDevice(camera), current = cameraSourceType(camera), number = Number(camera.number), sent = !!(camera.elementKey || camera.createState);
    if (type === current || type === 'Gateway') return false;
    if (type === 'master') {
      // A device that is here is asked about first, since the camera moves off it.
      // With no Master RCP chosen a camera that is on a controller has nowhere to go, so it is said at once. Until
      // Dec 12, 2026 the question was asked first and its answer refused.
      if (own && !blankDeviceList().includes(own) && !masterController() && sent) { toast('Pick a Master RCP first. A camera already on a controller can’t be left on none.'); return false; }
      if (own && !blankDeviceList().includes(own) && own.id !== masterController()?.id) { reviewLeaveDevice(camera, own); return false; }
      leaveBlankDevice(camera);
      camera.followMaster = true;
      const master = masterController();
      if (master) stageRoute(camera, 'source', master.id);
      return true;
    }
    const label = kindSingular[type] ?? type;
    if (!Number.isInteger(number) || number < 1 || number > highestNumber) { toast('Give ' + (camera.name || 'the camera') + ' a number from 1 to ' + highestNumber + ' first. Its ' + label + ' is numbered after it.'); return false; }
    const real = devices.find(d => kindOf(d) === type && deviceNumber(d.number) === number);
    if (real) { leaveBlankDevice(camera); delete camera.followMaster; stageRoute(camera, 'source', real.id); return true; }
    if (sent) { toast('Camera ' + camera.number + ' is already on ' + controllerName(camera.device) + '. Choose its ' + label + ' in Source once the ' + label + ' is on Devices.'); return false; }
    const waiting = blankDeviceList().find(item => item.kind === type && item.number === number);
    const blank = waiting ?? addBlankDevice(type, number);
    if (cameraBlankDevice(camera) !== blank) leaveBlankDevice(camera);
    delete camera.followMaster;
    if (camera.device !== '') stageRoute(camera, 'source', '');
    camera.blankDevice = blank.id;
    presetAutoMaster(camera);
    return true;
  }
  function reviewLeaveDevice(camera, own) {
    const master = masterController(), kind = kindSingular[kindOf(own)] ?? kindOf(own);
    $('modal-layer').innerHTML = '<section class="hc-modal hc-master-review" role="dialog" aria-modal="true" aria-label="Take the camera off its ' + esc(kind) + '"><div class="hc-modal-head"><div><h3>Take camera ' + esc(camera.number) + ' off ' + esc(own.name) + '?</h3><p>' + esc(own.name) + ' is ' + esc(aKind(kind)) + ' that is here.</p></div><button data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><p class="hc-master-review-line">' + esc(camera.name || 'The camera') + '’s Source becomes Master RCP' + (master ? ', which is ' + esc(master.name) : '') + '. ' + esc(own.name) + ' stays on Devices.</p><p class="hc-master-review-line">' + (ui.sendMode === 'Auto send' ? 'The move waits under Not sent until you press Send, also in Auto send: a move between controllers is never sent on its own.' : 'The move waits under Not sent until you press Send.') + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-action="close-modal">Cancel</button><button class="hc-primary" data-action="confirm-leave-rio" data-camera="' + esc(camera.id) + '">Take it off the ' + esc(kind) + '</button></div></section>';
    $('modal-layer').hidden = false;
    icons();
    $('modal-layer').querySelector('[data-action="confirm-leave-rio"]').focus();
  }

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
    $('modal-layer').innerHTML = '<section class="hc-modal hc-takeover-review" role="dialog" aria-modal="true" aria-label="Renumber the ' + esc(what) + ' too"><div class="hc-modal-head"><div><h3>Renumber ' + (one ? 'its ' + esc(what) : 'their ' + esc(whats)) + ' too?</h3><p>' + (one ? 'This camera’s ' + esc(what) + ' is numbered after it.' : 'These cameras’ ' + esc(whats) + ' are numbered after them.') + '</p></div><button data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras hc-rio-renumbers">' + lines + '</div><p class="hc-takeover-note">A device’s name and LAN IP from Defaults follow its number. ' + (moves.some(move => !move.blank) ? 'One that is here gets its new address as a change that waits under Not sent.' : 'Nothing is sent: ' + (one ? 'this ' + esc(what) + ' isn’t' : 'these ' + esc(whats) + ' aren’t') + ' here yet.') + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-action="close-modal">Leave ' + (one ? 'it' : 'them') + '</button><button class="hc-primary" data-action="confirm-rio-renumber">Renumber</button></div></section>';
    $('modal-layer').hidden = false;
    icons();
    $('modal-layer').querySelector('[data-action="confirm-rio-renumber"]').focus();
  }
  root.addEventListener('click', event => {
    if (!event.target.closest('button[data-action="confirm-rio-renumber"]')) return;
    const moves = rioRenumbers;
    rioRenumbers = [];
    $('modal-layer').hidden = true;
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
    if (rcp === (waits ? waitingSource(camera) : wanted.source)) return { label: 'Source', locked: 'This is the camera’s Source device.' };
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
