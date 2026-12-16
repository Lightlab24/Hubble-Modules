  // How many cameras a sheet has is a number box. Raising it adds rows at the end, numbered on from
  // the highest camera (the first on a RIO can take the RIO's own number, see ui-defaults.js), and lowering it takes rows off the end. A row that never reached a controller
  // goes at once; one that did is only marked for delete, and waits under Not sent like any delete.
  // Copies made on another controller aren't counted, because they're removed from where they came from.
  const cameraCountLimit = 512;
  function countedCameras(sheetId) {
    return sheetCameras(sheetId).filter(camera => !camera.deleting);
  }
  // The count is Hubble's stepper, in a place its strip keeps for it.
  function cameraCountControl(sheetId) { return controlSlot('camera-count', sheetId, 'hc-count'); }
  controlMounts['camera-count'] = (root, sheetId) => hubbleStepper({ root, label: 'Number of cameras', layout: 'inline',
    getState: () => ({ value: countedCameras(sheetId).length, min: 0, max: Math.max(countedCameras(sheetId).length, cameraCountLimit), step: 1 }),
    onValueChange: value => setCameraCount(sheetId, value) });
  function paintCameraCounts() { placeControls(); }
  function setCameraCount(sheetId, wanted) {
    const own = countedCameras(sheetId), target = Math.max(0, Math.round(wanted));
    if (!Number.isFinite(target) || target === own.length) { paintCameraCounts(); return; }
    if (target > own.length) {
      addCameraRows('', target - own.length, own);
    } else {
      // From the end, so the cameras at the top keep their place.
      let rows = [...own].filter(camera => !camera.jobs).sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0)).slice(0, own.length - target);
      // It takes away only cameras that were never sent, and stops at one that is on a controller: that is deleted from its row.
      const stop = rows.findIndex(camera => camera.elementKey);
      if (stop >= 0) { const held = rows[stop]; rows = rows.slice(0, stop); toast('Camera ' + held.number + ' is on ' + controllerName(held.device) + '. Delete it with the bin on its row.'); }
      if (rows.length) stageRemoval(rows, true);
      paintCameraCounts();
    }
  }
  function addCameraRows(deviceId, count, own) {
    const room = cameraCountLimit - cameras.length;
    if (room <= 0) { failureToast('A project holds 512 cameras at most.'); paintCameraCounts(); return; }
    if (count > room) failureToast('Only ' + room + ' more ' + (room === 1 ? 'camera fits' : 'cameras fit') + ': a project holds 512 cameras at most.');
    // A new row starts with no model. It took the model of the last camera until Dec 4, 2026, when the user found new
    // cameras set to an FX3 (Alpha-USB) because camera 9 was one, and asked for that to stop. Choosing its model fills in
    // its name, address and login from Defaults, as it does on any camera whose name and address still follow them.
    const model = 'Choose model…', usb = false;
    const used = new Set((deviceId ? cameras.filter(camera => camera.device === deviceId) : cameras).map(camera => Number(camera.number)).filter(Number.isFinite));
    let next = Math.max(0, ...used) + 1;
    const added = Array.from({ length: Math.min(count, room) }, (_, index) => {
      let taken = next;
      while (used.has(taken)) taken++;
      used.add(taken);
      next = Math.max(next, taken + 1);
      const number = String(taken);
      const row = { id: 'new-camera-' + crypto.randomUUID(), device: deviceId, number, name: 'Camera ' + number, model, ip: '', lens: 'None', lensPort: 'None', online: null, pending: true, result: model === 'Choose model…' ? 'Incomplete' : 'Pending', port: '', login: usb ? '' : 'admin', password: '', isNew: true, dirty: new Set(['number', 'name', 'model', 'ip']), revision: 0, jobs: 0 };
      // Its name, address and login from Defaults.
      applyCameraDefaults(row);
      return row;
    });
    cameras.push(...added);
    if (deviceId) openControllers.add(deviceId);
    // In the plan first: a row's controller and REMI cells are drawn from it.
    remember();
    renderCameras();
  }
  const renderCamerasBeforeCounts = renderCameras;
  renderCameras = function(...args) { const drawn = renderCamerasBeforeCounts(...args); paintCameraCounts(); return drawn; };
