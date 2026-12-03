  // ── The page drawn to Hubble's module page guide ─────────────────────────────────────────────────
  // Dec 3, 2026, the user: "style everything as in the guide". The header holds the module's icon, its
  // name and line, the page-wide settings, a status and Setup tour. Each tab has one toolbar strip (add
  // and count, then the commands that reach the controllers, then how the sheet looks) and its work area
  // below, edge to edge. Prep mode is Hubble's switch, every two- or three-way choice Hubble's segmented
  // control, the camera count Hubble's stepper, every list a plain select (which opens Hubble's list),
  // every tick Hubble's checkmark, and messages Hubble's toast. Each Hubble control here drives the
  // page's own one underneath, which stays out of sight, so what a choice does is unchanged. On a Hubble
  // without its controls the page's own stay in view.
  const guideMirrors = [];
  /** Hubble's segmented control in place of one of the page's own segments, kept in step with it. */
  async function mirrorSegment(group, label, layout = 'inline') {
    if (!group || group.dataset.guideMirror) return;
    group.dataset.guideMirror = 'pending';
    const buttons = () => [...group.querySelectorAll('button')];
    const valueOf = button => button.dataset.mode ?? button.dataset.view ?? button.dataset.remiView ?? button.textContent.trim();
    const lit = () => buttons().find(button => button.getAttribute('aria-pressed') === 'true') ?? buttons()[0];
    const slot = document.createElement('span');
    slot.className = 'cv-control-slot cv-mirror';
    group.before(slot);
    const mounted = await mountHubbleControl('segmented', { root: slot, label, layout,
      getState: () => ({ value: valueOf(lit()), disabled: buttons().every(button => button.disabled), options: buttons().map(button => ({ value: valueOf(button), label: button.textContent.trim() })) }),
      onValueChange: value => { buttons().find(button => valueOf(button) === value)?.click(); queueMicrotask(() => mounted?.refresh()); } });
    if (!mounted) { slot.remove(); delete group.dataset.guideMirror; return; }
    group.dataset.guideMirror = 'on';
    group.classList.add('cv-mirrored');
    group.closest('.hc-send-control')?.querySelector(':scope > .hc-muted')?.classList.add('cv-mirrored');
    new MutationObserver(() => mounted.refresh()).observe(group, { attributes: true, subtree: true, attributeFilter: ['aria-pressed', 'disabled'] });
    guideMirrors.push(mounted);
  }
  // Source type on Camera Configuration (Master, RCP, RIO) is Hubble's segmented control in its cell layout, on a
  // Hubble that has it (module-controls-cell-v1). The sheet draws a cell again for every change, so each camera keeps
  // its one control and the new cell takes it in the same frame: the page's own buttons never show in between.
  const sourceTypeMirrors = new Map();
  function mirrorSourceTypeCells() {
    if (!hubbleControlsAvailable() || !hubbleCellLayout()) return;
    const drawn = new Set();
    for (const group of root.querySelectorAll('.hc-source-type-switch')) {
      const rowId = group.querySelector('[data-row]')?.dataset.row;
      if (!rowId) continue;
      drawn.add(rowId);
      const known = sourceTypeMirrors.get(rowId);
      if (known?.group === group) continue;
      group.classList.add('cv-mirrored');
      if (known) {
        known.group = group;
        group.before(known.slot);
        known.slot.title = group.title || '';
        known.control?.refresh();
        continue;
      }
      const entry = { group, slot: document.createElement('span'), control: null };
      entry.slot.className = 'cv-control-slot cv-mirror cv-cell-mirror';
      entry.slot.title = group.title || '';
      group.before(entry.slot);
      sourceTypeMirrors.set(rowId, entry);
      const buttons = () => [...entry.group.querySelectorAll('button')];
      void mountHubbleControl('segmented', { root: entry.slot, label: 'Source type', layout: 'cell',
        getState: () => ({ value: buttons().find(button => button.getAttribute('aria-pressed') === 'true')?.dataset.sourceType ?? '', disabled: buttons().every(button => button.disabled), options: buttons().map(button => ({ value: button.dataset.sourceType, label: button.textContent.trim() })) }),
        onValueChange: value => buttons().find(button => button.dataset.sourceType === value)?.click() })
        .then(control => {
          if (control && sourceTypeMirrors.get(rowId) === entry) { entry.control = control; return; }
          control?.dispose?.();
          // No Hubble control after all: the page's own buttons come back.
          entry.group.classList.remove('cv-mirrored');
          entry.slot.remove();
          if (sourceTypeMirrors.get(rowId) === entry) sourceTypeMirrors.delete(rowId);
        });
    }
    for (const [rowId, entry] of sourceTypeMirrors) if (!drawn.has(rowId)) { entry.control?.dispose?.(); entry.slot.remove(); sourceTypeMirrors.delete(rowId); }
  }
  const drawsSourceType = node => node.nodeType === 1 && (node.matches('.hc-source-type-switch') || !!node.querySelector('.hc-source-type-switch'));
  if (hubbleCellLayout()) new MutationObserver(records => {
    if (records.some(record => [...record.addedNodes].some(drawsSourceType))) mirrorSourceTypeCells();
  }).observe(root, { childList: true, subtree: true });
  /** Hubble's On/Off switch for Prep mode, driving the page's Off / On buttons. */
  async function mirrorPrepMode() {
    const group = root.querySelector('.hc-setup-mode-control .hc-segment');
    if (!group || group.dataset.guideMirror) return;
    group.dataset.guideMirror = 'pending';
    const on = () => group.querySelector('[data-mode="on"]')?.getAttribute('aria-pressed') === 'true';
    const slot = document.createElement('span');
    slot.className = 'cv-control-slot cv-mirror';
    group.before(slot);
    const mounted = await mountHubbleControl('switch', { root: slot, label: 'Prep mode', layout: 'inline', getState: () => ({ checked: on() }),
      onCheckedChange: checked => { group.querySelector('[data-mode="' + (checked ? 'on' : 'off') + '"]')?.click(); if (checked) root.querySelector('[data-role="setup-band"]')?.classList.remove('cv-band-closed'); queueMicrotask(() => mounted?.refresh()); } });
    if (!mounted) { slot.remove(); delete group.dataset.guideMirror; return; }
    group.classList.add('cv-mirrored');
    group.closest('.hc-send-control')?.querySelector(':scope > .hc-muted')?.classList.add('cv-mirrored');
    new MutationObserver(() => mounted.refresh()).observe(group, { attributes: true, subtree: true, attributeFilter: ['aria-pressed'] });
    guideMirrors.push(mounted);
  }
  /** Hubble's stepper for a sheet's camera count, driving the page's own count box. */
  async function mirrorCameraCount(control) {
    if (!control || control.dataset.guideMirror) return;
    control.dataset.guideMirror = 'pending';
    const sheetId = control.dataset.cameraCount, slot = document.createElement('span');
    slot.className = 'cv-control-slot cv-mirror';
    control.before(slot);
    const mounted = await mountHubbleControl('stepper', { root: slot, label: 'Cameras', layout: 'inline',
      getState: () => ({ value: countedCameras(sheetId).length, min: 0, max: Math.max(countedCameras(sheetId).length, cameraCountLimit), step: 1 }),
      onValueChange: value => { setCameraCount(sheetId, value); queueMicrotask(() => mounted?.refresh()); } });
    if (!mounted) { slot.remove(); delete control.dataset.guideMirror; return; }
    control.classList.add('cv-mirrored');
    control.parentElement?.querySelector(':scope > .hc-count-hint')?.classList.add('cv-mirrored');
    guideMirrors.push(mounted);
  }
  const refreshGuideMirrors = () => { for (const mounted of guideMirrors) mounted.refresh?.(); };

  /** Turns a tab's own tool row into its one toolbar strip, moving in what sat in the rows above and below it. */
  function makeStrip(strip, { from = [], end = [] } = {}) {
    if (!strip || strip.classList.contains('cv-strip')) return strip;
    strip.classList.add('cv-strip', 'hc-toolbar');
    const spacer = strip.querySelector(':scope > .hc-right');
    for (const element of from) { if (!element) continue; if (spacer) spacer.before(element); else strip.append(element); }
    for (const element of end) if (element) strip.append(element);
    return strip;
  }
  const hideAll = (...elements) => { for (const element of elements) element?.classList.add('cv-guide-hidden'); };
  function arrangeToolbars() {
    // Devices: the scan row is the strip; the title row's buttons and the row of view options join it.
    const devices = root.querySelector('#hc-devices');
    if (devices) {
      const title = devices.querySelector(':scope > .hc-toolbar'), secondary = devices.querySelector(':scope > .hc-toolbar-secondary');
      const strip = devices.querySelector('[data-role="device-sheet-group"] > .hc-controller-tools');
      makeStrip(strip, { from: title ? [...title.querySelectorAll(':scope > button')] : [], end: secondary ? [...secondary.children] : [] });
      hideAll(title, secondary, devices.querySelector(':scope > .hc-panel-foot'));
    }
    // Camera Configuration and REMI Matrix: their sheet's tool row is the strip, and the title row's buttons join it.
    for (const [panelId, group] of [['hc-setup', 'setup-group'], ['hc-assignment', 'assignment-group']]) {
      const panel = root.querySelector('#' + panelId);
      if (!panel) continue;
      const title = panel.querySelector(':scope > .hc-toolbar');
      const strip = panel.querySelector('[data-role="' + group + '"] > .hc-controller-tools');
      makeStrip(strip, { from: title ? [...title.children].filter(child => !child.classList.contains('hc-toolbar-title')) : [] });
      hideAll(title, panel.querySelector(':scope > .hc-mode-note'), panel.querySelector(':scope > .hc-panel-foot'));
      // Clear workspace acts on the cameras, so it sits with the commands, not with how the sheet looks.
      const clear = strip?.querySelector('[data-action="clear-workspace"]'), spacer = strip?.querySelector(':scope > .hc-right');
      if (clear && spacer) spacer.before(clear);
      // Numbers used twice comes and goes, so it leads the group held to the right edge: appearing moves nothing, and
      // its list opens over the middle of the sheet, not over the names.
      const conflicts = strip?.querySelector('.hc-conflict-chip');
      if (conflicts && spacer) spacer.prepend(conflicts);
      for (const segment of strip?.querySelectorAll('.hc-segment') ?? []) void mirrorSegment(segment, segment.classList.contains('hc-remi-view') ? 'View' : 'Layout');
      for (const count of strip?.querySelectorAll('[data-camera-count]') ?? []) void mirrorCameraCount(count);
    }
    // The other tabs keep their toolbar row, drawn as the strip with no title.
    for (const id of ['hc-cameras', 'hc-firmware', 'hc-projects', 'hc-defaults']) {
      const panel = root.querySelector('#' + id), toolbar = panel?.querySelector(':scope > .hc-toolbar');
      if (!toolbar) continue;
      toolbar.classList.add('cv-strip');
      for (const segment of toolbar.querySelectorAll('.hc-segment')) void mirrorSegment(segment, 'View');
      hideAll(panel.querySelector(':scope > .hc-panel-foot'), panel.querySelector(':scope > .hc-mode-note'));
    }
    // Firmware's file name sits beside Choose file, in a place of its own.
    const firmware = root.querySelector('#hc-firmware');
    if (firmware) {
      const name = firmware.querySelector('[data-role="fw-file-name"]');
      firmware.querySelector('[data-action="fw-choose"]')?.after(name ?? '');
      name?.classList.add('cv-file-name');
      hideAll(firmware.querySelector(':scope > .hc-scan-status'));
    }
    // Defaults' only command is in its form; its strip would be empty.
    hideAll(root.querySelector('#hc-defaults > .hc-toolbar'));
  }
  // Refresh all reaches every controller, so it sits with the commands in the strip of whichever tab is open.
  const refreshAllButton = () => root.querySelector('[data-action="refresh-all"]');
  function placeRefreshAll() {
    const button = refreshAllButton();
    if (!button) return;
    const panel = [...root.querySelectorAll('.hc-panel')].find(element => !element.hidden);
    const strip = panel && ['hc-devices', 'hc-setup', 'hc-assignment', 'hc-cameras', 'hc-panel-settings', 'hc-firmware'].includes(panel.id) ? panel.querySelector('.cv-strip') : null;
    if (!strip) { button.classList.add('cv-guide-hidden'); return; }
    button.classList.remove('cv-guide-hidden');
    const toggle = strip.querySelector('[data-action="toggle-pending-sends"]');
    if (toggle && button.nextElementSibling !== toggle) toggle.before(button);
    else if (!toggle && button.parentElement !== strip) strip.append(button);
  }
  function arrangeHeader() {
    const header = root.querySelector('.hc-module-header');
    if (!header || header.dataset.guide) return;
    header.dataset.guide = 'on';
    const title = header.querySelector('.hc-module-title'), heading = title?.querySelector('h2');
    if (heading) { const h1 = document.createElement('h1'); h1.textContent = heading.textContent; heading.replaceWith(h1); }
    title?.insertAdjacentHTML('beforebegin', '<svg class="cv-app-icon" viewBox="0 0 24 24" aria-hidden="true"><line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/></svg>');
    // Simulated marks the page beside its name, so the header's one line keeps room for everything else.
    const pill = header.querySelector('.cv-simulated-pill');
    if (pill && title) title.querySelector('h1')?.after(pill);
    // Prep mode's choices float under its switch, from a button beside it, so turning it on moves nothing.
    const prep = header.querySelector('.hc-setup-mode-control');
    if (prep && !prep.querySelector('[data-action="prep-options"]')) {
      prep.insertAdjacentHTML('beforeend', '<button type="button" class="cv-quiet cv-prep-options" data-action="prep-options" aria-label="Prep mode choices" title="Prep mode choices">' + icon('chevron-down') + '</button>');
      icons();
    }
    void mirrorPrepMode();
    void mirrorSegment(header.querySelector('.hc-send-control:not(.hc-setup-mode-control):not(.hc-master-control):not(.hc-project-control) .hc-segment'), 'Send mode');
  }
  // What a status line says: how many of the controllers answer, as the guide's header status does.
  const syncSummaryBeforeGuide = syncSummary;
  syncSummary = function(...args) {
    const result = syncSummaryBeforeGuide(...args);
    const live = $('live-summary');
    if (live) { const online = devices.filter(d => d.online).length, text = online + ' of ' + devices.length + (devices.length === 1 ? ' device online' : ' devices online') + uncheckedCount(devices, ' · '); if (live.textContent !== text) live.textContent = text; }
    const band = $('setup-band'), options = action('prep-options');
    if (options) options.disabled = !band || band.hidden;
    return result;
  };
  // Messages are Hubble's fading toast. The page's own line still holds the words, out of sight.
  const toastBeforeGuide = toast;
  toast = function(message) {
    toastBeforeGuide(message);
    if (!hubbleControlsAvailable()) return;
    $('toast')?.classList.add('cv-visually-hidden');
    // A refusal or a failure is red; news, such as Prep mode turning on, isn't.
    const failed = /couldn’t|could not|can’t|cannot|^not |^no |^there is no|^nothing was|failed|refused|error|invalid|is offline|unavailable|didn’t|wasn’t/i.test(String(message));
    void hubbleToast({ kind: failed ? 'failure' : 'info', title: String(message) }).catch(() => $('toast')?.classList.remove('cv-visually-hidden'));
  };
  const renderCamerasBeforeGuide = renderCameras;
  renderCameras = function(...args) { const drawn = renderCamerasBeforeGuide(...args); refreshGuideMirrors(); return drawn; };
  function initializeGuideLayout() {
    root.querySelector('#cyanview-design .hc-window, .hc-window')?.classList.add('cv-guide');
    root.classList.add('cv-guide-page');
    arrangeHeader();
    arrangeToolbars();
    placeRefreshAll();
    new MutationObserver(placeRefreshAll).observe(root.querySelector('.hc-tabs'), { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    root.addEventListener('click', event => {
      if (event.target.closest('[data-action="prep-options"]')) root.querySelector('[data-role="setup-band"]')?.classList.toggle('cv-band-closed');
      else if (!event.target.closest('[data-role="setup-band"], [data-action="setup-mode"], .cv-mirror')) root.querySelector('[data-role="setup-band"]:not([hidden])')?.classList.add('cv-band-closed');
    });
    mirrorSourceTypeCells();
  }
  const initializeFirmwareBeforeGuide = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeGuide(); initializeGuideLayout(); };
