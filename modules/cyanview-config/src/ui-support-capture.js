  // ── Support capture ──────────────────────────────────────────────────────────────────────────────
  // Cyanview's support capture (firmware 26.11.1rc4 and later): a unit records its network traffic
  // and logs for Cyanview support until a size or time limit or Stop, then keeps one encrypted package
  // until it is downloaded or deleted. The worker downloads it to Downloads › Cyanview captures on the
  // Mac Hubble runs on, since a module page can't download, and Show in Finder opens that folder.
  // Every part of the tab stays where it is in every state: buttons grey out rather than go.
  const capture = { chosen: false, unit: '', units: {}, status: null, saved: null, folder: '', busy: '', timer: null, filter: 'all', target: '', maxMb: 50, maxMinutes: '', storage: 'memory', usb: [] };
  let captureSection = null, captureTabButton = null;
  const captureMounts = {};
  const captureDevices = () => orderedDevices().filter(d => ['RCP', 'RIO', 'Gateway'].includes(d.kind));
  const captureDevice = id => captureDevices().find(d => d.id === id);
  const captureMb = bytes => (bytes / 1e6).toFixed(1) + ' MB';
  const captureClock = ms => { const seconds = Math.floor(ms / 1000); return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'); };
  function captureUnitText(d) {
    const unit = capture.units[d.id];
    if (d.online === false) return 'Offline';
    if (d.online == null && !unit) return 'Not checked yet';
    if (!unit) return 'Checking';
    if (!unit.available) return unit.reason === 'no-capture' ? 'Needs firmware 26.11.1rc4 or later' : 'Not reachable';
    if (unit.phase === 'running') return 'Recording · ' + captureMb(unit.bytes ?? 0);
    if (unit.phase === 'stopping') return 'Building the package';
    if (unit.phase === 'ready') return 'Capture ready';
    return 'Can record';
  }
  const captureCan = id => !!capture.units[id]?.available && captureDevice(id)?.online !== false;
  function captureUnitsMarkup() {
    return captureDevices().map(d => {
      const chosen = d.id === capture.unit, usable = captureCan(d.id), text = captureUnitText(d), recording = capture.units[d.id]?.phase === 'running';
      // Hubble's table (the page kit): the chosen unit is its selected row, one that can't record now is quieted, and a
      // capture that is recording says so as a status.
      return '<tr data-capture-unit="' + esc(d.id) + '" class="' + (chosen ? 'cv-capture-chosen' : '') + (usable ? '' : ' cv-capture-unusable') + '"' + (chosen ? ' aria-selected="true"' : '') + (usable ? '' : ' aria-disabled="true"') + '>' +
        '<td>' + esc(d.name) + '</td><td data-hubble-table-cell="secondary">' + esc(d.kind) + '</td><td><span class="hubble-copyable">' + esc(d.base || d.address || '') + '</span></td>' +
        '<td>' + status(d.online) + '</td>' +
        '<td' + (recording ? ' class="cv-capture-recording"' : '') + '>' + (recording ? '<span data-hubble-status data-tone="failure">' + esc(text) + '</span>' : esc(text)) + '</td></tr>';
    }).join('');
  }
  function renderCapture() {
    if (!captureSection) return;
    if (!capture.unit || !captureDevice(capture.unit)) capture.unit = captureDevices().find(d => captureCan(d.id))?.id ?? captureDevices()[0]?.id ?? '';
    const d = captureDevice(capture.unit), status = capture.status, phase = status?.phase ?? 'idle';
    const running = phase === 'running' || phase === 'stopping', ready = phase === 'ready', usable = !!d && captureCan(d.id), name = d?.name ?? 'the unit';
    const select = captureSection.querySelector('[data-role="capture-unit"]');
    const options = '<option value="" disabled' + (d ? '' : ' selected') + '>Choose a unit</option>' + ['RCP', 'RIO', 'Gateway'].map(kind => {
      const list = captureDevices().filter(item => item.kind === kind);
      return list.length ? '<optgroup label="' + kind + 's">' + list.map(item => '<option value="' + esc(item.id) + '"' + (item.id === capture.unit ? ' selected' : '') + (captureCan(item.id) ? '' : ' disabled') + '>' + esc(item.name + ' · ' + (captureCan(item.id) ? (item.base || item.address || '') : captureUnitText(item).toLowerCase())) + '</option>').join('') + '</optgroup>' : '';
    }).join('');
    if (select.dataset.options !== options) { select.innerHTML = options; select.dataset.options = options; }
    select.disabled = running || !!capture.busy;
    // The button whose command is running says so and keeps its look; the others stay as they were, and one command
    // runs at a time (captureCommand). One that is off says why.
    const verbs = { start: 'Starting…', stop: 'Stopping…', download: 'Downloading…', delete: 'Deleting…' };
    const set = (role, on, why) => {
      const button = captureSection.querySelector('[data-action="' + role + '"]');
      if (!button) return;
      const working = !!capture.busy && role === 'capture-' + capture.busy && !!verbs[capture.busy];
      setButtonBusy(button, working);
      const off = !working && !on;
      if (button.disabled !== off) button.disabled = off;
      setTip(button, off ? why : '');
    };
    // Why this unit can't record, in the words its row uses: Offline, Not checked yet, Needs firmware 26.11.1rc4 or later.
    const noUnit = !d ? 'Choose a unit first' : !usable ? name + ': ' + captureUnitText(d).toLowerCase() : '';
    // What to record, Stop at and where to write are Hubble's controls. Their slots say why they are off.
    const lockedWhy = noUnit || (running ? 'A capture is running on ' + name : ready ? 'Download or delete the capture on ' + name + ' first' : '');
    for (const slot of captureSection.querySelectorAll('[data-slot="capture-what"], [data-slot="capture-size"], [data-slot="capture-where"]')) {
      setTip(slot, lockedWhy);
    }
    set('capture-start', usable && !running && !ready, noUnit || (running ? 'A capture is already running on ' + name : 'Download or delete the capture on ' + name + ' first'));
    set('capture-stop', usable && phase === 'running', noUnit || 'No capture is running');
    set('capture-download', usable && ready, noUnit || (running ? 'Stop the capture first' : 'Nothing to download yet'));
    set('capture-reveal', !!capture.saved, 'Nothing has been downloaded yet');
    set('capture-delete', usable && ready, noUnit || (running ? 'Stop the capture first' : 'There is no capture to delete'));
    const body = captureSection.querySelector('[data-role="capture-units"]');
    const units = captureUnitsMarkup();
    if (body.dataset.markup !== units) { body.innerHTML = units; body.dataset.markup = units; }
    captureSection.querySelector('[data-role="capture-heading"]').textContent = d ? 'Capture on ' + name : 'Choose a unit';
    captureSection.querySelector('[data-role="capture-what-line"]').textContent = capture.filter === 'all' ? 'Everything support needs, without the panel link, web page, broker and cloud tunnel. MQTT is kept separately.' : capture.filter === 'easy' ? 'Only traffic to and from one device: its IP address, and a port if you like.' : 'A tcpdump filter expression, as Cyanview support gives it.';
    const target = captureSection.querySelector('[data-role="capture-target"]');
    target.disabled = capture.filter === 'all' || running || ready;
    target.placeholder = capture.filter === 'all' ? 'Only for One device or Advanced filter' : capture.filter === 'easy' ? 'IP address, such as 10.20.101.5' : 'Such as host 10.0.0.5 and tcp port 80';
    captureSection.querySelector('[data-role="capture-minutes"]').disabled = running || ready;
    captureSection.querySelector('[data-role="capture-usb-line"]').textContent = capture.storage === 'usb' ? (capture.usb.length ? 'Written to ' + (capture.usb[0].label || capture.usb[0].device) : 'No USB drive in ' + name) : 'Kept in ' + name + '’s memory until downloaded';
    const statusLine = captureSection.querySelector('[data-role="capture-status"]');
    statusLine.textContent = phase === 'running' ? 'Recording · ' + captureClock(status.elapsedMs) + ' · stops at ' + captureMb(status.maxBytes) : phase === 'stopping' ? 'Building the package' : ready ? captureStopReasonText(status.stopReason) + ' after ' + captureClock(status.elapsedMs) : phase === 'error' ? 'The capture failed: ' + (status.error || 'unknown error') : d && !usable ? captureUnitText(d) : 'Not started';
    statusLine.dataset.kind = phase === 'running' ? 'recording' : phase === 'error' ? 'failed' : '';
    const file = captureSection.querySelector('[data-role="capture-file"]');
    file.innerHTML = capture.saved ? '<b class="hubble-copyable">' + esc(capture.saved.name) + '</b> in Downloads › Cyanview captures, on the Mac Hubble runs on' : ready ? 'Ready on ' + esc(name) + ' · ' + esc(captureMb(status.archive?.size ?? status.bytes)) + ' · not downloaded yet' : running ? 'Recording on ' + esc(name) : 'No capture on ' + esc(name);
    for (const mounted of Object.values(captureMounts)) mounted?.refresh?.();
  }
  async function captureProbe() {
    if (!moduleBridge || !captureSection || captureSection.hidden) return;
    try {
      const answer = await moduleBridge.captureProbe(captureDevices().filter(d => d.online !== false).map(d => d.id));
      capture.units = answer?.units ?? {};
    } catch { capture.units = {}; }
    // Until a unit is chosen by hand, the first one that can record is the one shown.
    if (!capture.chosen && !captureCan(capture.unit)) capture.unit = captureDevices().find(d => captureCan(d.id))?.id ?? capture.unit;
    renderCapture();
    await captureRead();
  }
  async function captureRead() {
    if (!moduleBridge || !capture.unit || !captureCan(capture.unit)) { capture.status = null; renderCapture(); return; }
    try {
      const answer = await moduleBridge.captureStatus(capture.unit);
      capture.status = answer?.status ?? null; capture.usb = answer?.usb ?? []; capture.folder = answer?.folder ?? '';
      if (answer?.saved) capture.saved = answer.saved;
      const unit = capture.units[capture.unit];
      if (unit && capture.status) { unit.phase = capture.status.phase; unit.bytes = capture.status.bytes; }
    } catch (error) { capture.status = null; }
    renderCapture();
    // A running capture is followed every second; the rest is read when the tab opens.
    clearTimeout(capture.timer);
    if (!captureSection.hidden && ['running', 'stopping'].includes(capture.status?.phase)) capture.timer = setTimeout(captureRead, 1000);
  }
  async function captureCommand(kind, run, done) {
    if (capture.busy) return;
    capture.busy = kind; renderCapture();
    try { await run(); if (done) await captureToast(done); }
    catch (error) { await captureToast(error?.message || 'The unit refused it', 'failure'); }
    finally { capture.busy = ''; await captureRead(); }
  }
  async function captureToast(message, kind = 'success', detail = '') {
    await hubbleToast({ kind, title: message, ...(detail ? { message: detail } : {}) });
  }
  async function captureStart() {
    const d = captureDevice(capture.unit);
    if (!d || capture.busy) return;
    const minutes = String(captureSection.querySelector('[data-role="capture-minutes"]').value).trim(), target = String(captureSection.querySelector('[data-role="capture-target"]').value).trim();
    // The form is checked before the question, as the unit checks it (support-capture/protocol.ts): a box that is not
    // filled in right says why on itself, and nothing is asked or sent. No toast (the owner's rule, Dec 14, 2026).
    const targetBox = captureSection.querySelector('[data-role="capture-target"]'), minutesBox = captureSection.querySelector('[data-role="capture-minutes"]');
    const [targetIp, targetPort] = target.split(':');
    const targetWrong = capture.filter === 'easy' ? (!ipv4(targetIp ?? '') ? 'Enter the IP address of the device' : targetPort !== undefined && !(/^\d{1,5}$/.test(targetPort) && Number(targetPort) >= 1 && Number(targetPort) <= 65535) ? 'Port must be between 1 and 65535' : '') : capture.filter === 'advanced' && !target ? 'Enter a tcpdump filter expression' : '';
    const minutesWrong = minutes && !(/^\d{1,4}$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 1440) ? 'Time limit is 1 to 1,440 minutes' : '';
    if (targetWrong) { refuseField(targetBox, targetWrong); targetBox.focus(); return; }
    if (minutesWrong) { refuseField(minutesBox, minutesWrong); minutesBox.focus(); return; }
    const filter = capture.filter === 'easy' ? { mode: 'easy', ...(() => { const [ip, port] = target.split(':'); return { ip, ...(port ? { port: Number(port) } : {}) }; })() } : capture.filter === 'advanced' ? { mode: 'advanced', expr: target } : { mode: 'all' };
    const ok = await askFirst({ title: 'Start a capture on ' + d.name + '?', message: d.name + ' (' + (d.base || d.address) + ') records its network traffic and logs until the capture reaches ' + capture.maxMb + ' MB' + (minutes ? ' or ' + minutes + ' minutes' : '') + ' or you press Stop capture. The panel keeps working while it records, but only run a capture on a unit that isn’t on air.', confirmLabel: 'Start capture' });
    if (!ok) return;
    await captureCommand('start', async () => {
      capture.saved = null;
      await moduleBridge.captureStart({ deviceId: d.id, filter, maxMb: capture.maxMb, ...(minutes ? { maxMinutes: Number(minutes) } : {}), ...(capture.storage === 'usb' && capture.usb[0]?.mountpoint ? { storage: capture.usb[0].mountpoint } : {}) });
    }, 'Recording on ' + d.name);
  }
  async function captureDelete() {
    const d = captureDevice(capture.unit);
    if (!d || capture.busy) return;
    const ok = await askFirst({ title: 'Delete the capture on ' + d.name + '?', message: capture.saved ? 'It is saved on this Mac, in Downloads › Cyanview captures.' : 'It hasn’t been downloaded, so it will be gone.', confirmLabel: 'Delete capture', danger: true });
    if (ok) await captureCommand('delete', () => moduleBridge.captureDiscard(d.id), 'Deleted the capture on ' + d.name);
  }
  async function captureDownload() {
    const d = captureDevice(capture.unit);
    if (!d) return;
    await captureCommand('download', async () => {
      const answer = await moduleBridge.captureDownload(d.id);
      capture.saved = answer?.saved ?? null;
      if (capture.saved) await captureToast('Capture saved', 'success', capture.saved.name + ' is in Downloads › Cyanview captures');
    });
  }
  function initializeSupportCaptureTab() {
    const nav = root.querySelector('.hc-tabs'), main = root.querySelector('.hc-main');
    if (!nav || !main || captureSection || !moduleBridge || typeof moduleBridge.captureProbe !== 'function') return;
    captureTabButton = pageTab('capture', 'Support capture', 'hc-capture');
    captureTabButton.textContent = 'Support capture';
    const after = nav.querySelector('[data-tab="firmware"]');
    if (after) after.after(captureTabButton); else nav.append(captureTabButton);
    captureSection = document.createElement('section');
    captureSection.id = 'hc-capture'; captureSection.className = 'hc-panel cv-tab'; captureSection.setAttribute('role', 'tabpanel'); captureSection.setAttribute('aria-labelledby', 'hc-tab-capture'); captureSection.hidden = true;
    captureSection.innerHTML = '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Support capture tools">' +
      '<div data-hubble-group><span data-hubble-label>Unit</span><select data-hubble-field data-hubble-key="capture-unit" data-role="capture-unit" aria-label="Unit"></select></div><span data-hubble-divider></span>' +
      '<div data-hubble-group><button type="button" data-hubble-button="main" data-hubble-key="capture-start" data-busy-verb="Starting" data-action="capture-start" disabled>' + icon('circle') + 'Start capture</button><button type="button" data-hubble-button="quiet" data-hubble-key="capture-stop" data-busy-verb="Stopping" data-action="capture-stop" disabled>' + icon('square') + 'Stop capture</button></div><span data-hubble-divider></span>' +
      '<div data-hubble-group><button type="button" data-hubble-button="quiet" data-hubble-key="capture-download" data-busy-verb="Downloading" data-action="capture-download" disabled>' + icon('download') + 'Download to this Mac</button><button type="button" data-hubble-button="quiet" data-hubble-key="capture-reveal" data-action="capture-reveal" disabled>' + icon('folder') + 'Show in Finder</button></div>' +
      '<span data-hubble-spacer></span><div data-hubble-group><button type="button" data-hubble-button="danger" data-hubble-key="capture-delete" data-busy-verb="Deleting" data-action="capture-delete" disabled>' + icon('trash-2') + 'Delete capture</button></div></div>' +
      '<div class="cv-work cv-padded" data-hubble-region><div class="cv-capture-sheet"><table class="cv-capture-grid" data-hubble-table aria-label="Units"><colgroup><col style="width:200px"><col style="width:100px"><col style="width:180px"><col style="width:160px"><col></colgroup>' +
      '<thead><tr><th scope="col">Unit</th><th scope="col">Type</th><th scope="col">Address</th><th scope="col">Status</th><th scope="col">Capture</th></tr></thead><tbody data-role="capture-units"></tbody></table></div>' +
      '<section class="cv-capture-form" aria-labelledby="hc-capture-heading"><h2 id="hc-capture-heading" data-role="capture-heading">Choose a unit</h2>' +
      '<div class="cv-capture-fields">' +
      '<div class="cv-field"><span class="cv-control-slot" data-slot="capture-what"></span><span class="cv-field-line" data-role="capture-what-line"></span></div>' +
      '<label class="cv-field"><span class="cv-field-label">Device or filter</span><input class="cv-box" data-hubble-field data-hubble-key="capture-target" data-role="capture-target" disabled><span class="cv-field-line"></span></label>' +
      '<div class="cv-field"><span class="cv-control-slot" data-slot="capture-size"></span><span class="cv-inline"><input class="cv-box cv-box-short" data-hubble-field data-hubble-key="capture-minutes" data-role="capture-minutes" inputmode="numeric" placeholder="No limit" aria-label="Stop after minutes"> minutes at most</span></div>' +
      '<div class="cv-field"><span class="cv-control-slot" data-slot="capture-where"></span><span class="cv-field-line" data-role="capture-usb-line"></span></div></div>' +
      '<div class="cv-capture-progress"><span class="cv-control-slot cv-capture-meter" data-slot="capture-meter"></span><span class="cv-capture-status" data-role="capture-status" role="status"></span></div>' +
      '<div class="cv-capture-file"><span class="cv-field-label">File</span><span class="cv-capture-file-value" data-role="capture-file"></span>' +
      '<span class="cv-field-line">The file is encrypted for Cyanview support. Hubble saves it but can’t open it; send it to <span class="hubble-copyable">support@cyanview.com</span>. A unit keeps one capture until it is deleted.</span></div></section></div>';
    main.insertBefore(captureSection, main.querySelector('.hc-global-foot'));
    icons();
    const setSelected = (el, value) => { if (el.getAttribute('aria-selected') !== value) el.setAttribute('aria-selected', value); };
    const show = on => {
      if (!on && captureSection.hidden) return;
      captureSection.hidden = !on; setSelected(captureTabButton, String(on));
      if (on) {
        nav.querySelectorAll('[data-tab]').forEach(el => { if (el !== captureTabButton) setSelected(el, 'false'); });
        root.querySelectorAll('.hc-panel').forEach(el => { if (el !== captureSection && !el.hidden) el.hidden = true; });
        tab = 'capture';
        renderCapture();
        void captureProbe();
      } else clearTimeout(capture.timer);
    };
    captureTabButton.addEventListener('click', () => show(true));
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== captureTabButton) show(false); });
    new MutationObserver(() => { if (!captureSection.hidden && nav.querySelector('[data-tab]:not([data-tab="capture"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    captureSection.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (button?.dataset.action === 'capture-start') void captureStart();
      else if (button?.dataset.action === 'capture-stop') void captureCommand('stop', () => moduleBridge.captureStop(capture.unit), 'Capture stopped');
      else if (button?.dataset.action === 'capture-download') void captureDownload();
      else if (button?.dataset.action === 'capture-reveal' && capture.saved) void captureCommand('reveal', () => moduleBridge.captureReveal(capture.saved.path).catch(() => { throw new Error('Finder could not show the capture. It is in Downloads › Cyanview captures.'); }));
      else if (button?.dataset.action === 'capture-delete') void captureDelete();
      const row = event.target.closest('tr[data-capture-unit]');
      if (row && !button && !capture.busy && !['running', 'stopping'].includes(capture.status?.phase)) { capture.unit = row.dataset.captureUnit; capture.chosen = true; capture.saved = capture.units[capture.unit]?.saved ?? null; renderCapture(); void captureRead(); }
    });
    captureSection.addEventListener('change', event => {
      if (event.target.matches('[data-role="capture-unit"]')) { capture.unit = event.target.value; capture.chosen = true; capture.saved = capture.units[capture.unit]?.saved ?? null; renderCapture(); void captureRead(); }
    });
    const locked = () => ['running', 'stopping', 'ready'].includes(capture.status?.phase ?? '') || !captureCan(capture.unit);
    void segmentedControl(captureSection.querySelector('[data-slot="capture-what"]'), 'What to record', () => ({ value: capture.filter, disabled: locked(), options: [{ value: 'all', label: 'All traffic' }, { value: 'easy', label: 'One device' }, { value: 'advanced', label: 'Advanced filter' }] }), value => { capture.filter = value; renderCapture(); }, 'stacked').then(mounted => { captureMounts.what = mounted; });
    void hubbleStepper({ root: captureSection.querySelector('[data-slot="capture-size"]'), label: 'Stop at', getState: () => ({ value: capture.maxMb, min: 5, max: 3500, step: 5, unit: 'MB', disabled: locked() }), onValueChange: value => { capture.maxMb = value; } }).then(mounted => {
      captureMounts.size = mounted;
    });
    void segmentedControl(captureSection.querySelector('[data-slot="capture-where"]'), 'Write the capture to', () => ({ value: capture.storage, disabled: locked(), options: [{ value: 'memory', label: 'Unit’s memory' }, { value: 'usb', label: 'USB drive' }] }), value => { capture.storage = value; renderCapture(); }, 'stacked').then(mounted => { captureMounts.where = mounted; });
    void hubbleMeter({ root: captureSection.querySelector('[data-slot="capture-meter"]'), label: 'Captured', getState: () => { const status = capture.status; return { value: status ? Math.round((status.phase === 'ready' ? (status.archive?.size ?? status.bytes) : status.bytes) / 1e5) / 10 : 0, min: 0, max: Math.max(5, status?.maxBytes ? status.maxBytes / 1e6 : capture.maxMb), unit: ' MB' }; } }).then(mounted => {
      captureMounts.meter = mounted;
    });
    renderCapture();
  }
  // Each unit's Online / Offline / Not checked follows the page's own connection marks as the worker reports them.
  const syncConnectionsBeforeCapture = syncConnections;
  syncConnections = function(...args) {
    const result = syncConnectionsBeforeCapture(...args);
    const body = captureSection?.querySelector('[data-role="capture-units"]');
    if (body && body.dataset.markup !== captureUnitsMarkup()) renderCapture();
    return result;
  };
  const initializeFirmwareBeforeCapture = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeCapture(); initializeSupportCaptureTab(); };
