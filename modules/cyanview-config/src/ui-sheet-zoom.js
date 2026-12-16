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

