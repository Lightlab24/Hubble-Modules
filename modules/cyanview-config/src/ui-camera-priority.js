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
  function cameraPriorityShown(camera) {
    if (cameraPriorityDrafts.has(camera.id)) return cameraPriorityDrafts.get(camera.id);
    const reported = cameraControlState.cameras?.[camera.id]?.priority;
    return reported === 'camera' || reported === 'post' ? reported : null;
  }
  const cameraPriorityOwn = camera => !importedCamera(camera) && !!camera.elementKey && !camera.deleting && !camera.foreign;
  function cameraPriorityRows(sheetId) {
    return sheetCameras(sheetId).filter(camera => cameraPriorityOwn(camera) && cameraPriorityShown(camera) !== null);
  }
  function cameraPriorityCell(camera) {
    const shown = cameraPriorityOwn(camera) ? cameraPriorityShown(camera) : null;
    if (shown === null) return '<span class="hc-caption" title="' + esc(importedCamera(camera) ? 'A REMI copy follows the camera it comes from' : 'This camera hasn’t reported a post processor priority') + '">—</span>';
    const where = 'camera ' + camera.number + ' on ' + (device(camera.device)?.name || camera.device), busy = cameraPriorityDrafts.has(camera.id);
    const choice = on => '<button type="button" data-action="camera-priority" data-priority="' + (on ? 'camera' : 'post') + '" data-priority-row="' + esc(camera.id) +
      '" aria-pressed="' + String((shown === 'camera') === on) + '"' + (busy ? ' disabled' : '') + '>' + (on ? 'Camera' : 'Post') + '</button>';
    return '<span class="hc-segment hc-camera-priority-switch" role="group" aria-label="Priority for ' + esc(where) + '" title="Which has priority: the camera, or its post processor">' + choice(true) + choice(false) + '</span>';
  }
  function cameraPriorityHeader(sheetId) {
    const rows = cameraPriorityRows(sheetId), states = rows.map(cameraPriorityShown);
    const all = value => states.length > 0 && states.every(state => state === value);
    const button = on => '<button type="button" data-action="camera-priority-all" data-priority="' + (on ? 'camera' : 'post') + '" data-priority-sheet="' + esc(sheetId) +
      '" aria-pressed="' + String(all(on ? 'camera' : 'post')) + '"' + (!rows.length || cameraPriorityBusy ? ' disabled' : '') + '>' + (on ? 'All camera' : 'All post') + '</button>';
    return '<span class="hc-segment hc-camera-priority-all" data-priority-header="' + esc(sheetId) + '" role="group" aria-label="Priority for every camera on this sheet"' + (rows.length ? '' : ' title="No camera on this sheet reports its priority"') + '>' + button(true) + button(false) + '</span>';
  }
  function paintCameraPriority() {
    for (const cell of root.querySelectorAll('td[data-column="priority"][data-camera]')) {
      const camera = cameras.find(row => row.id === cell.dataset.camera);
      const markup = camera ? cameraPriorityCell(camera) : '';
      // Compared with what was last painted: the browser writes a disabled button back differently than it was given.
      if ((cell.paintedPriority ?? cell.innerHTML) !== markup) { cell.innerHTML = markup; cell.paintedPriority = markup; }
    }
    // The header's two buttons stay the same elements, so one that has the keyboard keeps it; only what changed is set.
    const next = document.createElement('template');
    for (const header of root.querySelectorAll('[data-priority-header]')) {
      next.innerHTML = cameraPriorityHeader(header.dataset.priorityHeader);
      const why = next.content.firstElementChild.getAttribute('title');
      if (why === null) { if (header.hasAttribute('title')) header.removeAttribute('title'); } else if (header.title !== why) header.title = why;
      for (const [index, button] of [...header.children].entries()) {
        const other = next.content.firstElementChild.children[index];
        if (!other) continue;
        if (button.getAttribute('aria-pressed') !== other.getAttribute('aria-pressed')) button.setAttribute('aria-pressed', other.getAttribute('aria-pressed'));
        if (button.disabled !== other.disabled) button.disabled = other.disabled;
      }
    }
  }
  const paintCameraControlBeforePriority = paintCameraControl;
  paintCameraControl = function() { paintCameraControlBeforePriority(); paintCameraPriority(); };
  async function sendCameraPriority(rows, cameraFirst) {
    rows = rows.filter(camera => cameraPriorityOwn(camera) && !cameraPriorityDrafts.has(camera.id));
    if (!rows.length) return;
    if (!moduleBridge || moduleBridge.preview) { toast('Sample data does not send commands to equipment'); return; }
    const wanted = cameraFirst ? 'camera' : 'post';
    for (const camera of rows) cameraPriorityDrafts.set(camera.id, wanted);
    cameraPriorityBusy++;
    paintCameraPriority();
    try {
      const reply = await moduleBridge.cameraPriority(rows.map(camera => ({ cameraId: camera.id, cameraFirst })));
      const results = Array.isArray(reply?.results) ? reply.results : [], failed = results.filter(result => !result.ok);
      const done = rows.length - failed.length, what = cameraFirst ? 'Camera has priority' : 'Post has priority';
      const named = id => { const camera = cameras.find(row => row.id === id); return camera ? 'camera ' + camera.number : 'a camera'; };
      toast((done ? what + ' on ' + (rows.length === 1 ? named(rows[0].id) : done + (done === 1 ? ' camera' : ' cameras')) : 'Priority not changed') +
        (failed.length ? ' · ' + (failed.length === 1 ? named(failed[0].cameraId) + ': ' + failed[0].message : failed.length + ' not set: ' + [...new Set(failed.map(result => result.message))].slice(0, 2).join(', ')) : ''));
    } catch (error) {
      toast(error.message || 'Priority could not be changed');
    } finally {
      cameraPriorityBusy--;
      for (const camera of rows) cameraPriorityDrafts.delete(camera.id);
      try { applyCameraControlState(await moduleBridge.controlState()); } catch { /* The next state brings it. */ }
      paintCameraPriority();
    }
  }
  // The header's buttons sit on the column's heading, so a press doesn't also select or sort the column.
  for (const type of ['pointerdown', 'mousedown']) root.addEventListener(type, event => {
    if (event.target.closest?.('[data-priority-header]')) event.stopPropagation();
  }, true);
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action="camera-priority"],button[data-action="camera-priority-all"]');
    if (!button || button.disabled) return;
    event.stopPropagation();
    const cameraFirst = button.dataset.priority === 'camera';
    if (button.dataset.action === 'camera-priority-all') {
      void sendCameraPriority(cameraPriorityRows(button.dataset.prioritySheet).filter(camera => cameraPriorityShown(camera) !== button.dataset.priority), cameraFirst);
      return;
    }
    const camera = cameras.find(row => row.id === button.dataset.priorityRow);
    if (camera && cameraPriorityShown(camera) !== button.dataset.priority) void sendCameraPriority([camera], cameraFirst);
  }, true);
