  // ── Giving a camera another box (asked Dec 4, 2026) ─────────────────────────────────────────────────────────────────
  // A RIO stopped working during a job and its camera had to go on another RIO. The project is the list of how its
  // Gateways, RCPs and RIOs are set up, so the box is what changes, not the camera. Choosing another device for a camera
  // that is already on one asks first, whichever way it is chosen: its Source on Camera Configuration, the camera in that
  // device's Cameras list on Devices, or Use as… beside a device Discover or a read found. The new box can take the old
  // one's place: its name, number and LAN IP, and every camera of the project's on it. The old box then stays on Devices
  // as Unassigned RIO 1 (the first number free), numbered after the others, and its LAN IP comes off it, so it reads as a
  // spare. Or only this camera moves, and both keep their names. Either way a camera moves as any move does: it is added
  // to the new box and deleted from the old one, which waits under Not sent while the old one is off.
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
    // An RCP or a Gateway is shared by cameras, so one is never named after a camera: the camera just goes on it.
    if (!spare || kind !== 'RIO' || !Number.isInteger(number) || number < 1 || number > highestNumber || deviceNumber(to.number) === number || numberTaken(to, number) || blankNumberOwner(kind, number)) return null;
    return { camera, from: null, to, name: named };
  }

  function reviewReassign(plan) {
    reassignPending = plan;
    const { camera, from, to } = plan, label = kindSingular[kindOf(to)] ?? kindOf(to), word = 'camera ' + esc(camera.number), title = esc(camera.name || 'The camera');
    const auto = ui.sendMode === 'Auto send';
    const choice = (value, checked, heading, text) => '<label class="hc-project-choice" data-hubble-choice><input data-hubble-radio type="radio" name="hc-reassign" value="' + value + '"' + (checked ? ' checked' : '') + '><span><span data-hubble-choice-title>' + heading + '</span><span data-hubble-choice-text>' + text + '</span></span></label>';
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
        'Camera ' + esc(camera.number) + ' is removed from ' + fromName + ' and added to ' + toName + ', with its settings and REMI.' + (offline ? ' ' + fromName + ' is offline, so removing it there waits under Not sent until it is back.' : ''),
        ...(projectCamerasOn(to).length && !plan.place ? [toName + ' keeps its name and the cameras it has.'] : []),
        auto ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits under Not sent until you press Send.',
      ];
      body = (plan.place ? '<div class="hc-device-clear-what"><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-label="What changes">' +
        choice('place', offline || plan.moving.length === 1, 'Give ' + toName + ' ' + fromName + '’s place', placeText) +
        choice('camera', !(offline || plan.moving.length === 1), 'Move only camera ' + esc(camera.number), 'Both keep their names, numbers and LAN IPs.') + '</div></div>' : '') +
        lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('');
      confirm = 'Move camera ' + esc(camera.number);
    } else {
      const name = plan.name, toName = esc(to.name);
      head = 'Put ' + word + ' on ' + toName + '?';
      sub = title + ' has no controller yet.';
      body = '<div class="hc-device-clear-what"><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-label="What to call it">' +
        choice('name', true, 'Name ' + toName + ' after camera ' + esc(camera.number), esc(to.name) + ' becomes ' + esc(name.name) + ', number ' + esc(camera.number) + (name.lan ? ', LAN IP ' + esc(plainAddress(name.lan)) : '') + ', from Defaults.') +
        choice('keep', false, 'Keep its name', toName + ' stays ' + label + ' ' + esc(deviceNumber(to.number) ?? '') + '.') + '</div></div>' +
        '<p class="hc-master-review-line">' + (auto ? 'Send mode is Auto send, so the camera is sent when you confirm.' : 'The camera waits under Not sent until you press Send.') + '</p>';
      confirm = 'Put camera ' + esc(camera.number) + ' there';
    }
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review" aria-label="' + esc(head.replace(/<[^>]+>/g, '')) + '"><div class="hc-modal-head"><div><h3>' + head + '</h3><p>' + sub + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel-reassign" data-action="cancel-reassign" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + body + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-reassign">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-reassign">' + confirm + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-reassign"]').focus();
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
    const choice = modalLayer.querySelector('input[name="hc-reassign"]:checked')?.value;
    closePageDialog();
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
    // Confirming is pressing Send for these, in Auto send. Manual leaves them under Not sent.
    if (ui.sendMode === 'Auto send') void sendHandover(from, to, sent);
    toast(from && plan.place && choice === 'place' ? to.serial + ' is now ' + to.name + ' · ' + from.serial + ' is ' + from.name : 'Camera ' + camera.number + ' goes on ' + to.name + (ui.sendMode === 'Auto send' ? '' : ' when you send it'));
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-reassign"], [data-action="cancel-reassign"]');
    if (button) settleReassign(button.dataset.action === 'confirm-reassign');
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && reassignPending && pageDialogOpen()) { event.preventDefault(); event.stopPropagation(); settleReassign(false); }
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
    if (plan) { reviewReassign(plan); return false; }
    return assignCameraToBeforeSwap(camera, target);
  };

  // ----- Use as… beside a device that was found -----
  // Besides the devices that aren't here yet, it lists the devices of its kind that are, so a box that turns up can take
  // the place of one that stopped working. A found RIO lists them by the cameras they carry (Replace a camera's RIO), and
  // the cameras with no Source too (For a camera with no RIO), so a box found for one goes straight on it, named after it
  // (asked Dec 6, 2026: "if a rio isn't assigned i should be able to do use as or even replace a cameras rio from that
  // page"). A saved device that answers a search has the same list (ui-saved-lists.js).
  const blankUseAsBeforeSwap = blankUseAs;
  // The project's own cameras with no Source at all, which a found box can be given.
  const camerasWithoutSource = () => cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.leftBehind && !camera.removeStaged && !camera.deleting && !camera.jobs
    && !wantedRoute(camera).source && !cameraBlankDevice(camera) && camera.followMaster !== true && !assignmentDisplay(camera, 'source', cameraSetupSheet).locked).sort(byCameraNumber);
  const cameraChoiceText = camera => camera.number + ' · ' + (camera.name || 'Camera');
  blankUseAs = function(candidate) {
    const kind = deviceKinds.includes(candidate.kind) ? candidate.kind : '';
    if (!kind) return blankUseAsBeforeSwap(candidate);
    const rio = kind === 'RIO', here = orderedDevices().filter(d => kindOf(d) === kind && d.serial !== candidate.serial);
    const waiting = blankDeviceList().filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number), count = n => n ? ' · ' + (n === 1 ? '1 camera' : n + ' cameras') : '';
    const box = d => d.name + (d.name !== d.serial ? ' · ' + d.serial : '') + (d.online === false ? ' · offline' : '');
    const option = (value, text) => '<option value="' + esc(value) + '">' + esc(text) + '</option>';
    const group = (heading, options) => options.length ? '<optgroup label="' + esc(heading) + '">' + options.join('') + '</optgroup>' : '';
    const carrying = rio ? here.flatMap(d => projectCamerasOn(d).sort(byCameraNumber).map(camera => ({ camera, d }))) : [];
    const markup = (rio ? group('For a camera with no RIO', camerasWithoutSource().map(camera => option('camera:' + camera.id, cameraChoiceText(camera) + (camera.wasOn?.name ? ' · last on ' + camera.wasOn.name : '')))) : '') +
      group('Replace a camera’s RIO', carrying.map(({ camera, d }) => option('replace:' + d.id + '|' + camera.id, cameraChoiceText(camera) + ' · on ' + box(d)))) +
      group('Planned', waiting.map(blank => option(blank.id, blank.name + count(blankCameras(blank.id).length)))) +
      // A RIO carrying none of the project's cameras, or a device of another kind, is listed by itself.
      group('In place of', here.filter(d => !rio || !projectCamerasOn(d).length).map(d => option('replace:' + d.id, box(d) + count(projectCamerasOn(d).length))));
    if (!markup) return '';
    return '<select class="hc-use-as" data-hubble-field data-hubble-key="use-as:' + esc(candidate.id) + '" data-use-as="' + esc(candidate.id) + '" aria-label="' + esc('Use ' + (candidate.name || candidate.serial) + ' as') + '"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Use as…</option>' + markup + '</select>';
  };
  let useAsPending = null;
  // A box picked for one camera that is on a RIO (Replace a camera's RIO, or the camera's Source) is named after that
  // camera from Defaults, Rio C3 for camera 3, when the old box was a spare, or carried only that camera under a name
  // from Defaults (asked Dec 7, 2026: "what i wanted it to auto rename it Rio C3 but it was making it unassigned").
  // A name given by hand, such as Stage RIO, passes on with the number and LAN IP, as before.
  function useAsName(from, camera) {
    if (!camera || !cameras.includes(camera)) return null;
    const moving = projectCamerasOn(from), only = moving.length === 1 && moving[0] === camera;
    if (!/^unassigned /i.test(String(from.name)) && !(only && deviceNameFollows(from, deviceNumber(from.number)))) return null;
    return nameForCamera(kindOf(from), camera, from);
  }
  // A spare's Unassigned name never passes on: the box that takes its place is named for its kind and number.
  const spareName = from => /^unassigned /i.test(String(from.name)) ? deviceDefaultName(from) || (kindSingular[kindOf(from)] ?? kindOf(from)) + ' ' + deviceNumber(from.number) : null;
  function reviewUseAs(candidate, from, camera = null) {
    useAsPending = { candidate: candidate.id, from: from.id, camera: camera?.id ?? null };
    const named = useAsName(from, camera);
    const fromName = esc(from.name), box = esc(candidate.serial), number = deviceNumber(from.number), lan = plainAddress(lanOf(from)), moving = projectCamerasOn(from), spare = unassignedName(kindOf(from));
    const lines = [
      named ? box + ' is added to Devices as ' + esc(named.name) + ', number ' + named.number + ', the camera’s number' + (named.lan ? ', LAN IP ' + esc(plainAddress(named.lan)) : '') + ', from Defaults.'
        : box + ' is added to Devices as ' + esc(spareName(from) ?? from.name) + ', number ' + esc(number ?? '') + (lan ? ', LAN IP ' + esc(lan) : '') + '.',
      moving.length ? esc(cameraNumbersLabel(moving)) + (moving.length === 1 ? ' is' : ' are') + ' removed from ' + esc(boxWord(from)) + ' and added to ' + box + ', with ' + (moving.length === 1 ? 'its' : 'their') + ' settings and REMI.' + (from.online === false ? ' ' + fromName + ' is offline, so removing ' + (moving.length === 1 ? 'it' : 'them') + ' there waits under Not sent until it is back.' : '') : fromName + ' has no cameras of this project.',
      'The old box, ' + esc(boxWord(from)) + ', stays on Devices as ' + esc(spare) + (lan ? ' and gives up ' + esc(lan) : '') + '.',
      CLEARS_BOX(box),
      ui.sendMode === 'Auto send' ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits under Not sent until you press Send.',
    ];
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review" aria-label="Use ' + box + ' in place of ' + fromName + '"><div class="hc-modal-head"><div><h3>Use ' + box + ' in place of ' + fromName + '?</h3><p>' + fromName + ' is ' + esc(boxWord(from)) + (from.online === false ? ', which is offline' : '') + '.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel-use-as" data-action="cancel-use-as" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-use-as">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-use-as">Use in place of ' + fromName + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-use-as"]').focus();
  }
  async function settleUseAs(confirmed) {
    const pending = useAsPending;
    useAsPending = null;
    closePageDialog();
    renderLans();
    if (!confirmed || !pending || deviceAddBusy) return;
    const from = device(pending.from);
    if (!from) return;
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(pending.candidate); }
    catch (error) { failureToast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    if (kindOf(added) !== kindOf(from) || !device(from.id)) { failureToast(added.name + ' was added as ' + (kindSingular[kindOf(added)] ?? kindOf(added)) + '. ' + from.name + ' is as it was.'); renderLans(); return; }
    // What was set up on the box before goes first, so the project's cameras don't land beside it.
    const cleared = await clearBoxCameras(added, projectCamerasOn(from));
    if (!device(added.id) || !device(from.id)) { renderLans(); renderCameras(); return; }
    const camera = cameras.find(row => row.id === pending.camera) ?? null, spare = spareName(from);
    const nameAfter = !!useAsName(from, camera);
    const sent = takePlace(from, added, projectCamerasOn(from));
    const named = nameAfter ? nameForCamera(kindOf(added), camera, added) : null;
    if (named && !numberTaken(added, named.number)) { nameAfterCamera(added, named.number, named); renderLans(); renderCameras(); remember(); }
    else if (spare) { added.name = spare; syncFilter(); renderLans(); renderCameras(); remember(); }
    if (ui.sendMode === 'Auto send') void sendHandover(from, added, sent);
    toast(added.serial + ' is now ' + added.name + ' · ' + from.serial + ' is ' + from.name + (cleared ? ' · ' + cleared + (cleared === 1 ? ' camera' : ' cameras') + ' it had before ' + (cleared === 1 ? 'was' : 'were') + ' cleared from it' : ''));
  }
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs || !select.value.startsWith('replace:')) return;
    const [fromId, cameraId] = select.value.slice(8).split('|'), candidate = results.find(item => item.id === select.dataset.useAs), from = device(fromId);
    select.value = '';
    if (candidate && from) reviewUseAs(candidate, from, cameraId ? cameras.find(row => row.id === cameraId) ?? null : null);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-use-as"], [data-action="cancel-use-as"]');
    if (button) void settleUseAs(button.dataset.action === 'confirm-use-as');
  });

  // ----- A found box for one camera (asked Dec 6, 2026) -----
  // From Use as… on a found RIO, or a found device picked in a camera's Source. It asks first, then adds the box and puts
  // the camera on it, as picking a device that is here does. The box is named after the camera from Defaults (RIO 1,
  // number 1 and its LAN IP) when that number is free, and a camera that has a Source moves from it. Nothing is made
  // unless the box is added.
  let useForCameraPending = null;
  // Defaults for the camera's number (Rio C3, number 3 and its LAN IP), unless another device, or one not here yet, has
  // that number. `except` is the box being replaced, or the box itself.
  function nameForCamera(kind, camera, except = null) {
    const number = Number(camera.number);
    if (kind === 'Gateway' || !Number.isInteger(number) || number < 1 || number > highestNumber) return null;
    const owner = blankNumberOwner(kind, number);
    if (owner && owner !== except) return null;
    return { number, ...blankDefaults(kind, number) };
  }
  // A box picked for a camera may have cameras set up on it before, from another job. They are cleared from it first
  // (asked Dec 7, 2026: "it was adding in a second camera instead of just replacing the rio on the camera"): one with the
  // same number made the controller refuse the camera ("That camera number is already used on this controller").
  // Until 0.9.0 they went without a question. Now Hubble asks once the box is added and it can see them (asked Dec 11,
  // 2026: "If there's a camera on there we should ask if it wants to clear that first"). A found box says nothing of its
  // cameras until it is added, so the question can't come before.
  function CLEARS_BOX(box) { return 'If ' + box + ' has cameras on it from another job, Hubble asks whether to clear them before the project’s go on.'; }
  let heldAsk = null;
  function settleHeldAsk(answer) {
    const ask = heldAsk;
    if (!ask) return;
    heldAsk = null;
    closePageDialog();
    ask.done(answer);
  }
  function askHeldCameras(d, held, goingOn) {
    if (heldAsk) settleHeldAsk('keep');
    const count = held.length, box = esc(d.serial), them = count === 1 ? 'it' : 'them';
    const rows = held.slice().sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).map(camera => '<div><span class="hc-mono">' + esc(camera.number) + '</span><b>' + esc(camera.name || 'Camera') + '</b><span>' + esc(String(camera.modelLabel || camera.model || '')) + '</span><span class="hc-mono">' + esc(camera.ip || '') + '</span></div>').join('');
    const clash = goingOn.filter(camera => held.some(other => String(other.number) === String(camera.number)));
    const note = '<b>Clear ' + them + '</b> deletes ' + (count === 1 ? 'this camera' : 'these ' + count + ' cameras') + ' from ' + box + ', so it carries only the project’s.<br><b>Keep ' + them + '</b> leaves ' + them + ' on ' + box + ', listed under Not set up by Hubble on Configuration.' +
      (clash.length ? '<br><span class="hc-error-text">' + esc(cameraNumbersLabel(clash)) + ' of the project ' + (clash.length === 1 ? 'has' : 'have') + ' a number already used on ' + box + ', and a controller refuses a number twice. Kept, ' + (clash.length === 1 ? 'it' : 'they') + ' can’t be sent there.</span>' : '');
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review hc-held-ask" aria-label="' + esc('Cameras already on ' + d.serial) + '"><div class="hc-modal-head"><div><h3>' + box + ' already has ' + count + (count === 1 ? ' camera' : ' cameras') + ' on it</h3><p>From another job. Clear ' + them + ' before the project’s ' + (goingOn.length === 1 ? 'camera goes' : 'cameras go') + ' on?</p></div></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras">' + rows + '</div><p class="hc-takeover-note">' + note + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-held-cameras">Keep ' + them + '</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-action="clear-held-cameras">Clear ' + them + '</button></div></section>';
    // Keep is the dialog's own cancel, so Escape keeps them (ui-hubble-controls.js openPageDialog).
    openPageDialog();
    icons();
    return new Promise(done => { heldAsk = { done }; });
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="cancel-held-cameras"], [data-action="clear-held-cameras"]');
    if (button) settleHeldAsk(button.dataset.action === 'clear-held-cameras' ? 'clear' : 'keep');
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && heldAsk && !modalLayer.hidden) { event.preventDefault(); event.stopPropagation(); settleHeldAsk('keep'); }
  }, true);
  // Resolves to how many were cleared. `goingOn` are the project's cameras about to go on the box.
  async function clearBoxCameras(d, goingOn = []) {
    const held = cameras.filter(camera => camera.device === d.id && camera.foreign && camera.elementKey && !camera.deleting);
    if (!held.length || await askHeldCameras(d, held, goingOn) !== 'clear' || !device(d.id)) return 0;
    try { await clearDeviceCameras(d.id, 'outside'); } catch (error) { failureToast(error.message || 'The cameras on ' + d.serial + ' could not be cleared'); }
    return held.length;
  }
  function reviewUseForCamera(candidate, camera) {
    useForCameraPending = { candidate: candidate.id, camera: camera.id };
    const box = esc(candidate.serial), word = 'Camera ' + esc(camera.number), title = esc(camera.name || 'Camera'), kind = candidate.kind, label = esc(kindSingular[kind] ?? kind);
    const named = nameForCamera(kind, camera), from = device(wantedRoute(camera).source);
    const was = camera.wasOn?.name ? ' Its last one was ' + esc(camera.wasOn.name) + (camera.wasOn.serial ? ' (' + esc(camera.wasOn.serial) + ')' : '') + '.' : '';
    const lines = [
      named ? box + ' is added to Devices as ' + esc(named.name) + ', number ' + named.number + ', the camera’s number' + (named.lan ? ', LAN IP ' + esc(plainAddress(named.lan)) : '') + ', from Defaults.'
        : box + ' is added to Devices with its own name and number.',
      from ? word + ' ' + title + ' moves to it from ' + esc(from.name) + ', with its settings and REMI.' : word + ' ' + title + ' goes on it, with its settings and REMI.',
      CLEARS_BOX(box),
      ui.sendMode === 'Auto send' ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits under Not sent until you press Send.',
    ];
    const sub = from ? title + ' is on ' + esc(from.name) + '.' : word + ' has no ' + label + '.' + was;
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review hc-use-for-camera" aria-label="' + esc('Use ' + candidate.serial + ' for camera ' + camera.number) + '"><div class="hc-modal-head"><div><h3>Use ' + box + ' for ' + word + ' ' + title + '?</h3><p>' + sub + '</p></div></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-use-for-camera">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-use-for-camera">Use for ' + word + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-use-for-camera"]').focus();
  }
  async function settleUseForCamera(confirmed) {
    const pending = useForCameraPending;
    useForCameraPending = null;
    closePageDialog();
    renderLans();
    if (!pending) return;
    const camera = () => cameras.find(row => row.id === pending.camera);
    if (camera()) paintRoute(camera());
    if (!confirmed || deviceAddBusy) return;
    const candidate = results.find(item => item.id === pending.candidate);
    if (!candidate || !camera()) { toast('That device or camera is gone. Discover again.'); return; }
    if (devices.some(d => d.serial === candidate.serial)) { toast(candidate.serial + ' is already in Devices. Pick it as the camera’s Device.'); return; }
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(candidate.id); }
    catch (error) { failureToast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    const cleared = await clearBoxCameras(added, camera() ? [camera()] : []), now = camera();
    if (!now || !device(added.id)) { renderLans(); renderCameras(); return; }
    // The box a camera was on, added back, brings the camera back by itself.
    if (wantedRoute(now).source !== added.id) editCameraRoutes([{ rowId: now.id, columnId: 'source', value: added.id }], new Map(cameras.map(row => [row.id, row])), true);
    const named = wantedRoute(now).source === added.id ? nameForCamera(kindOf(added), now, added) : null;
    if (named && !numberTaken(added, named.number)) nameAfterCamera(added, named.number, named);
    renderLans();
    renderCameras();
    remember();
    if (ui.sendMode === 'Auto send') void sendHandover(null, added, [now]);
    toast(added.serial + ' is ' + added.name + ' · Camera ' + now.number + ' goes on it' + (ui.sendMode === 'Auto send' ? '' : ' when you send it') + (cleared ? ' · ' + cleared + (cleared === 1 ? ' camera' : ' cameras') + ' it had before ' + (cleared === 1 ? 'was' : 'were') + ' cleared from it' : ''));
  }
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs || !select.value.startsWith('camera:')) return;
    const candidate = results.find(item => item.id === select.dataset.useAs), camera = cameras.find(row => row.id === select.value.slice(7));
    select.value = '';
    if (candidate && camera) reviewUseForCamera(candidate, camera);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-use-for-camera"], [data-action="cancel-use-for-camera"]');
    if (button) void settleUseForCamera(button.dataset.action === 'confirm-use-for-camera');
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && useForCameraPending && pageDialogOpen()) { event.preventDefault(); event.stopPropagation(); void settleUseForCamera(false); }
  }, true);

  // ----- Found devices and Discover in a camera's Source list (asked Dec 6, 2026) -----
  // "i want to be able to discover a new device directly from the source select button too so it discovers then i see
  // the serial/ip and I can add it from that menu". The list ends with what Discover found that isn't on Devices, by
  // kind, serial and address, and Discover itself, which searches the network chosen on Devices. Hubble's list can't
  // fill in while it is open, so Discover closes it, and when the search is done a list of what it found opens on that
  // camera's Source by itself (asked Dec 11, 2026: "discovering from the camera page drop down closes the drop down,
  // discover should discover the new thing then you add the RCP there once its discovered"). Picking a found box asks
  // first: for a camera on a RIO, a found RIO takes that RIO's place (as Use as… does); otherwise the camera goes on it,
  // and the box is named after the camera from Defaults.
  const FOUND_SOURCE = 'found:', DISCOVER_SOURCE = 'discover:';
  const foundKindRank = kind => ['RIO', 'RCP', 'Gateway'].indexOf(kind);
  function discoverRange() { return $('scan-range').value === 'custom' ? $('custom-range').value.trim() : $('scan-range').value; }
  function foundSourceChoices() {
    const group = 'Found · not in Devices', range = discoverRange();
    const found = foundDevices().filter(candidate => deviceKinds.includes(candidate.kind)).sort((a, b) => foundKindRank(a.kind) - foundKindRank(b.kind) || String(a.serial).localeCompare(String(b.serial), undefined, { numeric: true }));
    return [...found.map(candidate => ({ value: FOUND_SOURCE + candidate.id, group, kind: candidate.kind,
      label: (kindSingular[candidate.kind] ?? candidate.kind) + ' · ' + candidate.serial + (candidate.base || candidate.address ? ' · ' + (candidate.base || candidate.address) : '') })),
      { value: DISCOVER_SOURCE, group, label: (found.length ? 'Discover again' : 'Discover') + (range ? ' · ' + range : ' · choose a network on Devices') }];
  }
  // The camera whose Source asked for the search that is running, and the search that was last heard of before it:
  // one that is already done says nothing about this one.
  let sourceDiscover = null, lastScanId = null;
  function discoverFromSource(camera = null) {
    const range = discoverRange();
    if (!range) { root.querySelector('[data-tab="devices"]')?.click(); $('scan-range').focus(); toast('Choose a network to discover on, then press Discover'); return; }
    const running = action('scan').disabled;
    sourceDiscover = camera ? { camera: camera.id, after: running ? null : lastScanId } : null;
    if (running) { toast('Discover is already looking on ' + range + (camera ? ' · what it finds opens here when it is done' : '')); return; }
    void startLiveScan();
    toast('Discovering on ' + range + (camera ? ' · what it finds opens here when it is done' : ' · what it finds is listed in Device and in Devices'));
  }
  // What the search found, as Hubble's menu on the camera's Source cell. The menu belongs to a button of its own that
  // is never seen: the cell is the sheet's, so a press on it selects it and Hubble's own list opens from it.
  let foundMenu = null;
  const foundMenuAnchor = document.createElement('button');
  Object.assign(foundMenuAnchor, { type: 'button', className: 'hc-visually-hidden', tabIndex: -1 });
  foundMenuAnchor.setAttribute('aria-label', 'Found devices');
  foundMenuAnchor.dataset.role = 'found-for-camera';
  root.append(foundMenuAnchor);
  function closeFoundForCamera() { foundMenu?.dispose(); foundMenu = null; }
  function openFoundForCamera(camera) {
    const cell = [...root.querySelectorAll('table[data-camera-device] td[data-camera="' + CSS.escape(camera.id) + '"][data-column="source"]')].find(item => item.getClientRects().length);
    const found = foundSourceChoices().filter(choice => choice.value !== DISCOVER_SOURCE);
    if (!found.length) { toast('Discover found no device that isn’t on Devices already'); return; }
    if (!cell) { toast('Discover found ' + found.length + (found.length === 1 ? ' device' : ' devices') + ' · pick one in Camera ' + camera.number + '’s Device'); return; }
    const group = 'Found · for Camera ' + camera.number, table = cell.closest('table');
    const pick = value => () => {
      closeFoundForCamera();
      const now = cameras.find(row => row.id === camera.id);
      if (!now) return;
      if (value === DISCOVER_SOURCE) discoverFromSource(now);
      else useFoundFromSource(now, value.slice(FOUND_SOURCE.length));
    };
    closeFoundForCamera();
    foundMenu = mountMenu({ anchor: foundMenuAnchor, label: group, groupLabels: { [group]: group },
      items: [...found.map(choice => ({ id: choice.value, label: choice.label, group, onSelect: pick(choice.value) })), { id: DISCOVER_SOURCE, label: 'Discover again', group: 'again', onSelect: pick(DISCOVER_SOURCE) }],
      onError: error => sheetProblem(error, 'The list of found devices hit a problem. Close it and open it again.') });
    foundMenu.element.classList.add('hc-pick-menu');
    // Closed with Escape, the keyboard goes back to the sheet the camera is on, not to the button nobody sees.
    foundMenuAnchor.onfocus = () => { if (!foundMenu?.isOpen()) table?.focus({ preventScroll: true }); };
    const box = cell.getBoundingClientRect();
    foundMenu.open({ x: box.left, y: box.bottom });
  }
  const liveStateBeforeSourceDiscover = applyLiveState;
  applyLiveState = function(values) {
    const result = liveStateBeforeSourceDiscover(values), scan = values?.discovery;
    if (scan?.id) lastScanId = scan.id;
    if (sourceDiscover && scan) {
      if (scan.state !== 'scanning' && scan.id !== sourceDiscover.after) {
        const camera = cameras.find(row => row.id === sourceDiscover.camera);
        sourceDiscover = null;
        // The found rows are drawn first, so the list holds what the sheet does.
        if (camera) setTimeout(() => openFoundForCamera(camera), 0);
      }
    }
    return result;
  };
  function useFoundFromSource(camera, candidateId) {
    if (!camera) return;
    const locked = assignmentDisplay(camera, 'source', cameraSetupSheet).locked;
    if (locked) { toast(locked); return; }
    const candidate = results.find(item => item.id === candidateId);
    if (!candidate || devices.some(d => d.serial === candidate.serial)) { toast('That device isn’t listed as found any more. Discover again.'); return; }
    const from = device(wantedRoute(camera).source);
    if (from && candidate.kind === 'RIO' && kindOf(from) === 'RIO') reviewUseAs(candidate, from, camera);
    else reviewUseForCamera(candidate, camera);
  }
  const applyCameraGridEditsBeforeFound = applyCameraGridEdits;
  applyCameraGridEdits = function(edits, cameraById) {
    const picks = edits.filter(edit => edit.columnId === 'source' && typeof edit.value === 'string' && (edit.value === DISCOVER_SOURCE || edit.value.startsWith(FOUND_SOURCE)));
    if (!picks.length) return applyCameraGridEditsBeforeFound(edits, cameraById);
    // Each cell goes back to what it held; what was picked happens once, for one camera.
    for (const edit of picks) { const camera = cameraById.get(edit.rowId); if (camera) paintRoute(camera); }
    const asked = picks.find(edit => edit.value === DISCOVER_SOURCE);
    if (asked) discoverFromSource(cameraById.get(asked.rowId) ?? null);
    const found = picks.filter(edit => edit.value !== DISCOVER_SOURCE);
    if (found.length > 1) toast('Pick a found device for one camera at a time');
    else if (found.length) useFoundFromSource(cameraById.get(found[0].rowId), found[0].value.slice(FOUND_SOURCE.length));
    const rest = edits.filter(edit => !picks.includes(edit));
    return rest.length ? applyCameraGridEditsBeforeFound(rest, cameraById) : [];
  };

  // ----- Which box a camera's Source is (asked Dec 4, 2026) -----
  // The Source names a device, and beside the name, in brackets, the box: its serial without CY-RIO-, so Rio C6 (54-19).
  // The link beside it opens that box's own page. A camera whose device was removed reads Not set, and says which
  // device it was on, until it is given another.
  const shortSerial = serial => String(serial ?? '').replace(/^cy-[a-z]+-/i, '');
  const assignmentDisplayBeforeSerial = assignmentDisplay;
  assignmentDisplay = function(camera, field, sheetId = allCamerasSheet) {
    const shown = assignmentDisplayBeforeSerial(camera, field, sheetId);
    if (field !== 'source' || !shown.none || !camera.wasOn || !unassigned(camera) || cameraWaits(camera) || camera.wantedKind) return shown;
    const was = camera.wasOn.name ? ' · was ' + camera.wasOn.name + (camera.wasOn.serial ? ' (' + shortSerial(camera.wasOn.serial) + ')' : '') : '';
    // One whose Type is Master still follows the master: it has none now, and says which device that was.
    return { ...shown, label: (camera.followMaster === true ? 'No Master RCP' : 'Not set') + was };
  };
  const assignmentCellBeforeSerial = assignmentCell;
  assignmentCell = function(camera, field, sheetId = allCamerasSheet) {
    const markup = assignmentCellBeforeSerial(camera, field, sheetId);
    if (field !== 'source' || importedCamera(camera)) return markup;
    const shown = assignmentDisplay(camera, field, sheetId), box = device(shown.opens ?? shown.value);
    if (!box?.serial || shown.none) return markup;
    // Drawn beside the name (workbook-controls.css), so the cell still reads, copies and sorts as the device's name.
    const at = markup.startsWith('<span class="cv-cell-value') || markup.startsWith('<span class="hc-route-text') ? 6 : -1;
    return at < 0 ? markup : markup.slice(0, at) + 'data-serial="' + esc(shortSerial(box.serial)) + '" ' + markup.slice(at);
  };

  // A box typed into a device that isn't here yet asks what to do with the cameras it holds (Keep them or Clear them),
  // so a camera kept from it when it was removed isn't taken back first.
  const takeOverBeforeSwap = takeOver;
  takeOver = async function(...args) {
    reclaimPaused++;
    try { return await takeOverBeforeSwap(...args); } finally { reclaimPaused--; }
  };
