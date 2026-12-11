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
  /** Hubble's On/Off switch for Auto add, driving the page's own tick (DESIGN.md: on or off is a switch). */
  let autoAddMirror = null;
  async function mirrorAutoAdd() {
    const label = root.querySelector('.hc-master-auto'), box = label?.querySelector('[data-role="master-auto"]');
    if (!box || label.dataset.guideMirror) return;
    label.dataset.guideMirror = 'pending';
    const slot = document.createElement('span');
    slot.className = 'cv-control-slot cv-mirror cv-auto-add';
    if (label.dataset.tip) slot.dataset.tip = label.dataset.tip;
    label.before(slot);
    const mounted = await mountHubbleControl('switch', { root: slot, label: 'Auto add', layout: 'inline', getState: () => ({ checked: box.checked, disabled: box.disabled }),
      onCheckedChange: checked => { if (box.disabled) return; box.checked = checked; box.dispatchEvent(new Event('change', { bubbles: true })); queueMicrotask(() => mounted?.refresh()); } });
    if (!mounted) { slot.remove(); delete label.dataset.guideMirror; return; }
    label.classList.add('cv-mirrored');
    autoAddMirror = mounted;
    guideMirrors.push(mounted);
  }
  // The page sets the tick itself when the master changes, which fires no event: the switch follows each paint.
  const paintMasterBeforeGuide = paintMaster;
  paintMaster = function(...args) { const painted = paintMasterBeforeGuide(...args); autoAddMirror?.refresh(); return painted; };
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
      // What deletes (Clear workspace, Delete camera) stands alone at the far right, after a divider, away from Send all
      // (DESIGN.md: a destructive button on a toolbar stands alone at the far right).
      const spacer = strip?.querySelector(':scope > .hc-right');
      for (const destructive of strip?.querySelectorAll('[data-action="clear-workspace"], [data-action="delete-controller"]') ?? []) {
        if (destructive.closest('.cv-destructive-end')) continue;
        const end = document.createElement('span');
        end.className = 'cv-group cv-destructive-end';
        end.innerHTML = '<span class="cv-divider" aria-hidden="true"></span>';
        end.append(destructive);
        strip.append(end);
        if (!spacer) end.classList.add('cv-end');
      }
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
    dressButtons();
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
    if (heading) { const h1 = document.createElement('h1'); h1.append(...heading.childNodes); heading.replaceWith(h1); }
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
    void mirrorAutoAdd();
    void mirrorSegment(header.querySelector('.hc-send-control:not(.hc-setup-mode-control):not(.hc-master-control):not(.hc-project-control) .hc-segment'), 'Send mode');
  }
  // What a status line says: how many of the controllers answer, as the guide's header status does.
  const syncSummaryBeforeGuide = syncSummary;
  syncSummary = function(...args) {
    const result = syncSummaryBeforeGuide(...args);
    const live = $('live-summary');
    if (live) {
      const online = devices.filter(d => d.online).length, text = online + ' of ' + devices.length + (devices.length === 1 ? ' device online' : ' devices online') + uncheckedCount(devices, ' · ');
      if (live.textContent !== text) live.textContent = text;
      // The dot is green only when every device answers. None at all is off, not healthy (DESIGN.md: colour means state).
      const tone = !devices.length ? 'off' : online === devices.length ? 'healthy' : 'attention', status = live.closest('.hc-live');
      if (status && status.dataset.tone !== tone) status.dataset.tone = tone;
    }
    const band = $('setup-band'), options = action('prep-options');
    if (options) {
      const off = !band || band.hidden, words = off ? 'Prep mode is off. Turn it on to see its choices' : 'Prep mode choices';
      if (options.disabled !== off) options.disabled = off;
      if (options.title !== words) options.title = words;
    }
    return result;
  };
  // Messages are Hubble's fading toast. The page's own line still holds the words, out of sight.
  const toastBeforeGuide = toast;
  // `undo` puts back what the message is about: Hubble's toast then carries Undo, and ⌘Z runs it while it shows.
  toast = function(message, { undo } = {}) {
    toastBeforeGuide(message);
    if (!hubbleControlsAvailable()) return;
    $('toast')?.classList.add('cv-visually-hidden');
    // A refusal or a failure is red; news, such as Prep mode turning on, isn't. Hubble's toast has two kinds, success
    // and failure, and plain news names neither.
    const failed = /couldn’t|could not|can’t|cannot|^not |^no |^there is no|^nothing was|failed|refused|error|invalid|is offline|unavailable|didn’t|wasn’t/i.test(String(message));
    void hubbleToast({ ...(failed ? { kind: 'failure' } : {}), title: String(message), ...(undo ? { undo } : {}) }).catch(() => $('toast')?.classList.remove('cv-visually-hidden'));
  };
  const renderCamerasBeforeGuide = renderCameras;
  renderCameras = function(...args) { const drawn = renderCamerasBeforeGuide(...args); refreshGuideMirrors(); return drawn; };
  // ── Buttons Hubble draws (module-buttons-v1) ─────────────────────────────────────────────────────
  // The header's and every strip's buttons say their kind, and Hubble's stylesheet draws them as pills: one main action
  // in a strip (Send all, Install, Start capture), the commands that matter outlined (Refresh all, New project), what
  // deletes in red, and the rest quiet. The page's earlier button rules apply only under .own-buttons, which
  // frontend.ts sets on a Hubble that doesn't draw them, so the page looks there as it did. A segment, the zoom box, a
  // count's stepper and the numbers-used-twice chip are controls of their own and stay as they are.
  const hubbleButtonKinds = { 'send-all-pending-quick': 'main', 'send-all-pending': 'main', 'fw-install': 'main', 'capture-start': 'main', 'refresh-all': 'other', 'new-project': 'other', 'clear-workspace': 'danger', 'delete-controller': 'danger', 'capture-delete': 'danger' };
  // The page's dialogs, Defaults' and Projects' forms, a kind of device's Defaults link on Devices and the rows of Not set
  // up by Hubble are dressed too (DESIGN.md: every button is a pill). In a dialog the confirming button is the main
  // action, or red when it deletes, and Cancel is quiet. Buttons drawn later (a dialog opening, a sheet drawn again) are
  // dressed as they arrive.
  const dressedPlaces = ':is(.hc-module-header, .cv-strip, .hc-pending-sends > header, .hc-pending-actions, .hc-modal-head, .hc-modal-foot, .cv-dialog-actions, .cv-preset-dialog, #hc-defaults, #hc-projects, .hc-device-section-link, .hc-outside-tools, .hc-remi-panel, .hc-list-popover > footer)';
  const hubbleButtonKindsByClass = [['.hc-project-delete, .hc-danger, .cv-dialog-accept[data-preset-delete-confirm]', 'danger'], ['.hc-primary, .cv-dialog-accept', 'main']];
  function dressButtons() {
    const dressed = [];
    for (const button of root.querySelectorAll(dressedPlaces + ' button:not([data-hubble-button]), button' + dressedPlaces + ':not([data-hubble-button])')) {
      if (button.closest('.hc-segment, .hc-sheet-zoom, .hc-stepper, .cv-control-slot, .hc-column-menu, [role="menu"], [class^="hubble-"], [class*=" hubble-"]') || button.matches('.hc-conflict-chip, .hc-choice-cell, .hc-sort-heading, .hubble-spreadsheet-checkbox, .hc-dropdown, td[data-column] button')) continue;
      // The header's, a strip's and the list of what is not sent keep their earlier exclusion of what sits in a dialog.
      if (button.closest('[role="dialog"]') && button.closest('.hc-module-header, .cv-strip')) continue;
      // A dialog's own classes say which button confirms; in a strip only the list above names a main action.
      const inDialog = !!button.closest('.hc-modal, .cv-dialog, .cv-preset-dialog, [role="dialog"], [role="alertdialog"]');
      button.dataset.hubbleButton = hubbleButtonKinds[button.dataset.action] ?? (inDialog || button.matches('.hc-project-delete') ? hubbleButtonKindsByClass.find(([selector]) => button.matches(selector))?.[1] : undefined) ?? 'quiet';
      if (!button.textContent.trim()) button.dataset.iconOnly = 'true';
      dressed.push(button);
    }
    // A button that says its kind in its markup is drawn right from its first frame. One dressed here may already have
    // been drawn without it (the code that made it focused or measured it), and its 120ms hover transition would then
    // play as an entrance. So the change of look is taken at once, with the transition off while it lands.
    if (!dressed.length) return;
    for (const button of dressed) button.style.transition = 'none';
    for (const button of dressed) void getComputedStyle(button).color;
    for (const button of dressed) { button.style.transition = ''; if (!button.getAttribute('style')) button.removeAttribute('style'); }
  }
  // ── A page dialog keeps the keyboard ─────────────────────────────────────────────────────────────
  // The page's own dialogs say aria-modal, so Tab stays inside the open one, and when it closes the keyboard goes back
  // to what had it before (the button that opened it), unless closing put it somewhere on purpose. Hubble's own
  // question (confirm) looks after itself.
  const dialogLayers = '.cv-dialog-layer, [data-role="modal-layer"]';
  const openDialogLayer = () => [...root.querySelectorAll('.cv-dialog-layer')].at(-1) ?? ($('modal-layer') && !$('modal-layer').hidden ? $('modal-layer') : null);
  let focusBeforeDialog = null, dialogWasOpen = false;
  function dialogChanged() {
    const open = !!openDialogLayer(), active = document.activeElement, back = focusBeforeDialog;
    if (dialogWasOpen && !open && back && (!active || active === document.body || !active.isConnected || active.closest(dialogLayers))) {
      // The button itself, or the one drawn in its place since (a sheet drawn again under the dialog): same action, same row.
      const { element, action: name, id } = back;
      const target = element.isConnected ? element : name ? root.querySelector('button[data-action="' + CSS.escape(name) + '"]' + (id ? '[data-id="' + CSS.escape(id) + '"]' : '')) : null;
      if (target && !target.disabled) target.focus({ preventScroll: true });
    }
    dialogWasOpen = open;
  }
  function holdDialogKeyboard() {
    root.addEventListener('focusin', event => { if (!event.target.closest?.(dialogLayers)) focusBeforeDialog = { element: event.target, action: event.target.dataset?.action ?? '', id: event.target.dataset?.id ?? '' }; });
    root.addEventListener('keydown', event => {
      const layer = event.key === 'Tab' ? openDialogLayer() : null;
      if (!layer) return;
      const stops = [...layer.querySelectorAll('button, [href], input, select, textarea, [tabindex]')].filter(element => !element.disabled && element.tabIndex >= 0 && element.getClientRects().length);
      if (!stops.length) return;
      const active = document.activeElement, to = !layer.contains(active) ? stops[0] : event.shiftKey && active === stops[0] ? stops.at(-1) : !event.shiftKey && active === stops.at(-1) ? stops[0] : null;
      if (to) { event.preventDefault(); to.focus(); }
    }, true);
    new MutationObserver(dialogChanged).observe($('modal-layer'), { attributes: true, attributeFilter: ['hidden'] });
    new MutationObserver(dialogChanged).observe(root, { childList: true });
  }
  let dressQueued = false;
  const dressSoon = () => { if (dressQueued) return; dressQueued = true; queueMicrotask(() => { dressQueued = false; dressButtons(); }); };
  function initializeGuideLayout() {
    root.querySelector('#cyanview-design .hc-window, .hc-window')?.classList.add('cv-guide');
    root.classList.add('cv-guide-page');
    arrangeHeader();
    arrangeToolbars();
    placeRefreshAll();
    dressButtons();
    // Refresh all's width is settled before it is first pressed (and again once the page shows, ui-backend-hooks.js).
    reserveBusyWidth(refreshAllButton(), 'Refreshing…');
    holdDialogKeyboard();
    new MutationObserver(dressSoon).observe(root, { childList: true, subtree: true });
    new MutationObserver(placeRefreshAll).observe(root.querySelector('.hc-tabs'), { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    root.addEventListener('click', event => {
      if (event.target.closest('[data-action="prep-options"]')) root.querySelector('[data-role="setup-band"]')?.classList.toggle('cv-band-closed');
      else if (!event.target.closest('[data-role="setup-band"], [data-action="setup-mode"], .cv-mirror')) root.querySelector('[data-role="setup-band"]:not([hidden])')?.classList.add('cv-band-closed');
    });
  }
  const initializeFirmwareBeforeGuide = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeGuide(); initializeGuideLayout(); };
