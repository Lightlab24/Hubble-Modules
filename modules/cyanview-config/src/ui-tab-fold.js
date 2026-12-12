  // ----- A narrow page: More lists the views that leave the tab row (December 12, 2026) -----
  // Hubble draws the page's views as one pill group. Where the row has no room for all of them (below about 720px, or
  // about 800px with projects) and on any page 480px wide or less, the tabs a part adds (pageTab: Panel settings,
  // Firmware, Support capture, Defaults and Projects) leave the row, so Devices, Camera Configuration and REMI Matrix
  // stay whole on one line down to 420px. Hubble decides, and says so with data-hubble-tabs-folded on the element the
  // page attached (document.body, frontend.ts). More in the header is there only then: it lists each of those views,
  // and choosing one presses its tab, as a click on it would. It sits at the header's start, after the icon, not at its
  // end: the header is wider than a window under about 1,100px, so its end is cut off there, and Master RCP and Project
  // put themselves straight after the page's name each time they draw. A window that shows one part has no tabs, so it
  // has no More either.
  const tabsFolded = () => document.body.hasAttribute('data-hubble-tabs-folded');
  const tabsMore = document.createElement('button');
  tabsMore.type = 'button';
  tabsMore.className = 'cv-tabs-more';
  tabsMore.setAttribute('data-hubble-button', 'quiet');
  tabsMore.setAttribute('data-hubble-key', 'tabs-more');
  tabsMore.setAttribute('aria-label', 'More views');
  tabsMore.setAttribute('data-hubble-tip', 'The page’s other views');
  tabsMore.innerHTML = icon('ellipsis') + 'More';
  tabsMore.hidden = true;
  root.querySelector('.hc-module-title').before(tabsMore);
  const tabRow = root.querySelector('.hc-tabs');
  const foldedTabs = () => [...tabRow.querySelectorAll(':scope > [role="tab"][data-hubble-tab-fold]:not([hidden])')];
  function paintTabsMore() {
    const hide = partWindow || !tabsFolded() || foldedTabs().length === 0;
    if (tabsMore.hidden !== hide) tabsMore.hidden = hide;
  }
  new MutationObserver(paintTabsMore).observe(document.body, { attributes: true, attributeFilter: ['data-hubble-tabs-folded'] });
  // A part adds its tab when it starts, and Projects comes and goes with the projects there are.
  new MutationObserver(paintTabsMore).observe(tabRow, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  paintTabsMore();
  mountMenu({
    anchor: tabsMore,
    align: 'start',
    label: 'More views',
    items: () => foldedTabs().map(tab => ({ id: tab.dataset.tab, label: tab.dataset.label, group: 'views',
      note: tab.getAttribute('aria-selected') === 'true' ? 'Open' : undefined, onSelect: () => tab.click() })),
  });
  icons();
