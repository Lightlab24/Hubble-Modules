  // ── The side panel: a controller's own settings, and History ──
  // What is used rarely and does not belong in a column: its cameras, more LAN IPs, WAN, custom connection IPs, and
  // replacing, swapping, clearing and removing it. It stands beside the sheets, which keep the room it leaves.
  let sidePanel = null, sidePanelOn = '', customOpen = false, customNote = null, customDraft = null;
  const sideBody = document.createElement('div');
  sideBody.className = 'cv-side';
  // The switch is Hubble's, made once and put back into each drawing.
  const customSlot = document.createElement('span'), customOn = () => { const row = planController(sidePanelOn); return !!(row?.hubbleIp || row?.remiIp) || customOpen; };
  customSlot.className = 'cv-bare';
  let customSwitch = null;
  void hubbleSwitch({ root: customSlot, label: 'Custom connection IPs', layout: 'inline', getState: () => ({ checked: customOn() }), onCheckedChange: () => void sideDo('custom') }).then(mounted => { customSwitch = mounted; });
  const sideTitle = () => sidePanelOn === 'history' ? 'History' : planController(sidePanelOn) ? (planController(sidePanelOn).spare || planController(sidePanelOn).kind === 'RIO' && !camerasOn(show, sidePanelOn).length ? 'Spare' : showName(show, planController(sidePanelOn))) + ' · ' + shortName(planController(sidePanelOn).serial) : 'Controller';
  function openSide(on) {
    if (sidePanelOn !== on) { customOpen = false; customNote = null; customDraft = null; sideWan = ''; sideBody.paintedMarkup = null; }
    sidePanelOn = on;
    if (tab !== 'setup') setTab('setup');
    paintSidePanel();
    sidePanel ??= mountSidePanel({ root: root.querySelector('[data-pending-host="setup"]'), title: sideTitle, body: sideBody, width: 340, dock: true, onOpenChange: open => { if (!open) { sidePanelOn = ''; paintHistoryButton(); } }, onError: error => console.error('Cyanview:', error) });
    sidePanel.update(); sidePanel.open(); icons(); paintHistoryButton();
  }
  const openControllerPanel = id => { if (planController(id)) openSide(id); };
  const openHistory = () => { if (sidePanelOn === 'history') closeSidePanel(); else openSide('history'); };
  function closeSidePanel() { if (!sidePanelOn) return; sidePanelOn = ''; sidePanel?.close(); paintHistoryButton(); }
  function paintHistoryButton() { setAttr(root.querySelector('[data-hubble-key="history"]'), 'aria-pressed', String(sidePanelOn === 'history')); root.querySelector('[data-pending-host="setup"]')?.toggleAttribute('data-cv-side-open', !!sidePanelOn); }
  const historyDay = at => { const date = new Date(at), today = new Date(), day = new Date(today - 864e5), same = other => date.toDateString() === other.toDateString(); return same(today) ? '' : same(day) ? 'Yesterday' : date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' }); };
  const historyTime = at => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  function historyMarkup() {
    let day = '';
    const rows = show.history.map(row => { const on = historyDay(row.at), head = on !== day ? '<h3>' + esc(on || 'Today') + '</h3>' : ''; day = on; return head + '<time datetime="' + esc(row.at) + '">' + esc(historyTime(row.at)) + '</time><span>' + esc(row.text) + '<small' + (row.by === 'person' ? '' : ' class="cv-warn"') + '>' + esc(row.by === 'person' ? 'You' : row.by) + '</small></span>'; }).join('');
    return '<p class="cv-dim">Changes made in Hubble and on the controllers.</p>' + (rows ? '<div class="cv-history">' + rows + '</div>' : '<p class="cv-dim">Nothing yet.</p>');
  }
  // What a controller did by itself: gone or back, or something changed on it outside Hubble. Each is told once, by the
  // minute, so two windows that see the same thing write one line.
  function noteController(id, text) {
    const row = planController(id), by = row ? shortName(row.serial) : 'A controller', at = new Date().toISOString().slice(0, 16) + ':00.000Z';
    if (!planLoaded || show.history.slice(0, 40).some(item => item.text === text && item.at === at)) return;
    show = remembered(show, text, by, at); rememberPage(); if (sidePanelOn === 'history') paintSidePanel();
  }
  const heardStart = new Map(), heardOnline = new Map(), heardCameras = new Map();
  function noteChanges() {
    for (const d of devices) { const at = systemOf(d.id)?.startedAt, before = heardStart.get(d.id); if (at) { heardStart.set(d.id, at); if (before && at - before > 90000) noteController(d.id, shortName(d.serial) + ' restarted'); } }
    for (const d of devices) { const was = heardOnline.get(d.id); if (d.online === null || d.online === undefined) continue; heardOnline.set(d.id, d.online); if (was !== undefined && was !== d.online) noteController(d.id, shortName(d.serial) + (d.online ? ' is back online' : ' went offline')); }
  }
  function noteObserved(next, first) {
    const said = row => row.kind === 'differs' ? Object.entries(row.values ?? {}).map(([field, value]) => settingWord(field) + (field === 'password' ? ' changed' : ' changed to ' + value)).join(', ') : row.kind;
    for (const [id, row] of Object.entries(next.cameras ?? {})) {
      const text = said(row), was = heardCameras.get(id); heardCameras.set(id, text);
      const camera = planCamera(id), at = planController(row.controller);
      if (first || was === text || !camera || !at) continue;
      noteController(row.controller, 'Camera ' + camera.number + (row.kind === 'differs' ? ' ' + text : row.kind === 'missing' ? ' deleted from ' + spokenName(show, at) : ' not connected to Master'));
    }
    for (const id of [...heardCameras.keys()]) if (!next.cameras?.[id]) heardCameras.delete(id);
  }
  const wanOf = row => row.wan ?? row.confirmed?.wan;
  function controllerMarkup(row) {
    const on = camerasOn(show, row.id), there = row.clearFirst ? [] : observed.existing?.[row.id] ?? [], lan = ipOf(lanOf(show, row)), wan = wanOf(row), mode = !wan ? '' : wan.dhcp ? 'dhcp' : wan.address ? 'static' : 'off', custom = !!(row.hubbleIp || row.remiIp) || customOpen, automatic = baseFromSerial(row.serial) || '';
    const field = (name, label, value, placeholder = '', extra = '') => '<label>' + label + '<span><input data-hubble-field data-hubble-key="side:' + name + '" data-side-field="' + name + '" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" autocomplete="off" spellcheck="false">' + extra + '</span></label>';
    const press = (name, label, danger = false) => '<button type="button" class="cv-pop-item' + (danger ? ' cv-danger' : '') + '" data-hubble-own="A line of a list in the side panel, as a menu’s" data-hubble-key="side:' + name + '" data-side-do="' + name + '"><span>' + label + '</span></button>';
    const system = systemOf(row.id), up = minutesUp(row.id), limit = limitOf(row), upFor = up === null ? '' : up < 60 ? up + ' min' : up < 2880 ? Math.floor(up / 60) + ' h ' + up % 60 + ' min' : Math.floor(up / 1440) + ' days';
    const facts = [limit === undefined ? null : ['Cameras', holds(show, row, there.filter(camera => !camera.copy).length) + ' of ' + limit], system?.osVersion ? ['Firmware', system.osVersion.replace(/^CyanOS\s+/i, '')] : null, upFor && device(row.id)?.online ? ['Running for', upFor] : null, system?.restarts ? ['Software restarts', String(system.restarts)] : null].filter(Boolean);
    return (facts.length ? '<dl class="cv-facts">' + facts.map(([name, value]) => '<dt>' + name + '</dt><dd>' + esc(value) + '</dd>').join('') + '</dl>' : '') + '<h3>Assigned cameras</h3>' + (on.length ? '<ul class="cv-side-list">' + on.map(camera => '<li><span>' + esc(camera.number + ' · ' + camera.name) + '</span><button type="button" data-hubble-button="quiet" data-side-do="unassign:' + esc(camera.id) + '" aria-label="Remove camera ' + esc(camera.number) + '">Remove</button></li>').join('') + '</ul>' : '<p class="cv-dim">None</p>') +
      (there.length ? '<h3>Existing cameras</h3><p class="cv-dim">On this controller and not on the sheet.</p><ul class="cv-side-list">' + there.map(camera => '<li><span>' + esc(camera.number + ' · ' + camera.name) + (camera.copy ? ' <small>REMI</small>' : '') + '</span>' + (camera.copy ? '' : '<button type="button" data-hubble-button="quiet" data-side-do="adopt:' + esc(camera.key) + '">Add to sheet</button>') + '<button type="button" data-hubble-button="danger" data-side-do="drop:' + esc(camera.key) + '">Delete</button></li>').join('') + '</ul>' : '') +
      '<h3>LAN IPs</h3><div class="cv-fields">' + field('lan', 'Main', lan, 'None') + row.extraLans.map((item, index) => field('extra:' + item.id, 'LAN IP ' + (index + 2), ipOf(item.address), '10.30.0.21', '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-side-do="lan-remove:' + esc(item.id) + '" aria-label="Remove LAN IP ' + (index + 2) + '">' + icon('trash-2') + '</button>')).join('') + '</div><button type="button" data-hubble-button="other" data-hubble-key="side:lan-add" data-side-do="lan-add"' + (row.extraLans.length >= 7 ? ' disabled' : '') + '>' + icon('plus') + 'LAN IP</button>' +
      '<h3>WAN</h3>' + (row.confirmed && !wan ? '<p class="cv-dim">This controller has no WAN port.</p>' : '<div class="cv-choice" role="radiogroup" aria-label="WAN">' + [['off', 'Off'], ['dhcp', 'DHCP'], ['static', 'Static']].map(([value, label]) => '<button type="button" role="radio" data-hubble-own="One of a few, drawn as Hubble’s segmented choice" data-hubble-key="side:wan:' + value + '" data-side-do="wan:' + value + '" aria-checked="' + (mode === value || value === 'static' && sideWan === row.id || value === 'off' && !mode && sideWan !== row.id) + '">' + label + '</button>').join('') + '</div>' + (mode === 'static' || sideWan === row.id ? '<div class="cv-fields">' + field('wan-address', 'IP', wan?.address ?? '', '192.168.1.50/24') + field('wan-gateway', 'Gateway', wan?.gateway ?? '', '192.168.1.1') + field('wan-dns1', 'DNS 1', wan?.dns1 ?? '') + field('wan-dns2', 'DNS 2', wan?.dns2 ?? '') + '</div>' : '')) +
      '<h3 class="cv-side-switch">Custom connection IPs<span data-side-slot="custom"></span></h3>' +
      (custom ? '<div class="cv-fields">' + field('hubble-ip', 'Hubble IP', customDraft?.['hubble-ip'] ?? row.hubbleIp ?? '', automatic) + field('remi-ip', 'REMI IP', customDraft?.['remi-ip'] ?? (row.remiIp && row.remiIp !== row.hubbleIp ? row.remiIp : ''), 'Same as Hubble') + '</div><p class="cv-side-note" data-role="custom-note"' + (customNote ? ' data-tone="' + customNote.tone + '"' : '') + '>' + esc(customNote?.text ?? 'REMI IP: the address the Master and RCPs connect to.') + '</p><div class="cv-side-buttons"><button type="button" data-hubble-button="quiet" data-hubble-key="side:test" data-side-do="test">Test</button><button type="button" data-hubble-button="other" data-hubble-key="side:apply" data-side-do="apply">Apply</button></div>' : '<p class="cv-dim">Automatic. Hubble and REMI connect at ' + esc(automatic || hubbleAddress(row)) + '. Enable for RF links and VPNs.</p>') +
      '<h3>Controller</h3>' + (row.kind === 'RIO' && !on.length || row.spare ? press('assign', row.kind === 'RIO' ? 'Assign a camera…' : 'Assign…') : press('replace', 'Replace controller…')) + (row.kind === 'RIO' && on.length && show.controllers.some(item => item.kind === 'RIO' && item.id !== row.id && camerasOn(show, item.id).length) ? press('swap', 'Swap with another RIO…') : '') + press('open', 'Open web page') + press('clear', 'Clear controller…', true) + press('remove', 'Remove from Hubble…', true);
  }
  let sideWan = '';
  function paintSidePanel() {
    if (!sidePanelOn) return;
    const row = sidePanelOn === 'history' ? null : planController(sidePanelOn);
    if (sidePanelOn !== 'history' && !row?.serial) { closeSidePanel(); return; }
    // What is being typed is left as it is until the field is left.
    const active = document.activeElement;
    if (sideBody.contains(active) && active.matches('input') && (active.value !== active.defaultValue || active.hasAttribute('data-side-new'))) return;
    const markup = row ? controllerMarkup(row) : historyMarkup();
    if (sideBody.paintedMarkup !== markup) { sideBody.innerHTML = markup; sideBody.paintedMarkup = markup; sideBody.querySelector('[data-side-slot="custom"]')?.replaceWith(customSlot); customSwitch?.refresh(); icons(); }
    sidePanel?.update();
  }
  function saveSideField(input) {
    const id = sidePanelOn, row = planController(id), name = input.dataset.sideField, text = input.value.trim(), label = row && (row.kind === 'RIO' ? shortName(row.serial) : showName(show, row));
    if (!row) return;
    const address = { lan: 1, 'wan-gateway': 1, 'wan-dns1': 1, 'wan-dns2': 1 }[name] || name.startsWith('extra:') || name === 'wan-address';
    if (address && text && !ipv4(ipOf(text))) { refuseField(input, 'Not an IP address'); return; }
    if (name === 'hubble-ip' || name === 'remi-ip') return;
    if ((name === 'lan' || name.startsWith('extra:')) && text) { const holder = addressHolder(show, ipOf(text), { controller: id, camera: '' }); if (holder) { refuseField(input, ipOf(text) + ' is already assigned to ' + holder); return; } }
    if (name === 'lan') editPlan(label + ': LAN IP set to ' + (text || 'none'), plan => text ? setLan(plan, id, text) : noLan(plan, id));
    else if (name.startsWith('extra:')) editPlan(label + ': additional LAN IP ' + (text ? 'set to ' + text : 'removed'), plan => setExtraLans(plan, id, planExtra(plan, id).flatMap(item => item.id !== name.slice(6) ? [item] : text ? [{ ...item, address: text.includes('/') ? text : text + '/16' }] : [])));
    else if (name.startsWith('wan-')) { const held = { dhcp: false, address: '', gateway: '', dns1: '', dns2: '', ...wanOf(row) }, key = name.slice(4); editPlan(label + ': WAN changed', plan => setWan(plan, id, { ...held, dhcp: false, [key]: key === 'address' && text && !text.includes('/') ? text + '/24' : text })); }
  }
  const planExtra = (plan, id) => plan.controllers.find(item => item.id === id)?.extraLans ?? [];
  sideBody.addEventListener('change', event => { if (event.target.matches('[data-side-field]')) saveSideField(event.target); });
  // Custom IPs are kept as typed until Apply, whatever is drawn meanwhile.
  sideBody.addEventListener('input', event => { const name = event.target.dataset?.sideField; if (name === 'hubble-ip' || name === 'remi-ip') customDraft = { ...customDraft, [name]: event.target.value }; });
  sideBody.addEventListener('focusout', () => setTimeout(paintSidePanel, 0));
  sideBody.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.matches('[data-side-field]')) { event.preventDefault(); if (['hubble-ip', 'remi-ip'].includes(event.target.dataset.sideField)) void sideDo('apply', event.target); else event.target.blur(); } });
  sideBody.addEventListener('click', event => { const button = event.target.closest('[data-side-do]'); if (button && !button.disabled) void sideDo(button.dataset.sideDo, button); });
  async function sideDo(what, button) {
    const id = sidePanelOn, row = planController(id), label = row && (row.kind === 'RIO' ? shortName(row.serial) : showName(show, row)), [name, at] = [what.split(':')[0], what.slice(what.indexOf(':') + 1)];
    if (!row) return;
    const typed = field => sideBody.querySelector('[data-side-field="' + field + '"]')?.value.trim() ?? '', note = (text, tone = '') => { customNote = { text, tone }; const place = sideBody.querySelector('[data-role="custom-note"]'); if (place) { setText(place, text); setAttr(place, 'data-tone', tone); } };
    switch (name) {
      case 'unassign': { const camera = planCamera(at); if (camera) editPlan(label + ' removed from camera ' + camera.number, plan => unassignCamera(plan, at), { undo: true }); break; }
      case 'adopt': {
        const found = observed.existing?.[id]?.find(item => item.key === at);
        if (!found) return;
        try { const { values } = await moduleBridge.existingValues(id, at); if (values) editPlan('Camera ' + found.number + ' · ' + found.name + ' added to the sheet', plan => adoptCamera(plan, 'camera-' + crypto.randomUUID(), id, { key: at, number: found.number, name: found.name, values }), { undo: true }); }
        catch (error) { failureToast('That camera could not be read', { detail: error?.message }); }
        break;
      }
      case 'drop': { const found = observed.existing?.[id]?.filter(item => item.key === at) ?? []; if (found.length) editPlan('Camera ' + found[0].number + ' will be deleted from ' + label + ' on Send all', plan => deleteExisting(plan, id, found), { undo: true }); break; }
      case 'lan-add': { const made = 'lan-' + crypto.randomUUID().slice(0, 8); sideBody.querySelector('.cv-fields').insertAdjacentHTML('beforeend', '<label>LAN IP ' + (row.extraLans.length + 2) + '<span><input data-hubble-field data-side-new="' + made + '" placeholder="10.30.0.21" autocomplete="off" spellcheck="false"></span></label>'); sideBody.paintedMarkup = null; const input = sideBody.querySelector('[data-side-new]'); button.disabled = true; input.focus();
        input.addEventListener('change', () => { const text = input.value.trim(); if (!text) return; if (!ipv4(ipOf(text))) { refuseField(input, 'Not an IP address'); return; } const holder = addressHolder(show, ipOf(text), { controller: '', camera: '' }); if (holder) { refuseField(input, ipOf(text) + ' is already assigned to ' + holder); return; } input.defaultValue = input.value; editPlan(label + ': additional LAN IP ' + ipOf(text), plan => setExtraLans(plan, id, [...planExtra(plan, id), { id: made, address: text.includes('/') ? text : text + '/16' }]), { undo: true }); });
        input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } }); break; }
      case 'lan-remove': editPlan(label + ': additional LAN IP removed', plan => setExtraLans(plan, id, planExtra(plan, id).filter(item => item.id !== at)), { undo: true }); break;
      case 'wan': {
        const held = { dhcp: false, address: '', gateway: '', dns1: '', dns2: '', ...wanOf(row) };
        if (at === 'static') { sideWan = id; if (held.dhcp) editPlan(label + ': WAN set to Static', plan => setWan(plan, id, { ...held, dhcp: false })); else { sideBody.paintedMarkup = null; paintSidePanel(); } sideBody.querySelector('[data-side-field="wan-address"]')?.focus(); break; }
        sideWan = '';
        editPlan(label + ': WAN ' + (at === 'dhcp' ? 'set to DHCP' : 'off'), plan => setWan(plan, id, at === 'dhcp' ? { ...held, dhcp: true, address: '', gateway: '', dns1: '', dns2: '' } : { dhcp: false, address: '', gateway: '', dns1: '', dns2: '' })); sideBody.paintedMarkup = null; paintSidePanel(); break;
      }
      case 'custom': customNote = null; customDraft = null; if (row.hubbleIp || row.remiIp) { customOpen = false; editPlan(label + ' set to automatic connection IPs', plan => setAddresses(plan, id, '', ''), { undo: true }); } else { customOpen = !customOpen; paintSidePanel(); if (customOpen) sideBody.querySelector('[data-side-field="hubble-ip"]')?.focus(); } break;
      case 'test': {
        const address = typed('hubble-ip') || baseFromSerial(row.serial);
        if (!ipv4(address)) { note('Not an IP address', 'bad'); break; }
        note('Looking for it at ' + address + '…');
        try { const serial = await moduleBridge.serialAt(address); note(!serial ? 'No controller answered at ' + address : serial.toUpperCase() === row.serial.toUpperCase() ? row.serial + ' responded at ' + address + '. The REMI IP is verified by the Master after Send all.' : serial + ' responded at ' + address + ', not ' + row.serial, serial && serial.toUpperCase() === row.serial.toUpperCase() ? 'good' : 'bad'); }
        catch (error) { note(error?.message || 'No controller answered at ' + address, 'bad'); }
        break;
      }
      case 'apply': {
        const hubble = typed('hubble-ip'), remi = typed('remi-ip');
        if (hubble && !ipv4(hubble) || remi && !ipv4(remi)) { note('Not an IP address', 'bad'); break; }
        customDraft = null; customOpen = false; customNote = null; sideBody.paintedMarkup = null; editPlan(label + (hubble || remi ? ' custom connection IPs saved. REMI is rebuilt on Send all' : ' set to automatic connection IPs'), plan => setAddresses(plan, id, hubble, remi || hubble), { undo: true }); break;
      }
      case 'assign': void openAssign({ id }); break;
      case 'replace': openReplaceMenu(button, id); break;
      case 'swap': openSwapMenu(button, id); break;
      case 'open': openDevicePage(hubbleAddress(row)); break;
      case 'clear': void askClearController(id); break;
      case 'remove': void askRemoveController(id); break;
    }
  }
