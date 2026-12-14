  // ----- A box comes off its name (asked Dec 14, 2026) -----
  // "i need to be about to delete a Rio from a Roi Name which would then delete it from the camera its attached to,
  // when deleting the rio form the rio name, we have to say its a local change", and "our RIO names should stay the
  // same and rios are attached to them". A name on Devices (Rio C1, its number, its LAN IP, its cameras, the keys and
  // the REMI set to it) is the project's, and a box is attached to it: ui-blank-devices.js attaches one (a box takes
  // over a device that isn't here yet). This is the way back. Not here yet in a device's Serial list, or Delete or
  // Backspace on that cell, takes the box off:
  // - The name stays on Devices as a device that isn't here yet, with the same number, name and LAN IP, and reads
  //   Planned. The box leaves Devices, and is under Found again if Discover saw it.
  // - The project's cameras on it stay in the project and wait on the name, as cameras do on any device that isn't
  //   here yet. So do the Master RCP, when the name was it, and the REMI set ahead to it.
  // - It is a change in Hubble only (our reading of "a local change"): nothing is sent to the box and nothing waits
  //   under Not sent. The box keeps its own name, addresses and cameras. The Serial cell's tip and the toast say so.
  // - ⌘Z, or Undo on the toast, puts the box back on the name with what it held; ⇧⌘Z takes it off again.
  // - The same box given the name again finds its cameras: one the box still reports as it was left is the project's
  //   camera again, and no question is asked about it. One changed since is asked about, as for any box.
  // Nothing new is saved: the name is a `blankDevices` entry and each camera waits with `blankDevice`, as before.
  const NOT_HERE_YET = 'Not here yet';
  // What was taken off, by the id of the name left behind, so Undo can put it back.
  const boxesOffNames = new Map();
  let newestBoxOff = '';
  const boxOffTip = d => 'Not here yet, or Delete, takes ' + d.serial + ' off ' + d.name + '. ' + d.name + ' stays with its cameras. A change in Hubble only: nothing is sent to the box.';
  /** What a device's Serial cell holds: the box on this name, or none. */
  function deviceSerialCell(d) {
    if (!deviceKinds.includes(d.kind)) return { value: String(d.serial ?? ''), readOnly: true };
    const busy = deviceBusy(d.id) ? 'A send to ' + d.name + ' is running' : '';
    return { value: String(d.serial ?? ''), choices: [{ value: String(d.serial ?? ''), label: String(d.serial ?? '') }, { value: NOT_HERE_YET, label: NOT_HERE_YET }], ...(busy ? { disabledReason: busy } : {}) };
  }
  /** Why a box can't come off its name right now, or nothing. */
  function boxOffBlock(d) {
    if (deviceBusy(d.id) || deviceAddBusy) return d.name + ' is busy. Try again when its send is done.';
    const kind = kindOf(d), other = blankDeviceList().find(blank => blank.kind === kind && blank.number === deviceNumber(d.number));
    return other ? (kindSingular[kind] ?? kind) + ' ' + other.number + ' is also planned as ' + other.name + '. Renumber or remove that one first.' : '';
  }
  function drawAfterBoxChange() { syncFilter(); renderLans(); renderCameras(); renderResults(); syncSummary(); remember(); }
  function takeBoxOffName(d, again = '') {
    const kind = kindOf(d), number = deviceNumber(d.number) ?? nextBlankNumber(kind), boxId = d.id, serial = d.serial, name = d.name;
    const first = deviceNetwork(d).lan[0], address = first && !first.blank && !lanRemoving(first) ? String(first.planned || first.current || '') : '';
    const lan = address && !address.includes('/') ? address + '/' + (defaults.devices[kind]?.mask || '16') : address;
    // The name it took over, if it did: keys set up on that one find the name again.
    const was = Object.entries(deviceAliases).find(([, to]) => to === boxId)?.[0];
    const id = again || (was && !blankDevice(was) ? was : 'blank-' + kind.toLowerCase() + '-' + crypto.randomUUID());
    const wasMaster = masterController()?.id === boxId, aliases = { ...deviceAliases };
    const entry = dropManagedDevice(boxId);
    if (!entry) return null;
    removedDevices.splice(removedDevices.indexOf(entry), 1);
    blankDevices = [...blankDeviceList(), { id, kind, number, name, lan }];
    blankKnown = true;
    // A camera whose Type is Master waits on the Master RCP, which is this name now. Every other one waits on the name.
    for (const { row } of entry.kept) if (row.followMaster !== true) row.blankDevice = id;
    deviceAliases = Object.fromEntries(Object.entries(deviceAliases).filter(([, to]) => to !== boxId));
    renamePresetTarget(boxId, id);
    if (wasMaster) { masterRcp = { ...masterRcp, id }; masterKnown = true; }
    boxesOffNames.set(id, { entry, aliases, wasMaster });
    drawAfterBoxChange();
    if (!replayingDeviceStep && deviceGrid?.history) {
      const replay = run => () => { replayingDeviceStep = true; try { run(); } finally { replayingDeviceStep = false; } };
      deviceGrid.history.recordChange({ undo: replay(() => { newestBoxOff = ''; putBoxBackOnName(id); }), redo: replay(() => { const box = device(boxId); if (box && !boxOffBlock(box)) takeBoxOffName(box, id); }) });
    }
    newestBoxOff = id;
    const waiting = entry.kept.length;
    toast(serial + ' taken off ' + name, { detail: 'A change in Hubble only: nothing is sent to the box. ' + name + ' stays, not here yet' + (waiting ? ', with ' + (waiting === 1 ? 'camera ' + entry.kept[0].row.number : waiting + ' cameras') + ' waiting on it' : '') + '.', undo: () => undoBoxOff(id) });
    return id;
  }
  function putBoxBackOnName(id) {
    const off = boxesOffNames.get(id);
    if (!off || device(off.entry.device.id)) return false;
    const boxId = off.entry.device.id, blank = blankDevice(id);
    boxesOffNames.delete(id);
    if (blank) removeBlankDevice(blank);
    for (const camera of cameras) if (camera.blankDevice === id) delete camera.blankDevice;
    for (const camera of cameras) if (camera.moveTo === id) delete camera.moveTo;
    renamePresetTarget(id, boxId);
    deviceAliases = { ...off.aliases };
    if (off.wasMaster && masterRcp?.id === id) { masterRcp = { ...masterRcp, id: boxId }; masterKnown = true; }
    returnManagedDevice(off.entry);
    drawAfterBoxChange();
    return true;
  }
  // The toast's Undo. While taking the box off is still the sheet's newest step it is undone as that step, so ⇧⌘Z
  // can take it off again; after another edit the box is put back directly.
  function undoBoxOff(id) {
    if (newestBoxOff === id && deviceGrid?.history?.state().undo) deviceGrid.history.undo();
    else putBoxBackOnName(id);
  }
  // The same box given the name again: a camera it still reports as the project left it is the project's again.
  function reclaimNameCameras(blank, d) {
    const own = new Set(), same = (a, b) => ['number', 'name', 'model', 'ip', 'lens'].every(field => String(a[field] ?? '') === String(b[field] ?? ''));
    for (const row of blankCameras(blank.id).filter(camera => camera.wasOn?.device === d.id && camera.wasOn.key && !camera.jobs)) {
      const back = cameras.find(camera => camera.device === d.id && camera.elementKey === row.wasOn.key && camera.foreign && !importedCamera(camera));
      if (!back || !same(row, back)) continue;
      delete back.foreign;
      cameras = cameras.filter(camera => camera !== row);
      own.add(back);
    }
    routeTreeMemo = null;
    return own;
  }
  const commitDeviceCellBeforeBoxOff = commitDeviceCell;
  commitDeviceCell = function(id, field, raw) {
    const d = field === 'serial' ? device(id) : null;
    if (!d) return commitDeviceCellBeforeBoxOff(id, field, raw);
    const text = String(raw ?? '').trim();
    if (text === String(d.serial ?? '')) { renderLans(); return; }
    // A serial is the box's own, so nothing else can be typed here.
    if (text && text !== NOT_HERE_YET) { refuseDeviceCell(id, field, raw, 'A serial is the box’s own. Delete takes ' + d.serial + ' off ' + d.name + '.'); return; }
    const why = deviceKinds.includes(d.kind) ? boxOffBlock(d) : 'Only an RCP, a RIO or a Gateway has a name of its own.';
    if (why) { refuseDeviceCell(id, field, raw, why); return; }
    takeBoxOffName(d);
  };
