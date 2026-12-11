  // ── Prep mode (called Setup mode until 0.5.1) ──────────────────────────────────
  // The mode for getting a show ready. It does two things. Devices that aren't here yet can only be added while it is
  // on: from Source type on Camera Configuration, and from Not here yet on the New device row (ui-blank-devices.js).
  // Outside it, picking RIO or RCP for a camera never makes a device (asked for Dec 2, 2026). And, as it always has:
  // While it is on, every RCP and Gateway added to the list is cleared so it can be set up again: its LAN addresses
  // deleted, its WAN left Static with no address, and its cameras deleted, as the band's ticks say. Gateways were
  // left alone until Dec 3, 2026, when a Gateway added in Prep mode kept the 17 cameras of an earlier job. RIOs
  // are left alone, since a RIO reaches its IP cameras through its LAN address, and so is every box's own
  // base address, which the clear goes over. Ones already in the list are cleared from a review.
  // Your own cameras never leave the project: one that was on the box waits under Not sent to be sent again, and
  // one only waiting to be sent to it stays as it was. A clear once took those out of the project (Dec 3, 2026).
  // It starts off each time the page opens and is never saved, so a workspace opened or imported later
  // can't clear anything by itself (asked for Nov 21, 2026).
  let setupMode = false;
  const setupChoices = { lans: true, wan: true, cameras: true };
  // Each RCP cleared or being cleared while this page is open: { phase: 'cameras' | 'network' | 'cleared' | 'failed', error }.
  const setupClears = new Map();
  // What the worker says of each network clear under way: { done, total }.
  let networkClears = {};
  const isRcp = d => d?.kind === 'RCP' || /^CY-RCP-/i.test(String(d?.serial ?? ''));
  const isGateway = d => d?.kind === 'Gateway' || /^CY-(GATEWAY|GWY)-/i.test(String(d?.serial ?? ''));
  const clearsInPrep = d => isRcp(d) || isGateway(d);
  // What Prep mode deletes from a box: everything on it. Your own cameras that were there wait to be sent again.
  const onTheBox = camera => !!(camera.elementKey || camera.createState);
  const setupClearRunning = id => ['cameras', 'network'].includes(setupClears.get(id)?.phase);
  const anySetupChoice = () => setupChoices.lans || setupChoices.wan || setupChoices.cameras;
  const insideFactoryNetwork = value => plainAddress(value).startsWith('10.192.');

  let setupModeSwitch = null, setupChoicesPopover = null, setupBand = null;
  function setSetupMode(on) {
    if (on === setupMode) return;
    setupMode = on;
    syncSetupMode();
    // Not here yet on the New device row, and what Source type does, follow the mode.
    renderLans();
    renderCameras();
    toast(on ? 'Prep mode on · RCPs and Gateways you add are cleared' : 'Prep mode off');
    // Turning Prep mode on shows its choices at once, as before; the chevron beside the switch closes and opens them.
    if (on && setupChoicesPopover && !setupChoicesPopover.isOpen()) setupChoicesPopover.open();
  }
  function initializeSetupMode() {
    $('send-mode-control').insertAdjacentHTML('beforebegin', '<div class="hc-send-control hc-setup-mode-control" data-hubble-group><span class="cv-control-slot" data-slot="prep-mode"></span>' +
      '<button type="button" class="cv-prep-options" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="prep-options" data-action="prep-options" aria-label="Prep mode choices" data-hubble-tip="Prep mode choices">' + icon('chevron-down') + '</button></div>');
    void hubbleSwitch({ root: root.querySelector('[data-slot="prep-mode"]'), label: 'Prep mode', layout: 'inline', getState: () => ({ checked: setupMode }), onCheckedChange: setSetupMode }).then(mounted => { setupModeSwitch = mounted; });
    const choice = (key, label) => '<label class="hc-setup-choice"><input type="checkbox" data-hubble-check data-hubble-key="prep-choice:' + key + '" data-setup-choice="' + key + '" checked> ' + esc(label) + '</label>';
    const band = document.createElement('div');
    band.className = 'hc-setup-band';
    band.dataset.role = 'setup-band';
    band.innerHTML = '<strong data-hubble-popover-title>Prep mode</strong><span data-hubble-popover-text data-role="setup-band-text">Every RCP and Gateway you add is cleared as soon as Hubble reaches it:</span>' +
      choice('lans', 'Delete its LAN addresses') + choice('wan', 'WAN to Static, no address') + choice('cameras', 'Delete every camera') +
      '<span data-hubble-popover-text class="hc-setup-note">RIOs, and each box’s 10.192 address, are never touched. Your own cameras stay in Camera Configuration.</span>' +
      '<button type="button" data-hubble-button="other" data-hubble-key="review-setup-clear" data-action="review-setup-clear">Clear the RCPs and Gateways already here</button>';
    setupBand = band;
    setupChoicesPopover = mountPopover({ anchor: action('prep-options'), body: band, label: 'Prep mode choices', align: 'end' });
    explainDisabled(action('prep-options'), () => 'Prep mode is off. Turn it on to see its choices');
    syncSetupMode();
  }
  function syncSetupMode() {
    setupModeSwitch?.refresh();
    const options = action('prep-options');
    if (!options) return;
    if (options.disabled !== !setupMode) options.disabled = !setupMode;
    if (!setupMode && setupChoicesPopover?.isOpen()) setupChoicesPopover.close();
    const band = setupBand;
    setText(band.querySelector('[data-role="setup-band-text"]'), anySetupChoice() ? 'Every RCP and Gateway you add is cleared as soon as Hubble reaches it:' : 'Nothing is ticked, so RCPs and Gateways you add are left as they are:');
    band.querySelector('[data-action="review-setup-clear"]').disabled = !anySetupChoice();
  }

  // A clear runs the camera part the way Clear all does, then the network part in the worker.
  async function clearForSetup(id, choices = { ...setupChoices }) {
    const d = device(id);
    if (!d || !clearsInPrep(d) || setupClearRunning(id)) return;
    if (!moduleBridge || moduleBridge.preview) { toast('Prep mode clears RCPs and Gateways only when Hubble is connected to them'); return; }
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
      toast((device(id)?.name || d.name) + ' cleared for setup' + (deleted ? ' · ' + deleted + (deleted === 1 ? ' camera' : ' cameras') + ' deleted' : '') + (waiting.length ? ' · ' + cameraNumbersLabel(waiting) + (waiting.length === 1 ? ' waits' : ' wait') + ' under Not sent' : ''));
    } catch (error) {
      const reason = error?.message || 'it could not be cleared';
      setupClears.set(id, { phase: 'failed', error: reason });
      toast((device(id)?.name || d.name) + ': ' + reason);
    } finally {
      delete networkClears[id];
      routeTreeMemo = null;
      renderLans();
      renderCameras();
      syncSetupMode();
      remember();
    }
  }

  // RCPs and Gateways added while Prep mode is on are cleared once they are in the list. Nothing else is added meanwhile:
  // the search for the rest of a rig used to bring the other RCPs in by itself right after the first was added,
  // and those were never cleared, though to whoever was adding them they had been added in Setup mode (Nov 23, 2026).
  // It looks again after the next Refresh all or add once Setup mode is off.
  const findRigBeforeSetup = findRig;
  findRig = async function() { if (!setupMode) return findRigBeforeSetup(); };
  const addBeforeSetup = addLiveResults;
  addLiveResults = async function() {
    const before = new Set(devices.map(d => d.id));
    await addBeforeSetup();
    syncSetupMode();
    if (!setupMode || !anySetupChoice()) return;
    const added = devices.filter(d => !before.has(d.id) && clearsInPrep(d)).map(d => d.id);
    await Promise.all(added.map(id => clearForSetup(id)));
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
      lines.push('Cameras: ' + (going.length ? 'deletes ' + listed + '.' : 'none to delete.') + (own.length ? ' Your ' + esc(cameraNumbersLabel(own)) + (own.length === 1 ? ' stays' : ' stay') + ' in Camera Configuration and ' + (own.length === 1 ? 'waits' : 'wait') + ' under Not sent.' : ''));
    }
    if (d.online === false) lines.push('<span class="hc-error-text">' + esc(d.name) + ' reads Offline, so it will probably be skipped.</span>');
    return lines;
  }
  function reviewSetupClear() {
    const boxes = orderedDevices().filter(clearsInPrep), cleared = boxes.filter(d => setupClears.get(d.id)?.phase === 'cleared'), listed = boxes.filter(d => !cleared.includes(d));
    const others = devices.filter(d => !clearsInPrep(d));
    const names = list => list.length === 1 ? list[0].name : list.slice(0, -1).map(d => d.name).join(', ') + ' and ' + list.at(-1).name;
    const items = listed.map(d => {
      const busy = deviceBusy(d.id);
      return '<div class="hc-change-item hc-setup-review-item"><input type="checkbox" data-hubble-check data-setup-review="' + esc(d.id) + '" aria-label="' + esc('Clear ' + d.name) + '"' + (busy ? ' disabled' : ' checked') + '>' +
        '<div class="hc-setup-review-lines"><div><strong>' + esc(d.name) + '</strong> <span class="hc-mono hc-muted">' + esc(d.serial + ' · ' + d.base) + '</span></div>' +
        setupReviewLines(d).map(line => '<small>' + line + '</small>').join('') + (busy ? '<small class="hc-muted">Busy with a send, so it is left out.</small>' : '') + '</div></div>';
    });
    const notes = [];
    if (cleared.length) notes.push(esc(names(cleared)) + (cleared.length === 1 ? ' is' : ' are') + ' already cleared.');
    if (others.length) notes.push('RIOs aren’t cleared, so ' + (others.length === 1 ? esc(others[0].name) + ' isn’t' : 'they aren’t') + ' listed.');
    if (notes.length) items.push('<div class="hc-change-item"><small>' + notes.join(' ') + '</small></div>');
    if (listed.length) items.push('<div class="hc-change-item"><small>A box that doesn’t answer on its 10.192 address is skipped, and nothing on it changes. What is deleted from a box can’t be undone from Hubble.</small></div>');
    else items.unshift('<div class="hc-change-item"><strong>There are no RCPs or Gateways left to clear</strong></div>');
    modalLayer.innerHTML = '<section class="hc-modal hc-setup-review" aria-label="Clear the RCPs and Gateways already here"><div class="hc-modal-head"><div><h3>Clear the RCPs and Gateways already here?</h3><p>Each one is cleared over its 10.192 address, which stays.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + items.join('') + '</div><div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button>' +
      (listed.length ? '<button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-action="confirm-setup-clear"></button>' : '') + '</div></section>';
    openPageDialog();
    icons();
    syncSetupReview();
    modalLayer.querySelector('.hc-modal-foot [data-action="close-modal"]').focus();
  }
  function syncSetupReview() {
    const confirm = modalLayer.querySelector('[data-action="confirm-setup-clear"]');
    if (!confirm) return;
    const ids = [...modalLayer.querySelectorAll('[data-setup-review]:checked')].map(box => box.dataset.setupReview);
    const gateways = ids.filter(id => isGateway(device(id))).length, rcps = ids.length - gateways;
    const parts = [...(rcps ? [rcps + (rcps === 1 ? ' RCP' : ' RCPs')] : []), ...(gateways ? [gateways + (gateways === 1 ? ' Gateway' : ' Gateways')] : [])];
    confirm.textContent = parts.length ? 'Clear ' + parts.join(' and ') : 'Clear';
    confirm.disabled = !ids.length;
  }
  function confirmSetupClear() {
    const ids = [...modalLayer.querySelectorAll('[data-setup-review]:checked')].map(box => box.dataset.setupReview);
    closePageDialog();
    void Promise.all(ids.map(id => clearForSetup(id)));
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
    return deviceSyncText(d) === 'In sync' ? mark('done', 'Cleared', 'Cleared for setup') : syncMarkupBeforeSetup(d);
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
  removeManagedDevice = function(id) { removeBeforeSetup(id); if (!device(id)) setupClears.delete(id); syncSetupMode(); };
  const initializeBeforeSetup = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() { initializeBeforeSetup(); initializeSetupMode(); };

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.action === 'review-setup-clear') reviewSetupClear();
    else if (data.action === 'confirm-setup-clear') confirmSetupClear();
  });
  root.addEventListener('change', event => {
    const element = event.target;
    if (element.dataset?.setupChoice) { setupChoices[element.dataset.setupChoice] = element.checked; syncSetupMode(); }
    else if (element.dataset?.setupReview) syncSetupReview();
  });
