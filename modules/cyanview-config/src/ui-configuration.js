  // ── One Configuration page (asked Dec 11 and 12, 2026) ──────────────────────────────────────────
  // Devices, Camera Configuration and the REMI Matrix were three tabs. They are one, Configuration: the cameras on top,
  // with REMI as a lane of their sheet; the cameras Hubble did not set up under them; and the devices below. "So we
  // can discover everything together, cameras on top, devices separated out on the bottom."
  // Its tab is the one Camera Configuration had (data-tab="setup"), so a place saved on any of the three opens it, and a
  // link that asks for Devices or the REMI Matrix lands on it. The two other tabs' buttons stay in the page, hidden:
  // the parts that count on them, or put their own tab after them, find them as before.
  // By controller, which was the REMI Matrix tab's view and then a page of each controller's camera sheets, is the
  // Devices part's other view: each controller's own sheet in place of the devices' sheet (showControllerView, below).
  const retiredTabs = new Set(['devices', 'discovery', 'assignment']);
  const partNames = { cameras: 'Cameras', devices: 'Devices' };
  // A part's own line, made of the kit's pieces so it has Hubble's look and can become a kit mark with little change:
  // the fold as a real button that says what it folds (aria-expanded, aria-controls), the name as a heading with how
  // many it holds as Hubble's count (data-hubble-count), what needs attention as the strip's text, and the tools that
  // act on that part alone in the same actions strip.
  const partBodyId = { cameras: 'hc-part-cameras', devices: 'hc-part-devices' };
  const partHead = part => '<div class="cv-part-head" data-hubble-strip="actions" data-part-head="' + part + '">' +
    '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="toggle-part:' + part + '" data-action="toggle-part" data-part="' + part + '" aria-expanded="true" aria-controls="' + partBodyId[part] + '" aria-label="Fold ' + partNames[part] + '">' + icon('chevron-down') + '</button>' +
    '<h2 class="cv-part-name" data-hubble-strip-title data-hubble-count="0" data-role="' + part + '-part-name">' + partNames[part] + '</h2><span data-hubble-strip-text data-role="' + part + '-part-summary"></span><span data-hubble-spacer></span></div>';
  const partGroup = part => $(part === 'cameras' ? 'setup-group' : 'device-sheet-group');
  // ── The line between the cameras and the devices (asked Dec 14, 2026) ──
  // "I need to be able to move devices and cameras divider just like I can with advanced buttons": a bar across the page
  // with a grip, as the Button Matrix's Advanced action panel has, dragged up or down. Up gives the devices more room,
  // down gives it to the cameras. Arrow Up and Down move it 24px, as the panel's do, Home and End to its ends, and a
  // double-click puts it back where the page puts it (the devices taking what their rows need, up to under half).
  // Where it is left is kept with the folds, so the page opens with it there. It shows while Cameras is open; folding
  // Devices leaves it where it is.
  const DIVIDER_STEP = 24, DEVICES_MIN = 96, CAMERAS_MIN = 132;
  const partsDivider = () => root.querySelector('.cv-parts-divider');
  /** The tallest the devices can be: the work area less the line, the cameras' least and anything else in between. */
  function devicesMaxHeight() {
    const divider = partsDivider(), list = divider?.parentElement;
    if (!list) return DEVICES_MIN;
    let taken = divider.offsetHeight + CAMERAS_MIN;
    for (const child of list.children) if (child !== divider && child !== partGroup('devices') && child !== partGroup('cameras') && !child.hidden) taken += child.offsetHeight;
    return Math.max(DEVICES_MIN, list.clientHeight - taken);
  }
  // Folding Devices hides its rows and leaves its line and this bar where they were (asked Dec 14, 2026: "when i
  // collapse the devices the divider moves up, it shouldn't it should stay in the same spot"). Folded, the part keeps the
  // height it had: the one the bar was left at, or, if it was never moved, the height it had as it folded (not saved).
  let devicesFoldHeight = null;
  function foldedDevicesHeight() {
    const list = partGroup('devices').parentElement, box = list.getBoundingClientRect(), style = getComputedStyle(list);
    const end = box.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
    return Math.round(end - partGroup('devices').getBoundingClientRect().top);
  }
  const clampDevicesHeight = height => Math.round(Math.min(devicesMaxHeight(), Math.max(DEVICES_MIN, height)));
  function paintPartsDivider() {
    const divider = partsDivider(), group = partGroup('devices');
    if (!divider || !group) return;
    const shown = configurationParts.cameras !== false, folded = configurationParts.devices === false;
    const kept = devicesPartHeight ?? (folded ? devicesFoldHeight : null), sized = shown && kept !== null;
    if (divider.hidden === shown) divider.hidden = !shown;
    divider.parentElement.toggleAttribute('data-devices-sized', sized);
    const height = sized ? kept + 'px' : '';
    if (group.style.height !== height) group.style.height = height;
    const now = Math.round(sized ? kept : group.getBoundingClientRect().height);
    setAttr(divider, 'aria-valuenow', String(now));
    setAttr(divider, 'aria-valuemin', String(DEVICES_MIN));
    setAttr(divider, 'aria-valuemax', String(Math.round(devicesMaxHeight())));
    setAttr(divider, 'aria-valuetext', 'Devices ' + now + ' pixels tall');
  }
  function setDevicesHeight(height, save) {
    const next = height === null ? null : clampDevicesHeight(height);
    if (next !== devicesPartHeight) { devicesPartHeight = next; paintPartsDivider(); }
    if (save) remember();
  }
  function beginPartsDrag(event) {
    const divider = event.target.closest?.('.cv-parts-divider');
    if (!divider || event.button !== 0) return;
    event.preventDefault();
    // Never moved, the devices are as tall as their rows and the cameras as tall as theirs, which can leave room under
    // the devices. Once dragged the devices have a height and the cameras take the rest, so the drag starts from the
    // devices reaching the end of the page: the bar stays under the pointer instead of dropping by the room left over.
    const pointerId = event.pointerId, startY = event.clientY, group = partGroup('devices');
    const startHeight = group.style.height ? group.getBoundingClientRect().height : Math.max(group.getBoundingClientRect().height, foldedDevicesHeight());
    let dragging = false;
    divider.setPointerCapture?.(pointerId);
    const move = moveEvent => {
      if (moveEvent.pointerId !== pointerId) return;
      const distance = startY - moveEvent.clientY;
      if (!dragging && Math.abs(distance) < 4) return;
      if (!dragging) { dragging = true; divider.setAttribute('data-dragging', 'true'); }
      setDevicesHeight(startHeight + distance, false);
    };
    const finish = finishEvent => {
      if (finishEvent && finishEvent.pointerId !== undefined && finishEvent.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      divider.removeAttribute('data-dragging');
      if (dragging) remember();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', finish);
  }
  root.addEventListener('pointerdown', beginPartsDrag);
  root.addEventListener('dblclick', event => { if (event.target.closest?.('.cv-parts-divider')) setDevicesHeight(null, true); });
  root.addEventListener('keydown', event => {
    if (!event.target.matches?.('.cv-parts-divider')) return;
    const now = partGroup('devices').getBoundingClientRect().height;
    const next = { ArrowUp: now + DIVIDER_STEP, ArrowDown: now - DIVIDER_STEP, Home: DEVICES_MIN, End: devicesMaxHeight() }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setDevicesHeight(next, true);
  });
  function paintConfigurationParts() {
    for (const part of Object.keys(partNames)) {
      const group = partGroup(part), open = configurationParts[part] !== false, button = group?.querySelector('[data-action="toggle-part"]');
      if (!group || !button) continue;
      if (group.hasAttribute('data-part-folded') === open) group.toggleAttribute('data-part-folded', !open);
      setAttr(button, 'aria-expanded', String(open));
      setAttr(button, 'aria-label', (open ? 'Fold ' : 'Show ') + partNames[part]);
      const glyph = open ? 'chevron-down' : 'chevron-right';
      if (button.dataset.glyph !== glyph) { button.dataset.glyph = glyph; button.innerHTML = icon(glyph); icons(); }
    }
    paintPartsDivider();
  }
  // ── By controller is the Devices part's (asked Dec 15, 2026) ──
  // "View by controller on the devices page to ONLY be the devices, nothing else ... it needs to take the devices page
  // but show the cameras that i can edit or delete, what ever it had before". By controller was a page of its own, in
  // place of the cameras and the devices. It now takes the Devices part only: the Cameras sheet stays above, and in place
  // of the devices' sheet are the sheets of each controller as they were, with their tools, to edit or delete the
  // cameras on each. They are the same list (data-role="controllers"), moved into the part (buildConfigurationPage).
  const controllerView = () => root.querySelector('[data-role="controller-view"]');
  let controllerViewShown = false;
  function showControllerView() {
    const view = controllerView(), sheet = $('device-sheet');
    if (!view) return false;
    const shown = remiByController === true && tab === 'setup';
    if (sheet && sheet.hidden !== shown) sheet.hidden = shown;
    if (view.hidden === shown) view.hidden = !shown;
    const changed = shown !== controllerViewShown;
    controllerViewShown = shown;
    return changed;
  }
  // The Devices line says which view is open. The list's own tools (adding a LAN address, its columns and zoom) are put
  // away under By controller, and Expand all is there instead. With `hidden`: a group's and a button's display is
  // Hubble's, which the page's styles do not outrank.
  function placeDevicesHead() {
    const head = root.querySelector('.cv-part-head[data-part-head="devices"]');
    if (!head) return;
    const byController = remiByController === true;
    setAttr(head, 'data-devices-view', byController ? 'controllers' : 'list');
    for (const tools of head.querySelectorAll('[data-list-only]')) if (tools.hidden !== byController) tools.hidden = byController;
    for (const tools of head.querySelectorAll('[data-controllers-only]')) if (tools.hidden === byController) tools.hidden = !byController;
    // The sheets are drawn, or put away, when the view changes on the same tab; a change of tab draws them itself.
    if (showControllerView()) renderCameras();
  }
  // The work area says while the Not sent panel is open over it, so each part's line can stop at the panel's edge
  // (guide-layout.css).
  const paintPendingBeforeConfiguration = paintPendingSends;
  paintPendingSends = function(...args) {
    const painted = paintPendingBeforeConfiguration(...args);
    root.querySelector('#hc-setup .cv-work')?.toggleAttribute('data-cv-not-sent-open', pendingSendsOpen === true);
    return painted;
  };
  function buildConfigurationPage() {
    const tabButton = root.querySelector('#hc-tab-cameras'), panel = root.querySelector('#hc-setup'), strip = panel.querySelector('.cv-strip'), list = panel.querySelector('.hc-controller-list');
    tabButton.dataset.label = 'Configuration';
    tabButton.textContent = 'Configuration';
    tabButton.setAttribute('data-hubble-key', 'tab-configuration');
    for (const old of root.querySelectorAll('#hc-tab-devices, #hc-tab-assignment')) { old.hidden = true; old.tabIndex = -1; }
    root.querySelector('.hc-tabs').prepend(tabButton);
    strip.setAttribute('aria-label', 'Configuration tools');
    // ── Where each tool is (asked Dec 14, 2026) ──
    // "Both of these are way too convoluted and in the wrong spots": the toolbar held the cameras' tools, finding
    // devices and the page's own together, in two rows. Each tool is now on the line of what it acts on.
    //   The toolbar: what reaches every controller (Refresh all, Not sent, Send) and the page's text size.
    //   The Cameras line: how many cameras, how their sheet looks (Layout, Columns, zoom), then what deletes.
    //   The Devices line: finding and adding devices (network, method, Discover, Saved devices, LAN address), how they
    //   are shown (View, Show, Columns, zoom), then what clears.
    // Both lines read the same way: what the part holds at the left; adding, then looking, then removing at the right.
    const camerasGroup = partGroup('cameras'), devicesGroup = partGroup('devices');
    camerasGroup.insertAdjacentHTML('afterbegin', partHead('cameras'));
    devicesGroup.insertAdjacentHTML('afterbegin', partHead('devices'));
    const camerasHead = camerasGroup.querySelector('.cv-part-head'), devicesHead = devicesGroup.querySelector('.cv-part-head');
    const group = (role, ...children) => { const element = document.createElement('div'); element.setAttribute('data-hubble-group', ''); element.dataset.role = role; element.append(...children.filter(Boolean)); return element; };
    const divider = () => { const line = document.createElement('span'); line.setAttribute('data-hubble-divider', ''); return line; };
    // The cameras' tools. Their sheet's zoom comes with its view tools the first time it is drawn (drawVirtualSheet),
    // which looks for both beside each other, so the zoom's group is made here and they move together.
    const count = strip.querySelector('[data-strip="start"]'), look = strip.querySelector('[data-strip="view"]'), viewSlot = count.querySelector('[data-slot="remi-view"]');
    if (!strip.querySelector(':scope > [data-strip="size"]')) look.insertAdjacentHTML('beforebegin', sheetSizeGroup(cameraSetupSheet));
    const camerasSize = strip.querySelector(':scope > [data-strip="size"]'), destructive = look.querySelector(':scope > .cv-destructive-end');
    // The page has one text size (ui-text-size.js), so its control stays on the toolbar, at its end.
    strip.append(group('page-text-size', camerasSize.querySelector('[data-text-size]')));
    count.append(divider());
    camerasHead.append(...[count, look, camerasSize, destructive].filter(Boolean));
    // What each fold button folds.
    $('setup-sheet').id = partBodyId.cameras;
    $('device-sheet').id = partBodyId.devices;
    $('device-sheet').insertAdjacentHTML('afterend', '<div class="cv-controller-view" id="hc-part-controllers" data-role="controller-view" data-hubble-region aria-label="Devices by controller" hidden></div>');
    controllerView().append($('controllers'));
    devicesHead.querySelector('[data-action="toggle-part"]')?.setAttribute('aria-controls', partBodyId.devices + ' hc-part-controllers');
    list.classList.add('cv-config-parts');
    list.append(devicesGroup);
    devicesGroup.insertAdjacentHTML('beforebegin', '<div class="cv-parts-divider" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Resize Cameras and Devices" aria-controls="' + partBodyId.devices + '" title="Drag to give Cameras or Devices more room; double-click to put it back"><span aria-hidden="true"></span></div>');
    // The devices' tools: finding them on the network and adding them, first.
    const found = $('found-summary')?.closest('[data-hubble-group]'), undoRemoval = $('devices-strip').querySelector('[data-action="undo-remove-device"]');
    const adding = group('devices-add-tools', action('add-lan'));
    adding.setAttribute('data-list-only', '');
    // Then how they are shown. View is first: the list of devices, or each controller with the cameras that are on it
    // ("so you can see what cameras are on what controllers"). Columns and the zoom are the list's own, so they
    // are put away under By controller, where Expand all takes their place.
    const shown = $('devices-view-tools'), expandAll = action('toggle-all-controllers');
    for (const tool of shown.children) tool.setAttribute('data-list-only', '');
    // Show (a list of the devices) filtered the LAN list the Devices sheet replaced, and nothing since: it only chose
    // the device LAN address added to, which the selected row does now (addLan). It stays in the page for the parts
    // that read it, out of sight and out of the keyboard's way.
    const oldFilter = $('device-filter');
    for (const gone of [oldFilter, oldFilter?.previousElementSibling?.matches('[data-hubble-label]') ? oldFilter.previousElementSibling : null]) if (gone) { gone.removeAttribute('data-list-only'); gone.hidden = true; gone.setAttribute('aria-hidden', 'true'); }
    action('add-lan')?.setAttribute('data-hubble-tip', 'Add a LAN address to the selected device');
    if (expandAll) { expandAll.setAttribute('data-controllers-only', ''); shown.prepend(expandAll); }
    if (viewSlot) shown.prepend(viewSlot);
    shown.prepend(divider());
    // The page has one text size, on the toolbar. The Devices sheet zooms on its own, so its zoom is on its line.
    const devicesSize = $('devices-strip').querySelector('[data-strip="size"]');
    devicesSize?.querySelector('[data-text-size]')?.remove();
    devicesSize?.setAttribute('data-list-only', '');
    const clearing = action('review-setup-clear')?.closest('[data-hubble-group]');
    clearing?.prepend(divider());
    devicesHead.append(...[$('scan-bar'), found, adding, undoRemoval ? group('devices-undo', undoRemoval) : null, shown, devicesSize, clearing].filter(Boolean));
    // By controller's own toolbar is the page's too: with View and Expand all on the Devices line, what is left at its
    // start (an undo that shows only after a removal) goes with its commands, so they begin where Configuration's do.
    const sheetsStrip = root.querySelector('#hc-cameras .cv-strip'), sheetsStart = sheetsStrip?.querySelector(':scope > [data-strip="start"]');
    if (sheetsStart) { sheetsStrip.querySelector('[data-strip="commands"]').append(...sheetsStart.children); sheetsStart.remove(); }
    placeDevicesHead();
    icons();
    paintConfigurationParts();
  }
  // ── A workspace saved before Configuration ──
  // It kept a layout for the REMI Matrix's own sheet: the widths of Master RCP and of each RCP's column, and which
  // of them were hidden. Those columns are Configuration's REMI lane now, so what was set for them there comes with
  // them, where Configuration has nothing of its own for that column. It is told by Configuration's layout having no
  // lane order: this version always saves one. The old sheet's layout is left in the saved file as it was.
  const remiLaneColumn = field => field === 'remiMaster' || String(field).startsWith('remi:');
  const restoreLayoutsBeforeConfiguration = restoreCameraLayouts;
  restoreCameraLayouts = function(data) {
    restoreLayoutsBeforeConfiguration(data);
    if (Array.isArray(data.cameraLayouts?.[cameraSetupSheet]?.laneOrder)) return;
    const layout = cameraLayout(cameraSetupSheet), matrix = cameraLayouts.get(allCamerasSheet);
    for (const [field, size] of Object.entries(matrix?.columns ?? {})) if (remiLaneColumn(field) && layout.columns[field] === undefined) layout.columns[field] = size;
    for (const field of hiddenCameraColumnsByDevice[allCamerasSheet] ?? []) if (remiLaneColumn(field)) hiddenCameraColumns(cameraSetupSheet).add(field);
  };
  const initializeBeforeConfiguration = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() { initializeBeforeConfiguration(); buildConfigurationPage(); };
  const setTabBeforeConfiguration = setTab;
  setTab = function(next, save = true) {
    // What asks for Devices or the matrix wants the cameras over the devices' list. What asks for the old page of each
    // controller's sheets gets Configuration with its devices by controller.
    if (retiredTabs.has(next)) { remiByController = false; next = 'setup'; }
    else if (next === 'cameras') { remiByController = true; next = 'setup'; }
    const shown = setTabBeforeConfiguration(next, save);
    placeDevicesHead();
    return shown;
  };
  // What each part holds, on its line: the cameras and what stops any of them, and the devices.
  const cameraNeedsController = camera => unassigned(camera) && !cameraWaits(camera);
  function paintPartSummaries() {
    const rows = assignmentRows(), none = rows.filter(cameraNeedsController).length, waiting = rows.filter(camera => unassigned(camera) && cameraWaits(camera)).length;
    // Every kind of thing that stops a camera is counted, since its Sync cell can only say the first.
    const incomplete = rows.filter(camera => !camera.removeStaged && camera.model === 'Choose model…').length, taken = rows.filter(camera => numberTakenOn(camera)).length;
    // How many there are is the count on the part's name. The line beside it says only what needs something.
    const count = (part, total, word) => { const name = $(part + '-part-name'); setAttr(name, 'data-hubble-count', total); setAttr(name, 'aria-label', partNames[part] + ', ' + total + ' ' + word); };
    count('cameras', rows.length, rows.length === 1 ? 'camera' : 'cameras');
    setText($('cameras-part-summary'), [none ? none + (none === 1 ? ' needs a controller' : ' need a controller') : '', waiting ? waiting + ' waiting for a device' : '',
      incomplete ? incomplete + (incomplete === 1 ? ' needs a model' : ' need a model') : '', taken ? taken + (taken === 1 ? ' has a number its device already uses' : ' have a number their device already uses') : '',
      // A camera that couldn't come off its device when asked: its cell says why (ui-blank-devices.js).
      refusedRoutesLine(), refusedValuesLine([...cameraRefused.entries()].map(([key, refused]) => ({ name: 'Camera ' + (cameras.find(camera => key.startsWith(camera.id + ':'))?.number ?? ''), reason: refused.reason })))].filter(Boolean).join(' · '));
    // A camera whose Type is Master with no Master RCP chosen: the Master RCP box at the top is what is missing, so it
    // is marked.
    const masterBox = root.querySelector('[data-role="master-rcp"]'), needsMaster = rows.some(camera => camera.followMaster === true && unassigned(camera) && !cameraWaits(camera));
    if (masterBox && (masterBox.getAttribute('aria-invalid') === 'true') !== needsMaster) { if (needsMaster) masterBox.setAttribute('aria-invalid', 'true'); else masterBox.removeAttribute('aria-invalid'); }
    const planned = blankDeviceList().length, offline = devices.filter(d => d.online === false).length;
    count('devices', devices.length, devices.length === 1 ? 'device' : 'devices');
    // A value a Devices cell would not take: its cell is red with why, and the line says it too (the owner's rule,
    // Dec 14, 2026: the cell and the status line, no toast).
    const refusedDevices = [...deviceRefused.entries()].filter(([key, refused]) => { const [id, field] = splitDeviceKey(key); return deviceModelValue(id, field) === refused.over; })
      .map(([key, refused]) => { const id = splitDeviceKey(key)[0]; return { name: device(id)?.name ?? blankDevice(id)?.name ?? '', reason: refused.reason }; });
    setText($('devices-part-summary'), [planned ? planned + ' planned' : '', offline ? offline + ' offline' : '', refusedValuesLine(refusedDevices), cameraDeviceShown].filter(Boolean).join(' · '));
  }
  // One refused value is said with its reason; more are counted, and each cell says its own.
  const refusedValuesLine = list => list.length === 1 ? (list[0].name ? list[0].name + ': ' : '') + list[0].reason : list.length ? list.length + ' values not taken' : '';
  // A Devices cell's key is the row's id and the column's, joined by the last colon (an id may hold one).
  const splitDeviceKey = key => { const at = key.lastIndexOf(':'); return [key.slice(0, at), key.slice(at + 1)]; };
  // Choosing a camera marks its device's row in Devices, and the Devices line names it: on a long show that row is
  // out of sight (Dec 12, 2026).
  let cameraDeviceShown = '';
  function markCameraDevice(cameraId) {
    const camera = cameraId ? cameras.find(row => row.id === cameraId) : null, own = camera ? cameraOwnDevice(camera) : null;
    cameraDeviceShown = camera && own ? 'Camera ' + camera.number + ' is on ' + own.name : '';
    const id = own && device(own.id) ? own.id : '';
    if (id && id !== selectedDeviceId) { selectedDeviceId = id; paintDeviceSheet(); }
    paintPartSummaries();
  }
  const syncBeforeConfiguration = syncSummary;
  syncSummary = function() { syncBeforeConfiguration(); paintConfigurationParts(); paintPartSummaries(); };
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="toggle-part"]');
    if (!button) return;
    const part = button.dataset.part;
    // Devices folding keeps the height it has now, so its line stays where it is (see devicesFoldHeight).
    // It is measured to the end of the parts' box, not its own end: with the bar never moved the cameras take only what their
    // rows need, and folded, the cameras take the rest, which would move the line by the room left under the devices.
    if (part === 'devices') devicesFoldHeight = configurationParts.devices !== false ? foldedDevicesHeight() : null;
    configurationParts[part] = configurationParts[part] === false;
    paintConfigurationParts();
    // A sheet shown again is measured again: its pinned headings and frozen columns are laid out for its box.
    if (configurationParts[part]) { if (part === 'cameras') renderCameras(); else renderDeviceSheet(); }
    remember();
  });
