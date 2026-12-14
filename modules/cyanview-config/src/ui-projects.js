  // ----- Projects (0.5.0) -----
  // A project is one whole Cyanview setup: Devices, Camera Configuration, the REMI Matrix, Defaults and the Master
  // RCP. The open project is the plan this page has always saved, so every edit goes into it as it is made. The worker
  // keeps the others (projects.ts). The picker in the header switches between them on every tab, and the Projects tab
  // lists them: Open, rename by typing, Duplicate, Clear, Delete and New project.
  //
  // Opening a project sends nothing. Each controller of the opened project is marked, and the first read of a marked
  // controller compares it with the project instead of taking it as the truth: what the project wants and the
  // controller doesn't hold becomes a pending change, and a camera the project doesn't know is listed under Not set up
  // by Hubble. Declared with var because the header is painted by files set up before this one.
  var projectList = { current: '', load: 0, projects: [] };
  let projectBusy = false, projectUndo = null, projectsPanel = null, projectReloading = false, projectReloadAgain = false;
  const projectsAvailable = !!moduleBridge && typeof moduleBridge.projects === 'function';
  const openProject = () => projectList.projects.find(project => project.current) ?? null;
  const projectById = id => projectList.projects.find(project => project.id === id) ?? null;
  const projectCounts = project => project.devices + (project.devices === 1 ? ' device' : ' devices') + ' · ' + project.cameras + (project.cameras === 1 ? ' camera' : ' cameras');
  // What the list says of the open project is read off the page, so it follows every edit without asking the worker.
  function countOpenProject() {
    const open = openProject();
    if (!open) return;
    open.devices = devices.length + blankDeviceList().length;
    open.cameras = cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.leftBehind).length;
    open.master = masterName();
  }
  const projectControl = document.createElement('div');
  projectControl.className = 'hc-send-control hc-project-control';
  projectControl.setAttribute('data-hubble-group', '');
  projectControl.innerHTML = '<span data-hubble-label>Project</span><select data-hubble-field data-hubble-key="project" data-role="project" aria-label="Project"></select>';
  projectControl.hidden = true;
  root.querySelector('.hc-module-title').after(projectControl);
  const projectSelect = projectControl.querySelector('select');
  let projectOptions = '';
  function paintProjects() {
    const usable = projectsAvailable && !moduleBridge.preview && projectList.projects.length > 0;
    if (projectControl.hidden === usable) projectControl.hidden = !usable;
    const title = root.querySelector('.hc-module-title');
    if (title.nextElementSibling !== projectControl) title.after(projectControl);
    const tab = root.querySelector('.hc-tabs [data-tab="projects"]');
    if (tab) { if (tab.hidden !== !usable) tab.hidden = !usable; setTabCount(tab, projectList.projects.length); }
    if (!usable) return;
    countOpenProject();
    const open = openProject();
    const markup = '<optgroup label="Projects">' + projectList.projects.map(project => '<option value="' + esc(project.id) + '" data-note="' + esc(projectCounts(project)) + '">' + esc(project.name) + '</option>').join('') + '</optgroup>' +
      '<optgroup label="" data-separator><option value="__new">New project…</option>' + (open ? '<option value="__duplicate">Duplicate ' + esc(open.name) + '</option>' : '') + '<option value="__manage">Manage projects</option></optgroup>';
    if (markup !== projectOptions) { projectSelect.innerHTML = markup; projectOptions = markup; }
    if (projectSelect.value !== projectList.current) projectSelect.value = projectList.current;
    if (projectSelect.disabled !== projectBusy) projectSelect.disabled = projectBusy;
    renderProjects();
  }
  function showProjects() { root.querySelector('.hc-tabs [data-tab="projects"]')?.click(); }
  function takeProjectList(value) {
    if (!value || !Array.isArray(value.projects)) return;
    projectList = { current: String(value.current ?? ''), load: Number(value.load) || 0, projects: value.projects.filter(project => project && typeof project.id === 'string') };
    paintProjects();
  }
  // One change to the list. What is being typed is committed first, and saves already queued are written before the
  // worker stores the open project, so it is kept as the page has it.
  async function runProject(request, done) {
    if (!projectsAvailable || projectBusy) return;
    projectBusy = true;
    paintProjects();
    try {
      if (document.activeElement && root.contains(document.activeElement) && !document.activeElement.closest('#hc-projects,.hc-modal')) document.activeElement.blur();
      const reply = await moduleBridge.projects(request);
      takeProjectList(reply);
      if (reply.undo) projectUndo = { token: reply.undo, label: request.op === 'clear' ? 'Undo clear' : 'Undo delete' };
      else if (request.op === 'undo') projectUndo = null;
      if (reply.placed || reply.load !== moduleBridge.projectLoad) await reloadOpenProject();
      done?.(reply);
    } catch (error) {
      failureToast(error?.message || 'That could not be done');
      try { takeProjectList(await moduleBridge.projects({ op: 'list' })); } catch { /* The next state from the worker brings the list. */ }
    } finally {
      projectBusy = false;
      paintProjects();
    }
  }
  // The plan the worker holds now is another project's, or this one's put back whole. The page reads it and draws it
  // where it is: the tab stays, and everything that belonged to the project before goes.
  async function reloadOpenProject() {
    if (projectReloading) { projectReloadAgain = true; return; }
    projectReloading = true;
    try {
      do {
        projectReloadAgain = false;
        const place = splitUiState(uiStateSnapshot()).view;
        const plan = await moduleBridge.read();
        try { applyCameraControlState(await moduleBridge.controlState()); } catch { /* The next state brings it. */ }
        if (!projectBusy) try { takeProjectList(await moduleBridge.projects({ op: 'list' })); } catch { /* The worker's next state brings it. */ }
        closePageDialog();
        cameraHistories.clear();
        routeErrors.clear();
        queuedSends.clear();
        movesInFlight.clear();
        removedDevices.splice(0);
        selectedResults.clear();
        for (const state of remiPanels.values()) { state.drafts = new Map(); state.overrides = {}; }
        seenConfigChanges.clear();
        seenCameraChanges.clear();
        autoReads.clear();
        routeTreeMemo = null;
        if (plan) {
          restoreSavedLists(plan);
          devices.splice(0, devices.length, ...plan.devices);
          cameras = (plan.cameras || []).map(row => withoutFormerLensDefaults(restoredRow(row)));
          lans = withoutDuplicateRows((plan.lans || []).map(restoredRow));
          deviceOrder = devices.map(item => item.id);
          openControllers.clear();
          if (devices[0]) openControllers.add(devices[0].id);
          syncConnections();
          syncFilter();
          renderLans();
          renderCameras();
          const saved = withPageView(plan.uiState, { ...place, openControllers: [...openControllers], deviceFilter: 'all' });
          if (saved) restore(saved);
        }
        rememberedPlace = JSON.stringify(splitUiState(uiStateSnapshot())?.view ?? null);
        persistence = 'saved';
        syncSummary();
        renderResults();
        readOpenedControllers();
      } while (projectReloadAgain);
    } catch (error) {
      failureToast(error?.message || 'The project could not be loaded');
    } finally {
      projectReloading = false;
    }
  }
  // Controllers of a project that was just opened are read once, to compare them with it.
  function readOpenedControllers() {
    if (!moduleBridge || moduleBridge.preview) return;
    let any = false;
    for (const d of devices) if (d.projectOpened) { autoReads.add(d.id); any = true; }
    if (any) scheduleAutoRead(150);
  }
  // The header and the Projects tab follow the devices and cameras as they change.
  const syncSummaryBeforeProjects = syncSummary;
  syncSummary = function() { syncSummaryBeforeProjects(); if (projectList.projects.length) paintProjects(); };
  const preferBaseAddressesBeforeProjects = preferBaseAddresses;
  preferBaseAddresses = function() { preferBaseAddressesBeforeProjects(); readOpenedControllers(); };

  // ----- The first read of a controller after its project was opened -----
  const projectCameraFields = ['number', 'name', 'model', 'ip', 'login', 'password', 'lens', 'lensPort'];
  const projectLensFields = ['irisMotor', 'zoomMotor', 'focusMotor', 'irisMin', 'irisMax', 'irisTorque', 'zoomTorque', 'focusTorque', 'irisDirection', 'zoomDirection', 'focusDirection'];
  const sameText = (a, b) => String(a ?? '') === String(b ?? '');
  // A camera the project has that its controller no longer holds is one to add again, with everything it had. It is a
  // new row: the worker keeps a saved row's place on its controller whatever a page says, and this one has none now.
  function cameraToAddAgain(camera) {
    const { id, elementKey, newElementKey, createState, needsInitialization, remi, remiPeer, sentValues, jobs, deleting, dirty: was, ...settings } = camera;
    const row = { ...settings, id: 'new-camera-' + crypto.randomUUID(), isNew: true, pending: true, online: null, revision: 0, jobs: 0, deleting: false };
    const dirty = new Set(['number', 'name', 'model', 'ip']);
    if (row.lens && row.lens !== 'None') { dirty.add('lens'); if (row.lensPort && row.lensPort !== 'None') dirty.add('lensPort'); }
    for (const field of projectLensFields) if (row[field] !== undefined && row[field] !== '' && lensFieldUsed(row, field)) dirty.add(field);
    row.dirty = dirty;
    row.result = row.model === 'Choose model…' ? 'Incomplete' : 'Pending';
    return row;
  }
  let projectDifferences = 0, projectDifferenceTimer = null;
  function reconcileOpenedController(d, snapshot) {
    delete d.projectOpened;
    const there = new Map((snapshot.cameras || []).map(row => [row.elementKey, row]));
    const working = camera => !importedCamera(camera) && !unassigned(camera) && !camera.foreign && !camera.leftBehind && !camera.removeStaged;
    // Where the project wants each camera to go, read before anything of the controller's is drawn in.
    routeTreeMemo = null;
    const wanted = new Map(cameras.filter(working).map(camera => [camera, { route: wantedRoute(camera), master: camera.remiMaster, drafted: JSON.stringify(camera.routeDraft ?? null) }]));
    let found = 0;
    const ticks = [];
    for (const camera of cameras.filter(row => row.device === d.id)) {
      if (!camera.elementKey || camera.jobs || camera.deleting) continue;
      const remote = there.get(camera.elementKey);
      if (importedCamera(camera)) {
        // A copy that is gone, or whose place holds something else, goes. The camera it was made from asks for it again below.
        const peer = row => String(row?.remi?.peer ?? row?.remiPeer ?? '').toLowerCase();
        if (!remote || !importedCamera(remote) || peer(remote) !== peer(camera)) cameras = cameras.filter(row => row !== camera);
        continue;
      }
      if (camera.foreign || camera.leftBehind) continue;
      if (!remote || importedCamera(remote)) {
        if (camera.removeStaged) { cameras = cameras.filter(row => row !== camera); continue; }
        const again = cameraToAddAgain(camera), was = wanted.get(camera);
        cameras[cameras.indexOf(camera)] = again;
        if (was) { wanted.delete(camera); wanted.set(again, was); }
        // Its Camera Control tick is saved against the row, so it is given to the new one once that is saved.
        if (cameraControlDevice(d) && cameraControlEnabled(camera)) ticks.push({ kind: 'camera', controllerId: d.id, cameraId: again.id, enabled: true });
        found++;
        continue;
      }
      if (camera.removeStaged) continue;
      let differs = false;
      for (const field of projectCameraFields) {
        if (camera.dirty.has(field) || field === 'ip' && camera.model === 'Alpha-USB' || field === 'lensPort' && (!camera.lens || camera.lens === 'None')) continue;
        if (!sameText(camera[field], remote[field])) { camera.dirty.add(field); differs = true; }
      }
      if (sameText(camera.lens, remote.lens)) for (const field of projectLensFields) {
        if (camera.dirty.has(field) || camera[field] === undefined || camera[field] === '' || !lensFieldUsed(camera, field)) continue;
        if (!sameText(camera[field], remote[field])) { camera.dirty.add(field); differs = true; }
      }
      if (differs) { camera.pending = true; camera.result = 'Pending'; found++; }
    }
    // LAN addresses: one the project has and the controller doesn't is added again, and one that differs is a change.
    const addresses = new Map((snapshot.lans || []).map(row => [row.elementKey, row]));
    const restage = [];
    for (const row of lans.filter(item => item.device === d.id && item.type === 'LAN' && !item.readOnly && !item.blank && item.elementKey && !item.jobs)) {
      const remote = addresses.get(row.elementKey), plannedNow = String(row.planned ?? '');
      if (row.operation === 'Delete' || lanRemoving(row)) { if (!remote) lans = lans.filter(item => item !== row); continue; }
      if (!plannedNow) continue;
      if (remote && remote.type === 'LAN') { if (!row.dirty.has('planned') && plannedNow !== String(remote.current ?? '')) restage.push({ row, planned: plannedNow }); continue; }
      // The controller has this address under another entry: that entry is the row from now on.
      if ((snapshot.lans || []).some(other => other.type === 'LAN' && plainAddress(other.current) === plainAddress(plannedNow))) { lans = lans.filter(item => item !== row); continue; }
      lans[lans.indexOf(row)] = { id: 'new-lan-' + crypto.randomUUID(), device: d.id, type: 'LAN', iface: row.iface || 'LAN1', current: '', planned: plannedNow, operation: 'Add', pending: true, result: 'Pending', dhcp: false, gateway: '', dns1: '', dns2: '', dirty: new Set(['planned']), revision: 0, jobs: 0 };
      found++;
    }
    for (const { row } of restage) row.dirty.add('planned');
    mergeBeforeProjects(snapshot);
    for (const { row, planned } of restage) if (lans.includes(row)) {
      Object.assign(row, { planned, operation: row.current ? 'Replace' : 'Add', pending: true, result: 'Pending' });
      found++;
    }
    // REMI: where the project sends each camera on to, wherever a copy turned out not to be there.
    routeTreeMemo = null;
    for (const [camera, was] of wanted) {
      if (!cameras.includes(camera)) continue;
      if (was.master !== undefined) camera.remiMaster = was.master;
      setRouteDraft(camera, was.route);
      if (JSON.stringify(camera.routeDraft ?? null) !== was.drafted && camera.routeDraft) found++;
    }
    routeTreeMemo = null;
    if (ticks.length) queueMicrotask(() => { remember(); submitCameraControl(ticks); });
    if (found) {
      projectDifferences += found;
      clearTimeout(projectDifferenceTimer);
      projectDifferenceTimer = setTimeout(() => {
        const count = projectDifferences;
        projectDifferences = 0;
        // News about the project that was opened, and a plain pill: nothing failed (until Dec 14, 2026 its first words
        // made it a failure card). The header keeps the count.
        toast('Nothing was sent. ' + count + (count === 1 ? ' thing this project wants is' : ' things this project wants are') + ' not on the controllers yet, and ' + (count === 1 ? 'waits' : 'wait') + ' under Not sent.');
      }, 400);
    }
  }
  const mergeBeforeProjects = mergeSnapshot;
  mergeSnapshot = function(snapshot) {
    const d = device(snapshot?.device?.id);
    if (!d?.projectOpened) { mergeBeforeProjects(snapshot); return; }
    reconcileOpenedController(d, snapshot);
  };

  // ----- Following the open project from every window -----
  const applyLiveStateBeforeProjects = applyLiveState;
  applyLiveState = function(values) {
    const applied = applyLiveStateBeforeProjects(values);
    if (values && values.projects) {
      takeProjectList(values.projects);
      // Another window opened a project, or put this one back whole: this copy reads it too.
      if (projectsAvailable && !moduleBridge.preview && !projectBusy && projectList.load !== moduleBridge.projectLoad) void reloadOpenProject();
    }
    return applied;
  };

  // ----- The header picker -----
  projectSelect.addEventListener('change', () => {
    const value = projectSelect.value, open = openProject();
    if (value === projectList.current) return;
    if (value.startsWith('__')) {
      projectSelect.value = projectList.current;
      if (value === '__new') reviewNewProject();
      else if (value === '__manage') showProjects();
      else if (value === '__duplicate' && open) void runProject({ op: 'duplicate', id: open.id }, () => toast('A copy of ' + open.name + ' was added to Projects.'));
      return;
    }
    const next = projectById(value);
    if (!next) { projectSelect.value = projectList.current; return; }
    void runProject({ op: 'open', id: next.id }, () => toast(next.name + ' is open. Nothing was sent to any controller.'));
  });

  // ----- The Projects tab -----
  const projectWhen = text => {
    const date = new Date(text);
    if (!text || Number.isNaN(date.getTime())) return '';
    const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return date.toDateString() === new Date().toDateString() ? 'Today ' + time : date.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + time;
  };
  let projectsMarkup = '';
  function renderProjects() {
    if (!projectsPanel || projectsPanel.hidden) return;
    const open = openProject(), count = projectList.projects.length;
    const summary = count + (count === 1 ? ' project' : ' projects') + (open ? ' · ' + open.name + ' is open' : '');
    const quiet = value => '<td class="hc-project-plain"' + (value.number ? ' data-hubble-table-cell="number"' : value.quiet ? ' data-hubble-table-cell="secondary"' : '') + '>' + esc(value.text) + '</td>';
    const rows = projectList.projects.map(project => {
      const id = esc(project.id), name = esc(project.name);
      // Hubble's table (the page kit): the open project is its selected row.
      return '<tr data-project-row="' + id + '"' + (project.current ? ' class="hc-project-open" aria-selected="true"' : '') + '><td>' +
        (project.current ? '<span class="hc-project-open-now" data-hubble-status data-tone="healthy">Open</span>' : '<div class="hc-project-tools"><button data-hubble-button="quiet" data-hubble-key="open-project:' + id + '" type="button" class="hc-project-open-button" data-action="open-project" data-id="' + id + '" aria-label="Open ' + name + '"' + (projectBusy ? ' disabled' : '') + '>Open</button></div>') + '</td>' +
        '<td><input data-hubble-field data-hubble-key="project-name:' + id + '" data-project-name="' + id + '" aria-label="Name of ' + name + '" maxlength="80" spellcheck="false" autocomplete="off" value="' + name + '"></td>' +
        quiet({ text: String(project.devices), number: true }) + quiet({ text: String(project.cameras), number: true }) + quiet({ text: project.master || 'Not set', quiet: !project.master }) + quiet({ text: project.current ? 'Open now' : projectWhen(project.modified), quiet: true }) +
        '<td><div class="hc-project-tools"><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="duplicate-project:' + id + '" type="button" class="hc-project-tool" data-action="duplicate-project" data-id="' + id + '" aria-label="Duplicate ' + name + '" data-hubble-tip="Duplicate"' + (projectBusy ? ' disabled' : '') + '>' + icon('copy') + '</button>' +
        (project.current ? '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="clear-project:' + id + '" type="button" class="hc-project-tool" data-action="clear-project" data-id="' + id + '" aria-label="Clear ' + name + '" data-hubble-tip="Clear project: empty its devices and cameras"' + (projectBusy ? ' disabled' : '') + '>' + icon('eraser') + '</button>' : '<span class="hc-project-tool" aria-hidden="true"></span>') +
        '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-project:' + id + '" type="button" class="hc-project-tool hc-project-delete" data-action="delete-project" data-id="' + id + '" aria-label="Delete ' + name + '" data-hubble-tip="Delete project"' + (projectBusy ? ' disabled' : '') + '>' + icon('trash-2') + '</button></div></td></tr>';
    }).join('');
    const markup = summary + '\n' + rows + '\n' + (projectUndo?.label ?? '') + '\n' + projectBusy;
    if (markup === projectsMarkup) return;
    // A name being typed is left alone: the list is drawn again when it is committed.
    if (projectsPanel.contains(document.activeElement) && document.activeElement.matches('[data-project-name]') && document.activeElement.value !== document.activeElement.defaultValue) return;
    projectsMarkup = markup;
    const focused = document.activeElement?.dataset?.projectName;
    projectsPanel.querySelector('[data-role="projects-summary"]').textContent = summary;
    const undo = projectsPanel.querySelector('[data-action="undo-project"]');
    undo.hidden = !projectUndo;
    undo.disabled = projectBusy;
    if (projectUndo) undo.lastChild.textContent = projectUndo.label;
    projectsPanel.querySelector('[data-action="new-project"]').disabled = projectBusy;
    projectsPanel.querySelector('tbody').innerHTML = rows;
    icons();
    if (focused) projectsPanel.querySelector('[data-project-name="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
  }
  function commitProjectName(input) {
    const project = projectById(input.dataset.projectName), name = input.value.replace(/\s+/g, ' ').trim();
    if (!project) return;
    // An emptied name goes back to the one it had, which is the answer: no toast.
    if (!name) { input.value = project.name; return; }
    if (name === project.name) { input.value = project.name; return; }
    if (projectList.projects.some(other => other !== project && other.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { refuseField(input, 'There is already a project called ' + name); return; }
    // The name shows at once, here and in the header. A rename the worker refuses is put back.
    const before = project.name;
    project.name = name;
    input.defaultValue = name;
    input.value = name;
    paintProjects();
    moduleBridge.projects({ op: 'rename', id: project.id, name }).then(takeProjectList, error => {
      const current = projectById(project.id);
      if (current && current.name === name) current.name = before;
      projectsMarkup = '';
      paintProjects();
      failureToast(error?.message || 'The project could not be renamed');
    });
  }
  function reviewNewProject() {
    const open = openProject(), name = open?.name ?? 'This project';
    let suggestion = '';
    for (let number = projectList.projects.length + 1; !suggestion; number++) if (!projectList.projects.some(project => project.name.toLocaleLowerCase() === 'project ' + number)) suggestion = 'Project ' + number;
    const start = open && open.devices ? 'devices' : 'empty';
    const choice = (value, title, text) => '<label class="hc-project-choice" data-hubble-choice><input data-hubble-radio type="radio" name="hc-project-start" value="' + value + '"' + (value === start ? ' checked' : '') + '><span><span data-hubble-choice-title>' + title + '</span><span data-hubble-choice-text>' + text + '</span></span></label>';
    modalLayer.innerHTML = '<section class="hc-modal hc-project-modal" aria-label="New project"><div class="hc-modal-head"><div><h3>New project</h3><p>' + esc(name) + ' is saved as it is and stays in the list.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-project-form"><label class="hc-project-field">Name<input data-hubble-field data-hubble-key="new-project-name" data-role="new-project-name" maxlength="80" spellcheck="false" autocomplete="off" value="' + esc(suggestion) + '"></label>' +
      '<div class="hc-project-field"><span id="hc-project-start">Start with</span><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-labelledby="hc-project-start">' +
      choice('empty', 'Nothing', 'An empty Devices list, with ' + esc(name) + '’s Defaults.') +
      choice('devices', 'The same devices, no cameras', esc(name) + '’s ' + (open ? open.devices + (open.devices === 1 ? ' device' : ' devices') : 'devices') + ' with their names, numbers and addresses, and its Defaults.') +
      choice('copy', 'A copy of ' + esc(name), 'Its devices' + (open ? ', ' + open.cameras + (open.cameras === 1 ? ' camera' : ' cameras') : ', cameras') + ', REMI, Defaults and Master RCP.') +
      '</div></div><p class="hc-project-note">Nothing is sent to any controller.</p></div></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-new-project">Create and open</button></div></section>';
    openPageDialog();
    icons();
    const input = modalLayer.querySelector('[data-role="new-project-name"]');
    input.focus();
    input.select();
  }
  function confirmNewProject() {
    const layer = modalLayer, input = layer.querySelector('[data-role="new-project-name"]');
    if (!input) return;
    const name = input.value.replace(/\s+/g, ' ').trim(), kind = layer.querySelector('input[name="hc-project-start"]:checked')?.value ?? 'empty';
    if (!name) { refuseField(input, 'Give the project a name'); input.focus(); return; }
    if (projectList.projects.some(project => project.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { refuseField(input, 'There is already a project called ' + name); input.focus(); input.select(); return; }
    closePageDialog();
    void runProject({ op: 'new', name, kind }, () => toast(name + ' is open. Nothing was sent to any controller.'));
  }
  // Delete and Clear take a whole setup away, so both ask first, and both can be undone from this tab.
  function reviewProjectRemoval(project, clearing) {
    const at = projectList.projects.indexOf(project), next = projectList.projects[at + 1] ?? projectList.projects[at - 1] ?? null;
    const lines = clearing ? [
      'Its devices, cameras, REMI, planned devices and Master RCP are emptied. Its name and its Defaults stay.',
      'Nothing is sent to any controller, so every controller keeps what it holds.',
      'Undo clear on the Projects tab puts it all back.',
    ] : [
      'The project goes from Hubble with everything in it: its devices, cameras, REMI, Defaults and Master RCP.',
      'Nothing is sent to any controller, so every controller keeps what it holds.',
      ...(project.current ? [next ? esc(next.name) + ' opens in its place.' : 'It is the only project, so a new empty one called Project 1 takes its place.'] : []),
      'Undo delete on the Projects tab brings it back.',
    ];
    const title = (clearing ? 'Clear ' : 'Delete ') + esc(project.name) + '?';
    modalLayer.innerHTML = '<section class="hc-modal hc-project-modal" aria-label="' + (clearing ? 'Clear project' : 'Delete project') + '"><div class="hc-modal-head"><div><h3>' + title + '</h3><p>' + esc(projectCounts(project)) + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-danger" data-hubble-button="danger" data-action="' + (clearing ? 'confirm-clear-project' : 'confirm-delete-project') + '" data-id="' + esc(project.id) + '">' + (clearing ? 'Clear project' : 'Delete project') + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="close-modal"].hc-button').focus();
  }
  function initializeProjectsTab() {
    const nav = root.querySelector('.hc-tabs'), main = root.querySelector('.hc-main');
    if (!nav || !main || projectsPanel || !projectsAvailable) return;
    const tab = pageTab('projects', 'Projects', 'hc-projects');
    tab.hidden = true;
    nav.appendChild(tab);
    const panel = document.createElement('section');
    panel.id = 'hc-projects'; panel.className = 'hc-panel cv-tab'; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'hc-tab-projects'); panel.hidden = true;
    panel.innerHTML = '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Projects tools"><div data-hubble-group data-strip="start"><button type="button" data-hubble-button="other" data-hubble-key="new-project" data-action="new-project">' + icon('plus') + 'New project</button>' +
      '<button type="button" data-hubble-button="quiet" data-hubble-key="undo-project" data-action="undo-project" hidden>' + icon('undo-2') + '<span>Undo</span></button></div>' +
      '<span data-hubble-spacer></span><span data-hubble-strip-text data-role="projects-summary"></span></div>' +
      '<div class="hc-defaults cv-work" data-hubble-region><p class="hc-defaults-intro hc-projects-intro">A project is one whole Cyanview setup: its <b>Configuration</b> (devices, cameras and REMI), <b>Defaults</b> and <b>Master RCP</b>. Everything you change is saved into the open project as you change it. Opening another project swaps this page to that setup and sends nothing: whatever its controllers hold differently waits under Not sent until you press Send.</p>' +
      '<div class="hc-projects-scroll"><table class="hc-projects-table" data-hubble-table aria-label="Projects"><colgroup><col style="width:104px"><col><col style="width:110px"><col style="width:110px"><col style="width:220px"><col style="width:200px"><col style="width:118px"></colgroup>' +
      '<thead><tr><th scope="col"><span class="hc-visually-hidden">Open</span></th><th scope="col">Name</th><th scope="col" data-hubble-table-cell="number">Devices</th><th scope="col" data-hubble-table-cell="number">Cameras</th><th scope="col">Master RCP</th><th scope="col">Last changed</th><th scope="col"><span class="hc-visually-hidden">Duplicate, clear or delete</span></th></tr></thead><tbody></tbody></table></div>' +
      '<p class="hc-defaults-intro">Type over a name to rename a project. Clearing or deleting a project asks first and can be undone. Saved devices and your Button Matrix keys are shared by every project.</p></div>';
    main.insertBefore(panel, main.querySelector('.hc-global-foot'));
    projectsPanel = panel;
    // The same switching as the Firmware and Defaults tabs: the page's own tabs don't know this one.
    const setSelected = (element, value) => { if (element.getAttribute('aria-selected') !== value) element.setAttribute('aria-selected', value); };
    const show = on => {
      if (!on && panel.hidden) return;
      panel.hidden = !on;
      setSelected(tab, String(on));
      if (on) {
        nav.querySelectorAll('[data-tab]').forEach(element => { if (element !== tab) setSelected(element, 'false'); });
        root.querySelectorAll('.hc-panel').forEach(element => { if (element !== panel && !element.hidden) element.hidden = true; });
        projectsMarkup = '';
        renderProjects();
      }
    };
    tab.addEventListener('click', () => show(true));
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== tab) show(false); });
    new MutationObserver(() => { if (!panel.hidden && nav.querySelector('[data-tab]:not([data-tab="projects"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    panel.addEventListener('change', event => { if (event.target.dataset?.projectName) commitProjectName(event.target); });
    panel.addEventListener('keydown', event => {
      const input = event.target;
      if (!input.dataset?.projectName) return;
      if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
      else if (event.key === 'Escape') { event.stopPropagation(); input.value = input.defaultValue; setAttr(input, 'aria-invalid', null); setTip(input, ''); input.blur(); }
    });
    panel.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button || button.disabled) return;
      const project = projectById(button.dataset.id), action = button.dataset.action;
      if (action === 'new-project') reviewNewProject();
      else if (action === 'undo-project' && projectUndo) { const label = projectUndo.label; void runProject({ op: 'undo', token: projectUndo.token }, () => toast(label === 'Undo clear' ? 'The project is back as it was. Nothing was sent.' : 'The project is back in the list.')); }
      else if (!project) return;
      else if (action === 'open-project') void runProject({ op: 'open', id: project.id }, () => toast(project.name + ' is open. Nothing was sent to any controller.'));
      else if (action === 'duplicate-project') void runProject({ op: 'duplicate', id: project.id }, () => toast('A copy of ' + project.name + ' was added.'));
      else if (action === 'clear-project') reviewProjectRemoval(project, true);
      else if (action === 'delete-project') reviewProjectRemoval(project, false);
    });
    paintProjects();
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'confirm-new-project') confirmNewProject();
    else if (action === 'confirm-delete-project' || action === 'confirm-clear-project') {
      const project = projectById(button.dataset.id), clearing = action === 'confirm-clear-project';
      closePageDialog();
      if (project) void runProject({ op: clearing ? 'clear' : 'delete', id: project.id }, () => toast(clearing ? project.name + ' was cleared. Nothing was sent.' : project.name + ' was deleted. Nothing was sent.'));
    }
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches?.('[data-role="new-project-name"]')) { event.preventDefault(); confirmNewProject(); }
  });
  // The tab goes after Defaults.
  const initializeFirmwareBeforeProjects = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeProjects(); initializeProjectsTab(); };
  // The list is read when the page opens, and follows the worker after that.
  const setupGuideLoadedBeforeProjects = setupGuideLoadedNow;
  setupGuideLoadedNow = async function() {
    if (projectsAvailable && !moduleBridge.preview) { try { takeProjectList(await moduleBridge.projects({ op: 'list' })); } catch { /* The worker's next state brings it. */ } }
    return setupGuideLoadedBeforeProjects();
  };
