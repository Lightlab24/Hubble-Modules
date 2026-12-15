  // Saved devices, kept with the workspace's configuration so they go into its exports. They hold every
  // controller ever added. Discover checks the ones that aren't in the list before anything else and lists
  // them straight away. Camera logins moved to the Defaults tab in 0.1.105 (ui-defaults.js).
  let savedDevices = null, savedScan = null, savedPopover = null;
  const savedKey = serial => String(serial ?? '').toUpperCase();
  const savedSerial = serial => /^CY-[A-Z0-9-]+$/i.test(String(serial ?? '')) && String(serial).length <= 64;
  const shortText = value => String(value ?? '').slice(0, 160);

  function restoreSavedLists(plan) {
    // A workspace saved before Saved devices existed starts from the devices in it.
    savedDevices = Array.isArray(plan?.savedDevices) ? plan.savedDevices.filter(item => savedSerial(item.serial)).map(item => ({ serial: item.serial, kind: item.kind, base: item.base, address: item.address })) : null;
  }
  // Every device in the list is on the saved list, by serial, with its addresses. Its name isn't
  // kept: a device is named for the job it is on, and that changes from one job to the next.
  function savedDeviceList() {
    const list = (savedDevices ?? []).filter(item => savedSerial(item.serial)).map(item => ({ ...item }));
    for (const d of devices) {
      if (!savedSerial(d.serial)) continue;
      const entry = { serial: String(d.serial), kind: String(d.kind || '').slice(0, 32), base: ipv4(d.base || '') ? d.base : '', address: ipv4(d.address || '') ? d.address : '' };
      if (!entry.base && !entry.address) continue;
      const at = list.findIndex(item => savedKey(item.serial) === savedKey(d.serial));
      if (at >= 0) list[at] = entry; else list.push(entry);
    }
    const managed = new Set(devices.map(d => savedKey(d.serial)));
    while (list.length > 256) { const oldest = list.findIndex(item => !managed.has(savedKey(item.serial))); if (oldest < 0) break; list.splice(oldest, 1); }
    savedDevices = list;
    return list.map(item => ({ serial: item.serial, kind: item.kind, base: item.base, address: item.address }));
  }
  const savedNotInList = () => savedDeviceList().filter(item => !devices.some(d => savedKey(d.serial) === savedKey(item.serial)));

  // ----- Saved devices -----
  function savedDevicesButton() { return '<button type="button" class="hc-saved-devices-button" data-hubble-button="quiet" data-hubble-key="saved-devices" data-hubble-count="0" data-action="toggle-saved-devices">' + icon('bookmark') + 'Saved devices</button>'; }
  function paintSavedDevicesButton() { setAttr(action('toggle-saved-devices'), 'data-hubble-count', savedDeviceList().length); }
  function savedDevicesMarkup() {
    const managed = new Set(devices.map(d => savedKey(d.serial)));
    const checks = new Map(savedSearchRows().map(row => [savedKey(row.item.serial), row]));
    const checkText = row => !row ? '' : row.candidate ? 'Found · add it on the sheet' : { checking: 'Checking…', missing: 'Didn’t answer', found: 'Found' }[row.state] ?? '';
    const rows = savedDeviceList().map(item => {
      const inList = managed.has(savedKey(item.serial)), name = item.serial, check = inList ? null : checks.get(savedKey(item.serial));
      return '<tr data-saved-device="' + esc(item.serial) + '"' + (check ? ' data-saved-state="' + esc(check.candidate ? 'found' : check.state) + '"' : '') + '><td>' + esc(item.serial) + '</td><td data-hubble-table-cell="secondary">' + esc(item.kind) + '</td><td data-hubble-table-cell="secondary">' + esc(item.address || item.base) + '</td>' +
        '<td data-hubble-table-cell="secondary" data-saved-check>' + (inList ? 'In this sheet' : esc(checkText(check))) + '</td>' +
        '<td class="hc-list-remove"><button type="button" class="hc-row-remove-button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="forget:' + esc(item.serial) + '" data-action="forget-saved-device" data-serial="' + esc(item.serial) + '" aria-label="Forget ' + esc(name) + '" data-hubble-tip="' + (inList ? 'Remove ' + esc(name) + ' from the sheet first' : 'Forget ' + esc(name) + '. Nothing changes on the device.') + '"' + (inList ? ' disabled' : '') + '>' + icon('trash-2') + '</button></td></tr>';
    }).join('');
    return '<strong data-hubble-popover-title>Saved devices</strong>' +
      '<span data-hubble-popover-text>Every device you add is saved here by its serial. Discover checks these first, whichever network you pick. One that answers is listed on the sheet to add; one that doesn’t stays here.</span>' +
      '<table data-hubble-table class="hc-list-table" aria-label="Saved devices"><thead><tr><th scope="col">Serial</th><th scope="col">Type</th><th scope="col">Address</th><th scope="col">Check</th><th scope="col"><span class="hc-visually-hidden">Forget</span></th></tr></thead><tbody>' + (rows || '<tr data-hubble-table-empty><td colspan="5">No saved devices yet. Every device you add is saved here.</td></tr>') + '</tbody></table>' +
      '<span data-hubble-popover-text>Forget removes a device from this list only. Nothing changes on the device.</span>';
  }
  function forgetSavedDevice(serial) {
    if (devices.some(d => savedKey(d.serial) === savedKey(serial))) return;
    savedDevices = savedDeviceList().filter(item => savedKey(item.serial) !== savedKey(serial));
    renderSavedPopover();
    renderDeviceSheet();
    paintSavedDevicesButton();
    remember();
  }
  // The saved devices a search lists first, each with how its check went.
  function savedSearchRows() {
    if (!savedScan) return [];
    return savedNotInList().map(item => {
      const candidate = results.find(found => savedKey(found.serial) === savedKey(item.serial));
      const reported = savedScan.checks.get(savedKey(item.serial));
      const state = candidate ? 'found' : reported === 'missing' ? 'missing' : savedScan.state === 'scanning' ? 'checking' : reported === 'found' ? 'found' : 'unchecked';
      return { item, candidate, state };
    });
  }
  function savedSearchRowMarkup({ item, candidate, state }, span, restGap = '') {
    // A saved device that answers shows the name it has now.
    const name = candidate?.name || item.serial, address = candidate ? candidate.base || candidate.address : item.address || item.base;
    const status = state === 'found' ? '<span data-hubble-tag data-tone="healthy">Found</span>' : '<span class="hc-muted">' + (state === 'checking' ? 'Checking…' : state === 'missing' ? 'Not found' : 'Not checked') + '</span>';
    // Use as… too, as beside any found device: a saved box can go on a camera, or take another's place (0.6.16).
    const last = state === 'found' && candidate ? '<button type="button" class="hc-primary hc-add-found" data-hubble-button="other" data-action="add-found-device" data-id="' + esc(candidate.id) + '" aria-label="Add ' + esc(name) + '"' + (deviceAddBusy ? ' disabled' : '') + '>' + icon('plus') + 'Add</button>' + addAndClearButton(candidate) + blankUseAs(candidate)
      : state === 'missing' ? '<span class="hc-muted">Didn’t answer · stays on the saved list</span>' : '';
    return '<tr class="hc-device-found hc-device-saved" data-device-found="' + esc(candidate?.id ?? item.serial) + '" data-device-saved="' + esc(item.serial) + '" data-saved-state="' + state + '"><td' + deviceFrozen({ id: 'row' }) + '><span class="hc-muted" data-hubble-tip="Saved device">' + icon('bookmark') + '</span></td><td' + deviceFrozen({ id: 'name' }) + '>' + (candidate ? esc(name) : '<span class="hc-muted">Saved device</span>') + '</td><td' + deviceFrozen({ id: 'remove' }) + '></td>' + deviceFoundCells({ type: '<span class="hc-muted">' + esc(item.kind) + '</span>', serial: '<span class="hc-mono hc-muted">' + esc(item.serial) + '</span>', status, base: '<span class="hc-mono hc-muted">' + esc(address) + '</span>' }) + (restGap ?? '') + '<td colspan="' + span + '">' + last + '</td></tr>';
  }
  const startLiveScanBeforeSaved = startLiveScan;
  startLiveScan = function() {
    const range = $('scan-range').value === 'custom' ? $('custom-range').value.trim() : $('scan-range').value;
    // Saved devices says Checking at once, before the first word back from the search.
    if (range) { savedScan = { id: '', state: 'scanning', checks: new Map() }; renderSavedPopover(); }
    return startLiveScanBeforeSaved();
  };
  const applyLiveStateBeforeSaved = applyLiveState;
  applyLiveState = function(values) {
    const scan = values?.discovery;
    let changed = false;
    if (scan && Array.isArray(scan.saved)) {
      const next = { id: scan.id, state: scan.state, checks: new Map(scan.saved.map(item => [savedKey(item.serial), item.state])) };
      changed = JSON.stringify([savedScan?.id, savedScan?.state, [...(savedScan?.checks ?? [])]]) !== JSON.stringify([next.id, next.state, [...next.checks]]);
      savedScan = next;
    }
    const applied = applyLiveStateBeforeSaved(values);
    // Saved devices, open, says how each check is going.
    if (changed) renderSavedPopover();
    return applied;
  };

  // ----- The Saved devices pop-up: Hubble's popover under its button -----
  function renderSavedPopover() {
    if (!savedPopover?.isOpen()) return;
    const body = savedPopover.body, focused = document.activeElement, key = body.contains(focused) ? focused.dataset.hubbleKey : '';
    const markup = savedDevicesMarkup();
    if (body.dataset.painted === markup) return;
    body.innerHTML = markup;
    body.dataset.painted = markup;
    icons();
    if (key) [...body.querySelectorAll('[data-hubble-key]')].find(element => element.dataset.hubbleKey === key)?.focus({ preventScroll: true });
  }
  const initializeBeforeSavedLists = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() {
    initializeBeforeSavedLists();
    action('stop-scan')?.insertAdjacentHTML('afterend', savedDevicesButton());
    const body = document.createElement('div');
    body.className = 'hc-list-popover';
    body.dataset.role = 'saved-devices';
    savedPopover = Object.assign(mountPopover({ anchor: action('toggle-saved-devices'), body, label: 'Saved devices', onOpen: () => { delete body.dataset.painted; renderSavedPopover(); } }), { body });
    // A popover's width is the page's to set (Hubble's is 260px): Saved devices is a table as wide as it was before the kit.
    savedPopover.element.style.width = 'min(640px, calc(100vw - 16px))';
    paintSavedDevicesButton();
    icons();
  };
  const renderLansBeforeSavedLists = renderLans;
  // Live updates redraw the sheet often, so the device list follows them.
  renderLans = function(...args) { const drawn = renderLansBeforeSavedLists(...args); paintSavedDevicesButton(); renderSavedPopover(); return drawn; };

  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="forget-saved-device"]');
    if (button) forgetSavedDevice(button.dataset.serial);
  });
