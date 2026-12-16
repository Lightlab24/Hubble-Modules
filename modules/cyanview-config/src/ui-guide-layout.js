  // ── Refresh all ──────────────────────────────────────────────────────────────────────────────────
  // Refresh all reaches every controller, so there is one, and it sits with the commands in the strip of whichever tab
  // is open, ahead of Not sent. On a tab with nothing to refresh it is put away.
  const refreshAllButton = document.createElement('button');
  refreshAllButton.type = 'button';
  for (const [name, value] of [['data-hubble-button', 'quiet'], ['data-hubble-key', 'refresh-all'], ['data-busy-verb', 'Refreshing'], ['data-action', 'refresh-all']]) refreshAllButton.setAttribute(name, value);
  refreshAllButton.innerHTML = icon('refresh-cw') + 'Refresh all';
  // It is at the end of the tabs row, between History and the tour, so it is in one place whichever tab is open.
  $('header-actions').prepend(refreshAllButton);
  refreshAllButton.insertAdjacentHTML('beforebegin', '<button type="button" data-hubble-button="quiet" data-hubble-key="history" data-action="history" aria-pressed="false">History</button>');
