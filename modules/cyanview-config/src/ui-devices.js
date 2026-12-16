  // ── Devices: a sheet of the controllers, as lanes (the mock-up the owner approved, Dec 15, 2026) ──
  // One table on Hubble's grid. Device says which controller it is, Network its addresses, Assignment its cameras and what
  // REMI sends it, and Status whether it has what the plan says. What is used rarely is in the side panel behind the
  // gear (ui-controller-panel.js). Names are never sent to a controller, so a name never says Not sent.
  let selectedDeviceId = '';
  const deviceSheet = { sort: null, widths: {}, kept: {}, hidden: [], closed: {} };
  const deviceLanes = [
    { id: 'device', label: 'Device', columns: [['number', '#', 44], ['name', 'Name', 150], ['serial', 'Serial', 166], ['status', 'Status', 96]] },
    { id: 'network', label: 'Network', columns: [['lan', 'LAN IP', 126], ['additional', 'Additional', 104], ['connection', 'Connection IP', 158]] },
    { id: 'assignment', label: 'Assignment', columns: [['cameras', 'Cameras', 200], ['remi', 'REMI', 150]] },
    { id: 'state', label: 'Status', columns: [['sync', 'Sync', 220], ['settings', '', 40]] },
  ];
  // The number and name always stay, and are frozen as the sheet scrolls sideways. The gear is no cell of the grid.
  const deviceFixed = new Set(['number', 'name', 'settings']), deviceKeptDefault = { device: ['status'], network: ['lan'], assignment: ['cameras'], state: ['sync'] };
  const deviceKept = lane => deviceSheet.kept[lane] ?? deviceKeptDefault[lane], laneOpen = lane => !deviceSheet.closed[lane];
  const deviceColumnLabel = id => deviceLanes.flatMap(lane => lane.columns).find(column => column[0] === id)?.[1] || 'Settings';
  function saveDeviceSheet() { return JSON.parse(JSON.stringify(deviceSheet)); }
  function restoreDeviceSheet(saved) {
    const known = new Set(deviceLanes.flatMap(lane => lane.columns.map(column => column[0]))), names = list => Array.isArray(list) ? list.filter(id => known.has(id)) : [];
    deviceSheet.sort = known.has(saved?.sort?.field) ? { field: saved.sort.field, direction: saved.sort.direction === 'desc' ? 'desc' : 'asc' } : null;
    deviceSheet.widths = Object.fromEntries(Object.entries(saved?.widths ?? {}).filter(([id, width]) => known.has(id) && Number.isFinite(width) && width >= 36 && width <= 640));
    deviceSheet.hidden = names(saved?.hidden);
    deviceSheet.kept = Object.fromEntries(deviceLanes.filter(lane => Array.isArray(saved?.kept?.[lane.id])).map(lane => [lane.id, names(saved.kept[lane.id])]));
    deviceSheet.closed = Object.fromEntries(deviceLanes.filter(lane => saved?.closed?.[lane.id] === true).map(lane => [lane.id, true]));
  }
  /** The columns drawn now, each with its lane, and a gap of bare sheet before every lane after the first. */
  function deviceColumns(gaps = false) {
    const out = [];
    for (const lane of deviceLanes) {
      const shown = lane.columns.filter(([id]) => deviceFixed.has(id) || !deviceSheet.hidden.includes(id) && (laneOpen(lane.id) || deviceKept(lane.id).includes(id)));
      // A lane told to keep nothing is still there to open.
      const mine = (shown.some(([id]) => id !== 'settings') ? shown : [[lane.id + ':none', '', 130], ...shown]).map(([id, label, width]) => ({ id, label, width: deviceSheet.widths[id] ?? widthAtText(width, pageTextSize()), lane: lane.id, blank: id.endsWith(':none') }));
      if (gaps && out.length) out.push({ id: 'gap:' + lane.id, gap: true, width: 12 });
      out.push(...mine);
    }
    return out;
  }
  // ── The rows ──
  const ipOf = address => String(address ?? '').split('/')[0];
  const shortName = serial => ({ RIO: 'RIO ', RCP: 'RCP ' }[String(serial).slice(3, 6).toUpperCase()] ?? 'Gateway ') + shortSerial(serial);
  function deviceSortValue(row, field) {
    const d = device(row.id);
    return String({ number: controllerNumber(show, row) ?? '', name: showName(show, row), serial: row.serial, status: d?.online ? '1' : d?.online === false ? '2' : '3', lan: ipOf(lanOf(show, row)), additional: row.extraLans.length || '', connection: hubbleAddress(row), cameras: camerasOn(show, row.id).map(camera => camera.number).join(' '), remi: receivesCount(row) ?? '', sync: controllerSync(row).text }[field] ?? '');
  }
  const receivesCount = row => row.kind === 'RIO' || row.spare ? null : show.cameras.filter(camera => hostOf(show, camera)?.serial && hostOf(show, camera).id !== row.id && (row.id === show.master.id ? camera.master : camera.rcps.includes(row.id))).length;
  function deviceGroups() {
    const rank = row => controllerNumber(show, row) ?? 1e9, used = row => row.kind === 'RIO' ? camerasOn(show, row.id).length > 0 : !row.spare, sort = deviceSheet.sort;
    const rows = show.controllers.filter(row => row.serial).map(row => ({ row, value: sort ? deviceSortValue(row, sort.field) : '' })).sort((a, b) => {
      const by = sort ? !a.value || !b.value ? Number(!a.value) - Number(!b.value) : (sort.direction === 'desc' ? -1 : 1) * a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: 'base' }) : 0;
      return by || Number(b.row.id === show.master.id) - Number(a.row.id === show.master.id) || rank(a.row) - rank(b.row) || a.row.serial.localeCompare(b.row.serial);
    }).map(item => item.row), of = keep => rows.filter(keep), found = foundControllers().filter(row => !ignoredControllers.has(row.serial));
    const groups = [
      { id: 'found', label: 'Found on the network', note: found.length + ' · not added', found },
      { id: 'rcps', label: 'Master and RCPs', rows: of(row => row.kind !== 'RIO' && used(row)) },
      { id: 'rios', label: 'RIOs', note: ' · named by camera number', rows: of(row => row.kind === 'RIO' && used(row)) },
      { id: 'spares', label: 'Spares', note: ' · unassigned', rows: of(row => !used(row)) },
    ];
    return groups.filter(group => (group.found ?? group.rows).length).map(group => ({ ...group, subLabel: group.found ? group.note : group.rows.length + (group.note ?? '') }));
  }
  /** What a controller's own row says of its addresses, its cameras and what is still to come off it. */
  // A controller that has just started is why its cameras are off, so it is said for ten minutes.
  const systemOf = id => cameraControlState.systems?.[id] ?? null, minutesUp = id => { const at = systemOf(id)?.startedAt; return at ? Math.max(0, Math.floor((Date.now() - at) / 60000)) : null; };
  const restartedAgo = id => { const up = minutesUp(id); return device(id)?.online && up !== null && up < 10 ? 'Restarted ' + (up < 1 ? 'less than a minute' : up + ' min') + ' ago' : ''; };
  const controllerConnectionText = d => restartedAgo(d?.id) ? 'Restarted' : connectionText(d?.online);
  setInterval(() => { if (show.controllers.some(row => { const up = minutesUp(row.id); return up !== null && up < 12; })) { renderDeviceSheet(); paintSidePanel(); } }, 30000);
  function controllerSync(row) {
    const waits = device(row.id)?.online === false, step = sendState.controllers[row.id], working = Object.entries(sendState.cameras).filter(([id]) => planCamera(id) && hostOf(show, planCamera(id))?.id === row.id), busy = working.find(([, at]) => at.active);
    if (step?.active) return { text: step.text, tone: 'go' };
    if (busy) return { text: 'Configuring camera ' + planCamera(busy[0]).number + (working.length > 1 ? ' · ' + (working.length - 1) + ' queued' : ''), tone: 'go' };
    if (sendState.failed[row.id]) return { text: whyWords(sendState.failed[row.id]), tone: 'bad' };
    const clash = lanClashOf(row.id) ?? typedTwice(show, row);
    if (clash) return { text: 'Same LAN IP as ' + clash.other, tone: 'bad' };
    const swap = waitingSwap();
    if (swap && (swap.a === row.id || swap.b === row.id)) return { text: swap.short, tone: 'wait' };
    const removals = show.removals.filter(item => item.controller === row.id), moved = show.cameras.some(camera => hostOf(show, camera)?.id === row.id && cameraDifference(show, camera).place), own = pendingGroups.some(group => group.id === 'controller:' + row.id);
    if (removals.length && waits) return { text: removals.length === 1 ? 'Camera ' + removals[0].number + ' deletion pending' : removals.length + ' deletions pending', tone: 'wait' };
    if (row.clearFirst && waits) return { text: 'Clears when online', tone: 'wait' };
    if (own || removals.length || moved) return waits ? { text: 'Waiting for controller', tone: 'wait' } : { text: 'Not sent', tone: 'wait' };
    const there = observed.existing?.[row.id]?.length ?? 0;
    if (there) return { text: countOf(there, 'existing camera'), tone: 'ask' };
    return { text: row.kind === 'RIO' && !camerasOn(show, row.id).length || row.spare ? 'No cameras' : 'In sync', tone: 'ok' };
  }
  /** Two RIOs that are to trade places while one of them isn't there. */
  function waitingSwap() {
    for (const camera of show.cameras) {
      const a = camera.confirmed?.controller, b = hostOf(show, camera)?.id;
      if (!a || !b || a === b || planController(a)?.kind !== 'RIO' || planController(b)?.kind !== 'RIO') continue;
      const back = show.cameras.find(other => other.confirmed?.controller === b && hostOf(show, other)?.id === a);
      const off = [a, b].find(id => device(id)?.online === false);
      if (!off || !back && camerasOn(show, a).length) continue;
      if (!back) continue;
      const name = id => spokenName(show, planController(id)), started = show.cameras.some(other => [a, b].includes(hostOf(show, other)?.id) && other.confirmed?.controller === hostOf(show, other)?.id) || sendState.state !== 'idle' && sendState.done > 0;
      return { a, b, off, short: started ? 'Swap interrupted' : 'Waiting for ' + name(off), text: name(a) + ' and ' + name(b) + (started ? ': swap interrupted. Resumes when ' + name(off) + ' is online' : ': swap waiting for ' + name(off)) };
    }
    return null;
  }
  function deviceLanChanged(row) {
    const ids = (pendingGroups.find(item => item.id === 'controller:' + row.id)?.lines ?? []).map(line => line.id), at = part => ids.filter(id => id.includes(part)).map(id => id.slice(id.indexOf(part) + part.length)), added = at(':lan+:'), gone = at(':lan-:'), main = lanOf(show, row);
    const lan = added.includes(main) || !main && gone.length > 0;
    return { lan, additional: row.extraLans.some(item => added.includes(item.address)) || !lan && gone.length > 0 };
  }
  // ── What each cell holds, as Hubble's grid asks for it ──
  const deviceRefused = new Map();
  function deviceModel(row, column) {
    const d = device(row.id), text = (value, more = {}) => ({ value: String(value ?? ''), ...more }), only = value => ({ value: String(value ?? ''), readOnly: true });
    switch (column) {
      case 'number': return row.kind === 'RIO' || row.spare ? only(controllerNumber(show, row)) : text(controllerNumber(show, row));
      case 'name': return row.kind === 'RIO' && !camerasOn(show, row.id).length || row.spare ? only('Spare') : text(showName(show, row));
      case 'serial': return { ...only(row.serial), identifies: true };
      case 'status': return { status: { tone: d?.online ? 'healthy' : 'off', text: controllerConnectionText(d) }, value: controllerConnectionText(d) };
      case 'lan': return controllerNumber(show, row) === null || row.spare ? only('') : text(ipOf(lanOf(show, row)));
      case 'additional': return only(row.extraLans.length ? '+' + row.extraLans.length : '');
      case 'connection': return only(hubbleAddress(row));
      case 'cameras': return only(deviceCamerasText(row));
      case 'remi': { const count = receivesCount(row); return only(count === null ? '' : 'Receives ' + countOf(count, 'camera')); }
      case 'sync': return only(controllerSync(row).text);
      default: return null;
    }
  }
  const deviceCamerasText = row => { const on = camerasOn(show, row.id); return on.length > 2 ? listWords(on.map(camera => camera.number)) : on.map(camera => camera.number + ' · ' + camera.name).join(', '); };
  const deviceHost = () => $('device-sheet') ?? $('devices-work');
  const deviceCellAt = ({ rowId, columnId }) => deviceHost()?.querySelector('td[data-hubble-row="' + CSS.escape(rowId) + '"][data-hubble-column="' + CSS.escape(columnId) + '"]') ?? null;
  function deviceGridCell(address) {
    const row = planController(address.rowId), model = row && deviceCellAt(address) && deviceModel(row, address.columnId);
    if (!model) return null;
    const cell = { ...model }, d = device(row.id), offline = d?.online === false, key = row.id + ':' + address.columnId, changed = deviceLanChanged(row);
    if (offline && ['connection', 'cameras', 'remi', 'additional'].includes(address.columnId)) cell.stale = { reason: spokenName(show, row) + ' is offline' };
    if (address.columnId === 'lan' && changed.lan || address.columnId === 'additional' && changed.additional) cell.notSent = offline ? { waitingFor: spokenName(show, row) } : true;
    if (address.columnId === 'lan' && cell.value) { const holder = addressHolder(show, cell.value, { controller: row.id, camera: '' }); if (holder) cell.invalid = cell.value + ' is already assigned to ' + holder; else if (!ipv4(cell.value)) cell.invalid = 'Not an IP address'; else { const warn = offCameraNetwork(cell.value); if (warn) cell.attention = warn; } }
    const refused = deviceRefused.get(key);
    if (refused) { if (refused.over === model.value) return { ...cell, value: refused.text, invalid: refused.reason }; deviceRefused.delete(key); }
    return cell;
  }
  /** A LAN IP the cameras can't be reached from: none of them is on its network. */
  function offCameraNetwork(address) {
    const ips = show.cameras.map(camera => String(camera.settings.ip ?? '')).filter(ipv4), net = text => text.split('.').slice(0, 2).join('.');
    return ips.length && !ips.some(ip => net(ip) === net(address)) ? address + ' is not on the camera network (' + net(ips[0]) + '.x.x). The controller cannot reach the cameras.' : '';
  }
  function commitDeviceEdits({ edits }) {
    let next = show; const said = [];
    for (const { rowId, columnId, value } of edits) {
      const row = next.controllers.find(item => item.id === rowId), text = String(value ?? '').trim();
      if (!row) continue;
      deviceRefused.delete(rowId + ':' + columnId);
      try {
        if (columnId === 'name') { if (row.kind !== 'RIO' && edits.length === 1 && text && text !== showName(show, row)) { void askRenameController(row, text); renderDeviceSheet(); return; } next = renameController(next, rowId, text); said.push(spokenName(show, row) + ' renamed'); }
        else if (columnId === 'number') { next = numberController(next, rowId, Number(text)); said.push(showName(show, row) + ' renumbered to ' + text); }
        else if (columnId === 'lan') { if (text && !ipv4(ipOf(text))) throw new EditRefused('Not an IP address'); next = setLan(next, rowId, text); said.push((row.kind === 'RIO' ? spokenName(show, row) : showName(show, row)) + ': LAN IP set to ' + (text || 'Defaults')); }
      } catch (error) { if (!(error instanceof EditRefused)) throw error; deviceRefused.set(rowId + ':' + columnId, { text, reason: error.message, over: deviceModel(row, columnId)?.value ?? '' }); }
    }
    if (!samePlans(next, show)) editPlan(said.length > 1 ? countOf(said.length, 'controller setting') + ' changed' : said[0], () => next);
    else renderDeviceSheet();
  }
  async function askRenameController(row, name) {
    const was = showName(show, row);
    if (await askFirst({ title: 'Rename ' + was + ' to ' + name + '?', message: 'Button Matrix keys that reference ' + was + ' are updated automatically.', confirmLabel: 'Rename' })) editPlan(was + ' renamed to ' + name, plan => renameController(plan, row.id, name), { undo: true });
  }
  // ── Drawing it ──
  function deviceFrozen(column, columns) {
    if (!['number', 'name'].includes(column.id)) return ['', ''];
    const left = column.id === 'name' ? columns[0].width : 0;
    return [' data-hubble-frozen' + (column.id === 'name' ? '="edge"' : ''), '--hubble-frozen-left:' + left + 'px'];
  }
  const laneSlot = key => '<div data-device-slot="' + esc(key) + '"></div>';
  function deviceMarkup() {
    const columns = deviceColumns(true), gap = tag => '<' + tag + ' aria-hidden="true" ' + SPREADSHEET_LANE_ATTRIBUTES.gap + (tag === 'th' ? ' data-hubble-pinned' : '') + '></' + tag + '>', spans = deviceLanes.map(lane => ({ ...lane, count: columns.filter(column => column.lane === lane.id).length }));
    const sort = deviceSheet.sort, names = columns.map(column => {
      if (column.gap) return '<th aria-hidden="true" ' + SPREADSHEET_LANE_ATTRIBUTES.gap + ' data-hubble-pinned style="--hubble-sheet-pinned-top:var(--hubble-lane-header-height)"></th>';
      const [mark, style] = deviceFrozen(column, columns), active = sort?.field === column.id;
      return '<th scope="col" data-hubble-column-heading data-device-header="' + column.id + '" data-hubble-column="' + column.id + '"' + mark + ' data-hubble-pinned style="--hubble-sheet-pinned-top:var(--hubble-lane-header-height);' + style + '">' + (column.label ? '<button type="button" class="hc-sort-heading" data-hubble-sort="' + (active ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none') + '" data-hubble-key="sort-devices:' + column.id + '" data-device-sort="' + column.id + '">' + esc(column.label) + '</button>' : '<span class="hc-visually-hidden">' + (column.blank ? '' : 'Settings') + '</span>') + '</th>';
    }).join('');
    const line = (row, draw, attributes) => '<tr ' + attributes + '>' + columns.map(column => { if (column.gap) return gap('td'); const [mark, style] = deviceFrozen(column, columns); return draw(column, mark + (style ? ' style="' + style + '"' : '')); }).join('') + '</tr>';
    // What an offline controller's row shows faded: what it is, not what is said about it.
    const fades = new Set(['number', 'name', 'serial', 'lan']);
    const own = row => {
      const d = device(row.id), sync = controllerSync(row), spare = row.spare || row.kind === 'RIO' && !camerasOn(show, row.id).length, drag = row.kind === 'RIO' ? ' data-drag-controller="' + esc(row.id) + '"' : '';
      return line(row, (column, mark) => {
        const id = esc(row.id), cell = (content, classes = '', more = '') => '<td data-hubble-row="' + id + '" data-hubble-column="' + column.id + '"' + mark + (classes || fades.has(column.id) ? ' class="' + (fades.has(column.id) ? 'cv-fades ' : '') + classes + '"' : '') + more + '>' + content + '</td>', refused = deviceRefused.get(row.id + ':' + column.id), value = deviceModel(row, column.id)?.value ?? '';
        if (refused) return cell(sheetText(refused.text));
        if (column.blank) return '<td' + mark + '></td>';
        switch (column.id) {
          case 'settings': return '<td' + mark + ' class="cv-gear"><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="controller-settings:' + id + '" data-action="controller-settings" data-device-id="' + id + '" aria-label="' + esc('Settings for ' + showName(show, row)) + '" data-hubble-tip="Controller settings">' + icon('settings-2') + '</button></td>';
          case 'number': return cell(sheetText(value), row.kind === 'RIO' ? 'cv-quiet' : '', row.kind === 'RIO' && value ? ' data-hubble-tip="RIO number follows its camera"' : '');
          case 'name': return cell('<span class="cv-device-name">' + sheetText(value) + '</span>' + (row.id === show.master.id ? '<span data-hubble-tag data-tone="healthy">Master</span>' : ''), row.name ? '' : 'cv-quiet', row.name || spare ? '' : ' data-hubble-tip="Named automatically from Defaults. Type to override."');
          case 'serial': return cell('<span' + drag + '>' + esc(row.serial) + '</span>', '', ' data-drop-controller="' + id + '"');
          case 'status': return cell(esc(controllerConnectionText(d)), '', restartedAgo(row.id) ? ' data-hubble-tip="' + esc(restartedAgo(row.id)) + '"' : '');
          case 'connection': return cell(pageLink(value, spokenName(show, row)) + (row.hubbleIp ? ' <small>custom</small>' : ''), row.hubbleIp ? '' : 'cv-quiet', row.hubbleIp || row.remiIp ? ' data-hubble-tip="' + esc('Custom. REMI uses ' + (row.remiIp || row.hubbleIp)) + '"' : '');
          // The address it has now, beside one that can be typed over.
          case 'lan': return cell(sheetText(value) + (row.confirmed?.lans.some(lan => ipOf(lan.address) === value) ? pageOpener(value, spokenName(show, row)) : ''));
          case 'additional': return cell(value ? '<button type="button" class="cv-cell-link" tabindex="-1" data-action="controller-settings" data-device-id="' + id + '">' + value + '</button>' : sheetText(''), 'cv-quiet');
          case 'cameras': return cell(spare && row.kind === 'RIO' ? '<button type="button" class="cv-cell-link cv-dim" tabindex="-1" data-action="assign-camera" data-device-id="' + id + '">Assign a camera</button>' : spare ? '<button type="button" class="cv-cell-link cv-dim" tabindex="-1" data-action="assign-camera" data-device-id="' + id + '">Assign</button>' : sheetText(value), 'cv-quiet');
          case 'sync': return cell('<span class="cv-sync" data-tone="' + sync.tone + '"><span>' + esc(sync.text) + '</span></span>');
          default: return cell(sheetText(value), column.id === 'lan' ? '' : 'cv-quiet');
        }
      }, 'data-device-row="' + esc(row.id) + '"' + (d?.online === false ? ' data-stale' : '') + (row.id === selectedDeviceId ? ' data-selected' : ''));
    };
    const there = row => { const left = row.left?.length ?? row.existing?.length; return left ? countOf(left, 'existing camera') : ''; };
    const found = row => line(row, (column, mark) => {
      const id = esc(row.id), cell = (content, more = '') => '<td' + mark + more + '>' + content + '</td>', drag = /^CY-RIO-/i.test(row.serial) ? ' data-drag-found="' + id + '"' : '';
      switch (column.id) {
        case 'name': return cell('<span data-hubble-tag data-tone="healthy">Found</span>');
        case 'serial': return cell('<span' + drag + '>' + esc(row.serial) + '</span>');
        case 'status': return cell(status(true));
        case 'connection': return cell(pageLink(row.address || row.base || '', shortName(row.serial)), ' class="cv-quiet"');
        case 'cameras': return cell('<button type="button" data-hubble-button="other" data-hubble-key="add-found:' + id + '" data-action="add-found" data-found-id="' + id + '">Add…</button> <button type="button" data-hubble-button="quiet" data-hubble-key="ignore-found:' + id + '" data-action="ignore-found" data-serial="' + esc(row.serial) + '">Ignore</button>', ' class="cv-buttons"');
        case 'remi': return cell(esc(there(row)), ' class="cv-quiet"');
        case 'sync': return cell('<span class="cv-sync" data-tone="ok"><span>Not added</span></span>');
        case 'number': case 'lan': case 'additional': return cell('<span data-hubble-cell-empty></span>', ' class="cv-quiet"');
        default: return cell('');
      }
    }, 'data-device-found="' + esc(row.id) + '"');
    const groups = deviceGroups();
    if (!groups.length) return '<div class="cv-empty"><b>No controllers yet</b><span>Discovered and added controllers appear here. Cameras can be planned first.</span><div><button type="button" data-hubble-button="other" data-hubble-key="discover-first" data-action="add-controller">' + icon('search') + 'Discover controllers</button></div></div>';
    return '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll data-hubble-lanes><table class="hc-grid cv-devices" role="grid" data-hubble-sheet data-device-sheet aria-label="Devices" style="width:' + columns.reduce((sum, column) => sum + column.width, 0) + 'px"><colgroup>' + columns.map(column => '<col style="width:' + column.width + 'px">').join('') + '</colgroup><thead><tr>' + spans.map((lane, index) => (index ? gap('th') : '') + '<th scope="colgroup" data-hubble-lane-header data-hubble-pinned data-device-group-header="' + lane.id + '" colspan="' + lane.count + '">' + laneSlot('header:' + lane.id) + '</th>').join('') + '</tr><tr>' + names + '</tr></thead><tbody>' +
      groups.map(group => '<tr data-device-section="' + group.id + '"><td colspan="' + columns.length + '" ' + SPREADSHEET_LANE_ATTRIBUTES.heading + '>' + laneSlot('heading:' + group.id) + (group.id === 'found' && group.found.length > 1 ? '<button type="button" class="cv-add-all" data-hubble-button="quiet" data-hubble-key="add-all-found" data-action="add-all-found">Add all as spares</button>' : '') + '</td></tr>' + (group.found ? group.found.map(found) : group.rows.map(own)).join('')).join('') + '</tbody></table></div></div>';
  }
  // Hubble's own pieces (each lane's header, the line over each group) are made once and put into each new drawing.
  const devicePieces = new Map();
  function devicePiece(key) {
    const [type, id] = key.split(':'), piece = { slot: document.createElement('div'), controls: null, gone: false };
    const keep = mounted => { if (piece.gone) mounted.dispose(); else { piece.controls = mounted; mounted.refresh(); } };
    if (type === 'heading') void mountSpreadsheetLaneHeading({ root: piece.slot, getHeading: () => { const group = deviceGroups().find(item => item.id === id); return { label: group?.label ?? '', subLabel: group?.subLabel ?? '' }; } }).then(keep, () => {});
    else void mountSpreadsheetColumnGroup({ root: piece.slot, getGroup: () => deviceLaneGroup(id), onChange(next) { deviceSheet.closed = { ...deviceSheet.closed, [id]: !next.expanded }; deviceSheet.kept = { ...deviceSheet.kept, [id]: [...next.collapsedColumnIds] }; redrawDevices(); }, onError: error => sheetProblem(error, sheetHitProblem('Devices')) }).then(keep, () => {});
    return piece;
  }
  function deviceLaneGroup(id) {
    const lane = deviceLanes.find(item => item.id === id), columns = lane.columns.filter(([column]) => !deviceFixed.has(column) && !deviceSheet.hidden.includes(column)).map(([column, label]) => ({ id: column, label }));
    return { id, label: lane.label, columns, expanded: laneOpen(id), collapsedColumnIds: deviceKept(id).filter(column => columns.some(item => item.id === column)) };
  }
  let deviceGrid = null, deviceView = null, deviceResize = null, deviceColumnsMenu = null, deviceMounting = null, deviceTyping = false, deviceDrawLate = false;
  function redrawDevices() { renderDeviceSheet(); deviceColumnsMenu?.refresh?.(); remember(); }
  function renderDeviceSheet() {
    const host = deviceHost();
    if (!host || !planLoaded) return;
    // A cell being typed in keeps its sheet under it. What changed meanwhile is drawn as it closes.
    if (deviceTyping) { deviceDrawLate = true; return; }
    const markup = deviceMarkup();
    if (host.paintedMarkup === markup) { deviceGrid?.refresh(); paintSidePanel(); return; }
    const scroll = host.querySelector('.hc-scroll'), made = document.createElement('template');
    host.paintedMarkup = markup; made.innerHTML = markup;
    const table = scroll?.querySelector('table'), fresh = made.content.querySelector('table');
    if (table && fresh) { /* Only the width: Hubble keeps the sheet's text size on the same element. */ table.style.width = fresh.style.width; table.replaceChildren(...fresh.childNodes); }
    else { dropDeviceGrid(); host.replaceChildren(made.content); }
    icons();
    const now = host.querySelector('table'), seen = new Set();
    if (now) {
      markDeviceLanes(now);
      for (const place of now.querySelectorAll('[data-device-slot]')) { const key = place.dataset.deviceSlot, piece = devicePieces.get(key) ?? devicePiece(key); seen.add(key); devicePieces.set(key, piece); place.replaceWith(piece.slot); }
      if (!deviceMounting) deviceMounting = mountDeviceGrid(now);
    }
    for (const [key, piece] of devicePieces) if (seen.has(key)) piece.controls?.refresh(); else { piece.gone = true; piece.controls?.dispose(); devicePieces.delete(key); }
    deviceResize?.refresh(); deviceGrid?.refresh(); deviceView?.refresh?.();
    paintSidePanel();
  }
  const paintDeviceSheet = renderDeviceSheet;
  function markDeviceLanes(table) {
    const columns = deviceColumns(true), gaps = new Set(columns.flatMap((column, index) => column.gap ? [index] : [])), rows = [...table.rows], group = row => !row || !!row.querySelector('[' + SPREADSHEET_LANE_ATTRIBUTES.heading + ']');
    for (const [at, row] of rows.entries()) {
      if (group(row)) continue;
      let index = 0;
      for (const cell of row.cells) {
        const span = cell.colSpan || 1;
        if (!(gaps.has(index) && span === 1)) cell.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell, [index === 0 || gaps.has(index - 1) ? 'start' : '', index + span >= columns.length || gaps.has(index + span) ? 'end' : '', at === 0 ? 'top' : '', at === rows.length - 1 ? 'bottom' : ''].filter(Boolean).join(' '));
        index += span;
      }
    }
  }
  function dropDeviceGrid() { forgetSheetTextSize(deviceGrid); deviceGrid?.dispose(); deviceView?.dispose?.(); deviceResize?.dispose(); deviceGrid = deviceView = deviceResize = deviceMounting = null; }
  async function mountDeviceGrid(table) {
    const viewport = table.closest('.hc-scroll'), mine = {}, live = () => table.isConnected;
    mountDeviceGrid.now = mine;
    try {
      const view = mountSpreadsheetViewport({ root: table, viewport, sheet: sheetZoomName('devices'), zoomControl: viewBody.querySelector('[data-sheet-zoom="devices"]') ?? undefined, getFrozen: () => frozenCellsOf(table), onZoom(ratio) { mine.scale = ratio; deviceGrid?.refresh(); deviceResize?.refresh(); } });
      const grid = await mountSpreadsheetControls({ root: table, viewport, extendedEditing: true, cellStates: true, cellEditor: true, textSize: pageTextSize(),
        getRows: () => [...table.querySelectorAll('tr[data-device-row]')].map(row => row.dataset.deviceRow),
        getColumns: () => deviceColumns().filter(column => !column.blank && column.id !== 'settings').map(column => ({ id: column.id, label: deviceColumnLabel(column.id), fill: ['number', 'name', 'lan'].includes(column.id) ? 'series' : 'copy' })),
        getCell: deviceGridCell, onEdit: commitDeviceEdits, onHistory(direction) { cameraHistoryStep('', direction); },
        onEditStart() { deviceTyping = true; }, onEditEnd() { deviceTyping = false; if (deviceDrawLate) { deviceDrawLate = false; setTimeout(renderDeviceSheet, 0); } },
        onSelection(address) { if (address && address.rowId !== selectedDeviceId) selectedDeviceId = address.rowId; },
        onError: error => sheetProblem(error, sheetHitProblem('Devices')) });
      if (!live() || mountDeviceGrid.now !== mine) { grid.dispose(); void view.then(item => item.dispose(), () => {}); return; }
      deviceGrid = grid; followSheetTextSize(grid, table); grid.refresh();
      deviceView = await view;
      deviceResize = await mountSpreadsheetResize({ root: table, viewport, getScale: () => mine.scale ?? 1,
        getItems: () => [...table.querySelectorAll('th[data-device-header]')].filter(head => head.dataset.deviceHeader !== 'settings' && !head.dataset.deviceHeader.includes(':')).map(head => ({ id: head.dataset.deviceHeader, header: head, axis: 'column', label: deviceColumnLabel(head.dataset.deviceHeader), size: head.offsetWidth, min: 36, max: 640 })),
        onResize({ id }, size) { deviceSheet.widths = { ...deviceSheet.widths, [id]: Math.round(size) }; redrawDevices(); } });
      mountDeviceColumns();
    } catch (error) { sheetProblem(error, sheetNotSetUp('Devices')); }
  }
  function mountDeviceColumns() {
    const place = root.querySelector('[data-part-head="devices"] [data-device-columns]');
    if (!place || deviceColumnsMenu) return;
    deviceColumnsMenu = {};
    const laneOf = id => deviceLanes.find(lane => lane.columns.some(column => column[0] === id)), show_ = changes => { const hidden = new Set(deviceSheet.hidden); for (const { id, visible } of changes) for (const column of String(id).startsWith('lane:') ? deviceLaneGroupAll(id.slice(5)) : [id]) if (visible) hidden.delete(column); else hidden.add(column); deviceSheet.hidden = [...hidden]; redrawDevices(); };
    const deviceLaneGroupAll = id => deviceLanes.find(lane => lane.id === id).columns.map(column => column[0]).filter(column => !deviceFixed.has(column));
    void mountSpreadsheetColumnEditor({ root: place, getItems: () => deviceLanes.map(lane => ({ id: 'lane:' + lane.id, label: lane.label, expanded: laneOpen(lane.id), fields: lane.columns.filter(([id]) => !deviceFixed.has(id)).map(([id, label]) => ({ id, label, visible: !deviceSheet.hidden.includes(id), shownWhenCollapsed: deviceKept(lane.id).includes(id) })) })),
      onVisibilityChange: (id, visible) => show_([{ id, visible }]), onVisibilityChanges: show_,
      onExpandedChange(id, expanded) { deviceSheet.closed = { ...deviceSheet.closed, [String(id).slice(5)]: !expanded }; redrawDevices(); },
      onShownWhenCollapsedChanges(changes) { for (const { id, shownWhenCollapsed } of changes) { const lane = laneOf(id)?.id; if (lane) deviceSheet.kept = { ...deviceSheet.kept, [lane]: shownWhenCollapsed ? [...new Set([...deviceKept(lane), id])] : deviceKept(lane).filter(column => column !== id) }; } redrawDevices(); },
    }).then(controls => { deviceColumnsMenu = controls; }, error => { deviceColumnsMenu = null; sheetProblem(error, sheetNotSetUp('Devices')); });
  }
  root.addEventListener('click', event => {
    const field = event.target.closest?.('[data-device-sort]')?.dataset.deviceSort;
    if (!field) return;
    deviceSheet.sort = deviceSheet.sort?.field === field ? deviceSheet.sort.direction === 'asc' ? { field, direction: 'desc' } : null : { field, direction: 'asc' };
    redrawDevices();
  });
  root.addEventListener('contextmenu', event => {
    const id = event.target.closest?.('tr[data-device-row]')?.dataset.deviceRow, row = id && planController(id);
    if (!row) return;
    event.preventDefault(); popMenu(event.target.closest('td') ?? event.target, showName(show, row), controllerItems(row), { go: 'Controller' }, { x: event.clientX, y: event.clientY });
  });
  // A controller's own web page, opened in Safari from its address. A module page can't open a window itself, so it asks the
  // module to. A second press while Safari is still coming up would open it twice.
  const openableAddress = value => { const address = ipOf(String(value ?? '')).trim(); return moduleBridge?.openDevicePage && ipv4(address) ? address : ''; };
  const openWords = address => ' data-action="open-device-page" data-address="' + esc(address) + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '"';
  function pageLink(value, name) { const address = openableAddress(value); return address ? '<button type="button" class="hc-ip-link" data-hubble-link tabindex="-1" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-key="open-page:' + esc(address) + '"' + openWords(address) + '>' + esc(address) + '</button>' : esc(value || ''); }
  function pageOpener(value, name) { const address = openableAddress(value); return address ? '<button type="button" class="hc-ip-open" data-hubble-button="quiet" data-icon-only="true" tabindex="-1" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-key="open-lan:' + esc(address) + '"' + openWords(address) + '>' + icon('external-link') + '</button>' : ''; }
  root.addEventListener('mousedown', event => { if (event.target.closest?.('.hc-controller-open, .hc-ip-open')) event.preventDefault(); });
  root.addEventListener('click', event => { const button = event.target.closest?.('[data-action="open-device-page"]'); if (button) { event.stopPropagation(); openDevicePage(button.dataset.address); } });
  const pagesOpening = new Set();
  function openDevicePage(address) {
    if (!openableAddress(address) || pagesOpening.has(address)) return;
    pagesOpening.add(address);
    void moduleBridge.openDevicePage(address).catch(error => failureToast('Its web page could not be opened', { detail: error?.message })).finally(() => pagesOpening.delete(address));
  }
  function initializeDeviceWorkflow() { $('devices-work').innerHTML = '<div data-role="device-sheet-group" class="cv-devices-group hc-controller cv-sheet-fill"><div data-role="device-sheet" class="cv-sheet-fill" data-hubble-region aria-label="Devices"></div></div>'; }
  const syncDeviceControls = () => {};

  // ── A RIO dragged by its serial onto a camera or onto another RIO ──
  // Hubble's grid takes a press in its cells to select, so a press on a RIO's serial is the page's: a click still picks the
  // cell, and a drag carries the RIO.
  const dropAt = (x, y) => {
    const element = document.elementFromPoint(x, y), cell = element?.closest?.('td[data-camera][data-column="source"]'), row = element?.closest?.('tr[data-device-row]');
    if (cell) { const camera = planCamera(cell.dataset.camera), host = camera && hostOf(show, camera); return camera ? { camera: camera.id, controller: host?.kind === 'RIO' && host.serial ? host.id : '', at: cell } : null; }
    if (row && planController(row.dataset.deviceRow)?.kind === 'RIO') return { controller: row.dataset.deviceRow, at: row.querySelector('[data-drop-controller]') ?? row };
    return null;
  };
  root.addEventListener('pointerdown', event => {
    const from = event.button === 0 ? event.target.closest?.('[data-drag-controller], [data-drag-found]') : null;
    if (!from) return;
    const found = from.dataset.dragFound ? results.find(row => row.id === from.dataset.dragFound) : null, id = from.dataset.dragController ?? '', cell = from.closest('td[data-hubble-row]'), start = { x: event.clientX, y: event.clientY };
    if (!found && !id) return;
    event.stopPropagation(); event.preventDefault();
    let label = null, to = null;
    const can = target => target && !(id && target.controller === id) && (target.camera || camerasOn(show, target.controller).length > 0) ? target : null;
    const move = now => {
      now.stopPropagation();
      if (!label && Math.hypot(now.clientX - start.x, now.clientY - start.y) < 5) return;
      if (!label) { label = document.createElement('div'); label.className = 'cv-drag-label'; label.textContent = shortName(found?.serial ?? planController(id)?.serial ?? ''); document.body.append(label); }
      label.style.translate = now.clientX + 12 + 'px ' + (now.clientY + 10) + 'px';
      const next = can(dropAt(now.clientX, now.clientY));
      if (next?.at !== to?.at) { to?.at.removeAttribute('data-cv-drop'); next?.at.setAttribute('data-cv-drop', ''); }
      to = next;
    };
    const end = now => {
      for (const [type, act] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', escape]]) window.removeEventListener(type, act, true);
      const dragged = !!label; label?.remove(); to?.at.removeAttribute('data-cv-drop');
      if (!dragged) { if (cell && now.type === 'pointerup') deviceGrid?.select({ rowId: cell.dataset.hubbleRow, columnId: cell.dataset.hubbleColumn }, undefined, { focus: true }); return; }
      if (now.type !== 'pointerup' || !to) return;
      const used = to.controller && camerasOn(show, to.controller).length, target = used ? 'r:' + to.controller : 'c:' + to.camera;
      if (found) void openAssign({ found }, target);
      else if (!camerasOn(show, id).length) void openAssign({ id }, target);
      else if (to.controller) void askSwap(id, to.controller);
      else void askTake(to.camera, id);
    };
    const escape = key => { if (key.key === 'Escape') { key.stopPropagation(); end(key); } };
    for (const [type, act] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', escape]]) window.addEventListener(type, act, true);
  }, true);
