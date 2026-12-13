  // ── A sheet's zoom is Hubble's (owner decision 17, Dec 11, 2026) ────────────────────────────────────────────────────
  // Every sheet on the page zooms on its own: Devices, Camera Configuration, the REMI Matrix, each controller's sheet,
  // Defaults' two tables and Panel settings. Hubble draws its zoom control (−, the percentage, which puts the sheet back
  // to 100%, and +) in the empty place the sheet's toolbar keeps for it, and a pinch or Control-scroll over the sheet
  // zooms it about the fingers. All of it is the sheet's viewport (mountSpreadsheetViewport). Hubble keeps each sheet's
  // zoom on this Mac under the name given here, as it keeps the Button Matrix's, and opens the sheet at it again; none
  // of it is in the project or in this window's saved place. ⌘+, ⌘− and ⌘0 are HubDash's window zoom and never reach
  // the page.
  // Until this version the page drew a − 100% + of its own, drove the viewport with made-up pinches, and kept each
  // sheet's zoom in its saved place (remiView.devices.zoom and .cameraZoom, on the computer Hubble runs on). That zoom
  // is not read any more, so each sheet opens at 100% once and then at the zoom the operator leaves it at (the module
  // skill, "Moving off your own text size and zoom"). It is not written either, but a save of the page's place carries
  // what an earlier version kept there through unchanged (ui-camera-assignment.js, restoreRemiView), so nothing is lost
  // while the owner has not decided whether a sheet should open once at it.

  /** The empty place in a sheet's toolbar where Hubble draws the zoom control. `owner` names the sheet on the page. */
  function sheetZoomSlot(owner) { return '<span class="cv-sheet-zoom" data-sheet-zoom="' + esc(owner) + '"></span>'; }
  /** The name Hubble keeps a sheet's zoom under: one a sheet, the same in every window. */
  function sheetZoomName(owner) {
    if (owner === cameraSetupSheet) return 'camera-configuration';
    if (owner === allCamerasSheet) return 'remi-matrix';
    if (['devices', 'panel-settings', 'defaults-devices', 'defaults-camera-models'].includes(owner)) return owner;
    // A controller's own sheet, under REMI's By controller. Its ID is made from its serial, with no spaces.
    return ('controller:' + owner).slice(0, 120);
  }
  /** The frozen cells of a sheet, as its viewport holds them while it zooms: each with the left it is frozen at. */
  function frozenCellsOf(table) {
    return [...table.querySelectorAll('[data-hubble-frozen]')].map(element => ({ element, left: Number.parseFloat(element.style.getPropertyValue('--hubble-frozen-left')) || 0, edge: element.getAttribute('data-hubble-frozen') === 'edge' }));
  }

  // ----- Devices -----
  // The Devices sheet's table and scroller stay across draws (ui-device-sheet.js), so its viewport is mounted once. Its
  // zoom ends the strip, after its view tools, where the page's own − 100% + was, with the page's text size left of it in
  // a group of their own (sheetSizeGroup, ui-text-size.js). The places are made now, before the sheet is first drawn, so
  // the viewport finds its place when it mounts.
  root.querySelector('#hc-devices [data-role="devices-view-tools"]')?.insertAdjacentHTML('afterend', sheetSizeGroup('devices', cameraSetupSheet));
  const deviceTable = () => root.querySelector('[data-role="device-sheet"] table[data-device-sheet]');
  let deviceViewport = null;
  function mountDeviceViewport() {
    const table = deviceTable(), viewport = table?.closest('[data-hubble-sheet-scroll]'), slot = root.querySelector('#hc-devices [data-sheet-zoom="devices"]');
    if (!table || !viewport || deviceViewport?.table === table) return;
    deviceViewport?.view?.dispose();
    const sheet = deviceViewport = { table, view: null };
    void mountSpreadsheetViewport({
      root: table, viewport, sheet: sheetZoomName('devices'), zoomControl: slot ?? undefined,
      // The columns that name a device stay put as the sheet zooms (the frozen marks, ui-device-sheet.js).
      getFrozen: () => frozenCellsOf(table),
      onZoom() { deviceGrid?.refresh(); },
    }).then(view => {
      if (deviceViewport !== sheet) { view.dispose(); return; }
      sheet.view = view;
    }, error => toast(error.message));
  }
  const renderDeviceSheetBeforeZoom = renderDeviceSheet;
  renderDeviceSheet = function(...args) {
    const drawn = renderDeviceSheetBeforeZoom(...args);
    mountDeviceViewport();
    // The frozen cells are drawn anew with the rows.
    deviceViewport?.view?.refresh();
    return drawn;
  };
