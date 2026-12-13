  // Each sheet's text size, as the saved layouts keep it (cameraLayouts' textSize, 13 when none was set). The page used
  // to change it with ⌘+, ⌘− and ⌘0, but HubDash takes those keys before the page sees them: they zoom the whole window
  // (owner decision 10), and a sheet's own zoom is Hubble's control in its toolbar (ui-sheet-zoom.js). So the page has
  // no key of its own for the size; a saved size is still drawn.
  function paintSheetTextSize() {
    for (const [controls, size] of kitSheetTextSizes) controls.setTextSize?.(size());
  }
  // Hubble draws a sheet's text, at the size the page keeps (the page kit's sheet text size): each sheet on Hubble's
  // sheet hands its controls here with where its size is kept, and gets that size now and at every change. The size is
  // the sheet's font size as the page kept it before (13 for a view that never changed it), so text stays the size it
  // was. `var`, because the sheets mount from parts that run before this one.
  var kitSheetTextSizes = new Map();
  function followSheetTextSize(controls, size = () => cameraLayout(cameraSetupSheet).textSize ?? 13) {
    if (!controls) return;
    kitSheetTextSizes.set(controls, size);
    controls.setTextSize?.(size());
  }
  function forgetSheetTextSize(controls) { kitSheetTextSizes.delete(controls); }
  const restoreBeforeTextSize = restore;
  restore = function(...args) { const restored = restoreBeforeTextSize(...args); paintSheetTextSize(); return restored; };
