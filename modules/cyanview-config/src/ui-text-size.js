  // ── The page's text size (owner decision 24, Dec 13, 2026) ──────────────────────────────────────────────────────────
  // One text size for the page's sheets, as ⌘+ and ⌘− set it until HubDash took those keys for its window zoom (owner
  // decision 10): Hubble's text-size control (− 13 +) in the toolbar of each tab that shows a sheet, left of the sheet's
  // zoom (Devices, Camera Configuration, the REMI Matrix in both its views, Panel settings). A press draws every sheet at
  // the new size at once and saves it where the page always kept it, in the workspace with the other layout settings:
  // each camera sheet's layout (cameraLayouts' textSize), all of them, as ⌘+ did. Devices, Panel settings and Defaults
  // draw Camera Configuration's, as they did. Nothing is saved anywhere new, and a press is not an edit to undo.
  // A layout saved with a size of its own (13 when none) still draws it, so a workspace opens as it was: a controller's
  // sheet left at another size keeps it until the next press puts every sheet at one size again. The control on a tab
  // shows the size of the sheet on it, so − and + go from what is seen; the By controller view, a sheet per controller,
  // shows the page's. A sheet with no layout yet, a controller found since, starts at the page's size.

  /** The page's text size: Camera Configuration's, which Devices, Panel settings and Defaults draw. */
  function pageTextSize() { return cameraLayout(cameraSetupSheet).textSize ?? 13; }
  /** The empty place in a tab's toolbar where Hubble draws the text-size control, showing `sheetId`'s size. */
  function textSizeSlot(sheetId = cameraSetupSheet) { return '<span class="cv-text-size" data-text-size="' + esc(sheetId) + '"></span>'; }
  function paintSheetTextSize() {
    for (const [controls, size] of kitSheetTextSizes) controls.setTextSize?.(size());
    for (const tool of textSizeTools.values()) tool?.refresh();
  }
  function setPageTextSize(size) {
    // Not an edit to undo, so it stays out of the sheets' undo history; a save that fails puts each layout back.
    for (const { id } of sheetOwners()) if ((cameraLayout(id).textSize ?? 13) !== size) changeCameraPresentation(id, () => { cameraLayout(id).textSize = size; }, false, false);
    paintSheetTextSize();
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
      }, error => { textSizeTools.delete(slot); toast(error.message); });
    }
  }
  // Hubble draws a sheet's text, at the size the page keeps (the page kit's sheet text size): each sheet on Hubble's
  // sheet hands its controls here with where its size is kept, and gets that size now and at every change. The size is
  // the sheet's font size as the page kept it before (13 for a view that never changed it), so text stays the size it
  // was. `var`, because the sheets mount from parts that run before this one.
  var kitSheetTextSizes = new Map();
  function followSheetTextSize(controls, size = pageTextSize) {
    if (!controls) return;
    kitSheetTextSizes.set(controls, size);
    controls.setTextSize?.(size());
  }
  function forgetSheetTextSize(controls) { kitSheetTextSizes.delete(controls); }
  const restoreBeforeTextSize = restore;
  restore = function(...args) { const restored = restoreBeforeTextSize(...args); paintSheetTextSize(); return restored; };
  // A save that failed put the layouts back as they were saved, sizes too: the other sheets and the controls follow.
  const rejectPresentationBeforeTextSize = rejectPresentation;
  rejectPresentation = function(...args) { const rejected = rejectPresentationBeforeTextSize(...args); paintSheetTextSize(); return rejected; };
  // The toolbars' places are there once the tabs are drawn; Camera Configuration's and the REMI Matrix's come with their
  // sheet's view tools, the first time the sheet is drawn.
  const renderCamerasBeforeTextSize = renderCameras;
  renderCameras = function(...args) { const rendered = renderCamerasBeforeTextSize(...args); mountTextSizeTools(); return rendered; };
