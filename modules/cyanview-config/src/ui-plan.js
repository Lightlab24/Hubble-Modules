  // ── The plan (the rewrite approved Dec 15, 2026) ──
  // `show` is the plan: what the owner set. Nothing but an edit changes it. The sheet's rows are copies of it to write on:
  // the sheet's scripts change a row and call remember(), and what was changed becomes an edit here (page/rows.ts). What a
  // controller confirmed and what it last said come from the worker, beside it.
  let show = emptyShow(), planLoaded = false, sendState = { state: 'idle', done: 0, total: 0, cameras: {}, controllers: {}, failed: {}, steps: {}, sent: [] }, observed = { cameras: {}, existing: {}, lans: {}, clashes: [] };
  let liveObservations = {}, observedHeard = false;
  const planCamera = id => show.cameras.find(row => row.id === id);
  const planController = id => show.controllers.find(row => row.id === id);
  const planLive = { online: id => device(id)?.online ?? null, observed: id => observed.cameras?.[id], seen: {
    controllerOnline: id => device(id)?.online ?? null, existing: id => observed.existing?.[id]?.filter(row => !row.copy).length ?? 0,
    clash: id => lanClashOf(id),
    camera: id => { const live = cameraControlState.cameras?.[id]; return live && { online: live.online, lens: live.lens ?? null, enabled: observed.enabled?.[id] ?? null }; },
  } };
  /** A LAN IP this controller shares with another one, and who that is. One outside Devices comes first: it is the one to change. */
  function lanClashOf(id) {
    const rows = (observed.clashes ?? []).filter(row => row.controllers.includes(id) && (row.outside || row.controllers.length > 1)), row = rows.find(item => item.outside) ?? rows[0];
    if (!row || row.outside && planDeviceBySerial(row.outside)) return undefined;
    const other = row.outside ? null : planController(row.controllers.find(item => item !== id));
    return row.outside ? { address: row.address, serial: row.outside, other: shortName(row.outside), cameras: row.cameras ?? [], wants: id } : other ? { address: row.address, serial: other.serial, other: spokenName(show, other), id: other.id, cameras: [], wants: id } : undefined;
  }
  const planDeviceBySerial = serial => show.controllers.find(row => row.serial.toUpperCase() === serial.toUpperCase());
  /** The trouble with one cell of a row, as its sheet says it. */
  function cellProblem(row, field) { const camera = planCamera(row.id), wrong = camera && !sendingNow() ? syncText(show, camera, planLive, sendState).problem : null; return wrong?.field === field && wrong.kind !== 'lens-offline' ? { attention: wrong.detail } : {}; }
  const importedCamera = () => false, unassigned = camera => camera.device === '';
  const controllerName = id => { const row = planController(id); return row ? showName(show, row) : id; };
  const masterController = () => device(show.master.id) ?? null, masterName = () => { const row = planController(show.master.id); return row ? showName(show, row) : ''; };

  /** The rows as the plan has them now. A row keeps its object, so a sheet that holds it goes on with it. */
  function drawRows() {
    const before = new Map(cameras.map(row => [row.id, row]));
    cameras = cameraRows(show).map(row => {
      const held = before.get(row.id), online = held?.online ?? null;
      if (!held) return row;
      for (const field of Object.keys(held)) if (!(field in row)) delete held[field];
      return Object.assign(held, row, { online });
    });
    const known = new Map(devices.map(row => [row.id, row]));
    devices.splice(0, devices.length, ...planDeviceRows(show).map(row => { const held = known.get(row.id); return { ...row, online: held?.online ?? null, ...(held?.modelCatalog ? { modelCatalog: held.modelCatalog } : {}) }; }));
    deviceOrder = orderByPlan();
    lans = [];
    for (const row of cameras) row.cameraEnabled = observed.enabled?.[row.id] ?? null;
    for (const row of cameras) row.jobs = sendState.state !== 'idle' && sendState.cameras[row.id]?.active ? 1 : 0;
  }
  // The Master and the RCPs, then the RIOs by the camera they are numbered after, then spares.
  function orderByPlan() {
    const rank = row => row.id === show.master.id ? 0 : row.kind !== 'RIO' ? 1 : row.number ? 2 : 3;
    return [...devices].sort((a, b) => rank(a) - rank(b) || (a.number ?? 1e9) - (b.number ?? 1e9) || String(a.serial).localeCompare(String(b.serial))).map(row => row.id);
  }

  // ── Edits and one Undo for all of them ──
  // Undo puts an edit back onto the plan as it is now, so what was confirmed or typed in another window meanwhile stays.
  const undoLimit = 100;
  let undoList = [], redoList = [];
  // Hubble gives ⌘Z to a message that has Undo while it shows, so one goes as soon as it isn't about the last edit.
  let undoToast = null;
  function dropUndoToast() { const held = undoToast; undoToast = null; void held?.then(toast => toast.dismiss(), () => {}); }
  function toastWithUndo(text) { const entry = undoList.at(-1); dropUndoToast(); undoToast = hubbleToast({ title: text, undo: () => { if (undoList.at(-1) === entry) undoPlan(); } }); }
  /** Takes a changed plan. `cameras` are the ids whose settings an Auto send takes. */
  function commitPlan(next, label, changed = []) {
    if (tourSampleActive) return false;
    if (samePlans(next, show)) return false;
    dropUndoToast(); clearSentNote();
    undoList = [...undoList, { label, before: show, after: next }].slice(-undoLimit);
    redoList = [];
    show = label ? remembered(next, label) : next;
    // A cell that was refused is put right by the edit that came after it.
    drawRows();
    paintRows();
    autoSend(changed);
    return true;
  }
  function putBack(entry, from, to) {
    dropUndoToast();
    if (entry.layout) { const { id, entry: { before, after } } = entry.layout; applyCameraPresentation(id, from === 'after' ? before : after); renderCameras(); rememberPage(); return; }
    show = remembered(mergeShows(from, to, show).plan, (from === entry.after ? 'Undo: ' : 'Redo: ') + entry.label);
    drawRows(); renderPlan(); rememberPage(); syncSummary();
  }
  function undoPlan() { const entry = undoList.pop(); if (!entry) return false; redoList.push(entry); putBack(entry, entry.layout ? 'after' : entry.after, entry.before); return true; }
  function redoPlan() { const entry = redoList.pop(); if (!entry) return false; undoList.push(entry); putBack(entry, entry.layout ? 'before' : entry.before, entry.after); return true; }
  /** One edit of the plan. `work` is one of the plan's own edits, which refuse what can't be and say why. */
  function editPlan(label, work, { undo = false, quiet = false } = {}) {
    if (tourSampleActive) { if (!quiet) toast(TOUR_SAMPLE_NOTICE); return TOUR_SAMPLE_NOTICE; }
    keepRows();
    let next;
    try { next = work(show); }
    catch (error) { if (!(error instanceof EditRefused)) throw error; if (!quiet) toast(error.message + '.'); return error.message; }
    if (!commitPlan(next, label)) return '';
    renderPlan(); rememberPage();
    if (undo) toastWithUndo(label);
    return '';
  }
  // Hubble's sheet asks for a step back by its own keys; the page answers for everywhere else on it.
  cameraDraftSnapshot = () => null; recordCameraDrafts = () => {};
  recordCameraHistory = (id, entry) => { undoList = [...undoList, { label: 'Layout', layout: { id, entry } }].slice(-undoLimit); redoList = []; };
  cameraHistoryStep = function(_sheet, direction) { if (!(direction === 'redo' ? redoPlan() : undoPlan())) toast(direction === 'redo' ? 'Nothing to redo' : 'Nothing to undo'); };
  root.addEventListener('keydown', event => {
    if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z' || event.target.closest?.('input, textarea, [contenteditable="true"], table[data-hubble-sheet]')) return;
    event.preventDefault(); cameraHistoryStep('', event.shiftKey ? 'redo' : 'undo');
  });
  const historyWords = (ids, what, plan = show) => what + (ids.length === 1 ? ' camera ' + ((plan.cameras.find(row => row.id === ids[0]) ?? planCamera(ids[0]))?.number ?? '') : ' ' + ids.length + ' cameras');
  /** An edit of the rows in words: what one camera's setting was set to, or how many cameras changed. */
  function changeWords(ids, next) {
    const grew = next.cameras.length - show.cameras.length;
    if (grew || ids.length !== 1) return historyWords(ids, grew > 0 ? 'Added' : grew < 0 ? 'Deleted' : 'Changed', next);
    const was = planCamera(ids[0]), now = next.cameras.find(row => row.id === ids[0]), fields = [...(was.number !== now.number ? [['number', now.number]] : []), ...(was.name !== now.name ? [['name', now.name]] : []), ...[...new Set([...Object.keys(was.settings), ...Object.keys(now.settings)])].filter(key => JSON.stringify(was.settings[key] ?? '') !== JSON.stringify(now.settings[key] ?? '')).map(key => [key, now.settings[key]])];
    if (was.number !== now.number) return 'Camera ' + was.number + ' renumbered to ' + now.number;
    if (fields.length === 1) { const [field, value] = fields[0]; return 'Camera ' + now.number + ': ' + settingWord(field).replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase()) + (field === 'password' ? ' changed' : value ? ' set to ' + value : ' cleared'); }
    return 'Camera ' + now.number + ': ' + listWords(fields.slice(0, 3).map(([field]) => settingWord(field).replace(/^[A-Z](?=[a-z])/, letter => letter.toLowerCase()))) + ' changed';
  }
  /** What was changed on the rows, as one edit. */
  function keepRows() {
    if (!planLoaded || tourSampleActive) return;
    const result = keptRows(show, cameras, row => ({ type: row.sourceType || (show.controllers.some(item => item.kind === 'RIO') ? '' : ''), master: show.master.autoAdd }));
    for (const { id, value, why } of result.refused) refuseCameraCell(id, 'number', value, why);
    const settings = savedPlanParts();
    let next = result.plan;
    for (const [field, value] of Object.entries(settings)) if (!samePlans(next[field], value)) next = value === undefined ? Object.fromEntries(Object.entries(next).filter(([key]) => key !== field)) : { ...next, [field]: value };
    if (!samePlans(next, show)) commitPlan(next, result.changed.length ? changeWords(result.changed, next) : '', result.changed);
    else if (result.refused.length) drawRows();
  }
  /** Numbers another camera keeps are not taken. One is asked about, since the two can trade, and several say why in their cells. */
  function withoutUsedNumbers(edits) {
    const typed = edits.filter(edit => edit.columnId === 'number' && planCamera(edit.rowId)), moving = new Set(typed.map(edit => edit.rowId));
    const used = typed.filter(edit => show.cameras.some(camera => !moving.has(camera.id) && Number(camera.number) === Number(String(edit.value).trim())));
    if (!used.length) return edits;
    if (typed.length === 1) setTimeout(() => void askNumberSwap(typed[0].rowId, String(Number(typed[0].value))), 0);
    else for (const edit of used) refuseCameraCell(edit.rowId, 'number', edit.value, 'Camera number ' + Number(edit.value) + ' is in use');
    if (typed.length > 1) setTimeout(renderCameras, 0);
    return edits.filter(edit => !used.includes(edit));
  }
  async function askNumberSwap(id, number) {
    const camera = planCamera(id), other = show.cameras.find(row => row.number === number);
    if (!camera || !other || other.id === id) return;
    if (await askFirst({ title: 'Camera number ' + number + ' is in use', message: 'Swap the two camera numbers? Camera names and IPs do not change. RIO names update to match.', confirmLabel: 'Swap ' + camera.number + ' and ' + number })) editPlan('Cameras ' + camera.number + ' and ' + number + ' swapped numbers', plan => swapNumbers(plan, id, other.id), { undo: true });
    else renderCameras();
  }
  /** What the other tabs keep in the plan. */
  function savedPlanParts() { const parts = snapshotPlan(null); return { defaults: parts.defaults, cameraLogins: parts.cameraLogins, panelPresets: parts.panelPresets }; }
  function snapshotPlan(uiState) { return { ...show, uiState, cameraLogins: savedCameraLogins(), defaults: savedDefaults() }; }
  function restoreSavedLists() { /* The Defaults and Panel settings tabs take theirs from the plan (they extend this). */ }
  /**
   * What an edit changed on the sheet without drawing it again: the cells not sent, the controller, LAN IP and REMI cells,
   * which can change with another camera's edit, and Sync.
   */
  function paintRows() {
    const byId = new Map(cameras.map(row => [row.id, row]));
    for (const cell of root.querySelectorAll('table[data-camera-device]:not([data-cv-sheet]) td[data-camera][data-column]')) {
      const row = byId.get(cell.dataset.camera), field = cell.dataset.column;
      if (!row) continue;
      cell.classList.toggle('hc-changed', row.marks.has(isAssignmentField(field) ? field : cameraField(row, field)));
      if (!['sourceType', 'source', 'lan'].includes(field)) continue;
      const markup = assignmentCell(row, field);
      if (cell.paintedMarkup !== markup) { cell.innerHTML = markup; cell.paintedMarkup = markup; icons(); }
    }
    paintSync(); renderDeviceSheet(); schedulePendingSends();
  }
  function renderPlan() { syncConnections(); syncFilter(); renderLans(); renderCameras(); }

  // remember() saves where the page is and what was changed on it. The rows come first.
  const rememberPage = remember;
  remember = function(...args) { if (!capturingUiState) keepRows(); return rememberPage(...args); };

  // ── Reading, saving and following the saved plan ──
  // The page can be open in several windows. Where each is (its tab, sorts, folds) is its own; the plan is one. An edit is on
  // screen before it is saved, one that can't be saved is taken back alone, and a plan saved elsewhere is merged in.
  const pageViewKeys = ['tab', 'openControllers', 'cameraSortByDevice', 'deviceFilter', 'scanRange'], remiViewKeys = ['panelOpen', 'byController', 'devices', 'parts', 'devicesHeight'];
  function uiStateSnapshot() { capturingUiState = true; try { return remember(); } finally { capturingUiState = false; } }
  function splitUiState(snapshot) {
    if (!snapshot?.privateContent) return { shared: snapshot ?? null, view: null };
    const { activeTab, ...modelContent } = snapshot.modelContent ?? {}, privateContent = { ...snapshot.privateContent }, view = {};
    for (const key of pageViewKeys) if (key in privateContent) { view[key] = privateContent[key]; delete privateContent[key]; }
    if (privateContent.remiView) {
      const remiView = { ...privateContent.remiView }; view.remiView = {};
      for (const key of remiViewKeys) if (key in remiView) { view.remiView[key] = remiView[key]; delete remiView[key]; }
      privateContent.remiView = remiView;
    }
    return { shared: { ...snapshot, modelContent, privateContent }, view };
  }
  const heldPlace = uiState => { const data = uiState?.privateContent; return !!data && (pageViewKeys.some(key => key in data) || remiViewKeys.some(key => key in (data.remiView ?? {}))); };
  function withPageView(uiState, view, saved = false) {
    if (!view || saved && heldPlace(uiState)) return uiState;
    const data = { revision: 6, ...(uiState?.privateContent ?? {}) };
    for (const key of pageViewKeys) if (key in view) data[key] = view[key];
    data.remiView = { ...(data.remiView ?? {}), ...(view.remiView ?? {}) };
    return { ...(uiState ?? {}), privateContent: data };
  }
  function currentPlan() { const snapshot = uiStateSnapshot(); if (!snapshot) throw new Error('Changes could not be saved'); return copyPresentation(snapshotPlan(splitUiState(snapshot).shared)); }
  let lastPageView = '', pageViewWaiting = null, pageViewWriting = false, rememberedPlace = '';
  function savePageView(view) {
    if (!view || !moduleBridge?.pageView) return;
    const text = JSON.stringify(view);
    if (text === lastPageView) return;
    lastPageView = text; pageViewWaiting = view;
    if (!pageViewWriting) void writePageView();
  }
  async function writePageView() {
    pageViewWriting = true;
    try { while (pageViewWaiting) { const view = pageViewWaiting; pageViewWaiting = null; try { await moduleBridge.pageView(view); } catch { /* The next change saves it again. */ } } }
    finally { pageViewWriting = false; }
  }
  async function readPageView() { try { const reply = await moduleBridge.pageView(null), view = reply?.view ?? null; lastPageView = JSON.stringify(view); return view; } catch { return null; } }
  let lastAttempt = null;
  // Which opening of a project the plan on the page is from. While another is being read in, the page already knows that
  // project's revision and still holds this one's plan: a save then would put this plan in place of that one.
  let showLoad = null;
  const projectMoved = new Error('Another project is being opened');
  function persistPlan(uiState) {
    if (tourSampleActive) return Promise.resolve();
    const place = splitUiState(uiState).view, placeText = JSON.stringify(place), moved = placeText !== rememberedPlace;
    rememberedPlace = placeText; savePageView(place);
    const sequence = ++saveSequence;
    if (!moved && persistence !== 'saving') { persistence = 'saving'; syncSummary(); }
    return moduleBridge.save(() => { if (moduleBridge.projectLoad !== showLoad) throw projectMoved; return lastAttempt = currentPlan(); }, undefined, undefined, () => { persistence = 'saving'; syncSummary(); }).then(() => { if (sequence === saveSequence && persistence !== 'failed') { persistence = 'saved'; syncSummary(); } }, error => {
      if (error === projectMoved) return;
      if (moduleBridge.isProjectChanged?.(error)) { void reloadOpenProject(); return; }
      // Only what could not be saved goes: what the page had when it was last saved is put onto what it has now.
      if (lastAttempt && moduleBridge.base) { show = mergeShows(lastAttempt, moduleBridge.base, show).plan; undoList = []; redoList = []; drawRows(); restoreSavedLists(show); renderPlan(); }
      if (sequence === saveSequence) { persistence = 'failed'; syncSummary(); }
      failureToast('That change could not be saved, so it was taken back.', { detail: error?.message });
    });
  }
  function typingInPage() {
    if (root.querySelector('input.hc-cell-editing') || cameraSheetEditing()) return true;
    const active = document.activeElement;
    return !!active && root.contains(active) && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(active.type)) && active.value !== active.defaultValue;
  }
  let savedPlanRevision, savedJournal = null, followTimer = null, followReading = false;
  const followBehind = () => savedPlanRevision !== undefined && savedPlanRevision !== moduleBridge.revision || !!savedJournal && (show.journal?.id === savedJournal.id ? show.journal.through < savedJournal.through : savedJournal.through > 0 && sendState.total > 0);
  // A send can be over before this page has what it confirmed. It shows the last step until then, or every camera would
  // read Not sent for a moment (Dec 16, 2026).
  let heldEnd = null, heldEndTimer = null;
  function hearSend(next) {
    if (next.state === 'idle' && sendingNow() && planLoaded && followBehind()) { heldEnd = next; heldEndTimer ??= setTimeout(sendOver, 4000); return; }
    clearTimeout(heldEndTimer); heldEndTimer = heldEnd = null; takeSendState(next);
  }
  function sendOver() { const next = heldEnd; clearTimeout(heldEndTimer); heldEndTimer = heldEnd = null; if (next) takeSendState(next); }
  const followWaits = () => moduleBridge.busy() || persistence === 'draft' || typingInPage();
  function scheduleFollow(wait) { if (followTimer === null) followTimer = setTimeout(followSavedPlan, wait); }
  async function followSavedPlan() {
    followTimer = null;
    if (!planLoaded || followReading || !followBehind()) return;
    if (followWaits() || moduleBridge.projectLoad !== showLoad) { scheduleFollow(120); return; }
    followReading = true;
    const held = moduleBridge.revision;
    let again = 120;
    try {
      const fresh = await moduleBridge.latest();
      if (moduleBridge.revision !== held || moduleBridge.projectLoad !== showLoad || followWaits()) return;
      const from = moduleBridge.base;
      moduleBridge.accept(fresh.plan, fresh.revision);
      if (fresh.plan) adoptSavedPlan(from, fresh.plan);
    } catch (error) { again = 2000; if (moduleBridge.isProjectChanged?.(error)) void reloadOpenProject(); }
    finally { followReading = false; if (followBehind()) scheduleFollow(again); else sendOver(); }
  }
  /** The saved plan `to`, with what this window changed since it held `from`. */
  function adoptSavedPlan(from, to) {
    if (tourSampleActive) {
      tourRealShow = to;
      if (!needsTourSampleShow(tourRealShow)) {
        tourSampleActive = false; tourRealShow = null; tourRealDeviceOnline = null;
        show = to;
        drawRows(); renderPlan(); syncSummary();
      }
      return;
    }
    keepRows();
    const held = snapshotPlan(show.uiState), merged = from ? mergeShows(from, { ...held, uiState: from.uiState }, to).plan : to;
    const lists = ['defaults', 'cameraLogins', 'panelPresets', 'savedDevices'].some(field => !samePlans(merged[field], held[field])), looks = !!to.uiState && !samePlans(from?.uiState, to.uiState);
    show = merged;
    if (lists) restoreSavedLists(show);
    const place = splitUiState(uiStateSnapshot())?.view;
    drawRows();
    if (looks) restore(withPageView(to.uiState, place));
    renderPlan(); syncSummary();
    if (!sendingNow()) clearedToRemove(sendState);
  }
  if (moduleBridge?.onMerge) moduleBridge.onMerge((from, to, conflicts) => {
    adoptSavedPlan(from, to);
    const named = item => item.id === 'plan' ? 'Defaults' : planCamera(item.id) ? 'Camera ' + planCamera(item.id).number : planController(item.id) ? controllerName(item.id) : 'A camera';
    const kept = conflicts.filter(item => !item.removed), gone = conflicts.filter(item => item.removed), words = [kept.length ? [...new Set(kept.map(named))].slice(0, 3).join(', ') + ' was also changed in another window. What you typed is kept.' : '', gone.length ? gone.length + (gone.length === 1 ? ' row you changed was' : ' rows you changed were') + ' removed in another window.' : ''].filter(Boolean).join(' ');
    if (words) toast(words);
  });
  /** A plan read whole: as the page opens, or when another project takes its place. */
  function takePlan(plan, place, opening = false) {
    const real = plan ?? emptyShow();
    if (tourSampleActive) {
      tourRealShow = real;
      if (!needsTourSampleShow(real)) {
        tourSampleActive = false; tourRealShow = null; tourRealDeviceOnline = null;
      }
    }
    show = tourSampleActive ? buildTourSampleShow(real) : real; showLoad = moduleBridge?.projectLoad ?? null; undoList = []; redoList = []; planLoaded = true; heardOnline.clear(); heardCameras.clear(); observedHeard = false;
    restoreSavedLists(show); drawRows();
    if (tourSampleActive) for (const d of devices) if (TOUR_SAMPLE_ONLINE_IDS.includes(d.id)) d.online = true;
    openControllers.clear(); if (devices[0]) openControllers.add(devices[0].id);
    syncConnections(); syncFilter(); renderLans(); renderCameras();
    const saved = withPageView(show.uiState, place, opening);
    if (saved) restore(saved);
    rememberedPlace = JSON.stringify(splitUiState(uiStateSnapshot())?.view ?? null);
    persistence = 'saved'; syncSummary(); renderResults();
  }
  async function initializeBackend() {
    try {
      const [plan, place] = await Promise.all([moduleBridge.read(), readPageView()]);
      applyCameraControlState(await moduleBridge.controlState());
      await restoreCameraChoiceCatalogs();
      takePlan(plan, place ?? { tab: 'setup' }, true);
      moduleBridge.subscribe(applyLiveState);
      void setupGuideLoadedNow();
    } catch (error) { planLoaded = false; devices.splice(0); cameras = []; lans = []; renderLans(); renderCameras(); console.error('Cyanview:', error); failureToast('Cyanview’s configuration could not be read. Close this page and open it again.'); }
    root.hidden = false; icons();
  }

  // ── Live state ──
  function controllerConnection(d) { return (cameraControlDevice(d) ? cameraControlState.controllers?.[d.id] : null) ?? null; }
  function cameraConnection(camera, controller) { const reported = cameraControlDevice(controller) ? cameraControlState.cameras?.[camera.id]?.online : null; return typeof reported === 'boolean' ? reported : controller?.online === false ? false : null; }
  const connectionNote = d => d.online == null ? 'Not checked yet' : d.online ? 'Connected at ' + (d.address || d.base) : 'Last reported offline';
  function uncheckedCount(rows, separator) { const count = rows.filter(row => row.online == null).length; return count ? separator + count + ' not checked' : ''; }
  function syncConnections() {
    if (!moduleBridge || moduleBridge.preview) return;
    let turned = false, painted = false;
    for (const d of devices) {
      if (tourSampleActive && TOUR_SAMPLE_ONLINE_IDS.includes(d.id)) {
        if (d.online !== true) { d.online = true; turned = true; }
        continue;
      }
      const was = d.online; d.online = controllerConnection(d); d.lastSeen = liveObservations[d.id]?.lastSeen || d.lastSeen; if (d.online !== was) turned = true;
    }
    const rows = new Map();
    for (const camera of cameras) { camera.online = cameraConnection(camera, device(camera.device)); rows.set(camera.id, camera); }
    root.querySelectorAll('td[data-column="control"]').forEach(cell => { const camera = rows.get(cell.dataset.camera); if (!camera) return; const markup = cameraStateCell(camera); if (paintedMarkup(cell) !== markup) { cell.innerHTML = markup; cell.paintedMarkup = markup; painted = true; } });
    if (turned) { noteChanges(); paintRows(); paintControllerDots(); painted = true; }
    if (painted) refreshCameraStates();
  }
  const manualDiscoveries = new Map(); let scanDiscoveries = [], scanErrorSaid = '';
  function mergeDiscoveries() {
    const merged = new Map();
    for (const candidate of [...scanDiscoveries, ...manualDiscoveries.values()]) merged.set(candidate.serial, { ...merged.get(candidate.serial), ...candidate });
    const next = [...merged.values()];
    if (JSON.stringify(next) === JSON.stringify(results)) return;
    results = next; renderResults();
  }
  function applyLiveState(values) {
    if (values.observations) liveObservations = values.observations;
    if (values.cameraControl) applyCameraControlState(values.cameraControl);
    applyCameraEnabledJobs(values.cameraEnabledJobs);
    if (values.observed && JSON.stringify(values.observed) !== JSON.stringify(observed)) { const enabled = JSON.stringify(observed.enabled), first = !observedHeard; observedHeard = true; observed = values.observed; noteObserved(observed, first); noteClashes(); if (enabled !== JSON.stringify(observed.enabled)) { for (const row of cameras) { row.cameraEnabled = observed.enabled?.[row.id] ?? null; paintCameraColumn(row); } } paintSync(); renderDeviceSheet(); }
    if (values.journal) savedJournal = values.journal;
    if (values.send) hearSend(values.send);
    syncConnections(); syncSummary();
    for (const candidate of values.lookupResults || []) manualDiscoveries.set(candidate.serial, candidate);
    const scan = values.discovery;
    if (scan) { scanDiscoveries = scan.results || []; scanState = scan; if (scan.error && scan.error !== scanErrorSaid) failureToast('Discovery failed on ' + scan.range, { detail: scan.error }); scanErrorSaid = scan.error || ''; }
    mergeDiscoveries();
    if ('planRevision' in values) savedPlanRevision = values.planRevision;
    if (planLoaded && followBehind()) scheduleFollow(0);
  }
  let scanState = null;

  // ── Models a camera can be given ──
  function modelChoices(camera) { const catalog = device(camera.device)?.modelCatalog; return catalog?.length ? controllerChoices('model', catalog) : everyModelChoice(); }
  function everyModelChoice() {
    const labels = [];
    for (const [key, { entries }] of cameraChoiceCatalogs) { let parts; try { parts = JSON.parse(key); } catch { continue; } if (parts?.[1] === 'Model') for (const item of entries) labels.push(String(item?.label ?? '')); }
    const groups = new Map(), seen = new Set();
    for (const option of controllerChoices('model', [...labels, ...cyanviewCameraModels].filter(label => label && label !== 'Cyan - Imported').map(label => ({ label })))) {
      if (seen.has(option.value)) continue;
      seen.add(option.value); const group = option.group ?? ''; if (!groups.has(group)) groups.set(group, []); groups.get(group).push(option);
    }
    return [...groups.values()].flat();
  }

  // A menu on a button that is drawn again with its sheet: it is made as it opens, and put away when it closes.
  let openMenu = null;
  function popMenu(anchor, label, items, groupLabels = {}, point) {
    openMenu?.dispose();
    openMenu = mountMenu({ anchor, label, groupLabels, items: items.map(({ run, disabled, ...item }) => ({ ...item, ...(disabled ? { disabledReason: typeof disabled === 'string' ? disabled : 'Not now' } : {}), onSelect: () => setTimeout(run, 0) })), onError: error => console.error('Cyanview:', error) });
    openMenu.open(point);
  }
