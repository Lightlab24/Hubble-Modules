  // ── Panel settings ───────────────────────────────────────────────────────────────────────────────
  // Every RCP's panel settings side by side, named as the panel names them (MENU › SYSTEM › SETTINGS,
  // ASSIGN, the iris joystick), read from what each panel publishes over its MQTT link (Dec 3, 2026).
  // A change waits under Not sent, or goes at once in Auto send, and stays amber until the panel
  // reports the new value back. Buttons are offered as each RCP's own firmware lists them, and copying
  // between RCPs goes by what a button does, so it lands on the right number on other firmware.
  var extraPendingKinds = extraPendingKinds || [];
  /** Each RCP's settings as the worker last reported them: device id → { reachable, panel, version, joystickVersion, values }. */
  let panelLive = {};
  /** Changes not yet confirmed: device id → Map(setting id → { value, state: staged|sending|sent|failed, error, sentAt }). */
  const panelDrafts = new Map();
  const panelView = { onlyDiffs: false, layout: 'columns' };
  let panelTabButton = null, panelSection = null, panelControls = null, panelViewport = null, panelCopySource = null, panelRedrawQueued = false;
  const panelSliders = new Map();
  // Hubble draws each cell's state (module-spreadsheet-cell-states-v1): what a panel reports about itself is read-only,
  // Status is a dot and a word, a change the panel does not have yet carries Not sent (Pending while its RCP is
  // offline), an offline RCP's last known values are dimmed, and a value the panel refused is outlined.
  // `panelGridDrawn` is true once Hubble's grid is mounted on the sheet.
  let panelGridDrawn = false;
  const panelOffline = d => d.online === false || panelLive[d.id]?.reachable === false;
  // ── Lanes ──
  // With RCPs in columns each RCP is a unit of its own, so Hubble draws each as a lane
  // (module-spreadsheet-lanes-v1): the settings' names are the first lane, then a lane per RCP with a gap before it, a
  // header that says the RCP's name, serial and state, and a footer that says what it has not been sent. A heading runs
  // across the sheet over each section. With RCPs in rows the sheet is one table, as before. The sheet is drawn again
  // from markup on a change, so each header, footer and heading is mounted once in an element of its own and moved into
  // the slot the new markup leaves for it.
  const panelLaned = () => panelGridDrawn && panelView.layout === 'columns';
  const PANEL_LANE_GAP = 12, panelLaneParts = new Map();
  const panelLaneSlot = key => '<div data-panel-lane-slot="' + esc(key) + '"></div>';
  const panelGapCell = (tag = 'td') => '<' + tag + ' ' + SPREADSHEET_LANE_ATTRIBUTES.gap + (tag === 'th' ? ' data-hubble-pinned' : '') + ' aria-hidden="true"></' + tag + '>';
  const panelLaneMark = place => panelLaned() ? ' ' + SPREADSHEET_LANE_ATTRIBUTES.cell + '="' + spreadsheetLaneCell({ column: 0, columns: 1, ...place }) + '"' : '';
  const panelSectionNotes = { Panel: 'Read-only, as each panel reports it' };
  /** One lane, as Hubble draws its header and footer: the settings' names, or one RCP. */
  function panelLaneGroup(id) {
    if (id === '__label') {
      const rows = panelSections().flatMap(section => section.rows), differ = rows.filter(row => row.def && panelDiffers(row.def)).length;
      return { id, label: 'Setting', columns: [{ id, label: 'Setting' }], expanded: true, collapsedColumnIds: [id], footer: { text: rows.length + (rows.length === 1 ? ' setting' : ' settings'), ...(differ ? { warning: differ + (differ === 1 ? ' differs' : ' differ') } : {}) } };
    }
    const d = panelDevice(id), name = d?.name ?? id, offline = !!d && panelOffline(d);
    const waiting = [...(panelDrafts.get(id)?.values() ?? [])].filter(draft => draft.state !== 'sent').length;
    const footer = waiting ? { warning: (offline ? 'Offline · ' : '') + waiting + ' not sent' } : { text: offline ? 'Offline' : !panelTopicsOf(id) ? 'Not reported yet' : 'In sync' };
    return { id, label: name, ...(d?.serial && d.serial !== name ? { subLabel: d.serial } : {}), columns: [{ id, label: name }], expanded: true, collapsedColumnIds: [id], separate: true,
      status: offline ? { tone: 'off', text: 'Offline' } : d?.online ? { tone: 'healthy' } : { tone: 'off', text: connectionText(d?.online) }, footer };
  }
  function mountPanelLanePart(key) {
    const type = key.slice(0, key.indexOf(':')), id = key.slice(key.indexOf(':') + 1);
    const part = { slot: document.createElement('div'), controls: null, gone: false };
    part.slot.className = 'cv-lane-slot';
    const keep = mounted => { if (part.gone) mounted.dispose(); else { part.controls = mounted; mounted.refresh(); } };
    if (type === 'heading') void mountSpreadsheetLaneHeading({ root: part.slot, getHeading: () => ({ label: id, ...(panelSectionNotes[id] ? { subLabel: panelSectionNotes[id] } : {}) }), onError: error => sheetProblem(error, sheetHitProblem('Panel settings')) }).then(keep, () => {});
    else if (type === 'header') {
      // A lane's header and footer are one control. The footer's slot is placed like the header's.
      const footer = { slot: document.createElement('div'), controls: null, gone: false };
      footer.slot.className = 'cv-lane-slot';
      panelLaneParts.set('footer:' + id, footer);
      void mountSpreadsheetColumnGroup({ root: part.slot, footer: footer.slot, getGroup: () => panelLaneGroup(id), onChange() { /* A lane of one column has nothing to collapse. */ }, onError: error => sheetProblem(error, sheetHitProblem('Panel settings')) }).then(keep, () => {});
    }
    return part;
  }
  /** After a draw: the headers, footers and headings go into their slots, and each says what it now holds. */
  function placePanelLanes(table) {
    const seen = new Set();
    for (const place of table.querySelectorAll('[data-panel-lane-slot]')) {
      const key = place.dataset.panelLaneSlot;
      const part = panelLaneParts.get(key) ?? mountPanelLanePart(key);
      panelLaneParts.set(key, part);
      place.replaceWith(part.slot);
    }
    for (const slot of table.querySelectorAll('.cv-lane-slot')) for (const [key, part] of panelLaneParts) if (part.slot === slot) { seen.add(key); if (key.startsWith('header:')) seen.add('footer:' + key.slice(7)); }
    for (const [key, part] of panelLaneParts) {
      if (seen.has(key)) part.controls?.refresh();
      else { part.gone = true; part.controls?.dispose(); part.slot.remove(); panelLaneParts.delete(key); }
    }
  }
  /** The state of one setting's cell on one RCP, for Hubble to draw. */
  function panelCellState(d, draft) {
    if (!panelGridDrawn) return {};
    const offline = panelOffline(d);
    if (!draft) return offline ? { stale: { reason: d.name + ' is offline' } } : {};
    // Sent, and not yet reported back by the panel.
    if (draft.state === 'sending') return { sending: true };
    if (draft.state === 'sent') return { attention: 'Sent. Waiting for the panel to report it' };
    return { notSent: offline ? { waitingFor: d.name } : true, ...(draft.state === 'failed' ? { invalid: draft.error || 'The panel didn’t take this value' } : {}) };
  }
  const PANEL_LEVEL_WIDTH = 236, PANEL_LABEL_WIDTH = 300;
  const panelRcps = () => orderedDevices().filter(d => d.kind === 'RCP');
  const panelDevice = id => panelRcps().find(d => d.id === id);
  /** The preview's own RCPs have no panel to read, so it shows two made-up ones, as it shows made-up rows elsewhere. */
  function panelPreviewSample() {
    const [first, second] = panelRcps();
    const sample = {};
    if (first) sample[first.id] = { reachable: true, panel: 'preview/RCP', version: '26.10.3', joystickVersion: '26.10.3', osVersion: 'CyanOS 26.10.3', values: { 'rcp/encoders': '5 7 4 6', 'rcp/assignables': '60 63 61 64 40 22 147 146 605 610 145', 'rcp/lcd_brightness': '40', 'rcp/access_all_cams': '1', 'rcp/camera_list': '1 2 3 4 5 6 7 8', 'ij/js_shaft_capa': 'iris', 'ij/js_shaft_mode': 'absolute' } };
    if (second) sample[second.id] = { reachable: true, panel: 'preview/RCP', version: '26.11.1rc4', joystickVersion: '26.11.1rc2', osVersion: 'CyanOS 26.11.1rc4', values: { 'rcp/encoders': '5 7 4 3', 'rcp/assignables': '60 63 61 64 40 22 147 149 605 148 120', 'rcp/lcd_brightness': '25', 'rcp/btn_pass_brightness': '15', 'rcp/nd_unit': '0', 'rcp/exp_sensitivity': '2 1', 'rcp/dual_assignables': '1', 'ij/js_shaft_capa': 'iris', 'ij/js_shaft_mode': 'relative', 'ij/js_ring_mult': '2', 'ij/camlock': '1' } };
    return sample;
  }
  const panelTopicsOf = id => {
    const live = panelLive[id];
    return live && live.panel ? { version: live.version ?? undefined, joystickVersion: live.joystickVersion ?? undefined, activeCamera: live.activeCamera ?? undefined, values: live.values ?? {} } : null;
  };
  function panelLabelFor(def, topics, value) {
    if (value === null || value === undefined) return '';
    if (def.kind === 'bool') return value === true || value === 'TRUE' || value === '1' ? 'On' : 'Off';
    if (def.kind === 'level' || def.kind === 'text') return String(value);
    const choice = panelChoicesFor(def, panelFirmwareFamily(topics?.version)).find(item => item.value === String(value));
    return choice?.label ?? (String(value).startsWith('code:') ? 'Code ' + String(value).slice(5) : String(value));
  }
  /** What a cell shows: the panel's value, or the change waiting for it. */
  function panelValue(def, id) {
    const topics = panelTopicsOf(id);
    if (!topics) return null;
    const read = panelReadSetting(def, topics), draft = panelDrafts.get(id)?.get(def.id);
    if (!draft) return { read, value: read.value, label: read.label, draft: null, topics };
    return { read, value: draft.value, label: panelLabelFor(def, topics, draft.value), draft, topics };
  }
  /** Settings whose values aren't the same on every RCP that reports them. */
  function panelDiffers(def) {
    const seen = new Set();
    for (const d of panelRcps()) { const cell = panelValue(def, d.id); if (cell && cell.value !== null) seen.add(String(cell.value)); }
    return seen.size > 1;
  }
  /**
   * A setting the panel hasn't reported that can still be chosen: a tick or a list. One holding a single value is sent
   * as it is; the encoders and the buttons hold several in one key, so they go once all of that key is chosen.
   */
  function panelUnknownEditable(def, topics) {
    if (def.kind === 'bool') return true;
    return def.kind === 'choice' && panelChoicesFor(def, panelFirmwareFamily(topics?.version)).length > 0;
  }
  const panelUnknownTip = (def, topics) => panelUnreportedKey(def, topics)?.message ?? 'The panel hasn’t reported this setting. A choice here is sent as it is';
  /** What a change to a key the panel hasn't reported sends besides itself, or '' for any other change. */
  const panelUnreportedNote = (def, topics) => (topics && panelUnreportedKey(def, topics)?.message) || '';
  const panelStatusRows = [
    { id: '__status', label: 'Status', text: d => d.online == null ? connectionText(d.online) : d.online === false || panelLive[d.id]?.reachable === false ? 'Offline' : 'Online', status: true },
    // The unit's CyanOS, and the panel's own software, which doesn't follow it: CyanOS 26.11.1rc4 runs panel software 26.11.1rc3.
    { id: '__cyanos', label: 'CyanOS', text: d => panelLive[d.id]?.osVersion?.replace(/^CyanOS\s+/i, '') ?? (panelTopicsOf(d.id) ? 'Unknown' : 'Not reported yet'), copyable: true },
    { id: '__firmware', label: 'Panel software', text: d => panelLive[d.id]?.version ?? (panelTopicsOf(d.id) ? 'Unknown' : 'Not reported yet'), copyable: true },
    { id: '__joystick', label: 'Iris Joystick', text: d => panelLive[d.id]?.joystickVersion ? 'Connected' : panelTopicsOf(d.id) ? 'None' : '' },
  ];
  function panelSections() {
    const shown = def => !panelView.onlyDiffs || panelDiffers(def);
    return [
      { label: 'Panel', rows: panelStatusRows.filter(row => !panelView.onlyDiffs || row.id === '__firmware' || row.id === '__cyanos').map(row => ({ id: row.id, status: row })) },
      ...PANEL_SECTIONS.map(section => ({ label: section, rows: PANEL_SETTINGS.filter(def => def.section === section && shown(def)).map(def => ({ id: def.id, def })) })),
    ].filter(section => section.rows.length);
  }
  // ── The sheet ──
  function panelCellMarkup(row, d, address) {
    const attributes = ' role="gridcell" data-hubble-row="' + esc(address.rowId) + '" data-hubble-column="' + esc(address.columnId) + '" data-panel-setting="' + esc(row.id) + '" data-panel-device="' + esc(d.id) + '"' + panelLaneMark({});
    const offline = panelOffline(d);
    if (row.status) {
      const text = row.status.text(d);
      // Where Hubble draws the states, Status holds the word alone and Hubble puts the dot before it.
      const inner = row.status.status || !text ? sheetText(text) : '<span' + (row.status.copyable ? ' class="hubble-copyable"' : '') + '>' + esc(text) + '</span>';
      return '<td class="cv-panel-ro' + (offline ? ' cv-panel-offline' : '') + '" aria-readonly="true"' + attributes + '>' + inner + '</td>';
    }
    const def = row.def, cell = panelValue(def, d.id);
    const classes = ['cv-panel-cell'];
    if (offline) classes.push('cv-panel-offline');
    if (cell?.draft) classes.push('hc-changed');
    if (cell?.draft?.state === 'failed') classes.push('cv-panel-failed');
    const note = cell?.draft ? panelUnreportedNote(def, cell.topics) : '';
    const tip = cell?.draft?.error ? ' data-hubble-tip="' + esc(cell.draft.error) + '"' : note ? ' data-hubble-tip="' + esc(note) + '"' : cell && !cell.read.reported && cell.value !== null ? ' data-hubble-tip="Not reported by the panel: its factory value"' : '';
    if (cell && cell.value === null && panelUnknownEditable(def, cell.topics))
      return '<td class="' + classes.concat('cv-panel-unreported').join(' ') + '"' + attributes + ' data-hubble-tip="' + esc(panelUnknownTip(def, cell.topics)) + '">Not reported</td>';
    if (!cell || cell.value === null) return '<td class="' + classes.concat('cv-panel-ro').join(' ') + '" aria-readonly="true"' + attributes + tip + '><span data-hubble-cell-empty></span></td>';
    if (def.kind === 'bool') return '<td class="' + classes.concat('hc-check').join(' ') + '"' + attributes + tip + '><span data-hubble-boolean></span></td>';
    // A level is Hubble's slider, put in the cell once it is drawn (mountPanelSliders); typing a number in it opens Hubble's editor.
    if (def.kind === 'level') return '<td class="' + classes.concat('cv-panel-level').join(' ') + '"' + attributes + tip + '><span class="cv-panel-level-text">' + esc(cell.label) + '</span></td>';
    if (def.kind === 'text') return '<td class="' + classes.join(' ') + '"' + attributes + tip + '>' + sheetText(cell.label) + '</td>';
    return '<td class="' + classes.join(' ') + '"' + attributes + tip + '>' + sheetText(cell.label) + '</td>';
  }
  /** The camera list is only used when Access all cameras is off. */
  function panelInactive(def, id) {
    if (def.id !== 'camera_list') return false;
    const access = panelValue(PANEL_SETTING_BY_ID.get('access_all_cams'), id);
    return access?.value === true;
  }
  const panelHeading = d => '<div class="hc-camera-heading"><strong>' + esc(String(d.number ?? '')) + '</strong><span>' + esc(d.name) + '</span></div>';
  function panelLabelCell(row, frozenLeft = 0) {
    const label = row.status ? row.status.label : row.def.label, differs = row.def && panelDiffers(row.def);
    return '<td class="hc-camera-frozen hc-camera-setting-label cv-panel-label' + (differs ? ' cv-has-pill' : '') + '" role="rowheader" data-hubble-column-heading data-hubble-frozen="edge"' + panelLaneMark({}) + ' style="left:' + frozenLeft + 'px;--hubble-frozen-left:' + frozenLeft + 'px"><span class="cv-panel-label-text">' + esc(label) + '</span>' + (differs ? '<span class="cv-pill" data-hubble-tag>Differs</span>' : '') + '</td>';
  }
  function panelTableMarkup() {
    const rcps = panelRcps(), sections = panelSections();
    if (!rcps.length) return '';
    if (panelLaned()) {
      // As lanes: a gap of bare sheet before each RCP, in every row, and a header and a footer for each lane. A section
      // (Panel, System › Settings) belongs to every RCP alike, so its heading is a row of the lanes, named in the Setting
      // lane, and each RCP's plane runs on through it unbroken (DESIGN.md: a gap means a different thing).
      let html = '<colgroup><col data-hubble-column="__label" style="width:' + PANEL_LABEL_WIDTH + 'px">' + rcps.map(d => '<col style="width:' + PANEL_LANE_GAP + 'px"><col data-hubble-column="' + esc(d.id) + '" style="width:' + PANEL_LEVEL_WIDTH + 'px">').join('') + '</colgroup>';
      html += '<thead><tr><th scope="col" class="hc-camera-frozen cv-lane-head" data-setting-header data-hubble-lane-header data-hubble-frozen="edge" data-hubble-pinned' + panelLaneMark({ top: true }) + ' style="left:0;--hubble-frozen-left:0px">' + panelLaneSlot('header:__label') + '</th>' +
        rcps.map(d => panelGapCell('th') + '<th scope="col" class="cv-lane-head" data-panel-heading="' + esc(d.id) + '" data-hubble-lane-header data-hubble-pinned data-hubble-tip="' + esc(d.name) + '"' + panelLaneMark({ top: true }) + '>' + panelLaneSlot('header:' + d.id) + '</th>').join('') + '</tr></thead><tbody>';
      for (const section of sections) {
        const note = panelSectionNotes[section.label];
        html += '<tr class="hc-camera-section-row cv-panel-section-row"><td class="hc-camera-frozen hc-camera-section-label cv-panel-section" role="rowheader" data-hubble-lane-header data-hubble-frozen="edge"' + panelLaneMark({}) + ' style="left:0;--hubble-frozen-left:0px">' + esc(section.label) + (note ? '<span>' + esc(note) + '</span>' : '') + '</td>' +
          rcps.map(() => panelGapCell() + '<td class="cv-panel-section-rest" aria-hidden="true" data-hubble-lane-header' + panelLaneMark({}) + '></td>').join('') + '</tr>';
        for (const row of section.rows) html += '<tr data-panel-row="' + esc(row.id) + '">' + panelLabelCell(row) + rcps.map(d => panelGapCell() + panelCellMarkup(row, d, { rowId: row.id, columnId: d.id })).join('') + '</tr>';
      }
      return html + '</tbody><tfoot><tr><td class="hc-camera-frozen cv-lane-foot" data-hubble-frozen="edge"' + panelLaneMark({ bottom: true }) + ' style="left:0;--hubble-frozen-left:0px">' + panelLaneSlot('footer:__label') + '</td>' +
        rcps.map(d => panelGapCell() + '<td class="cv-lane-foot"' + panelLaneMark({ bottom: true }) + '>' + panelLaneSlot('footer:' + d.id) + '</td>').join('') + '</tr></tfoot>';
    }
    if (panelView.layout === 'columns') {
      let html = '<colgroup><col data-hubble-column="__label" style="width:' + PANEL_LABEL_WIDTH + 'px">' + rcps.map(d => '<col data-hubble-column="' + esc(d.id) + '" style="width:' + PANEL_LEVEL_WIDTH + 'px">').join('') + '</colgroup>';
      html += '<thead><tr><th scope="col" class="hc-camera-frozen" data-setting-header data-hubble-corner data-hubble-frozen="edge" data-hubble-pinned style="left:0;--hubble-frozen-left:0px">Setting</th>' + rcps.map((d, index) => '<th scope="col" data-panel-heading="' + esc(d.id) + '" data-hubble-column-heading="' + (index === rcps.length - 1 ? 'end' : '') + '" data-hubble-column="' + esc(d.id) + '" data-hubble-pinned data-hubble-tip="' + esc(d.name) + '">' + panelHeading(d) + '</th>').join('') + '</tr></thead><tbody>';
      for (const section of sections) {
        html += '<tr class="hc-camera-section-row"><td class="hc-camera-frozen hc-camera-section-label" role="rowheader" data-hubble-lane-header data-hubble-frozen="edge" style="left:0;--hubble-frozen-left:0px">' + esc(section.label) + '</td><td class="hc-camera-section-rest" data-hubble-lane-header colspan="' + rcps.length + '"></td></tr>';
        for (const row of section.rows) html += '<tr data-panel-row="' + esc(row.id) + '">' + panelLabelCell(row) + rcps.map(d => panelCellMarkup(row, d, { rowId: row.id, columnId: d.id })).join('') + '</tr>';
      }
      return html + '</tbody>';
    }
    // RCPs in rows: one row per RCP, the settings as columns under their panel sections.
    const columns = sections.flatMap(section => section.rows.map(row => ({ section: section.label, row })));
    let html = '<colgroup><col data-hubble-column="__label" style="width:180px">' + columns.map(({ row }) => '<col data-hubble-column="' + esc(row.id) + '" style="width:' + (row.def?.key === 'rcp/assignables' ? 190 : row.def?.kind === 'level' ? 170 : 150) + 'px">').join('') + '</colgroup>';
    // Two heading rows, both pinned: the sections, each a band over its settings that Hubble draws as the Button Matrix's
    // lane header (with the sheet's top corners), and a lane header under them the settings' names.
    const pinnedUnder = ' style="--hubble-sheet-pinned-top:var(--hubble-lane-header-height)', bandEnd = index => index === sections.length - 1 ? 'end' : '';
    html += '<thead><tr class="hc-camera-bands"><th class="hc-camera-band hc-camera-band-gutter hc-camera-frozen" data-hubble-lane-header="start" data-hubble-frozen="edge" data-hubble-pinned style="left:0;--hubble-frozen-left:0px"></th>' + sections.map((section, index) => '<th colspan="' + section.rows.length + '" scope="colgroup" class="hc-camera-band" data-hubble-lane-header="' + bandEnd(index) + '" data-hubble-pinned>' + esc(section.label) + '</th>').join('') + '</tr>';
    html += '<tr class="cv-panel-names"><th scope="col" class="hc-camera-frozen" data-hubble-column-heading data-hubble-frozen="edge" data-hubble-pinned' + pinnedUnder + ';left:0;--hubble-frozen-left:0px">RCP</th>' + columns.map(({ row }) => '<th scope="col" data-hubble-column-heading data-hubble-column="' + esc(row.id) + '" data-hubble-pinned' + pinnedUnder + '">' + esc(row.status ? row.status.label : row.def.label) + (row.def && panelDiffers(row.def) ? ' <span class="cv-pill" data-hubble-tag>Differs</span>' : '') + '</th>').join('') + '</tr></thead><tbody>';
    // Each RCP's name is the heading of its row, drawn as Hubble draws a column's heading, as it is over its column with
    // RCPs in columns and as a setting's name is with settings in rows.
    for (const d of rcps) html += '<tr data-panel-row="' + esc(d.id) + '"><td class="hc-camera-frozen hc-camera-setting-label cv-panel-label" role="rowheader" data-panel-heading="' + esc(d.id) + '" data-hubble-column-heading data-hubble-frozen="edge" style="left:0;--hubble-frozen-left:0px">' + panelHeading(d) + '</td>' + columns.map(({ row }) => panelCellMarkup(row, d, { rowId: d.id, columnId: row.id })).join('') + '</tr>';
    return html + '</tbody>';
  }
  const panelAddress = ({ rowId, columnId }) => panelView.layout === 'columns' ? { setting: rowId, device: columnId } : { setting: columnId, device: rowId };
  const panelGridRows = () => panelView.layout === 'columns' ? panelSections().flatMap(section => section.rows.map(row => row.id)) : panelRcps().map(d => d.id);
  const panelGridColumns = () => panelView.layout === 'columns' ? panelRcps().map(d => ({ id: d.id, label: d.name, fill: 'copy' })) : panelSections().flatMap(section => section.rows.map(row => ({ id: row.id, label: row.status ? row.status.label : row.def.label, fill: 'copy' })));
  // A value a panel's cell would not take stays in that cell as typed, red, with why under it, until it is typed again
  // or the panel reports another value. No toast (the owner's rule, Dec 14, 2026; until then the first reason was a toast
  // and nothing was drawn on the cell).
  const panelRefused = new Map();
  function panelGridCell(address) {
    const shown = panelGridCellAsIs(address), { setting, device: id } = panelAddress(address), key = setting + '|' + id, refused = panelRefused.get(key);
    if (!refused || !shown) return shown;
    if (refused.over !== String(shown.value ?? '')) { panelRefused.delete(key); return shown; }
    return { ...shown, value: refused.text, invalid: refused.reason };
  }
  function panelGridCellAsIs(address) {
    const { setting, device: id } = panelAddress(address);
    const d = panelDevice(id), status = panelStatusRows.find(row => row.id === setting);
    if (!d) return null;
    if (status) {
      const text = status.text(d);
      return status.status ? { value: text, status: { tone: text === 'Online' ? 'healthy' : 'off', text } } : { value: text, readOnly: true, ...panelCellState(d, null) };
    }
    const def = PANEL_SETTING_BY_ID.get(setting), cell = def && panelValue(def, id), state = panelCellState(d, cell?.draft ?? null);
    if (def && cell && cell.value === null && panelUnknownEditable(def, cell.topics)) {
      const choices = def.kind === 'bool' ? [{ value: 'TRUE', label: 'On' }, { value: 'FALSE', label: 'Off' }] : panelChoicesFor(def, panelFirmwareFamily(cell.topics.version));
      // Not reported by the panel: Not reported in quieter text, still chosen from its list.
      return { value: '', inherited: true, choices: choices.map(choice => ({ value: choice.value, label: choice.label, ...(choice.group ? { group: choice.group } : {}) })) };
    }
    if (!def || !cell || cell.value === null) return { value: '', readOnly: true };
    if (def.kind === 'bool') return { kind: 'boolean', value: cell.value === true || cell.value === 'TRUE' ? 'TRUE' : 'FALSE', ...state };
    if (def.kind === 'choice') {
      const family = panelFirmwareFamily(cell.topics.version), choices = panelChoicesFor(def, family);
      // A panel on firmware whose button list isn't known shows its codes and can't be changed by name.
      if (!choices.length) return { value: cell.label, readOnly: true, ...state };
      return { value: String(cell.value), choices: choices.map(choice => ({ value: choice.value, label: choice.label, ...(choice.group ? { group: choice.group } : {}) })), ...state };
    }
    if (panelInactive(def, id)) return { value: String(cell.label), ...state, disabledReason: 'Used only when Access all cameras is off' };
    return { value: String(cell.label), ...state };
  }
  /** One change to one RCP's setting: staged, or sent at once in Auto send. Back to the panel's own value, it is no longer a change. */
  function stagePanelEdit(id, def, raw) {
    const topics = panelTopicsOf(id);
    if (!topics) return 'This RCP hasn’t reported its panel settings';
    let value = raw;
    if (def.kind === 'bool') value = raw === true || raw === 'TRUE' || raw === 'true' || raw === '1';
    else if (def.kind === 'level') { if (String(raw).trim() === '') return 'Use a number from 0 to 100'; value = Number(raw); }
    else if (def.kind === 'choice') {
      const choice = panelChoicesFor(def, panelFirmwareFamily(topics.version)).find(item => item.value === String(raw) || item.label.toLowerCase() === String(raw).trim().toLowerCase());
      if (!choice) return 'Not a choice for ' + def.label + ' on ' + (topics.version ?? 'this firmware');
      value = choice.value;
    }
    const encoded = panelEncodeValue(def, value, topics);
    if ('error' in encoded) return encoded.error;
    const read = panelReadSetting(def, topics), drafts = panelDrafts.get(id) ?? new Map();
    if (read.value !== null && String(read.value) === String(value)) drafts.delete(def.id);
    else drafts.set(def.id, { value, state: 'staged', error: '', sentAt: 0 });
    if (drafts.size) panelDrafts.set(id, drafts); else panelDrafts.delete(id);
    return '';
  }
  function applyPanelEdits(edits) {
    const touched = new Set();
    for (const edit of edits) {
      const { setting, device: id } = panelAddress(edit);
      const def = PANEL_SETTING_BY_ID.get(setting);
      if (!def || !panelDevice(id)) continue;
      const key = setting + '|' + id;
      panelRefused.delete(key);
      const over = String(panelGridCellAsIs(edit)?.value ?? '');
      const problem = stagePanelEdit(id, def, edit.value);
      if (problem) panelRefused.set(key, { text: String(edit.value ?? ''), reason: problem, over }); else touched.add(id);
    }
    redrawPanelSettings();
    schedulePendingSends();
    if (ui.sendMode === 'Auto send') for (const id of touched) void sendPanelDrafts(id);
  }
  function mountPanelSliders() {
    for (const td of panelSection.querySelectorAll('td.cv-panel-level')) {
      const key = td.dataset.panelSetting + '|' + td.dataset.panelDevice;
      let slider = panelSliders.get(key);
      if (!slider) {
        const host = document.createElement('span');
        host.className = 'cv-panel-slider';
        slider = { host, value: 0, mounted: null };
        panelSliders.set(key, slider);
        // Hubble's sheet takes a press in a cell as the start of a selection and captures the pointer, and its
        // slider is not one of the editors it leaves alone. The slider then never sees the drag or the release,
        // so it never sends and keeps showing where it was pressed. A press on the track or thumb stays with the
        // slider; its cell is still selected, without taking the keyboard from the thumb.
        // A double press on the track is two settings, not a request to type: Hubble's sheet does not hear it.
        host.addEventListener('dblclick', event => { if (event.target !== host) event.stopPropagation(); });
        // The thumb has the keyboard for its arrows. Enter or F2 opens Hubble's editor on its cell, on the level it holds,
        // and a digit opens it typed over with that digit, as a digit typed on any cell of the sheet does.
        host.addEventListener('keydown', event => {
          if (event.target === host || event.metaKey || event.ctrlKey || event.altKey || !(event.key === 'Enter' || event.key === 'F2' || /^[0-9]$/.test(event.key))) return;
          const td = host.closest('td[data-hubble-row]');
          if (!td || !panelControls) return;
          event.preventDefault();
          event.stopPropagation();
          panelControls.editCell({ rowId: td.dataset.hubbleRow, columnId: td.dataset.hubbleColumn }, /^[0-9]$/.test(event.key) ? { text: event.key } : undefined);
        });
        host.addEventListener('pointerdown', event => {
          // The slider is all the host holds, so a press on anything inside the host is on the slider.
          if (event.target === host) return;
          event.stopPropagation();
          const td = host.closest('td[data-hubble-row]');
          if (event.button === 0 && td && panelControls) panelControls.select({ rowId: td.dataset.hubbleRow, columnId: td.dataset.hubbleColumn }, undefined, { focus: false });
        });
        const def = PANEL_SETTING_BY_ID.get(td.dataset.panelSetting), id = td.dataset.panelDevice;
        void hubbleSlider({ root: host, label: def.label + ' for ' + (panelDevice(id)?.name ?? ''), layout: 'cell',
          getState: () => ({ value: slider.value, min: 0, max: 100, step: 1, disabled: panelDevice(id)?.online === false }),
          onValueChange: value => { slider.value = value; },
          onValueCommit: value => { slider.value = value; const address = panelView.layout === 'columns' ? { rowId: def.id, columnId: id } : { rowId: id, columnId: def.id }; panelControls?.history?.record?.([{ ...address, value: String(value) }]); applyPanelEdits([{ ...address, value: String(value) }]); },
        }).then(mounted => { slider.mounted = mounted; });
      }
      const cell = panelValue(PANEL_SETTING_BY_ID.get(td.dataset.panelSetting), td.dataset.panelDevice);
      slider.value = typeof cell?.value === 'number' ? cell.value : Number(cell?.value ?? 0);
      td.classList.add('cv-panel-has-slider');
      td.prepend(slider.host);
      slider.mounted?.refresh?.();
    }
  }
  function redrawPanelSettings() {
    // The tab counts the RCPs whether or not it is open, as it did before it was Hubble's tab.
    if (panelTabButton) setTabCount(panelTabButton, panelRcps().length);
    if (!panelSection || panelSection.hidden) return;
    // A cell being typed in, or a list open on one, keeps its cell where it is: the sheet is drawn again once it closes.
    if (panelControls?.editing()) { panelRedrawQueued = true; return; }
    panelRedrawQueued = false;
    if (moduleBridge?.preview && panelRcps().some(d => !panelLive[d.id])) panelLive = panelPreviewSample();
    const table = panelSection.querySelector('table.cv-panel-grid'), rcps = panelRcps();
    // Only the sheet with RCPs in columns is drawn as lanes; Hubble reads the mark from the sheet when it paints.
    panelSection.querySelector('.cv-panel-host').toggleAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, panelLaned());
    // The panel's own look for lanes reads this class, not a :has() on the panel (guide-layout.css).
    panelSection.querySelector('.cv-panel-sheet').classList.toggle('cv-panel-laned', panelLaned());
    const markup = panelTableMarkup();
    if (table.dataset.markup !== markup) {
      // A slider just set is moved into its redrawn cell, which would drop the keyboard: it keeps it, for the arrows and typing.
      const focused = [...panelSliders.values()].find(slider => slider.host.contains(document.activeElement));
      table.innerHTML = markup;
      table.dataset.markup = markup;
      table.style.width = panelView.layout === 'columns' ? (PANEL_LABEL_WIDTH + (PANEL_LEVEL_WIDTH + (panelLaned() ? PANEL_LANE_GAP : 0)) * rcps.length) + 'px' : '';
      mountPanelSliders();
      if (focused?.host.isConnected) focused.host.querySelector('[role="slider"]')?.focus({ preventScroll: true });
      // The frozen names and the lanes' headers are new: the zoom holds them again.
      panelViewport?.refresh();
    }
    panelSection.querySelector('[data-role="panel-empty"]').hidden = rcps.length > 0;
    panelSection.querySelector('.cv-panel-sheet').hidden = !rcps.length;
    syncPanelCopyButton();
    paintPresetButton();
    placePanelLanes(table);
    panelControls?.refresh();
  }
  // ── Copying one RCP's settings to the others ──
  /** The RCP the selection is on, and which of its settings, read from the cells Hubble marks selected. Null when it spans RCPs. */
  function panelSelectionSource() {
    const cells = [...(panelSection?.querySelectorAll('td[data-hubble-spreadsheet-selected="true"], td[data-hubble-spreadsheet-active="true"]') ?? [])].filter(td => td.dataset.panelDevice);
    const ids = new Set(cells.map(td => td.dataset.panelDevice));
    if (ids.size !== 1) return null;
    return { id: [...ids][0], settings: [...new Set(cells.map(td => td.dataset.panelSetting).filter(id => PANEL_SETTING_BY_ID.has(id)))] };
  }
  function syncPanelCopyButton() {
    const button = panelSection?.querySelector('[data-action="panel-copy"]');
    if (!button) return;
    const why = panelRcps().length < 2 ? 'Copying needs a second RCP' : !panelCopySource ? 'Select settings on one RCP to copy' : !panelTopicsOf(panelCopySource.id) ? 'This RCP hasn’t reported its settings yet' : '';
    if (button.disabled !== !!why) button.disabled = !!why;
    setTip(button, why);
  }
  function openPanelCopy(source = panelSelectionSource() ?? panelCopySource) {
    if (!source || !panelTopicsOf(source.id)) return;
    const from = panelDevice(source.id), topics = panelTopicsOf(source.id);
    const sectionsOf = new Set(source.settings.map(id => PANEL_SETTING_BY_ID.get(id)?.section));
    const wanted = { sections: new Set(source.settings.length ? PANEL_SECTIONS.filter(section => sectionsOf.has(section)) : PANEL_SECTIONS.slice(0, 3)), targets: new Set(panelRcps().filter(d => d.id !== source.id && panelTopicsOf(d.id)).map(d => d.id)) };
    const settingsToCopy = () => PANEL_SETTINGS.filter(def => wanted.sections.has(def.section) && (!source.settings.length || source.settings.includes(def.id))).map(def => def.id);
    // Hubble's dialog (mountDialog) draws the title, Cancel and Copy settings, holds the keyboard inside and gives focus
    // back; the page fills its body with what is copied where. It is a review the operator reads before pressing, each
    // change on its line (a setting's name, then what it was and what it becomes), so it is Hubble's wide dialog: at 380px
    // 14 of the simulated RCPs' 18 change lines wrapped.
    const body = document.createElement('div');
    body.className = 'cv-copy-dialog';
    let dialog = null, counted = 0;
    const tick = (kind, value, on, label, small, disabled = false) => '<label class="cv-tick"><input type="checkbox" data-hubble-check data-hubble-key="copy-' + kind + ':' + esc(value) + '" data-copy-' + kind + '="' + esc(value) + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' + esc(label) + (small ? ' <small>' + esc(small) + '</small>' : '') + '</label>';
    const line = (id, change, refused) => {
      const def = PANEL_SETTING_BY_ID.get(id);
      return '<div class="cv-copy-line' + (refused ? ' cv-copy-refused' : '') + '"><span class="cv-copy-name">' + esc(def.label) + '</span><span class="cv-copy-diff"><span class="cv-copy-before">' + esc(change.to.label || (change.to.reported ? '—' : 'Not reported')) + '</span> → <span class="cv-copy-after">' + esc(change.from.label) + '</span>' + (refused ? ' <span class="cv-copy-why">' + esc(change.error) + '</span>' : '') + '</span></div>';
    };
    const draw = () => {
      const ids = settingsToCopy();
      const plans = [...wanted.targets].map(id => ({ d: panelDevice(id), plan: panelCopyPlan(topics, panelTopicsOf(id), ids) }));
      const changes = plans.reduce((sum, item) => sum + item.plan.changes.length, 0), refused = plans.reduce((sum, item) => sum + item.plan.refused.length, 0);
      counted = changes;
      body.innerHTML = '<p data-hubble-dialog-text>' + esc(from.name) + ' runs ' + esc(topics.version ?? 'firmware that isn’t known') + '. Buttons are matched by what they do on each RCP’s firmware. ' + (ui.sendMode === 'Auto send' ? 'Auto send is on, so they go to the panels at once.' : 'Copied settings wait under Not sent until you press Send.') + '</p>' +
        '<div class="cv-copy-fields"><span>Copy</span><div class="cv-ticks">' + PANEL_SECTIONS.map(section => tick('section', section, wanted.sections.has(section), section.split(' › ')[1], String(PANEL_SETTINGS.filter(def => def.section === section && (!source.settings.length || source.settings.includes(def.id))).length))).join('') + '</div>' +
        '<span>To</span><div class="cv-ticks">' + panelRcps().filter(d => d.id !== source.id).map(d => tick('target', d.id, wanted.targets.has(d.id), d.name, (panelLive[d.id]?.version ?? 'not reported') + (d.online === false ? ' · Offline' : ''), !panelTopicsOf(d.id))).join('') + '</div></div>' +
        '<div class="cv-copy-list">' + plans.map(({ d, plan }) => '<div class="cv-copy-target"><div class="cv-copy-head"><strong>' + esc(d.name) + '</strong> <span>' + esc(panelLive[d.id]?.version ?? '') + '</span><span class="cv-copy-sum"><b>' + plan.changes.length + (plan.changes.length === 1 ? ' change' : ' changes') + '</b> · ' + plan.refused.length + ' can’t be copied · ' + plan.same + ' already match</span></div>' +
          (d.online === false ? '<div class="cv-copy-note">Offline: its changes wait under Not sent until it is back</div>' : '') +
          plan.changes.map(change => line(change.id, change, false)).join('') + plan.refused.map(change => line(change.id, change, true)).join('') + '</div>').join('') + '</div>' +
        '<p class="cv-note">' + changes + (changes === 1 ? ' change' : ' changes') + ' to ' + wanted.targets.size + (wanted.targets.size === 1 ? ' RCP' : ' RCPs') + (refused ? ' · ' + refused + ' can’t be copied' : '') + '</p>';
      dialog?.update();
    };
    const copy = () => {
      const ids = settingsToCopy(), touched = [];
      for (const id of wanted.targets) {
        const plan = panelCopyPlan(topics, panelTopicsOf(id), ids);
        for (const change of plan.changes) stagePanelEdit(id, PANEL_SETTING_BY_ID.get(change.id), change.from.value);
        if (plan.changes.length) touched.push(id);
      }
      redrawPanelSettings();
      schedulePendingSends();
      if (ui.sendMode === 'Auto send') for (const id of touched) void sendPanelDrafts(id);
    };
    body.addEventListener('change', event => {
      const box = event.target;
      const set = box.dataset.copySection ? wanted.sections : box.dataset.copyTarget ? wanted.targets : null, value = box.dataset.copySection ?? box.dataset.copyTarget;
      if (!set) return;
      if (box.checked) set.add(value); else set.delete(value);
      draw();
    });
    draw();
    dialog = mountDialog({
      title: 'Copy ' + from.name + '’s settings to other RCPs', body, size: 'wide',
      actions: () => [{ id: 'copy', label: 'Copy settings', kind: 'main', disabledReason: counted ? undefined : 'Nothing to copy: tick a section and an RCP that differs', onPress: copy }],
      onError: error => console.error(error),
    });
  }
  // ── Sending and confirming ──
  async function sendPanelDrafts(id) {
    const drafts = panelDrafts.get(id);
    const items = drafts ? [...drafts].filter(([, draft]) => draft.state === 'staged' || draft.state === 'failed') : [];
    if (!items.length) return;
    if (!moduleBridge || moduleBridge.preview) { toast('Sample data does not send commands to equipment'); return; }
    for (const [, draft] of items) { draft.state = 'sending'; draft.error = ''; }
    redrawPanelSettings(); schedulePendingSends();
    try {
      const result = await moduleBridge.panelSettingsSend(id, items.map(([setting, draft]) => ({ id: setting, value: draft.value })));
      const refused = new Map((result?.refused ?? []).map(item => [item.id, item.error]));
      for (const [setting, draft] of items) {
        if (refused.has(setting)) { draft.state = 'failed'; draft.error = refused.get(setting); }
        else { draft.state = 'sent'; draft.sentAt = Date.now(); }
      }
    } catch (error) {
      for (const [, draft] of items) { draft.state = 'failed'; draft.error = error?.message || 'The RCP didn’t take it'; }
      failureToast((panelDevice(id)?.name ?? 'The RCP') + ': ' + (error?.message || 'the settings could not be sent'));
    }
    settlePanelDrafts();
    redrawPanelSettings(); schedulePendingSends();
    setTimeout(() => { if (settlePanelDrafts()) { redrawPanelSettings(); schedulePendingSends(); } }, 6500);
  }
  /** A change the panel now reports is done; one it hasn't reported six seconds after it was sent says so. True when anything changed. */
  function settlePanelDrafts() {
    let changed = false;
    for (const [id, drafts] of panelDrafts) {
      const topics = panelTopicsOf(id);
      for (const [setting, draft] of drafts) {
        const def = PANEL_SETTING_BY_ID.get(setting), read = topics && def ? panelReadSetting(def, topics) : null;
        if (read && read.value !== null && String(read.value) === String(draft.value) && draft.state !== 'staged') { drafts.delete(setting); changed = true; }
        else if (draft.state === 'sent' && Date.now() - draft.sentAt > 6000) { draft.state = 'failed'; draft.error = 'The panel didn’t report the new value'; changed = true; }
      }
      if (!drafts.size) panelDrafts.delete(id);
    }
    return changed;
  }
  function cancelPanelDrafts(id, setting) {
    const drafts = panelDrafts.get(id);
    if (!drafts) return;
    for (const [key, draft] of [...drafts]) if ((!setting || key === setting) && draft.state !== 'sending') drafts.delete(key);
    if (!drafts.size) panelDrafts.delete(id);
    redrawPanelSettings(); schedulePendingSends();
  }
  extraPendingKinds.push({
    groups: () => panelRcps().map(d => ({ id: d.id, items: [...(panelDrafts.get(d.id) ?? [])].filter(([, draft]) => draft.state !== 'sent') })).filter(group => group.items.length),
    count: group => group.items.length,
    blocked: group => panelDevice(group.id)?.online === false || panelLive[group.id]?.reachable === false || group.items.every(([, draft]) => draft.state === 'sending'),
    busy: group => group.items.some(([, draft]) => draft.state === 'sending'),
    markup(group) {
      const d = panelDevice(group.id), name = esc(d?.name ?? group.id), topics = panelTopicsOf(group.id);
      const offline = (panelDevice(group.id)?.online === false || panelLive[group.id]?.reachable === false) && !this.busy(group);
      return '<div class="hc-pending-camera" data-pending-panel="' + esc(group.id) + '"><div><strong>' + name + '</strong><small>Panel settings</small></div>' +
        '<button data-hubble-button="quiet" data-hubble-key="button:' + esc(group.id) + '" type="button" data-pending-panel-send="' + esc(group.id) + '" aria-label="Send panel settings to ' + name + '"' + (this.blocked(group) ? ' disabled' : '') + '>Send</button>' +
        '<button data-hubble-button="quiet" data-hubble-key="button:' + esc(group.id) + '" type="button" data-pending-panel-cancel="' + esc(group.id) + '" aria-label="Cancel panel settings for ' + name + '"' + (this.busy(group) ? ' disabled' : '') + '>Cancel</button></div>' +
        group.items.map(([setting, draft], index) => {
          const def = PANEL_SETTING_BY_ID.get(setting), read = topics ? panelReadSetting(def, topics) : null;
          const state = draft.state === 'sending' ? ['Sending…', 'active'] : draft.state === 'failed' ? [draft.error, 'failed'] : index === 0 && offline ? ['Won’t send while ' + (d?.name ?? 'it') + ' is offline', 'offline'] : panelUnreportedNote(def, topics) ? [panelUnreportedNote(def, topics), 'offline'] : null;
          return '<div class="hc-pending-item" data-pending-panel-line="' + esc(setting) + '"><div class="hc-pending-setting">' + esc(def.label) + '</div><div class="hc-pending-change">' + esc((read?.label || (read && !read.reported ? 'Not reported' : '—')) + ' → ' + panelLabelFor(def, topics, draft.value)) + '</div>' +
            (state ? '<div class="hc-pending-status" data-kind="' + state[1] + '">' + esc(state[0]) + '</div>' : '') +
            '<button data-hubble-button="quiet" data-hubble-key="button:' + esc(setting) + '" type="button" data-pending-panel-item="' + esc(setting) + '" data-pending-panel-device="' + esc(group.id) + '" aria-label="Cancel ' + esc(def.label) + ' for ' + name + '"' + (draft.state === 'sending' ? ' disabled' : '') + '>Cancel</button></div>';
        }).join('');
    },
    async sendAll() { for (const group of this.groups()) if (!this.blocked(group)) await sendPanelDrafts(group.id); },
    cancelAll() { for (const id of [...panelDrafts.keys()]) cancelPanelDrafts(id); },
    clear() { panelDrafts.clear(); redrawPanelSettings(); },
    click(button) {
      const data = button.dataset;
      if (data.pendingPanelSend) { void sendPanelDrafts(data.pendingPanelSend); return true; }
      if (data.pendingPanelCancel) { cancelPanelDrafts(data.pendingPanelCancel); return true; }
      if (data.pendingPanelItem) { cancelPanelDrafts(data.pendingPanelDevice, data.pendingPanelItem); return true; }
      return false;
    },
  });
  // ── The tab ──
  async function mountPanelGrid() {
    const host = panelSection.querySelector('.cv-panel-host');
    panelGridDrawn = true;
    host.dataset.cvStates = 'hubble';
    redrawPanelSettings();
    const options = {
      root: host, viewport: host, extendedEditing: true, cellStates: true, cellEditor: true,
      getRows: panelGridRows,
      getColumns: panelGridColumns,
      getCell: panelGridCell,
      // Hubble marks the selected cells when it paints, after this is called, so they are read once it has.
      onSelection() { requestAnimationFrame(() => setTimeout(() => { panelCopySource = panelSelectionSource(); syncPanelCopyButton(); }, 0)); },
      onEdit(batch) { applyPanelEdits(batch.edits); },
      onEditEnd() { if (panelRedrawQueued) queueMicrotask(redrawPanelSettings); },
      onError: error => sheetProblem(error, sheetHitProblem('Panel settings')),
    };
    // The sheet zooms in its one scroller, as the other sheets do (ui-sheet-zoom.js): Hubble's control first in the tab's
    // view tools, a pinch or Control-scroll over it, and the zoom Hubble keeps for it. The settings' names stay put. The
    // control comes before Layout, as it comes before Rows and Columns on the camera sheets: the toolbar's arrow keys go
    // round inside a segmented control and never past it, so nothing after Layout could be reached from the keyboard.
    // The zoom is asked for as the sheet is drawn, before its controls load, as on Devices: the SDK hides a sheet kept at
    // another zoom until Hubble has laid it out at it, so a tab opened while the controls load never shows it at 100%.
    const table = host.querySelector('table.cv-panel-grid');
    const viewportReady = mountSpreadsheetViewport({
      root: table, viewport: host, sheet: sheetZoomName('panel-settings'), zoomControl: panelSection.querySelector('[data-sheet-zoom="panel-settings"]') ?? undefined,
      getFrozen: () => frozenCellsOf(table),
      onZoom() { panelControls?.refresh(); },
    }).catch(error => { sheetProblem(error, sheetNotSetUp('Panel settings')); return null; });
    try {
      panelControls = await mountSpreadsheetControls({ ...options, history: true });
      followSheetTextSize(panelControls, host);
    } catch (error) { sheetProblem(error, sheetNotSetUp('Panel settings')); }
    panelControls?.refresh();
    panelViewport = await viewportReady;
  }
  function initializePanelSettingsTab() {
    const nav = root.querySelector('.hc-tabs'), main = root.querySelector('.hc-main');
    if (!nav || !main || panelSection) return;
    panelTabButton = pageTab('panel', 'Panel settings', 'hc-panel-settings');
    const after = nav.querySelector('[data-tab="assignment"]');
    if (after) after.after(panelTabButton); else nav.append(panelTabButton);
    panelSection = document.createElement('section');
    panelSection.id = 'hc-panel-settings'; panelSection.className = 'hc-panel cv-tab'; panelSection.setAttribute('role', 'tabpanel'); panelSection.setAttribute('aria-labelledby', 'hc-tab-panel'); panelSection.hidden = true;
    panelSection.innerHTML = '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Panel settings tools">' +
      '<div data-hubble-group data-strip="start"><button type="button" data-hubble-button="quiet" data-hubble-key="panel-copy" data-action="panel-copy" disabled>' + icon('copy') + 'Copy to other RCPs</button><button type="button" data-hubble-button="quiet" data-hubble-key="panel-presets" data-hubble-count="0" data-action="panel-presets">' + icon('bookmark') + 'Presets</button></div>' +
      '<div data-hubble-group data-strip="commands">' + pendingSendsToggle('panel') + '</div><span data-hubble-spacer></span>' +
      sheetSizeGroup('panel-settings', cameraSetupSheet) + '<div data-hubble-group data-strip="view"><span class="cv-control-slot" data-slot="panel-diffs"></span><span data-hubble-divider></span><span class="cv-control-slot" data-slot="panel-layout"></span></div></div>' +
      '<div class="cv-work cv-sheet-work" data-pending-host="panel"><div class="hc-controller cv-panel-sheet cv-sheet-fill"><div class="hc-sheet cv-sheet-fill"><div class="hc-scroll cv-panel-host" data-hubble-sheet data-hubble-sheet-scroll tabindex="0"><table class="hc-grid cv-grid cv-panel-grid" role="grid" data-hubble-sheet data-camera-device="__panel-settings__" data-cv-sheet aria-label="Panel settings"></table></div></div></div>' +
      '<div data-hubble-state="empty" data-role="panel-empty" hidden><h2 data-hubble-state-title>No RCPs yet</h2><p data-hubble-state-body>Each RCP on Devices shows here, with its panel settings as its panel reports them.</p></div></div>';
    main.insertBefore(panelSection, main.querySelector('.hc-global-foot'));
    icons();
    const setSelected = (el, value) => { if (el.getAttribute('aria-selected') !== value) el.setAttribute('aria-selected', value); };
    const show = on => {
      if (!on && panelSection.hidden) return;
      panelSection.hidden = !on; setSelected(panelTabButton, String(on));
      if (on) {
        nav.querySelectorAll('[data-tab]').forEach(el => { if (el !== panelTabButton) setSelected(el, 'false'); });
        root.querySelectorAll('.hc-panel').forEach(el => { if (el !== panelSection && !el.hidden) el.hidden = true; });
        tab = 'panel';
        redrawPanelSettings();
        schedulePendingSends();
      }
    };
    panelTabButton.addEventListener('click', () => show(true));
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== panelTabButton) show(false); });
    new MutationObserver(() => { if (!panelSection.hidden && nav.querySelector('[data-tab]:not([data-tab="panel"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    panelSection.addEventListener('click', event => {
      if (event.target.closest('[data-action="panel-copy"]')) { openPanelCopy(); return; }
      if (event.target.closest('[data-action="panel-presets"]')) { openPanelPresets(); return; }
      const heading = event.target.closest('[data-panel-heading]');
      if (heading && panelControls) {
        // A heading selects that RCP's whole column (or row), ready to copy.
        const id = heading.dataset.panelHeading, rows = panelGridRows(), columns = panelGridColumns().map(column => column.id);
        if (panelView.layout === 'columns') panelControls.select({ rowId: rows[0], columnId: id }, { rowId: rows.at(-1), columnId: id });
        else panelControls.select({ rowId: id, columnId: columns[0] }, { rowId: id, columnId: columns.at(-1) });
        panelCopySource = { id, settings: [] }; syncPanelCopyButton();
      }
    });
    panelSection.addEventListener('contextmenu', event => {
      const heading = event.target.closest('[data-panel-heading]');
      if (!heading) return;
      event.preventDefault();
      const d = panelDevice(heading.dataset.panelHeading);
      if (!d) return;
      void createSpreadsheetContextMenu({ root: panelSection.querySelector('.cv-panel-host') }).then(menu => menu.open({ x: event.clientX, y: event.clientY, label: d.name + (panelLive[d.id]?.version ? ' · ' + panelLive[d.id].version : ''), items: [
        { id: 'copy', label: 'Copy to other RCPs', disabled: panelRcps().length < 2 || !panelTopicsOf(d.id), run: () => openPanelCopy({ id: d.id, settings: [] }) },
        { id: 'preset-save', label: 'Save as a preset…', disabled: !panelTopicsOf(d.id), run: () => openPanelPresets({ rcp: d.id }) },
        { id: 'preset-apply', label: 'Apply a preset…', disabled: !panelTopicsOf(d.id) || !presetList().length, run: () => openPanelPresets({ rcp: d.id, only: true }) },
        { id: 'page', label: 'Open ' + d.name + '’s web page', run: () => void openDevicePage(d.base || d.address) },
      ] })).catch(() => openPanelCopy({ id: d.id, settings: [] }));
    });
    void switchControl(panelSection.querySelector('[data-slot="panel-diffs"]'), 'Only differences', () => ({ checked: panelView.onlyDiffs }), checked => { panelView.onlyDiffs = checked; redrawPanelSettings(); });
    void segmentedControl(panelSection.querySelector('[data-slot="panel-layout"]'), 'Layout', () => ({ value: panelView.layout, options: [{ value: 'columns', label: 'RCPs in columns' }, { value: 'rows', label: 'RCPs in rows' }] }), value => { panelView.layout = value; redrawPanelSettings(); });
    void mountPanelGrid().then(redrawPanelSettings);
  }
  // The worker's state carries each RCP's settings; a change it reports may confirm a change sent.
  const applyLiveStateBeforePanel = applyLiveState;
  applyLiveState = function(values) {
    const result = applyLiveStateBeforePanel(values);
    const panels = values?.cameraControl?.panelSettings;
    if (panels && !moduleBridge?.preview) { panelLive = panels; settlePanelDrafts(); redrawPanelSettings(); schedulePendingSends(); }
    setText(root.querySelector('[data-role="panel-tab-count"]'), String(panelRcps().length));
    return result;
  };
  // Each RCP's Status row follows the page's own connection marks as the worker reports them.
  let panelConnections = '';
  const syncConnectionsBeforePanel = syncConnections;
  syncConnections = function(...args) {
    const result = syncConnectionsBeforePanel(...args);
    const now = panelRcps().map(d => d.id + ':' + d.online).join(' ');
    if (now !== panelConnections) { panelConnections = now; redrawPanelSettings(); }
    return result;
  };
  const initializeFirmwareBeforePanel = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforePanel(); initializePanelSettingsTab(); };
