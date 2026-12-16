  // ── Adding a controller, and what it is for ──
  // Discovery, a typed serial or IP, and saved controllers are in one window. Choosing one asks which camera or RCP it is
  // for, and says what it will be named and what happens to cameras that are on it already.
  const networkChoices = [['10.192.0.0/16', '10.192.0.0/16 · Cyanview'], ['10.20.0.0/16', '10.20.0.0/16 · LAN']];
  const bareSerial = text => String(text).trim().toUpperCase().replace(/\s+/g, '');
  /** What was typed, as a controller: its serial and where it answers, or only where it answers. */
  function typedController(text, kind = '') {
    const word = bareSerial(text), match = /^(?:CY-)?(?:(RIO|RCP|GATEWAY|GWY)-?)?(\d{1,3})[-.](\d{1,3})$/.exec(word);
    if (!word) return {};
    if (match && Number(match[2]) < 256 && Number(match[3]) < 256) {
      const said = match[1] ? match[1] === 'GWY' ? 'GATEWAY' : match[1] : '';
      if (said && kind && (said === 'RIO') !== (kind === 'RIO')) return { bad: 'That is ' + (said === 'RIO' ? 'a RIO' : said === 'RCP' ? 'an RCP' : 'a Gateway') + ', and this needs ' + (kind === 'RIO' ? 'a RIO' : 'an RCP') };
      return { address: '10.192.' + Number(match[2]) + '.' + Number(match[3]), numbers: match[2] + '-' + match[3], said };
    }
    return ipv4(word) ? { address: word, custom: !word.startsWith('10.192.') } : {};
  }
  const savedControllers = () => (show.savedDevices ?? []).filter(item => !show.controllers.some(row => row.serial && row.serial.toUpperCase() === String(item.serial).toUpperCase()));
  /** Every controller that was ever added is kept, so it can be found again by its serial. */
  function withSaved(plan, found) {
    const base = ipv4(baseFromSerial(found.serial) || '') ? baseFromSerial(found.serial) : '', address = String(found.hubbleIp || found.info?.address || ''), entry = { serial: found.serial, kind: found.kind, base, address: ipv4(address) ? address : base };
    if (!entry.address && !entry.base) return plan;
    const rest = (plan.savedDevices ?? []).filter(item => String(item.serial).toUpperCase() !== found.serial.toUpperCase()), here = new Set(plan.controllers.map(row => row.serial.toUpperCase()));
    while (rest.length >= 256) { const at = rest.findIndex(item => !here.has(String(item.serial).toUpperCase())); if (at < 0) return plan; rest.splice(at, 1); }
    return { ...plan, savedDevices: [...rest, entry] };
  }
  let addDialog = null;
  const closeAddController = () => { const open = addDialog; addDialog = null; open?.close(); };
  /** `target` is what the controller is for, where it was asked from: c:<camera> or r:<controller it replaces>. */
  function openAddController(camera = '', replaces = '') {
    closeAddController();
    const target = camera ? 'c:' + camera : replaces ? 'r:' + replaces : '', replaced = replaces && planController(replaces), kind = camera ? planCamera(camera)?.type === 'RCP' ? 'RCP' : 'RIO' : replaced ? replaced.kind === 'RIO' ? 'RIO' : 'RCP' : '';
    const fits = serial => !kind || (kind === 'RIO') === /^CY-RIO-/i.test(serial), body = document.createElement('div'), checks = new Map();
    body.className = 'cv-add-controller';
    body.innerHTML = '<p data-hubble-dialog-text>Discover controllers on the network, enter a serial number or IP, or select a saved controller.</p>' +
      '<div class="cv-add-row"><select data-hubble-field data-role="add-network" aria-label="Network">' + networkChoices.map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('') + '<option value="custom">Custom network…</option></select><input data-hubble-field data-role="add-custom" placeholder="10.20.101.0/24" aria-label="Custom network" hidden><select data-hubble-field data-role="add-method" aria-label="Method"><option value="ping">Fast</option><option value="broadcast">Broadcast</option></select><span class="cv-dim" data-role="add-progress" role="status"></span><span data-hubble-spacer></span><button type="button" data-hubble-button="other" data-discover>' + icon('search') + '<span>Discover</span></button></div>' +
      '<div data-role="add-found"></div><h3 class="cv-pop-title">Serial number or IP</h3><div class="cv-add-row"><input data-hubble-field data-role="add-address" placeholder="Serial or IP, like 32-19" aria-label="Serial number or IP" autocomplete="off" spellcheck="false"><button type="button" data-hubble-button="other" data-look>Add…</button></div><p class="cv-add-note" data-role="add-note" role="status"></p><div data-role="add-saved"></div>';
    const part = role => body.querySelector('[data-role="' + role + '"]'), say = (words, bad = false) => { const note = part('add-note'); setText(note, words); setAttr(note, 'data-tone', bad ? 'bad' : null); };
    const draw = (at, markup) => { if (at.paintedMarkup !== markup) { at.innerHTML = markup; at.paintedMarkup = markup; } };
    const line = (name, note, button) => '<li><b>' + esc(name) + '</b><span class="cv-dim">' + esc(note) + '</span><span data-hubble-spacer></span>' + button + '</li>';
    let searched = false;
    const paint = () => {
      const found = foundControllers().filter(row => fits(row.serial)), scanning = scanState?.state === 'scanning';
      if (scanning) searched = true;
      draw(part('add-found'), found.length ? '<h3 class="cv-pop-title">Discovered</h3><ul class="cv-add-list">' + found.map(row => line(shortName(row.serial), row.address || row.base || '', '<button type="button" data-hubble-button="other" data-add="' + esc(row.id) + '">Add…</button>')).join('') + '</ul>' : searched && !scanning ? '<p class="cv-card cv-dim">No new controllers found. Check power and network, or enter a serial number below.</p>' : '');
      setText(part('add-progress'), scanning ? scanState.method === 'broadcast' ? 'Listening on ' + scanState.range : Math.round(100 * scanState.checked / Math.max(1, scanState.total)) + '%' : '');
      const button = body.querySelector('[data-discover]'); setText(button.querySelector('span'), scanning ? 'Stop' : 'Discover');
      const saved = savedControllers().filter(item => fits(item.serial) && !found.some(row => row.serial.toUpperCase() === String(item.serial).toUpperCase()));
      draw(part('add-saved'), saved.length ? '<h3 class="cv-pop-title">Saved controllers</h3><ul class="cv-add-list">' + saved.map(item => line(shortName(item.serial), [item.address || item.base, checks.get(item.serial)].filter(Boolean).join(' · '), '<button type="button" data-hubble-button="quiet" data-forget="' + esc(item.serial) + '">Forget</button><button type="button" data-hubble-button="quiet" data-saved="' + esc(item.serial) + '">Add…</button>')).join('') + '</ul>' : '');
    };
    part('add-method').value = ui.discoveryMethod === 'broadcast' ? 'broadcast' : 'ping';
    part('add-network').addEventListener('change', () => { part('add-custom').hidden = part('add-network').value !== 'custom'; });
    part('add-address').addEventListener('input', () => { const typed = typedController(part('add-address').value, kind); say(typed.bad ?? (typed.custom ? 'Connects at ' + typed.address + ' for Hubble and REMI.' : typed.address ? 'Connects at ' + typed.address : ''), !!typed.bad); });
    const look = async (text, refused = why => say(why, true)) => {
      const typed = typedController(text, kind);
      if (!typed.address) { refused(typed.bad ?? 'Enter a serial number (32-19) or an IP'); return; }
      say('Looking for it at ' + typed.address + '…');
      const reply = await lookUp(typed);
      if (reply.why) refused(reply.why); else { closeAddController(); void openAssign(reply, target, !!target); }
    };
    body.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.add) { const found = results.find(row => row.id === button.dataset.add); if (found) { closeAddController(); void openAssign({ found }, target, !!target); } }
      else if (button.dataset.saved) { const serial = button.dataset.saved, item = savedControllers().find(row => row.serial === serial); checks.set(serial, 'checking'); paint(); void look(item?.address && item.address !== item.base ? item.address : shortSerial(serial), why => { say(''); checks.set(serial, 'offline'); paint(); void why; }); }
      else if (button.dataset.forget) { const serial = button.dataset.forget; show = { ...show, savedDevices: (show.savedDevices ?? []).filter(item => item.serial !== serial) }; rememberPage(); paint(); }
      else if ('look' in button.dataset) void look(part('add-address').value);
      else if ('discover' in button.dataset) {
        if (scanState?.state === 'scanning') { void moduleBridge.stopScan(); return; }
        const network = part('add-network').value === 'custom' ? part('add-custom').value.trim() : part('add-network').value; ui.discoveryMethod = part('add-method').value;
        void moduleBridge.scan(network, ui.discoveryMethod).catch(error => say(error?.message || 'Discovery failed', true));
      }
    });
    part('add-address').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void look(part('add-address').value); } });
    const timer = setInterval(paint, 250), title = replaced ? replaced.serial ? 'Replace ' + shortName(replaced.serial) : 'Assign ' + controllerName(replaces) : camera ? 'Add a controller for camera ' + planCamera(camera)?.number : 'Add a controller';
    const dialog = addDialog = mountDialog({ title, body, cancelLabel: 'Done', size: 'wide', actions: () => [], onClose: () => { clearInterval(timer); if (addDialog === dialog) addDialog = null; }, onError: error => console.error(error) });
    paint(); icons(); part('add-address').focus();
  }
  // ── A controller for one camera, from its own cell ──
  // Everything that camera can be given is one press away, beside the cell that asked. The Add window is for Devices.
  let cameraController = null;
  function openCameraController(id) {
    const camera = planCamera(id), cell = root.querySelector('table[data-camera-device] td[data-camera="' + CSS.escape(id) + '"][data-column="source"]');
    if (!camera || !cell) return;
    cameraController?.popover.dispose();
    const body = document.createElement('div'), mine = cameraController = { popover: null }, rcp = camera.type === 'RCP', word = rcp ? 'RCP' : camera.type === 'RIO' ? 'RIO' : 'controller', target = 'c:' + id, fits = serial => !rcp === /^CY-RIO-/i.test(serial);
    body.className = 'cv-for-camera';
    body.innerHTML = '<div class="cv-add-row"><input data-hubble-field data-hubble-key="for-address" data-role="for-address" placeholder="Serial or IP, like 32-19" aria-label="Serial number or IP" autocomplete="off" spellcheck="false"><button type="button" data-hubble-button="quiet" data-hubble-key="for-discover" data-for="discover"><span>Discover</span></button></div><p class="cv-add-note" data-role="for-note" role="status"></p><div class="cv-for-list" data-role="for-list"></div>';
    const part = role => body.querySelector('[data-role="' + role + '"]'), say = (words, bad = false) => { setText(part('for-note'), words); setAttr(part('for-note'), 'data-tone', bad ? 'bad' : null); mine.popover?.update(); };
    const line = (value, label, note, online) => '<button type="button" class="cv-pop-item" data-hubble-own="A line of a list in Hubble’s popover, as a menu’s" data-hubble-key="for:' + esc(value) + '" data-for="' + esc(value) + '">' + (online === undefined ? '' : '<span class="cv-line-dot" data-tone="' + statusOf(online).tone + '" role="img" aria-label="' + connectionText(online) + '"></span>') + '<span>' + esc(label) + '</span><small' + (online === false ? ' class="cv-bad">' + esc([note, 'Offline'].filter(Boolean).join(' · ')) : '>' + esc(note ?? '')) + '</small></button>';
    // It is for this camera, and it is there, so the camera goes at once unless the other choice was made (asked Dec 16, 2026).
    // One with something wrong in the sheet stays, and its Sync says what.
    let asked = false, sends = true, shown = null, movedAt = -1000;
    const choice = document.createElement('div'); choice.className = 'cv-choice'; choice.setAttribute('role', 'radiogroup'); choice.setAttribute('aria-label', 'When it is assigned');
    const paintChoice = () => { choice.innerHTML = [[true, 'Assign and send'], [false, 'Assign only']].map(([value, label]) => '<button type="button" role="radio" data-hubble-own="One of two, drawn as Hubble’s segmented choice" data-hubble-key="for-send:' + value + '" data-for="' + (value ? 'send' : 'assign-only') + '" aria-checked="' + (sends === value) + '">' + label + '</button>').join(''); };
    paintChoice(); part('for-note').after(choice);
    const given = () => { if (!sends) return; const now = planCamera(id), host = now && hostOf(show, now); if (host?.serial && device(host.id)?.online !== false && !syncText(show, now, planLive, sendState).problem) void startSend({ cameras: [id] }); };
    const paint = () => {
      const now = planCamera(id); if (!now) { mine.popover.close(); return; }
      const groups = new Map(), put = (group, markup) => groups.set(group, (groups.get(group) ?? '') + markup), found = foundControllers().filter(row => fits(row.serial));
      for (const row of found) put('Found on the network', line('found:' + row.id, shortName(row.serial), row.address || row.base || '', true));
      // Taking another camera's RIO, or trading with it, is in the cell's own list. Here it would only be in the way.
      for (const row of planControllerChoices(show, now)) if (/^(assign|share):/.test(row.value)) { const [label, ...note] = row.label.split(' · '); put(row.group, line(row.value, label, note.join(' · '), row.controller ? device(row.controller)?.online ?? null : undefined)); }
      for (const item of savedControllers()) if (fits(item.serial) && !found.some(row => row.serial.toUpperCase() === String(item.serial).toUpperCase())) put('Used before', line('saved:' + item.serial, shortName(item.serial), '', null));
      const scanning = scanState?.state === 'scanning', markup = [...groups].map(([name, rows]) => '<h3 class="cv-pop-title">' + esc(name) + '</h3>' + rows).join('') || '<p class="cv-dim">' + (asked && !scanning ? 'No ' + word + ' found. Check its power and network, or type its serial.' : 'Press Discover to look for ' + (word === 'RIO' ? 'a RIO' : word === 'RCP' ? 'an RCP' : 'a controller') + ', or type its serial.') + '</p>';
      if (scanning) asked = true;
      setText(body.querySelector('[data-for="discover"] span'), !scanning ? 'Discover' : scanState.method === 'broadcast' ? 'Stop' : 'Stop · ' + Math.round(100 * scanState.checked / Math.max(1, scanState.total)) + '%');
      // A line that moved as it was pressed would give the camera another controller, and send it.
      const lines = [...markup.matchAll(/data-for="([^"]*)"/g)].map(found => found[1]).join(' '); if (lines !== shown) { if (shown !== null) movedAt = performance.now(); shown = lines; }
      if (part('for-list').paintedMarkup !== markup) { part('for-list').innerHTML = markup; part('for-list').paintedMarkup = markup; mine.popover?.update(); }
    };
    const look = async text => {
      const named = controllerTyped(planCamera(id), text);
      if (named?.startsWith('assign:') && hostOf(show, planCamera(id))?.id !== named.slice(7)) { mine.popover.close(); editCameraRoutes([{ rowId: id, columnId: 'source', value: named }]); given(); return; }
      const typed = typedController(text, rcp ? 'RCP' : 'RIO');
      if (!typed.address) { say(typed.bad ?? 'Enter a serial such as 32-19, or an IP', true); return; }
      say('Looking for it at ' + typed.address + '…');
      const reply = await lookUp(typed);
      if (cameraController !== mine) return;
      if (reply.why) say(reply.why, true); else { mine.popover.close(); void openAssign(reply, target, true, given); }
    };
    body.addEventListener('click', event => {
      const what = event.target.closest('[data-for]')?.dataset.for;
      if (!what || part('for-list').contains(event.target) && performance.now() - movedAt < 500) return;
      if (what === 'send' || what === 'assign-only') { sends = what === 'send'; paintChoice(); choice.querySelector('[aria-checked="true"]').focus(); return; }
      if (what === 'discover') {
        if (scanState?.state === 'scanning') { void moduleBridge.stopScan(); return; }
        asked = true; say(''); void moduleBridge.scan('10.192.0.0/16', ui.discoveryMethod === 'broadcast' ? 'broadcast' : 'ping').catch(error => say(error?.message || 'Discovery failed', true));
      } else if (what.startsWith('saved:')) { const serial = what.slice(6), item = savedControllers().find(row => row.serial === serial); void look(item?.address && item.address !== item.base ? item.address : shortSerial(serial)); }
      else if (what.startsWith('found:')) { const found = results.find(row => row.id === what.slice(6)); mine.popover.close(); if (found) void openAssign({ found }, target, true, given); }
      else { mine.popover.close(); editCameraRoutes([{ rowId: id, columnId: 'source', value: what }]); given(); }
    });
    part('for-address').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void look(part('for-address').value); } });
    const timer = setInterval(paint, 250);
    mine.popover = mountPopover({ anchor: cell, body, label: 'A ' + word + ' for camera ' + camera.number, width: 340, onClose: () => { clearInterval(timer); setTimeout(() => { if (cameraController === mine) cameraController = null; mine.popover.dispose(); }, 0); }, onError: error => console.error('Cyanview:', error) });
    paint(); mine.popover.open(); part('for-address').focus({ preventScroll: true });
  }
  /** Looks where a typed serial or IP would answer. Nothing is written to what answers. */
  async function lookUp(typed) {
    const known = show.controllers.find(row => row.serial && (hubbleAddress(row) === typed.address || typed.numbers && shortSerial(row.serial) === typed.numbers));
    if (known) {
      if (known.spare || known.kind === 'RIO' && !camerasOn(show, known.id).length) return { id: known.id };
      return { why: shortName(known.serial) + ' is already assigned to ' + (known.kind === 'RIO' ? 'camera ' + listWords(camerasOn(show, known.id).map(camera => camera.number)) : showName(show, known)) };
    }
    try { const { found, existing } = await moduleBridge.probe(typed.address); return { made: { ...found, ...(typed.custom && typed.address !== baseFromSerial(found.serial) ? { hubbleIp: typed.address } : {}) }, existing }; }
    catch (error) { return { why: /in Devices/.test(error?.message ?? '') ? error.message : 'No controller answered at ' + typed.address }; }
  }
  /** A serial or IP typed straight into a camera's Controller cell. */
  async function lookUpController(text, camera) {
    const typed = typedController(text, planCamera(camera)?.type === 'RCP' ? 'RCP' : 'RIO'), reply = typed.address ? await lookUp(typed) : { why: typed.bad ?? 'Enter a serial such as 32-19, or an IP' };
    if (reply.why) { refuseCameraCell(camera, 'source', text, reply.why); renderCameras(); } else void openAssign(reply, 'c:' + camera, true);
  }
  async function addFoundController(found, { camera = '' } = {}) { await openAssign({ found }, camera ? 'c:' + camera : '', !!camera); }

  // ── Assign: which camera or RCP a controller is for ──
  const camerasWord = cameras_ => (cameras_.length > 1 ? 'cameras ' : 'camera ') + listWords(cameras_.map(camera => camera.number)), capital = text => text[0].toUpperCase() + text.slice(1);
  /**
   * `what` is a controller that was discovered (found), one that was looked up (made) or one in Devices (id). With `quick`
   * it goes straight to `target`, which was said by where it was asked from: only cameras left on it are asked about.
   */
  async function openAssign(what, target = '', quick = false, done = () => {}) {
    let made = what.made, existing = what.existing ?? [];
    const own = what.id ? planController(what.id) : null;
    if (own) { existing = observed.existing?.[own.id] ?? []; made = { id: own.id, kind: own.kind, serial: own.serial }; }
    else if (!made) { try { const reply = await moduleBridge.importDevice(what.found); made = reply.found; existing = reply.existing; } catch (error) { failureToast(shortName(what.found.serial) + ' could not be added', { detail: error?.message }); return; } }
    if (!own) void restoreCameraChoiceCatalogs();
    const rio = made.kind === 'RIO', left = existing.filter(row => !row.copy), copies = existing.length - left.length, count = existing.length, it = count === 1 ? 'it' : 'them', called = shortName(made.serial);
    const usable = camera => !!camera && hostOf(show, camera)?.id !== made.id, option = (value, name, note, side = '') => ({ value, name, note, side }), groups = [];
    if (rio) {
      const none = show.cameras.filter(camera => !hostOf(show, camera)?.serial && !camera.shareWith && (camera.type === 'RIO' || camera.type === '')), rios = show.controllers.filter(row => row.kind === 'RIO' && row.id !== made.id && camerasOn(show, row.id).length), others = show.cameras.filter(camera => usable(camera) && hostOf(show, camera)?.serial && hostOf(show, camera).kind !== 'RIO');
      groups.push(['Unassigned cameras', none.map(camera => option('c:' + camera.id, 'Camera ' + camera.number, camera.name, lanText(show, camera.type === 'RIO' ? camera : { ...camera, type: 'RIO' }).text))],
        ['Replace an existing RIO', rios.map(row => option('r:' + row.id, capital(camerasWord(camerasOn(show, row.id))), 'currently ' + shortName(row.serial), onlineText(row.id).toLowerCase()))],
        ['Move from another controller', others.map(camera => option('c:' + camera.id, 'Camera ' + camera.number, camera.name, 'currently on ' + (hostOf(show, camera).id === show.master.id ? 'Master' : showName(show, hostOf(show, camera)))))],
        ['Other', [option('spare', 'Spare', 'Add without assigning a camera')]]);
    } else {
      const rcps = show.controllers.filter(row => row.kind === made.kind && !row.spare && row.id !== made.id), planned = show.controllers.filter(row => row.kind !== 'RIO' && !row.spare && !row.serial), here = rcps.filter(row => row.serial), master = planController(show.master.id);
      const next = useSpare(addedWith(show, made, own, false), made.id), as = showName(next, next.controllers.find(row => row.id === made.id));
      groups.push(['Unassigned', planned.map(row => { const on = camerasOn(show, row.id); return option('r:' + row.id, showName(show, row), on.length ? capital(camerasWord(on)) : 'REMI only', lanOf(show, row).split('/')[0]); })], ['New', [option('new', as, 'Added to REMI')]],
        [made.kind === 'Gateway' ? 'Replace the Master' : 'Replace an existing RCP', (made.kind === 'Gateway' && master?.serial && master.id !== made.id ? [master] : here).map(row => option('r:' + row.id, showName(show, row), 'currently ' + shortSerial(row.serial), onlineText(row.id).toLowerCase()))],
        ['Other', [option('spare', 'Spare', 'Add without assigning ' + (made.kind === 'Gateway' ? 'a role' : 'an RCP'))]]);
    }
    const all = groups.flatMap(([, rows]) => rows), word = rio ? 'camera' : 'RCP';
    let chosen = target, clear = true;
    // One that isn't in the list, a camera on another RIO, is asked for by its own name.
    if (target && !all.some(row => row.value === target)) { const camera = target.startsWith('c:') && planCamera(target.slice(2)); if (camera && (hostOf(show, camera)?.kind ?? made.kind) !== undefined) groups.unshift(['Selected', [option(target, 'Camera ' + camera.number, camera.name, hostOf(show, camera)?.serial ? 'currently ' + spokenName(show, hostOf(show, camera)) : '')]]); else chosen = ''; }
    const work = plan => {
      const next = addedWith(plan, made, own, count > 0 && clear), [kind, id] = [chosen.split(':')[0], chosen.slice(chosen.indexOf(':') + 1)];
      return kind === 'c' ? assignCamera(next, id, made.id) : kind === 'r' ? replaceController(next, id, made.id) : kind === 'new' ? useSpare(next, made.id) : next;
    };
    const who = () => { const [kind, id] = [chosen.split(':')[0], chosen.slice(chosen.indexOf(':') + 1)]; if (!chosen) return ''; if (kind === 'spare') return 'spare'; if (kind === 'new') return all.find(row => row.value === 'new').name; if (kind === 'c') return 'camera ' + planCamera(id)?.number; const row = planController(id); return row.kind === 'RIO' ? camerasWord(camerasOn(show, id)) : showName(show, row); };
    const commit = () => {
      const on = who(), replaced = chosen.startsWith('r:') && planController(chosen.slice(2)), after = editPlan(chosen === 'spare' ? called + ' added as a spare' : replaced?.serial && replaced.kind === 'RIO' ? shortName(replaced.serial) + ' replaced by ' + called + ' on ' + on : called + ' assigned ' + (rio ? 'to ' + on : 'as ' + on), work, { undo: true });
      return after;
    };
    if (quick && target) {
      chosen = target;
      if (count) {
        const named = [...left.slice(0, 4).map(row => row.number + ' · ' + row.name), left.length > 4 ? (left.length - 4) + ' more' : '', copies ? countOf(copies, 'REMI copy').replace('copys', 'copies') : ''].filter(Boolean).join(', ');
        const answer = await askChoice({ title: 'Assign ' + called + (rio ? ' to ' : ' as ') + who() + '?', message: 'It still has ' + named + ' from before.', actions: [{ id: 'keep', label: 'Keep ' + it + ' and assign', kind: 'quiet' }, { id: 'clear', label: 'Clear and assign', kind: 'danger' }] });
        if (!answer) return;
        clear = answer === 'clear';
      }
      // It says why where it couldn't be done.
      if (!commit()) done(); return;
    }
    const body = document.createElement('div');
    body.className = 'cv-assign';
    const summary = () => {
      if (!chosen || chosen === 'spare') return '';
      let after; try { after = work(show); } catch (error) { return '<p class="cv-card cv-bad">' + esc(error.message) + '</p>'; }
      const row = after.controllers.find(item => item.id === made.id), lan = ipOf(lanOf(after, row)), old = chosen.startsWith('r:') ? planController(chosen.slice(2)) : null, off = old?.serial && device(old.id)?.online === false, oldLan = old ? ipOf(lanOf(show, old)) : '', on = old ? camerasOn(show, old.id) : [];
      const remi = old?.id === show.master.id ? show.cameras.filter(camera => camera.master && hostOf(show, camera)?.serial && hostOf(show, camera).id !== old.id) : [], others = show.controllers.filter(item => item.kind !== 'RIO' && item.serial && !item.spare && item.id !== old?.id);
      return '<div class="cv-card">Name: <b>' + esc(showName(after, row)) + '</b>' + (lan ? ' · LAN IP: <b>' + esc(lan) + '</b>' : '') + (made.hubbleIp ? ' · Connection IP: <b>' + esc(made.hubbleIp) + '</b>' : '') +
        (old?.serial ? '<div class="cv-warn">' + esc(shortName(old.serial)) + (off ? ' is offline' + (oldLan ? ' and still holds ' + esc(oldLan) + '. Do not power on both controllers until Hubble has cleared it.' : '.') : (oldLan ? ' releases ' + esc(oldLan) + ' and' : '') + ' becomes a spare.') + '</div>' : '') + '<div class="cv-dim">Changes are applied on Send all.</div></div>' +
        (old?.id === show.master.id && old.serial ? '<p class="cv-card">Moves to the new controller: ' + (on.length ? esc(capital(camerasWord(on))) : '') + (on.length && remi.length ? ', and ' : '') + (remi.length ? 'REMI for ' + esc(camerasWord(remi)) : on.length ? '' : 'no cameras') + '. ' + (others.length ? esc(listWords(others.map(item => showName(show, item)))) + ' will reconnect. ' : '') + 'Camera control on the RCPs is interrupted during the change.</p>' : '');
    };
    const paint = () => {
      const top = body.scrollTop;
      body.innerHTML = '<p data-hubble-dialog-text>' + (rio ? 'Select the camera for this RIO.' : 'Select the ' + (made.kind === 'Gateway' ? 'role' : 'RCP') + ' for this controller.') + ' Camera numbers, names and IPs do not change.</p>' +
        (count ? '<div class="cv-card"><b>Existing ' + (count === 1 ? 'camera' : 'cameras') + ': ' + esc([...left.slice(0, 6).map(row => row.number + ' · ' + row.name), left.length > 6 ? (left.length - 6) + ' more' : '', copies ? countOf(copies, 'REMI copy').replace('copys', 'copies') : ''].filter(Boolean).join(', ')) + '.</b> Left from a previous configuration. Confirm this is the correct controller.<div class="cv-choice" role="radiogroup" aria-label="Existing cameras"><button type="button" role="radio" data-hubble-own="One of a few, drawn as Hubble’s segmented choice" data-clear="1" aria-checked="' + clear + '">Clear ' + it + '</button><button type="button" role="radio" data-hubble-own="One of a few, drawn as Hubble’s segmented choice" data-clear="" aria-checked="' + !clear + '">Keep ' + it + '</button></div></div>' : '') +
        groups.filter(([, rows]) => rows.length).map(([title, rows]) => '<fieldset><legend class="cv-pop-title">' + title + '</legend>' + rows.map(row => '<label class="cv-option"><input type="radio" data-hubble-radio data-hubble-key="assign-' + esc(row.value) + '" name="cv-assign" value="' + esc(row.value) + '"' + (row.value === chosen ? ' checked' : '') + '><b>' + esc(row.name) + '</b><span>' + esc(row.note) + '</span><span>' + esc(row.side) + '</span></label>').join('') + '</fieldset>').join('') + '<div data-role="assign-summary">' + summary() + '</div>';
      body.scrollTop = top;
    };
    const label = () => { const on = who(), clears = count > 0 && clear; return !on ? 'Select ' + (rio ? 'a camera' : 'an RCP') : chosen === 'spare' ? (clears ? 'Clear and add as spare' : 'Add as spare') : (clears ? 'Clear and assign ' : 'Assign ') + (rio ? 'to ' : 'as ') + on; };
    const dialog = mountDialog({ title: 'Assign ' + called, body, size: 'wide', actions: () => [{ id: 'assign', label: label(), kind: count && clear && chosen ? 'danger' : 'main', ...(chosen ? {} : { disabledReason: 'Select a ' + word + ' first' }), onPress: () => { commit(); return true; } }], onError: error => console.error('Cyanview:', error) });
    body.addEventListener('change', event => { if (event.target.name !== 'cv-assign') return; chosen = event.target.value; body.querySelector('[data-role="assign-summary"]').innerHTML = summary(); dialog.update(); });
    body.addEventListener('click', event => { const button = event.target.closest('[data-clear]'); if (!button) return; clear = button.dataset.clear === '1'; for (const item of body.querySelectorAll('[data-clear]')) item.setAttribute('aria-checked', String((item.dataset.clear === '1') === clear)); dialog.update(); });
    paint(); icons(); dialog.update();
    body.querySelector('input:checked, input')?.focus();
  }
  function addedWith(plan, made, own, clear) {
    if (own) return clear ? { ...plan, controllers: plan.controllers.map(row => row.id === own.id ? { ...row, clearFirst: true } : row) } : plan;
    return withSaved(addController(plan, made, { clear }), made);
  }

  // ── Swapping, replacing and reassigning ──
  async function askSwap(a, b) {
    const one = planController(a), two = planController(b), off = [one, two].filter(row => device(row.id)?.online === false), body = document.createElement('div');
    const line = (row, other) => '<tr><th scope="row">' + esc(capital(camerasWord(camerasOn(show, row.id)))) + '</th><td>' + esc(shortName(row.serial)) + '</td><td><b>' + esc(shortName(other.serial)) + '</b><small>' + esc([showName(show, row), ipOf(lanOf(show, row))].filter(Boolean).join(' · ')) + '</small></td></tr>';
    body.innerHTML = '<p data-hubble-dialog-text>Camera numbers, names and IPs do not change.</p><table class="cv-swap" data-hubble-table aria-label="What each camera moves to"><thead><tr><th>Camera</th><th>Current controller</th><th>New controller</th></tr></thead><tbody>' + line(one, two) + line(two, one) + '</tbody></table>' +
      (off.length ? '<p class="cv-card cv-warn">' + esc(listWords(off.map(row => shortName(row.serial)))) + (off.length === 1 ? ' is' : ' are') + ' offline. The swap starts when both controllers are online. No changes are made before then.</p>' : '') + '<ol class="cv-order"><li>Release both LAN IPs</li><li>Configure each camera on its new controller</li><li>Update REMI on the Master, then the RCPs</li></ol>';
    if (await askChoice({ title: 'Swap ' + shortName(one.serial) + ' and ' + shortName(two.serial) + '?', body, size: 'wide', actions: [{ id: 'swap', label: 'Swap', kind: 'main' }] }) !== 'swap') return;
    if (editPlan(shortName(one.serial) + ' and ' + shortName(two.serial) + ' swapped', plan => swapControllers(plan, a, b)) === '') toastWithUndo(shortName(one.serial) + ' and ' + shortName(two.serial) + (off.length ? ' will swap when ' + listWords(off.map(row => shortName(row.serial))) + (off.length === 1 ? ' is online.' : ' are online.') : ' swapped. Changes are applied on Send all.'));
  }
  async function askTake(camera, id) {
    const row = planController(id), on = camerasOn(show, id).filter(item => item.id !== camera), at = planCamera(camera);
    if (on.length && !await askFirst({ title: 'Reassign ' + shortName(row.serial) + ' to camera ' + at.number + '?', message: capital(camerasWord(on)) + ' will have no RIO assigned.', confirmLabel: 'Reassign' })) return;
    editPlan(shortName(row.serial) + ' reassigned to camera ' + at.number + (on.length ? '. ' + capital(camerasWord(on)) + ' unassigned' : ''), plan => takeController(plan, camera, id), { undo: true });
  }
  function openReplaceMenu(button, id) {
    const row = planController(id), same = kind => (row.kind === 'RIO') === (kind === 'RIO'), items = [];
    for (const found of foundControllers().filter(item => same(/^CY-RIO-/i.test(item.serial) ? 'RIO' : 'RCP'))) items.push({ id: 'found:' + found.id, label: shortName(found.serial), note: 'found', status: statusOf(true), group: 'with', run: () => void openAssign({ found }, 'r:' + id) });
    for (const other of show.controllers.filter(item => item.id !== id && item.serial && same(item.kind) && !camerasOn(show, item.id).length && (item.kind === 'RIO' || item.spare))) items.push({ id: 'spare:' + other.id, label: shortName(other.serial), note: 'spare', status: statusOf(device(other.id)?.online ?? null), group: 'with', run: () => void openAssign({ id: other.id }, 'r:' + id) });
    items.push({ id: 'discover', label: 'Discover controllers…', group: 'more', run: () => openAddController('', id) });
    popMenu(button, 'Replace ' + shortName(row.serial) + ' with', items, { with: 'Replace ' + shortName(row.serial) + ' with' });
  }
  function openSwapMenu(button, id) {
    const row = planController(id), others = show.controllers.filter(item => item.kind === 'RIO' && item.id !== id && camerasOn(show, item.id).length);
    popMenu(button, 'Swap', others.map(item => ({ id: item.id, label: shortName(item.serial), note: camerasWord(camerasOn(show, item.id)), status: statusOf(device(item.id)?.online ?? null), group: 'with', run: () => void askSwap(id, item.id) })), { with: 'Swap ' + shortName(row.serial) + ' with' });
  }
  /** Adds everything that was found. Cameras that are on them already are kept, and are listed on each. */
  async function addEveryFound(button) {
    setButtonBusy(button, true);
    const added = [];
    for (const candidate of foundControllers().filter(row => !ignoredControllers.has(row.serial))) { try { added.push((await moduleBridge.importDevice(candidate)).found); } catch (error) { failureToast(candidate.serial + ' could not be added', { detail: error?.message }); } }
    await restoreCameraChoiceCatalogs();
    if (added.length) editPlan(countOf(added.length, 'controller') + ' added as ' + (added.length === 1 ? 'a spare' : 'spares'), plan => added.reduce((next, found) => next.controllers.some(row => row.serial.toUpperCase() === found.serial.toUpperCase()) ? next : withSaved(addController(next, found), found), plan), { undo: true });
    else setButtonBusy(button, false);
  }
  const staysUnassigned = on => on.length ? capital(camerasWord(on)) + (on.length === 1 ? ' remains' : ' remain') + ' on the sheet, unassigned. ' : '';
  async function askClearController(id) {
    const row = planController(id), name = row.serial ? shortName(row.serial) : showName(show, row);
    if (await askFirst({ title: 'Clear ' + name + '?', message: 'All cameras, REMI connections and LAN IPs are removed from the controller. ' + staysUnassigned(camerasOn(show, id)), confirmLabel: 'Clear ' + name, danger: true })) editPlan(name + ' will be cleared on Send all', plan => clearController(plan, id), { undo: true });
  }
  async function askClearControllers(rows) {
    const on = rows.flatMap(row => camerasOn(show, row.id));
    if (await askFirst({ title: 'Clear ' + (rows.length === 1 ? shortName(rows[0].serial) : 'all ' + rows.length + ' RCPs and Gateways') + '?', message: listWords(rows.map(row => showName(show, row) + ' ' + shortSerial(row.serial))) + '. All cameras, REMI connections and LAN IPs are removed from ' + (rows.length === 1 ? 'it' : 'them') + '. ' + staysUnassigned(on), confirmLabel: 'Clear ' + (rows.length === 1 ? shortName(rows[0].serial) : rows.length + ' controllers'), danger: true })) editPlan((rows.length === 1 ? shortName(rows[0].serial) : rows.length + ' controllers') + ' will be cleared on Send all', plan => rows.reduce((next, row) => clearController(next, row.id), plan), { undo: true });
  }
  // What is taken out of Hubble keeps what is on it. Its camera and LAN IP then clash with whatever takes its place, so one that
  // can be cleared first is (Dec 16, 2026). It leaves Devices once the controller has confirmed that.
  const removeOnceClear = new Set();
  function takeOutController(id, name) {
    if (sidePanelOn === id) closeSidePanel();
    const row = planController(id);
    editPlan(name + ' removed', plan => { const next = removeController(plan, id); return row.serial ? next : { ...next, controllers: next.controllers.filter(item => item.id !== id) }; }, { undo: true });
  }
  function clearedToRemove(next) {
    for (const id of [...removeOnceClear]) {
      const row = planController(id);
      if (!row || next.failed[id]) { removeOnceClear.delete(id); continue; }
      if (row.clearFirst || row.confirmed?.lans.length) continue;
      removeOnceClear.delete(id); setTimeout(() => { if (planController(id)) takeOutController(id, shortName(row.serial)); }, 0);
    }
  }
  async function askRemoveController(id) {
    const row = planController(id), name = row.serial ? shortName(row.serial) : showName(show, row);
    if (!row.serial) { takeOutController(id, name); return; }
    const own = show.cameras.filter(camera => camera.confirmed?.controller === id), there = (observed.existing?.[id] ?? []).filter(camera => !camera.copy), lans = (row.confirmed?.lans ?? []).map(lan => ipOf(lan.address)), left = [...own.map(camera => camera.number + ' · ' + camera.name), ...there.map(camera => camera.number + ' · ' + camera.name)];
    const has = [...left.slice(0, 4), ...(left.length > 4 ? [(left.length - 4) + ' more'] : []), ...lans], off = device(id)?.online !== true, stays = staysUnassigned(camerasOn(show, id));
    if (!has.length) { if (await askFirst({ title: 'Remove ' + name + ' from Hubble?', message: stays, confirmLabel: 'Remove', danger: true })) takeOutController(id, name); return; }
    const answer = await askChoice({ title: 'Remove ' + name + ' from Hubble?', message: stays + name + ' has ' + listWords(has) + (off ? '. It is offline, so it can’t be cleared now, and can clash with the controller that takes over.' : '. Left on it, that can clash with the controller that takes over.'),
      actions: [{ id: 'keep', label: 'Remove only', kind: 'quiet' }, ...(off ? [] : [{ id: 'clear', label: 'Clear and remove', kind: 'danger' }])] });
    if (answer === 'keep') takeOutController(id, name);
    else if (answer === 'clear' && !editPlan(name + ' will be cleared and removed', plan => clearController(plan, id))) { removeOnceClear.add(id); void startSend({ cameras: [], controllers: [id] }); }
  }
  const deleteExisting = (plan, id, rows) => ({ ...plan, removals: [...plan.removals, ...rows.map(camera => ({ controller: id, key: camera.key, number: camera.number, name: camera.name, copies: {} }))] });
  async function askDeleteExisting(rows) {
    const total = rows.reduce((sum, row) => sum + observed.existing[row.id].length, 0);
    if (await askFirst({ title: 'Delete ' + countOf(total, 'camera') + ' that ' + (total === 1 ? 'is' : 'are') + ' not on the sheet?', message: rows.map(row => spokenName(show, row) + ': ' + observed.existing[row.id].map(camera => camera.number + ' · ' + camera.name).slice(0, 6).join(', ')).join('. ') + '. They are deleted on Send all.', confirmLabel: 'Delete ' + countOf(total, 'camera'), danger: true })) editPlan(countOf(total, 'camera') + ' will be deleted on Send all', plan => rows.reduce((next, row) => deleteExisting(next, row.id, observed.existing[row.id]), plan), { undo: true });
  }
  /** A controller's right-click menu. */
  function controllerItems(row) {
    const on = camerasOn(show, row.id), items = [{ id: 'settings', label: 'Settings…', group: 'go', run: () => openControllerPanel(row.id) }, { id: 'open', label: 'Open web page', group: 'go', run: () => openDevicePage(hubbleAddress(row)) }];
    if (row.kind === 'RIO' && !on.length || row.spare) items.push({ id: 'assign', label: row.kind === 'RIO' ? 'Assign a camera…' : 'Assign…', group: 'use', run: () => void openAssign({ id: row.id }) });
    else if (row.kind !== 'RIO' && row.id !== show.master.id) items.push({ id: 'master', label: 'Set as Master…', group: 'use', run: () => void askMaster(row.id) });
    const clash = lanClashOf(row.id);
    if (clash) { const free = lanToFree(clash); items.push({ id: 'free-lan', label: 'Remove ' + clash.address + ' from ' + shortName(free.serial) + '…', group: 'clear', danger: true, run: () => void freeAddress(free) }); }
    items.push({ id: 'clear', label: 'Clear controller…', group: 'clear', danger: true, run: () => void askClearController(row.id) }, { id: 'remove', label: 'Remove from Hubble…', group: 'clear', danger: true, run: () => void askRemoveController(row.id) });
    return items;
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action]');
    if (!button || button.disabled) return;
    const id = button.dataset.deviceId;
    switch (button.dataset.action) {
      case 'add-controller': openAddController(); break;
      case 'camera-controller': { const id = button.dataset.cameraId; if (planCamera(id)?.type === 'Master') openMasterMenu(button); else openCameraController(id); break; }
      case 'controller-settings': if (sidePanelOn === id) closeSidePanel(); else openControllerPanel(id); break;
      case 'assign-camera': void openAssign({ id }); break;
      case 'add-found': { const found = results.find(row => row.id === button.dataset.foundId); if (found) void openAssign({ found }, onlyWanting(found)); break; }
      case 'add-all-found': void addEveryFound(button); break;
      case 'ignore-found': ignoredControllers.add(button.dataset.serial); renderDeviceSheet(); syncSummary(); remember(); toast(shortName(button.dataset.serial) + ' ignored. Discover again to show it.', { undo: () => { ignoredControllers.delete(button.dataset.serial); renderDeviceSheet(); syncSummary(); remember(); } }); break;
      case 'unassigned-only': unassignedOnly = !unassignedOnly; renderCameras(); break;
    }
  });
  /** With one camera waiting for a RIO, a RIO that was found is offered for it. */
  function onlyWanting(found) { const none = needsController(show).filter(camera => camera.type === 'RIO' && !camera.shareWith); return /^CY-RIO-/i.test(found.serial) && none.length === 1 ? 'c:' + none[0].id : ''; }
