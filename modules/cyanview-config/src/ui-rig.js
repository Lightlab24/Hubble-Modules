  // ── Controllers the project's controllers have seen ────────────────────────
  // Each controller lists the others it has seen, old jobs included, so after a read the ones that answer are
  // looked up. Nothing is sent to a controller for any of this.
  // Until Dec 4, 2026 each one that answered was added to Devices with its cameras. Hubble is the project's own list
  // of how its Gateways, RCPs and RIOs are set up, and the user kept removing controllers it had added that way (five
  // RCPs and three RIOs on one project), so now they are listed under the devices as Found, as Discover lists what it
  // finds, to Add or Use as another device. One removed here is left out until it is added back by hand.
  const ignoredControllers = new Set();
  // Found devices the operator said are not this project's (Not ours on a found row, ui-device-sheet.js). Kept with
  // the project. A device removed from Devices is not one of these: Discover lists it again.
  const notOursControllers = new Set();
  let findingRig = false;
  async function findRig() {
    if (!moduleBridge || moduleBridge.preview || findingRig) return;
    findingRig = true;
    const listed = [];
    try {
      for (const serial of [...ignoredControllers]) if (devices.some(d => d.serial === serial)) ignoredControllers.delete(serial);
      const reply = await moduleBridge.findRig({ ignore: [...ignoredControllers] });
      for (const candidate of reply.found || []) {
        if (devices.some(d => d.serial === candidate.serial) || ignoredControllers.has(candidate.serial)) continue;
        if (!results.some(item => item.serial === candidate.serial)) listed.push(candidate);
        manualDiscoveries.set(candidate.serial, candidate);
      }
    } catch { /* A search that fails leaves the list as it was. */ }
    finally { findingRig = false; }
    if (!listed.length) return;
    mergeDiscoveries();
    toast('Found ' + listed.length + (listed.length === 1 ? ' controller' : ' controllers') + ' not in this project: ' + listed.map(candidate => candidate.name && candidate.name !== candidate.serial ? candidate.name + ' · ' + candidate.serial : candidate.serial).join(', ') + '. ' + (listed.length === 1 ? 'It is' : 'They are') + ' listed under Devices to add.');
  }
  const refreshBeforeRig = refreshLive;
  refreshLive = async function() { await refreshBeforeRig(); void findRig(); };
  const addBeforeRig = addLiveResults;
  addLiveResults = async function() {
    const before = devices.length;
    await addBeforeRig();
    if (devices.length > before) void findRig();
  };
  const removeBeforeRig = removeManagedDevice;
  removeManagedDevice = function(id) {
    const removed = device(id);
    removeBeforeRig(id);
    if (removed && !device(id)) { ignoredControllers.add(removed.serial); remember(); }
  };

  // ── What Hubble didn't configure ───────────────────────────────────────────
  // A camera or REMI copy that a read turns up, and that wasn't here before, was set up outside
  // Hubble. It shows up like anything else and is asked about once: keep it as it is, or clear it.
  // What Hubble sends itself comes back through mergeOwn and is never asked about.
  let ownMerge = 0;
  function mergeOwn(snapshot) {
    ownMerge++;
    try { mergeSnapshot(snapshot); } finally { ownMerge--; }
  }
  const mergeBeforeRig = mergeSnapshot;
  mergeSnapshot = function(snapshot) {
    const known = ownMerge ? null : new Set(cameras), id = snapshot.device?.id;
    const ours = known ? cameras.filter(camera => camera.device === id && camera.elementKey && !camera.foreign) : [];
    mergeBeforeRig(snapshot);
    if (!known) return;
    // A camera of ours deleted and added back under a new key, with the same number, is still ours.
    const replaced = ours.filter(camera => !cameras.includes(camera)).map(camera => String(camera.number));
    for (const camera of cameras) if (!known.has(camera) && camera.elementKey && camera.device === id) {
      const at = replaced.indexOf(String(camera.number));
      if (at >= 0) replaced.splice(at, 1);
      else camera.foreign = true;
    }
  };
  const copyLabel = camera => (String(camera.number ?? '') + ' ' + String(camera.name ?? '')).trim() || 'Camera';
  const listed = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  // A camera and the copies of it that also weren't configured here are one thing to decide. A copy of a camera that
  // isn't in this project is listed here too, though Hubble may have put it there: it can be cleared, not moved in.
  function foreignItems() {
    const rows = cameras.filter(camera => (camera.foreign || orphanCopy(camera)) && camera.elementKey && !camera.deleting && !movesInFlight.has(camera)), grouped = new Set(), items = [];
    for (const camera of rows.filter(row => !importedCamera(row))) {
      const copies = rows.filter(row => importedCamera(row) && sourceRowOf(row) === camera), on = Object.keys(actualRoute(camera).links).map(controllerName);
      for (const row of [camera, ...copies]) grouped.add(row);
      items.push({ id: camera.id, kind: 'camera', camera, rows: [camera, ...copies], title: copyLabel(camera) + ' · set up on ' + controllerName(camera.device),
        detail: on.length ? 'Also on ' + listed(on) + ' as ' + (on.length === 1 ? 'a REMI copy.' : 'REMI copies.') : 'Not REMI’d to another controller.' });
    }
    for (const copy of rows.filter(row => importedCamera(row) && !grouped.has(row))) {
      const source = sourceRowOf(copy);
      items.push({ id: copy.id, kind: 'copy', camera: copy, source, orphan: !copy.foreign, rows: [copy], title: copyLabel(copy) + ' on ' + controllerName(copy.device) + ' · REMI copy',
        detail: source ? 'A copy of ' + copyLabel(source) + ' from ' + controllerName(source.device) + '.' : 'Hubble can’t tell which camera it was made from.' });
    }
    return items;
  }
  // Listed apart from the cameras Hubble set up, with Move and Clear on each. Move makes it one of yours and
  // sends nothing. Clear marks it like a delete, and it goes from Not sent like every other delete.
  root.querySelector('[data-role="setup-group"]').insertAdjacentHTML('afterend',
    '<div class="hc-outside" data-role="outside" hidden><div class="hc-outside-tools" data-hubble-strip="actions"><span data-hubble-strip-title>Not set up by Hubble</span><span data-hubble-strip-text data-role="outside-summary"></span><span data-hubble-spacer></span>' +
    '<div data-hubble-group><button type="button" data-hubble-button="quiet" data-hubble-key="outside-move-all" data-action="outside-move-all">' + icon('plus') + 'Move all to my cameras</button><button type="button" data-hubble-button="danger" data-hubble-key="outside-clear-all" data-action="outside-clear-all">' + icon('trash-2') + 'Clear all</button></div></div>' +
    '<section class="hc-controller" data-role="outside-group"><p class="hc-outside-note">Cyanview has these, but they aren’t cameras of this project: Hubble didn’t set them up, or they are copies of a camera on a controller that isn’t here. Move one into your cameras to manage it here, or clear it from its controller.</p>' +
    '<div class="hc-sheet"><div class="hc-scroll"><table class="hc-outside-grid" data-hubble-table aria-label="Not set up by Hubble"></table></div></div></section></div>');
  const outsideDraft = item => remiPanels.get(item.camera.device)?.drafts.get('remove:' + item.camera.elementKey);
  // Whether Clear has marked it: a camera to delete, a copy whose circle is off, or a copy with no known source to remove.
  function outsideCleared(item) {
    if (item.kind === 'camera') return !!item.camera.removeStaged;
    return item.source && cameras.includes(item.source) ? copyRemoval(item.camera) : !!outsideDraft(item);
  }
  const outsideBusy = item => item.rows.some(row => row.jobs || row.deleting);
  function clearOutside(item, on) {
    if (outsideBusy(item) || outsideCleared(item) === on) return;
    const camera = item.camera;
    if (item.kind === 'camera') stageRemoval([camera], on);
    // A copy of a camera here comes off by clearing its circle, which waits under Not sent.
    else if (item.source && cameras.includes(item.source)) reviewCameraDeletion(camera);
    else {
      const state = remiPanelState(camera.device), id = 'remove:' + camera.elementKey;
      if (on) state.drafts.set(id, { id, kind: 'remove', key: camera.elementKey, enable: false, ...(camera.remi ? { selector: camera.remi.selector, connection: camera.remi.connection } : {}), label: camera.name });
      else state.drafts.delete(id);
      renderCameras();
      remember();
    }
  }
  function moveOutside(items) {
    items = items.filter(item => !outsideBusy(item) && !outsideCleared(item) && !item.orphan);
    if (!items.length) return;
    for (const item of items) for (const row of item.rows) { delete row.foreign; delete row.removedHere; }
    routeTreeMemo = null;
    renderCameras();
    remember();
    // Two of the project's cameras may share a number when they are on different controllers, and nothing else on the
    // page says so (Numbers used twice is per controller), so the move says it (Dec 12, 2026).
    const mine = assignmentRows(), sharing = number => mine.filter(camera => String(camera.number) === String(number)).length;
    const shared = [...new Set(items.map(item => String(item.camera.number)).filter(number => number && sharing(number) > 1))];
    toast(items.length === 1 ? copyLabel(items[0].camera) + ' is now one of your cameras' + (shared.length ? ' · you now have ' + conflictCount(sharing(shared[0])) + ' cameras numbered ' + shared[0] : '')
      : items.length + ' cameras moved to your cameras' + (shared.length ? ' · ' + (shared.length === 1 ? 'number ' + shared[0] + ' is' : 'numbers ' + conflictNames(shared) + ' are') + ' now used more than once' : ''));
  }
  function outsideRow(item) {
    const camera = item.camera, copy = item.kind === 'copy', cleared = outsideCleared(item), busy = outsideBusy(item), id = esc(item.id), label = esc(copyLabel(camera));
    const from = camera.remi?.origin?.serial || camera.remi?.peer || '';
    // One deleted from Hubble only is still on its device, so it shows here again: it says why (Dec 12, 2026).
    const removed = !copy && camera.removedHere === true;
    const source = copy ? 'Copy on ' + controllerName(camera.device) + (item.source ? ' · of ' + copyLabel(item.source) : from ? ' · from ' + remiDeviceName(from) : '') : controllerName(camera.device) + (removed ? ' · removed from this project' : '');
    const address = camera.model === 'Alpha-USB' ? camera.usb : camera.ip;
    const enabled = camera.cameraEnabled === true ? 'On' : camera.cameraEnabled === false ? 'Off' : '';
    // A copy of a camera that isn't in the project has nothing to be moved in as: its camera is on a controller that isn't here.
    const moveTip = item.orphan ? 'Its camera isn’t in this project. Add ' + (from ? remiDeviceName(from) : 'the controller it comes from') + ' on Devices to manage it here.' : 'Move to my cameras. Nothing is sent.';
    const tools = '<button data-hubble-button="quiet" data-hubble-key="button:' + id + '" type="button" class="hc-button" data-outside-move="' + id + '" aria-label="Move ' + label + ' to my cameras" data-hubble-tip="' + esc(moveTip) + '"' + (busy || cleared || item.orphan ? ' disabled' : '') + '>Move</button>' +
      '<button data-hubble-button="quiet" data-hubble-key="button:' + id + '" type="button" class="' + (cleared ? 'hc-button' : 'hc-danger') + '" data-outside-clear="' + id + '" aria-label="' + (cleared ? 'Keep ' : 'Clear ') + label + '" data-hubble-tip="' + (cleared ? 'Keep it on ' + esc(controllerName(camera.device)) : 'Delete it from ' + esc(controllerName(camera.device)) + ' when you send it') + '"' + (busy ? ' disabled' : '') + '>' + (cleared ? 'Keep' : 'Clear') + '</button>';
    // Hubble's table draws the rows (data-hubble-table). A camera Clear has marked keeps its words, struck through, in
    // the words' own span: the cell's look is Hubble's.
    const words = text => '<span class="hc-outside-words">' + esc(text) + '</span>';
    return '<tr data-outside-row="' + id + '"' + (cleared ? ' class="hc-remove-staged"' : '') + '><td data-hubble-table-cell="number">' + words(camera.number) + '</td><td>' + words(camera.name) + '</td><td>' + tools + '</td>' +
      '<td>' + words(importedCamera(camera) ? remiModelName(camera) : camera.model) + '</td><td>' + words(address ?? '') + '</td><td data-hubble-table-cell="number">' + words(copy ? '' : camera.port ?? '') + '</td><td>' + words(copy ? '' : camera.login ?? '') + '</td>' +
      '<td>' + words(source) + '</td><td>' + status(camera.online) + '</td><td>' + words(enabled) + '</td></tr>';
  }
  const outsideColumns = [['#', 42, 'number'], ['Camera name', 160], ['', 132], ['Camera model', 120], ['Camera IP / interface', 150], ['Port', 60, 'number'], ['Username', 110], ['Source', 200], ['Control', 110], ['Camera Enabled', 120]];
  let paintedOutside = '';
  function paintOutside() {
    const host = root.querySelector('[data-role="outside"]');
    if (!host) return;
    const items = foreignItems().sort((a, b) => (Number(a.camera.number) || 0) - (Number(b.camera.number) || 0) || String(a.camera.name).localeCompare(String(b.camera.name)));
    host.hidden = !items.length || tab !== 'setup';
    const summary = items.length + (items.length === 1 ? ' camera' : ' cameras');
    host.querySelector('[data-role="outside-summary"]').textContent = summary;
    host.querySelector('[data-action="outside-move-all"]').disabled = !items.some(item => !outsideBusy(item) && !outsideCleared(item) && !item.orphan);
    const clearAll = host.querySelector('[data-action="outside-clear-all"]');
    clearAll.disabled = !items.some(item => !outsideBusy(item) && !outsideCleared(item));
    const markup = '<colgroup>' + outsideColumns.map(([, width]) => '<col style="width:' + width + 'px">').join('') + '</colgroup><thead><tr>' + outsideColumns.map(([label, , kind]) => '<th scope="col"' + (kind ? ' data-hubble-table-cell="' + kind + '"' : '') + '>' + esc(label) + '</th>').join('') + '</tr></thead><tbody>' + items.map(outsideRow).join('') + '</tbody>';
    // Painting it again only when it changed keeps a pressed button under the pointer.
    if (markup === paintedOutside) return;
    paintedOutside = markup;
    host.querySelector('table').innerHTML = markup;
    icons();
  }
  const renderBeforeRig = renderCameras;
  renderCameras = function() { renderBeforeRig(); paintOutside(); };
  // A send that ends can take a row away or free its buttons.
  const paintPendingBeforeRig = paintPendingSends;
  paintPendingSends = function() { paintPendingBeforeRig(); paintOutside(); };
  const setTabBeforeRig = setTab;
  setTab = function(...args) { setTabBeforeRig(...args); paintOutside(); };
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-outside-move], [data-outside-clear], [data-action="outside-move-all"], [data-action="outside-clear-all"]');
    if (!button || button.disabled) return;
    const items = foreignItems(), item = id => items.find(entry => entry.id === id);
    if (button.dataset.outsideMove && item(button.dataset.outsideMove)) moveOutside([item(button.dataset.outsideMove)]);
    else if (button.dataset.outsideClear && item(button.dataset.outsideClear)) { const entry = item(button.dataset.outsideClear); clearOutside(entry, !outsideCleared(entry)); }
    else if (button.dataset.action === 'outside-move-all') moveOutside(items);
    else if (button.dataset.action === 'outside-clear-all') for (const entry of items) clearOutside(entry, true);
  });
