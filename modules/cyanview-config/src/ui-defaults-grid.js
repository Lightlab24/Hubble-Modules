  // ── Defaults' two tables on Hubble's sheet ──────────────────────────────────────────────────────
  // Devices (a name, LAN IP and mask pattern for each kind) and the camera models are sheets Hubble draws (the page
  // kit's sheet, Dec 11, 2026), as the Button Matrix draws its own: a click selects, typing opens Hubble's editor over
  // the cell, F2, Enter or a double-click edits what it holds, Enter goes down, Tab across, Escape takes it back, and
  // Delete, paste and the fill handles work on a selection. Hubble keeps undo for each table, and adding or removing a
  // camera model is a step too. A cell holds its value as text; an empty one shows what empty means (Keeps its serial,
  // No default, the mask or address a row falls back on) in Hubble's quieter text. The boxes outside the tables are
  // Hubble's fields, each with its own text undo while typed in.
  const defaultsGrids = [];
  // Each column's width at 100%, as the other sheets give theirs: a table is as wide as its columns, a lane on the sheet,
  // not stretched across the window. Camera models ends with the page's own Remove column.
  const defaultsColumnWidths = { devices: [120, 260, 260, 90], types: [220, 150, 220, 160, 160, 44] };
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
  // A table with a column of the page's own after its cells (Camera models' Remove) ends with that column's heading.
  function defaultsHeadings(table, more = false) {
    const columns = defaultsSpec(table).columns;
    return columns.map((column, index) => '<th scope="col" data-hubble-column-heading="' + (index === 0 ? 'start' : index === columns.length - 1 && !more ? 'end' : '') + '" data-hubble-column="' + esc(column.id) + '">' + esc(column.label) + '</th>').join('');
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
  // Each table sits in a host that outlives the work area's redraws, so the grid and its undo do too. The host is the
  // sheet Hubble draws, and the box in it (marked as the sheet's scroller) is what the table scrolls and zooms in, both
  // ways. The table and that box outlive the redraws as well, with only their rows and headings drawn again, so the
  // table's zoom stays mounted on them; so does the place Hubble draws its zoom control in, on the part's line.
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
        sizeDefaultsSheets();
      }
      const slot = defaultsPanel?.querySelector('[data-sheet-zoom="' + grid.spec.zoom + '"]');
      if (slot && grid.zoomSlot && slot !== grid.zoomSlot) slot.replaceWith(grid.zoomSlot);
      else if (slot && !grid.zoomSlot) grid.zoomSlot = slot;
      if (grid.table && !grid.view) mountDefaultsZoom(grid);
    }
  }
  // Each table zooms on its own, as every sheet does (ui-sheet-zoom.js): Hubble's control on its part's line, and a pinch
  // or Control-scroll over it, in the box it scrolls in. That box never changes size with the zoom, so Hubble holds what
  // is under the fingers where it is and nothing else on the tab moves. Until Dec 14, 2026 the box grew with the zoomed
  // table inside a form that scrolled as one, and could only scroll sideways: at each step of a pinch the row under the
  // fingers slid away (Hubble had no scroll to hold it with) and everything under the table jumped down or up the tab.
  function mountDefaultsZoom(grid) {
    const table = grid.table, viewport = table.closest('.hc-scroll');
    if (!viewport) return;
    grid.view = { pending: true };
    void mountSpreadsheetViewport({
      root: table, viewport, sheet: sheetZoomName(grid.spec.zoom), zoomControl: grid.zoomSlot ?? undefined,
      onZoom(ratio, laid) { grid.laid = laid ?? ratio; grid.controls?.refresh(); },
    }).then(view => { grid.view = view; sizeDefaultsSheets(); }, error => { grid.view = null; sheetProblem(error, sheetNotSetUp(grid.spec.label)); });
    // The rows change height with the page's text size, and the tab is laid out when it is first shown.
    new ResizeObserver(() => sizeDefaultsSheets()).observe(table);
  }
  // Device defaults is three rows, so its box is as tall as they are at 100%, whatever its zoom: the height is read from
  // the table as it is laid out, less its zoom, and written on the sheet. Camera models takes the rest of the tab.
  function sizeDefaultsSheets() {
    const grid = defaultsGrids.find(item => item.spec.table === 'devices'), table = grid?.table, scroller = table?.closest('.hc-scroll');
    if (!scroller || !table.isConnected) return;
    const ratio = typeof grid.view?.ratio === 'function' ? grid.view.ratio() : 1, box = table.getBoundingClientRect();
    // While a pinch is drawn as a picture the table is not laid out at the zoom shown: the height it had stays.
    if (!box.height || !(ratio > 0) || (grid.laid !== undefined && Math.abs(grid.laid - ratio) > 0.001)) return;
    const style = getComputedStyle(table), room = (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
    const height = Math.ceil(box.height / ratio + room + scroller.offsetHeight - scroller.clientHeight), now = parseFloat(grid.host.style.height);
    // A zoomed table's height is a whole number of pixels at its zoom, so read back through the zoom it is a pixel or
    // more out: the height written stays unless the rows really changed (the text size), so resting a zoom moves nothing.
    if (ratio !== 1 && Math.abs(height - now) <= 1 + 1 / ratio) return;
    if (now !== height) grid.host.style.height = height + 'px';
  }
  // The cell an operator was last in, in Name or LAN IP of the device table: where + %number% writes.
  let lastDevicePatternCell = null;
  async function mountDefaultsGrid(spec) {
    const host = document.createElement('div');
    host.className = 'hc-defaults-grid cv-sheet-fill';
    host.dataset.defaultsGrid = spec.table;
    // The controls' root; the table in it carries the mark on its own tag too (ui-defaults.js, kit-sheet-not-marked).
    host.setAttribute('data-hubble-sheet', '');
    host.setAttribute('aria-label', spec.label);
    const grid = { spec, host, controls: null, table: null, view: null, zoomSlot: null };
    defaultsGrids.push(grid);
    placeDefaultsGrids();
    const options = {
      root: host, viewport: host.querySelector('.hc-scroll') ?? defaultsPanel, extendedEditing: true, cellStates: true, cellEditor: true,
      getRows: () => spec.rows(),
      getColumns: () => spec.columns.map(column => ({ ...column, fill: column.id === 'model' || column.id === 'mask' || column.id === 'type' && spec.table === 'devices' ? 'copy' : 'series' })),
      getCell({ rowId, columnId }) {
        const cell = defaultsCell(spec.table, rowId, columnId);
        if (!cell) return null;
        const { shown, problem, ...state } = cell, key = spec.key(rowId, columnId), refused = key && defaultsRefused.get(key);
        if (refused && refused.over !== String(cell.value ?? '')) defaultsRefused.delete(key);
        else if (refused) return { ...state, value: refused.text, invalid: refused.reason };
        return { ...state, ...(!cell.value && shown && !cell.readOnly ? { inherited: true } : {}), ...(problem ? { invalid: problem } : {}) };
      },
      onEdit(batch) {
        for (const edit of batch.edits) {
          const key = spec.key(edit.rowId, edit.columnId), cell = defaultsCell(spec.table, edit.rowId, edit.columnId);
          if (!key || !cell || cell.readOnly || cell.disabledReason) continue;
          // A model pasted or filled in is one of the list's, as it was when the cell was a list of its own.
          if (cell.choices && edit.value && !cell.choices.some(choice => choice.value === edit.value)) { refuseDefaultsCell(key, edit.value, edit.value + ' is not a camera model here, or another row has it', cell.value); continue; }
          commitDefaultsValue(key, edit.value);
        }
        renderDefaults();
      },
      onSelection(address) {
        if (spec.table === 'devices' && address && devicePatternColumn(address)) { lastDevicePatternCell = { ...address }; lastPatternBox = null; }
      },
      onError: error => sheetProblem(error, sheetHitProblem(spec.label)),
    };
    try {
      grid.controls = await mountSpreadsheetControls({ ...options, history: true });
      followSheetTextSize(grid.controls, host);
    } catch (error) { sheetProblem(error, sheetNotSetUp(spec.label)); }
  }
  const typesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'types')?.controls;
  const devicesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'devices')?.controls;
  const devicePatternColumn = address => address.columnId === 'name' || address.columnId === 'lan';
  // A cell being typed in that takes a pattern (a device's Name or LAN IP, a model's Camera IP) gets the wildcard where
  // its caret is. False when no such cell is being typed in.
  function insertCellPattern(token) {
    for (const grid of defaultsGrids) {
      const open = grid.controls?.editing();
      if (open && open.by === 'text' && (grid.spec.table === 'devices' ? devicePatternColumn(open) : open.columnId === 'ip')) return !!grid.controls.insertText(token);
    }
    return false;
  }
  // + %number% in the toolbar puts the wildcard where the caret is in the Name or LAN IP cell being typed in, as it does
  // in a box: Hubble's editor keeps the keyboard (the button's press does not take it,
  // ui-defaults.js) and the typing goes on. With no such cell being typed in, Hubble's editor opens on the one last used,
  // on what it holds, and the wildcard goes in after it. Either way the editor's Cmd+Z takes the wildcard out, and the
  // cell changes when the typing is kept, as one edit.
  function insertDevicePattern(token) {
    const controls = devicesGrid();
    if (!controls) return;
    const open = controls.editing();
    if (open && open.by === 'text' && devicePatternColumn(open) && controls.insertText(token)) return;
    const address = lastDevicePatternCell ?? { rowId: 'RCP', columnId: 'name' };
    if (controls.editCell(address)) controls.insertText(token);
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
