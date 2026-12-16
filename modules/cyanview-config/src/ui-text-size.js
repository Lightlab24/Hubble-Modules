  // ── The page's text size (owner decision 24, Dec 13, 2026) ──────────────────────────────────────────────────────────
  // One text size for the page's sheets, as ⌘+ and ⌘− set it until HubDash took those keys for its window zoom (owner
  // decision 10): Hubble's text-size control (− 13 +) in the toolbar of each tab that shows a sheet, left of the sheet's
  // zoom (Devices, Camera Configuration, the REMI Matrix in both its views, Panel settings). A press draws the sheet on
  // screen at the new size at once, in the press's own frame, and saves it where the page always kept it, in the
  // workspace with the other layout settings: each camera sheet's layout (cameraLayouts' textSize), all of them, as ⌘+
  // did. Devices, Panel settings and Defaults draw Camera Configuration's, as they did. Nothing is saved anywhere new, and
  // a press is not an edit to undo: the sheets' history leaves the size out (ui-sheet-history.js, atTextSizeNow).
  // A layout saved with a size of its own (13 when none) still draws it, so a workspace opens as it was: a controller's
  // sheet left at another size keeps it until the next press puts every sheet at one size again. The control on a tab
  // shows the size of the sheet on it, so − and + go from what is seen; the By controller view, a sheet per controller,
  // shows the page's. A sheet with no layout yet, a controller found since, starts at the page's size.

  /** The page's text size: Camera Configuration's, which Devices, Panel settings and Defaults draw. */
  function pageTextSize() { return cameraLayout(cameraSetupSheet).textSize ?? 13; }
  /** The empty place in a tab's toolbar where Hubble draws the text-size control, showing `sheetId`'s size. */
  function textSizeSlot(sheetId = cameraSetupSheet) { return '<span class="cv-text-size" data-text-size="' + esc(sheetId) + '"></span>'; }
  /**
   * The text size and the zoom of the sheet that fills a tab (`zoomOwner`, ui-sheet-zoom.js), side by side in a group of
   * their own in the tab's toolbar, as FS-HDR's zoom is, so a narrow toolbar wraps them whole and the groups beside them
   * keep their room. The control shows `sizeOf`'s size.
   */
  function sheetSizeGroup(zoomOwner, sizeOf = zoomOwner) { return '<div data-hubble-group data-strip="size">' + textSizeSlot(sizeOf) + sheetZoomSlot(zoomOwner) + '</div>'; }
  // Draws every sheet at its size, the sheets on screen at once and the rest after the frame, so the frame that shows the
  // new size never waits on a large workspace. A sheet on a tab that is not open, or under the fold of REMI's By
  // controller, is drawn a few at a time once the frame is out, long before a hand can open its tab or scroll to it. A
  // sheet that is off the page (a controller's while Camera Configuration or the Matrix is open) is left: its sheet is
  // drawn again from its layout, size and all, when it is put back (refreshCameraSheets, sheet.refresh).
  function paintSheetTextSize() {
    const now = [];
    for (const [controls, { sheet }] of kitSheetTextSizes) {
      if (!sheet?.isConnected) pendingTextSizes.delete(controls);
      else if (onScreen(sheet)) now.push(controls);
      else pendingTextSizes.add(controls);
    }
    for (const controls of now) drawSheetTextSize(controls);
    for (const tool of textSizeTools.values()) tool?.refresh();
    if (pendingTextSizes.size && !textSizeDrainQueued) {
      textSizeDrainQueued = true;
      requestAnimationFrame(() => setTimeout(drainSheetTextSizes));
    }
  }
  function onScreen(element) {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
  }
  function drawSheetTextSize(controls) {
    pendingTextSizes.delete(controls);
    const followed = kitSheetTextSizes.get(controls);
    if (followed?.sheet?.isConnected) controls.setTextSize?.(followed.size());
  }
  var pendingTextSizes = new Set(), textSizeDrainQueued = false;
  function drainSheetTextSizes() {
    const until = performance.now() + 8;
    for (const controls of pendingTextSizes) {
      if (performance.now() > until) { setTimeout(drainSheetTextSizes); return; }
      drawSheetTextSize(controls);
    }
    textSizeDrainQueued = false;
  }
  function setPageTextSize(size) {
    // Each layout takes the size in the ledger, so a save that fails puts it back, with no step in the sheets' history,
    // no redraw of the sheets and no save of its own: the sheets are drawn and the workspace is saved once for the press.
    let changed = false;
    for (const { id } of sheetOwners()) if ((cameraLayout(id).textSize ?? 13) !== size && stageCameraPresentation(id, () => { cameraLayout(id).textSize = size; })) changed = true;
    paintSheetTextSize();
    // The columns follow the text, after the frame that shows it.
    if (changed) { remember(); setTimeout(() => { renderCameras(); renderDeviceSheet(); }, 0); }
  }
  // Each place in a toolbar gets its control once; the places stay with their toolbars, which are drawn once.
  var textSizeTools = new Map();
  function mountTextSizeTools() {
    for (const slot of root.querySelectorAll('[data-text-size]')) {
      if (textSizeTools.has(slot)) continue;
      const sheetId = slot.dataset.textSize;
      textSizeTools.set(slot, null);
      void mountSpreadsheetToolbar({ root: slot, textSize: { get: () => cameraLayout(sheetId).textSize ?? 13, onChange: setPageTextSize } }).then(tool => {
        if (!slot.isConnected) { tool.dispose(); textSizeTools.delete(slot); return; }
        textSizeTools.set(slot, tool);
      }, error => { textSizeTools.delete(slot); sheetProblem(error, 'The text-size control could not be set up. Close the Cyanview page and open it again.'); });
    }
  }
  // Hubble draws a sheet's text, at the size the page keeps (the page kit's sheet text size): each sheet on Hubble's
  // sheet hands its controls here with where its size is kept, and gets that size now and at every change. The size is
  // the sheet's font size as the page kept it before (13 for a view that never changed it), so text stays the size it
  // was. `var`, because the sheets mount from parts that run before this one.
  // `sheet` is the element the sheet's controls were mounted on, which says whether it is on screen.
  var kitSheetTextSizes = new Map();
  function followSheetTextSize(controls, sheet, size = pageTextSize) {
    if (!controls) return;
    kitSheetTextSizes.set(controls, { sheet, size });
    controls.setTextSize?.(size());
  }
  function forgetSheetTextSize(controls) { kitSheetTextSizes.delete(controls); pendingTextSizes.delete(controls); }
  const restoreBeforeTextSize = restore;
  restore = function(...args) { const restored = restoreBeforeTextSize(...args); paintSheetTextSize(); return restored; };
  // A save that failed put the layouts back as they were saved, sizes too: the other sheets and the controls follow.
  const rejectPresentationBeforeTextSize = rejectPresentation;
  rejectPresentation = function(...args) { const rejected = rejectPresentationBeforeTextSize(...args); paintSheetTextSize(); return rejected; };
  // The toolbars' places are there once the tabs are drawn; Camera Configuration's and the REMI Matrix's come with their
  // sheet's view tools, the first time the sheet is drawn.
  const renderCamerasBeforeTextSize = renderCameras;
  renderCameras = function(...args) { const rendered = renderCamerasBeforeTextSize(...args); mountTextSizeTools(); return rendered; };
