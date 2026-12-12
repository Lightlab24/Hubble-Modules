  // The project's Master RCP: the one RCP or Gateway that keys set to Master RCP go to. It is picked here, in the
  // header of every tab, and saved with the plan. Nothing picks it for you. A master that has left the Devices list
  // reads Not set, and is the master again if the device comes back. Declared with var because the Devices sheet,
  // set up before this, asks which row is the master each time it draws.
  var masterRcp = { id: '', autoAdd: false };
  // Whether the saved plan holds a master setting at all. Until it does, or one is picked here, this copy writes none:
  // a copy that never touched the master must not put Not set over the one another window just picked.
  let masterKnown = false;
  const masterCandidates = () => devices.filter(d => ['RCP', 'Gateway'].includes(kindOf(d)));
  // Asked from sheets set up before this file runs, so it answers none until there is a master to look for.
  function masterController() { return masterRcp && masterRcp.id ? masterCandidates().find(d => d.id === masterRcp.id) ?? null : null; }
  function isMasterController(id) { return !!id && masterController()?.id === id; }
  // The master can be an RCP or Gateway that isn't here yet. Cameras that follow it wait until the real one arrives.
  function masterBlank() { const blank = masterRcp && masterRcp.id ? blankDevice(masterRcp.id) : null; return blank && ['RCP', 'Gateway'].includes(blank.kind) ? blank : null; }
  const masterName = () => masterController()?.name ?? masterBlank()?.name ?? '';
  function savedMaster() { return masterKnown ? { id: masterRcp.id, autoAdd: masterRcp.autoAdd } : undefined; }
  const masterControl = document.createElement('div');
  masterControl.className = 'hc-send-control hc-master-control';
  masterControl.innerHTML = '<span class="hc-muted">Master RCP</span><select data-role="master-rcp" aria-label="Master RCP"></select>' +
    '<label class="hc-setup-choice hc-master-auto" data-tip="A camera on a RIO or its own RCP is sent on to the master, and a camera with no controller gets the master as its Source."><input type="checkbox" data-role="master-auto" aria-label="Auto add cameras to master"><span>Auto add<span class="hc-master-auto-rest"> cameras to master</span></span></label>';
  root.querySelector('.hc-module-title').after(masterControl);
  const masterSelect = masterControl.querySelector('select'), masterAuto = masterControl.querySelector('[data-role="master-auto"]');
  function masterAutoAdds() { return !!masterRcp && masterRcp.autoAdd === true; }
  let masterOptions = '';
  function paintMaster() {
    const kinds = [['RCP', 'RCPs'], ['Gateway', 'Gateways']], candidates = masterCandidates();
    const markup = '<option value="">Not set</option>' + kinds.map(([kind, label]) => {
      const list = candidates.filter(d => kindOf(d) === kind);
      return list.length ? '<optgroup label="' + label + '">' + list.map(d => '<option value="' + esc(d.id) + '">' + esc(d.name || d.serial) + '</option>').join('') + '</optgroup>' : '';
    }).join('') + (() => {
      const waiting = blankDeviceList().filter(blank => ['RCP', 'Gateway'].includes(blank.kind)).sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.number - b.number);
      return waiting.length ? '<optgroup label="Not here yet">' + waiting.map(blank => '<option value="' + esc(blank.id) + '">' + esc(blank.name) + '</option>').join('') + '</optgroup>' : '';
    })();
    if (markup !== masterOptions) { masterSelect.innerHTML = markup; masterOptions = markup; }
    const value = masterController()?.id ?? masterBlank()?.id ?? '';
    if (masterSelect.value !== value) masterSelect.value = value;
    paintDropdown(masterSelect);
    if (masterAuto.checked !== masterAutoAdds()) masterAuto.checked = masterAutoAdds();
    // It sits right after the title, ahead of the modes, whichever was added to the header first.
    // The Project picker, when there is one, comes first (ui-projects.js).
    const title = root.querySelector('.hc-project-control') ?? root.querySelector('.hc-module-title');
    if (title.nextElementSibling !== masterControl) title.after(masterControl);
  }
  const workingCameras = () => cameras.filter(camera => !importedCamera(camera) && !camera.removeStaged && !camera.deleting);
  // What a new master takes over from the old one: the cameras whose Source is Master RCP, and the cameras that were
  // sent on to the master automatically. A Master RCP chosen for a camera by hand stays as it is.
  function masterMoves(next) {
    const working = workingCameras();
    return {
      followers: working.filter(camera => camera.followMaster === true && camera.device !== next && !cameraBlankDevice(camera)),
      sent: working.filter(camera => camera.masterAuto === true && camera.device !== '' && wantedRoute(camera).source !== next && masterOf(wantedRoute(camera), camera.remiMaster) !== next),
    };
  }
  // Cameras added to the master: one with no controller gets the master as its Source, and one on a RIO or its own
  // RCP with no Master RCP of its own gets the project's. Everything is staged as if it had been typed.
  function autoAddEdits() {
    const master = masterController(), edits = [];
    for (const camera of workingCameras()) {
      const wanted = wantedRoute(camera);
      if (!wanted.source) { if (camera.followMaster !== true) edits.push({ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE }); }
      else if (master && wanted.source !== master.id && !masterOf(wanted, camera.remiMaster)) edits.push({ rowId: camera.id, columnId: 'remiMaster', value: master.id, auto: true });
    }
    return edits;
  }
  function setMaster(next, moving) {
    masterRcp = { ...masterRcp, id: next };
    masterKnown = true;
    // A master set ahead for a camera automatically follows the new one, and cameras that wait get it too.
    for (const camera of workingCameras()) { if (camera.preset?.auto) setPreset(camera, { ...presetOf(camera), master: next === waitingSource(camera) ? '' : next }); presetAutoMaster(camera); }
    const edits = device(next) ? [
      ...moving.followers.map(camera => ({ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE })),
      ...moving.sent.map(camera => ({ rowId: camera.id, columnId: 'remiMaster', value: next, auto: true })),
    ] : [];
    if (device(next) && masterAutoAdds()) for (const edit of autoAddEdits()) if (!edits.some(item => item.rowId === edit.rowId && item.columnId === edit.columnId)) edits.push(edit);
    // The Devices sheet marks the master's row and Camera Configuration names it, so both are drawn again with the choice.
    renderLans();
    renderCameras();
    remember();
    if (edits.length) editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true);
  }
  // Changing from one master to another moves cameras between two controllers, so it asks first, saying how many.
  function reviewMasterChange(from, next, moving) {
    const to = device(next)?.name ?? next, old = device(from)?.name ?? from, plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);
    const lines = [
      moving.followers.length ? plural(moving.followers.length, 'camera whose Source is Master RCP moves', 'cameras whose Source is Master RCP move') + ' from ' + esc(old) + ' to ' + esc(to) + '.' : '',
      moving.sent.length ? plural(moving.sent.length, 'camera that is sent on to the master is', 'cameras that are sent on to the master are') + ' sent on to ' + esc(to) + ' instead.' : '',
      'Keys set to Master RCP go to ' + esc(to) + ' at once. ' + (ui.sendMode === 'Auto send' ? 'The camera changes wait under Not sent until you press Send, also in Auto send: a move between controllers is never sent on its own.' : 'The camera changes wait under Not sent until you press Send.'),
    ].filter(Boolean);
    $('modal-layer').innerHTML = '<section class="hc-modal hc-master-review" role="dialog" aria-modal="true" aria-label="Change the Master RCP"><div class="hc-modal-head"><div><h3>Make ' + esc(to) + ' the Master RCP?</h3><p>' + esc(old) + ' is the master now.</p></div><button data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-action="close-modal">Cancel</button><button class="hc-primary" data-action="confirm-master-change" data-master="' + esc(next) + '">Change master</button></div></section>';
    $('modal-layer').hidden = false;
    icons();
    $('modal-layer').querySelector('[data-action="confirm-master-change"]').focus();
  }
  masterSelect.addEventListener('change', () => {
    const from = masterController()?.id ?? masterBlank()?.id ?? '', next = masterSelect.value;
    if (next === from) return;
    const moving = device(next) ? masterMoves(next) : { followers: [], sent: [] };
    // Only a change from one master that is here to another moves cameras between controllers, so only that asks.
    const leaving = [...moving.followers, ...moving.sent].filter(camera => camera.device !== '');
    if (device(from) && device(next) && leaving.length) { masterSelect.value = from; reviewMasterChange(from, next, moving); return; }
    setMaster(next, moving);
    // One that isn't here yet takes nothing now: the cameras that follow the master move to it when it arrives.
    if (blankDevice(next) && workingCameras().some(camera => camera.followMaster === true && camera.device !== '')) toast(blankDevice(next).name + ' isn’t here yet. Cameras on the master move to it when it arrives.');
  });
  masterAuto.addEventListener('change', () => {
    masterRcp = { ...masterRcp, autoAdd: masterAuto.checked };
    masterKnown = true;
    if (masterAuto.checked) for (const camera of workingCameras()) presetAutoMaster(camera);
    renderCameras();
    remember();
    const edits = masterAuto.checked ? autoAddEdits() : [];
    if (edits.length) editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action="confirm-master-change"]');
    if (!button) return;
    const from = masterController()?.id ?? '', next = button.dataset.master;
    $('modal-layer').hidden = true;
    if (device(next) && next !== from) setMaster(next, masterMoves(next));
  });
  // The list follows the Devices list: a renamed, added or removed controller shows at once.
  const renderLansBeforeMaster = renderLans;
  renderLans = function() { renderLansBeforeMaster(); paintMaster(); };
  const restoreSavedListsBeforeMaster = restoreSavedLists;
  function restoreMaster(plan) {
    const saved = plan?.master;
    masterKnown = !!saved && typeof saved === 'object';
    masterRcp = { id: typeof saved?.id === 'string' ? saved.id : '', autoAdd: saved?.autoAdd === true };
    paintMaster();
  }
  restoreSavedLists = function(plan) { restoreSavedListsBeforeMaster(plan); restoreMaster(plan); };
  // Another copy's saved master is drawn into this one unless this copy has changed its own since the plan it held.
  function adoptSavedMaster(from, to) {
    const of = plan => JSON.stringify({ id: typeof plan?.master?.id === 'string' ? plan.master.id : '', autoAdd: plan?.master?.autoAdd === true });
    if (of(from) === of(to) || from && JSON.stringify({ id: masterRcp.id, autoAdd: masterRcp.autoAdd }) !== of(from)) return;
    restoreMaster(to);
  }
  const snapshotPlanBeforeMaster = snapshotPlan;
  snapshotPlan = function(uiState) { const master = savedMaster(); return { ...snapshotPlanBeforeMaster(uiState), ...(master ? { master } : {}) }; };
  paintMaster();
