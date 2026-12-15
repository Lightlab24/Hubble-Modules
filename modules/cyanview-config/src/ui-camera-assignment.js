  // Camera Configuration is one list of every camera and where each one is set up. The REMI Matrix
  // is where a camera is attached to other RCPs, and it can also show the sheets of each controller.
  // A REMI copy is the same camera on another controller, so it shows in its source's row.
  //
  // A camera's copies go from its Source device to its Master RCP, then from the master to each
  // filled circle. With no master they go straight from the source. Nothing changes a controller
  // until it is sent from Not sent, which every view shares.
  const controllerName = id => device(id)?.name || id;
  // A camera whose Source is Master RCP sits on whichever controller the project names as its master (ui-master.js).
  // It keeps saying Master RCP on Camera Configuration, and with no master named yet it waits with no controller.
  const MASTER_SOURCE = 'master-rcp';
  const masterSourceLabel = name => 'Master RCP · ' + (name || 'not set');
  // A small link beside a RIO or RCP wherever a camera names one, opening that controller's own web page as its Base IP
  // does on Devices. A controller with no address to open yet gets none. It never takes the keyboard, so the cell keeps it.
  function controllerOpener(id) {
    const d = device(id), address = d ? openableAddress(d.base) : '';
    if (!address) return '';
    return '<button type="button" class="hc-controller-open" data-hubble-button="quiet" data-icon-only="true" tabindex="-1" data-action="open-controller-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + d.name + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + d.name + '’s page in Safari') + '">' + icon('external-link') + '</button>';
  }
  root.addEventListener('mousedown', event => { if (event.target.closest?.('.hc-controller-open')) event.preventDefault(); });
  const sampleRouteMessage = 'REMI is available for managed devices.';
  let movedCameraSequence = 0;
  // The new copy of a camera being moved. The row on screen stays the original until the move is done.
  const movesInFlight = new Set();
  let routeTreeMemo = null;
  let pendingSendsOpen = false;
  let remiByController = false;
  // Configuration's two parts, each open or folded (ui-configuration.js). Where the page is, so it is this copy's own.
  const configurationParts = { cameras: true, devices: true };
  // How tall the Devices part is, in px, once the line between the parts has been dragged; null until then, when the
  // devices take what their rows need up to under half the work area (ui-configuration.js). Kept with the folds.
  let devicesPartHeight = null;
  const queuedSends = new Set();
  const routeErrors = new Map();
  // A camera with no Source yet isn't on any controller, so it is only ever saved with the page.
  const unassigned = camera => camera.device === '';

  // What is not sent lists in Hubble's side panel, over the right edge of the open tab's work area. The list and its
  // two commands are the page's; the panel, its heading, its close button and the keyboard are Hubble's.
  const pendingAside = document.createElement('div'), pendingFoot = document.createElement('div');
  let pendingPanel = null, pendingPanelHost = null, pendingTotal = 0;
  /** A tab's strip: its tools at the left, then what reaches the controllers, then how the sheet looks at the right. */
  const tabStrip = (label, start, end = '') => '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="' + label + '"><div data-hubble-group data-strip="start">' + start + '</div><div data-hubble-group data-strip="commands"></div><span data-hubble-spacer></span><div data-hubble-group data-strip="view">' + end + '</div></div>';
  const remiViewSlot = '<span class="cv-control-slot" data-slot="remi-view"></span>';
  const remiViewControls = [];
  (function createCameraTabs() {
    const configTab = root.querySelector('#hc-tab-cameras');
    configTab.dataset.tab = 'setup';
    configTab.setAttribute('aria-controls', 'hc-setup');
    configTab.insertAdjacentHTML('afterend', '<button type="button" role="tab" id="hc-tab-assignment" aria-controls="hc-assignment" aria-selected="false" data-tab="assignment" data-label="REMI Matrix" data-hubble-key="tab-assignment">REMI Matrix</button>');
    const deleteButton = id => '<button type="button" data-hubble-button="danger" data-hubble-key="delete-camera:' + id + '" data-action="delete-controller" data-id="' + id + '" disabled>' + icon('trash-2') + '<span data-camera-delete-label>Delete camera</span></button>';
    const tabPanel = (id, tab, strip, sheet, host) => {
      const panel = document.createElement('section');
      Object.assign(panel, { id, className: 'hc-panel cv-tab', hidden: true });
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab);
      // The tab shows one sheet, whose scroller is the only one (cv-sheet-work, guide-layout.css).
      panel.innerHTML = strip + '<div class="hc-assignment-body cv-work cv-sheet-work" data-pending-host="' + host + '"><div class="hc-controller-list cv-sheet-fill"><section class="hc-controller cv-sheet-fill" data-role="' + host + '-group"><div class="cv-sheet-fill" data-role="' + sheet + '"></div></section></div></div>';
      return panel;
    };
    const setup = tabPanel('hc-setup', 'hc-tab-cameras', tabStrip('Camera Configuration tools', remiViewSlot + cameraCountControl(cameraSetupSheet),
      '<span class="cv-destructive-end" data-hubble-group><span data-hubble-divider></span>' + deleteButton(cameraSetupSheet) + '<button type="button" data-hubble-button="danger" data-hubble-key="clear-workspace" data-action="clear-workspace" data-tip-when-on="Clear every camera from this workspace. Nothing on the controllers changes, and ⌘Z puts them back." data-hubble-tip="Clear every camera from this workspace. Nothing on the controllers changes, and ⌘Z puts them back." disabled>' + icon('eye-off') + 'Clear workspace</button></span>'), 'setup-sheet', 'setup');
    const panel = tabPanel('hc-assignment', 'hc-tab-assignment', tabStrip('REMI Matrix tools', '',
      '<span class="cv-destructive-end" data-hubble-group><span data-hubble-divider></span>' + deleteButton(allCamerasSheet) + '</span>'), 'assignment-sheet', 'assignment');
    const cameraPanel = root.querySelector('#hc-cameras');
    cameraPanel.before(setup);
    cameraPanel.after(panel);
    cameraPanel.setAttribute('aria-labelledby', 'hc-tab-assignment');
    // The sheets of each controller are another view of the matrix, beside the same list.
    const controllers = $('controllers'), body = document.createElement('div');
    body.className = 'hc-assignment-body cv-work';
    // This work area scrolls the list of sheets: a region, so Hubble says where a pan on it stops (frame.css).
    body.setAttribute('data-hubble-region', '');
    body.dataset.pendingHost = 'cameras';
    controllers.before(body);
    body.append(controllers);
    // Each controller's sheet has its zoom under its header; the page's text size is the tab's (ui-text-size.js).
    $('cameras-strip').outerHTML = tabStrip('Cameras by controller tools', '<button type="button" data-hubble-button="quiet" data-hubble-key="toggle-all-controllers" data-action="toggle-all-controllers" aria-label="Expand all device spreadsheets">' + icon('chevrons-up-down') + '<span data-role="expand-all-label">Expand all</span></button>', textSizeSlot());
    for (const [host, panelElement] of [['setup', setup], ['assignment', panel], ['cameras', cameraPanel]]) panelElement.querySelector('[data-strip="commands"]').innerHTML = pendingSendsToggle(host);
    // View is the Devices line's (ui-configuration.js): the list of devices, or each controller with the cameras on it.
    for (const slot of root.querySelectorAll('[data-slot="remi-view"]')) void hubbleSegmented({ root: slot, label: 'View', layout: 'inline',
      getState: () => ({ value: remiByController ? 'controllers' : 'matrix', options: [{ value: 'matrix', label: 'Device list' }, { value: 'controllers', label: 'By controller' }] }),
      onValueChange: value => { remiByController = value === 'controllers'; setTab('setup'); } }).then(mounted => remiViewControls.push(mounted));
    pendingAside.className = 'hc-pending-sends';
    pendingAside.dataset.role = 'pending-sends';
    pendingAside.innerHTML = '<p data-role="pending-sends-summary"></p><div class="hc-pending-list" data-hubble-region data-role="pending-sends-list"></div>';
    pendingFoot.className = 'hc-pending-actions';
    pendingFoot.innerHTML = '<button type="button" data-hubble-button="quiet" data-hubble-key="cancel-all-pending" data-action="cancel-all-pending">Cancel all</button><button type="button" data-hubble-button="main" data-hubble-key="send-all-pending" data-busy-verb="Sending" data-action="send-all-pending">Send all</button>';
  })();
  const pendingPart = name => pendingAside.querySelector('[data-role="' + name + '"]');
  /** The Not sent button of a tab's strip, with its count, and Send all beside it. */
  function pendingSendsToggle(host) {
    return '<button type="button" class="hc-pending-toggle" data-hubble-button="quiet" data-hubble-key="not-sent:' + host + '" data-hubble-count="0" data-action="toggle-pending-sends" data-pending="false">Not sent</button>' +
      '<button type="button" class="hc-pending-quick" data-hubble-button="main" data-hubble-key="send-all:' + host + '" data-busy-verb="Sending" data-action="send-all-pending-quick">' + icon('send') + 'Send all</button>';
  }
  /** The panel belongs to the open tab: it lies over that tab's work area and its Not sent button opens it. */
  function placePendingSends() {
    const host = root.querySelector('[data-pending-host="' + tab + '"]'), opener = host?.closest('.hc-panel')?.querySelector('[data-action="toggle-pending-sends"]') ?? null;
    if (host !== pendingPanelHost) {
      pendingPanel?.dispose();
      pendingPanelHost = host;
      pendingPanel = host && opener ? mountSidePanel({ root: host, title: () => pendingTotal ? pendingTotal + ' not sent' : 'Not sent', body: pendingAside, footer: pendingFoot, opener,
        onClose: () => { if (pendingSendsOpen) setPendingSendsOpen(false); } }) : null;
    }
    if (pendingPanel && pendingPanel.isOpen() !== pendingSendsOpen) { if (pendingSendsOpen) pendingPanel.open(); else pendingPanel.close(); }
  }

  // The REMI lane's columns: a circle for each RCP and Gateway but the project's Master RCP, here or planned. The
  // master gets every camera, which the Master RCP column says, so a column of its own only repeated it (asked
  // Dec 14, 2026: "what ever is the Master RCP shouldn't have a remi lione since the master automatically gets every
  // camera").
  // Declared as functions: the sheets, set up before this part runs, ask for their columns as they are first drawn.
  function remiColumnReceivers() { const master = masterController()?.id; return routeReceivers().filter(d => d.id !== master); }
  function remiColumnBlanks() { const master = masterBlank(); return blankReceivers().filter(blank => blank !== master); }
  // Number and name stay frozen, then where the camera starts and its master, then a circle per RCP.
  function arrangeAllCameraColumns(columns) {
    const frozen = columns.filter(column => column.frozen !== undefined), sync = columns.filter(column => column.id === 'sync');
    // A heading that carries a link to its controller's page has room for it.
    return [...frozen, { id: 'source', label: 'Source', width: 140 }, { id: 'remiMaster', label: 'Master RCP', width: 140 },
      ...remiColumnReceivers().map(d => ({ id: 'remi:' + d.id, label: d.name, width: Math.max(84, Math.min(150, d.name.length * 8 + 24)) + (controllerOpener(d.id) ? 22 : 0) })),
      // RCPs and Gateways that aren't here yet have a column each, after the ones that are.
      ...remiColumnBlanks().map(blank => ({ id: 'remi:' + blank.id, label: blank.name, width: Math.max(84, Math.min(150, blank.name.length * 8 + 24)) })), ...sync];
  }

  // Which row each copy came from. Reading a copy's source is a search of every row, and a
  // redraw asks for each row's route several times, so one pass answers a whole draw.
  function routeTree() {
    if (routeTreeMemo) return routeTreeMemo;
    const owners = new Map(devices.map(d => [String(d.serial).toLowerCase(), d]));
    const byKey = new Map(cameras.filter(row => row.elementKey).map(row => [row.device + '\n' + row.elementKey, row]));
    const parents = new Map(), children = new Map();
    for (const row of cameras) {
      const info = row.remi, owner = info && owners.get(String(info.peer ?? '').toLowerCase());
      if (!owner) continue;
      let parent = info.sourceKey ? byKey.get(owner.id + '\n' + info.sourceKey) : undefined;
      if (!info.sourceKey && info.label) {
        const named = cameras.filter(camera => camera.device === owner.id && camera.elementKey && (camera.number + ' ' + camera.name).trim() === info.label);
        if (named.length === 1) parent = named[0];
      }
      if (!parent || parent === row) continue;
      parents.set(row, parent);
      children.set(parent, [...(children.get(parent) ?? []), row]);
    }
    routeTreeMemo = { parents, children };
    queueMicrotask(() => { routeTreeMemo = null; });
    return routeTreeMemo;
  }
  // Something Hubble didn't set up is listed apart, under Not set up by Hubble, until it is moved in. So is a copy whose
  // camera isn't in this project, such as one left on an RCP by a RIO that was removed: Camera Configuration is the
  // project's own list of cameras, and a copy of a camera that isn't on it isn't one of them (asked Dec 4, 2026). Until
  // then such a copy had a row of its own among the cameras, named after a controller that wasn't in the project.
  // A copy, or a copy of a copy, that leads back to no camera of the project's.
  const orphanCopy = camera => importedCamera(camera) && !camera.foreign && !sourceRowOf(camera);
  function assignmentRows() {
    return cameras.filter(camera => !movesInFlight.has(camera) && !camera.leftBehind && !camera.foreign && !importedCamera(camera));
  }
  function sheetCameras(id) {
    return id === cameraSetupSheet ? assignmentRows() : id === allCamerasSheet ? matrixRows() : cameras.filter(camera => camera.device === id && !camera.leftBehind && !camera.foreign);
  }
  // A camera deleted or moved while its controller was off is out of the workspace, but that controller still
  // has it. Its delete waits under Not sent until the controller is back.
  function leaveBehind(camera) {
    camera.removeStaged = true;
    camera.leftBehind = true;
    delete camera.routeDraft;
    routeErrors.delete(camera.id);
    if (camera.result === 'Error') camera.result = 'In sync';
    routeTreeMemo = null;
  }
  // Cancelling that delete keeps the camera where it is, so it is back in the sheets. One that was left by a move is
  // different: the project's camera is on its new controller, so putting this one back would make two of it (found
  // Dec 12, 2026, after a box took an offline one's place). It stays on the old controller, listed under Not set up
  // by Hubble, where it can be moved in or cleared.
  function keepLeftBehind(camera) {
    delete camera.removeStaged;
    delete camera.leftBehind;
    // So does one taken off its device whose row in the project has changed since (ui-blank-devices.js).
    if (camera.movedAway || camera.takenOff) { delete camera.movedAway; delete camera.takenOff; camera.foreign = true; }
    routeTreeMemo = null;
  }
  // A camera waiting on a device that isn't here yet is a row too, so its REMI can be set ahead (ui-blank-devices.js).
  function matrixRows() { return assignmentRows().filter(camera => !unassigned(camera) || cameraWaits(camera)); }
  // The camera a copy was made from, however many copies away.
  function sourceRowOf(copy) {
    const { parents } = routeTree();
    let row = copy;
    for (let hops = 0; parents.has(row) && hops < 8; hops++) row = parents.get(row);
    return row === copy || importedCamera(row) ? null : row;
  }

  // Where the camera really is: the controller it is set up on, and every copy and where that comes from.
  function actualRoute(camera) {
    const { children } = routeTree(), kids = row => children.get(row) ?? [];
    const links = {}, keys = {}, copies = [], seen = new Set([camera]);
    (function walk(row) {
      for (const copy of kids(row)) {
        if (seen.has(copy)) continue;
        seen.add(copy);
        copies.push(copy);
        links[copy.device] = row.device;
        // Where the copy sits on its controller, so a send can go straight to it.
        if (copy.elementKey) keys[copy.device] = copy.elementKey;
        walk(copy);
      }
    })(camera);
    const fixed = copies.length !== Object.keys(links).length || copies.some(copy => !canBeMaster(device(copy.device)));
    return { source: camera.device, links, fixed, keys };
  }
  function wantedRoute(camera) {
    const actual = actualRoute(camera), draft = camera.routeDraft ?? {};
    return { source: draft.source ?? actual.source, links: draft.links ?? actual.links };
  }
  // The one RCP everything goes through. A camera with a single copy only has a master if one was chosen.
  function masterOf(route, chosen) {
    const receivers = Object.keys(route.links), first = receivers.filter(rcp => route.links[rcp] === route.source);
    return first.length === 1 && (receivers.length > 1 || chosen === first[0]) ? first[0] : '';
  }
  const wantedMaster = camera => masterOf(wantedRoute(camera), camera.remiMaster);
  const actualMaster = camera => masterOf(actualRoute(camera), camera.remiMaster);
  const routeCircles = (route, chosen) => { const master = masterOf(route, chosen); return Object.keys(route.links).filter(rcp => rcp !== master); };
  function routeFromSource(source, master, circles) {
    const links = {}, hub = master || source;
    if (master && master !== source) links[master] = source;
    for (const rcp of circles) if (rcp !== source && rcp !== master) links[rcp] = hub;
    return links;
  }
  const routeText = value => JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  const sameRoute = (a, b) => routeText(a) === routeText(b);
  const sameSet = (a, b) => a.length === b.length && a.every(item => b.includes(item));
  const routeHasChanges = camera => !!camera.routeDraft;
  const isMove = camera => !!camera.elementKey && !!camera.routeDraft?.source;
  const masterChanged = camera => routeHasChanges(camera) && wantedMaster(camera) !== actualMaster(camera);
  // These delete a camera or re-route all of its copies, so Auto send leaves them under Not sent.
  const waitsForSend = camera => isMove(camera) || masterChanged(camera) || !!camera.removeStaged;
  function copyRemoval(copy) {
    if (!importedCamera(copy)) return false;
    const source = sourceRowOf(copy);
    return !!source && (!!source.removeStaged || routeHasChanges(source) && !(copy.device in wantedRoute(source).links));
  }
  function removalStaged(camera) { return !!camera.removeStaged || copyRemoval(camera); }
  // A camera whose device is the project's Master RCP, with no other master of its own.
  function onMasterItself(camera) {
    const wanted = wantedRoute(camera);
    return !!wanted.source && wanted.source === masterController()?.id && !masterOf(wanted, camera.remiMaster);
  }
  function routeChanged(camera, field) {
    // REMI set ahead for a camera that waits on a device that isn't here: nothing of it is on any RCP yet, so its
    // Master RCP and each circle that is on are Not sent, in yellow (asked Dec 14, 2026, of cameras on planned RIOs
    // with the Gateway as their master: "the ones that aren't on the gateway aren't yellow").
    if ((field === 'remiMaster' || String(field).startsWith('remi:')) && !camera.removeStaged && !importedCamera(camera) && !wantedRoute(camera).source && cameraWaits(camera)) {
      const preset = presetOf(camera);
      return field === 'remiMaster' ? !!preset.master : preset.to.includes(field.slice(5));
    }
    // The Master RCP a camera is on names it only once the camera is there: until then it is not sent, and yellow
    // (asked Dec 14, 2026: "if its not on the RCP yet we have to make it yellow").
    if (field === 'remiMaster' && !camera.removeStaged && !importedCamera(camera) && onMasterItself(camera)) return !camera.elementKey || camera.device !== wantedRoute(camera).source;
    if (!isAssignmentField(field) || !routeHasChanges(camera) || camera.removeStaged) return false;
    if (field === 'sourceType' || field.startsWith('remi:blank-')) return false;
    const actual = actualRoute(camera), wanted = wantedRoute(camera);
    if (field === 'source') return wanted.source !== actual.source;
    const before = masterOf(actual, camera.remiMaster), after = masterOf(wanted, camera.remiMaster);
    if (field === 'remiMaster') return before !== after;
    const rcp = field.slice(5);
    // A move or a new master re-routes every copy, and the cell that changed already says so.
    return wanted.source !== actual.source || before !== after ? rcp in wanted.links !== rcp in actual.links : (wanted.links[rcp] ?? '') !== (actual.links[rcp] ?? '');
  }
  function syncResult(camera) {
    // With no controller a camera says what it lacks: none at all, an RCP still to choose, or a Master RCP for the project.
    if (unassigned(camera)) return cameraWaits(camera) ? 'Waiting' : camera.followMaster === true ? 'No Master RCP' : 'No controller';
    if (removalStaged(camera) && !camera.jobs && !camera.deleting) return 'Delete';
    if (queuedSends.has(camera) && !camera.jobs) return 'Queued';
    // A send that couldn't reach its controller: the narrow Sync column says Pending, as Hubble's tag in the row's cells does
    // (owner decision 61), and Not sent says what for. Offline · waiting, which resultWords reads as Pending: the result
    // Pending would read Not sent.
    if (!camera.jobs && waitingFields(camera).length) return 'Offline · waiting';
    const result = !camera.jobs && routeHasChanges(camera) && ['In sync', 'Verified'].includes(camera.result) ? 'Pending' : camera.result;
    // A change not sent yet, Send not pressed, while its controller is offline: Hubble's tag in its changed cells says
    // Pending (cameraCellState names the controller whenever it is offline), as Devices' Sync does, so Sync says Pending
    // too and the row says one word. With the controller online it is Not sent.
    return result === 'Pending' && !camera.jobs && device(camera.device)?.online === false ? 'Offline · waiting' : result;
  }
  function setRouteDraft(camera, wanted) {
    const actual = actualRoute(camera), draft = {};
    if (wanted.source !== actual.source) draft.source = wanted.source;
    if (!sameRoute(wanted.links, actual.links)) draft.links = wanted.links;
    if (Object.keys(draft).length) camera.routeDraft = draft;
    else delete camera.routeDraft;
  }
  function settleRouteDraft(camera) {
    if (camera.routeDraft) setRouteDraft(camera, wantedRoute(camera));
  }
  // A camera that isn't on any controller yet has nothing to move, only somewhere to be created.
  function applyWantedRoute(camera, wanted) {
    if (!camera.elementKey && !camera.createState && wanted.source !== camera.device) {
      camera.device = wanted.source;
      routeTreeMemo = null;
    }
    setRouteDraft(camera, wanted);
  }

  function assignmentDisplay(camera, field, sheetId = allCamerasSheet) {
    if (importedCamera(camera)) {
      const peer = camera.remi?.origin?.serial || camera.remi?.peer || camera.remiPeer;
      const label = field !== 'source' ? '' : peer ? remiDeviceName(peer) : 'Copy on ' + controllerName(camera.device);
      return { value: '', label, locked: peer ? 'Its source controller is not in this workspace.' : 'This is a REMI copy and its source is not known yet. Press Refresh all while this controller is reachable.' };
    }
    const wanted = wantedRoute(camera), noSource = 'Give the camera a controller first: choose its Type and Device.';
    const locked = camera.removeStaged ? 'This camera is waiting to be deleted. Cancel that under Not sent to change it.' : camera.deleting ? 'This camera is being deleted.' : actualRoute(camera).fixed ? 'This camera’s REMI copies don’t fit this table. Use the REMI panel on that controller’s own sheet (Devices › View › By controller).' : '';
    // What kind of thing the camera is on: the project's master, or a RIO or RCP of its own, here or not yet.
    if (field === 'sourceType') { const type = cameraSourceType(camera); return { value: type, label: sourceTypeLabel(type), none: !type, locked, readOnly: '' }; }
    // A camera waiting on a planned device names it. The cell's quiet note says it is planned (ui-prep-assign.js).
    const blank = field === 'source' && sheetId === cameraSetupSheet ? cameraBlankDevice(camera) : null;
    if (blank) return { value: blank.id, label: blank.name, none: false, locked, readOnly: '' };
    // RCP was chosen as its Type and the RCP itself has not been.
    if (field === 'source' && sheetId === cameraSetupSheet && !wanted.source && cameraSourceType(camera) === 'RCP') return { value: '', label: 'Choose an RCP', none: true, locked, readOnly: '' };
    // On Camera Configuration, where the Source is chosen, a camera that follows the master says so. The REMI Matrix
    // shows where the camera is.
    if (field === 'source' && sheetId === cameraSetupSheet && camera.followMaster === true && (!wanted.source || wanted.source === masterController()?.id))
      return { value: MASTER_SOURCE, opens: wanted.source, label: (wanted.source ? controllerName(wanted.source) : masterBlank()?.name) || 'No Master RCP', none: !(wanted.source || masterBlank()), locked, readOnly: masterName() ? 'This camera follows the project’s Master RCP. Change its Type to choose another device.' : 'Choose the project’s Master RCP at the top of the page, or change this camera’s Type.' };
    // On the REMI Matrix a camera that waits says what it waits on.
    if (field === 'source' && !wanted.source && cameraWaits(camera)) return { value: '', label: cameraWaitsOn(camera), locked, readOnly: 'Change the Device in the Controller lane.' };
    if (field === 'source') return { value: wanted.source, label: wanted.source ? controllerName(wanted.source) : 'Not set', none: !wanted.source, locked, readOnly: sheetId === cameraSetupSheet ? '' : 'Change the Device on Configuration.' };
    // REMI set ahead: everything for a camera that waits, and anything that names a device that isn't here yet.
    const ahead = presetDisplay(camera, field, wanted, locked);
    if (ahead) return ahead;
    const master = masterOf(wanted, camera.remiMaster);
    // A camera on the Master RCP itself names it too: it read None, as if the camera had no master (asked Dec 14,
    // 2026: "for the master RCP in remi, if it is the source it should show up").
    if (field === 'remiMaster' && onMasterItself(camera)) return { value: wanted.source, label: controllerName(wanted.source), locked, readOnly: camera.elementKey && actualRoute(camera).source === wanted.source ? 'This camera is on the Master RCP.' : 'This camera goes on the Master RCP when you press Send.' };
    if (field === 'remiMaster') return { value: master, label: master ? controllerName(master) : 'None', none: !master, locked: locked || (wanted.source ? '' : noSource) };
    const rcp = field.slice(5);
    if (rcp === wanted.source) return { label: 'Source', locked: 'This is the device the camera is on.' };
    if (rcp === master) return { label: 'Master', master: true, locked: 'This is the camera’s Master RCP. Change it in the Master RCP column.' };
    return { circle: true, on: rcp in wanted.links, locked: locked || (wanted.source ? '' : noSource) };
  }
  function assignmentCell(camera, field, sheetId = allCamerasSheet) {
    const shown = assignmentDisplay(camera, field, sheetId), why = shown.locked || shown.readOnly, title = why ? ' data-hubble-tip="' + esc(why) + '"' : '';
    if (shown.circle) return '<span data-hubble-boolean data-field="' + esc(field) + '" data-row="' + esc(camera.id) + '"' + title + '></span>';
    if (shown.master) return '<span class="hc-route-master"' + title + '>Master</span>';
    // Type is a drop-down of RIO, RCP, Master and Not set (ui-blank-devices.js).
    if (field === 'sourceType' && !shown.locked) return '<span class="cv-cell-value hc-choice-cell' + (shown.none ? ' hc-route-none' : '') + '" data-row="' + esc(camera.id) + '" data-field="sourceType" data-camera-choice data-value="' + esc(sourceTypeWord(shown.value)) + '">' + esc(shown.label) + '</span>';
    // Source and Master RCP name a controller, so each carries the link to that controller's page.
    const opener = (field === 'remiMaster' || field === 'source') && shown.value ? controllerOpener(shown.opens ?? shown.value) : '';
    if ((field === 'remiMaster' || field === 'source') && !shown.locked && !shown.readOnly) return '<span class="cv-cell-value hc-choice-cell' + (shown.none ? ' hc-route-none' : '') + '" data-row="' + esc(camera.id) + '" data-field="' + field + '" data-camera-choice data-value="' + esc(shown.value) + '">' + esc(shown.label) + '</span>' + opener;
    return shown.label ? '<span class="hc-route-text' + (shown.none || shown.label === 'Source' ? ' hc-route-none' : '') + '"' + title + '>' + esc(shown.label) + '</span>' + opener : '';
  }
  function assignmentSheetCell(camera, field, sheetId = allCamerasSheet) {
    const shown = assignmentDisplay(camera, field, sheetId);
    if (shown.circle) return { kind: 'boolean', value: shown.on ? 'TRUE' : 'FALSE', readOnly: !!shown.locked };
    // The switch's cell is still a list cell to the keyboard: typing or Enter picks RIO, RCP or Master RCP, which is
    // the switch off, and it pastes, fills down and empties like any other.
    // What it holds is the word on the switch, so a copied cell reads Master, RCP or RIO and pastes anywhere.
    if (field === 'sourceType') return shown.locked ? { value: shown.label, readOnly: true } : { value: sourceTypeWord(shown.value), choices: sourceTypeChoices(camera) };
    if ((field === 'remiMaster' || field === 'source') && !shown.locked && !shown.readOnly) return { value: shown.value || 'None', choices: field === 'source' ? sourceChoices(camera) : masterChoices(camera) };
    return { value: shown.label, readOnly: true };
  }
  const assignmentSortValue = (camera, field) => assignmentDisplay(camera, field).label ?? '';
  function controllerChoice(d) {
    const twin = devices.some(other => other !== d && other.name === d.name);
    return { value: d.id, label: d.name + (twin ? ' · ' + d.serial : ''), group: d.kind };
  }
  // A camera on a controller can move, or come off it: Not set (takeOffController, ui-blank-devices.js).
  // Found devices and Discover come last (ui-device-swap.js, 0.6.16).
  // Taken off a device's name when it is typed or pasted with it, as a note copied beside a name would be.
  const PLANNED_MARK = ' · planned';
  // Plan an RCP, in the Device list of a camera whose Type is RCP: a planned RCP numbered after the camera.
  const PLAN_SOURCE = 'plan:';
  // The kind a camera's Device list is for when its Type could not change yet (a camera on a device whose Type was
  // set to RCP, or to RIO with no RIO of its number): the list shows that kind until a device is chosen.
  const controllerListKind = new Map();
  // Device lists every device, the ones of the camera's Type first, so the usual choice is at the top and a device of
  // another kind is still one pick away: choosing it changes the Type with it. A device says what it already carries
  // after its name ("Stage RIO · 1 camera", "Truck RCP · master"), so a RIO shared by two cameras is seen as one: Hubble's
  // list of single choices has no note beside a choice. A camera whose Type is not set sees them in the sheet's own order.
  // A camera on a device can't go to a planned one.
  // Found devices and Discover come last (ui-device-swap.js, 0.6.16).
  // How many of the project's cameras each device carries, or will. Hubble's sheet asks every Device cell for its
  // choices each time it reads the sheet, so this is counted once for a reading and kept with the routes it was
  // counted from (routeTree's memo, which a redraw starts again). Counted for each cell, it was every camera's route
  // for every device for every camera: on 24 controllers and 288 cameras a text-size press spent most of its time
  // there (measured Dec 13, 2026).
  function deviceLoads() {
    const memo = routeTree();
    if (!memo.loads) { memo.loads = new Map(); for (const row of assignmentRows()) { const source = wantedRoute(row).source; if (source) memo.loads.set(source, (memo.loads.get(source) ?? 0) + 1); } }
    return memo.loads;
  }
  function sourceChoices(camera) {
    const type = controllerListKind.get(camera.id) ?? cameraSourceType(camera), sent = !!(camera.elementKey || camera.createState);
    const kinds = type === 'RIO' ? ['RIO'] : type === 'RCP' || type === 'Gateway' ? ['RCP', 'Gateway'] : null, fits = kind => !kinds || kinds.includes(kind);
    const first = list => kinds ? [...list.filter(item => fits(item.kind)), ...list.filter(item => !fits(item.kind))] : list;
    const master = masterController()?.id, loads = deviceLoads(), own = assignmentRows().includes(camera) ? wantedRoute(camera).source : '';
    const carries = d => { const count = (loads.get(d.id) ?? 0) - (own === d.id ? 1 : 0); return [d.id === master ? 'master' : '', count > 0 ? cameraCountText(count) : ''].filter(Boolean).join(' · '); };
    return [{ value: MASTER_SOURCE, label: masterSourceLabel(masterName()) }, { value: 'None', label: 'Not set' },
      ...first(orderedDevices().map(d => { const choice = controllerChoice(d), note = carries(d); return { kind: kindOf(d), choice: note ? { ...choice, label: choice.label + ' · ' + note } : choice }; })).map(item => item.choice),
      ...(sent ? [] : first(blankDeviceList().map(blank => ({ kind: blank.kind, choice: { value: blank.id, label: blank.name, group: 'Planned' } }))).map(item => item.choice)),
      ...(!sent && kinds?.includes('RCP') ? [{ value: PLAN_SOURCE + 'RCP', label: 'Plan an RCP', group: 'Planned' }] : []),
      ...first(foundSourceChoices().map(choice => ({ kind: choice.value === DISCOVER_SOURCE ? '' : choice.kind, choice }))).map(item => item.choice).sort((x, y) => (x.value === DISCOVER_SOURCE) - (y.value === DISCOVER_SOURCE))];
  }
  const masterChoices = camera => [{ value: 'None', label: 'None' }, ...remiControllers().filter(d => d.id !== wantedRoute(camera).source).map(controllerChoice),
    ...blankReceivers().filter(blank => blank.id !== camera.blankDevice).map(blank => ({ value: blank.id, label: blank.name, group: 'Planned' }))];
  function assignmentTarget(field, value) {
    // A planned device's name is copied from a cell with its mark, which is not part of the name.
    const raw = String(value).trim().toLocaleLowerCase(), text = field === 'source' && raw.endsWith(PLANNED_MARK) ? raw.slice(0, -PLANNED_MARK.length).trim() : raw, match = list => list.map(controllerChoice).find(choice => choice.value.toLocaleLowerCase() === text || choice.label.toLocaleLowerCase() === text)?.value;
    // A controller that is itself called Master RCP is still found by its name; otherwise those words mean the project's master.
    if (field === 'source' && text === PLAN_SOURCE + 'rcp') return PLAN_SOURCE + 'RCP';
    if (field === 'source') return !text || ['none', 'not assigned', 'not set'].includes(text) ? '' : match(orderedDevices()) ?? blankDeviceList().find(blank => blank.id.toLowerCase() === text || blank.name.toLocaleLowerCase() === text)?.id ?? ([MASTER_SOURCE, 'master', 'master rcp'].includes(text) || text.startsWith('master rcp ·') ? MASTER_SOURCE : undefined);
    if (field === 'remiMaster') return !text || text === 'none' ? '' : match(remiControllers()) ?? blankReceivers().find(blank => blank.id.toLowerCase() === text || blank.name.toLocaleLowerCase() === text)?.id;
    if (field === 'sourceType') return sourceTypeTarget(text);
    return ['true', '1', 'yes', 'on', '✓', '●'].includes(text) ? true : ['false', '0', 'no', 'off', ''].includes(text) ? false : undefined;
  }
  // Returns whether anything changed. Back where the controllers already are, their chain of copies
  // is kept as it is, so clicking one RCP doesn't re-route the others.
  function stageRoute(camera, field, next) {
    const before = JSON.stringify([camera.routeDraft ?? null, camera.remiMaster ?? null, camera.device]);
    const wanted = wantedRoute(camera), actual = actualRoute(camera), master = masterOf(wanted, camera.remiMaster);
    if (field === 'source' || field === 'remiMaster') {
      const source = field === 'source' ? next : wanted.source;
      if (field === 'source' && (next === wanted.source || !next && (camera.elementKey || camera.createState))) return false;
      const chosen = field === 'remiMaster' ? (next === source ? '' : next) : master === source ? '' : master;
      const circles = routeCircles(wanted, camera.remiMaster).filter(rcp => rcp !== source && rcp !== chosen);
      const unchanged = source === actual.source && chosen === masterOf(actual, chosen) && sameSet(circles, routeCircles(actual, chosen));
      camera.remiMaster = chosen;
      applyWantedRoute(camera, { source, links: unchanged ? actual.links : routeFromSource(source, chosen, circles) });
    } else {
      const rcp = field.slice(5), links = { ...wanted.links }, hub = master || wanted.source;
      // Clicking a circle shouldn't undo a master that was only known from how the copies are chained.
      if (master) camera.remiMaster = master;
      if (next) {
        const parent = actual.links[rcp];
        links[rcp] = parent && (parent === wanted.source || parent in links) ? parent : hub;
      } else {
        delete links[rcp];
        for (const [child, parent] of Object.entries(links)) if (parent === rcp) links[child] = hub;
      }
      applyWantedRoute(camera, { source: wanted.source, links });
    }
    return before !== JSON.stringify([camera.routeDraft ?? null, camera.remiMaster ?? null, camera.device]);
  }
  // Sends a camera on to the project's master when that is done automatically: a camera on a RIO or its own RCP, with
  // no Master RCP of its own, gets the project's. Returns whether it changed anything.
  function placeOnMaster(camera) {
    const master = masterAutoAdds() ? masterController() : null, wanted = wantedRoute(camera);
    if (!master || !wanted.source || wanted.source === master.id || masterOf(wanted, camera.remiMaster) || importedCamera(camera)) return false;
    if (!stageRoute(camera, 'remiMaster', master.id)) return false;
    camera.masterAuto = true;
    return true;
  }
  function paintRoute(camera) {
    for (const field of ['sourceType', 'source', 'remiMaster', ...routeReceivers().map(d => 'remi:' + d.id), ...blankReceivers().map(blank => 'remi:' + blank.id)]) {
      for (const cell of root.querySelectorAll('table[data-camera-device] td[data-camera="' + CSS.escape(camera.id) + '"][data-column="' + CSS.escape(field) + '"]')) {
        const markup = assignmentCell(camera, field, cell.closest('table').dataset.cameraDevice);
        // The host draws the circle or the switch inside its slot, so a slot that stays a slot is left for it to update.
        // A switch's slot is written again only when what the page wrote in it changed.
        const slot = markup.includes('data-hubble-boolean') ? '[data-hubble-boolean]' : markup.includes('data-hubble-cell-control') ? '[data-hubble-cell-control]' : '';
        if (!slot || !cell.querySelector(slot) || slot === '[data-hubble-cell-control]' && cell.paintedRoute !== markup) cell.innerHTML = markup;
        cell.paintedRoute = markup;
        if (cell.querySelector('[data-field]:not([data-cv-off]),[data-hubble-boolean],[data-hubble-cell-control]')) cell.removeAttribute('aria-readonly');
        else cell.setAttribute('aria-readonly', 'true');
        cell.classList.toggle('hc-changed', routeChanged(camera, field));
      }
    }
    paintItem(camera);
  }
  function editCameraRoutes(edits, cameraById, hold = false) {
    const rows = [...new Set(edits.map(edit => cameraById.get(edit.rowId)).filter(Boolean))];
    const before = cameraDraftSnapshot(rows), changed = new Set();
    // Where it starts and its master decide what the circles mean, so they go first.
    const order = ({ columnId }) => columnId === 'source' ? 0 : columnId === 'remiMaster' ? 1 : 2;
    let invalid = 0, notHere = 0, refused = false;
    // Cameras taken off the device that holds them: Not set, or Delete, in Type or Device (ui-blank-devices.js). One
    // that can't come off right now has its cell marked with why.
    const off = [], on = [];
    const takeOff = (camera, field, follow = false) => {
      const why = takeOffBlock(camera);
      if (why) { refusedRoutes.set(camera.id, { field, why }); refused = true; }
      else off.push(takeOffController(camera, follow));
    };
    for (const edit of [...edits].sort((a, b) => order(a) - order(b))) {
      const camera = cameraById.get(edit.rowId);
      if (!camera || assignmentDisplay(camera, edit.columnId).locked) continue;
      let next = assignmentTarget(edit.columnId, edit.value);
      if (next === undefined) { invalid++; continue; }
      if (next === '' && ['sourceType', 'source'].includes(edit.columnId) && onController(camera)) { takeOff(camera, edit.columnId); continue; }
      // Given its own device again while it is as it was left, it is back on it: nothing is deleted or made again.
      const held = edit.columnId === 'source' && next ? takenOffFrom(camera) : null;
      if (held && held.device === next) { on.push(putBackOnController(held)); continue; }
      if (edit.columnId === 'sourceType') { if (setSourceType(camera, next)) { changed.add(camera); routeErrors.delete(camera.id); } continue; }
      // REMI set ahead is kept on the camera until the devices it names are here. Nothing is staged for it.
      const ahead = presetEdit(camera, edit.columnId, next, edit.auto === true);
      if (ahead !== null) { if (ahead) changed.add(camera); continue; }
      // Plan an RCP: a planned RCP numbered after the camera, the one already planned with that number if there is one.
      if (edit.columnId === 'source' && next === PLAN_SOURCE + 'RCP') {
        const number = Number(camera.number);
        if (camera.elementKey || camera.createState) { notHere++; continue; }
        if (!Number.isInteger(number) || number < 1 || number > highestNumber) { toast('Give ' + (camera.name || 'the camera') + ' a number from 1 to ' + highestNumber + ' first. Its RCP is numbered after it.'); continue; }
        next = (blankDeviceList().find(item => item.kind === 'RCP' && item.number === number) ?? addBlankDevice('RCP', number)).id;
      }
      // Choosing a device, or none, settles what the camera's Type was waiting for.
      if (edit.columnId === 'source') { if (camera.wantedKind) { delete camera.wantedKind; changed.add(camera); } controllerListKind.delete(camera.id); }
      // A planned device can only hold a camera that hasn't been sent anywhere: it waits there with no controller.
      if (edit.columnId === 'source' && blankDevice(next)) {
        if (camera.elementKey || camera.createState) { notHere++; continue; }
        if (camera.blankDevice !== next || camera.followMaster) { camera.blankDevice = next; delete camera.followMaster; changed.add(camera); }
        presetAutoMaster(camera);
        next = '';
      } else if (edit.columnId === 'source' && camera.blankDevice) { delete camera.blankDevice; changed.add(camera); }
      if (edit.columnId === 'source') {
        // Master RCP is the controller the project names now. With none named, a camera its device holds comes off
        // that device and waits for one, as a camera never sent does. Until Dec 14, 2026 a toast refused it.
        const follow = next === MASTER_SOURCE;
        if (follow) next = masterController()?.id ?? '';
        if (follow && !next && onController(camera)) { takeOff(camera, 'source', true); continue; }
        if ((camera.followMaster === true) !== follow) { if (follow) camera.followMaster = true; else delete camera.followMaster; changed.add(camera); }
      }
      // A Master RCP filled in for the camera stays known as that, so a new master can take it over. One chosen by hand is left alone.
      if (edit.columnId === 'remiMaster' && camera.masterAuto && !edit.auto) { delete camera.masterAuto; changed.add(camera); }
      if (stageRoute(camera, edit.columnId, next)) { changed.add(camera); routeErrors.delete(camera.id); if (edit.columnId === 'remiMaster' && edit.auto) camera.masterAuto = true; }
      // With cameras added to the master automatically, one given a RIO or its own RCP is sent on to the master too.
      if (edit.columnId === 'source' && (placeOnMaster(camera) || presetAutoMaster(camera))) changed.add(camera);
    }
    if (invalid) toast(invalid + ' ' + (invalid === 1 ? 'choice is' : 'choices are') + ' unavailable for that camera');
    if (notHere) toast('A camera already on a device can’t move to a planned one.');
    // Type was set to RCP on one camera and there is more than one to choose: its Device list opens.
    const listFor = deviceListWanted;
    deviceListWanted = '';
    if (listFor && edits.length === 1) setTimeout(() => openControllerDeviceList(listFor), 0);
    // Source type and Source can add or remove a blank device, which is a row of the Devices sheet.
    if ((changed.size || off.length || on.length) && edits.some(edit => edit.columnId === 'sourceType' || edit.columnId === 'source')) renderLans();
    // A camera that has just got a Source that is here takes the REMI that was set ahead for it.
    if (changed.size && !applyingPresets && edits.some(edit => edit.columnId === 'sourceType' || edit.columnId === 'source')) queueMicrotask(applyPresets);
    if (!changed.size && !off.length && !on.length) { if (refused) renderCameras(); return; }
    // Coming off a device, or going back on it, is its own kind of step. What the same edit changed on cameras never
    // sent is undone with it.
    const split = [...off, ...on], sheetId = editedSheet((split[0]?.camera ?? rows[0]).device), last = cameraHistory(sheetId).undo.at(-1);
    recordCameraDrafts(before, rows.filter(row => cameras.includes(row) && !split.some(entry => entry.camera === row)));
    if (split.length) {
      const cells = cameraHistory(sheetId).undo.at(-1), patches = cells !== last && cells?.kind === 'cells' ? cameraHistory(sheetId).undo.pop().patches : [];
      if (off.length) recordCameraHistory(sheetId, { kind: 'taken-off', off: true, entries: off, patches });
      if (on.length) recordCameraHistory(sheetId, { kind: 'taken-off', off: false, entries: on, patches: off.length ? [] : patches });
    }
    // A circle only changes its own row, so it needn't redraw the sheet. The rest can change which columns say what.
    if (split.length) schedulePendingSends();
    if (hold || split.length || !edits.every(edit => edit.columnId.startsWith('remi:')) || isAssignmentField(cameraSort(editedSheet(allCamerasSheet)).field)) { renderCameras(); showFollowedRows(); }
    else {
      for (const camera of changed) paintRoute(camera);
      for (const sheet of cameraSheets.values()) sheet.refresh?.();
    }
    remember();
    const waiting = [...changed].filter(camera => hold || waitsForSend(camera)), rest = [...changed].filter(camera => !waiting.includes(camera));
    if (ui.sendMode === 'Auto send' && rest.length) void sendRoutes(rest);
  }

  /** Opens a camera's Device list on Configuration, with the keyboard in it. */
  function openControllerDeviceList(cameraId) {
    for (const [table, sheet] of cameraSheets) {
      if (table.dataset.cameraDevice !== cameraSetupSheet || !table.isConnected) continue;
      sheet.controls?.editCell?.(cameraSheetView(cameraSetupSheet) === 'columns' ? { rowId: 'source', columnId: cameraId } : { rowId: cameraId, columnId: 'source' });
      return;
    }
  }
  // Delete only marks the camera. It goes to the controller from Not sent, like everything else.
  function stageRemoval(rows, on) {
    rows = rows.filter(camera => !camera.jobs && !camera.deleting && !importedCamera(camera) && !!camera.removeStaged !== on);
    if (!rows.length) return;
    const before = cameraDraftSnapshot(rows), gone = [];
    for (const camera of rows) {
      routeErrors.delete(camera.id);
      // A camera that never reached a controller has nothing to delete there, so it leaves the sheet at once.
      if (on && camera.isNew && !camera.elementKey && !camera.createState) { gone.push({ camera, index: cameras.indexOf(camera) }); queuedSends.delete(camera); continue; }
      if (on) camera.removeStaged = true;
      else delete camera.removeStaged;
    }
    if (gone.length) {
      cameras = cameras.filter(camera => !gone.some(entry => entry.camera === camera));
      // What was typed into it is not thrown away: ⌘Z puts the row back, as it does for Clear from workspace
      // (ui-camera-clear.js). Until Dec 12, 2026 it was gone for good.
      recordCameraHistory(editedSheet(gone[0].camera.device), { kind: 'cleared', entries: gone });
      const filled = gone.filter(({ camera }) => camera.model !== 'Choose model…' || String(camera.ip ?? '').trim() || camera.device !== '' || camera.blankDevice);
      if (filled.length) toast(filled.length === 1 ? 'Camera ' + filled[0].camera.number + ' removed · ⌘Z puts it back' : filled.length + ' cameras removed · ⌘Z puts them back');
    }
    recordCameraDrafts(before, rows.filter(camera => cameras.includes(camera)));
    renderCameras();
    remember();
  }
  function cameraMenuItems(camera, cameraById, sheetId) {
    const staged = removalStaged(camera);
    // On Configuration a camera of the project is deleted with one command, which asks where (ui-camera-clear.js).
    if (sheetId === cameraSetupSheet && !staged && !importedCamera(camera)) return [{ id: 'refresh-camera', label: 'Refresh camera', disabled: !camera.elementKey || !!camera.deleting || !!camera.jobs || cameraEnabledSent.has(camera.id) || !!cameraEnabledJob(camera), run: () => runCameraEnabled(cameraById.get(camera.id) ?? camera, 'refresh') },
      { id: 'delete-camera', label: 'Delete camera…', icon: 'delete', danger: true, disabled: !!camera.deleting || !!camera.jobs, run: () => reviewDeleteCamera(cameraById.get(camera.id) ?? camera) }];
    return [{ id: 'refresh-camera', label: 'Refresh camera', disabled: !camera.elementKey || !!camera.deleting || !!camera.jobs || cameraEnabledSent.has(camera.id) || !!cameraEnabledJob(camera), run: () => runCameraEnabled(cameraById.get(camera.id) ?? camera, 'refresh') }, { id: 'clear-workspace', label: 'Clear from workspace', disabled: !!camera.deleting || !!camera.jobs, run: () => { const row = cameraById.get(camera.id) ?? camera; clearFromWorkspace([row], editedSheet(row.device)); } }, { id: 'clear-rcp', label: staged ? 'Keep camera' : 'Clear from RCP', icon: staged ? undefined : 'delete', danger: !staged, disabled: !!camera.deleting || !!camera.jobs, run: () => reviewClearFromRcp(cameraById.get(camera.id) ?? camera) }];
  }
  // The eye clears a camera from the workspace only and the bin clears it from its controller; see ui-camera-clear.js.
  function removeCell(camera, column, sheetId) {
    const staged = removalStaged(camera), copy = importedCamera(camera), busy = camera.deleting || camera.jobs, number = esc(camera.number), where = esc(controllerName(camera.device) || 'its controller'), id = esc(camera.id);
    const hide = 'Clear camera ' + number + ' from the workspace. Nothing on ' + where + ' changes, and if Hubble reads it there again it is listed under Not set up by Hubble.';
    const binLabel = staged ? 'Keep camera ' + number : (copy ? 'Clear the REMI copy of camera ' : 'Clear camera ') + number + ' from ' + where;
    const binTitle = staged ? binLabel : copy ? binLabel + '. The camera it copies stays where it is.' : binLabel + '. It is deleted there, with its REMI copies.';
    const disabled = busy ? ' disabled' : '';
    // On Configuration a camera of the project has one bin, which asks where to delete it (ui-camera-clear.js). A
    // controller's own sheet keeps the eye and the bin, which say where by themselves.
    if (sheetId === cameraSetupSheet && !copy && !staged) return '<td class="hc-camera-frozen hc-row-remove"' + frozenMark(column) + '>' +
      '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-camera-row:' + id + '" type="button" class="hc-row-remove-button" data-action="delete-camera-row" data-clear-row="' + id + '" aria-label="Delete camera ' + number + '" data-hubble-tip="Delete camera ' + number + '. It asks whether to delete it from ' + where + ' too."' + disabled + '>' + icon('trash-2') + '</button></td>';
    return '<td class="hc-camera-frozen hc-row-remove"' + frozenMark(column) + '>' +
      '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="clear-workspace-row:' + id + '" type="button" class="hc-row-remove-button hc-row-hide-button" data-action="clear-workspace-row" data-clear-row="' + id + '" aria-label="Clear camera ' + number + ' from the workspace" data-hubble-tip="' + hide + '"' + disabled + '>' + icon('eye-off') + '</button>' +
      '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="button:' + (staged ? 'stage-remove' : 'clear-rcp-row') + '" type="button" class="hc-row-remove-button" data-action="' + (staged ? 'stage-remove' : 'clear-rcp-row') + '" data-remove-row="' + id + '" data-clear-row="' + id + '" aria-label="' + binLabel + '" data-hubble-tip="' + binTitle + '"' + disabled + '>' + icon(staged ? 'undo-2' : 'trash-2') + '</button></td>';
  }

  const requestFailure = (items, error) => ({ results: items.map(item => ({ id: item.id, error: error.message || 'REMI changes could not be confirmed' })), refresh: true });
  async function requestRoutes(items) {
    let report;
    try { report = await moduleBridge.remiRoute({ items }); }
    catch (error) { report = requestFailure(items, error); }
    for (const snapshot of report.snapshots || []) mergeOwn(snapshot);
    if (report.refresh) {
      try { await remiRefreshSheets(); }
      catch (error) { failureToast(error.message || 'Camera sheets could not be refreshed'); }
    }
    return report;
  }
  async function runRoutes(rows) {
    if (!moduleBridge || moduleBridge.preview) { toast(sampleRouteMessage); return; }
    const jobs = [];
    for (const camera of rows) {
      if (!cameras.includes(camera) || !camera.elementKey || !routeHasChanges(camera) || isMove(camera)) continue;
      const actual = actualRoute(camera), tree = wantedRoute(camera).links;
      if (sameRoute(tree, actual.links)) { delete camera.routeDraft; continue; }
      jobs.push({ camera, draft: camera.routeDraft, item: { id: camera.id, camera: camera.device, key: camera.elementKey, tree, expected: actual.links, copies: actual.keys } });
      camera.jobs++;
      camera.result = 'Sending';
      routeErrors.delete(camera.id);
      paintItem(camera);
    }
    if (!jobs.length) { renderCameras(); remember(); return; }
    const report = await requestRoutes(jobs.map(job => job.item));
    const errors = [];
    for (const { camera, draft } of jobs) {
      camera.jobs = Math.max(0, camera.jobs - 1);
      queuedSends.delete(camera);
      const result = report.results?.find(row => row.id === camera.id) ?? { error: 'REMI changes could not be confirmed' };
      if (result.error) {
        camera.result = 'Error';
        routeErrors.set(camera.id, result.error);
        errors.push(result.error);
        settleRouteDraft(camera);
        continue;
      }
      if (camera.routeDraft === draft) delete camera.routeDraft;
      else settleRouteDraft(camera);
      camera.result = camera.pending ? 'Pending' : 'Verified';
    }
    renderCameras();
    remember();
    (errors.length ? failureToast : toast)(errors.length ? errors.length + ' ' + (errors.length === 1 ? 'assignment' : 'assignments') + ' could not be confirmed: ' + errors[0] : 'Camera assignments verified');
  }
  // One at a time, so each send starts from what the last one left on the controllers.
  let routeQueue = Promise.resolve();
  let sendsRunning = 0;
  function enqueueSend(run) {
    sendsRunning++;
    routeQueue = routeQueue.catch(() => undefined).then(run).finally(() => { sendsRunning--; schedulePendingSends(); });
    return routeQueue;
  }
  function sendRoutes(rows) {
    const ready = rows.filter(camera => !camera.jobs && camera.elementKey && !isMove(camera));
    for (const camera of ready) { queuedSends.add(camera); paintItem(camera); }
    return enqueueSend(async () => {
      try { await runRoutes(ready.filter(camera => queuedSends.has(camera))); }
      finally { for (const camera of ready) { queuedSends.delete(camera); if (cameras.includes(camera)) paintItem(camera); } }
    });
  }
  // What Pending sends sends: deletions first, then settings, since a new camera can't be REMI'd
  // until it exists, then copies, then moves. Cancel takes a queued camera out at any point here.
  function sendPending(rows) {
    const ready = rows.filter(camera => !camera.jobs && !queuedSends.has(camera) && !pendingState(camera).blocked);
    if (!ready.length) return;
    for (const camera of ready) { queuedSends.add(camera); routeErrors.delete(camera.id); paintItem(camera); }
    return enqueueSend(async () => {
      const waiting = () => ready.filter(camera => queuedSends.has(camera) && cameras.includes(camera));
      try {
        const removals = waiting().filter(row => row.removeStaged);
        if (removals.length) await removeCameras(removals);
        const settings = waiting().filter(camera => camera.pending && !isMove(camera));
        if (settings.length) {
          await sendItems(settings, 'camera');
          for (const camera of settings) if (camera.pending || !routeHasChanges(camera)) queuedSends.delete(camera);
        }
        const routes = waiting().filter(camera => routeHasChanges(camera) && !isMove(camera));
        if (routes.length) await runRoutes(routes);
        for (const camera of waiting()) {
          queuedSends.delete(camera);
          if (isMove(camera)) await moveCamera(camera);
        }
      } finally {
        for (const camera of ready) { queuedSends.delete(camera); if (cameras.includes(camera)) paintItem(camera); }
        renderCameras();
        schedulePendingSends();
        void loadRemiJobs();
      }
    });
  }
  // One request for all the copies and one for all the deletes, so each controller sees one socket
  // however many cameras go. The copies come off first, or they'd be left pointing at nothing.
  // Returns why each camera that is still on its device is: the device's own reason. `quiet` leaves saying so to the
  // caller, which reports the whole command (Delete from its device, Clear all).
  async function removeCameras(rows, quiet = false) {
    const causes = new Map();
    for (const camera of rows) queuedSends.delete(camera);
    const chained = rows.map(camera => ({ camera, ...actualRoute(camera) })).filter(item => Object.keys(item.links).length), stuck = new Set();
    if (chained.length && moduleBridge && !moduleBridge.preview) {
      for (const { camera } of chained) { camera.jobs++; paintItem(camera); }
      const report = await requestRoutes(chained.map(({ camera, links, keys }) => ({ id: camera.id, camera: camera.device, key: camera.elementKey, tree: {}, expected: links, copies: keys })));
      for (const { camera } of chained) {
        camera.jobs = Math.max(0, camera.jobs - 1);
        const result = report.results?.find(row => row.id === camera.id);
        if (result?.verified) continue;
        stuck.add(camera);
        camera.result = 'Error';
        causes.set(camera, result?.error || 'its REMI copies could not be removed');
        routeErrors.set(camera.id, 'Not deleted: ' + causes.get(camera));
        paintItem(camera);
      }
    }
    const ready = rows.filter(camera => !stuck.has(camera) && cameras.includes(camera));
    // A controller that is off can't delete its camera yet. Its copies are already off, so the camera leaves
    // the workspace and the delete waits for that controller.
    const away = ready.filter(camera => !camera.leftBehind && device(camera.device)?.online === false);
    for (const camera of away) { leaveBehind(camera); paintItem(camera); }
    if (away.length) toast(away.length === 1 ? 'Camera ' + away[0].number + ' is out of the workspace. Deleting it from ' + controllerName(away[0].device) + ' waits until it is back online.' : away.length + ' cameras are out of the workspace. Deleting them waits until their controllers are back online.');
    const reachable = ready.filter(camera => !away.includes(camera));
    if (!reachable.length) return causes;
    const refusedRows = [];
    await sendItems(reachable, 'camera', true, null, false, list => refusedRows.push(...list));
    for (const { item, error } of refusedRows) if (error) causes.set(item, error);
    for (const camera of reachable) if (cameras.includes(camera)) routeErrors.set(camera.id, 'Not deleted from ' + controllerName(camera.device) + (causes.get(camera) ? ': ' + String(causes.get(camera)).replace(/\.$/, '') : '') + '.');
    if (!quiet && refusedRows.length) failureToast(sendFailureWords('camera', true, refusedRows));
    return causes;
  }

  // Everything the sheet shows travels with the camera. Port 1 is Port 1 on whichever RIO the camera is on now, so
  // it comes straight along to another RIO. Any other lens connection is a physical port on a device, so it only
  // comes along if the new controller offers that same port.
  async function restoreLensConnection(moved, port, oldSerial) {
    try {
      const serial = device(moved.device)?.serial;
      if (ownLensPorts(moved).some(choice => choice.value === port) && /^port\s+\d+$/i.test(port)) moved.lensPort = port;
      else {
        const wanted = lensConnectionTarget(oldSerial, port);
        if (!wanted) return false;
        const { key, entries, saved } = await moduleBridge.options({ device: moved.device, rowId: moved.id, field: 'LensInterface' });
        if (key && entries.length) cameraChoiceCatalogs.set(key, { entries, saved });
        const offered = entries.map(entry => lensConnectionTarget(serial, entry.label)).find(target => target && target.device === wanted.device && target.port.toLowerCase() === wanted.port.toLowerCase());
        if (!offered) return false;
        moved.lensPort = lensConnectionValue(serial, offered.device, offered.port);
      }
      moved.dirty.add('lensPort');
      await sendItems([moved], 'camera', false, ['lensPort']);
      return moved.result === 'Verified';
    } catch { return false; }
  }
  async function moveCamera(camera) {
    if (!moduleBridge || moduleBridge.preview) { toast(sampleRouteMessage); return; }
    camera.jobs++;
    routeErrors.delete(camera.id);
    try { await carryCameraToController(camera); }
    finally { camera.jobs = Math.max(0, camera.jobs - 1); paintItem(camera); }
  }
  async function carryCameraToController(camera) {
    const wanted = wantedRoute(camera), actual = actualRoute(camera), target = device(wanted.source);
    const fail = (message, say = failureToast) => { camera.result = 'Error'; routeErrors.set(camera.id, message); paintItem(camera); say(message); };
    // Nothing failed here: the move has nowhere to go yet, and its row under Not sent says so.
    if (!target) { fail('Choose a device for this camera', toast); return; }
    if (camera.lensParams && !camera.lensParamsEditable) { fail('Camera ' + camera.number + '’s lens parameters can’t be carried over. Set it up on ' + target.name + ' by hand.'); return; }
    const hasCopies = Object.keys(actual.links).length > 0, holdsCopy = target.id in actual.links, oldName = controllerName(camera.device);
    // `after` is what else the one failure card says: a camera left on two controllers.
    const takeCopiesOff = async (after = '') => {
      const result = (await requestRoutes([{ id: camera.id, camera: camera.device, key: camera.elementKey, tree: {}, expected: actual.links, copies: actual.keys }])).results?.[0];
      if (!result?.verified) fail('Camera ' + camera.number + ' was not fully moved: ' + String(result?.error || 'its REMI copies could not be removed').replace(/\.$/, '') + '.' + after);
      return !!result?.verified;
    };
    camera.result = 'Sending';
    paintItem(camera);
    // A controller already holding a copy would refuse a second camera with the same number.
    if (holdsCopy && !await takeCopiesOff()) { renderCameras(); remember(); return; }
    initializeLensFields(camera);
    const { id, elementKey, newElementKey, createState, needsInitialization, remi, remiPeer, routeDraft, sentValues, jobs, deleting, dirty, ...settings } = camera;
    const moved = { ...settings, id: 'moved-camera-' + Date.now() + '-' + (++movedCameraSequence), device: target.id, enabledLensAxes: [...(camera.enabledLensAxes ?? [])], usb: 'USB · Automatic', lensPort: 'None', online: null, isNew: true, pending: true, result: 'Sending', revision: 0, jobs: 0, dirty: new Set() };
    const lensFields = [...Object.values(axisDefinitions).flat().map(definition => definition.id), 'lensIp'].filter(field => lensFieldUsed(moved, field) && moved[field]);
    // Lens None sends nothing, so a camera with no lens arrives with no lens change.
    const fields = ['number', 'name', 'model', 'ip', 'port', 'login', 'password', 'usb', ...(moved.lens && moved.lens !== 'None' ? ['lens'] : []), ...lensFields];
    moved.dirty = new Set(fields);
    const controlWasOn = cameraControlEnabled(camera);
    movesInFlight.add(moved);
    cameras.push(moved);
    await sendItems([moved], 'camera', false, fields);
    if (!moved.elementKey || moved.result !== 'Verified') {
      movesInFlight.delete(moved);
      // Nothing reached the new controller, so the row has nothing to stand for. The original is untouched.
      if (!moved.elementKey && !moved.createState) cameras = cameras.filter(row => row !== moved);
      if (holdsCopy) setRouteDraft(camera, wanted);
      fail('Camera ' + camera.number + ' was not moved to ' + target.name + '. It is still on ' + oldName + (holdsCopy ? ', with its REMI copies removed.' : '.'));
      renderCameras();
      remember();
      return;
    }
    const lensKept = !lensCapabilities(moved).port || !camera.lensPort || camera.lensPort === 'None' || await restoreLensConnection(moved, camera.lensPort, device(camera.device)?.serial);
    if (hasCopies && !holdsCopy && !await takeCopiesOff(' It is now on both ' + target.name + ' and ' + oldName + '.')) {
      movesInFlight.delete(moved);
      renderCameras();
      remember();
      return;
    }
    delete camera.routeDraft;
    // The old controller may be off, which is often why the camera is moving. It keeps the camera until it is
    // back, and deleting it there waits under Not sent.
    const oldAway = device(camera.device)?.online === false;
    if (oldAway) { leaveBehind(camera); camera.movedAway = target.id; }
    let oldRefused = '';
    // The one failure card for it is the fail() below, with the old controller's reason.
    if (!oldAway) await sendItems([camera], 'camera', true, null, false, list => { oldRefused = String(list[0]?.error ?? '').replace(/\.$/, ''); });
    movesInFlight.delete(moved);
    if (!oldAway && cameras.includes(camera)) {
      fail('Camera ' + camera.number + ' is now on both ' + target.name + ' and ' + oldName + ': it could not be deleted from the old controller' + (oldRefused ? ' (' + oldRefused + ')' : '') + '.');
      renderCameras();
      return;
    }
    if (controlWasOn && cameraControlDevice(target)) submitCameraControl([{ kind: 'camera', controllerId: target.id, cameraId: moved.id, enabled: true }]);
    routeTreeMemo = null;
    setRouteDraft(moved, wanted);
    if (routeHasChanges(moved)) await runRoutes([moved]);
    renderCameras();
    remember();
    toast('Camera moved to ' + target.name + (lensKept ? '' : ' · choose its lens connection there') + (oldAway ? ' · deleting it from ' + oldName + ' waits until it is back online' : ''));
  }

  function describeRoute({ source, links }) {
    const stops = [controllerName(source)];
    for (let level = [source]; level.length;) {
      level = Object.keys(links).filter(rcp => level.includes(links[rcp]));
      if (level.length) stops.push(level.map(controllerName).join(', '));
    }
    return stops.join(' → ');
  }
  function settingLabel(field) {
    const axis = lensAxisForField(field);
    if (axis) return axisName(axis) + ' · ' + (axisDefinitions[axis].find(definition => definition.id === field)?.label ?? field);
    return { usb: 'Camera interface', lensPort: 'Lens connection', lensIp: 'Lens IP' }[field] ?? cameraSortLabels[field] ?? field;
  }
  function settingText(field, value) {
    if (value === null || value === undefined || value === '') return 'Blank';
    return String(value);
  }
  function routeLines(camera) {
    if (!routeHasChanges(camera)) return [];
    const actual = actualRoute(camera), wanted = wantedRoute(camera), lines = [], moving = wanted.source !== actual.source;
    const before = masterOf(actual, camera.remiMaster), after = masterOf(wanted, camera.remiMaster);
    if (moving) lines.push({ id: 'source', label: 'Source device', change: controllerName(actual.source) + ' → ' + controllerName(wanted.source),
      note: !camera.elementKey ? '' : 'Moves the camera. Created on ' + controllerName(wanted.source) + ' with all its settings, then deleted from ' + controllerName(actual.source) + (Object.keys(actual.links).length ? '. It drops off the other RCPs until their REMIs are rebuilt.' : '.') });
    if (before !== after) lines.push({ id: 'master', label: 'Master RCP', change: (before ? controllerName(before) : 'None') + ' → ' + (after ? controllerName(after) : 'None') });
    for (const rcp of new Set([...Object.keys(actual.links), ...Object.keys(wanted.links)])) {
      if (rcp === wanted.source || before !== after && (rcp === before || rcp === after) || rcp in actual.links === rcp in wanted.links) continue;
      lines.push({ id: 'remi:' + rcp, label: 'REMI to ' + controllerName(rcp), change: rcp in actual.links ? 'On → Off' : 'Off → On' });
    }
    const repathed = Object.keys(wanted.links).some(rcp => rcp in actual.links && wanted.links[rcp] !== actual.links[rcp]);
    if (!moving && before === after && repathed) lines.push({ id: 'route', label: 'Route', change: describeRoute(wanted), note: 'Currently ' + describeRoute(actual) });
    if (!moving && lines.length) lines[lines.length - 1].note ??= 'Goes ' + describeRoute(wanted);
    return lines;
  }
  function settingLines(camera) {
    if (camera.isNew) return camera.pending ? [{ id: 'new', label: 'New camera', change: 'Created on ' + controllerName(camera.device), cancellable: !camera.createState }] : [];
    return [...camera.dirty].map(field => {
      const known = camera.sentValues && field in camera.sentValues;
      return { id: 'setting:' + field, label: settingLabel(field), change: (known ? settingText(field, camera.sentValues[field]) + ' → ' : 'Now ') + settingText(field, camera[field]) };
    });
  }
  function pendingLines(camera) {
    if (importedCamera(camera) || unassigned(camera)) return [];
    if (camera.leftBehind && camera.takenOff) return [{ id: 'delete', label: 'Delete camera', change: 'Deleted from ' + controllerName(camera.device), note: canPutBack(camera) ? 'It was taken off ' + controllerName(camera.device) + ' and has no controller. Cancel puts it back.' : 'It was taken off ' + controllerName(camera.device) + ', and the project’s camera has changed since. Cancel leaves this one on ' + controllerName(camera.device) + ', outside the project.' }];
    if (camera.leftBehind) return [{ id: 'delete', label: 'Delete camera', change: 'Deleted from ' + controllerName(camera.device), note: camera.movedAway ? 'It moved to ' + controllerName(camera.movedAway) + '. Cancel leaves this one on ' + controllerName(camera.device) + ', outside the project.' : 'It is out of the workspace. Cancel puts it back.' }];
    if (camera.removeStaged) {
      const copies = Object.keys(actualRoute(camera).links).map(controllerName);
      return [{ id: 'delete', label: 'Delete camera', change: 'Deleted from ' + controllerName(camera.device), note: copies.length ? 'Its REMI copies on ' + copies.join(' and ') + ' come off first.' : '' }];
    }
    return [...routeLines(camera), ...settingLines(camera)];
  }
  // The controllers a re-route opens, the way remi-route does it: a copy that comes off needs only the
  // controller holding it, and a new copy needs its controller and the one it comes from. A copy that stays,
  // and the controllers it comes through, are never asked. So once a Master RCP holds a camera, copies from
  // the master go ahead while the RIO the camera is on is off (Nov 23, 2026).
  function routeReach(camera) {
    const actual = actualRoute(camera).links, wanted = wantedRoute(camera).links, kept = new Set([camera.device]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [rcp, parent] of Object.entries(actual)) if (!kept.has(rcp) && wanted[rcp] === parent && kept.has(parent)) { kept.add(rcp); grew = true; }
    }
    const added = Object.entries(wanted).filter(([rcp]) => !kept.has(rcp));
    return { added, reach: [...new Set([...Object.keys(actual).filter(rcp => !kept.has(rcp)), ...added.flat()])] };
  }
  // A delete or a move can go ahead with the camera's own controller off: everything else is done, and the
  // camera waits to be deleted there. Every other controller it involves has to be on.
  const ownMayBeOff = camera => !camera.leftBehind && !!camera.elementKey && (!!camera.removeStaged || isMove(camera));
  const controllerList = ids => ids.map(controllerName).join(' and ');
  // A device refuses a camera number it already has. A camera waiting to go on one that holds that number, set up by
  // Hubble or not, says so before it is sent, and Send leaves it (Dec 12, 2026). The device used to refuse it, as an Error.
  function numberTakenOn(camera) {
    const target = wantedRoute(camera).source, number = String(camera.number ?? '').trim();
    if (!target || !number || camera.elementKey && camera.device === target && !camera.dirty?.has?.('number')) return '';
    const holder = cameras.find(other => other !== camera && other.device === target && other.elementKey && !other.removeStaged && !other.deleting && !importedCamera(other) && String(other.number) === number && !movesInFlight.has(other));
    return holder ? 'Number ' + number + ' is taken on ' + controllerName(target) : '';
  }
  const cameraNeeds = camera => !String(camera.number ?? '').trim() ? 'Give it a number first' : !String(camera.name ?? '').trim() ? 'Give it a name first' : camera.model === 'Choose model…' ? 'Choose its camera model first' : numberTakenOn(camera);
  function pendingState(camera) {
    if (camera.deleting || camera.jobs) return { text: 'Sending…', kind: 'active', blocked: true };
    if (queuedSends.has(camera)) return { text: 'Sends next', kind: 'active', blocked: true };
    // It goes on its own when its controller connects. Send tries again now if that controller reads Online.
    if (waitingFields(camera).length) return { text: 'Sends when ' + controllerName(camera.device) + ' connects', kind: 'offline', blocked: device(camera.device)?.online !== true };
    const wanted = wantedRoute(camera), actual = actualRoute(camera);
    // A setting change rebuilds every copy, so it needs the camera and every controller holding one.
    const route = routeHasChanges(camera) && !ownMayBeOff(camera) && !camera.pending ? routeReach(camera) : null;
    const needed = route ? route.reach : [camera.device, wanted.source, ...Object.keys(actual.links), ...Object.keys(wanted.links)];
    const involved = [...new Set(needed)].filter(id => device(id)?.online === false);
    const ownDown = !camera.leftBehind && !!camera.elementKey && device(camera.device)?.online === false;
    const ownOff = ownDown && (ownMayBeOff(camera) || !!route && !involved.includes(camera.device)), offline = ownOff ? involved.filter(id => id !== camera.device) : involved;
    // A camera with no number, name or model can't be sent at all (`valid`, ui-send-workflows.js). It says what it
    // needs and isn't counted in Send all: until Dec 12, 2026 it read Incomplete and Send all counted it, then left it.
    const needs = camera.pending && !camera.removeStaged && !camera.leftBehind ? cameraNeeds(camera) : '';
    if (needs) return { text: needs, kind: 'failed', blocked: true };
    const error = routeErrors.get(camera.id) ?? (['Pending', 'Verified', 'In sync', 'Queued', 'Sending', 'Verifying', 'Error'].includes(camera.result) ? '' : camera.result);
    if (error) return { text: error, kind: 'failed', blocked: !!offline.length };
    if (camera.leftBehind && offline.length) return { text: 'Waits until ' + controllerName(camera.device) + ' is back online', kind: 'offline', blocked: true };
    if (offline.length) {
      // Only a copy taken straight from the camera's own controller needs it on.
      const direct = route && offline.includes(camera.device) ? route.added.filter(([, parent]) => parent === camera.device).map(([rcp]) => rcp) : [];
      return { text: 'Won’t send while ' + controllerList(offline) + (offline.length === 1 ? ' is' : ' are') + ' offline' +
        (direct.length ? '. ' + controllerList(direct) + (direct.length === 1 ? ' takes its copy' : ' take their copies') + ' straight from ' + controllerName(camera.device) : ''), kind: 'offline', blocked: true };
    }
    if (ownOff) {
      const from = [...new Set(route?.added.map(([, parent]) => parent) ?? [])], to = route?.added.map(([rcp]) => rcp) ?? [];
      return { text: controllerName(camera.device) + ' is offline. ' + (camera.removeStaged ? 'Its REMI copies come off now and deleting it there waits until it is back.' : isMove(camera) ? 'The camera moves now and deleting it there waits until it is back.' :
        to.length ? controllerList(to) + (to.length === 1 ? ' gets its copy' : ' get their copies') + ' from ' + controllerList(from) + ', so ' + (to.length === 1 ? 'it' : 'they') + ' can still be sent.' : 'Its REMI copies can still come off.'), kind: 'offline', blocked: false };
    }
    return { text: camera.result === 'Error' ? 'Could not be confirmed' : '', kind: camera.result === 'Error' ? 'failed' : '', blocked: false };
  }
  const pendingRows = () => sortCameraRows([...assignmentRows(), ...cameras.filter(camera => camera.leftBehind || camera.foreign && !importedCamera(camera))], allCamerasSheet).flatMap(camera => { const lines = pendingLines(camera); return lines.length ? [{ camera, lines }] : []; });
  // REMI changes staged per controller have no camera row to sit on, but they still wait to be sent.
  const remiDraftGroups = () => [...remiPanels].filter(([id, state]) => device(id) && state.drafts.size).map(([id, state]) => ({ id, state, items: [...state.drafts.values()] }));
  const remiDraftLabel = item => item.kind === 'tag' ? (item.enable ? 'Add REMI tag' : 'Remove REMI tag') : item.enable ? 'Import REMI camera' : 'Remove REMI copy';
  const remiGroupBlocked = ({ id, state }) => state.busy || device(id)?.online === false;
  function remiGroupMarkup(group) {
    const { id, state, items } = group, name = esc(controllerName(id));
    return '<div class="hc-pending-camera" data-pending-remi="' + esc(id) + '"><div><strong>' + name + '</strong><small>REMI copies</small></div>' +
      pendingButton('Send', 'data-pending-remi-send="' + esc(id) + '" aria-label="Send REMI changes on ' + name + '"', remiGroupBlocked(group)) +
      pendingButton('Cancel', 'data-pending-remi-cancel="' + esc(id) + '" aria-label="Cancel REMI changes on ' + name + '"', state.busy) + '</div>' +
      items.map((item, index) => '<div class="hc-pending-item" data-pending-remi-line="' + esc(item.id) + '"><div class="hc-pending-setting">' + esc(remiDraftLabel(item)) + '</div><div class="hc-pending-change">' + esc(item.label ?? item.tag ?? '') + '</div>' +
        (index === 0 && device(id)?.online === false ? '<div class="hc-pending-status" data-kind="offline">Won’t send while ' + name + ' is offline</div>' : '') +
        pendingButton('Cancel', 'data-pending-remi-item="' + esc(item.id) + '" data-pending-remi-device="' + esc(id) + '" aria-label="Cancel ' + esc(remiDraftLabel(item)) + ' on ' + name + '"', state.busy) + '</div>').join('');
  }
  // Any change to a camera with copies is finished on each controller that has one. If one
  // of them can't be reached it stays unfinished, and that camera's copies can't change until it is
  // retried or dismissed.
  let remiJobs = [];
  async function loadRemiJobs() {
    if (!moduleBridge || moduleBridge.preview) return;
    try {
      const reply = await moduleBridge.remiSend({ operation: 'jobs' });
      const next = Array.isArray(reply.jobs) ? reply.jobs : [];
      if (JSON.stringify(next) === JSON.stringify(remiJobs)) return;
      remiJobs = next;
      schedulePendingSends();
    } catch { /* The list is read again after the next send or refresh. */ }
  }
  let remiJobBusy = false;
  function remiJobMarkup(job) {
    const where = job.receivers.map(controllerName), id = esc(job.source + '\n' + job.key), name = 'camera ' + esc(job.number);
    return '<div class="hc-pending-camera" data-pending-job="' + esc(job.key) + '"><div><strong>' + esc(job.number + ' · ' + job.name) + '</strong><small>Unfinished REMI refresh · ' + esc(controllerName(job.source)) + '</small></div>' +
      pendingButton('Retry', 'data-pending-job-retry="' + id + '" aria-label="Retry the REMI refresh for ' + name + '"', remiJobBusy) +
      pendingButton('Dismiss', 'data-pending-job-dismiss="' + id + '" aria-label="Dismiss the REMI refresh for ' + name + '"', remiJobBusy) + '</div>' +
      '<div class="hc-pending-item"><div class="hc-pending-setting">A change to this camera wasn’t finished' + (where.length ? ' on ' + esc(where.join(' and ')) : '') + '</div>' +
      '<div class="hc-pending-note">Until then this camera’s copies can’t be changed. Retry needs ' + esc([controllerName(job.source), ...where].join(', ')) + ' to be reachable. Dismiss it if those copies already look right.</div></div>';
  }
  async function settleRemiJob(value, operation) {
    const [source, key] = value.split('\n');
    if (remiJobBusy || !device(source)) return;
    remiJobBusy = true;
    paintPendingSends();
    try {
      const reply = await moduleBridge.remiSend({ receiver: source, operation, source, key });
      const failed = (reply.results || []).find(result => result.error);
      (failed ? failureToast : toast)(failed ? failed.error || 'The REMI refresh could not be settled' : operation === 'retry' ? 'REMI refresh complete' : 'REMI refresh dismissed');
      if (operation === 'retry') { try { await remiRefreshSheets(); } catch { /* Refresh all reads them again. */ } }
    } catch (error) { failureToast(error.message || 'The REMI refresh could not be settled'); }
    remiJobBusy = false;
    await loadRemiJobs();
    renderCameras();
    schedulePendingSends();
  }
  // Network changes made on the Devices sheet wait here too, one group per device.
  function lanColumnLabel(row) {
    if (row.type === 'WAN') return 'WAN';
    // The same order the Devices sheet's columns are in.
    const owner = device(row.device), index = owner ? deviceNetwork(owner).lan.indexOf(row) : -1;
    return index <= 0 ? 'LAN IP' : 'LAN IP ' + (index + 1);
  }
  const lanDraftGroups = () => orderedDevices().map(d => ({ id: d.id, rows: lans.filter(row => row.device === d.id && row.pending) })).filter(group => group.rows.length);
  const lanGroupBlocked = group => group.rows.some(row => row.jobs > 0) || device(group.id)?.online === false;
  function lanChangeText(row) {
    const extras = [['gateway', 'gateway'], ['dns1', 'DNS 1'], ['dns2', 'DNS 2']].filter(([field]) => row.dirty.has(field)).map(([field, label]) => label + ' ' + (row[field] || 'blank'));
    // An address being taken off the device says so, not that it goes blank.
    if (row.operation === 'Delete') return (row.current || 'Blank entry') + ' → Removed';
    return (row.current || 'Blank') + ' → ' + (row.type === 'WAN' && row.dhcp ? 'DHCP' : row.planned || 'Blank') + (extras.length ? ' · ' + extras.join(' · ') : '');
  }
  function lanGroupMarkup(group) {
    const { id, rows } = group, name = esc(controllerName(id)), busy = rows.some(row => row.jobs > 0);
    return '<div class="hc-pending-camera" data-pending-lan="' + esc(id) + '"><div><strong>' + name + '</strong><small>Network settings</small></div>' +
      pendingButton('Send', 'data-pending-lan-send="' + esc(id) + '" aria-label="Send network changes to ' + name + '"', lanGroupBlocked(group)) +
      pendingButton('Cancel', 'data-pending-lan-cancel="' + esc(id) + '" aria-label="Cancel network changes for ' + name + '"', busy) + '</div>' +
      rows.map((row, index) => {
        const failed = !row.jobs && !['Pending', 'In sync', 'Verified', 'Sending', 'Verifying'].includes(row.result) ? row.result : '';
        const state = row.jobs ? ['Sending…', 'active'] : failed ? [failed === 'Error' ? 'Could not be confirmed' : failed, 'failed'] : index === 0 && device(id)?.online === false ? ['Won’t send while ' + controllerName(id) + ' is offline', 'offline'] : null;
        return '<div class="hc-pending-item" data-pending-lan-line="' + esc(row.id) + '"><div class="hc-pending-setting">' + esc(lanColumnLabel(row)) + '</div><div class="hc-pending-change">' + esc(lanChangeText(row)) + '</div>' +
          (state ? '<div class="hc-pending-status" data-kind="' + state[1] + '">' + esc(state[0]) + '</div>' : '') +
          pendingButton('Cancel', 'data-pending-lan-item="' + esc(row.id) + '" data-pending-lan-device="' + esc(id) + '" aria-label="Cancel ' + esc(lanColumnLabel(row)) + ' for ' + name + '"', row.jobs > 0) + '</div>';
      }).join('');
  }
  function cancelLanDrafts(id, rowId) {
    const rows = lans.filter(row => row.device === id && row.pending && !row.jobs && (!rowId || row.id === rowId));
    if (!rows.length) return;
    lans = lans.filter(row => !rows.includes(row) || row.elementKey);
    for (const row of rows) {
      if (!row.elementKey) continue;
      row.planned = row.current;
      row.operation = 'Keep';
      row.dirty.clear();
      row.pending = false;
      row.result = 'In sync';
      if (row.type === 'WAN') row.dhcp = row.current === 'DHCP';
    }
    renderLans();
    remember();
    // A WAN's gateway and DNS have no earlier value kept here, so the controller says what they were.
    if (rows.some(row => row.elementKey && row.type === 'WAN') && moduleBridge && !moduleBridge.preview) { autoReads.add(id); scheduleAutoRead(50); }
  }
  const sendLanGroup = group => sendItems(group.rows.filter(row => !row.jobs), 'lan').then(() => { renderLans(); });
  const pendingButton = (label, attributes, disabled) => '<button data-hubble-button="quiet" type="button" ' + attributes + (disabled ? ' disabled' : '') + '>' + label + '</button>';
  function pendingGroupMarkup({ camera, lines }) {
    const state = pendingState(camera), id = esc(camera.id), name = 'camera ' + esc(camera.number), busy = !!camera.jobs || !!camera.deleting;
    return '<div class="hc-pending-camera" data-pending-camera="' + id + '"><div><strong>' + esc(camera.number) + ' · ' + esc(camera.name) + '</strong><small>' + esc(controllerName(camera.device)) + '</small></div>' +
      pendingButton('Send', 'data-pending-send="' + id + '" aria-label="Send all changes to ' + name + '"', state.blocked) +
      pendingButton('Cancel', 'data-pending-cancel="' + id + '" aria-label="Cancel all changes for ' + name + '"', busy) + '</div>' +
      lines.map((line, index) => '<div class="hc-pending-item" data-pending-line="' + esc(line.id) + '"><div class="hc-pending-setting">' + esc(line.label) + '</div><div class="hc-pending-change">' + esc(line.change) + '</div>' +
        (line.note ? '<div class="hc-pending-note">' + esc(line.note) + '</div>' : '') + (index === 0 && state.text ? '<div class="hc-pending-status" data-kind="' + state.kind + '">' + esc(state.text) + '</div>' : '') +
        pendingButton('Cancel', 'data-pending-cancel-line="' + esc(line.id) + '" data-pending-camera-id="' + id + '" aria-label="Cancel ' + esc(line.label) + ' for ' + name + '"', busy || line.cancellable === false) + '</div>').join('');
  }
  let paintedPending = null, pendingPaintQueued = false;
  function schedulePendingSends() {
    if (pendingPaintQueued) return;
    pendingPaintQueued = true;
    queueMicrotask(() => { pendingPaintQueued = false; paintPendingSends(); });
  }
  /**
   * Other kinds of change that wait under Not sent, each from a part of the page of its own (Panel settings).
   * A kind lists its groups and draws, sends, cancels and clears them; Pending sends lists them with the rest.
   */
  var extraPendingKinds = extraPendingKinds || [];
  const extraPendingGroups = () => extraPendingKinds.flatMap(kind => kind.groups().map(group => ({ kind, group })));
  /** What Pending sends lists, and how much of it Send would send now. The setup tour reads the same counts. */
  function pendingSendCounts() {
    const rows = pendingRows(), groups = remiDraftGroups(), networks = lanDraftGroups(), extras = extraPendingGroups();
    const total = rows.reduce((count, row) => count + row.lines.length, 0) + groups.reduce((count, group) => count + group.items.length, 0) + networks.reduce((count, group) => count + group.rows.length, 0) + remiJobs.length + extras.reduce((count, item) => count + item.kind.count(item.group), 0);
    const ready = rows.filter(row => !pendingState(row.camera).blocked).reduce((sum, row) => sum + row.lines.length, 0) + groups.filter(group => !remiGroupBlocked(group)).reduce((sum, group) => sum + group.items.length, 0) + networks.filter(group => !lanGroupBlocked(group)).reduce((sum, group) => sum + group.rows.length, 0) + extras.filter(item => !item.kind.blocked(item.group)).reduce((sum, item) => sum + item.kind.count(item.group), 0);
    return { rows, groups, networks, extras, total, ready };
  }
  function paintPendingSends() {
    scheduleSetupGuide();
    const { rows, groups, networks, extras, total, ready: readyCount } = pendingSendCounts();
    // The page's guide (Dec 3, 2026): the button always reads Not sent with its count, even at 0, and Send all
    // keeps its label and place, greyed out when nothing can go, so neither moves what is beside it.
    pendingTotal = total;
    for (const toggle of root.querySelectorAll('[data-action="toggle-pending-sends"]')) { setAttr(toggle, 'data-pending', String(total > 0)); setAttr(toggle, 'data-hubble-count', total); }
    if (total && !cameras.some(camera => camera.jobs > 0) && !lans.some(lan => lan.jobs > 0)) {
      setText($('pending-summary'), total + (total === 1 ? ' change not sent' : ' changes not sent'));
      setAttr($('pending-summary'), 'data-tone', 'attention');
    }
    for (const quick of root.querySelectorAll('[data-action="send-all-pending-quick"]')) {
      if (quick.disabled !== !readyCount) quick.disabled = !readyCount;
      setTip(quick, readyCount ? '' : total ? 'Nothing can be sent yet: what is waiting can’t reach its device' : 'Nothing is waiting to send');
      setAttr(quick, 'aria-label', 'Send ' + readyCount + (readyCount === 1 ? ' change' : ' changes'));
    }
    placePendingSends();
    pendingPanel?.update();
    if (!pendingPanel?.isOpen()) { paintedPending = null; return; }
    const markup = remiJobs.map(remiJobMarkup).join('') + networks.map(lanGroupMarkup).join('') + extras.map(item => item.kind.markup(item.group)).join('') + rows.map(pendingGroupMarkup).join('') + groups.map(remiGroupMarkup).join('');
    if (markup !== paintedPending) { pendingPart('pending-sends-list').innerHTML = markup; paintedPending = markup; }
    setText(pendingPart('pending-sends-summary'), !total ? (sendsRunning ? 'Sending…' : 'Nothing is waiting to send.') : total + (groups.length + networks.length + remiJobs.length + extras.length ? (total === 1 ? ' item. ' : ' items. ') : total === 1 ? ' change on ' : ' changes on ') + (groups.length + networks.length + remiJobs.length ? '' : rows.length + (rows.length === 1 ? ' camera. ' : ' cameras. ')) + (ui.sendMode === 'Auto send' ? 'New edits send as you make them. Deletes, moves and Master RCP changes stay here until you press Send.' : 'Nothing goes to a controller until you press Send.'));
    const all = pendingFoot.querySelector('[data-action="send-all-pending"]');
    setAttr(all, 'data-hubble-count', readyCount || null);
    all.disabled = !readyCount;
    pendingFoot.querySelector('[data-action="cancel-all-pending"]').disabled = total === remiJobs.length || !groups.length && !networks.length && !extras.some(item => !item.kind.busy(item.group)) && rows.every(row => row.camera.jobs || row.camera.deleting);
  }
  function setPendingSendsOpen(open) {
    if (pendingSendsOpen === open) return;
    pendingSendsOpen = open;
    paintPendingSends();
    remember();
  }
  const lensBlock = field => field === 'lens' || field === 'enabledLensAxes' || field === 'lensParamsEditable' || isLensSetting(field);
  function pruneSentValues(camera) {
    if (!camera.sentValues) return;
    if (!camera.dirty.size) { delete camera.sentValues; return; }
    if (camera.dirty.has('model')) return;
    const lensWaiting = [...camera.dirty].some(lensBlock);
    for (const field of Object.keys(camera.sentValues)) if (!camera.dirty.has(field) && !(lensWaiting && lensBlock(field))) delete camera.sentValues[field];
  }
  // A model or lens decides what the settings around it mean, so those go back together. An edit
  // saved by an older version has no earlier value here, so only the controller can say what it was.
  function cancelSetting(camera, field) {
    const saved = camera.sentValues ?? {}, all = [...new Set([...camera.dirty, ...Object.keys(saved)])];
    let unknown = false;
    for (const name of field === 'model' ? all : lensBlock(field) ? all.filter(lensBlock) : [field]) {
      if (!(name in saved)) { unknown ||= camera.dirty.has(name); camera.dirty.delete(name); continue; }
      if (saved[name] === null) delete camera[name];
      else camera[name] = saved[name];
      delete saved[name];
      camera.dirty.delete(name);
    }
    return unknown;
  }
  function cancelRouteLine(camera, line) {
    const wanted = wantedRoute(camera), actual = actualRoute(camera);
    if (line === 'source') { stageRoute(camera, 'source', actual.source); return; }
    if (line === 'master') { stageRoute(camera, 'remiMaster', masterOf(actual, camera.remiMaster)); return; }
    const hub = masterOf(wanted, camera.remiMaster) || wanted.source, links = { ...wanted.links };
    if (line === 'route') {
      for (const rcp of Object.keys(links)) { const parent = actual.links[rcp]; links[rcp] = parent && (parent === wanted.source || parent in links) ? parent : hub; }
    } else {
      const rcp = line.slice(5);
      if (rcp in actual.links) { const parent = actual.links[rcp]; links[rcp] = parent === wanted.source || parent in links ? parent : hub; }
      else { delete links[rcp]; for (const [child, parent] of Object.entries(links)) if (parent === rcp) links[child] = hub; }
    }
    setRouteDraft(camera, { source: wanted.source, links });
  }
  function cancelLine(camera, line) {
    // A camera that never reached a controller has nothing to take back there. Cancel only takes it off the controller
    // it was going to: it keeps what was typed and where its REMI was to go, and has no Source, as after Refresh all.
    // It removed the row until Dec 12, 2026, with no way back. Cameras − is what removes one.
    if (line === 'new') {
      const route = wantedRoute(camera), master = masterOf(route, camera.remiMaster), circles = routeCircles(route, camera.remiMaster), auto = camera.masterAuto === true;
      for (const field of ['routeDraft', 'moveTo', 'masterAuto', 'remiMaster', 'blankDevice', 'followMaster']) delete camera[field];
      camera.device = '';
      setPreset(camera, { master, to: circles, auto });
      queuedSends.delete(camera);
      routeErrors.delete(camera.id);
      stopWaiting(camera);
      if (!['Incomplete', 'Pending'].includes(camera.result)) camera.result = camera.model === 'Choose model…' ? 'Incomplete' : 'Pending';
      camera.revision++;
      return false;
    }
    if (line === 'delete') { keepLeftBehind(camera); routeErrors.delete(camera.id); if (camera.result === 'Error') camera.result = camera.pending ? 'Pending' : 'In sync'; return false; }
    const unknown = line.startsWith('setting:') && cancelSetting(camera, line.slice(8));
    if (!line.startsWith('setting:')) cancelRouteLine(camera, line);
    camera.pending = !!camera.isNew || camera.dirty.size > 0;
    camera.revision++;
    camera.result = camera.pending ? 'Pending' : 'In sync';
    routeErrors.delete(camera.id);
    if (!pendingLines(camera).length) queuedSends.delete(camera);
    // A cancelled change no longer waits for its controller, and typing it again later doesn't send it on its own.
    stopWaiting(camera);
    return unknown;
  }
  // Cancel clears a staged change as one Undo step. Whatever is being sent right now has already gone.
  function cancelPending(targets) {
    let open = targets.filter(({ camera }) => !camera.jobs && !camera.deleting);
    // The delete behind a camera taken off its device: cancelling it puts the camera back there (ui-blank-devices.js).
    const back = open.filter(({ camera, line }) => line === 'delete' && canPutBack(camera));
    if (back.length) {
      putBackCameras(back.map(target => target.camera), editedSheet(back[0].camera.device));
      open = open.filter(target => !back.includes(target));
      if (!open.length) { renderLans(); renderCameras(); remember(); return; }
    }
    if (!open.length) return;
    const rows = [...new Set(open.map(target => target.camera))], before = cameraDraftSnapshot(rows);
    let reread = false;
    for (const { camera, line } of open) if (cameras.includes(camera) && cancelLine(camera, line)) reread = true;
    recordCameraDrafts(before, rows.filter(camera => cameras.includes(camera)));
    routeTreeMemo = null;
    renderCameras();
    remember();
    if (reread && moduleBridge && !moduleBridge.preview) void refreshLive();
  }
  // A camera's lines are worked out again after each one, since cancelling a move changes the others.
  function cancelCamera(camera) {
    const lines = pendingLines(camera).filter(line => line.cancellable !== false);
    if (lines.some(line => line.id === 'delete' || line.id === 'new')) { cancelPending(lines.filter(line => line.id === 'delete' || line.id === 'new').map(line => ({ camera, line: line.id }))); return; }
    const rows = [camera], before = cameraDraftSnapshot(rows);
    let reread = false;
    if (camera.routeDraft) { setRouteDraft(camera, actualRoute(camera)); }
    for (const line of settingLines(camera)) if (cancelLine(camera, line.id)) reread = true;
    camera.pending = !!camera.isNew || camera.dirty.size > 0;
    camera.result = camera.pending ? 'Pending' : 'In sync';
    routeErrors.delete(camera.id);
    queuedSends.delete(camera);
    stopWaiting(camera);
    recordCameraDrafts(before, rows);
    routeTreeMemo = null;
    renderCameras();
    remember();
    if (reread && moduleBridge && !moduleBridge.preview) void refreshLive();
  }
  function cancelRemiDrafts(id, itemId) {
    const state = remiPanels.get(id);
    if (!state || state.busy) return;
    if (itemId) state.drafts.delete(itemId);
    else state.drafts.clear();
    renderCameras();
    remember();
  }
  function cancelAllPending() {
    for (const { camera } of pendingRows()) if (!camera.jobs && !camera.deleting) cancelCamera(camera);
    for (const { id } of remiDraftGroups()) cancelRemiDrafts(id);
    for (const { id } of lanDraftGroups()) cancelLanDrafts(id);
    for (const kind of extraPendingKinds) kind.cancelAll();
  }
  async function sendAllPending() {
    // An address coming off one device goes before the rest, so a device given that address isn't refused because the
    // other one still answers on it, as when a box takes another's place (ui-device-swap.js).
    for (const group of lanDraftGroups()) {
      const removals = group.rows.filter(row => row.operation === 'Delete' && !row.jobs);
      if (removals.length && !lanGroupBlocked(group)) await sendItems(removals, 'lan');
    }
    for (const group of lanDraftGroups()) if (!lanGroupBlocked(group)) await sendLanGroup(group);
    for (const kind of extraPendingKinds) await kind.sendAll();
    await sendPending(pendingRows().map(item => item.camera));
    for (const group of remiDraftGroups()) if (!remiGroupBlocked(group)) await remiSend(group.id, group.items);
    // A new camera starts with no controller, so some usually have none: Send all sends the rest and names them.
    const none = assignmentRows().filter(camera => unassigned(camera) && !cameraWaits(camera));
    if (none.length) toast((none.length === 1 ? 'Camera ' + none[0].number + ' has' : cameraNumbersLabel(none) + ' have') + ' no controller, so ' + (none.length === 1 ? 'it was' : 'they were') + ' not sent');
  }
  // Refresh all asks before it drops anything (Dec 12, 2026). It went straight ahead until then, and the only word
  // of what it had dropped was in a message that the next message replaced.
  function unsentForRefresh() {
    const { rows, groups, networks, extras } = pendingSendCounts(), own = rows.filter(row => !row.camera.leftBehind);
    const changes = own.reduce((count, row) => count + row.lines.length, 0) + groups.reduce((count, group) => count + group.items.length, 0) + networks.reduce((count, group) => count + group.rows.length, 0) + extras.reduce((count, item) => count + item.kind.count(item.group), 0);
    return { changes, fresh: own.map(row => row.camera).filter(camera => camera.isNew && !camera.elementKey && !camera.createState) };
  }
  function requestRefreshAll() {
    const { changes, fresh } = unsentForRefresh();
    if (!changes) { void refreshLive(); return; }
    const one = changes === 1, lines = [
      (one ? 'The change' : 'The ' + changes + ' changes') + ' waiting under Not sent ' + (one ? 'is' : 'are') + ' dropped. Send ' + (one ? 'it' : 'them') + ' first to keep ' + (one ? 'it' : 'them') + '.',
      fresh.length === 1 ? 'Camera ' + esc(fresh[0].number) + ' was never sent: it keeps what you typed and loses its Device.' : fresh.length ? fresh.length + ' cameras were never sent: they keep what you typed and lose their Device.' : '',
    ].filter(Boolean);
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review" aria-label="Refresh all"><div class="hc-modal-head"><div><h3>Refresh all and drop ' + (one ? '1 change that isn’t' : changes + ' changes that aren’t') + ' sent?</h3><p>Refresh all reads every controller again and starts from what they say.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-refresh-all">Refresh and drop ' + (one ? 'it' : 'them') + '</button></div></section>';
    openPageDialog();
    icons();
  }
  root.addEventListener('click', event => {
    if (!event.target.closest?.('button[data-action="confirm-refresh-all"]')) return;
    closePageDialog();
    void refreshLive();
  });
  // Refresh all starts again from what the controllers say, so nothing is left waiting to be sent.
  function clearPendingSends() {
    const cleared = pendingRows().filter(row => !row.camera.leftBehind).reduce((count, row) => count + row.lines.length, 0) + pendingLans().length + [...remiPanels.values()].reduce((count, state) => count + state.drafts.size, 0);
    queuedSends.clear();
    routeErrors.clear();
    routeQueue = Promise.resolve();
    for (const kind of extraPendingKinds) kind.clear();
    for (const camera of [...cameras]) {
      camera.jobs = 0;
      camera.deleting = false;
      if (unassigned(camera)) continue;
      // A create with an unknown outcome: the read shows whether it happened.
      if (camera.createState) { cameras = cameras.filter(row => row !== camera); continue; }
      // A camera already out of the workspace stays out. Its controller still has it, and a read can't change that.
      if (camera.leftBehind) continue;
      delete camera.routeDraft;
      delete camera.removeStaged;
      // A camera that never reached a controller keeps what was typed, and goes back to having no Source.
      if (camera.isNew && !camera.elementKey) { camera.device = ''; continue; }
      for (const [field, value] of Object.entries(camera.sentValues ?? {})) {
        if (value === null) delete camera[field];
        else camera[field] = value;
      }
      delete camera.sentValues;
      delete camera.waitingFields;
      camera.dirty.clear();
      camera.pending = false;
      camera.result = 'In sync';
    }
    lans = lans.filter(lan => lan.elementKey || !lan.pending);
    for (const lan of lans) {
      lan.jobs = 0;
      if (!lan.pending && !lan.dirty.size) continue;
      lan.dirty.clear();
      lan.pending = false;
      lan.planned = lan.current;
      lan.operation = 'Keep';
      lan.result = 'In sync';
    }
    for (const state of remiPanels.values()) { state.drafts.clear(); state.picks.clear(); }
    routeTreeMemo = null;
    void loadRemiJobs();
    return cleared;
  }

  const virtualHosts = { [allCamerasSheet]: 'assignment', [cameraSetupSheet]: 'setup' };
  function drawVirtualSheet(sheetId) {
    const setup = sheetId === cameraSetupSheet, host = $(virtualHosts[sheetId] + '-sheet'), left = host.querySelector('.hc-scroll')?.scrollLeft || 0, rows = sheetCameras(sheetId);
    const tools = host.closest('.hc-panel').querySelector('[data-strip="view"]');
    if (!tools.querySelector('[data-camera-selection]')) tools.insertAdjacentHTML('afterbegin', cameraSelectionStrip(sheetId));
    if (!tools.parentElement.querySelector(':scope > [data-strip="size"]')) tools.insertAdjacentHTML('beforebegin', sheetSizeGroup(sheetId));
    // The sheet's table stays and only its rows and headings are drawn again, so the keyboard Hubble's sheet has (the
    // active cell, a switch whose arrows it holds) is never taken away by the redraw.
    const kept = host.querySelector(':scope > .hc-sheet > .hc-scroll > table[data-camera-device="' + sheetId + '"]');
    if (kept) kept.innerHTML = cameraGrid(rows, sheetId);
    else host.innerHTML = '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" role="grid" data-hubble-sheet data-camera-device="' + sheetId + '" aria-label="' + (setup ? 'Cameras' : 'REMI matrix') + '">' + cameraGrid(rows, sheetId) + '</table></div></div>';
    const scroll = host.querySelector('.hc-scroll');
    if (scroll && scroll.scrollLeft !== left) scroll.scrollLeft = left;
    if (!setup) return;
    // A copy with no source here can't be edited, and it says which controller it came from.
    for (const row of rows.filter(importedCamera)) {
      const selector = 'td[data-camera="' + CSS.escape(row.id) + '"]';
      for (const field of host.querySelectorAll(selector + ' [data-field]:not([data-field="controlEnabled"])')) field.toggleAttribute('data-cv-off', true);
      const model = host.querySelector(selector + '[data-column="model"]');
      if (model) model.textContent = remiModelName(row);
    }
  }
  const renderControllerSheets = renderCameras;
  renderCameras = function() {
    routeTreeMemo = null;
    // A read may have found the controllers already match what was waiting to be sent.
    for (const camera of cameras) if (!camera.jobs) settleRouteDraft(camera);
    const current = virtualSheet(tab);
    // A sheet only counts as being on the page while its tab has one drawn.
    for (const [sheet, name] of Object.entries(virtualHosts)) {
      if (sheet === current) continue;
      $(name + '-sheet').innerHTML = '';
      delete $(name + '-group').dataset.controller;
    }
    if (!current) { renderControllerSheets(); return; }
    $(virtualHosts[current] + '-group').dataset.controller = current;
    const focus = cameraSheetFocus();
    // Configuration's Devices part shows each controller's own sheet while its View is By controller
    // (ui-configuration.js), under the one sheet of all the cameras.
    if (current === cameraSetupSheet && remiByController) renderControllerSheets();
    else $('controllers').innerHTML = '';
    drawVirtualSheet(current);
    syncSummary();
    icons();
    refreshCameraSheets(focus);
  };
  function paintRemiView() { for (const control of remiViewControls) control.refresh(); }
  const showTab = setTab;
  setTab = function(next, save = true) {
    // Configuration's tab shows all the cameras over the devices. View on the Devices line chooses how the devices are
    // shown under them, and stays as it was when the tab is opened again (ui-configuration.js).
    const crossing = virtualSheet(tab) !== virtualSheet(next);
    showTab(next, false);
    if (next === 'cameras') setAttr(root.querySelector('#hc-tab-cameras'), 'aria-selected', 'true');
    paintRemiView();
    if (crossing) renderCameras();
    placePendingSends();
    paintPendingSends();
    if (save) remember();
  };
  const saveRemiView = () => ({ panelOpen: pendingSendsOpen, byController: remiByController, parts: { ...configurationParts }, ...(devicesPartHeight === null ? {} : { devicesHeight: devicesPartHeight }), unassigned: cameras.filter(unassigned).map(plainRow), devices: { ...deviceSheet },
    ignored: [...ignoredControllers].filter(serial => !devices.some(d => d.serial === serial)).slice(0, 256), notOurs: [...notOursControllers].filter(serial => !devices.some(d => d.serial === serial)).slice(0, 256), cleared: saveClearedFromWorkspace() });
  function restoreRemiView(data) {
    const view = data.remiView, saved = Array.isArray(view?.unassigned) ? view.unassigned.filter(row => typeof row?.id === 'string' && row.device === '') : [];
    pendingSendsOpen = view?.panelOpen === true;
    remiByController = view?.byController === true;
    for (const part of Object.keys(configurationParts)) configurationParts[part] = view?.parts?.[part] !== false;
    devicesPartHeight = typeof view?.devicesHeight === 'number' && Number.isFinite(view.devicesHeight) && view.devicesHeight > 0 ? Math.round(view.devicesHeight) : null;
    ignoredControllers.clear();
    for (const serial of Array.isArray(view?.ignored) ? view.ignored : []) if (typeof serial === 'string' && serial && serial.length <= 160) ignoredControllers.add(serial);
    notOursControllers.clear();
    for (const serial of Array.isArray(view?.notOurs) ? view.notOurs : []) if (typeof serial === 'string' && serial && serial.length <= 160) notOursControllers.add(serial);
    restoreClearedFromWorkspace(view?.cleared);
    const sheet = view?.devices ?? {};
    const laneIds = { device: deviceLaneColumns.device.map(([id]) => id), state: deviceLaneColumns.state.map(([id]) => id), lan: Array.from({ length: lanColumnLimit }, (_, index) => lanField(index)), wan: [...deviceGroups.wan.closed, ...deviceGroups.wan.open].map(([id]) => id) };
    const plainObject = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    delete deviceSheet.lanOpen;
    Object.assign(deviceSheet, { wanOpen: sheet.wanOpen === true, deviceOpen: sheet.deviceOpen !== false, stateOpen: sheet.stateOpen !== false,
      hidden: [...new Set((Array.isArray(sheet.hidden) ? sheet.hidden : []).filter(id => Object.values(laneIds).some(ids => ids.includes(id)) && !deviceFrozenColumns.includes(id)))],
      // A width or a kept column this version doesn't know is dropped.
      widths: Object.fromEntries(Object.entries(plainObject(sheet.widths)).filter(([id, width]) => Object.values(laneIds).some(ids => ids.includes(id)) && typeof width === 'number' && width >= 36 && width <= 640)),
      kept: Object.fromEntries(Object.entries(plainObject(sheet.kept)).filter(([lane, ids]) => lane !== 'lan' && laneIds[lane] && Array.isArray(ids)).map(([lane, ids]) => [lane, [...new Set(ids.filter(id => laneIds[lane].includes(id)))]])),
      sort: deviceSortable.has(sheet.sort?.field) && ['asc', 'desc'].includes(sheet.sort.direction) ? { field: sheet.sort.field, direction: sheet.sort.direction } : null });
    // A sheet's zoom is Hubble's, kept on this Mac (ui-sheet-zoom.js). The zoom an earlier version kept here
    // (sheet.zoom, sheet.cameraZoom) is held until Hubble has kept it for its sheet: the value is then taken out, and
    // the place is saved without it (seedSheetZooms).
    delete deviceSheet.zoom; delete deviceSheet.cameraZoom;
    if (typeof sheet.zoom === 'number' && Number.isFinite(sheet.zoom)) deviceSheet.zoom = sheet.zoom;
    const zooms = sheet.cameraZoom && typeof sheet.cameraZoom === 'object' && !Array.isArray(sheet.cameraZoom) ? Object.entries(sheet.cameraZoom).filter(([id, ratio]) => id.length <= 160 && typeof ratio === 'number' && Number.isFinite(ratio)).slice(0, 160) : [];
    if (zooms.length) deviceSheet.cameraZoom = Object.fromEntries(zooms);
    // Saved before Camera Configuration was one list, this tab meant that page and not the view under REMI Matrix.
    if (data.tab === 'cameras' && view?.byController === undefined) data.tab = 'setup';
    // By controller was a view of the REMI Matrix tab, then a page of its own, and is a view of Configuration's devices
    // now. A place saved on either opens Configuration with it (setTab, ui-configuration.js).
    if (data.tab === 'assignment' && remiByController) data.tab = 'cameras';
    else if (data.tab !== 'cameras' && data.tab !== 'setup') remiByController = false;
    cameras = [...cameras.filter(camera => !unassigned(camera)), ...saved.map(restoredRow)];
  }
  const syncBeforeAssignment = syncSummary;
  syncSummary = function() {
    syncBeforeAssignment();
    const rows = assignmentRows(), matrix = matrixRows();
    setTabCount(root.querySelector('#hc-tab-assignment'), matrix.length);
    setTabCount(root.querySelector('#hc-tab-cameras'), rows.length);
    for (const name of Object.values(virtualHosts)) {
      const group = $(name + '-group');
      if (group.querySelector('table[data-camera-device]')) syncCameraDeleteButton(group);
    }
    if (['devices', 'setup', 'cameras', 'assignment', 'panel'].includes(tab)) schedulePendingSends();
  };
  const sendCameraItems = sendItems;
  sendItems = async function(items, kind, deleting = false, fields = null, waited = false, tellCaller = null) {
    if (kind === 'camera') items = items.filter(item => !unassigned(item));
    if (!items.length) return;
    await sendCameraItems(items, kind, deleting, fields, waited, tellCaller);
    if (kind !== 'camera' || deleting) return;
    for (const item of items) pruneSentValues(item);
    // A new camera can't be REMI'd until it exists on its controller.
    if (ui.sendMode !== 'Auto send') return;
    const ready = items.filter(item => item.elementKey && !item.jobs && !queuedSends.has(item) && routeHasChanges(item) && !waitsForSend(item));
    if (ready.length) void sendRoutes(ready);
  };
  const mergeControllerSnapshot = mergeSnapshot;
  mergeSnapshot = function(snapshot) {
    const id = snapshot.device.id, before = cameras.filter(row => row.device === id && row.elementKey), flags = cameraControlFlags();
    mergeControllerSnapshot(snapshot);
    routeTreeMemo = null;
    // A camera deleted and added back under a new identity is still that camera, matched by its number
    // on that controller, so it keeps its tick and its chosen master.
    const carried = [];
    for (const old of before) {
      if (cameras.includes(old)) continue;
      const replacement = cameras.find(row => row.device === id && row.elementKey && row.number === old.number && !before.includes(row));
      if (!replacement) continue;
      if (old.remiMaster !== undefined && replacement.remiMaster === undefined) replacement.remiMaster = old.remiMaster;
      if (flags[old.id] === true && flags[replacement.id] !== true) carried.push({ kind: 'camera', controllerId: id, cameraId: replacement.id, enabled: true });
    }
    // The tick is saved against the camera's row, so the row is saved first.
    if (carried.length) queueMicrotask(() => { remember(); submitCameraControl(carried); });
  };
  // A LAN address can be set on two controllers by mistake and a base address can't, so a controller
  // saved on a LAN address is read over its base as soon as the page opens.
  function preferBaseAddresses() {
    if (!moduleBridge || moduleBridge.preview) return;
    void loadRemiJobs();
    for (const d of devices) if (d.base && (d.address || d.base) !== d.base) autoReads.add(d.id);
    if (autoReads.size) scheduleAutoRead(1200);
  }
  // MQTT reports a camera added, deleted or renumbered on a controller, so read that controller again
  // and the lists catch up with no Refresh all. Unlike Refresh all, this leaves pending changes alone.
  const seenCameraChanges = new Map(), autoReads = new Set();
  let autoReadTimer = null;
  function noticeCameraChanges(changes) {
    if (!moduleBridge || moduleBridge.preview || !changes) return;
    for (const [id, count] of Object.entries(changes)) {
      if ((seenCameraChanges.get(id) ?? 0) !== count && device(id)) autoReads.add(id);
      seenCameraChanges.set(id, count);
    }
    if (autoReads.size) scheduleAutoRead(200);
  }
  // Each managed controller also keeps a settings socket open and reports every change to its
  // configuration, whoever made it, so any setting catches up the same way, not just the camera list.
  let configChangesEpoch = null;
  const seenConfigChanges = new Map();
  function noticeConfigChanges(changes) {
    if (!moduleBridge || moduleBridge.preview || !changes?.counts) return;
    // A restarted worker counts from zero again.
    if (changes.epoch !== configChangesEpoch) { configChangesEpoch = changes.epoch; seenConfigChanges.clear(); }
    for (const [id, count] of Object.entries(changes.counts)) {
      if (seenConfigChanges.get(id) !== count && device(id)) autoReads.add(id);
      seenConfigChanges.set(id, count);
    }
    // The worker has already waited for a burst of changes to finish.
    if (autoReads.size) scheduleAutoRead(30);
  }
  function scheduleAutoRead(wait) { autoReadTimer ??= setTimeout(runAutoRead, wait); }
  // Every change this page asks a controller for is counted as it starts and as it ends. A read that was out
  // while one started or ended may hold what the controller had before it, even when that change has finished
  // by the time the read comes back, so it is read again and never shown.
  let controllerWork = 0;
  if (moduleBridge) for (const name of ['send', 'remiSend', 'remiRoute', 'cameraEnabled', 'cameraRefresh']) {
    const ask = moduleBridge[name].bind(moduleBridge);
    moduleBridge[name] = (...values) => {
      controllerWork++;
      const settled = () => { controllerWork++; };
      let reply;
      try { reply = ask(...values); } catch (error) { settled(); throw error; }
      Promise.resolve(reply).then(settled, settled);
      return reply;
    };
  }
  // A send reports its own results, and a read partway through one would show half a change.
  const autoReadWaits = () => sendsRunning || cameras.some(camera => camera.jobs > 0 || camera.deleting) || [...remiPanels.values()].some(state => state.busy);
  // Changes going out to the controllers from every open copy of the page, this one included, as the worker counts
  // them. Another copy's send changes the controllers as much as this copy's own does.
  let controllersChanging = 0;
  const applyLiveStateBeforeReads = applyLiveState;
  applyLiveState = function(values) {
    if (values && 'controllersChanging' in values) controllersChanging = Number(values.controllersChanging) || 0;
    return applyLiveStateBeforeReads(values);
  };
  const readWaits = () => autoReadWaits() || controllersChanging > 0;
  async function runAutoRead() {
    autoReadTimer = null;
    if (!autoReads.size) return;
    if (readWaits()) { scheduleAutoRead(500); return; }
    const ids = [...autoReads], workBefore = controllerWork;
    autoReads.clear();
    try {
      const reply = await moduleBridge.refresh(ids, true);
      // A send that began during the read may already have changed what it read. The send's own change reads again after it.
      if (readWaits()) { for (const id of ids) autoReads.add(id); scheduleAutoRead(500); return; }
      // So may one that began and finished while the read was out.
      if (controllerWork !== workBefore) { for (const id of ids) autoReads.add(id); scheduleAutoRead(30); return; }
      // Another copy of the page is reading the rest (reply.shared), and this copy follows the plan that copy saves.
      if (!reply.snapshots?.length) return;
      for (const snapshot of reply.snapshots) mergeSnapshot(snapshot);
      renderLans();
      renderCameras();
      remember();
    } catch { /* The next change or Refresh all reads it again. */ }
  }
  // Delete marks the camera for Pending sends. A copy comes off by clearing its circle on the camera
  // it was made from, and one whose source isn't here still asks first, as it always has.
  const reviewDeletion = reviewCameraDeletion;
  reviewCameraDeletion = function(camera) {
    if (!camera || camera.deleting) return;
    if (!importedCamera(camera)) { stageRemoval([camera], !camera.removeStaged); return; }
    const source = sourceRowOf(camera);
    if (!source || assignmentDisplay(source, 'remi:' + camera.device).locked && wantedMaster(source) !== camera.device) { reviewDeletion(camera); return; }
    if (source.removeStaged) { stageRemoval([source], false); return; }
    const on = camera.device in wantedRoute(source).links, edit = wantedMaster(source) === camera.device
      ? { rowId: source.id, columnId: 'remiMaster', value: on ? 'None' : camera.device }
      : { rowId: source.id, columnId: 'remi:' + camera.device, value: on ? 'FALSE' : 'TRUE' };
    editCameraRoutes([edit], new Map([[source.id, source]]), true);
  };
  const deleteCameraRow = deleteReviewedCamera;
  deleteReviewedCamera = async function(camera) {
    const { links, keys } = camera && !importedCamera(camera) ? actualRoute(camera) : { links: {}, keys: {} };
    if (Object.keys(links).length) {
      const result = (await requestRoutes([{ id: camera.id, camera: camera.device, key: camera.elementKey, tree: {}, expected: links, copies: keys }])).results?.[0];
      if (!result?.verified) {
        camera.result = 'Error';
        paintItem(camera);
        failureToast('Camera ' + camera.number + ' was not deleted: ' + (result?.error || 'its REMI copies could not be removed'));
        return;
      }
    }
    deleteCameraRow(camera);
  };
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset, row = id => cameras.find(camera => camera.id === id);
    if (extraPendingKinds.some(kind => kind.click?.(button))) return;
    // Hubble's panel has already opened or closed on this press; the page follows it.
    if (data.action === 'toggle-pending-sends') setPendingSendsOpen(!!pendingPanel?.isOpen());
    else if (data.action === 'open-controller-page') void openDevicePage(data.address);
    else if (data.action === 'stage-remove' && row(data.removeRow)) reviewCameraDeletion(row(data.removeRow));
    else if (data.action === 'send-all-pending' || data.action === 'send-all-pending-quick') void sendAllPending();
    else if (data.pendingJobRetry) void settleRemiJob(data.pendingJobRetry, 'retry');
    else if (data.pendingJobDismiss) void settleRemiJob(data.pendingJobDismiss, 'dismiss');
    else if (data.pendingLanSend) { const group = lanDraftGroups().find(item => item.id === data.pendingLanSend); if (group) void sendLanGroup(group); }
    else if (data.pendingLanCancel) cancelLanDrafts(data.pendingLanCancel);
    else if (data.pendingLanItem) cancelLanDrafts(data.pendingLanDevice, data.pendingLanItem);
    else if (data.pendingRemiSend) { const group = remiDraftGroups().find(item => item.id === data.pendingRemiSend); if (group) void remiSend(group.id, group.items); }
    else if (data.pendingRemiCancel) cancelRemiDrafts(data.pendingRemiCancel);
    else if (data.pendingRemiItem) cancelRemiDrafts(data.pendingRemiDevice, data.pendingRemiItem);
    else if (data.action === 'cancel-all-pending') cancelAllPending();
    else if (data.pendingSend && row(data.pendingSend)) void sendPending([row(data.pendingSend)]);
    else if (data.pendingCancel && row(data.pendingCancel)) cancelCamera(row(data.pendingCancel));
    else if (data.pendingCancelLine && row(data.pendingCameraId)) cancelPending([{ camera: row(data.pendingCameraId), line: data.pendingCancelLine }]);
  });
