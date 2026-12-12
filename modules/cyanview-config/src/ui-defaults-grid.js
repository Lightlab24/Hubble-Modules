  // ── Defaults' two tables on Hubble's sheet ──────────────────────────────────────────────────────
  // Devices (a name, LAN IP and mask pattern for each kind) and the camera models are sheets Hubble draws (the page
  // kit's sheet, Dec 11, 2026), as the Button Matrix draws its own: a click selects, typing opens Hubble's editor over
  // the cell, F2, Enter or a double-click edits what it holds, Enter goes down, Tab across, Escape takes it back, and
  // Delete, paste and the fill handles work on a selection. Hubble keeps undo for each table, and adding or removing a
  // camera model is a step too. A cell holds its value as text; an empty one shows what empty means (Keeps its serial,
  // No default, the mask or address a row falls back on) in Hubble's quieter text. The boxes outside the tables are
  // Hubble's fields, each with its own text undo while typed in.
  const defaultsGrids = [];
  // A camera model row has no ID of its own, and its place changes as rows are removed.
  const cameraTypeIds = new Map();
  let nextCameraTypeId = 1;
  const cameraTypeId = row => { if (!cameraTypeIds.has(row)) cameraTypeIds.set(row, 't' + nextCameraTypeId++); return cameraTypeIds.get(row); };
  const cameraTypeById = id => cameraTypes.find(row => cameraTypeId(row) === id);
  const defaultsGridSpecs = [
    {
      table: 'devices', label: 'Device defaults', zoom: 'defaults-devices',
      columns: [{ id: 'type', label: 'Type' }, { id: 'name', label: 'Name' }, { id: 'lan', label: 'LAN IP' }, { id: 'mask', label: 'Mask' }],
      rows: () => deviceKinds.slice(), key: (rowId, columnId) => columnId === 'type' ? '' : 'device:' + rowId + ':' + columnId,
    },
    {
      table: 'types', label: 'Camera models', zoom: 'defaults-camera-models',
      columns: [{ id: 'model', label: 'Camera model' }, { id: 'type', label: '%type%' }, { id: 'ip', label: 'Camera IP' }, { id: 'login', label: 'Username' }, { id: 'password', label: 'Password' }],
      rows: () => cameraTypes.map(cameraTypeId), key: (rowId, columnId) => { const index = cameraTypes.indexOf(cameraTypeById(rowId)); return index < 0 ? '' : 'type:' + index + ':' + columnId; },
    },
  ];
  const defaultsSpec = table => defaultsGridSpecs.find(spec => spec.table === table);
  // One cell of the tables, as Hubble draws it and as its markup shows it.
  // value: what it holds; shown: the words for an empty one; problem: why its pattern can't make an address.
  function defaultsCell(table, rowId, columnId) {
    if (table === 'devices') {
      const row = defaults.devices[rowId];
      if (!row) return null;
      if (columnId === 'type') return { value: kindPlural[rowId] ?? rowId, readOnly: true, identifies: true };
      const value = String(row[columnId] ?? ''), key = 'device:' + rowId + ':' + columnId;
      const shown = { name: 'Keeps its serial', lan: 'No default', mask: '16' }[columnId];
      return { value, shown, problem: columnId === 'lan' ? problemFor(defaultsProblems().devices, key) : '' };
    }
    const row = cameraTypeById(rowId), index = cameraTypes.indexOf(row);
    if (!row) return null;
    const value = String(row[columnId] ?? ''), usb = usbCamera(row.model);
    // A camera on USB has no address or login, so its row only gives it a type for its name.
    if (usb && ['ip', 'login', 'password'].includes(columnId)) return { value: '', disabledReason: 'A camera on USB has no address or login', shown: '' };
    if (columnId === 'model') return { value, shown: 'Choose a model…', choices: typeModelChoices(row.model) };
    if (columnId === 'type') return { value, shown: row.model || '' };
    if (columnId === 'ip') return { value, shown: defaults.camera.ip || 'No default', problem: problemFor(defaultsProblems().cameras, 'type:' + index + ':ip') };
    if (columnId === 'login') return { value, shown: defaults.camera.login || '' };
    return { value, shown: '' };
  }
  // What a cell shows: its value, else what empty means in quieter text (Hubble's inherited text), else Hubble's dash.
  function defaultsCellMarkup(table, rowId, columnId) {
    const cell = defaultsCell(table, rowId, columnId), place = ' data-hubble-row="' + esc(rowId) + '" data-hubble-column="' + esc(columnId) + '"';
    if (!cell) return '<td' + place + '></td>';
    return '<td' + place + '>' + (cell.value || !cell.shown ? sheetText(cell.value) : esc(cell.shown)) + '</td>';
  }
  function defaultsHeadings(table) {
    const columns = defaultsSpec(table).columns;
    return columns.map((column, index) => '<th scope="col" data-hubble-column-heading="' + (index === 0 ? 'start' : index === columns.length - 1 ? 'end' : '') + '" data-hubble-column="' + esc(column.id) + '">' + esc(column.label) + '</th>').join('');
  }
  // Values change without a redraw of the tab (a camera IP typed in its box above the table): each cell's words follow.
  function paintDefaultsCells() {
    for (const grid of defaultsGrids) {
      for (const td of grid.host.querySelectorAll('td[data-hubble-row][data-hubble-column]')) {
        const markup = defaultsCellMarkup(grid.spec.table, td.dataset.hubbleRow, td.dataset.hubbleColumn).replace(/^<td[^>]*>|<\/td>$/g, '');
        if (td.innerHTML !== markup) td.innerHTML = markup;
      }
      grid.controls?.refresh();
    }
  }
  // Each table sits in a host that outlives the panel's redraws, so the grid and its undo do too. The host is the sheet
  // Hubble draws; the tab's work area is what it scrolls in, and its own box clips it sideways on a narrow window. The
  // table and that box outlive the redraws as well, with only their rows and headings drawn again, so the table's zoom
  // stays mounted on them; so does the place Hubble draws its zoom control in, under the table.
  function placeDefaultsGrids() {
    for (const grid of defaultsGrids) {
      const table = defaultsPanel?.querySelector('[data-defaults-table="' + grid.spec.table + '"]');
      const sheet = table?.closest('.hc-sheet');
      if (sheet && sheet.parentElement !== grid.host) {
        sheet.replaceWith(grid.host);
        if (grid.table) grid.table.replaceChildren(...table.childNodes);
        else { grid.host.replaceChildren(sheet); grid.table = table; }
        // As on the other sheets, each table is one lane of Hubble's (ui-camera-workbook.js).
        grid.host.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, '');
        if (grid.table.isConnected) markLaneCells(grid.table);
        grid.view?.refresh?.();
      }
      const slot = defaultsPanel?.querySelector('[data-sheet-zoom="' + grid.spec.zoom + '"]');
      if (slot && grid.zoomSlot && slot !== grid.zoomSlot) slot.replaceWith(grid.zoomSlot);
      else if (slot && !grid.zoomSlot) grid.zoomSlot = slot;
      if (grid.table && !grid.view) mountDefaultsZoom(grid);
    }
  }
  // Each table zooms on its own, as every sheet does (ui-sheet-zoom.js): Hubble's control under it, and a pinch or
  // Control-scroll over it, in the box that clips it sideways. The tab is a form that scrolls as one, so that box is not
  // marked as the sheet's scroller: Hubble keeps a pan inside what it marks, and a scroll down over a table would then
  // stop at the table instead of moving the tab.
  function mountDefaultsZoom(grid) {
    const table = grid.table, viewport = table.closest('.hc-scroll');
    if (!viewport) return;
    grid.view = { pending: true };
    void mountSpreadsheetViewport({
      root: table, viewport, sheet: sheetZoomName(grid.spec.zoom), zoomControl: grid.zoomSlot ?? undefined,
      onZoom() { grid.controls?.refresh(); },
    }).then(view => { grid.view = view; }, error => { grid.view = null; toast(error.message); });
  }
  // The cell an operator was last in, in Name or LAN IP of the device table: where + %number% writes.
  let lastDevicePatternCell = null, devicePatternTyped = null;
  async function mountDefaultsGrid(spec) {
    const host = document.createElement('div');
    host.className = 'hc-defaults-grid';
    host.dataset.defaultsGrid = spec.table;
    // The controls' root; the table in it carries the mark on its own tag too (ui-defaults.js, kit-sheet-not-marked).
    host.setAttribute('data-hubble-sheet', '');
    host.setAttribute('aria-label', spec.label);
    // The tab is a form with two sheets in it: the tab scrolls as one, and each table's own box only clips it sideways.
    defaultsPanel.setAttribute('data-hubble-sheet-scroll', '');
    const grid = { spec, host, controls: null, table: null, view: null, zoomSlot: null };
    defaultsGrids.push(grid);
    placeDefaultsGrids();
    const options = {
      root: host, viewport: defaultsPanel, extendedEditing: true, cellStates: true, cellEditor: true,
      getRows: () => spec.rows(),
      getColumns: () => spec.columns.map(column => ({ ...column, fill: column.id === 'model' || column.id === 'mask' || column.id === 'type' && spec.table === 'devices' ? 'copy' : 'series' })),
      getCell({ rowId, columnId }) {
        const cell = defaultsCell(spec.table, rowId, columnId);
        if (!cell) return null;
        const { shown, problem, ...state } = cell;
        return { ...state, ...(!cell.value && shown && !cell.readOnly ? { inherited: true } : {}), ...(problem ? { invalid: problem } : {}) };
      },
      onEdit(batch) {
        for (const edit of batch.edits) {
          const key = spec.key(edit.rowId, edit.columnId), cell = defaultsCell(spec.table, edit.rowId, edit.columnId);
          if (!key || !cell || cell.readOnly || cell.disabledReason) continue;
          // A model pasted or filled in is one of the list's, as it was when the cell was a list of its own.
          if (cell.choices && edit.value && !cell.choices.some(choice => choice.value === edit.value)) { toast(edit.value + ' is not a camera model here, or another row has it'); continue; }
          commitDefaultsValue(key, edit.value);
        }
        renderDefaults();
      },
      onSelection(address) {
        if (spec.table === 'devices' && address && (address.columnId === 'name' || address.columnId === 'lan')) lastDevicePatternCell = { ...address };
      },
      onEditEnd(end) {
        // What was typed, as typed: + %number% pressed while typing goes after it, spaces and all.
        if (spec.table === 'devices') devicePatternTyped = end.how === 'commit' ? { address: end.address, text: end.text, at: performance.now() } : null;
      },
      onError: error => toast(error.message),
    };
    try {
      grid.controls = await mountSpreadsheetControls({ ...options, history: true });
      followSheetTextSize(grid.controls);
    } catch (error) { toast(error.message); }
  }
  const typesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'types')?.controls;
  const devicesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'devices')?.controls;
  // + %number% under the device table writes the wildcard into the Name or LAN IP cell last used, after what it holds,
  // and opens Hubble's editor there to type on. Pressed while typing in it, the typing is kept first (the press takes
  // the editor's keyboard), and the wildcard goes after what was typed. Hubble's editor takes no text from the page, so
  // it goes at the end of the cell, not where the cursor was.
  function insertDevicePattern(token) {
    const controls = devicesGrid(), address = lastDevicePatternCell ?? { rowId: 'RCP', columnId: 'name' };
    if (!controls) return;
    const typed = devicePatternTyped && performance.now() - devicePatternTyped.at < 1000 && devicePatternTyped.address.rowId === address.rowId && devicePatternTyped.address.columnId === address.columnId ? devicePatternTyped.text : null;
    devicePatternTyped = null;
    const was = typed ?? defaults.devices[address.rowId]?.[address.columnId] ?? '', value = was + token;
    controls.history?.record([{ ...address, value }]);
    commitDefaultsValue('device:' + address.rowId + ':' + address.columnId, value);
    renderDefaults();
    controls.editCell(address);
  }
  // Adding or removing a camera model is a step of the camera models table's undo.
  function recordCameraTypeChange(row, index, added) {
    const putBack = () => { if (!cameraTypes.includes(row)) { cameraTypes.splice(Math.min(index, cameraTypes.length), 0, row); renderDefaults(); remember(); } };
    const takeAway = () => { const at = cameraTypes.indexOf(row); if (at >= 0) { cameraTypes.splice(at, 1); renderDefaults(); remember(); } };
    typesGrid()?.history?.recordChange(added ? { undo: takeAway, redo: putBack } : { undo: putBack, redo: takeAway });
  }
  // The panel's own click handler adds or removes the row, and redraws, so the button is gone by the
  // time the click reaches here. What it was for is noted on the way in; the step is kept once it ran.
  let cameraTypeClick = null;
  root.addEventListener('click', event => {
    const button = event.target.closest?.('#hc-defaults button[data-action]'), index = Number(button?.dataset.index);
    cameraTypeClick = !button || button.disabled ? null
      : button.dataset.action === 'add-camera-type' ? { added: true, rows: cameraTypes.slice() }
      : button.dataset.action === 'remove-camera-type' && cameraTypes[index] ? { added: false, row: cameraTypes[index], index } : null;
  }, { capture: true });
  root.addEventListener('click', () => {
    const click = cameraTypeClick;
    cameraTypeClick = null;
    if (!click) return;
    if (!click.added) { if (!cameraTypes.includes(click.row)) recordCameraTypeChange(click.row, click.index, false); return; }
    const row = cameraTypes.find(item => !click.rows.includes(item));
    if (row) {
      recordCameraTypeChange(row, cameraTypes.indexOf(row), true);
      // The new row's Camera model list opens, with the keyboard in it.
      typesGrid()?.editCell({ rowId: cameraTypeId(row), columnId: 'model' });
    }
  });

  // A redraw draws new tables: they go back into their hosts, and each grid paints its selection and the cells' states
  // onto the new cells. The keyboard stays on the cell it was on (Hubble keeps it by row and column), and an editor open
  // over a cell keeps its text.
  const renderDefaultsBeforeGrid = renderDefaults;
  renderDefaults = function(...args) {
    // The panel's markup is drawn again around the tables' hosts, which takes the keyboard off a host for a moment.
    const focused = defaultsGrids.find(grid => grid.host === document.activeElement);
    const result = renderDefaultsBeforeGrid(...args);
    placeDefaultsGrids();
    if (focused && (!document.activeElement || document.activeElement === document.body)) focused.host.focus({ preventScroll: true });
    for (const grid of defaultsGrids) grid.controls?.refresh();
    return result;
  };
  const initializeDefaultsTabBeforeGrid = initializeDefaultsTab;
  initializeDefaultsTab = function(...args) {
    const result = initializeDefaultsTabBeforeGrid(...args);
    if (defaultsPanel && !defaultsGrids.length) for (const spec of defaultsGridSpecs) void mountDefaultsGrid(spec).then(() => { placeDefaultsGrids(); for (const grid of defaultsGrids) grid.controls?.refresh(); });
    return result;
  };
