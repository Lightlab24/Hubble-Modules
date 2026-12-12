  // How many cameras a sheet has is a number box. Raising it adds rows at the end, numbered on from
  // the highest camera (the first on a RIO can take the RIO's own number, see ui-defaults.js), and lowering it takes rows off the end. A row that never reached a controller
  // goes at once; one that did is only marked for delete, and waits under Not sent like any delete.
  // Copies made on another controller aren't counted, because they're removed from where they came from.
  const cameraCountLimit = 512;
  // Cameras the count box marked for delete, so raising it again brings those back. One deleted
  // with its own bin stays deleted.
  const countMarked = new Set();
  // Cameras the count box took off that had never been sent, newest last, so raising it again brings those back
  // as they were instead of making blank rows (Dec 12, 2026).
  let countRemoved = [];
  function countedCameras(sheetId) {
    return sheetCameras(sheetId).filter(camera => !importedCamera(camera) && !camera.removeStaged && !camera.deleting);
  }
  function cameraCountControl(sheetId) {
    const count = countedCameras(sheetId).length;
    const label = sheetId === cameraSetupSheet ? 'Number of cameras' : 'Number of cameras on ' + (device(sheetId)?.name ?? sheetId);
    return '<span class="hc-count" data-camera-count="' + esc(sheetId) + '"><span class="hc-count-label" aria-hidden="true">Cameras</span><span class="hc-stepper">' +
      '<button type="button" data-count-step="-1" aria-label="One camera fewer"' + (count ? '' : ' disabled') + '>' + icon('minus') + '</button>' +
      '<input class="hc-mono" data-count-input inputmode="numeric" value="' + count + '" aria-label="' + esc(label) + '" autocomplete="off" spellcheck="false">' +
      '<button type="button" data-count-step="1" aria-label="One camera more">' + icon('plus') + '</button></span></span>';
  }
  function paintCameraCounts() {
    for (const control of root.querySelectorAll('[data-camera-count]')) {
      const count = countedCameras(control.dataset.cameraCount).length, input = control.querySelector('[data-count-input]');
      if (document.activeElement !== input && input.value !== String(count)) input.value = String(count);
      control.querySelector('[data-count-step="-1"]').disabled = !count;
      control.querySelector('[data-count-step="1"]').disabled = cameras.length >= cameraCountLimit;
    }
  }
  function setCameraCount(sheetId, wanted) {
    const own = countedCameras(sheetId), target = Math.max(0, Math.round(wanted));
    if (!Number.isFinite(target) || target === own.length) { paintCameraCounts(); return; }
    if (target > own.length) {
      // Cameras the count box marked for delete come back first, from the top, before any new row is made.
      const marked = sheetCameras(sheetId).filter(camera => countMarked.has(camera) && camera.removeStaged && !camera.jobs && !camera.deleting).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).slice(0, target - own.length);
      for (const camera of marked) countMarked.delete(camera);
      if (marked.length) stageRemoval(marked, false);
      let missing = target - own.length - marked.length;
      // Then the ones it removed that had never been sent, unless their number has been taken since or ⌘Z already
      // put them back.
      const taken = () => new Set(cameras.map(camera => String(camera.number)));
      const back = [];
      for (const entry of [...countRemoved].reverse()) {
        if (back.length >= missing) break;
        if (entry.sheetId !== sheetId || cameras.includes(entry.camera) || cameras.length + back.length >= cameraCountLimit) continue;
        if (taken().has(String(entry.camera.number)) || back.some(other => String(other.camera.number) === String(entry.camera.number))) continue;
        back.push(entry);
      }
      countRemoved = countRemoved.filter(entry => !back.includes(entry) && !cameras.includes(entry.camera));
      if (back.length) { restoreToWorkspace(back); missing -= back.length; if (missing <= 0) { renderCameras(); remember(); } }
      if (missing > 0) addCameraRows(sheetId === cameraSetupSheet ? '' : sheetId, missing, countedCameras(sheetId));
      else paintCameraCounts();
    } else {
      // From the end, so the cameras at the top keep their place.
      const rows = [...own].filter(camera => !camera.jobs).sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0)).slice(0, own.length - target);
      for (const camera of rows) countMarked.add(camera);
      // A row nothing was typed into has nothing to bring back: the count makes a new one, numbered on from the highest.
      const filledIn = camera => camera.model !== 'Choose model…' || !!String(camera.ip ?? '').trim() || camera.device !== '' || !!camera.blankDevice;
      const fresh = rows.filter(camera => camera.isNew && !camera.elementKey && !camera.createState && !camera.removeStaged && filledIn(camera)).map(camera => ({ camera, index: cameras.indexOf(camera), sheetId }));
      stageRemoval(rows, true);
      countRemoved = [...countRemoved, ...fresh.filter(entry => !cameras.includes(entry.camera))].slice(-cameraCountLimit);
      paintCameraCounts();
    }
  }
  function addCameraRows(deviceId, count, own) {
    const room = cameraCountLimit - cameras.length;
    if (room <= 0) { toast('Camera capacity reached'); paintCameraCounts(); return; }
    if (count > room) toast('Only ' + room + ' more ' + (room === 1 ? 'camera fits' : 'cameras fit'));
    // A new row starts with no model. It took the model of the last camera until Dec 4, 2026, when the user found new
    // cameras set to an FX3 (Alpha-USB) because camera 9 was one, and asked for that to stop. Choosing its model fills in
    // its name, address and login from Defaults, as it does on any camera whose name and address still follow them.
    const model = 'Choose model…', usb = false;
    const used = new Set((deviceId ? cameras.filter(camera => camera.device === deviceId) : cameras).map(camera => Number(camera.number)).filter(Number.isFinite));
    let next = Math.max(0, ...used) + 1;
    // On a RIO the first new camera takes the RIO's own number, when Defaults says so and it is free.
    const rio = deviceId ? rioCameraNumber(deviceId) : null;
    const added = Array.from({ length: Math.min(count, room) }, (_, index) => {
      let taken = index === 0 && rio !== null ? rio : next;
      while (used.has(taken)) taken++;
      used.add(taken);
      next = Math.max(next, taken + 1);
      const number = String(taken);
      const row = { id: 'new-camera-' + crypto.randomUUID(), device: deviceId, number, name: 'Camera ' + number, model, ip: '', lens: 'None', lensPort: 'None', online: null, pending: true, result: model === 'Choose model…' ? 'Incomplete' : 'Pending', port: usb ? '' : '80', login: usb ? '' : 'admin', password: '', isNew: true, dirty: new Set(['number', 'name', 'model', 'ip']), revision: 0, jobs: 0 };
      // With cameras added to the master automatically, a camera made with no controller starts on the master.
      if (!deviceId && masterAutoAdds()) { row.followMaster = true; row.device = masterController()?.id ?? ''; }
      // Its name, address and login from Defaults.
      applyCameraDefaults(row);
      return row;
    });
    cameras.push(...added);
    if (deviceId) openControllers.add(deviceId);
    renderCameras();
    if (ui.sendMode === 'Auto send' && deviceId) {
      const ready = added.filter(camera => !valid(camera, 'camera'));
      if (ready.length) sendItems(ready, 'camera');
    }
    remember();
  }
  const renderCamerasBeforeCounts = renderCameras;
  renderCameras = function(...args) { const drawn = renderCamerasBeforeCounts(...args); paintCameraCounts(); return drawn; };

  root.addEventListener('click', event => {
    const step = event.target.closest('[data-count-step]');
    if (!step || step.disabled) return;
    const sheetId = step.closest('[data-camera-count]').dataset.cameraCount;
    setCameraCount(sheetId, countedCameras(sheetId).length + Number(step.dataset.countStep));
  });
  root.addEventListener('keydown', event => {
    const input = event.target;
    if (!input.matches?.('[data-count-input]')) return;
    const sheetId = input.closest('[data-camera-count]').dataset.cameraCount;
    if (event.key === 'Enter') { event.preventDefault(); setCameraCount(sheetId, Number(input.value)); input.select(); }
    else if (event.key === 'Escape') { event.preventDefault(); input.value = String(countedCameras(sheetId).length); input.blur(); }
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      setCameraCount(sheetId, countedCameras(sheetId).length + (event.key === 'ArrowUp' ? 1 : -1));
      input.value = String(countedCameras(sheetId).length);
    }
  });
  root.addEventListener('change', event => {
    const input = event.target;
    if (!input.matches?.('[data-count-input]')) return;
    const value = input.value.trim();
    if (/^\d+$/.test(value)) setCameraCount(input.closest('[data-camera-count]').dataset.cameraCount, Number(value));
    else paintCameraCounts();
  });
  root.addEventListener('focusout', event => {
    if (event.target.matches?.('[data-count-input]')) queueMicrotask(paintCameraCounts);
  });
