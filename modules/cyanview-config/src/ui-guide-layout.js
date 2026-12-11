  // ── Refresh all ──────────────────────────────────────────────────────────────────────────────────
  // Refresh all reaches every controller, so there is one, and it sits with the commands in the strip of whichever tab
  // is open, ahead of Not sent. On a tab with nothing to refresh it is put away.
  const refreshAllButton = document.createElement('button');
  refreshAllButton.type = 'button';
  for (const [name, value] of [['data-hubble-button', 'other'], ['data-hubble-key', 'refresh-all'], ['data-busy-verb', 'Refreshing'], ['data-action', 'refresh-all']]) refreshAllButton.setAttribute(name, value);
  refreshAllButton.innerHTML = icon('refresh-cw') + 'Refresh all';
  function placeRefreshAll() {
    const panel = [...root.querySelectorAll('.hc-panel')].find(element => !element.hidden);
    const commands = panel && ['hc-devices', 'hc-setup', 'hc-assignment', 'hc-cameras', 'hc-panel-settings', 'hc-firmware'].includes(panel.id) ? panel.querySelector('.cv-strip [data-strip="commands"]') : null;
    if (!commands) { refreshAllButton.remove(); return; }
    if (refreshAllButton.parentElement !== commands) commands.prepend(refreshAllButton);
  }
  const setTabBeforeRefreshAll = setTab;
  setTab = function(...args) { const shown = setTabBeforeRefreshAll(...args); placeRefreshAll(); return shown; };
  const initializeFirmwareBeforeGuide = initializeFirmwareTab;
  initializeFirmwareTab = function() {
    initializeFirmwareBeforeGuide();
    placeRefreshAll();
    // The tabs added by Firmware, Defaults, Projects, Panel settings and Support capture switch themselves.
    new MutationObserver(placeRefreshAll).observe(root.querySelector('.hc-tabs'), { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
  };
