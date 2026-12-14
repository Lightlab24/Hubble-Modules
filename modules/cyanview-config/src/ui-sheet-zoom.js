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
  // on). Those zooms are handed to Hubble once, which keeps them from then on, and are then taken out of the
  // saved place (owner decision 35, Dec 13, 2026; seedSheetZooms below).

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
  // The saved place arrives after the first sheets are on the page, so the zooms it still holds are handed to Hubble
  // then (seedSpreadsheetZoom): Hubble keeps each for its sheet when that sheet has no zoom of its own on this Mac,
  // shown now or not, and lays a sheet on screen out at it. Hubble takes one zoom for a list of sheets, so sheets
  // kept at the same zoom go in one call. Once every call has answered true the values leave the saved place, which is
  // saved without them; on false (HubDash did not answer in time) they stay for the next opening. The REMI Matrix's own
  // sheet is gone, so what was kept for it is named to no sheet and leaves with the rest. A second Mac that opens the
  // workspace after that opens at 100%: the kept zoom is this Mac's.
  let seedingZooms = false;
  function seedSheetZooms() {
    if (seedingZooms || (deviceSheet.zoom === undefined && deviceSheet.cameraZoom === undefined)) return;
    const byZoom = new Map();
    const give = (owner, ratio) => { if (owner !== allCamerasSheet && typeof ratio === 'number' && Number.isFinite(ratio)) byZoom.set(ratio, [...(byZoom.get(ratio) ?? []), sheetZoomName(owner)]); };
    give('devices', deviceSheet.zoom);
    for (const [owner, ratio] of Object.entries(deviceSheet.cameraZoom ?? {})) give(owner, ratio);
    seedingZooms = true;
    Promise.all([...byZoom].map(([ratio, sheets]) => seedSpreadsheetZoom({ sheets, ratio }))).then(kept => {
      seedingZooms = false;
      if (!kept.every(Boolean)) return;
      delete deviceSheet.zoom; delete deviceSheet.cameraZoom;
      remember();
    }, () => { seedingZooms = false; });
  }
  const restoreRemiViewBeforeZoomSeed = restoreRemiView;
  restoreRemiView = function(data) { restoreRemiViewBeforeZoomSeed(data); seedSheetZooms(); };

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
      onZoom(ratio) { sheet.scale = ratio; deviceGrid?.refresh(); deviceResize?.controls?.refresh(); },
    }).then(view => {
      if (deviceViewport !== sheet) { view.dispose(); return; }
      sheet.view = view;
    }, error => sheetProblem(error, sheetNotSetUp('Devices')));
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
