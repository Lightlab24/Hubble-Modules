  // ── Clearing an RCP or a Gateway (Prep mode until 0.9.0) ───────────────────────
  // A box from another job is cleared so it can be set up again: its LAN addresses deleted, its WAN left Static with
  // no address, and its cameras deleted, as the review's ticks say. RIOs are left alone, since a RIO reaches its IP
  // cameras through its LAN address, and so is every box's own base address, which the clear goes over.
  // Your own cameras never leave the project: one that was on the box waits under Not sent to be sent again, and
  // one only waiting to be sent to it stays as it was. A clear once took those out of the project (Dec 3, 2026).
  // Until 0.9.0 this was a mode, Prep mode (Setup mode before 0.5.1): while it was on, every RCP and Gateway added was
  // cleared by itself. It was hidden state that deleted things, so it was dropped (asked Dec 11, 2026). A clear is now
  // asked for one box at a time: Add and clear… beside a found RCP or Gateway adds it and opens the review for it,
  // and Clear RCPs and Gateways… on the Devices toolbar opens it for the ones already here. Nothing is cleared
  // without that review, and nothing about it is saved.
  const setupChoices = { lans: true, wan: true, cameras: true };
  // Each RCP cleared or being cleared while this page is open: { phase: 'cameras' | 'network' | 'cleared' | 'failed', error }.
  const setupClears = new Map();
  // What the worker says of each network clear under way: { done, total }.
  let networkClears = {};
  const isRcp = d => d?.kind === 'RCP' || /^CY-RCP-/i.test(String(d?.serial ?? ''));
  const isGateway = d => d?.kind === 'Gateway' || /^CY-(GATEWAY|GWY)-/i.test(String(d?.serial ?? ''));
  const clearsBox = d => isRcp(d) || isGateway(d);
  // What a clear deletes from a box: everything on it. Your own cameras that were there wait to be sent again.
  const onTheBox = camera => !!(camera.elementKey || camera.createState);
  const setupClearRunning = id => ['cameras', 'network'].includes(setupClears.get(id)?.phase);
  const anySetupChoice = () => setupChoices.lans || setupChoices.wan || setupChoices.cameras;
  const insideFactoryNetwork = value => plainAddress(value).startsWith('10.192.');
  const boxClearLive = () => !!moduleBridge && !moduleBridge.preview;
  // Set by Add and clear… for the one add it starts.
  let clearOnAdd = false;
  // The review that is open: { ids, done }.
  let setupReview = null;

  function initializeBoxClear() {
    $('devices-strip').querySelector('[data-role="devices-view-tools"]').insertAdjacentHTML('beforebegin',
      '<div data-hubble-group><button type="button" data-hubble-button="quiet" data-hubble-key="review-setup-clear" data-action="review-setup-clear" data-hubble-tip="Clear RCPs and Gateways already on Devices of what an earlier job left, after a review">' + icon('eraser') + 'Clear RCPs and Gateways…</button></div>');
    syncBoxClear();
  }
  function syncBoxClear() {
    const button = action('review-setup-clear');
    if (button) button.disabled = !devices.some(clearsBox);
  }
  // Beside Add on a found RCP or Gateway: add it, then review what it would lose.
  function addAndClearButton(candidate) {
    if (!clearsBox(candidate) || !boxClearLive()) return '';
    const name = candidate.name || candidate.serial;
    return '<button type="button" class="hc-button hc-add-clear" data-hubble-button="quiet" data-action="add-and-clear-device" data-id="' + esc(candidate.id) + '" aria-label="' + esc('Clear ' + name + ' as it is added') + '" data-hubble-tip="Add it, then choose what to clear from an earlier job"' + (deviceAddBusy ? ' disabled' : '') + '>Add and clear…</button>';
  }

  // A clear runs the camera part the way Clear all does, then the network part in the worker.
  async function clearForSetup(id, choices = { ...setupChoices }) {
    const d = device(id);
    if (!d || !clearsBox(d) || setupClearRunning(id)) return;
    if (!boxClearLive()) { toast('RCPs and Gateways are cleared only when Hubble is connected to them'); return; }
    if (!choices.lans && !choices.wan && !choices.cameras) return;
    const step = phase => { setupClears.set(id, { phase }); renderLans(); };
    // Each tick is its own job. Cameras that couldn't be deleted used to stop the addresses from being
    // cleared at all (Nov 23, 2026), so what goes wrong with one part is kept and the next still runs.
    const problems = [], going = () => cameras.filter(camera => camera.device === id && onTheBox(camera)).length;
    let deleted = 0;
    try {
      if (choices.cameras && going()) {
        step('cameras');
        const before = going();
        try { await clearDeviceCameras(id, 'prep'); } catch (error) { problems.push(error?.message || 'its cameras could not be deleted'); }
        const left = going();
        deleted = Math.max(0, before - left);
        if (left && !problems.length) problems.push(left + (left === 1 ? ' camera is' : ' cameras are') + ' still on it');
      }
      if (choices.lans || choices.wan) {
        // Unsent address changes are about addresses that are going, so they go too.
        for (const row of lans.filter(row => row.device === id && row.pending && !row.jobs && (row.type === 'WAN' ? choices.wan : choices.lans))) cancelLanDrafts(id, row.id);
        step('network');
        try {
          const result = await moduleBridge.clearNetwork(id, choices.lans, choices.wan);
          if (result.snapshot && device(id)) mergeOwn(result.snapshot);
          // Said with whatever went wrong before it, so "Not cleared" doesn't read as nothing done.
          if (problems.length) problems.push('its addresses were cleared');
        } catch (error) { problems.push(error?.message || 'its addresses could not be cleared'); }
      }
      if (problems.length) throw new Error(problems.join('; '));
      setupClears.set(id, { phase: 'cleared' });
      const waiting = cameras.filter(camera => camera.device === id && !camera.foreign && !importedCamera(camera) && !onTheBox(camera));
      toast((device(id)?.name || d.name) + ' cleared' + (deleted ? ' · ' + deleted + (deleted === 1 ? ' camera' : ' cameras') + ' deleted' : '') + (waiting.length ? ' · ' + cameraNumbersLabel(waiting) + (waiting.length === 1 ? ' waits' : ' wait') + ' under Not sent' : ''));
    } catch (error) {
      const reason = error?.message || 'it could not be cleared';
      setupClears.set(id, { phase: 'failed', error: reason });
      failureToast((device(id)?.name || d.name) + ': ' + reason);
    } finally {
      delete networkClears[id];
      routeTreeMemo = null;
      renderLans();
      renderCameras();
      remember();
    }
  }

  // Add and clear…: the box is added as any other, then its review opens before Defaults names it and gives it its
  // LAN IP (ui-defaults.js wraps this), so the clear never takes off an address Hubble has just staged. Keep it as it
  // is leaves the box added and untouched.
  const addBeforeBoxClear = addLiveResults;
  addLiveResults = async function() {
    const before = new Set(devices.map(d => d.id)), wanted = clearOnAdd;
    clearOnAdd = false;
    await addBeforeBoxClear();
    if (!wanted) return;
    const added = devices.filter(d => !before.has(d.id) && clearsBox(d)).map(d => d.id);
    if (!added.length) return;
    const picked = await askSetupClear(added, true);
    if (picked) await Promise.all(picked.ids.map(id => clearForSetup(id, picked.choices)));
  };

  // The review for RCPs already in the list: each one, and what it will lose.
  function setupReviewLines(d) {
    const net = deviceNetwork(d), lines = [];
    if (setupChoices.lans) {
      const blanks = net.lan.filter(row => row.elementKey && row.blank).length;
      const addresses = [...net.lan.filter(row => row.elementKey && row.current).map(row => row.current), ...(blanks ? [blanks + (blanks === 1 ? ' blank entry' : ' blank entries')] : [])];
      lines.push('LAN: ' + (addresses.length ? 'deletes ' + esc(addresses.length === 1 ? addresses[0] : addresses.slice(0, -1).join(', ') + ' and ' + addresses.at(-1)) : 'none to delete'));
    }
    if (setupChoices.wan) {
      const wan = net.wan;
      const now = !wan ? '' : wan.current === 'DHCP' || wan.dhcp && !wan.current ? 'DHCP' : wan.current;
      const blank = wan && !now && !wan.gateway && !wan.dns1 && !wan.dns2;
      lines.push('WAN: ' + (!wan ? 'none on this RCP' : blank ? 'already Static with no address' :
        (insideFactoryNetwork(now) ? '<span class="hc-setup-inside">' + esc(now) + '</span> (inside the factory network)' : esc(now || 'Static')) + ' → Static, no address'));
    }
    if (setupChoices.cameras) {
      const { outside, copies, own, sent } = deviceClearGroups(d.id);
      const going = [...(outside.length ? [outside.length + ' not set up by Hubble'] : []), ...(copies.length ? [copies.length === 1 ? 'Camera ' + esc(copies[0].number) + '’s copy' : copies.length + ' copies of your cameras'] : []), ...(sent.length ? ['your ' + esc(cameraNumbersLabel(sent))] : [])];
      const listed = going.length > 1 ? going.slice(0, -1).join(', ') + ' and ' + going.at(-1) : going[0];
      lines.push('Cameras: ' + (going.length ? 'deletes ' + listed + '.' : 'none to delete.') + (own.length ? ' Your ' + esc(cameraNumbersLabel(own)) + (own.length === 1 ? ' stays' : ' stay') + ' in the project and ' + (own.length === 1 ? 'waits' : 'wait') + ' under Not sent.' : ''));
    }
    if (d.online === false) lines.push('<span class="hc-error-text">' + esc(d.name) + ' reads Offline, so it will probably be skipped.</span>');
    return lines;
  }
  // Resolves to { ids, choices } when confirmed and to null otherwise. `adding` is the review of boxes just added.
  function askSetupClear(only, adding = false) {
    if (setupReview) settleSetupReview(null);
    const boxes = orderedDevices().filter(d => clearsBox(d) && (!only || only.includes(d.id))), cleared = adding ? [] : boxes.filter(d => setupClears.get(d.id)?.phase === 'cleared'), listed = boxes.filter(d => !cleared.includes(d));
    const others = adding ? [] : devices.filter(d => !clearsBox(d));
    // A Gateway's LAN addresses are how the rig reaches it, so a review that lists a Gateway starts with Delete its LAN
    // addresses unticked; one of RCPs alone starts with it ticked (asked Dec 14, 2026: "when a gateway comes up to reset
    // default it so clearing the lan IPs isn't checked"). The tick can still be changed in the review.
    setupChoices.lans = !listed.some(isGateway);
    const names = list => list.length === 1 ? list[0].name : list.slice(0, -1).map(d => d.name).join(', ') + ' and ' + list.at(-1).name;
    const items = listed.map(d => {
      const busy = deviceBusy(d.id);
      return '<div class="hc-change-item hc-setup-review-item"><input type="checkbox" data-hubble-check data-setup-review="' + esc(d.id) + '" aria-label="' + esc('Clear ' + d.name) + '"' + (busy ? ' disabled' : ' checked') + '>' +
        '<div class="hc-setup-review-lines"><div><strong>' + esc(d.name) + '</strong> <span class="hc-mono hc-muted">' + esc(d.serial + ' · ' + d.base) + '</span></div>' +
        '<div class="hc-setup-review-lines" data-setup-lines="' + esc(d.id) + '">' + setupReviewLines(d).map(line => '<small>' + line + '</small>').join('') + '</div>' + (busy ? '<small class="hc-muted">Busy with a send, so it is left out.</small>' : '') + '</div></div>';
    });
    const notes = [];
    if (cleared.length) notes.push(esc(names(cleared)) + (cleared.length === 1 ? ' is' : ' are') + ' already cleared.');
    if (others.length) notes.push('RIOs aren’t cleared, so ' + (others.length === 1 ? esc(others[0].name) + ' isn’t' : 'they aren’t') + ' listed.');
    if (notes.length) items.push('<div class="hc-change-item"><small>' + notes.join(' ') + '</small></div>');
    if (listed.length) items.push('<div class="hc-change-item"><small>A box that doesn’t answer on its 10.192 address is skipped, and nothing on it changes. What is deleted from a box can’t be undone from Hubble.</small></div>');
    else items.unshift('<div class="hc-change-item"><strong>There are no RCPs or Gateways left to clear</strong></div>');
    const choice = (key, label) => '<label class="hc-setup-choice"><input type="checkbox" data-hubble-check data-hubble-key="clear-choice:' + key + '" data-setup-choice="' + key + '"' + (setupChoices[key] ? ' checked' : '') + '> ' + esc(label) + '</label>';
    const one = adding && listed.length === 1 ? esc(listed[0].name) : '';
    const title = one ? 'Clear ' + one + '?' : adding ? 'Clear the boxes just added?' : 'Clear RCPs and Gateways?';
    const lead = adding ? (one ? one + ' is' : 'They are') + ' on Devices now. Clearing takes off what an earlier job left, over ' + (one ? 'its' : 'each one’s') + ' 10.192 address, which stays.' : 'Each one is cleared over its 10.192 address, which stays.';
    modalLayer.innerHTML = '<section class="hc-modal hc-setup-review" aria-label="' + title + '"><div class="hc-modal-head"><div><h3>' + title + '</h3><p>' + lead + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="cancel-setup-clear" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + (listed.length ? '<div class="hc-change-item hc-setup-choices" role="group" aria-label="What to clear"><strong>What to clear</strong>' + choice('lans', 'Delete its LAN addresses') + choice('wan', 'WAN to Static, no address') + choice('cameras', 'Delete every camera') + '</div>' : '') +
      items.join('') + '</div><div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-setup-clear">' + (adding ? 'Keep ' + (listed.length === 1 ? 'it as it is' : 'them as they are') : 'Cancel') + '</button>' +
      (listed.length ? '<button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-action="confirm-setup-clear"></button>' : '') + '</div></section>';
    openPageDialog();
    icons();
    syncSetupReview();
    return new Promise(done => { setupReview = { done }; });
  }
  function settleSetupReview(result) {
    const review = setupReview;
    if (!review) return;
    setupReview = null;
    closePageDialog();
    review.done(result);
  }
  // Clear RCPs and Gateways… on the Devices toolbar: the ones already here.
  async function reviewSetupClear() {
    const picked = await askSetupClear();
    if (picked) await Promise.all(picked.ids.map(id => clearForSetup(id, picked.choices)));
  }
  function syncSetupReview() {
    const confirm = modalLayer.querySelector('[data-action="confirm-setup-clear"]');
    if (!confirm) return;
    const ids = [...modalLayer.querySelectorAll('[data-setup-review]:checked')].map(box => box.dataset.setupReview);
    const gateways = ids.filter(id => isGateway(device(id))).length, rcps = ids.length - gateways;
    const parts = [...(rcps ? [rcps + (rcps === 1 ? ' RCP' : ' RCPs')] : []), ...(gateways ? [gateways + (gateways === 1 ? ' Gateway' : ' Gateways')] : [])];
    confirm.textContent = parts.length ? 'Clear ' + parts.join(' and ') : 'Clear';
    confirm.disabled = !ids.length || !anySetupChoice();
  }
  // A tick under What to clear changes what each box is said to lose.
  function syncSetupChoices() {
    for (const lines of modalLayer.querySelectorAll('[data-setup-lines]')) { const d = device(lines.dataset.setupLines); if (d) lines.innerHTML = setupReviewLines(d).map(line => '<small>' + line + '</small>').join(''); }
    syncSetupReview();
  }
  function confirmSetupClear() {
    const ids = [...modalLayer.querySelectorAll('[data-setup-review]:checked')].map(box => box.dataset.setupReview);
    settleSetupReview(ids.length && anySetupChoice() ? { ids, choices: { ...setupChoices } } : null);
  }

  // The Sync column says where a clear is, and that it is done until something else is sent.
  const syncMarkupBeforeSetup = deviceSyncMarkup;
  deviceSyncMarkup = function(d) {
    const clear = setupClears.get(d.id);
    if (!clear) return syncMarkupBeforeSetup(d);
    // Hubble's status: a dot and the words, breathing while the clear runs.
    const tones = { running: 'attention', failed: 'failure', done: 'healthy' };
    const mark = (kind, text, title) => '<span class="hc-status" data-hubble-status data-tone="' + tones[kind] + '"' + (kind === 'running' ? ' data-busy' : '') + ' data-hubble-tip="' + esc(title) + '">' + esc(text) + '</span>';
    if (clear.phase === 'cameras') return mark('running', 'Clearing…', 'Deleting its cameras');
    if (clear.phase === 'network') {
      const progress = networkClears[d.id];
      return progress?.total ? mark('running', 'Clearing ' + Math.min(progress.done + 1, progress.total) + '/' + progress.total, 'Clearing its addresses: ' + progress.done + ' of ' + progress.total + ' done') : mark('running', 'Clearing…', 'Clearing its addresses');
    }
    if (clear.phase === 'failed') return mark('failed', 'Not cleared', clear.error || 'It could not be cleared');
    return deviceSyncText(d) === 'In sync' ? mark('done', 'Cleared', 'Cleared of what an earlier job left') : syncMarkupBeforeSetup(d);
  };
  const busyBeforeSetup = deviceBusy;
  deviceBusy = function(id) { return busyBeforeSetup(id) || setupClearRunning(id); };
  const liveStateBeforeSetup = applyLiveState;
  applyLiveState = function(values) {
    if (values?.networkClears && typeof values.networkClears === 'object') { networkClears = values.networkClears; paintDeviceSheet(); }
    return liveStateBeforeSetup(values);
  };
  // A device taken out of the list forgets how its clear went.
  const removeBeforeSetup = removeManagedDevice;
  removeManagedDevice = function(id) { removeBeforeSetup(id); if (!device(id)) setupClears.delete(id); syncBoxClear(); };
  const initializeBeforeSetup = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() { initializeBeforeSetup(); initializeBoxClear(); };
  const paintBeforeBoxClear = paintDeviceSheet;
  paintDeviceSheet = function() { paintBeforeBoxClear(); syncBoxClear(); };

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.action === 'add-and-clear-device') {
      if (deviceAddBusy) return;
      clearOnAdd = true;
      deviceAddBusy = true;
      renderDeviceSheet();
      void addFoundDevice(data.id).catch(error => { console.error('Cyanview:', error); failureToast((results.find(candidate => candidate.id === data.id)?.serial ?? 'The device') + ' could not be added. Press Discover and try again.'); }).finally(() => { clearOnAdd = false; deviceAddBusy = false; renderLans(); });
    }
    else if (data.action === 'review-setup-clear') void reviewSetupClear();
    else if (data.action === 'confirm-setup-clear') confirmSetupClear();
    else if (data.action === 'cancel-setup-clear') settleSetupReview(null);
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && setupReview && !modalLayer.hidden) { event.preventDefault(); event.stopPropagation(); settleSetupReview(null); }
  }, true);
  root.addEventListener('change', event => {
    const element = event.target;
    if (element.dataset?.setupChoice) { setupChoices[element.dataset.setupChoice] = element.checked; syncSetupChoices(); }
    else if (element.dataset?.setupReview) syncSetupReview();
  });
