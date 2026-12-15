  // ── Camera Priority (asked Dec 7, 2026) ────────────────────────────────────────────────────────────────────────────
  // "i wanted camera priority to be a switch that set all cameras ... easily, not an action", then "it should just be a
  // switch for the user, which has priority camera or post". A Priority column on the camera sheets with a Camera | Post
  // switch: Camera gives the camera priority over its post processor (VP4) and keeps the post processor in use, Post gives
  // the post processor priority, as the RCP panel's Proc/VP4 › Priority page does. The column's header has All camera and
  // All post for every camera on the sheet. Each goes at once, the switch moves straight away, and the camera's own report
  // then settles it. A camera that reports no priority, or a REMI copy, which follows its camera, has none to change.
  // A new camera Hubble adds takes Camera Priority from Defaults.
  const cameraPriorityDrafts = new Map();
  let cameraPriorityBusy = 0;
  // 'camera', 'post', or null while the camera reports none.
  // What was chosen for the camera here comes before what it reports (asked Dec 14, 2026: "we should be able to set up
  // priority before the cameras are online or not. That shouldn't wait for the RCP"): the choice is kept on the camera's
  // row (`priority`), saved with the plan, and the camera is put that way when its controller connects (the control
  // service's applyWantedPriority). A camera nothing was chosen for shows what it reports.
  const cameraPriorityWanted = camera => camera.priority === 'camera' || camera.priority === 'post' ? camera.priority : null;
  const cameraPriorityReported = camera => { const reported = cameraControlState.cameras?.[camera.id]?.priority; return reported === 'camera' || reported === 'post' ? reported : null; };
  function cameraPriorityShown(camera) {
    if (cameraPriorityDrafts.has(camera.id)) return cameraPriorityDrafts.get(camera.id);
    return cameraPriorityWanted(camera) ?? cameraPriorityReported(camera);
  }
  // A camera that is not on a controller yet has a priority to choose too: only a REMI copy, which follows its camera,
  // and a camera Hubble did not set up have none.
  const cameraPriorityOwn = camera => !importedCamera(camera) && !camera.deleting && !camera.foreign;
  function cameraPriorityRows(sheetId) {
    return sheetCameras(sheetId).filter(cameraPriorityOwn);
  }
  // The cell holds Hubble's Camera | Post switch (a segmented cell of the page kit's sheet, cameraPrioritySheetCell).
  function cameraPriorityCell(camera) {
    if (!cameraPriorityOwn(camera)) return '<span data-hubble-cell-empty data-hubble-tip="' + esc(importedCamera(camera) ? 'A REMI copy follows the camera it comes from' : 'Hubble did not set up this camera') + '"></span>';
    return '<span data-hubble-cell-control data-hubble-tip="Which has priority: the camera, or its post processor"></span>';
  }
  /** What Hubble draws in the cell: the switch, off while a change to it is on its way. */
  function cameraPrioritySheetCell(camera) {
    if (!cameraPriorityOwn(camera)) return { value: '', readOnly: true };
    // Neither chosen nor reported yet: the switch is there with neither side on, and a press chooses.
    const cell = { kind: 'segmented', value: cameraPriorityShown(camera) ?? '', choices: [{ value: 'camera', label: 'Camera' }, { value: 'post', label: 'Post' }] };
    return cameraPriorityDrafts.has(camera.id) ? { ...cell, disabledReason: 'Priority is being changed on camera ' + camera.number } : cell;
  }
  // The column's heading carries Hubble's switch for every camera on the sheet: All Camera or All Post (a control the
  // heading's slot holds, ui-hubble-controls.js). Neither side is lit while the cameras differ.
  function cameraPriorityHeader(sheetId) {
    return '<span class="hc-camera-priority-all" data-priority-header="' + esc(sheetId) + '">' + controlSlot('priority-all', sheetId) + '</span>';
  }
  controlMounts['priority-all'] = (slot, sheetId) => segmentedControl(slot, 'All', () => {
    const rows = cameraPriorityRows(sheetId), states = rows.map(cameraPriorityShown);
    const all = value => states.length > 0 && states.every(state => state === value);
    return { value: all('camera') ? 'camera' : all('post') ? 'post' : '', options: [{ value: 'camera', label: 'Camera' }, { value: 'post', label: 'Post' }],
      disabled: !rows.length || cameraPriorityBusy > 0, disabledReason: !rows.length ? 'No camera on this sheet has a priority to set' : cameraPriorityBusy ? 'Priority is being changed' : undefined };
  }, value => {
    void sendCameraPriority(cameraPriorityRows(sheetId).filter(camera => cameraPriorityShown(camera) !== value), value === 'camera');
  });
  // What Hubble's switch shows for each camera, as last told to Hubble: Camera and Post are the same cell, so a
  // report that moves the switch writes nothing.
  const cameraPriorityShownTold = new Map();
  let priorityHeadersTold = '';
  function paintCameraPriority() {
    let changed = false;
    for (const camera of cameras) {
      const shown = JSON.stringify(cameraPrioritySheetCell(camera));
      if (cameraPriorityShownTold.get(camera.id) !== shown) { cameraPriorityShownTold.set(camera.id, shown); changed = true; }
    }
    for (const cell of root.querySelectorAll('td[data-column="priority"][data-camera]')) {
      const camera = cameras.find(row => row.id === cell.dataset.camera);
      const markup = camera ? cameraPriorityCell(camera) : '';
      // Compared with what was last painted: Hubble draws its switch into the slot, so the cell itself always differs.
      if ((cell.paintedPriority ?? '') !== markup) { cell.innerHTML = markup; cell.paintedPriority = markup; changed = true; }
    }
    // The headings' All switch follows the cameras' switches and whether a change is on its way.
    const headers = cameraPriorityBusy + ' ' + [...placedControls.values()].filter(entry => entry.slot.dataset.control === 'priority-all').length;
    if (changed || headers !== priorityHeadersTold) {
      priorityHeadersTold = headers;
      for (const entry of placedControls.values()) if (entry.slot.dataset.control === 'priority-all') entry.control?.refresh();
    }
    // Told only after a change (see paintCameraEnabled).
    if (changed) refreshCameraStates();
  }
  const paintCameraControlBeforePriority = paintCameraControl;
  paintCameraControl = function() { paintCameraControlBeforePriority(); paintCameraPriority(); };
  async function sendCameraPriority(rows, cameraFirst) {
    rows = rows.filter(camera => cameraPriorityOwn(camera) && !cameraPriorityDrafts.has(camera.id));
    if (!rows.length) return;
    const wanted = cameraFirst ? 'camera' : 'post';
    // The choice is the camera's from now on, online or not, and saved. A camera that is reporting its priority is sent
    // it at once; any other gets it when its controller connects, and its cell already shows it.
    const before = new Map(rows.map(camera => [camera.id, camera.priority]));
    // A camera that is here and would not take it keeps what was chosen for it before, so its switch goes back.
    const putBack = ids => { for (const camera of cameras) if (ids.includes(camera.id) && camera.priority === wanted) { if (before.get(camera.id) === undefined) delete camera.priority; else camera.priority = before.get(camera.id); } remember(); };
    for (const camera of rows) camera.priority = wanted;
    remember();
    // Whether a camera is reporting is the control service's to say (this page's reading of it can be a moment old), so
    // every camera that is on a controller is asked for; one that is not here yet answers `later` and keeps the choice.
    rows = rows.filter(camera => !!camera.elementKey);
    if (!rows.length) { paintCameraPriority(); return; }
    if (!moduleBridge || moduleBridge.preview) { paintCameraPriority(); toast('Sample data does not send commands to equipment'); return; }
    for (const camera of rows) cameraPriorityDrafts.set(camera.id, wanted);
    cameraPriorityBusy++;
    paintCameraPriority();
    try {
      const reply = await moduleBridge.cameraPriority(rows.map(camera => ({ cameraId: camera.id, cameraFirst })));
      const results = Array.isArray(reply?.results) ? reply.results : [], failed = results.filter(result => !result.ok && !result.later), later = results.filter(result => !result.ok && result.later).length;
      if (failed.length) putBack(failed.map(result => result.cameraId));
      if (!failed.length && later === rows.length) return;
      const done = rows.length - failed.length - later, what = cameraFirst ? 'Camera has priority' : 'Post has priority';
      const named = id => { const camera = cameras.find(row => row.id === id); return camera ? 'camera ' + camera.number : 'a camera'; };
      (failed.length ? failureToast : toast)((done ? what + ' on ' + (rows.length - later === 1 ? named(results.find(result => result.ok)?.cameraId ?? rows[0].id) : done + (done === 1 ? ' camera' : ' cameras')) : 'Priority not changed') +
        (failed.length ? ' · ' + (failed.length === 1 ? named(failed[0].cameraId) + ': ' + failed[0].message : failed.length + ' not set: ' + [...new Set(failed.map(result => result.message))].slice(0, 2).join(', ')) : ''));
    } catch (error) {
      putBack(rows.map(camera => camera.id));
      failureToast(error.message || 'Priority could not be changed');
    } finally {
      cameraPriorityBusy--;
      for (const camera of rows) cameraPriorityDrafts.delete(camera.id);
      try { applyCameraControlState(await moduleBridge.controlState()); } catch { /* The next state brings it. */ }
      paintCameraPriority();
    }
  }
  // The heading's switch sits on the column's heading, so a press on it doesn't also select or sort the column.
  for (const type of ['pointerdown', 'mousedown']) root.addEventListener(type, event => {
    if (event.target.closest?.('[data-priority-header]')) event.stopPropagation();
  }, true);
