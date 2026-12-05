  // ── Giving a camera another box (asked Dec 4, 2026) ─────────────────────────────────────────────────────────────────
  // A RIO stopped working during a job and its camera had to go on another RIO. The project is the list of how its
  // Gateways, RCPs and RIOs are set up, so the box is what changes, not the camera. Choosing another device for a camera
  // that is already on one asks first, whichever way it is chosen: its Source on Camera Configuration, the camera in that
  // device's Cameras list on Devices, or Use as… beside a device Discover or a read found. The new box can take the old
  // one's place: its name, number and LAN IP, and every camera of the project's on it. The old box then stays on Devices
  // as Unassigned RIO 1 (the first number free), numbered after the others, and its LAN IP comes off it, so it reads as a
  // spare. Or only this camera moves, and both keep their names. Either way a camera moves as any move does: it is added
  // to the new box and deleted from the old one, which waits in Pending sends while the old one is off.
  // A camera with no Source yet (one kept when its device was removed) goes on a spare box straight away, and can name
  // the box after itself: Rio C6, number 6 and its LAN IP, from Defaults.
  let reassignPending = null;
  // The project's own cameras a device carries, or will once what waits is sent.
  const projectCamerasOn = d => cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.leftBehind && !camera.removeStaged && !camera.deleting && wantedRoute(camera).source === d.id);
  const cameraSentSomewhere = camera => !!(camera.elementKey || camera.createState);
  const boxWord = d => d.serial && d.name !== d.serial ? d.serial : 'the box';
  function unassignedName(kind) {
    const label = kindSingular[kind] ?? kind, taken = new Set(devices.map(d => String(d.name).trim().toLowerCase()));
    let number = 1;
    while (taken.has(('Unassigned ' + label + ' ' + number).toLowerCase())) number++;
    return 'Unassigned ' + label + ' ' + number;
  }
  // The number a spare takes: after the highest of its kind, leaving the numbers the swap hands on.
  function spareNumber(kind, except, keep) {
    const used = new Set([keep, ...devices.filter(d => !except.includes(d) && kindOf(d) === kind).map(d => deviceNumber(d.number)), ...blankDeviceList().filter(blank => blank.kind === kind).map(blank => blank.number)].filter(Number.isInteger));
    let number = Math.max(0, ...used) + 1;
    while (used.has(number) && number < highestNumber) number++;
    return number;
  }
  const lanOf = d => { const row = deviceNetwork(d).lan[0]; return row ? String(row.planned || row.current || '') : ''; };

  // What choosing `to` for `camera` would do, or null when it needs no asking: a camera that was never sent anywhere
  // just goes, as before.
  function reassignment(camera, toId) {
    const to = device(toId);
    if (!to || !camera || !cameras.includes(camera) || importedCamera(camera) || camera.foreign || camera.jobs || camera.deleting) return null;
    if (assignmentDisplay(camera, 'source', cameraSetupSheet).locked) return null;
    const kind = kindOf(to), fromId = wantedRoute(camera).source, from = fromId ? device(fromId) : null;
    if (!deviceKinds.includes(kind) || from?.id === to.id) return null;
    const spare = !projectCamerasOn(to).length;
    if (from) {
      if (!cameraSentSomewhere(camera)) return null;
      // The new box can take the old one's place when it carries nothing of the project's and is the same kind.
      const place = spare && kindOf(from) === kind;
      return { camera, from, to, place, moving: place ? projectCamerasOn(from) : [camera] };
    }
    if (cameraSentSomewhere(camera) || cameraBlankDevice(camera)) return null;
    const number = Number(camera.number), named = blankDefaults(kind, number);
    if (!spare || kind === 'Gateway' || !Number.isInteger(number) || number < 1 || number > highestNumber || deviceNumber(to.number) === number || numberTaken(to, number) || blankNumberOwner(kind, number)) return null;
    return { camera, from: null, to, name: named };
  }

  function reviewReassign(plan) {
    reassignPending = plan;
    const { camera, from, to } = plan, label = kindSingular[kindOf(to)] ?? kindOf(to), word = 'camera ' + esc(camera.number), title = esc(camera.name || 'The camera');
    const auto = ui.sendMode === 'Auto send';
    const choice = (value, checked, heading, text) => '<label class="hc-project-choice"><input type="radio" name="hc-reassign" value="' + value + '"' + (checked ? ' checked' : '') + '><span><b>' + heading + '</b><span>' + text + '</span></span></label>';
    let head, sub, body, confirm;
    if (from) {
      const fromName = esc(from.name), toName = esc(to.name), offline = from.online === false, number = deviceNumber(from.number), lan = plainAddress(lanOf(from));
      const others = plan.moving.filter(row => row !== camera), spare = unassignedName(kindOf(from));
      head = 'Move ' + word + ' to ' + toName + '?';
      sub = title + ' is on ' + fromName + (from.serial ? ' (' + esc(from.serial) + ')' : '') + (offline ? ', which is offline' : '') + '.';
      const placeText = esc(to.name === to.serial ? to.serial : to.name + ' · ' + to.serial) + ' becomes ' + fromName + ', number ' + esc(number ?? '') + (lan ? ', LAN IP ' + esc(lan) : '') + '.' +
        (others.length ? ' ' + esc(cameraNumbersLabel(others)) + (others.length === 1 ? ' moves' : ' move') + ' with it.' : '') +
        ' The old box, ' + esc(boxWord(from)) + ', stays on Devices as ' + esc(spare) + (lan ? ' and gives up ' + esc(lan) : '') + '.';
      const lines = [
        'Camera ' + esc(camera.number) + ' is removed from ' + fromName + ' and added to ' + toName + ', with its settings and REMI.' + (offline ? ' ' + fromName + ' is offline, so removing it there waits in Pending sends until it is back.' : ''),
        ...(projectCamerasOn(to).length && !plan.place ? [toName + ' keeps its name and the cameras it has.'] : []),
        auto ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits in Pending sends until you press Send.',
      ];
      body = (plan.place ? '<div class="hc-device-clear-what" role="radiogroup" aria-label="What changes">' + '<div class="hc-project-choices">' +
        choice('place', offline || plan.moving.length === 1, 'Give ' + toName + ' ' + fromName + '’s place', placeText) +
        choice('camera', !(offline || plan.moving.length === 1), 'Move only camera ' + esc(camera.number), 'Both keep their names, numbers and LAN IPs.') + '</div></div>' : '') +
        lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('');
      confirm = 'Move camera ' + esc(camera.number);
    } else {
      const name = plan.name, toName = esc(to.name);
      head = 'Put ' + word + ' on ' + toName + '?';
      sub = title + ' has no Source yet.';
      body = '<div class="hc-device-clear-what" role="radiogroup" aria-label="What to call it"><div class="hc-project-choices">' +
        choice('name', true, 'Name ' + toName + ' after camera ' + esc(camera.number), esc(to.name) + ' becomes ' + esc(name.name) + ', number ' + esc(camera.number) + (name.lan ? ', LAN IP ' + esc(plainAddress(name.lan)) : '') + ', from Defaults.') +
        choice('keep', false, 'Keep its name', toName + ' stays ' + label + ' ' + esc(deviceNumber(to.number) ?? '') + '.') + '</div></div>' +
        '<p class="hc-master-review-line">' + (auto ? 'Send mode is Auto send, so the camera is sent when you confirm.' : 'The camera waits in Pending sends until you press Send.') + '</p>';
      confirm = 'Put camera ' + esc(camera.number) + ' there';
    }
    $('modal-layer').innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review" role="dialog" aria-modal="true" aria-label="' + esc(head.replace(/<[^>]+>/g, '')) + '"><div class="hc-modal-head"><div><h3>' + head + '</h3><p>' + sub + '</p></div><button data-action="cancel-reassign" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + body + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-action="cancel-reassign">Cancel</button><button class="hc-primary" data-action="confirm-reassign">' + confirm + '</button></div></section>';
    $('modal-layer').hidden = false;
    icons();
    $('modal-layer').querySelector('[data-action="confirm-reassign"]').focus();
  }

  // The new box takes the old one's place: name, number and LAN IP, the project's cameras on it, its REMI copies, and the
  // project's Master RCP if it was that. The old box is a spare.
  function takePlace(from, to, moving) {
    const kind = kindOf(from), number = deviceNumber(from.number), name = from.name, lanRow = deviceNetwork(from).lan[0], lan = lanOf(from);
    const wasMaster = masterController()?.id === from.id, spare = unassignedName(kind);
    from.number = spareNumber(kind, [from, to], number);
    from.name = spare;
    to.number = number;
    to.name = name;
    // The old box gives up the LAN IP first, so the new one isn't told it is already in use.
    if (lanRow) { if (lanRow.elementKey) stageLanRemoval(lanRow); else cancelLanDrafts(from.id, lanRow.id); }
    if (lan) commitDeviceCell(to.id, 'lan1', lan);
    if (wasMaster) { masterRcp = { ...masterRcp, id: to.id }; masterKnown = true; }
    // A key or a camera set ahead for the old box finds the new one.
    for (const [blank, id] of Object.entries(deviceAliases)) if (id === from.id) deviceAliases = { ...deviceAliases, [blank]: to.id };
    renamePresetTarget(from.id, to.id);
    const edits = moving.map(camera => ({ rowId: camera.id, columnId: 'source', value: wasMaster && camera.followMaster === true ? MASTER_SOURCE : to.id }));
    // Cameras on other devices that the old box received keep going to the new one.
    const receiving = [];
    for (const camera of cameras) {
      if (moving.includes(camera) || importedCamera(camera) || camera.foreign || camera.leftBehind || camera.removeStaged) continue;
      const wanted = wantedRoute(camera), master = masterOf(wanted, camera.remiMaster);
      if (wanted.source === from.id) continue;
      if (master === from.id) { edits.push({ rowId: camera.id, columnId: 'remiMaster', value: to.id }); receiving.push(camera); }
      else if (from.id in wanted.links) { edits.push({ rowId: camera.id, columnId: 'remi:' + from.id, value: 'FALSE' }, { rowId: camera.id, columnId: 'remi:' + to.id, value: 'TRUE' }); receiving.push(camera); }
    }
    orderByNumber();
    syncFilter();
    if (edits.length) editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true);
    renderLans();
    renderCameras();
    remember();
    return [...moving, ...receiving];
  }
  // In Auto send: the LAN IP comes off the old box first, when it is on, then goes on the new one, then the cameras move.
  async function sendHandover(from, to, rows) {
    const waiting = id => lans.filter(row => row.device === id && row.pending && !row.jobs);
    if (from && device(from.id) && from.online !== false) { const off = waiting(from.id).filter(row => row.operation === 'Delete'); if (off.length) await sendItems(off, 'lan'); }
    if (device(to.id)) { const on = waiting(to.id); if (on.length) await sendItems(on, 'lan'); }
    renderLans();
    await sendPending(rows.filter(row => cameras.includes(row)));
  }
  function nameAfterCamera(to, number, name) {
    to.number = number;
    to.name = name.name;
    stageDefaultLan(to);
    orderByNumber();
    syncFilter();
  }
  function settleReassign(confirmed) {
    const plan = reassignPending;
    reassignPending = null;
    const choice = $('modal-layer').querySelector('input[name="hc-reassign"]:checked')?.value;
    $('modal-layer').hidden = true;
    if (!plan) return;
    const { camera, from, to } = plan;
    // Nothing changed, so the cell goes back to what it held.
    if (!confirmed || !cameras.includes(camera) || !device(to.id) || from && !device(from.id)) { paintRoute(camera); renderLans(); return; }
    let sent = [camera];
    if (from && plan.place && choice === 'place') sent = takePlace(from, to, projectCamerasOn(from));
    else {
      editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: to.id }], new Map(cameras.map(row => [row.id, row])), true);
      if (!from && choice !== 'keep') nameAfterCamera(to, Number(camera.number), plan.name);
      renderLans();
      renderCameras();
      remember();
    }
    // Confirming is pressing Send for these, in Auto send. Manual leaves them in Pending sends.
    if (ui.sendMode === 'Auto send') void sendHandover(from, to, sent);
    toast(from && plan.place && choice === 'place' ? to.serial + ' is now ' + to.name + ' · ' + from.serial + ' is ' + from.name : 'Camera ' + camera.number + ' goes on ' + to.name + (ui.sendMode === 'Auto send' ? '' : ' when you send it'));
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-reassign"], [data-action="cancel-reassign"]');
    if (button) settleReassign(button.dataset.action === 'confirm-reassign');
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && reassignPending && !$('modal-layer').hidden) { event.preventDefault(); event.stopPropagation(); settleReassign(false); }
  }, true);

  // A Source chosen for one camera on Camera Configuration. Pasting or filling Source across rows goes as before.
  const applyCameraGridEditsBeforeSwap = applyCameraGridEdits;
  applyCameraGridEdits = function(edits, cameraById) {
    if (edits.length === 1 && edits[0].columnId === 'source') {
      const camera = cameraById.get(edits[0].rowId), target = assignmentTarget('source', edits[0].value);
      const plan = camera && typeof target === 'string' && target && target !== MASTER_SOURCE ? reassignment(camera, target) : null;
      if (plan) { reviewReassign(plan); return []; }
    }
    return applyCameraGridEditsBeforeSwap(edits, cameraById);
  };
  // A camera picked in a device's Cameras list on Devices.
  const assignCameraToBeforeSwap = assignCameraTo;
  assignCameraTo = function(camera, target) {
    const plan = device(target.id) ? reassignment(camera, target.id) : null;
    if (plan) { closePickList(); reviewReassign(plan); return false; }
    return assignCameraToBeforeSwap(camera, target);
  };

  // ----- Use as… beside a device that was found -----
  // Besides the devices that aren't here yet, it lists the devices of its kind that are, so a box that turns up can take
  // the place of one that stopped working.
  const blankUseAsBeforeSwap = blankUseAs;
  blankUseAs = function(candidate) {
    const kind = deviceKinds.includes(candidate.kind) ? candidate.kind : '', here = orderedDevices().filter(d => kindOf(d) === kind && d.serial !== candidate.serial);
    if (!here.length) return blankUseAsBeforeSwap(candidate);
    const waiting = blankDeviceList().filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number), count = n => n ? ' · ' + (n === 1 ? '1 camera' : n + ' cameras') : '';
    return '<select class="hc-use-as" data-use-as="' + esc(candidate.id) + '" aria-label="' + esc('Use ' + (candidate.name || candidate.serial) + ' as') + '"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Use as…</option>' +
      (waiting.length ? '<optgroup label="Not here yet">' + waiting.map(blank => '<option value="' + esc(blank.id) + '">' + esc(blank.name + count(blankCameras(blank.id).length)) + '</option>').join('') + '</optgroup>' : '') +
      '<optgroup label="In place of">' + here.map(d => '<option value="' + esc('replace:' + d.id) + '">' + esc(d.name + (d.name !== d.serial ? ' · ' + d.serial : '') + (d.online === false ? ' · offline' : '') + count(projectCamerasOn(d).length)) + '</option>').join('') + '</optgroup></select>';
  };
  let useAsPending = null;
  function reviewUseAs(candidate, from) {
    useAsPending = { candidate: candidate.id, from: from.id };
    const fromName = esc(from.name), box = esc(candidate.serial), number = deviceNumber(from.number), lan = plainAddress(lanOf(from)), moving = projectCamerasOn(from), spare = unassignedName(kindOf(from));
    const lines = [
      box + ' is added to Devices as ' + fromName + ', number ' + esc(number ?? '') + (lan ? ', LAN IP ' + esc(lan) : '') + '.',
      moving.length ? esc(cameraNumbersLabel(moving)) + (moving.length === 1 ? ' is' : ' are') + ' removed from ' + esc(boxWord(from)) + ' and added to ' + box + ', with ' + (moving.length === 1 ? 'its' : 'their') + ' settings and REMI.' + (from.online === false ? ' ' + fromName + ' is offline, so removing ' + (moving.length === 1 ? 'it' : 'them') + ' there waits in Pending sends until it is back.' : '') : fromName + ' has no cameras of this project.',
      'The old box, ' + esc(boxWord(from)) + ', stays on Devices as ' + esc(spare) + (lan ? ' and gives up ' + esc(lan) : '') + '. Cameras already on ' + box + ' are listed under Not set up by Hubble.',
      ui.sendMode === 'Auto send' ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits in Pending sends until you press Send.',
    ];
    $('modal-layer').innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review" role="dialog" aria-modal="true" aria-label="Use ' + box + ' in place of ' + fromName + '"><div class="hc-modal-head"><div><h3>Use ' + box + ' in place of ' + fromName + '?</h3><p>' + fromName + ' is ' + esc(boxWord(from)) + (from.online === false ? ', which is offline' : '') + '.</p></div><button data-action="cancel-use-as" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-action="cancel-use-as">Cancel</button><button class="hc-primary" data-action="confirm-use-as">Use in place of ' + fromName + '</button></div></section>';
    $('modal-layer').hidden = false;
    icons();
    $('modal-layer').querySelector('[data-action="confirm-use-as"]').focus();
  }
  async function settleUseAs(confirmed) {
    const pending = useAsPending;
    useAsPending = null;
    $('modal-layer').hidden = true;
    renderLans();
    if (!confirmed || !pending || deviceAddBusy) return;
    const from = device(pending.from);
    if (!from) return;
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(pending.candidate); }
    catch (error) { toast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    if (kindOf(added) !== kindOf(from) || !device(from.id)) { toast(added.name + ' was added as ' + (kindSingular[kindOf(added)] ?? kindOf(added)) + '. ' + from.name + ' is as it was.'); renderLans(); return; }
    const sent = takePlace(from, added, projectCamerasOn(from));
    if (ui.sendMode === 'Auto send') void sendHandover(from, added, sent);
    const outside = cameras.filter(camera => camera.device === added.id && camera.foreign).length;
    toast(added.serial + ' is now ' + added.name + ' · ' + from.serial + ' is ' + from.name + (outside ? ' · ' + outside + (outside === 1 ? ' camera' : ' cameras') + ' already on it ' + (outside === 1 ? 'is' : 'are') + ' under Not set up by Hubble' : ''));
  }
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs || !select.value.startsWith('replace:')) return;
    const candidate = results.find(item => item.id === select.dataset.useAs), from = device(select.value.slice(8));
    select.value = '';
    if (candidate && from) reviewUseAs(candidate, from);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-use-as"], [data-action="cancel-use-as"]');
    if (button) void settleUseAs(button.dataset.action === 'confirm-use-as');
  });

  // ----- Which box a camera's Source is (asked Dec 4, 2026) -----
  // The Source names a device, and beside the name, in brackets, the box: its serial without CY-RIO-, so Rio C6 (54-19).
  // The link beside it opens that box's own page. A camera whose device was removed reads Unassigned, and says which
  // device it was on, until it is given another.
  const shortSerial = serial => String(serial ?? '').replace(/^cy-[a-z]+-/i, '');
  const assignmentDisplayBeforeSerial = assignmentDisplay;
  assignmentDisplay = function(camera, field, sheetId = allCamerasSheet) {
    const shown = assignmentDisplayBeforeSerial(camera, field, sheetId);
    if (field !== 'source' || !shown.none || !camera.wasOn || !unassigned(camera) || cameraWaits(camera)) return shown;
    const was = camera.wasOn.name ? ' · was ' + camera.wasOn.name + (camera.wasOn.serial ? ' (' + shortSerial(camera.wasOn.serial) + ')' : '') : '';
    return { ...shown, label: 'Unassigned' + was };
  };
  const assignmentCellBeforeSerial = assignmentCell;
  assignmentCell = function(camera, field, sheetId = allCamerasSheet) {
    const markup = assignmentCellBeforeSerial(camera, field, sheetId);
    if (field !== 'source' || importedCamera(camera)) return markup;
    const shown = assignmentDisplay(camera, field, sheetId), box = device(shown.opens ?? shown.value);
    if (!box?.serial || shown.none) return markup;
    // Drawn beside the name (workbook-controls.css), so the cell still reads, copies and sorts as the device's name.
    const at = markup.startsWith('<button ') ? 8 : markup.startsWith('<span class="hc-route-text') ? 6 : -1;
    return at < 0 ? markup : markup.slice(0, at) + 'data-serial="' + esc(shortSerial(box.serial)) + '" ' + markup.slice(at);
  };

  // A box typed into a device that isn't here yet asks what to do with the cameras it holds (Keep them or Clear them),
  // so a camera kept from it when it was removed isn't taken back first.
  const takeOverBeforeSwap = takeOver;
  takeOver = async function(...args) {
    reclaimPaused++;
    try { return await takeOverBeforeSwap(...args); } finally { reclaimPaused--; }
  };
