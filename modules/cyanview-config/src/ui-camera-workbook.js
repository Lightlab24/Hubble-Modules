  const cameraSheets = new Map();
  const cameraAddresses = new Map();
  let spreadsheetUnavailable = false;
  const cameraAddress = cell => ({ rowId: cell.dataset.hubbleRow, columnId: cell.dataset.hubbleColumn });
  const cameraCellSelector = '[data-hubble-row][data-hubble-column]';
  const activeCameraCell = cameraCellSelector + '[data-hubble-spreadsheet-active="true"]';
  const cameraCellKey = ({ rowId, columnId }) => JSON.stringify([rowId, columnId]);
  const seriesFields = ['number', 'name', 'ip'];
  // A value a camera's cell would not take (text that is not one of its choices, not TRUE or FALSE) stays in that cell
  // as typed, red, with why under it, until it is typed again or the cell changes another way. No toast (the owner's
  // rule, Dec 14, 2026; until then "1 choice is unavailable for the destination" said it, for no cell in particular).
  // `over` is what the cell showed when it was refused, taken the first time the sheet asks for it after the edit.
  const cameraRefused = new Map();
  const cameraRefusedKey = (cameraId, columnId) => cameraId + ':' + columnId;
  function refuseCameraCell(cameraId, columnId, text, reason) { cameraRefused.set(cameraRefusedKey(cameraId, columnId), { text: String(text ?? ''), reason }); }
  const notAChoice = text => '“' + String(text).trim() + '” isn’t one of this cell’s choices. Pick one from its list.';
  // ── Hubble's design on the camera sheets (Camera Configuration, REMI Matrix and each controller's sheet) ──
  // Hubble draws each cell's state (module-spreadsheet-cell-states-v1): a change its controller does not
  // have yet carries Not sent, or Pending while that controller is offline, and what an offline controller last reported
  // is dimmed. It also draws the sheet as lanes (module-spreadsheet-lanes-v1): planes with no grid lines. Configuration
  // draws each group as its own lane with a gap before it, as the owner's mockup does (Dec 12, 2026; DESIGN.md, Lanes);
  // the REMI Matrix and a controller's sheet are one lane of joined groups, with a divider between them.
  // What a camera's controller reports about it, dimmed while that controller is offline.
  const cameraReportedColumns = new Set(['control', 'cameraStatus', 'sync', 'recording', 'cameraEnabled']);
  // Hubble fits the Not sent tag to a cell too narrow for all of it (#, Port, an iris limit), over the row's tint, so
  // every changed cell just says so.
  function cameraCellState(cell, camera) {
    const d = device(camera.device), offline = d?.online === false, state = {};
    if (cell.classList.contains('hc-changed')) state.notSent = offline ? { waitingFor: d.name } : true;
    if (offline && cameraReportedColumns.has(cell.dataset.column)) state.stale = { reason: d.name + ' is offline' };
    // An address that is not one stays as typed, refused, until it is mended; Enter, Enter on it asks again.
    const field = cell.querySelector('[data-field]')?.dataset.field;
    if ((field === 'ip' || field === 'lensIp') && !cell.querySelector('[data-cv-off]')) {
      const typed = String(camera[field] ?? '').trim();
      if (typed && !ipv4(typed)) state.invalid = 'Enter an address such as 10.20.20.101';
      else if (typed && field === 'ip') { const holder = addressHolder(show, typed, { camera: camera.id, controller: '' }); if (holder) state.invalid = typed + ' is already assigned to ' + holder; }
    }
    // Two cameras on one USB port of one RIO.
    if (field === 'usb' && camera.usb && !/automatic/i.test(camera.usb)) {
      const host = planCamera(camera.id) && hostOf(show, planCamera(camera.id)), same = host ? camerasOn(show, host.id).filter(row => row.settings.model === 'Alpha-USB' && row.settings.usb === camera.usb) : [];
      if (same.length > 1) state.invalid = 'Cameras ' + listWords(same.map(row => row.number)) + ' are both on ' + camera.usb + ' of ' + spokenName(show, host);
    }
    return state;
  }
  /** A camera sheet's lanes: a divider before each group of columns (the bands over them) that is not after a gap. */
  function markCameraLane(table) {
    const marked = table.isConnected;
    table.closest('.hc-scroll')?.toggleAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, marked);
    if (marked) markLaneCells(table);
  }
  /**
   * Marks every cell of a table with its place in its lane: corners at the table's edges and at each gap (a column
   * marked data-camera-gap, whose cells are bare sheet), and a divider at the first column of each band that joins the
   * one before it.
   */
  function markLaneCells(table) {
    const cols = [...table.querySelectorAll(':scope > colgroup > col')];
    const total = cols.length || Math.max(0, ...[...table.rows].map(row => [...row.cells].reduce((sum, cell) => sum + (cell.colSpan || 1), 0)));
    const gaps = new Set(cols.flatMap((col, index) => col.hasAttribute('data-camera-gap') ? [index] : []));
    const rows = [...table.rows], last = rows.length - 1, taken = [], dividers = new Set();
    const bands = table.tHead?.querySelector('tr.hc-camera-bands');
    if (bands) {
      let index = 0;
      for (const band of bands.cells) {
        // The row number's narrow gutter joins the Camera group: no divider straight after it.
        if (index && !gaps.has(index) && !gaps.has(index - 1) && !band.previousElementSibling?.classList.contains('hc-camera-band-gutter')) dividers.add(index);
        index += band.colSpan || 1;
      }
    }
    for (const [rowIndex, row] of rows.entries()) {
      let index = 0;
      for (const cell of row.cells) {
        while (taken[rowIndex]?.[index]) index++;
        const span = cell.colSpan || 1, down = cell.rowSpan || 1;
        for (let r = rowIndex; r < rowIndex + down; r++) for (let c = index; c < index + span; c++) (taken[r] ??= [])[c] = true;
        if (gaps.has(index)) { cell.removeAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell); index += span; continue; }
        const words = [index === 0 || gaps.has(index - 1) ? 'start' : '', index + span >= total || gaps.has(index + span) ? 'end' : '', rowIndex === 0 ? 'top' : '', rowIndex + down - 1 >= last ? 'bottom' : '', dividers.has(index) ? 'divider' : ''].filter(Boolean).join(' ');
        if (cell.getAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell) !== words) cell.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell, words);
        index += span;
      }
    }
  }
  // A cell's state is read from its marks, which the page paints in place between draws: Hubble follows each paint.
  let cameraStatesQueued = false;
  function refreshCameraStates() {
    if (cameraStatesQueued) return;
    cameraStatesQueued = true;
    queueMicrotask(() => { cameraStatesQueued = false; for (const sheet of cameraSheets.values()) sheet.controls?.refresh(); });
  }
  const paintItemBeforeStates = paintItem;
  paintItem = function(...args) { const painted = paintItemBeforeStates(...args); refreshCameraStates(); return painted; };

  function activeCamera(table) {
    const cell = table?.querySelector(activeCameraCell);
    return cell && sheetCameras(table.dataset.cameraDevice).find(camera => camera.id === cell.dataset.camera);
  }

  function selectedCameras(table) {
    const ids = new Set([...(table?.querySelectorAll('[data-hubble-spreadsheet-selected]') ?? [])].map(cell => cell.dataset.camera));
    return table ? sheetCameras(table.dataset.cameraDevice).filter(camera => ids.has(camera.id) && !camera.jobs && !camera.deleting) : [];
  }

  function syncCameraDeleteButton(group) {
    // A controller's own sheet has the button in its header; a sheet that fills its tab has it in the tab's strip.
    const button = group.querySelector('[data-action="delete-controller"]') ?? root.querySelector('[data-action="delete-controller"][data-id="' + CSS.escape(group.dataset.controller ?? group.querySelector('[data-controller]')?.dataset.controller ?? '') + '"]');
    if (!button) return;
    const camera = activeCamera(group.querySelector('table[data-camera-device]:not([data-cv-sheet])'));
    const label = button.querySelector('[data-camera-delete-label]');
    const text = !camera?.number ? 'Delete camera' : (removalStaged(camera) ? 'Keep camera ' : 'Delete camera ') + camera.number;
    if (label.textContent !== text) label.textContent = text;
    button.disabled = !camera || !!camera.deleting;
    setTip(button, camera ? camera.name : 'Select a camera cell to delete');
  }

  function reviewCameraDeletion(camera) { if (camera && !camera.deleting) deleteCameraRows([camera]); }

  function cameraField(camera, column) {
    if (column === 'ip') return camera.model === 'Alpha-USB' ? 'usb' : 'ip';
    if (column === 'connection') return lensCapabilities(camera).ip ? 'lensIp' : 'lensPort';
    return column;
  }

  function cameraSheetFocus() {
    const element = document.activeElement;
    // Tabs and view buttons survive a redraw, but moving them drops their focus.
    if (element?.closest('[data-camera-selection]')) return { chrome: element };
    const table = element?.closest('table[data-camera-device]:not([data-cv-sheet])');
    if (!table) return null;
    const cell = element.closest(cameraCellSelector);
    // A sort heading or a row's button (hide, bin) that has the keyboard gets it back in the sheet as drawn again.
    // Hubble's editor is Hubble's: it lies over the grid, not in a cell, so a redraw keeps it and its text.
    const pressed = element.closest('button[data-action]'), row = pressed?.closest('tbody tr[data-id]');
    return {
      button: pressed ? { action: pressed.dataset.action, sort: pressed.dataset.sortField ?? '', row: row?.dataset.id ?? '', index: row ? [...table.querySelectorAll('tbody tr[data-id]')].indexOf(row) : -1 } : null,
      deviceId: table.dataset.cameraDevice,
      address: cell ? cameraAddress(cell) : cameraAddresses.get(table.dataset.cameraDevice),
    };
  }

  function refreshCameraSheets(focus) {
    const tables = new Map([...root.querySelectorAll('table[data-camera-device]:not([data-cv-sheet])')].map(table => [table.dataset.cameraDevice, table]));
    // The sheets drawn anew get their kept grid and toolbar back first. A refresh of a sheet still in place puts the
    // page's controls back where the markup asks (placeControls), so done first it would move a controller's Layout
    // into the new toolbar that its kept one is about to replace (Configuration shows both, ui-configuration.js).
    for (const [table, sheet] of [...cameraSheets].sort(([a], [b]) => Number(a.isConnected) - Number(b.isConnected))) {
      // A table drawn again in place (drawVirtualSheet) has new rows: index them again.
      if (table.isConnected) { sheet.refresh?.(true); continue; }
      const replacement = tables.get(table.dataset.cameraDevice);
      if (replacement && sheet.refresh) {
        // Keep the mounted grid and viewport so the host retains the range.
        const viewport = replacement.closest('.hc-scroll');
        const scrollLeft = viewport.scrollLeft;
        // The view controls live in the sheet's toolbar, which a redraw may or may not have replaced.
        const strip = selectionStripOf(replacement);
        if (strip && strip !== sheet.strip) strip.replaceWith(sheet.strip);
        table.setAttribute('aria-label', replacement.getAttribute('aria-label'));
        table.replaceChildren(...replacement.childNodes);
        viewport.replaceWith(sheet.viewport);
        sheet.refresh(true);
        sheet.viewport.scrollLeft = scrollLeft;
        sheet.restoreFocus(focus);
        tables.set(table.dataset.cameraDevice, table);
        continue;
      }
      sheet.listeners.abort();
      sheet.menu?.dispose();
      sheet.layout?.dispose();
      sheet.presentation?.forEach(control => control.dispose());
      sheet.controls?.dispose();
      cameraSheets.delete(table);
    }
    for (const id of cameraAddresses.keys()) if (!sheetOwner(id)) cameraAddresses.delete(id);
    if (focus?.chrome?.isConnected) focus.chrome.focus({ preventScroll: true });
    if (spreadsheetUnavailable) return;
    for (const table of tables.values()) {
      if (!cameraSheets.has(table)) void mountCameraSheet(table, focus);
    }
  }

  async function mountCameraSheet(table, focus) {
    const deviceId = table.dataset.cameraDevice;
    let rows, columns, cells, cameraById;
    const providers = new Map();
    const listeners = new AbortController();
    const sheet = { listeners, controls: null, viewport: table.closest('.hc-scroll'), strip: selectionStripOf(table), presentation: [], scale: 1 };
    cameraSheets.set(table, sheet);
    // Hubble's zoom (ui-sheet-zoom.js) is asked for as the sheet is first drawn, before its controls load, as Devices'
    // is: the SDK hides a sheet kept at another zoom until Hubble has laid it out at it, so it is never shown at 100%
    // first. Its control goes in the place the sheet's toolbar keeps for it, and the zoom is kept under the sheet's
    // name. The column handles measure in the sheet's own pixels at its zoom (sheet.scale).
    const viewportReady = mountSpreadsheetViewport({
      root: table, viewport: sheet.viewport, sheet: sheetZoomName(deviceId), zoomControl: sheet.strip?.querySelector('[data-sheet-zoom]') ?? viewBody.querySelector('[data-sheet-zoom="' + CSS.escape(deviceId) + '"]') ?? undefined,
      getFrozen: () => frozenCellsOf(table),
      onZoom(ratio) { sheet.scale = ratio; sheet.controls?.refresh(); sheet.layout?.refresh(); },
    });
    const dropViewport = () => void viewportReady.then(view => view.dispose(), () => {});
    viewportReady.catch(() => {});

    function indexSheet() {
      const flipped = cameraSheetView(deviceId) === 'columns';
      const visibleRows = [...table.tBodies[0].rows].filter(row => flipped ? row.dataset.setting : row.dataset.id);
      const visibleColumns = [...table.querySelectorAll('col[data-hubble-column]')];
      rows = visibleRows.map(row => flipped ? row.dataset.setting : row.dataset.id);
      columns = visibleColumns.filter(col => col.dataset.hubbleColumn !== 'row').map(col => ({
        id: col.dataset.hubbleColumn,
        label: col.dataset.label,
        fill: seriesFields.includes(col.dataset.hubbleColumn) ? 'series' : 'copy',
      }));
      table.style.width = [...table.querySelectorAll('col')].reduce((width, col) => width + Number.parseInt(col.style.width, 10), 0) + 'px';
      // A row the operator resized keeps its own height on its row; Hubble's row is its least.
      const heights = flipped ? cameraLayouts.get(deviceId)?.settingHeights : cameraLayouts.get(deviceId)?.rows;
      for (const row of visibleRows) {
        const height = heights?.[flipped ? row.dataset.setting : row.dataset.id];
        row.style.height = height ? height + 'px' : '';
      }
      cells = new Map([...table.querySelectorAll(cameraCellSelector)].map(cell => [cameraCellKey(cameraAddress(cell)), cell]));
      cameraById = new Map(sheetCameras(deviceId).map(camera => [camera.id, camera]));
      for (const cell of cells.values()) {
        if (!cell.querySelector('[data-field]:not([data-cv-off]),[data-hubble-boolean],[data-hubble-cell-control]')) cell.setAttribute('aria-readonly', 'true');
      }
      providers.clear();
      markCameraLane(table);
    }
    if (!table.isConnected || listeners.signal.aborted) { dropViewport(); return; }
    table.dataset.cvStates = 'hubble';
    indexSheet();

    function showSelection(address) {
      // A sheet put away while another is drawn has no toolbar to write on until it is back.
      if (!table.isConnected) return;
      const strip = selectionStripOf(table);
      paintCameraSelectionSummary(strip, address && cells.get(cameraCellKey(address)));
      syncCameraDeleteButton(table.closest('[data-controller]'));
      if (deviceId === cameraSetupSheet) markCameraDevice(address && cells.get(cameraCellKey(address))?.dataset.camera);
    }

    // Across cameras the host fills per column, but here it's the setting that decides.
    function selectedFill() {
      const selected = [...table.querySelectorAll('[data-hubble-spreadsheet-selected]')];
      return selected.length && selected.every(cell => seriesFields.includes(cell.dataset.column)) ? 'series' : 'copy';
    }
    // The host names a dropdown after its column, but across cameras that should be the setting.
    function flippedColumns() {
      const fill = selectedFill(), open = sheet.selected && cameraSortLabels[sheet.selected.field];
      return columns.map(column => ({ ...column, fill, label: open && column.id === sheet.selected.camera ? open : column.label }));
    }
    function logicalEdits(edits) {
      return cameraSheetView(deviceId) === 'columns' ? edits.map(({ rowId, columnId, ...edit }) => ({ ...edit, rowId: columnId, columnId: rowId })) : edits;
    }
    // Keep the same camera and setting selected when the sheet flips or changes tab.
    function followSelection() {
      if (!sheet.selected) return;
      const cell = table.querySelector('td[data-camera="' + CSS.escape(sheet.selected.camera) + '"][data-column="' + sheet.selected.field + '"]');
      const address = cell && cameraAddress(cell), current = cameraAddresses.get(deviceId);
      if (address && (!current || cameraCellKey(address) !== cameraCellKey(current))) sheet.controls.select(address, address, { focus: false });
    }

    // A camera waiting to be deleted can't be edited until that is cancelled.
    function getCell(address) {
      const shown = cellFor(address), cell = shown && cells.get(cameraCellKey(address)), camera = cell && cameraById.get(cell.dataset.camera);
      const state = camera ? cameraCellState(cell, camera) : {};
      if (!shown) return shown;
      if (camera?.removeStaged) return { ...shown, ...state, readOnly: true, choices: undefined };
      const key = camera && cameraRefusedKey(camera.id, logicalEdits([address])[0].columnId), refused = key && cameraRefused.get(key);
      if (refused) {
        refused.over ??= String(shown.value ?? '');
        if (refused.over === String(shown.value ?? '')) return { ...shown, ...state, value: refused.text, invalid: refused.reason };
        cameraRefused.delete(key);
      }
      return Object.keys(state).length ? { ...shown, ...state } : shown;
    }
    function cellFor(address) {
      const key = cameraCellKey(address);
      const cell = cells.get(key);
      const camera = cell && cameraById.get(cell.dataset.camera);
      if (!cell || !camera || cell.classList.contains('hc-axis-inactive')) return null;
      if (isAssignmentField(cell.dataset.column)) return assignmentSheetCell(camera, cell.dataset.column, deviceId);
      const axis = lensAxisForUseColumn(cell.dataset.column);
      if (axis) return { kind: 'boolean', value: lensAxisEnabled(camera, axis) ? 'TRUE' : 'FALSE', readOnly: !!camera.deleting };
      // Camera Enabled and Priority are switches Hubble draws in the cell (ui-camera-enabled.js, ui-camera-priority.js).
      if (cell.dataset.column === 'cameraEnabled') return cameraEnabledSheetCell(camera);
      if (cell.dataset.column === 'priority') return cameraPrioritySheetCell(camera);
      const control = cell.querySelector('[data-field]');
      if (!control) {
        return ['control', 'recording', 'cameraStatus', 'sync'].includes(cell.dataset.column)
          ? { value: cell.textContent.trim(), readOnly: true }
          : null;
      }
      if (control.hasAttribute('data-cv-off')) return null;
      const field = control.dataset.field;
      if (field === 'controlEnabled') return { kind: 'boolean', value: cameraControlEnabled(camera) ? 'TRUE' : 'FALSE', readOnly: !!camera.deleting || !cameraControlDevice(device(camera.device)) };
      const value = irisSwapCell(camera, field) ? irisSwapValue(camera) : field === 'port' ? cameraPort(camera) : String(camera[field] ?? (field === 'usb' ? 'USB · Automatic' : ''));
      if (camera.deleting || importedCamera(camera)) return { value, readOnly: true };
      if (!control.hasAttribute('data-camera-choice')) return { value, ...(field === 'ip' ? cellProblem(camera, 'ip') : {}) };
      const context = choiceContext(camera, field);
      if (!context || !moduleBridge || moduleBridge.preview || !camera.elementKey) {
        return { value, choices: cameraCellChoices(camera, field) };
      }
      let provider = providers.get(key);
      if (provider?.context !== context) {
        provider = { context, choices: cameraChoiceProvider(camera, field, context) };
        providers.set(key, provider);
      }
      return { value, choices: provider.choices };
    }

    try {
      sheet.controls = await mountSpreadsheetControls({
        root: table,
        viewport: sheet.viewport,
        extendedEditing: true,
        cellStates: true,
        // Typing is Hubble's editor (the page kit's sheet): it opens over the cell and what is typed comes to onEdit.
        cellEditor: true,
        textSize: cameraLayout(deviceId).textSize ?? 13,
        // While it is open the saved plan isn't followed under it (ui-plan-follow.js).
        onEditStart({ address }) { sheet.editing = address; },
        onEditEnd() { sheet.editing = null; },
        getRows: () => rows,
        getColumns: () => cameraSheetView(deviceId) === 'columns' ? flippedColumns() : columns,
        getCell,
        onHistory(direction) { cameraHistoryStep(deviceId, direction); },
        onSelection(address) {
          const cell = address && cells.get(cameraCellKey(address));
          if (address) cameraAddresses.set(deviceId, address);
          else cameraAddresses.delete(deviceId);
          if (cell) sheet.selected = { camera: cell.dataset.camera, field: cell.dataset.column };
          else if (!address) sheet.selected = null;
          if (cameraSheetView(deviceId) === 'columns') sheet.controls?.refresh();
          showSelection(address);
        },
        // A typed value, a choice from a list, a press on Source type, a paste, a fill and a clear all come here. Camera
        // Enabled and Priority go to the camera at once, so only a press on them (a `choice`) changes them.
        onEdit({ source, edits }) {
          const logical = logicalEdits(edits), pressed = logical.filter(edit => cameraSwitchColumns.has(edit.columnId));
          if (pressed.length) pressCameraSwitches(pressed, cameraById, source);
          // A press on Source type waits under Not sent, even in Auto send, as its switch always did.
          const sourceTypes = source === 'choice' ? logical.filter(edit => edit.columnId === 'sourceType') : [];
          if (sourceTypes.length) editCameraRoutes(sourceTypes, cameraById, true);
          const rest = logical.filter(edit => !cameraSwitchColumns.has(edit.columnId) && !sourceTypes.includes(edit));
          if (rest.length) applyCameraGridEdits(rest, cameraById);
        },
        onError(error) { sheetProblem(error, sheetHitProblem(cameraSheetName(deviceId))); },
      });
    } catch (error) {
      if (table.isConnected && !spreadsheetUnavailable) {
        spreadsheetUnavailable = true;
        sheetProblem(error, sheetNotSetUp(cameraSheetName(deviceId)));
      }
      dropViewport();
      return;
    }
    const controls = sheet.controls;
    if (!table.isConnected || listeners.signal.aborted) { controls.dispose(); dropViewport(); return; }
    followSheetTextSize(controls, table, () => cameraLayout(deviceId).textSize ?? 13);
    listeners.signal.addEventListener('abort', () => forgetSheetTextSize(controls), { once: true });
    const activeCellObserver = new MutationObserver(() => {
      const group = table.closest('[data-controller]');
      if (group) syncCameraDeleteButton(group);
    });
    // The shared fill handle can move the active cell without a selection callback.
    activeCellObserver.observe(table, { subtree: true, attributeFilter: ['data-hubble-spreadsheet-active'] });
    listeners.signal.addEventListener('abort', () => activeCellObserver.disconnect(), { once: true });
    sheet.refresh = (reindex = false) => {
      if (reindex) indexSheet();
      controls.setTextSize(cameraLayout(deviceId).textSize ?? 13);
      paintCameraView(sheet.strip, deviceId);
      controls.refresh();
      if (reindex) followSelection();
      for (const control of sheet.presentation) control.refresh?.();
      if (table.closest('.hc-panel[hidden], [id^="hc-controller-"][hidden]')) {
        sheet.layout?.dispose();
        sheet.layout = null;
      } else if (sheet.layout) sheet.layout.refresh();
      else sheet.layout = mountCameraLayoutControls(table, sheet.viewport, sheet);
      showSelection(cameraAddresses.get(deviceId));
    };
    // The rows can have been drawn again while the controls were loading, so the cells are taken as they are now.
    sheet.refresh(true);
    const presentation = await Promise.all([
      mountSpreadsheetColumnEditor({ root: sheet.strip.querySelector('[data-camera-columns]'), getItems: () => cameraColumnItems(deviceId), onVisibilityChange: (id, visible) => changeCameraVisibility(deviceId, [{ id, visible }]), onVisibilityChanges: changes => changeCameraVisibility(deviceId, changes), ...cameraColumnSectionHandlers(deviceId) }),
      viewportReady,
    ]);
    if (listeners.signal.aborted) { presentation.forEach(control => control.dispose()); return; }
    sheet.presentation = presentation;

    let menuReady;
    function openCameraMenu(camera, cell, x, y) {
      if (!camera) return;
      if (cell) {
        const address = cameraAddress(cell);
        controls.select(address, address, { focus: false });
      }
      menuReady ??= createSpreadsheetContextMenu({ root: table, onError: error => sheetProblem(error, 'That menu item hit a problem. Close the Cyanview page and open it again.') })
        .then(menu => {
          if (listeners.signal.aborted) { menu.dispose(); return; }
          sheet.menu = menu;
          return menu;
        }).catch(error => {
          if (!listeners.signal.aborted) sheetProblem(error, 'The right-click menu could not be set up. Close the Cyanview page and open it again.');
          menuReady = null;
        });
      void menuReady.then(menu => {
        if (!menu || !table.isConnected || table.closest('[hidden]')) return;
        menu.open({
          x, y, label: 'Camera ' + camera.number + ' · ' + camera.name,
          items: cameraMenuItems(camera, cameraById, deviceId),
        });
      });
    }

    const options = { signal: listeners.signal };
    table.addEventListener('contextmenu', event => {
      const cell = event.target.closest(cameraCellSelector) ?? event.target.closest('tbody tr[data-id]')?.querySelector(cameraCellSelector);
      const camera = cameraById.get(cell?.dataset.camera ?? event.target.closest('th[data-camera-header]')?.dataset.cameraHeader);
      if (!camera) return;
      event.preventDefault();
      openCameraMenu(camera, cell, event.clientX, event.clientY);
    }, options);
    table.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing) return;
      // ⌘D fills the selection down from its first row, as the fill handle does when it is dragged.
      if (event.target === table && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault(); event.stopPropagation();
        const first = new Map(), edits = [];
        for (const cell of table.querySelectorAll('td[data-hubble-spreadsheet-selected]')) {
          const address = cameraAddress(cell), key = cameraSheetView(deviceId) === 'columns' ? address.rowId : address.columnId, shown = getCell(address);
          if (!first.has(key)) { if (shown) first.set(key, shown.value); continue; }
          if (shown && !shown.readOnly && !['cameraEnabled', 'priority'].includes(logicalEdits([address])[0].columnId)) edits.push({ ...address, value: String(first.get(key) ?? '') });
        }
        if (edits.length) applyCameraGridEdits(logicalEdits(edits), cameraById);
        return;
      }
      if (event.target !== table || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
        const cell = table.querySelector(activeCameraCell);
        if (!cell) return;
        const { left, bottom } = cell.getBoundingClientRect();
        event.preventDefault();
        event.stopPropagation();
        openCameraMenu(cameraById.get(cell.dataset.camera), cell, left, bottom);
        return;
      }
      const address = cameraAddresses.get(deviceId);
      if (!address) return;
      const selected = getCell(address);
      if (selected?.kind === 'boolean' && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        if (!selected.readOnly) applyCameraGridEdits(logicalEdits([{ ...address, value: selected.value === 'TRUE' ? 'FALSE' : 'TRUE' }]), cameraById);
      }
    }, options);
    sheet.restoreFocus = focus => {
      if (focus?.deviceId !== deviceId || document.activeElement !== document.body || table.closest('[hidden]')) return;
      table.focus({ preventScroll: true });
      if (focus.button) {
        // The same heading, or the same button of the same row. When that row is gone, the row now in its place.
        const { action, sort, row, index } = focus.button, rows = [...table.querySelectorAll('tbody tr[data-id]')];
        const scope = sort || index < 0 ? table : rows.find(item => item.dataset.id === row) ?? rows[Math.min(index, rows.length - 1)];
        scope?.querySelector('button[data-action="' + CSS.escape(action) + '"]' + (sort ? '[data-sort-field="' + CSS.escape(sort) + '"]' : '') + ':not(:disabled)')?.focus({ preventScroll: true });
      }
    };
    const selected = cameraAddresses.get(deviceId);
    if (selected && cells.has(cameraCellKey(selected))) controls.select(selected, selected, { focus: false });
    sheet.restoreFocus(focus);
  }

  // Camera Enabled and Priority: Hubble's switch in the cell, whose press goes to the camera straight away.
  const cameraSwitchColumns = new Set(['cameraEnabled', 'priority']);
  function pressCameraSwitches(edits, cameraById, source) {
    // Pasted, filled or cleared, they stay as the cameras have them: each change is a command to a camera, as a press is.
    if (source !== 'choice') { refreshCameraStates(); return; }
    for (const { rowId, columnId, value } of edits) {
      const camera = cameraById.get(rowId);
      if (!camera) continue;
      if (columnId === 'cameraEnabled') {
        const on = value === 'on';
        if (['on', 'off'].includes(value) && camera.cameraEnabled !== on) void runCameraEnabled(camera, on);
      } else if (['camera', 'post'].includes(value) && cameraPriorityShown(camera) !== value) void sendCameraPriority([camera], value === 'camera');
    }
  }

  // What pressing Delete leaves behind in a choice cell that always holds something.
  const clearedCameraChoices = { model: 'Choose model…', usb: 'USB · Automatic', lens: 'None', lensPort: 'None' };

  function applyCameraGridEdits(edits, cameraById) {
    edits = withoutUsedNumbers(edits);
    if (!edits.length) return;
    // A value typed or pasted over a refused one is the operator's next try.
    for (const edit of edits) cameraRefused.delete(cameraRefusedKey(edit.rowId, edit.columnId));
    const controlEdits=edits.filter(edit=>edit.columnId==='controlEnabled');
    if(controlEdits.length)editCameraControl(controlEdits);
    const routeEdits=edits.filter(edit=>isAssignmentField(edit.columnId));
    if(routeEdits.length)editCameraRoutes(routeEdits,cameraById);
    edits=edits.filter(edit=>edit.columnId!=='controlEnabled'&&!isAssignmentField(edit.columnId));
    const historyRows = [...new Set(edits.map(edit => cameraById.get(edit.rowId)).filter(Boolean))];
    const historyBefore = cameraDraftSnapshot(historyRows);
    const changed = new Map();
    // Model and lens change what the other columns mean. A Use box going on has to land before its
    // settings, and one going off after them, so a Delete across both still empties the settings.
    const order = ({ columnId, value }) => ({ model: 0, lens: 1 })[columnId] ??
      (!lensAxisForUseColumn(columnId) ? 3 : value.trim().toUpperCase() === 'TRUE' ? 2 : 4);
    let redraw = false;
    for (const { rowId, columnId, value } of [...edits].sort((a, b) => order(a) - order(b))) {
      const camera = cameraById.get(rowId);
      if (!camera || camera.deleting || importedCamera(camera)) continue;
      const axis = lensAxisForUseColumn(columnId);
      if (axis) {
        if (!lensAxisAvailable(camera)) continue;
        const text = value.trim().toUpperCase();
        if (!['', 'TRUE', 'FALSE'].includes(text)) { refuseCameraCell(rowId, columnId, value, 'Use TRUE or FALSE'); continue; }
        const staged = setLensAxis(camera, axis, text === 'TRUE');
        if (!staged) continue;
        const fields = changed.get(camera) ?? new Set();
        for (const edited of staged) fields.add(edited);
        changed.set(camera, fields);
        redraw = true;
        continue;
      }
      const field = cameraField(camera, columnId);
      if (irisSwapCell(camera, field)) {
        // Picking the other direction swaps Open and Closed, which is all a Tilta has for it.
        const text = value.trim().toLocaleLowerCase(), current = irisSwapValue(camera);
        const wanted = irisSwapChoices.find(option => option.value === text || option.label.toLocaleLowerCase() === text)?.value;
        // Left and Right belong to another lens, so a row pasted from one leaves this cell alone.
        if (text && !wanted && !['left', 'right'].includes(text)) refuseCameraCell(rowId, columnId, value, notAChoice(value));
        if (!wanted || !current || wanted === current) continue;
        const fields = changed.get(camera) ?? new Set(), open = camera.irisMin, closed = camera.irisMax;
        for (const edited of [...stageCell(camera, 'irisMin', closed, false), ...stageCell(camera, 'irisMax', open, false)]) fields.add(edited);
        changed.set(camera, fields);
        continue;
      }
      if (isLensSetting(field) && !lensFieldUsed(camera, field)) continue;
      if (camera.model === 'Alpha-USB' && ['port', 'login', 'password'].includes(field)) continue;
      let next = value;
      if (cameraChoiceSources[field] || field.endsWith('Torque') || field.endsWith('Direction')) {
        const text = value.trim().toLocaleLowerCase();
        if (!text) next = clearedCameraChoices[field] ?? '';
        else {
          const choices = cameraCellChoices(camera, field);
          const choice = choices.find(option => option.value === value) ??
            choices.find(option => option.value.toLocaleLowerCase() === text || option.label.toLocaleLowerCase() === text);
          if (!choice) { refuseCameraCell(rowId, columnId, value, notAChoice(value)); continue; }
          next = choice.value;
        }
      }
      // The port the model has anyway stays the controller's own.
      if (field === 'port' && !camera.port && next === cameraPort(camera)) next = '';
      if (String(camera[field] ?? '') === next) continue;
      const fields = changed.get(camera) ?? new Set();
      for (const edited of stageCell(camera, field, next, false)) fields.add(edited);
      changed.set(camera, fields);
      redraw ||= field === 'model' || field === 'lens' || cameraSort(editedSheet(camera.device)).field === field;
    }
    if (changed.size) {
      recordCameraDrafts(historyBefore, historyRows);
      if (redraw) renderCameras();
      else {
        for (const [camera, fields] of changed) {
          for (const field of fields) {
            for (const control of root.querySelectorAll('table[data-camera-device] [data-row="' + CSS.escape(camera.id) + '"][data-field="' + field + '"]')) {
              if (control.hasAttribute('data-camera-choice')) control.outerHTML = cameraChoiceCell(camera, field, control.hasAttribute('data-cv-off'));
              else if (!control.hasAttribute('data-cv-off')) { control.innerHTML = sheetText(field === 'password' && camera.password ? '••••' : field === 'port' ? cameraPort(camera) : camera[field]); if (field === 'port') control.classList.toggle('hc-route-none', !camera.port); }
            }
          }
          paintItem(camera);
        }
        for (const sheet of cameraSheets.values()) sheet.refresh?.();
      }
      remember();
      if (ui.sendMode === 'Auto send') {
        const jobs = [...changed.keys()].filter(camera => changed.get(camera).size);
        const fields = new Map(jobs.map(camera => [camera.id, [...(camera.isNew ? camera.dirty : changed.get(camera))]]));
        if (jobs.length) void sendItems(jobs, 'camera', false, fields);
      }
    }
  }

  window.addEventListener('pagehide', () => {
    for (const sheet of cameraSheets.values()) {
      sheet.listeners.abort();
      sheet.menu?.dispose();
      sheet.layout?.dispose();
      sheet.presentation?.forEach(control => control.dispose());
      sheet.controls?.dispose();
    }
    cameraSheets.clear();
  }, { once: true });

  // Whether a camera sheet has Hubble's editor open on one of its cells: the plan is not followed under it.
  function cameraSheetEditing() { for (const sheet of cameraSheets.values()) if (sheet.controls?.editing?.()) return true; return false; }
