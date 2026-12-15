  // ── Devices on Hubble's grid ─────────────────────────────────────────────────────────────────
  // The Devices sheet is a grid like the camera sheets (asked for Nov 27, 2026): click, drag or
  // Shift+arrows select, typing, F2 or a double-click edits a cell's box, Enter moves down as in the
  // Button Matrix, and Delete, paste and the fill handles work on a selection. Hubble keeps undo and
  // redo for it (module-spreadsheet-history-v1): Command+Z and Shift+Command+Z step back and forward
  // through cell edits and removed devices. An address change still waits under Not sent, or goes
  // at once in Auto send, whether it was typed or undone.
  let deviceGrid = null, deviceGridReady = null, replayingDeviceStep = false;
  // Hubble draws each cell's state (module-spreadsheet-cell-states-v1): what a device reports is read-only, Status is a
  // dot and a word, a change the device does not have yet carries Not sent (Pending while the device is offline), an
  // offline device's last known values are dimmed, and a value that was refused is outlined. It draws the sheet as lanes
  // too. `deviceGridDrawn` is true once Hubble's grid is mounted on the sheet. `var`, because the sheet is drawn before
  // this file is reached.
  var deviceGridDrawn = false;
  const deviceSendingResults = ['Pending', 'In sync', 'Verified', 'Sending', 'Verifying', 'Queued', 'Offline · unsent'];
  // ── Lanes ──
  // Hubble draws the sheet as lanes (module-spreadsheet-lanes-v1): one table whose groups (Device, a lane for each LAN IP,
  // WAN settings, State) each stand apart as a lane, with a gap of bare sheet before each after the first, a header over each that Hubble draws with its
  // collapse box, a heading over each kind of device, and a strip under the table that counts the devices and what is
  // not sent. The sheet is drawn again from markup on every change, so each header, footer and heading is mounted once
  // in an element of its own and moved into its place in the new markup (ui-device-sheet.js leaves a slot for it).
  const deviceLaneParts = new Map();
  /** Changes on this sheet that their devices do not have yet: the WAN rows, or the address each device has in one LAN lane. */
  const deviceNotSent = lane => lane === 'wan' ? lans.filter(row => row.pending && !row.readOnly && row.type === 'WAN' && device(row.device))
    : devices.map(d => deviceNetwork(d).lan[lanIndex(lane)]).filter(row => row?.pending);
  function deviceNotSentFooter(lane) {
    const rows = deviceNotSent(lane), held = new Set(rows.filter(row => device(row.device).online === false).map(row => device(row.device).name));
    if (!rows.length) return {};
    return { text: rows.length + ' not sent', ...(held.size ? { warning: 'Waiting for ' + (held.size === 1 ? [...held][0] : held.size + ' devices') } : {}) };
  }
  /** One group of the sheet's columns, as the lane Hubble draws over it. */
  function deviceLaneGroup(id) {
    const named = list => list.map(([column, label]) => ({ id: column, label: label || (column === 'clearCameras' ? 'Clear cameras' : 'Remove') }));
    // What a lane's header offers to keep while collapsed: every column of the lane but the frozen ones, which stay.
    // A LAN address's lane is its address: the button beside it stays with it and is not listed.
    if (lanIndex(id) >= 0) return { id, label: lanLabel(lanIndex(id)), columns: [{ id, label: 'Address' }], expanded: true, collapsedColumnIds: [id], footer: deviceNotSentFooter(id) };
    const all = id === 'wan' ? [...deviceGroups.wan.closed, ...deviceGroups.wan.open] : deviceLaneColumns[id].filter(([column]) => !deviceFrozenColumns.includes(column));
    const columns = named(all), kept = (deviceLaneKept(id) ?? columns.map(column => column.id)).filter(column => columns.some(item => item.id === column));
    const group = { id, label: id === 'device' ? 'Device' : id === 'state' ? 'State' : deviceGroups[id].label, columns, expanded: deviceLaneOpen(id), collapsedColumnIds: kept };
    if (id === 'wan') return { ...group, footer: deviceNotSentFooter('wan') };
    if (id !== 'device') return group;
    const waiting = blankDeviceList().length, offline = devices.filter(d => d.online === false).length;
    return { ...group, footer: { text: plural(devices.length, 'managed device') + (waiting ? ' · ' + waiting + ' planned' : ''), ...(offline ? { warning: offline + ' offline' } : {}) } };
  }
  // ── The Columns list ──
  // Devices has Hubble's Columns editor on its toolbar, as the camera sheets have (asked Dec 14, 2026: "where are the
  // ocllumn editors from devices?"): a Show tick for each column, each lane's Expanded / Collapsed word, and its When
  // collapsed ticks. The number, the name and the bin always stay and are not listed.
  const deviceLaneIds = () => ['device', ...lanLaneIds(), 'wan', 'state'];
  const deviceColumnLane = column => deviceLaneIds().find(lane => deviceLaneGroup(lane).columns.some(item => item.id === column));
  function deviceColumnItems() {
    return deviceLaneIds().map(lane => {
      const group = deviceLaneGroup(lane);
      return { id: 'section:' + lane, label: group.label, expanded: group.expanded,
        fields: group.columns.map(column => ({ id: column.id, label: lane === 'wan' && column.id === 'wan' ? 'WAN summary' : column.label, visible: !deviceColumnHidden(column.id), shownWhenCollapsed: group.collapsedColumnIds.includes(column.id) })) };
    });
  }
  function redrawDeviceColumns() { renderDeviceSheet(); deviceColumnsEditor?.refresh?.(); remember(); }
  function changeDeviceVisibility(changes) {
    const hidden = new Set(deviceSheet.hidden ?? []);
    for (const { id, visible } of changes) {
      const lane = String(id).startsWith('section:') ? id.slice(8) : '';
      for (const column of lane ? deviceLaneGroup(lane).columns.map(item => item.id) : [id]) { if (visible) hidden.delete(column); else hidden.add(column); }
    }
    deviceSheet.hidden = [...hidden];
    redrawDeviceColumns();
  }
  function changeDeviceShownWhenCollapsed(changes) {
    const kept = { ...deviceSheet.kept };
    for (const { id, shownWhenCollapsed } of changes) {
      const lane = deviceColumnLane(id);
      if (!lane) continue;
      const now = kept[lane] ?? deviceLaneGroup(lane).collapsedColumnIds;
      kept[lane] = shownWhenCollapsed ? [...new Set([...now, id])] : now.filter(column => column !== id);
    }
    deviceSheet.kept = kept;
    redrawDeviceColumns();
  }
  let deviceColumnsEditor = null;
  function mountDeviceColumns() {
    const place = root.querySelector('[data-device-columns]');
    if (!place || deviceColumnsEditor) return;
    deviceColumnsEditor = {};
    void mountSpreadsheetColumnEditor({ root: place, getItems: deviceColumnItems,
      onVisibilityChange: (id, visible) => changeDeviceVisibility([{ id, visible }]), onVisibilityChanges: changeDeviceVisibility,
      onExpandedChange(item, expanded) { const lane = String(item).slice(8); if (deviceLaneIds().includes(lane) && lanIndex(lane) < 0) { deviceSheet[lane + 'Open'] = expanded; redrawDeviceColumns(); } },
      onShownWhenCollapsedChanges: changeDeviceShownWhenCollapsed,
    }).then(controls => { deviceColumnsEditor = controls; }, error => { deviceColumnsEditor = null; sheetProblem(error, sheetNotSetUp('Devices')); });
  }
  /** A fold, or a choice of what stays, from a lane's header. */
  function changeDeviceLane(id, next) {
    const before = deviceLaneGroup(id), kept = [...next.collapsedColumnIds];
    const sameKept = kept.length === before.collapsedColumnIds.length && kept.every(column => before.collapsedColumnIds.includes(column));
    if (lanIndex(id) >= 0 || (next.expanded === before.expanded && sameKept)) return;
    deviceSheet[id + 'Open'] = next.expanded;
    if (!sameKept) deviceSheet.kept = { ...deviceSheet.kept, [id]: kept };
    renderDeviceSheet();
    remember();
  }
  /** The line over the rows of one kind of device, or over what was found on the network. */
  function deviceLaneHeading(kind) {
    if (kind === 'found') { const count = deviceGridHost()?.querySelectorAll('tr[data-device-found]').length ?? 0; return { label: 'Found on the network', subLabel: count + ' · Not added yet' }; }
    const count = deviceGridHost()?.querySelector('tr[data-device-section="' + CSS.escape(kind) + '"]')?.dataset.deviceSectionCount ?? '0';
    return { label: kindPlural[kind] ?? kind, subLabel: count + ' · Defaults: ' + deviceSectionNote(kind) };
  }
  function mountDeviceLanePart(key) {
    const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    const part = { slot: document.createElement('div'), controls: null, gone: false };
    part.slot.className = 'cv-lane-slot';
    const keep = mounted => { if (part.gone) mounted.dispose(); else { part.controls = mounted; mounted.refresh(); } };
    if (type === 'heading') void mountSpreadsheetLaneHeading({ root: part.slot, getHeading: () => deviceLaneHeading(id), onError: error => sheetProblem(error, sheetHitProblem('Devices')) }).then(keep, () => {});
    else if (type === 'header') {
      // The header and the footer of a lane are one control. The footer's slot is placed like the header's.
      const footer = { slot: document.createElement('div'), controls: null, gone: false };
      footer.slot.className = 'cv-lane-slot';
      deviceLaneParts.set('footer:' + id, footer);
      void mountSpreadsheetColumnGroup({ root: part.slot, footer: footer.slot, getGroup: () => deviceLaneGroup(id),
        onChange(next) { changeDeviceLane(id, next); }, onError: error => sheetProblem(error, sheetHitProblem('Devices')) }).then(keep, () => {});
    }
    return part;
  }
  /** After a draw: every cell says where it is in the lane, and the headers, footers and headings go into their slots. */
  function placeDeviceLanes() {
    const host = deviceGridHost(), table = host?.querySelector('table[data-device-sheet]');
    if (!deviceGridDrawn || !table) return;
    const columns = deviceDrawnColumns(), gaps = new Set(columns.flatMap((column, index) => column.gap ? [index] : []));
    const lastRow = table.tFoot?.rows[0] ?? table.tBodies[0]?.rows[table.tBodies[0].rows.length - 1];
    for (const row of table.rows) {
      let index = 0;
      for (const cell of row.cells) {
        const span = cell.colSpan || 1;
        if (gaps.has(index) && span === 1) cell.removeAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell);
        else if (!cell.hasAttribute(SPREADSHEET_LANE_ATTRIBUTES.heading)) {
          // Each lane stands apart: a cell after a gap starts its lane and one before a gap ends it, so every lane has its own
          // corners. A cell laid across several lanes (Add, Not ours, the New device note) is one plane across them.
          const words = [index === 0 || gaps.has(index - 1) ? 'start' : '', index + span >= columns.length || gaps.has(index + span) ? 'end' : '', row === table.rows[0] ? 'top' : '', row === lastRow ? 'bottom' : ''].filter(Boolean).join(' ');
          if (cell.getAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell) !== words) cell.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell, words);
        }
        index += span;
      }
    }
    const seen = new Set();
    for (const place of table.querySelectorAll('[data-device-lane-slot]')) {
      const key = place.dataset.deviceLaneSlot;
      seen.add(key);
      if (key.startsWith('header:')) seen.add('footer:' + key.slice(7));
      const part = deviceLaneParts.get(key) ?? mountDeviceLanePart(key);
      deviceLaneParts.set(key, part);
      place.replaceWith(part.slot);
    }
    for (const [key, part] of deviceLaneParts) {
      if (seen.has(key)) part.controls?.refresh();
      else { part.gone = true; part.controls?.dispose(); part.slot.remove(); deviceLaneParts.delete(key); }
    }    mountDeviceResize(table);
    mountDeviceColumns();
    deviceColumnsEditor?.refresh?.();
    deviceResize?.controls?.refresh();
  }
  // A column's edge drags to a width, as on the camera sheets, and the width is kept (deviceSheet.widths). Until
  // Dec 14, 2026 the Devices sheet's widths were fixed ("on devices i can't set the colluumn width").
  let deviceResize = null;
  function mountDeviceResize(table) {
    if (deviceResize?.table === table) return;
    deviceResize?.controls?.dispose();
    const mine = deviceResize = { table, controls: null };
    void mountSpreadsheetResize({ root: table, viewport: table.closest('[data-hubble-sheet-scroll]') ?? table, getScale: () => deviceViewport?.scale ?? 1,
      getItems: () => [...table.querySelectorAll('thead th[data-device-header]')].filter(header => header.dataset.deviceHeader !== 'row' && !deviceButtonColumn(header.dataset.deviceHeader))
        .map(header => { const column = deviceSheetColumns().find(item => item.id === header.dataset.deviceHeader); return { id: header.dataset.deviceHeader, header, axis: 'column', label: column ? deviceColumnName(column) : header.dataset.deviceHeader, size: header.offsetWidth, min: 36, max: 640 }; }),
      onResize({ id }, size) { deviceSheet.widths = { ...deviceSheet.widths, [id]: Math.round(size) }; renderDeviceSheet(); remember(); },
    }).then(controls => { if (deviceResize !== mine) controls.dispose(); else { mine.controls = controls; controls.refresh(); } }, error => sheetProblem(error, sheetNotSetUp('Devices')));
  }
  /** The state of one cell, for Hubble to draw. */
  function deviceCellState(td, address) {
    const d = device(address.rowId), id = address.columnId, state = {};
    if (!deviceGridDrawn || !d) return state;
    const offline = d.online === false;
    if (id === 'status') return { status: { tone: d.online ? 'healthy' : 'off', text: connectionText(d.online) } };
    // What an offline device last said about itself. Its type and serial are the plan's own and stay as they are.
    if (offline && ['base', 'connected', 'cameras'].includes(id)) state.stale = { reason: d.name + ' is offline' };
    if (td.classList.contains('hc-changed')) {
      state.notSent = offline ? { waitingFor: d.name } : true;
      const net = deviceNetwork(d), row = lanIndex(id) >= 0 ? net.lan[lanIndex(id)] : net.wan;
      // A value Hubble would not send, or one whose send failed. Enter, Enter on a refused one asks again.
      if (row?.pending && row.result && !deviceSendingResults.includes(row.result)) {
        if (row.result === 'Error') state.attention = 'The last send to ' + d.name + ' failed. Refresh all, then send again.';
        else state.invalid = row.result;
      }
    }
    return state;
  }
  // ── What each cell holds, as Hubble's sheet asks for it ──
  // A cell holds its value as text (ui-device-sheet.js draws it), and this says what it is: text Hubble's editor types
  // over, a list (WAN Mode), the cameras a device carries (several of a list, ui-prep-assign.js), a button of Hubble's,
  // or read-only. A device mid-send takes no new typing until the send is done, except in the cell already being typed
  // in: what is typed there waits for the send (heldDeviceEdits).
  const deviceBusyReason = d => deviceBusy(d.id) ? 'A send to ' + d.name + ' is running' : undefined;
  const dhcpReason = 'WAN Mode is DHCP';
  const deviceText = (value, more = {}) => ({ value: String(value ?? ''), ...more });
  const deviceReadOnly = value => ({ value: String(value ?? ''), readOnly: true });
  function deviceCellModel(d, column) {
    const net = deviceNetwork(d), held = field => heldDeviceEdits.get(d.id + ':' + field), busy = deviceBusyReason(d);
    const off = reason => reason ? { disabledReason: reason } : {};
    if (lanIndex(column) >= 0) {
      const row = net.lan[lanIndex(column)];
      if (row?.blank) return lanRemoving(row) ? deviceReadOnly('') : { kind: 'button', value: 'Remove blank entry', ...off(busy) };
      return deviceText(held(column) ?? (lanRemoving(row) ? '' : row?.planned), off(busy));
    }
    switch (column) {
      case 'row': return deviceText(held('row') ?? deviceNumber(d.number) ?? '');
      case 'name': return deviceText(d.name);
      case 'type': return deviceReadOnly(d.kind);
      // The box on this name. Not here yet, or Delete, takes it off (ui-box-off-name.js).
      case 'serial': return deviceSerialCell(d);
      case 'status': return deviceReadOnly(connectionText(d.online));
      case 'base': return deviceReadOnly(d.base);
      case 'wan': return deviceReadOnly(net.wan ? net.wan.dhcp ? 'DHCP' : net.wan.planned || 'Static' : '');
      case 'wanMode': return net.wan ? { value: held('wanMode') ?? (net.wan.dhcp ? 'DHCP' : 'Static'), choices: [{ value: 'DHCP', label: 'DHCP' }, { value: 'Static', label: 'Static' }], ...off(busy) } : deviceReadOnly('');
      case 'wanIp': return !net.wan ? deviceReadOnly('') : net.wan.dhcp ? deviceText('', off(dhcpReason)) : deviceText(held('wanIp') ?? net.wan.planned, off(busy));
      case 'gateway': case 'dns1': case 'dns2': return net.wan ? deviceText(held(column) ?? net.wan[column], off(net.wan.dhcp ? dhcpReason : busy)) : deviceReadOnly('');
      case 'connected': return deviceReadOnly(deviceConnectedOn(d));
      case 'cameras': return deviceCamerasCell(d);
      case 'clearCameras': return deviceCamerasOnIt(d) ? { kind: 'button', value: 'Clear all', ...off(busy ?? (sendsRunning > 0 ? 'Wait for the sends to finish' : undefined)) } : deviceReadOnly('');
      // A device with nothing to say holds Hubble's empty dash (deviceSyncMarkup), so its value is empty, not the dash.
      case 'sync': { const text = deviceSyncText(d); return deviceReadOnly(text === '—' ? '' : text); }
      default: return null;
    }
  }
  // A value the page would not take (an address that isn't one, a number another device has, a Name or # emptied by
  // Delete) stays in its cell as it was typed, outlined, with the reason under it, until it is mended: Enter, Enter on it
  // asks again (the page kit's refused value). No toast: the cell says it (the owner's rule, Dec 14, 2026).
  // It stands over what the cell held when it was refused: once that changes another way (a name that renumbers the
  // device, a controller's report), the refusal is about a value no longer there, and the cell shows what it holds.
  const deviceRefused = new Map();
  const deviceModelValue = (id, field) => { const blank = blankDevice(id), d = blank ? null : device(id); return (blank ? blankDeviceCellModel(blank, field) : d ? deviceCellModel(d, field) : null)?.value; };
  function refuseDeviceCell(id, field, raw, message) {
    deviceRefused.set(id + ':' + field, { text: String(raw ?? ''), reason: message, over: deviceModelValue(id, field) });
    renderLans();
  }
  // The cell being typed in, from Hubble's editor (onEditStart and onEditEnd).
  let deviceTyping = null;
  // The sheet's own element, found once and kept while it is on the page. Hubble asks for every cell of the sheet each
  // time it is read, and each cell asked the whole page for this element: on Configuration the devices come after the
  // cameras, so that search went past every camera cell first (374 ms of a text-size press on 288 cameras, measured
  // Dec 13, 2026).
  let deviceGridHostKept = null;
  const deviceGridHost = () => deviceGridHostKept?.isConnected ? deviceGridHostKept : (deviceGridHostKept = $('device-sheet'));
  const deviceGridColumns = () => deviceSheetColumns().filter(column => !deviceButtonColumn(column.id))
    .map(column => ({ id: column.id, label: deviceColumnName(column), fill: column.id === 'name' || column.id === 'row' || lanIndex(column.id) >= 0 || column.id === 'wanIp' ? 'series' : 'copy' }));
  const deviceGridRows = () => [...(deviceGridHost()?.querySelectorAll('tr[data-device-row]') ?? [])].map(row => row.dataset.deviceRow);
  function deviceGridElement({ rowId, columnId }) {
    return deviceGridHost()?.querySelector('td[data-hubble-row="' + CSS.escape(rowId) + '"][data-hubble-column="' + CSS.escape(columnId) + '"]') ?? null;
  }
  function deviceGridCell(address) {
    const { rowId, columnId } = address, td = deviceGridElement(address), blank = blankDevice(rowId), d = blank ? null : device(rowId);
    if (!td || (!blank && !d)) return null;
    const model = blank ? blankDeviceCellModel(blank, columnId) : deviceCellModel(d, columnId);
    if (!model) return null;
    const cell = { ...model, ...(d ? deviceCellState(td, address) : {}) };
    // The cell being typed in is never greyed out under the keyboard; what is typed in it during a send waits for it.
    if (cell.disabledReason && deviceTyping?.rowId === rowId && deviceTyping.columnId === columnId) delete cell.disabledReason;
    const refused = deviceRefused.get(rowId + ':' + columnId);
    if (refused && refused.over !== model.value) deviceRefused.delete(rowId + ':' + columnId);
    else if (refused) Object.assign(cell, { value: refused.text, invalid: refused.reason });
    if (!cell.invalid && !cell.attention) { const warning = deviceCellWarning(blank ?? d, columnId, !!blank); if (warning) cell.attention = warning; }
    return cell;
  }
  // Two devices may share a name, and a LAN IP may be typed that another device has: neither is refused, since the
  // other one may be about to change. The cell says so in the warning colour, with the reason under it; until Dec 14,
  // 2026 a toast said it once, when it was typed.
  function deviceCellWarning(item, columnId, planned) {
    if (columnId === 'name') { const other = sameNamedDevice(item.name, item); return other ? sameNameNote(item.name, other) : ''; }
    const address = planned ? columnId === 'lan1' ? item.lan : '' : lanIndex(columnId) >= 0 ? deviceNetwork(item).lan[lanIndex(columnId)]?.planned : '';
    if (!address || (!planned && lanRemoving(deviceNetwork(item).lan[lanIndex(columnId)]))) return '';
    const owner = lanOwnerName(address, item);
    return owner ? plainAddress(address) + ' is already set on ' + owner : '';
  }
  function commitDeviceGridEdits(batch) {
    newestRemovedDevice = '';
    let refused = 0;
    newestBoxOff = '';
    for (const edit of batch.edits) {
      const key = edit.rowId + ':' + edit.columnId;
      // A value typed or pasted over a refused one is the operator's next try.
      deviceRefused.delete(key);
      if (edit.columnId === 'cameras') { if (!pickDeviceCameras(edit.rowId, edit.value)) refused++; continue; }
      commitDeviceCell(edit.rowId, edit.columnId, edit.value);
      // A box taken off its name is a step of its own (ui-box-off-name.js): the sheet's own step would only put the word back.
      if (deviceRefused.has(key) || edit.columnId === 'serial') refused++;
    }
    // A step that changed nothing is not one Undo should bring back.
    if (refused === batch.edits.length) deviceGrid?.history?.forget(batch);
  }
  // Hubble's buttons in a cell: a blank address entry's Remove and Clear all.
  function pressDeviceCell({ rowId, columnId }) {
    const d = device(rowId);
    if (!d) return;
    if (columnId === 'clearCameras') { reviewDeviceClear(d.id); return; }
    const row = lanIndex(columnId) >= 0 ? deviceNetwork(d).lan[lanIndex(columnId)] : null;
    if (row?.blank && !lanRemoving(row) && !deviceBusy(d.id)) { stageLanRemoval(row); renderLans(); remember(); }
  }
  async function mountDeviceGrid() {
    const host = deviceGridHost();
    if (!host || deviceGrid) return;
    deviceGridDrawn = true;
    host.dataset.cvStates = 'hubble';
    // Hubble's sheet (the page kit): it draws the cells, their states, its editor and its controls, as lanes. The
    // controls' root is the host, so the host is marked; the table carries the mark on its own tag too
    // (ui-device-sheet.js), as the validator asks of every table (kit-sheet-not-marked).
    host.setAttribute('data-hubble-sheet', '');
    host.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, '');
    renderDeviceSheet();
    const options = {
      root: host, viewport: host.querySelector('[data-hubble-sheet-scroll]') ?? host, extendedEditing: true, cellStates: true, cellEditor: true,
      getRows: deviceGridRows, getColumns: deviceGridColumns, getCell: deviceGridCell,
      onEdit: commitDeviceGridEdits,
      onCellAction: pressDeviceCell,
      onEditStart({ address }) { deviceTyping = { ...address }; },
      // Whatever waited while the cell was typed in (a send that started under it) is drawn now.
      onEditEnd(end) {
        deviceTyping = null;
        // A box that has no name yet is named by its own number typed in # (0.9.0). Hubble's editor reports only a
        // change, so the same number kept with Enter or Tab is taken here.
        if (end?.how === 'commit' && end.by === 'text' && end.address?.columnId === 'row' && String(end.text).trim() === String(end.was).trim()) {
          const d = device(end.address.rowId);
          if (d && deviceUnnamed(d) && !deviceBusy(d.id)) commitDeviceCell(d.id, 'row', end.text);
        }
        deviceGrid?.refresh();
      },
      onSelection(address) { if (address && address.rowId !== selectedDeviceId) { selectedDeviceId = address.rowId; paintDeviceSheet(); } },
      onError: error => sheetProblem(error, sheetHitProblem('Devices')),
    };
    try {
      deviceGrid = await mountSpreadsheetControls({ ...options, history: true });
    } catch (error) { sheetProblem(error, sheetNotSetUp('Devices')); return; }
    // Hubble draws the sheet's text at the size the page keeps (ui-text-size.js).
    followSheetTextSize(deviceGrid, host);
    deviceGrid.refresh();
  }

  // Removing a device only takes it off this list, so Undo can put it back, as Undo removal does.
  function restoreRemovedDevice(id) {
    const index = removedDevices.map(entry => entry.device.id).lastIndexOf(id);
    if (index < 0 || device(id)) return;
    removedDevices.push(...removedDevices.splice(index, 1));
    undoDeviceRemoval();
  }
  // The toast's Undo for a removal. While the removal is still the grid's newest step it is undone as that step, so
  // Shift+Command+Z can take the device away again; after another edit it puts the device back directly.
  let newestRemovedDevice = '';
  function undoRemovedDevice(id) {
    if (newestRemovedDevice === id && deviceGrid?.history?.state().undo) deviceGrid.history.undo();
    else restoreRemovedDevice(id);
  }
  const removeManagedDeviceBeforeGrid = removeManagedDevice;
  removeManagedDevice = function(id) {
    const listed = !!device(id);
    const result = removeManagedDeviceBeforeGrid(id);
    if (listed && !device(id) && deviceGrid?.history) {
      const replay = run => () => { replayingDeviceStep = true; try { run(); } finally { replayingDeviceStep = false; } };
      if (!replayingDeviceStep) deviceGrid.history.recordChange({ undo: replay(() => { newestRemovedDevice = ''; restoreRemovedDevice(id); }), redo: replay(() => removeManagedDevice(id)) });
      // Removed just now or by Redo, the removal is the grid's newest step either way.
      newestRemovedDevice = id;
    }
    return result;
  };
  // A redraw draws new cells: the grid paints the selection onto them.
  const renderDeviceSheetBeforeGrid = renderDeviceSheet;
  let drawingDeviceSheet = false;
  // A button that has the keyboard when the sheet is drawn again keeps it: a sort heading, a lane's collapse box (Hubble's
  // own element, which is moved into the new markup), a kind's Defaults link, or a row's button. When that row has left
  // the list (its trash was pressed) the same button of the row now in its place takes the keyboard, and the grid does
  // when no row is left. A cell's box and the cell around a list are kept by the draw itself (deviceSheetKept).
  function deviceSheetButtonFocus(host) {
    const active = document.activeElement;
    if (!host || !active || active === host || !host.contains(active) || active.matches('input, select, textarea')) return null;
    if (active.closest('.cv-lane-slot')) return () => active;
    if (active.dataset.deviceSort) return () => host.querySelector('[data-device-sort="' + CSS.escape(active.dataset.deviceSort) + '"]');
    const section = active.closest('tr[data-device-section]');
    if (section) return () => host.querySelector('tr[data-device-section="' + CSS.escape(section.dataset.deviceSection) + '"] .hc-device-section-link');
    const row = active.closest('tr[data-device-row]'), column = active.closest('td[data-device-column]')?.dataset.deviceColumn;
    if (!row || !column) return null;
    const id = row.dataset.deviceRow, index = [...host.querySelectorAll('tr[data-device-row]')].indexOf(row), action = active.dataset.action;
    return () => {
      const rows = [...host.querySelectorAll('tr[data-device-row]')];
      const cell = (rows.find(item => item.dataset.deviceRow === id) ?? rows[Math.min(index, rows.length - 1)])?.querySelector('td[data-device-column="' + CSS.escape(column) + '"]');
      return (action ? cell?.querySelector('button[data-action="' + CSS.escape(action) + '"]:not(:disabled)') : null) ?? cell?.querySelector('button:not(:disabled)') ?? null;
    };
  }
  renderDeviceSheet = function(...args) {
    const host = deviceGridHost(), focused = deviceSheetButtonFocus(host);
    drawingDeviceSheet = true;
    let drawn;
    try { drawn = renderDeviceSheetBeforeGrid(...args); } finally { drawingDeviceSheet = false; }
    if (deviceSheetSkipped) return drawn;
    placeDeviceLanes();
    deviceGrid?.refresh();
    // Only when the draw took the keyboard away: an action that moved it on purpose (a dialog opening) keeps it.
    if (focused && (!document.activeElement || document.activeElement === document.body)) {
      const target = focused();
      (target?.isConnected && !target.disabled ? target : host).focus({ preventScroll: true });
    }
    return drawn;
  };
  // Status and counts are painted in place between draws. What Hubble draws from them follows: a cell's dot, the dimmed
  // values of a device that went offline, and the lanes' counts.
  // Hubble reads every cell of the sheet again when told to, so it is told only after a paint that wrote a cell or
  // changed what it draws: until Dec 13, 2026 that was at each report from the controllers, about three a second,
  // changed or not. What it draws is every cell's model (the same one deviceGridCell hands it, so a new column is
  // covered without a line here) and what a cell's state is read from: whether the device answers, its name, how its
  // sends went, the cell being typed in and the values refused. The lanes' counts come from the same devices.
  let deviceGridTold = '';
  function deviceGridShows() {
    const columns = deviceGridColumns().map(column => column.id);
    return JSON.stringify([
      devices.map(d => { const net = deviceNetwork(d); return [d.id, d.online, d.name, columns.map(column => deviceCellModel(d, column)), [...net.lan, net.wan].map(row => row ? [row.pending, row.result] : 0)]; }),
      blankDeviceList().map(blank => [blank.id, columns.map(column => blankDeviceCellModel(blank, column))]),
      deviceTyping, [...deviceRefused],
    ]);
  }
  const paintDeviceSheetBeforeGrid = paintDeviceSheet;
  paintDeviceSheet = function(...args) {
    const painted = paintDeviceSheetBeforeGrid(...args);
    if (!drawingDeviceSheet && deviceGridDrawn) {
      const shows = deviceGridShows();
      if (deviceSheetPainted || shows !== deviceGridTold) {
        deviceGridTold = shows;
        for (const part of deviceLaneParts.values()) part.controls?.refresh();
        deviceGrid?.refresh();
      }
    }
    return painted;
  };
  const initializeDeviceWorkflowBeforeGrid = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function(...args) { const result = initializeDeviceWorkflowBeforeGrid(...args); deviceGridReady = mountDeviceGrid(); return result; };
