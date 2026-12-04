  // ── Zooming a sheet out and in (asked Dec 4, 2026) ──────────────────────────────────────────────────────────────────
  // Each sheet zooms on its own from − and + at the end of its toolbar, and the percentage between them puts it back to
  // 100%. Zoomed out, a sheet's text, columns and rows all shrink together, so more of it fits. Camera Configuration's
  // sheets could already be zoomed by pinching or ⌘-scrolling over them (Hubble's spreadsheet viewport), but nothing
  // said so, and ⌘+ and ⌘− in HubDash zoom the whole window, toolbars and all, before the page sees the keys. The
  // buttons step the same zoom the pinch drives, and the Devices sheet zooms too. Where each sheet is zoomed belongs to
  // this window, like its tab and sort (`remiView.devices`), so zooming never writes the project.
  const sheetZoomSteps = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2];
  const sheetZoomLeast = 0.25, sheetZoomMost = 3;
  const zoomPercent = ratio => Math.round(ratio * 100) + '%';
  const cleanZoom = value => typeof value === 'number' && Number.isFinite(value) && value >= sheetZoomLeast && value <= sheetZoomMost ? Math.round(value * 100) / 100 : 1;
  function nextSheetZoom(current, direction) {
    if (!direction) return 1;
    const steps = direction > 0 ? sheetZoomSteps.filter(step => step > current + 0.005) : sheetZoomSteps.filter(step => step < current - 0.005).reverse();
    return steps[0] ?? current;
  }
  // The control: − 100% +. `owner` is a camera sheet's id, or 'devices'.
  function sheetZoomControl(owner, ratio = 1) {
    return '<span class="hc-sheet-zoom" role="group" aria-label="Zoom this sheet" data-sheet-zoom="' + esc(owner) + '">' +
      '<button type="button" data-zoom-step="-1" aria-label="Zoom out" data-tip="Zoom out. Pinching or ⌘-scrolling over the sheet zooms too."' + (ratio <= sheetZoomSteps[0] + 0.005 ? ' disabled' : '') + '>' + icon('minus') + '</button>' +
      '<button type="button" class="hc-sheet-zoom-value" data-zoom-step="0" data-camera-zoom aria-label="Zoom ' + zoomPercent(ratio) + '. Back to 100%" data-tip="Back to 100%">' + zoomPercent(ratio) + '</button>' +
      '<button type="button" data-zoom-step="1" aria-label="Zoom in"' + (ratio >= sheetZoomSteps.at(-1) - 0.005 ? ' disabled' : '') + '>' + icon('plus') + '</button></span>';
  }
  function paintSheetZoom(control, ratio) {
    if (!control) return;
    const value = control.querySelector('[data-zoom-step="0"]');
    value.textContent = zoomPercent(ratio);
    value.setAttribute('aria-label', 'Zoom ' + zoomPercent(ratio) + '. Back to 100%');
    control.querySelector('[data-zoom-step="-1"]').disabled = ratio <= sheetZoomSteps[0] + 0.005;
    control.querySelector('[data-zoom-step="1"]').disabled = ratio >= sheetZoomSteps.at(-1) - 0.005;
  }
  // Saved after the zoom settles, since a pinch reports every frame.
  let zoomSaveTimer = null;
  function rememberZoomSoon() { clearTimeout(zoomSaveTimer); zoomSaveTimer = setTimeout(() => { zoomSaveTimer = null; remember(); }, 400); }

  // ----- Camera Configuration, the REMI Matrix and each controller's sheet -----
  const cameraZoomFor = id => cleanZoom(deviceSheet.cameraZoom?.[id]);
  // Hubble's viewport keeps the zoom itself; the page tells it what to be as a pinch would, so a pinch after a press goes
  // on from where the press left it.
  function driveCameraZoom(sheet, ratio) {
    if (!sheet?.viewport) return;
    const from = sheet.scale || 1, fire = (type, scale) => { const event = new Event(type, { cancelable: true }); Object.defineProperty(event, 'scale', { value: scale }); sheet.viewport.dispatchEvent(event); };
    if (Math.abs(from - ratio) < 0.005) return;
    fire('gesturestart', 1);
    fire('gestureend', ratio / from);
  }
  function cameraZoomChanged(id, ratio) {
    const was = cameraZoomFor(id), now = cleanZoom(ratio);
    for (const [table, sheet] of cameraSheets) if (table.dataset.cameraDevice === id) paintSheetZoom(sheet.strip?.querySelector('[data-sheet-zoom]'), now);
    if (Math.abs(was - now) < 0.005) return;
    deviceSheet.cameraZoom = { ...(deviceSheet.cameraZoom ?? {}), [id]: now };
    if (now === 1) delete deviceSheet.cameraZoom[id];
    rememberZoomSoon();
  }
  // A sheet drawn again, or opened in another window, starts at its zoom.
  function restoreCameraZoom(sheet, id) {
    const ratio = cameraZoomFor(id);
    paintSheetZoom(sheet.strip?.querySelector('[data-sheet-zoom]'), sheet.scale || 1);
    if (Math.abs((sheet.scale || 1) - ratio) >= 0.005) driveCameraZoom(sheet, ratio);
  }

  // ----- Devices -----
  const deviceTable = () => root.querySelector('[data-role="device-sheet"] table[data-device-sheet]');
  function paintDeviceZoom() {
    const ratio = cleanZoom(deviceSheet.zoom), table = deviceTable();
    if (table && table.style.zoom !== String(ratio)) table.style.zoom = ratio === 1 ? '' : String(ratio);
    paintSheetZoom(root.querySelector('[data-sheet-zoom="devices"]'), ratio);
  }
  function setDeviceZoom(ratio) {
    const next = cleanZoom(ratio);
    if (Math.abs(next - cleanZoom(deviceSheet.zoom)) < 0.005) return;
    if (next === 1) delete deviceSheet.zoom; else deviceSheet.zoom = next;
    paintDeviceZoom();
    deviceGrid?.refresh();
    rememberZoomSoon();
  }
  const renderDeviceSheetBeforeZoom = renderDeviceSheet;
  renderDeviceSheet = function(...args) {
    const drawn = renderDeviceSheetBeforeZoom(...args);
    if (cleanZoom(deviceSheet.zoom) !== 1 || deviceTable()?.style.zoom) { paintDeviceZoom(); deviceGrid?.refresh(); }
    return drawn;
  };
  const initializeDeviceWorkflowBeforeZoom = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function(...args) {
    const result = initializeDeviceWorkflowBeforeZoom(...args);
    root.querySelector('#hc-devices [data-action="lan-columns"]')?.insertAdjacentHTML('beforebegin', sheetZoomControl('devices'));
    return result;
  };
  // Pinching on a trackpad, or ⌘- or Ctrl-scrolling, over the Devices sheet steps its zoom.
  let deviceWheel = 0;
  root.addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey || !event.target.closest?.('[data-role="device-sheet"]')) return;
    event.preventDefault();
    deviceWheel += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    if (Math.abs(deviceWheel) < 40) return;
    const direction = deviceWheel > 0 ? -1 : 1;
    deviceWheel = 0;
    setDeviceZoom(nextSheetZoom(cleanZoom(deviceSheet.zoom), direction));
  }, { passive: false });

  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-sheet-zoom] [data-zoom-step]');
    if (!button || button.disabled) return;
    const owner = button.closest('[data-sheet-zoom]').dataset.sheetZoom, direction = Number(button.dataset.zoomStep);
    if (owner === 'devices') { setDeviceZoom(nextSheetZoom(cleanZoom(deviceSheet.zoom), direction)); return; }
    for (const [table, sheet] of cameraSheets) {
      if (table.dataset.cameraDevice !== owner || !sheet.strip?.contains(button)) continue;
      driveCameraZoom(sheet, nextSheetZoom(sheet.scale || 1, direction));
    }
  });
