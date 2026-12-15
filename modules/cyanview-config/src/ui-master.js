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
  masterControl.setAttribute('data-hubble-group', '');
  masterControl.innerHTML = '<span data-hubble-label>Master RCP</span><select data-hubble-field data-hubble-key="master-rcp" data-role="master-rcp" aria-label="Master RCP"></select>' +
    '<span class="cv-control-slot cv-auto-add" data-slot="auto-add" data-hubble-tip="A camera on a RIO or its own RCP is sent on to the master, and a camera with no controller gets the master as its Source."></span>';
  root.querySelector('.hc-module-title').after(masterControl);
  const masterSelect = masterControl.querySelector('select');
  function masterAutoAdds() { return !!masterRcp && masterRcp.autoAdd === true; }
  // Auto add is Hubble's switch: on or off, at once.
  let masterAutoSwitch = null;
  void hubbleSwitch({ root: masterControl.querySelector('[data-slot="auto-add"]'), label: 'Auto add', layout: 'inline', getState: () => ({ checked: masterAutoAdds() }), onCheckedChange: setMasterAuto }).then(mounted => { masterAutoSwitch = mounted; });
  let masterOptions = '';
  function paintMaster() {
    const kinds = [['RCP', 'RCPs'], ['Gateway', 'Gateways']], candidates = masterCandidates();
    const markup = '<option value="">Not set</option>' + kinds.map(([kind, label]) => {
      const list = candidates.filter(d => kindOf(d) === kind);
      return list.length ? '<optgroup label="' + label + '">' + list.map(d => '<option value="' + esc(d.id) + '">' + esc(d.name || d.serial) + '</option>').join('') + '</optgroup>' : '';
    }).join('') + (() => {
      const waiting = blankDeviceList().filter(blank => ['RCP', 'Gateway'].includes(blank.kind)).sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.number - b.number);
      return waiting.length ? '<optgroup label="Planned">' + waiting.map(blank => '<option value="' + esc(blank.id) + '">' + esc(blank.name) + '</option>').join('') + '</optgroup>' : '';
    })();
    if (markup !== masterOptions) { masterSelect.innerHTML = markup; masterOptions = markup; }
    const value = masterController()?.id ?? masterBlank()?.id ?? '';
    if (masterSelect.value !== value) masterSelect.value = value;
    masterAutoSwitch?.refresh();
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
  // Cameras added to the master: one with no controller, planned or here, gets the master as its Source, and one on a RIO or its own
  // RCP with no Master RCP of its own gets the project's. Everything is staged as if it had been typed.
  function autoAddEdits() {
    const master = masterController(), edits = [];
    for (const camera of workingCameras()) {
      const wanted = wantedRoute(camera);
      // A camera planned on a RIO or RCP that isn't here yet keeps it (asked Dec 14, 2026: "if you have RIOs planned on
      // cameras and you turn that on, it shouldn't reconfigure that"). The master is set ahead for it instead
      // (presetAutoMaster), so it is added to the master through REMI when its device connects.
      if (!wanted.source && cameraBlankDevice(camera)) continue;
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
      moving.followers.length ? plural(moving.followers.length, 'camera whose Type is Master moves', 'cameras whose Type is Master move') + ' from ' + esc(old) + ' to ' + esc(to) + '.' : '',
      moving.sent.length ? plural(moving.sent.length, 'camera that is sent on to the master is', 'cameras that are sent on to the master are') + ' sent on to ' + esc(to) + ' instead.' : '',
      'Keys set to Master RCP go to ' + esc(to) + ' at once. ' + (ui.sendMode === 'Auto send' ? 'The camera changes wait under Not sent until you press Send, also in Auto send: a move between controllers is never sent on its own.' : 'The camera changes wait under Not sent until you press Send.'),
    ].filter(Boolean);
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review" aria-label="Change the Master RCP"><div class="hc-modal-head"><div><h3>Make ' + esc(to) + ' the Master RCP?</h3><p>' + esc(old) + ' is the master now.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-master-change" data-master="' + esc(next) + '">Change master</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-master-change"]').focus();
  }
  masterSelect.addEventListener('change', () => {
    const from = masterController()?.id ?? masterBlank()?.id ?? '', next = masterSelect.value;
    if (next === from) return;
    const moving = device(next) ? masterMoves(next) : { followers: [], sent: [] };
    // Only a change from one master that is here to another moves cameras between controllers, so only that asks.
    const leaving = [...moving.followers, ...moving.sent].filter(camera => camera.device !== '');
    if (device(from) && device(next) && leaving.length) { masterSelect.value = from; reviewMasterChange(from, next, moving); return; }
    setMaster(next, moving);
    // A first master moves nothing between devices, but the cameras whose Type is Master now have somewhere to go: it
    // says how many, and that they wait to be sent (Dec 12, 2026).
    if (device(next) && !device(from) && moving.followers.length) toast(moving.followers.length + (moving.followers.length === 1 ? ' camera goes' : ' cameras go') + ' on ' + device(next).name + ' · ' + (moving.followers.length === 1 ? 'it waits' : 'they wait') + ' under Not sent');
    // One that isn't here yet takes nothing now: the cameras that follow the master move to it when it arrives.
    if (blankDevice(next) && workingCameras().some(camera => camera.followMaster === true && camera.device !== '')) toast(blankDevice(next).name + ' is planned. Cameras on the master move to it when its box arrives.');
  });
  function setMasterAuto(on) {
    masterRcp = { ...masterRcp, autoAdd: on };
    masterKnown = true;
    if (on) for (const camera of workingCameras()) presetAutoMaster(camera);
    renderCameras();
    remember();
    const edits = on ? autoAddEdits() : [];
    if (edits.length) editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true);
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action="confirm-master-change"]');
    if (!button) return;
    const from = masterController()?.id ?? '', next = button.dataset.master;
    closePageDialog();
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
