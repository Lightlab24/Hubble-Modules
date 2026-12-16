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
    '<h2 class="cv-part-name" data-hubble-strip-title data-role="' + part + '-part-name">' + partNames[part] + '</h2><span class="cv-part-text" data-role="' + part + '-part-summary"></span><span data-hubble-spacer></span></div>';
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
  // ── By controller ──
  // The Devices part can show each controller with the cameras that are on it, in place of the list.
  const controllerView = () => root.querySelector('[data-role="controller-view"]');
  let devicesViewControl = null;
  function placeDevicesHead() {
    const head = root.querySelector('.cv-part-head[data-part-head="devices"]');
    if (!head) return;
    for (const tools of head.querySelectorAll('[data-controllers-only]')) tools.hidden = !remiByController;
    const columns = head.querySelector('[data-device-columns]'); if (columns) columns.hidden = remiByController;
    const view = controllerView(), shown = remiByController && tab === 'setup', changed = view.hidden === shown;
    $('device-sheet').hidden = shown; view.hidden = !shown;
    devicesViewControl?.refresh();
    if (changed) renderCameras();
  }
  const viewBody = document.createElement('div');
  /** The layout choice is made the first time View opens, since nothing outside the page is looked through for controls. */
  function placeViewControls() { placeControls(); }
  function buildConfigurationPage() {
    const tabButton = root.querySelector('#hc-tab-cameras'), panel = root.querySelector('#hc-setup'), strip = panel.querySelector('.cv-strip'), listElement = panel.querySelector('.hc-controller-list');
    tabButton.dataset.label = 'Configuration'; tabButton.textContent = 'Configuration'; tabButton.setAttribute('data-hubble-key', 'tab-configuration');
    for (const old of root.querySelectorAll('#hc-tab-devices')) { old.hidden = true; old.tabIndex = -1; }
    root.querySelector('.hc-tabs').prepend(tabButton);
    const camerasGroup = partGroup('cameras'), devicesGroup = partGroup('devices');
    camerasGroup.insertAdjacentHTML('afterbegin', partHead('cameras'));
    devicesGroup.insertAdjacentHTML('afterbegin', partHead('devices'));
    const camerasHead = camerasGroup.querySelector('.cv-part-head'), devicesHead = devicesGroup.querySelector('.cv-part-head');
    // The Cameras line: how many, how many need a controller, what was found or Discover, then Columns, View and more.
    const count = strip.querySelector('[data-strip="start"]'), look = strip.querySelector('[data-strip="view"]'), title = camerasHead.querySelector('[data-hubble-strip-title]');
    count.classList.add('cv-bare');
    title.insertAdjacentHTML('afterend', '<button type="button" class="cv-chip" data-hubble-own="The count of unassigned cameras is drawn in Not sent’s colours, as a filter that stays on" data-hubble-key="unassigned-only" data-action="unassigned-only" aria-pressed="false" hidden></button>');
    title.after(count);
    $('cameras-part-summary').insertAdjacentHTML('afterend', '<button type="button" data-hubble-button="quiet" data-hubble-key="cancel-swap" data-action="cancel-swap" hidden>Cancel swap</button><button type="button" data-hubble-button="other" data-hubble-key="add-found-line" data-action="add-found-line" hidden></button><button type="button" data-hubble-button="quiet" data-hubble-key="discover" data-action="add-controller" hidden>' + icon('search') + 'Discover controllers</button>');
    camerasHead.append(look);
    camerasHead.insertAdjacentHTML('beforeend', '<button type="button" data-hubble-button="quiet" data-hubble-key="view-menu" data-action="view-menu" aria-haspopup="dialog">View</button><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cameras-more" data-action="cameras-more" aria-label="More camera actions" aria-haspopup="menu">' + icon('ellipsis') + '</button>');
    // View holds how the sheets are drawn: the cameras in rows or columns, the text size, and each sheet's zoom.
    viewBody.innerHTML = '<div class="cv-view-row"><span>Layout</span><span class="cv-bare">' + cameraViewControl(cameraSetupSheet) + '</span></div><div class="cv-view-row"><span>Text size</span>' + textSizeSlot(cameraSetupSheet) + '</div><div class="cv-view-row"><span>Cameras zoom</span>' + sheetZoomSlot(cameraSetupSheet) + '</div><div class="cv-view-row"><span>Devices zoom</span>' + sheetZoomSlot('devices') + '</div>';
    viewBody.className = 'cv-view-menu';
    mountPopover({ anchor: action('view-menu'), body: viewBody, label: 'View', align: 'end', width: 330, onOpen: () => { placeViewControls(); mountTextSizeTools(); }, onError: error => console.error('Cyanview:', error) });
    strip.hidden = true;
    $('setup-sheet').id = partBodyId.cameras; $('device-sheet').id = partBodyId.devices;
    $('device-sheet').insertAdjacentHTML('afterend', '<div class="cv-controller-view" id="hc-part-controllers" data-role="controller-view" data-hubble-region aria-label="Devices by controller" hidden></div>');
    controllerView().append($('controllers'));
    listElement.classList.add('cv-config-parts');
    listElement.append(devicesGroup);
    devicesGroup.insertAdjacentHTML('beforebegin', '<div class="cv-parts-divider" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Resize Cameras and Devices" aria-controls="' + partBodyId.devices + '" title="Drag to give Cameras or Devices more room; double-click to put it back"><span aria-hidden="true"></span></div>');
    devicesHead.querySelector('[data-hubble-strip-title]').insertAdjacentHTML('afterend', '');
    $('devices-part-summary').insertAdjacentHTML('afterend', '<button type="button" data-hubble-button="other" data-hubble-key="add-controller" data-action="add-controller">' + icon('plus') + 'Add controller</button>');
    const expandAll = action('toggle-all-controllers'), slot = document.createElement('span');
    slot.className = 'cv-control-slot cv-bare';
    expandAll.setAttribute('data-controllers-only', '');
    devicesHead.append(expandAll, slot);
    devicesHead.insertAdjacentHTML('beforeend', '<div data-device-columns data-hubble-tip="Choose which columns Devices shows"></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="devices-more" data-action="devices-more" aria-label="More device actions" aria-haspopup="menu">' + icon('ellipsis') + '</button>');
    root.querySelector('[data-role="devices-view-tools"] [data-device-columns]')?.remove();
    void hubbleSegmented({ root: slot, label: 'View', layout: 'inline', getState: () => ({ value: remiByController ? 'controllers' : 'list', options: [{ value: 'list', label: 'Device list' }, { value: 'controllers', label: 'By controller' }] }), onValueChange: value => { remiByController = value === 'controllers'; placeDevicesHead(); remember(); } }).then(mounted => { devicesViewControl = mounted; });
    placeDevicesHead(); icons(); paintConfigurationParts();
  }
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
  // What each part holds, on its line.
  function paintPartSummaries() {
    const none = needsController(show), button = action('unassigned-only'), offline = devices.filter(d => d.online === false).length, found = planLoaded ? foundControllers().filter(row => !ignoredControllers.has(row.serial)) : [], swap = planLoaded ? waitingSwap() : null;
    setAttr($('cameras-part-name'), 'aria-label', 'Cameras, ' + cameras.length);
    if (button) { if (!none.length && unassignedOnly) { unassignedOnly = false; renderCameras(); } button.hidden = !none.length; setText(button, countOf(none.length, 'camera') + ' unassigned'); setAttr(button, 'aria-pressed', String(unassignedOnly)); setTip(button, unassignedOnly ? 'Show every camera' : 'Show only unassigned'); }
    const incomplete = cameras.filter(camera => camera.model === 'Choose model…').length, refusedCells = [...cameraRefused.entries()].map(([key, refused]) => ({ name: 'Camera ' + (cameras.find(camera => key.startsWith(camera.id + ':'))?.number ?? ''), reason: refused.reason }));
    const offer = !swap && found.length > 0, discover = !swap && !found.length && none.length > 0 && cameras.length > 0;
    setText($('cameras-part-summary'), swap ? swap.text : [cameras.length && !none.length ? 'All cameras assigned' : '', incomplete ? incomplete + (incomplete === 1 ? ' needs a model' : ' need a model') : '', refusedCells.length === 1 ? refusedCells[0].name + ': ' + refusedCells[0].reason : refusedCells.length ? refusedCells.length + ' values not taken' : '', offer ? found.length > 1 ? found.length + ' controllers found' : shortName(found[0].serial) + ' found' : ''].filter(Boolean).join(' · '));
    setAttr($('cameras-part-summary'), 'data-tone', swap ? 'wait' : null);
    action('cancel-swap').hidden = !swap;
    const line = action('add-found-line'); line.hidden = !offer; setText(line, found.length > 1 ? 'Add controllers…' : 'Add controller…');
    root.querySelector('[data-hubble-key="discover"]').hidden = !discover;
    setAttr($('devices-part-name'), 'data-count', devices.length); setAttr($('cameras-part-name'), 'data-count', cameras.length);
    setAttr($('devices-part-name'), 'aria-label', 'Devices, ' + devices.length);
    setText($('devices-part-summary'), countOf(devices.length, 'controller') + (offline ? ' · ' + offline + ' offline' : ''));
  }
  // ── The two lines' menus ──
  function openCamerasMenu(button) {
    const other = show.cameras.filter(camera => camera.type !== 'RIO');
    popMenu(button, 'More camera actions', [
      { id: 'all-rio', label: 'Set all cameras to RIO', group: 'set', disabled: other.length ? '' : 'All are RIO', run: () => { if (editPlan(countOf(other.length, 'camera') + ' set to RIO', plan => other.reduce((next, camera) => setType(next, camera.id, 'RIO'), plan)) === '') toastWithUndo(countOf(other.length, 'camera') + ' set to RIO. Current controllers remain active until RIOs are assigned.'); } },
      { id: 'clear-workspace', label: 'Clear workspace…', group: 'clear', danger: true, disabled: show.cameras.length || show.controllers.length ? '' : 'Nothing to clear', run: () => void askClearWorkspace() },
    ]);
  }
  async function addFirstCameras() {
    const answer = await promptForm({ title: 'Add cameras', submitLabel: 'Add cameras', fields: [{ id: 'count', label: 'Number of cameras', type: 'number', value: 1, min: 1, max: cameraCountLimit, required: true }] });
    const count = Math.round(Number(answer?.count));
    if (count > 0) setCameraCount(cameraSetupSheet, count);
  }
  async function askClearWorkspace() {
    if (!await askFirst({ title: 'Clear the workspace?', message: 'All cameras and controllers are removed from this page. Controller configurations are not changed.', confirmLabel: 'Clear workspace', danger: true })) return;
    closeSidePanel();
    editPlan('Workspace cleared', plan => ({ ...plan, cameras: [], controllers: [], removals: [], waiting: [], aliases: {}, master: { ...plan.master, id: '' } }), { undo: true });
  }
  function openDevicesMenu(button) {
    const others = show.controllers.filter(row => row.kind !== 'RIO' && row.serial), there = show.controllers.filter(row => observed.existing?.[row.id]?.length && !row.clearFirst), saved = savedControllers().length;
    popMenu(button, 'More device actions', [
      { id: 'saved', label: 'Saved controllers…', note: saved ? String(saved) : '', group: 'lists', run: () => openAddController() },
      { id: 'history', label: 'History', group: 'lists', run: () => openHistory() },
      ...(there.length ? [{ id: 'existing', label: 'Delete cameras not on the sheet…', group: 'clear', danger: true, run: () => void askDeleteExisting(there) }] : []),
      { id: 'clear-rcps', label: 'Clear RCPs and Gateways…', group: 'clear', danger: true, disabled: others.length ? '' : 'None here', run: () => void askClearControllers(others) },
    ]);
  }
  /** Choosing a camera marks its controller in Devices. */
  function markCameraDevice(cameraId) { const camera = cameraId && planCamera(cameraId), host = camera && hostOf(show, camera); if (host && host.id !== selectedDeviceId) { selectedDeviceId = host.id; renderDeviceSheet(); } }
  const syncBeforeConfiguration = syncSummary;
  syncSummary = function() { syncBeforeConfiguration(); paintConfigurationParts(); paintPartSummaries(); };
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action]');
    switch (button?.dataset.action) {
      case 'cameras-more': openCamerasMenu(button); break;
      case 'devices-more': openDevicesMenu(button); break;
      case 'history': openHistory(); break;
      case 'cancel-swap': { const swap = waitingSwap(); if (swap) editPlan('Swap cancelled', plan => swapControllers(plan, swap.a, swap.b), { undo: true }); break; }
      case 'add-found-line': { const found = foundControllers().filter(row => !ignoredControllers.has(row.serial)); if (found.length === 1) void openAssign({ found: found[0] }); else openAddController(); break; }
      case 'add-first': addFirstCameras(); break;
    }
  });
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
