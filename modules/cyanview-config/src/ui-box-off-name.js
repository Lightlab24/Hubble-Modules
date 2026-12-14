  // ----- A RIO comes off its name (asked Dec 14, 2026) -----
  // "i need to be about to delete a Rio from a Roi Name which would then delete it from the camera its attached to,
  // when deleting the rio form the rio name, we have to say its a local change", "our RIO names should stay the same
  // and rios are attached to them", then, shown a first version that sent nothing: "when deleting a rio from a name yes
  // it should delete the camera off of it and un remi it obvoiusly (or delete the camera from the other things)",
  // "since another rio needs to be assigned to be remied". A name on Devices (Rio C1, its number, its LAN IP, its
  // cameras, the keys and the REMI set to it) is the project's, and a box is attached to it: ui-blank-devices.js
  // attaches one (a box takes over a device that isn't here yet). This is the way back. Not here yet in a RIO's
  // Serial list, or Delete or Backspace on that cell, takes the box off:
  // - The name stays on Devices as a device that isn't here yet, with the same number, name and LAN IP, and reads
  //   Planned. Its cameras stay in the project and wait on it, with where their REMI went kept for the next box.
  // - The box stays on Devices as a spare, Unassigned RIO 1 with the next number free, as the box another one took
  //   the place of does (ui-device-swap.js). Each of the project's cameras on it is deleted from it, and from every
  //   controller REMI sent it to, and its LAN IP comes off it, so the next RIO can have both.
  // - Those deletes are made here and wait under Not sent (our reading of "a local change"): nothing reaches a box
  //   until Send is pressed, as for a camera taken off its controller. The cell's tip and the toast say so.
  // - ⌘Z, or Undo on the toast, puts the box back on the name with nothing deleted, while none of it was sent or
  //   changed since. ⇧⌘Z takes it off again.
  // - The box given the name again before Send is simply back on it: nothing is deleted or made (takenOffFrom).
  // An RCP or a Gateway is shared by cameras and receives REMI, so its Serial stays as it was: read-only.
  // Nothing new is saved: the name is a `blankDevices` entry, each camera waits with `blankDevice`, and the row the
  // box still holds carries `takenOff`, as a camera taken off its controller does.
  const NOT_HERE_YET = 'Not here yet';
  const boxComesOff = d => kindOf(d) === 'RIO';
  // What was taken off, by the id of the name left behind, so Undo can put it back.
  const boxesOffNames = new Map();
  let newestBoxOff = '';
  const boxOffTip = d => 'Not here yet, or Delete, takes ' + d.serial + ' off ' + d.name + '. ' + d.name + ' stays with its cameras, which are deleted from the box and from where REMI sent them when you press Send.';
  /** What a device's Serial cell holds: the box on this name, or none. */
  function deviceSerialCell(d) {
    if (!boxComesOff(d)) return { value: String(d.serial ?? ''), readOnly: true };
    const busy = deviceBusy(d.id) ? 'A send to ' + d.name + ' is running' : '';
    return { value: String(d.serial ?? ''), choices: [{ value: String(d.serial ?? ''), label: String(d.serial ?? '') }, { value: NOT_HERE_YET, label: NOT_HERE_YET }], ...(busy ? { disabledReason: busy } : {}) };
  }
  // The project's own cameras a box holds or is about to.
  const boxOwnCameras = d => cameras.filter(camera => camera.device === d.id && keptOnRemoval(camera));
  /** Why a box can't come off its name right now, or nothing. */
  function boxOffBlock(d) {
    if (deviceBusy(d.id) || deviceAddBusy) return d.name + ' is busy. Try again when its send is done.';
    const kind = kindOf(d), other = blankDeviceList().find(blank => blank.kind === kind && blank.number === deviceNumber(d.number));
    if (other) return (kindSingular[kind] ?? kind) + ' ' + other.number + ' is also planned as ' + other.name + '. Renumber or remove that one first.';
    for (const camera of boxOwnCameras(d)) { const why = onController(camera) || camera.jobs ? takeOffBlock(camera) : ''; if (why) return why; }
    return '';
  }
  function drawAfterBoxChange() { orderByNumber(); syncFilter(); renderLans(); renderCameras(); renderResults(); syncSummary(); schedulePendingSends(); remember(); }
  function takeBoxOffName(d, again = '') {
    const kind = kindOf(d), number = deviceNumber(d.number) ?? nextBlankNumber(kind), boxId = d.id, serial = d.serial, name = d.name;
    const first = deviceNetwork(d).lan[0], address = first && !first.blank && !lanRemoving(first) ? String(first.planned || first.current || '') : '';
    const lan = address && !address.includes('/') ? address + '/' + (defaults.devices[kind]?.mask || '16') : address;
    // The name it took over, if it did: keys set up on that one find the name again.
    const was = Object.entries(deviceAliases).find(([, to]) => to === boxId)?.[0];
    const id = again || (was && !blankDevice(was) ? was : 'blank-' + kind.toLowerCase() + '-' + crypto.randomUUID());
    const off = { box: boxId, number: d.number, name, aliases: { ...deviceAliases }, lans: lans.filter(row => row.device === boxId).map(row => ({ row, as: { ...row, dirty: new Set(row.dirty) } })), sent: [], unsent: [] };
    blankDevices = [...blankDeviceList(), { id, kind, number, name, lan }];
    blankKnown = true;
    for (const camera of boxOwnCameras(d)) {
      if (onController(camera)) {
        // Deleted from the box, and from where REMI sent it, on Send. The project's row keeps where its REMI went.
        const entry = takeOffController(camera);
        entry.row.blankDevice = id;
        off.sent.push(entry);
      } else {
        // Never sent: it only waits on the name.
        const row = cameraWithoutDevice(camera, boxId);
        delete row.wasOn;
        row.blankDevice = id;
        cameras.splice(cameras.indexOf(camera), 1, row);
        queuedSends.delete(camera);
        off.unsent.push({ camera, row });
      }
    }
    // The box is a spare now, and gives up the LAN IP the name keeps for the next one.
    d.number = spareNumber(kind, [d], number);
    d.name = unassignedName(kind);
    if (first && !first.blank) { if (first.elementKey) stageLanRemoval(first); else cancelLanDrafts(boxId, first.id); }
    deviceAliases = Object.fromEntries(Object.entries(deviceAliases).filter(([, to]) => to !== boxId));
    renamePresetTarget(boxId, id);
    routeTreeMemo = null;
    boxesOffNames.set(id, off);
    drawAfterBoxChange();
    if (!replayingDeviceStep && deviceGrid?.history) {
      const replay = run => () => { replayingDeviceStep = true; try { run(); } finally { replayingDeviceStep = false; } };
      deviceGrid.history.recordChange({ undo: replay(() => { newestBoxOff = ''; putBoxBackOnName(id); }), redo: replay(() => { const box = device(boxId); if (box && !blankDevice(id) && !boxOffBlock(box)) takeBoxOffName(box, id); }) });
    }
    newestBoxOff = id;
    const count = off.sent.length + off.unsent.length, which = count === 1 ? 'camera ' + (off.sent[0] ?? off.unsent[0]).row.number : count + ' cameras';
    toast(serial + ' taken off ' + name, { detail: name + ' stays, not here yet' + (count ? ', with ' + which + ' waiting on it' : '') + '. ' + (off.sent.length ? (off.sent.length === 1 ? 'The camera is' : 'The cameras are') + ' deleted from the box and from where REMI sent ' + (off.sent.length === 1 ? 'it' : 'them') + ' when you press Send.' : 'Nothing reaches the box until you press Send.'), undo: () => undoBoxOff(id) });
    return id;
  }
  function putBoxBackOnName(id) {
    const off = boxesOffNames.get(id), d = off && device(off.box), blank = blankDevice(id);
    if (!off) return false;
    // The rows wait on the name while it is here; without that they read as they were left.
    const rows = [...off.sent, ...off.unsent].map(entry => entry.row).filter(row => cameras.includes(row) && row.blankDevice === id);
    for (const row of rows) delete row.blankDevice;
    const asLeft = d && blank && !deviceBusy(off.box) && off.sent.every(entry => canPutBack(entry.camera)) && off.unsent.every(entry => cameras.includes(entry.row) && entry.row.device === '' && !entry.row.jobs) && off.lans.every(({ row }) => !row.jobs && (lans.includes(row) || !row.elementKey));
    if (!asLeft) {
      for (const row of rows) row.blankDevice = id;
      toast(off.name + ' or its box has changed since, so Undo left them as they are');
      return false;
    }
    boxesOffNames.delete(id);
    for (const entry of off.sent) putBackOnController(entry.camera);
    for (const { camera, row } of off.unsent) cameras.splice(cameras.indexOf(row), 1, camera);
    for (const camera of cameras) { if (camera.blankDevice === id) delete camera.blankDevice; if (camera.moveTo === id) delete camera.moveTo; }
    removeBlankDevice(blank);
    d.number = off.number;
    d.name = off.name;
    for (const { row, as } of off.lans) { Object.assign(row, as, { dirty: new Set(as.dirty) }); if (!lans.includes(row)) lans.push(row); }
    renamePresetTarget(id, off.box);
    deviceAliases = { ...off.aliases };
    routeTreeMemo = null;
    showFollowedRows();
    drawAfterBoxChange();
    return true;
  }
  // The toast's Undo. While taking the box off is still the sheet's newest step it is undone as that step, so ⇧⌘Z
  // can take it off again; after another edit the box is put back directly.
  function undoBoxOff(id) {
    if (newestBoxOff === id && deviceGrid?.history?.state().undo) deviceGrid.history.undo();
    else putBoxBackOnName(id);
  }
  const commitDeviceCellBeforeBoxOff = commitDeviceCell;
  commitDeviceCell = function(id, field, raw) {
    const d = field === 'serial' ? device(id) : null;
    if (!d) return commitDeviceCellBeforeBoxOff(id, field, raw);
    const text = String(raw ?? '').trim();
    if (text === String(d.serial ?? '')) { renderLans(); return; }
    // A serial is the box's own, so nothing else can be typed here.
    if (text && text !== NOT_HERE_YET) { refuseDeviceCell(id, field, raw, 'A serial is the box’s own. Delete takes ' + d.serial + ' off ' + d.name + '.'); return; }
    const why = boxComesOff(d) ? boxOffBlock(d) : 'Only a RIO comes off its name here.';
    if (why) { refuseDeviceCell(id, field, raw, why); return; }
    takeBoxOffName(d);
  };
