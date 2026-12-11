  // ── Devices on Hubble's grid ─────────────────────────────────────────────────────────────────
  // The Devices sheet is a grid like the camera sheets (asked for Nov 27, 2026): click, drag or
  // Shift+arrows select, typing, F2 or a double-click edits a cell's box, Enter moves down as in the
  // Button Matrix, and Delete, paste and the fill handles work on a selection. Hubble keeps undo and
  // redo for it (module-spreadsheet-history-v1): Command+Z and Shift+Command+Z step back and forward
  // through cell edits and removed devices. An address change still waits under Not sent, or goes
  // at once in Auto send, whether it was typed or undone. On a Hubble without grid undo the sheet
  // works the same, without undo.
  let deviceGrid = null, deviceGridReady = null, replayingDeviceStep = false;
  // Hubble draws each cell's state where it can (module-spreadsheet-cell-states-v1): what a device reports is read-only,
  // Status is a dot and a word, a change the device does not have yet carries Not sent (Waiting while the device is
  // offline), an offline device's last known values are dimmed, and a value that was refused is outlined. On a Hubble
  // that cannot, the sheet draws its own marks as before. `var`, because the sheet is drawn before this file is reached.
  var deviceStatesDrawn = false;
  const deviceReportedColumns = new Set(['type', 'serial', 'status', 'base', 'connected', 'cameras', 'sync']);
  const deviceSendingResults = ['Pending', 'In sync', 'Verified', 'Sending', 'Verifying', 'Queued', 'Offline · unsent'];
  // ── Lanes ──
  // Hubble draws the sheet as lanes where it can (module-spreadsheet-lanes-v1): one table of joined groups (Device, LAN
  // IP settings, WAN settings, State) with a divider between them, a header over each that Hubble draws with its
  // collapse box, a heading over each kind of device, and a strip under the table that counts the devices and what is
  // not sent. The sheet is drawn again from markup on every change, so each header, footer and heading is mounted once
  // in an element of its own and moved into its place in the new markup (ui-device-sheet.js leaves a slot for it).
  var deviceLanesDrawn = false;
  const deviceLaneParts = new Map();
  /** Changes on this sheet that their devices do not have yet: address rows, by LAN or WAN. */
  const deviceNotSent = wan => lans.filter(row => row.pending && !row.readOnly && (row.type === 'WAN') === wan && device(row.device));
  function deviceNotSentFooter(wan) {
    const rows = deviceNotSent(wan), held = new Set(rows.filter(row => device(row.device).online === false).map(row => device(row.device).name));
    if (!rows.length) return {};
    return { text: rows.length + ' not sent', ...(held.size ? { warning: 'Waiting for ' + (held.size === 1 ? [...held][0] : held.size + ' devices') } : {}) };
  }
  /** One group of the sheet's columns, as the lane Hubble draws over it. */
  function deviceLaneGroup(id) {
    const named = list => list.map(([column, label]) => ({ id: column, label: label || 'Remove' }));
    if (id === 'lan') return { id, label: deviceGroups.lan.label, columns: named(deviceGroups.lan.open), expanded: deviceSheet.lanOpen, collapsedColumnIds: ['lan1'], footer: deviceNotSentFooter(false) };
    if (id === 'wan') return { id, label: deviceGroups.wan.label, columns: named([...deviceGroups.wan.closed, ...deviceGroups.wan.open]), expanded: deviceSheet.wanOpen, collapsedColumnIds: ['wan'], footer: deviceNotSentFooter(true) };
    const columns = deviceSheetColumns().filter(column => deviceLaneOf(column) === id).map(column => ({ id: column.id, label: column.label || 'Remove' }));
    // These two have nothing to hide, so Hubble gives them no collapse box.
    const group = { id, label: id === 'device' ? 'Device' : 'State', columns, expanded: true, collapsedColumnIds: columns.map(column => column.id) };
    if (id !== 'device') return group;
    const waiting = blankDeviceList().length, offline = devices.filter(d => d.online === false).length;
    return { ...group, footer: { text: plural(devices.length, 'managed device') + (waiting ? ' · ' + waiting + ' not here yet' : ''), ...(offline ? { warning: offline + ' offline' } : {}) } };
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
    if (type === 'heading') void mountSpreadsheetLaneHeading({ root: part.slot, getHeading: () => deviceLaneHeading(id), onError: error => toast(error.message) }).then(keep, () => {});
    else if (type === 'header') {
      // The header and the footer of a lane are one control. The footer's slot is placed like the header's.
      const footer = { slot: document.createElement('div'), controls: null, gone: false };
      footer.slot.className = 'cv-lane-slot';
      deviceLaneParts.set('footer:' + id, footer);
      void mountSpreadsheetColumnGroup({ root: part.slot, footer: footer.slot, getGroup: () => deviceLaneGroup(id),
        onChange(next) {
          if (id !== 'lan' && id !== 'wan' || next.expanded === deviceSheet[id + 'Open']) return;
          deviceSheet[id + 'Open'] = next.expanded; renderDeviceSheet(); remember();
        }, onError: error => toast(error.message) }).then(keep, () => {});
    }
    return part;
  }
  /** After a draw: every cell says where it is in the lane, and the headers, footers and headings go into their slots. */
  function placeDeviceLanes() {
    const host = deviceGridHost(), table = host?.querySelector('table[data-device-sheet]');
    if (!deviceLanesDrawn || !table) return;
    const columns = deviceSheetColumns(), dividers = new Set();
    for (const [index, column] of columns.entries()) if (index && deviceLaneOf(column) !== deviceLaneOf(columns[index - 1])) dividers.add(index);
    const lastRow = table.tFoot?.rows[0] ?? table.tBodies[0]?.rows[table.tBodies[0].rows.length - 1];
    for (const row of table.rows) {
      let index = 0;
      for (const cell of row.cells) {
        const span = cell.colSpan || 1;
        if (!cell.hasAttribute(SPREADSHEET_LANE_ATTRIBUTES.heading)) {
          // One lane across the table: its outer corners are the table's, and a group's first column takes the divider.
          const words = [index === 0 ? 'start' : '', index + span >= columns.length ? 'end' : '', row === table.rows[0] ? 'top' : '', row === lastRow ? 'bottom' : '', dividers.has(index) ? 'divider' : ''].filter(Boolean).join(' ');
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
    }
  }
  /** The state of one cell, for Hubble to draw. */
  function deviceCellState(td, address) {
    const d = device(address.rowId), id = address.columnId, state = {};
    if (!deviceStatesDrawn || !d) return state;
    const offline = d.online === false;
    if (id === 'status') return { status: { tone: d.online ? 'healthy' : 'off', text: connectionText(d.online) } };
    if (deviceReportedColumns.has(id)) {
      state.readOnly = true;
      // What an offline device last said about itself. Its type and serial are the plan's own and stay as they are.
      if (offline && ['base', 'connected', 'cameras'].includes(id)) state.stale = { reason: d.name + ' is offline' };
      return state;
    }
    if (td.classList.contains('hc-changed')) {
      state.notSent = offline ? { waitingFor: d.name } : true;
      const net = deviceNetwork(d), row = lanIndex(id) >= 0 ? net.lan[lanIndex(id)] : net.wan;
      // A value Hubble would not send, or one whose send failed.
      if (row?.pending && row.result && !deviceSendingResults.includes(row.result)) {
        if (row.result === 'Error') state.attention = 'The last send to ' + d.name + ' failed. Refresh all, then send again.';
        else state.invalid = row.result;
      }
    }
    return state;
  }
  // Grid edits for a device that is mid-send are held, as typed ones are. Hubble's undo already holds
  // them, so they are not recorded again when they go in.
  const gridHeldDeviceEdits = new Set();
  const deviceGridHost = () => $('device-sheet');
  const deviceGridColumns = () => deviceSheetColumns().filter(column => column.id !== 'remove')
    .map(column => ({ id: column.id, label: column.label || column.id, fill: column.id === 'name' || column.id === 'row' || lanIndex(column.id) >= 0 || column.id === 'wanIp' ? 'series' : 'copy' }));
  const deviceGridRows = () => [...(deviceGridHost()?.querySelectorAll('tr[data-device-row]') ?? [])].map(row => row.dataset.deviceRow);
  function deviceGridElement({ rowId, columnId }) {
    return deviceGridHost()?.querySelector('td[data-hubble-row="' + CSS.escape(rowId) + '"][data-hubble-column="' + CSS.escape(columnId) + '"]') ?? null;
  }
  // What a cell holds, from the cell as last drawn: text still being typed isn't in it yet, and an
  // edit held back for a send is.
  function deviceGridCell(address) {
    const td = deviceGridElement(address);
    if (!td || !device(address.rowId)) return null;
    const box = td.querySelector('[data-device-cell]');
    // WAN Mode keeps Cyanview's own list, which F2 or a click opens; paste and fill still set it.
    if (box?.tagName === 'SELECT') {
      const drawn = [...box.options].find(option => option.defaultSelected) ?? box.options[box.selectedIndex];
      return { value: drawn?.value ?? box.value, readOnly: box.disabled, ...deviceCellState(td, address) };
    }
    if (box) return { value: box.defaultValue, readOnly: box.disabled, ...deviceCellState(td, address) };
    // A blank entry holds no address.
    return { value: lanIndex(address.columnId) >= 0 ? '' : td.innerText.trim(), readOnly: true, ...deviceCellState(td, address) };
  }
  function commitDeviceGridEdits(batch) {
    newestRemovedDevice = '';
    for (const edit of batch.edits) {
      const key = edit.rowId + ':' + edit.columnId;
      commitDeviceCell(edit.rowId, edit.columnId, edit.value);
      if (heldDeviceEdits.has(key)) gridHeldDeviceEdits.add(key);
    }
  }
  async function mountDeviceGrid() {
    const host = deviceGridHost();
    if (!host || deviceGrid) return;
    deviceStatesDrawn = await spreadsheetCellStatesSupported().catch(() => false);
    // The sheet's own marks stand aside (workbook-controls.css), and the cells are drawn again without them.
    deviceLanesDrawn = await spreadsheetLanesSupported().catch(() => false);
    if (deviceStatesDrawn) host.dataset.cvStates = 'hubble';
    if (deviceLanesDrawn) host.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, '');
    if (deviceStatesDrawn || deviceLanesDrawn) renderDeviceSheet();
    const options = {
      root: host, viewport: host, extendedEditing: true, ...(deviceStatesDrawn ? { cellStates: true } : {}),
      getRows: deviceGridRows, getColumns: deviceGridColumns, getCell: deviceGridCell,
      onEdit: commitDeviceGridEdits,
      onSelection(address) { if (address && address.rowId !== selectedDeviceId) { selectedDeviceId = address.rowId; paintDeviceSheet(); } },
      onError: error => toast(error.message),
    };
    try {
      deviceGrid = await mountSpreadsheetControls({ ...options, history: true }).catch(error => {
        if (error instanceof Error && error.message.includes(MODULE_SPREADSHEET_HISTORY_FEATURE)) return mountSpreadsheetControls(options);
        throw error;
      });
    } catch (error) { toast(error.message); return; }
    deviceGrid.refresh();
  }

  // A box comes alive only to be typed in. Until then the cell around it is what a click selects.
  const editingBox = element => element?.matches?.('[data-role="device-sheet"] input[data-device-cell].hc-cell-editing') ? element : null;
  function startDeviceEdit(td, replacement) {
    const list = td?.querySelector('select[data-device-cell]:enabled + .hc-dropdown');
    // The list's keys go to its button, so the keyboard moves there first, as a click would move it.
    if (list) { if (replacement !== undefined) return false; list.focus({ preventScroll: true }); list.click(); return true; }
    const box = td?.querySelector('input[data-device-cell]');
    if (!box || box.disabled) return false;
    box.classList.add('hc-cell-editing');
    box.focus({ preventScroll: true });
    if (replacement === undefined) box.select();
    else {
      box.value = replacement;
      typedDeviceCell = box.dataset.deviceCell;
      box.setSelectionRange(replacement.length, replacement.length);
    }
    return true;
  }
  // Leaving the box commits what was typed (the sheet's own focusout), then the grid has the keyboard again.
  function finishDeviceEdit(box, { cancel = false, columns = 0, rows = 0 } = {}) {
    if (cancel) { if (typedDeviceCell === box.dataset.deviceCell) typedDeviceCell = ''; box.value = box.defaultValue; }
    box.classList.remove('hc-cell-editing');
    deviceGridHost()?.focus({ preventScroll: true });
    if (columns || rows) deviceGrid?.move?.(columns, rows);
  }
  root.addEventListener('keydown', event => {
    const host = deviceGridHost();
    if (!deviceGrid || !host || event.isComposing || !host.contains(event.target)) return;
    const box = editingBox(event.target);
    if (box) {
      if (!['Enter', 'Tab', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      finishDeviceEdit(box, { cancel: event.key === 'Escape', columns: event.key === 'Tab' ? (event.shiftKey ? -1 : 1) : 0, rows: event.key === 'Enter' ? (event.shiftKey ? -1 : 1) : 0 });
      return;
    }
    if (event.target !== host || event.metaKey || event.ctrlKey || event.altKey) return;
    const td = host.querySelector('td[data-hubble-spreadsheet-active="true"]');
    if (!td) return;
    // Enter moves down, as in the Button Matrix. Typing or F2 edits; a list cell opens its list (Hubble's).
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); deviceGrid.move?.(0, event.shiftKey ? -1 : 1); return; }
    const replacement = event.key.length === 1 ? event.key : undefined;
    if ((replacement !== undefined || event.key === 'F2') && startDeviceEdit(td, replacement)) { event.preventDefault(); event.stopPropagation(); }
  }, { capture: true });
  root.addEventListener('dblclick', event => {
    const td = event.target.closest?.('[data-role="device-sheet"] td[data-hubble-row]');
    if (deviceGrid && td && !editingBox(document.activeElement)) startDeviceEdit(td);
  });
  // A box reached some other way (Tab from the page, a check) is in use as if typed into.
  root.addEventListener('focusin', event => {
    const box = event.target;
    if (!deviceGrid || !box.matches?.('[data-role="device-sheet"] input[data-device-cell]')) return;
    box.classList.add('hc-cell-editing');
    const td = box.closest('td[data-hubble-row]');
    if (td) deviceGrid.select({ rowId: td.dataset.hubbleRow, columnId: td.dataset.hubbleColumn }, undefined, { focus: false });
  });
  root.addEventListener('focusout', event => { editingBox(event.target)?.classList.remove('hc-cell-editing'); });

  // What is typed joins the grid's undo when it goes in, so Undo puts back what the cell held.
  const runDeviceCommitBeforeGrid = runDeviceCommit;
  runDeviceCommit = function(key, value) {
    const id = key.slice(0, key.lastIndexOf(':')), field = key.slice(key.lastIndexOf(':') + 1);
    if (!gridHeldDeviceEdits.delete(key) && !deviceBusy(id)) { deviceGrid?.history?.record([{ rowId: id, columnId: field, value: String(value) }]); newestRemovedDevice = ''; }
    return runDeviceCommitBeforeGrid(key, value);
  };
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
  const paintDeviceSheetBeforeGrid = paintDeviceSheet;
  paintDeviceSheet = function(...args) {
    const painted = paintDeviceSheetBeforeGrid(...args);
    if (!drawingDeviceSheet && (deviceStatesDrawn || deviceLanesDrawn)) { for (const part of deviceLaneParts.values()) part.controls?.refresh(); deviceGrid?.refresh(); }
    return painted;
  };
  const initializeDeviceWorkflowBeforeGrid = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function(...args) { const result = initializeDeviceWorkflowBeforeGrid(...args); deviceGridReady = mountDeviceGrid(); return result; };
