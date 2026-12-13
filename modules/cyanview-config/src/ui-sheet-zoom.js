  // ── A sheet's zoom is Hubble's (owner decision 17, Dec 11, 2026) ────────────────────────────────────────────────────
  // Every sheet on the page zooms on its own: Devices, Camera Configuration, the REMI Matrix, each controller's sheet,
  // Defaults' two tables and Panel settings. Hubble draws its zoom control (−, the percentage, which puts the sheet back
  // to 100%, and +) in the empty place the sheet's toolbar keeps for it, and a pinch or Control-scroll over the sheet
  // zooms it about the fingers. All of it is the sheet's viewport (mountSpreadsheetViewport). Hubble keeps each sheet's
  // zoom on this Mac under the name given here, as it keeps the Button Matrix's, and opens the sheet at it again; none
  // of it is in the project or in this window's saved place. ⌘+, ⌘− and ⌘0 are HubDash's window zoom and never reach
  // the page.
  // Until 0.9.0 the page drew a − 100% + of its own, drove the viewport with made-up pinches, and kept each sheet's
  // zoom in its saved place (remiView.devices.zoom for Devices and .cameraZoom by sheet, on the computer Hubble runs
  // on). Each sheet opens once at the zoom kept there for it, which Hubble keeps from then on, and that value is
  // taken out of the saved place as it is used, so it is used once (owner decision 35, Dec 13, 2026; seedSheetZooms
  // below). The REMI Matrix's own sheet is gone, so what was kept for it is dropped.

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

  // ----- The zoom an earlier version kept is given to Hubble once -----
  // Called when a sheet's viewport is mounted and when the saved place is put back, whichever comes last: a sheet that
  // is on the page and still has a zoom waiting in the saved place opens at it (zoomTo, which Hubble keeps). Hubble
  // keeps a zoom a moment after it is set, so the value stays in the saved place for a little longer and is taken out
  // then: a page closed in between opens at it again, which changes nothing. The place is then saved without it.
  const seededZooms = new Set();
  let seededZoomTimer = null;
  const keptZoomOf = owner => owner === 'devices' ? deviceSheet.zoom : deviceSheet.cameraZoom?.[owner];
  function forgetSeededZooms() {
    seededZoomTimer = null;
    let taken = false;
    for (const owner of seededZooms) {
      if (keptZoomOf(owner) === undefined) continue;
      if (owner === 'devices') delete deviceSheet.zoom;
      else { delete deviceSheet.cameraZoom[owner]; if (!Object.keys(deviceSheet.cameraZoom).length) delete deviceSheet.cameraZoom; }
      taken = true;
    }
    if (taken) remember();
  }
  function seedSheetZooms() {
    const seed = (owner, view) => {
      const kept = view && !seededZooms.has(owner) ? keptZoomOf(owner) : undefined;
      if (kept === undefined) return;
      seededZooms.add(owner);
      if (typeof kept === 'number' && Number.isFinite(kept) && Math.abs(kept - view.ratio()) > 0.005) view.zoomTo(kept);
    };
    seed('devices', deviceViewport?.view);
    for (const [table, sheet] of cameraSheets) if (table.isConnected) seed(table.dataset.cameraDevice, sheet.zoomView);
    // The REMI Matrix's own sheet is gone: what was kept for it goes with the rest.
    if (keptZoomOf(allCamerasSheet) !== undefined) seededZooms.add(allCamerasSheet);
    if ([...seededZooms].some(owner => keptZoomOf(owner) !== undefined) && !seededZoomTimer) seededZoomTimer = setTimeout(forgetSeededZooms, 1500);
  }
  // The saved place arrives after the first sheets are on the page. What it holds then is what was saved, so a zoom
  // still in it was not taken out yet and its sheet may open at it again.
  const restoreRemiViewBeforeZoomSeed = restoreRemiView;
  restoreRemiView = function(data) { restoreRemiViewBeforeZoomSeed(data); seededZooms.clear(); queueMicrotask(seedSheetZooms); };

  // ----- Devices -----
  // The Devices sheet's table and scroller stay across draws (ui-device-sheet.js), so its viewport is mounted once. Its
  // zoom ends the strip, after its view tools, where the page's own − 100% + was, with the page's text size left of it in
  // a group of their own (sheetSizeGroup, ui-text-size.js). The places are made now, before the sheet is first drawn, so
  // the viewport finds its place when it mounts.
  root.querySelector('#hc-devices [data-role="devices-view-tools"]')?.insertAdjacentHTML('afterend', sheetSizeGroup('devices', cameraSetupSheet));
  const deviceTable = () => root.querySelector('[data-role="device-sheet"] table[data-device-sheet]');
  let deviceViewport = null;
  function mountDeviceViewport() {
    const table = deviceTable(), viewport = table?.closest('[data-hubble-sheet-scroll]'), slot = root.querySelector('[data-sheet-zoom="devices"]');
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
      seedSheetZooms();
    }, error => toast(error.message));
  }
  const renderDeviceSheetBeforeZoom = renderDeviceSheet;
  renderDeviceSheet = function(...args) {
    const drawn = renderDeviceSheetBeforeZoom(...args);
    if (deviceSheetSkipped) return drawn;
    mountDeviceViewport();
    // The frozen cells are drawn anew with the rows.
    deviceViewport?.view?.refresh();
    return drawn;
  };
