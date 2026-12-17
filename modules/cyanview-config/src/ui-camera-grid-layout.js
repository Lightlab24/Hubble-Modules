  const cameraLayouts = new Map();
  // The All Cameras tab is one more sheet with its own layout, sort and tabs, but no controller of its own.
  const allCamerasSheet = '__all-cameras__';
  const cameraSetupSheet = '__camera-setup__';
  // What the operator calls a camera sheet, for a message about it.
  const cameraSheetName = id => id === cameraSetupSheet ? 'Configuration' : id === allCamerasSheet ? 'REMI Matrix' : (device(id)?.name ?? 'camera');
  function virtualSheet(name) { return name === 'assignment' ? allCamerasSheet : name === 'setup' ? cameraSetupSheet : null; }
  // The sheet a change is made on, for its undo, its sort and what it clears. Configuration shows the Cameras sheet, and
  // under Devices › By controller each controller's own sheet too (ui-configuration.js): a change belongs to the one
  // last pressed, typed or focused in, if that is the camera's own controller's sheet.
  let cameraEditSheet = null;
  for (const type of ['pointerdown', 'focusin', 'keydown']) root.addEventListener(type, event => { const at = event.target?.closest?.('[data-controller]'); if (at) cameraEditSheet = at.dataset.controller; }, true);
  function editedSheet(own) {
    const current = virtualSheet(tab);
    if (current !== cameraSetupSheet || !remiByController) return current ?? own;
    return cameraEditSheet && cameraEditSheet === own ? cameraEditSheet : current;
  }
  const canBeMaster = d => d?.kind === 'RCP' || d?.kind === 'Gateway';
  const remiControllers = () => orderedDevices().filter(canBeMaster);
  const routeReceivers = remiControllers;
  // Source type sits beside Source on Camera Configuration: RIO or RCP gives the camera one of its own, numbered after it,
  // and Master RCP puts it on the project's master (ui-blank-devices.js).
  const isAssignmentField = field => field === 'source' || field === 'lan' || field === 'sourceType' || field === 'remiMaster' || String(field).startsWith('remi:');
  const assignmentLabel = field => field === 'source' ? 'Controller' : field === 'sourceType' ? 'Type' : field === 'lan' ? 'LAN IP' : field === 'remiMaster' ? 'Master' : 'REMI to ' + controllerName(field.slice(5));
  // The matrix shows where each camera goes, Camera Configuration its settings and Source, and a
  // controller's own sheet its settings and master.
  // Configuration's camera sheet shows every lane, REMI among them, in the order its lanes were dragged into. Camera
  // Control Enabled is not on it (asked Dec 11, 2026): the setting is kept, unseen.
  const offConfiguration = new Set(['controlEnabled']);
  const sheetSections = id => id === cameraSetupSheet ? setupSheetSections() : cameraSheetSections().filter(section => id === allCamerasSheet ? ['source', 'remi', 'route'].includes(section.id) : !['source', 'route'].includes(section.id))
    .map(section => ({ ...section, fields: section.fields.filter(field => field.id !== 'sourceType') }));
  // ── Configuration's lanes ──
  // A lane is a group of columns under one header: Camera, Controller, REMI, Control, Lens, Iris, Zoom, Focus and Sync.
  // Camera holds the frozen number and name, so it stays first. The others can be dragged by their headers, and the
  // order is saved with the sheet's layout (laneOrder), which the project keeps.
  const setupLaneLabels = { camera: 'Camera', controller: 'Controller', remi: 'REMI', control: 'Control', lens: 'Lens', iris: 'Iris', zoom: 'Zoom', focus: 'Focus', sync: 'Status' };
  const movableSetupLanes = ['controller', 'remi', 'sync', 'control', 'lens', 'iris', 'zoom', 'focus'];
  const setupLaneFields = { camera: ['number', 'name', 'remove', 'model', 'ip', 'port', 'login', 'password'], controller: ['sourceType', 'source', 'lan'], control: ['cameraEnabled', 'priority', 'recording', 'cameraStatus'], lens: ['lens', 'connection'], sync: ['control', 'sync'] };
  // Each lane stands apart, with a gap before it, and folds as Iris, Zoom and Focus do, as the owner's mockup draws the
  // sheet (Dec 12, 2026: "it was more about the lanes"). Folded, Camera keeps its model and address (the number and name
  // always stay: they are frozen), REMI its Master RCP, Control its Control and Enabled, and Lens its model; the + says
  // how many more it holds. Controller and Sync keep every column, so their box is grayed. A lane opens unfolded, so a
  // sheet shows every column it showed before lanes folded (the REMI circles above all); the mockup draws them folded,
  // one press each. The fold and what stays are saved with the sheet's layout (groups), as an axis's are.
  // Controller folds too since Dec 14, 2026, so the Columns list can say what it keeps ("in the entire module i need to
  // be able to set when collapsed"); until something is unticked there it keeps both, and its box stays grayed.
  const foldingSetupLanes = ['camera', 'controller', 'remi', 'control', 'lens'];
  const setupLaneKept = { camera: ['model', 'ip'], controller: ['sourceType', 'source', 'lan'], remi: ['remiMaster'], control: [], lens: [] };
  // What planning needs is open and the rest is folded, so a show fits without scrolling sideways (Dec 15, 2026).
  const setupLaneOpens = new Set(['controller', 'remi']);
  const setupLaneFixed = new Set(['number', 'name', 'remove']);
  const setupLaneOwns = (lane, field) => lane === 'remi' ? field === 'remiMaster' || String(field).startsWith('remi:') : setupLaneFields[lane].includes(field) && !setupLaneFixed.has(field);
  const cleanLaneOrder = saved => [...new Set([...(Array.isArray(saved) ? saved.filter(lane => movableSetupLanes.includes(lane)) : []), ...movableSetupLanes])];
  const setupLaneOrder = () => cleanLaneOrder(cameraLayout(cameraSetupSheet).laneOrder);
  function setupLaneOf(column) {
    if (column.id === 'row') return 'gutter';
    if (column.group) return column.group;
    if (column.id === 'addRcp' || column.id === 'remiMaster' || String(column.id).startsWith('remi:')) return 'remi';
    return Object.keys(setupLaneFields).find(lane => setupLaneFields[lane].includes(column.id)) ?? 'camera';
  }
  /**
   * The one blank column of a lane that shows none of its own, under its header. A minimized lane is never wider than
   * the lane open (module-spreadsheet-empty-lane-open-width-v1): `open` is the columns its + would show, and the
   * column is Hubble's measure of the header held to their width (sizeLanePlaceholders, once the header is drawn).
   * Until Hubble has answered, and on a Hubble that has no measure, it is the page's own width, held the same way.
   * A lane that opens to nothing, every column unticked in Show, has no width to be held to.
   */
  const lanePlaceholderWidths = new Map();
  let setupLaneColumnsOpen = [];
  function lanePlaceholder(id, lane, label, open, inGroup) {
    const ownWidth = Math.max(130, label.length * 12 + 50), openWidth = open.reduce((width, column) => width + cameraColumnWidth(id, column), 0);
    const width = lanePlaceholderWidths.get(id + '/' + lane + '/' + openWidth) ?? (openWidth ? Math.min(ownWidth, openWidth) : ownWidth);
    return { id: lane + 'Placeholder', ...(inGroup ? { group: lane } : { lane }), placeholder: true, label: '', width, ownWidth, openWidth };
  }
  // The columns the core drew, as lanes in their saved order, with the REMI lane's circles put in.
  function arrangeSetupColumns(columns) {
    const receiverWidth = (name, opener) => Math.max(78, Math.min(150, name.length * 8 + 24)) + (opener ? 22 : 0);
    const remi = [{ id: 'remiMaster', label: 'Master', width: 78 },
      ...remiColumnReceivers().map(row => ({ id: 'remi:' + row.id, label: row.name, width: receiverWidth(row.name, false) + (row.here ? 13 : 0) }))];
    // + RCP takes what the lane's header needs beyond the circles: its name and Auto while it is open,
    // its name and how many columns are put away while it is folded. The header's words don't grow with the sheet's text.
    if (cameraSheetView(cameraSetupSheet) !== 'columns') {
      const open = setupLaneExpanded(cameraSetupSheet, 'remi'), kept = setupLaneKeptIds(cameraSetupSheet, 'remi'), scale = widthAtText(1000, cameraLayouts.get(cameraSetupSheet)?.textSize ?? 13) / 1000;
      const circles = remi.filter(column => open ? cameraFieldVisible(cameraSetupSheet, column.id, true) : kept.includes(column.id)).reduce((width, column) => width + cameraColumnWidth(cameraSetupSheet, column), 0);
      remi.push({ id: 'addRcp', label: '', width: Math.max(74, Math.ceil(((open ? 204 : 196) - circles) / scale)), tool: true });
    }
    const all = [...columns.filter(column => !offConfiguration.has(column.id)), ...remi].map(column => ({ ...column, lane: setupLaneOf(column) }));
    setupLaneColumnsOpen = all;
    // A folding lane's columns in the order its header's menu put them in, the frozen number and name first.
    const ordered = lane => {
      const mine = all.filter(column => column.lane === lane), order = foldingSetupLanes.includes(lane) ? cameraLayout(cameraSetupSheet).groups[lane]?.order ?? [] : [];
      const rank = column => setupLaneFixed.has(column.id) ? -1 : order.includes(column.id) ? order.indexOf(column.id) : order.length;
      return order.length ? mine.map((column, index) => [column, index]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([column]) => column) : mine;
    };
    // A folded lane shows only what it keeps.
    const shown = column => !foldingSetupLanes.includes(column.lane) || setupLaneExpanded(cameraSetupSheet, column.lane) || !setupLaneOwns(column.lane, column.id) || setupLaneKeptIds(cameraSetupSheet, column.lane).includes(column.id);
    return ['gutter', 'camera', ...setupLaneOrder()].flatMap(ordered).filter(shown);
  }
  /**
   * After Show has had its say: a folding lane left with nothing to show keeps a blank column, so its header stays to
   * open it, and a gap of bare sheet stands before every lane after the first (module-spreadsheet-lanes-v1). The row
   * number's gutter is part of the Camera lane.
   */
  function finishSetupColumns(columns) {
    const hidden = cameraLayout(cameraSetupSheet).hiddenGroups, out = [];
    for (const lane of ['gutter', 'camera', ...setupLaneOrder()]) {
      let mine = columns.filter(column => column.lane === lane);
      if (!mine.length && foldingSetupLanes.includes(lane) && !hidden.includes(lane)) mine = [lanePlaceholder(cameraSetupSheet, lane, setupLaneLabels[lane], setupLaneColumnsOpen.filter(column => column.lane === lane && cameraColumnVisible(cameraSetupSheet, column.id)), false)];
      if (!mine.length) continue;
      // 12px is HUBBLE_LANE_GAP (DESIGN.md, Spacing), in pixels: the table's width is the sum of its columns' (ui-camera-workbook.js).
      if (out.length && out.at(-1).lane !== 'gutter') out.push({ id: 'gap:' + lane, lane: 'gap', gap: true, label: '', width: 12 });
      out.push(...mine);
    }
    return out;
  }
  const setupLaneExpanded = (id, lane) => axisGroups(id)[lane] ?? setupLaneOpens.has(lane);
  const setupLaneKeptIds = (id, lane) => cameraLayout(id).groups[lane]?.collapsed ?? setupLaneKept[lane];
  /** A Configuration lane as the group Hubble draws its header from: Iris, Zoom and Focus as on every sheet. */
  function setupLaneGroup(id, lane) {
    if (cameraAxes.includes(lane)) return { ...cameraAxisGroup(id, lane), separate: true };
    const section = setupSheetSections().find(item => item.id === (lane === 'controller' ? 'source' : lane));
    const order = cameraLayout(id).groups[lane]?.order ?? [];
    const rank = field => order.includes(field.id) ? order.indexOf(field.id) : order.length;
    // The columns its fold can hide or keep: the ones Show leaves on the sheet, not the frozen number and name.
    const columns = (section?.fields ?? []).filter(field => !setupLaneFixed.has(field.id) && !offConfiguration.has(field.id) && cameraFieldVisible(id, field.id, true))
      .map((field, index) => [field, index]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([field]) => ({ id: field.id, label: field.label }));
    const folds = foldingSetupLanes.includes(lane);
    return {
      id: lane, label: setupLaneLabels[lane], columns, expanded: folds ? setupLaneExpanded(id, lane) : true,
      collapsedColumnIds: folds ? setupLaneKeptIds(id, lane).filter(field => columns.some(column => column.id === field)) : columns.map(column => column.id),
      ...(lane === 'camera' ? {} : { separate: true }),
      // Whether a new camera goes on the Master by itself is the REMI lane's own switch.
      ...(lane === 'remi' && setupLaneExpanded(id, lane) ? { toggle: { checked: show.master.autoAdd, label: 'Add new cameras to the Master automatically', text: 'Auto' } } : {}),
    };
  }
  /** A fold or a choice of what stays, from a Configuration lane's header. */
  function changeSetupLaneGroup(id, lane, next) {
    const listed = new Set(next.columns.map(column => column.id)), saved = cameraLayout(id).groups[lane];
    axisGroups(id)[lane] = next.expanded;
    cameraLayout(id).groups[lane] = {
      order: [...listed, ...(saved?.order ?? []).filter(field => !listed.has(field))],
      // A kept column Show hides is not listed, and stays kept.
      collapsed: [...setupLaneKeptIds(id, lane).filter(field => !listed.has(field)), ...next.collapsedColumnIds],
    };
  }
  function setupSheetSections() {
    const sections = cameraSheetSections(), fieldsOf = ids => sections.flatMap(section => section.fields).filter(field => ids.includes(field.id)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const lanes = {
      camera: { id: 'camera', label: 'Camera', fields: fieldsOf(setupLaneFields.camera) },
      controller: { id: 'source', label: 'Controller', fields: fieldsOf(setupLaneFields.controller) },
      remi: { id: 'remi', label: 'REMI', fields: [...sections.find(section => section.id === 'remi').fields, ...sections.find(section => section.id === 'route').fields,] },
      control: { id: 'control', label: 'Control', fields: fieldsOf(setupLaneFields.control) },
      lens: sections.find(section => section.id === 'lens'),
      ...Object.fromEntries(cameraAxes.map(axis => [axis, sections.find(section => section.id === axis)])),
      sync: { id: 'sync', label: 'Sync', fields: fieldsOf(setupLaneFields.sync) },
    };
    return ['camera', ...setupLaneOrder()].map(lane => lanes[lane]);
  }
  /** The fields a lane shows on a drawn sheet, in order. */
  const setupLaneColumnIds = (table, lane) => [...table.querySelectorAll('col[data-hubble-column]')].map(col => col.dataset.hubbleColumn).filter(field => setupLaneOf({ id: field, group: cameraAxes.find(axis => axisLaneField(axis, field)) }) === lane);
  const axisLaneField = (axis, field) => field === axis + 'Summary' || axisDefinitions[axis].some(definition => definition.id === field);
  /** Moves a lane before another (null: to the end). Camera stays first. */
  function moveSetupLane(lane, before) {
    if (!movableSetupLanes.includes(lane) || lane === before) return;
    changeCameraPresentation(cameraSetupSheet, () => {
      const order = setupLaneOrder().filter(item => item !== lane), at = before && order.includes(before) ? order.indexOf(before) : order.length;
      order.splice(at, 0, lane);
      cameraLayout(cameraSetupSheet).laneOrder = order;
    });
  }
  const cameraFieldName = field => isAssignmentField(field) ? assignmentLabel(field) : cameraSortLabels[field] ?? 'Use ' + axisName(field.replace(/Summary$/, ''));
  const sheetOwner = id => id === allCamerasSheet || id === cameraSetupSheet || !!device(id);
  const sheetOwners = () => [...devices, { id: allCamerasSheet }, { id: cameraSetupSheet }];
  const cameraAxes = ['iris', 'zoom', 'focus'];
  // The Columns dropdown is Hubble's column sections (module-spreadsheet-column-sections-v1): each setting has its own
  // Show tick, and Iris, Zoom and Focus their When collapsed ticks.
  // A sheet with no layout yet, a controller found since the workspace opened, starts at the page's text size.
  function cameraLayout(id) {
    if (!cameraLayouts.has(id)) cameraLayouts.set(id, {
      version: 2, columns: {}, rows: {}, groups: {}, hiddenGroups: [], textSize: id === cameraSetupSheet ? 13 : pageTextSize(),
      // Configuration's layout always says its lanes' order, so one saved before lanes could move is told by having none.
      ...(id === cameraSetupSheet ? { laneOrder: [...movableSetupLanes] } : {}),
    });
    return cameraLayouts.get(id);
  }
  function cameraSheetSections() {
    return [
      { id: 'source', label: 'Controller', fields: [{ id: 'sourceType', label: 'Type' }, { id: 'source', label: 'Controller' }, { id: 'lan', label: 'LAN IP' }] },
      { id: 'route', label: 'REMI to', fields: remiColumnReceivers().map(d => ({ id: 'remi:' + d.id, label: d.name })) },
      { id: 'remi', label: 'REMI', fields: [{ id: 'remiMaster', label: 'Master' }] },
      { id: 'camera', label: 'Camera', fields: [
        { id: 'number', label: 'Camera number' }, { id: 'name', label: 'Name' },
        { id: 'model', label: 'Model' }, { id: 'ip', label: 'Camera IP' },
        { id: 'port', label: 'Port' }, { id: 'login', label: 'Username' }, { id: 'password', label: 'Password' },
        { id: 'control', label: 'Camera' }, { id: 'cameraEnabled', label: 'Camera Enabled' }, { id: 'priority', label: 'Priority (camera or post)' },
        { id: 'recording', label: 'Recording' }, { id: 'cameraStatus', label: 'Recording status' }, { id: 'sync', label: 'Sync' },
      ] },
      { id: 'lens', label: 'Lens', fields: [{ id: 'lens', label: 'Lens model' }, { id: 'connection', label: 'Lens connection' }] },
      ...cameraAxes.map(axis => ({ id: axis, axis, label: axisName(axis), fields: [
        { id: axis + 'Summary', label: 'Use ' + axisName(axis), width: 88, summary: true }, ...axisDefinitions[axis],
      ] })),
    ];
  }
  function cameraFieldVisible(id, field, ignoreGroup = false) {
    const section = (id === cameraSetupSheet ? setupSheetSections() : cameraSheetSections()).find(section => section.fields.some(column => column.id === field));
    // Show is the setting's own tick, so an unticked one never shows.
    return !hiddenCameraColumns(id).has(field) && (ignoreGroup || !cameraLayout(id).hiddenGroups.includes(section?.id));
  }
  function cameraAxisGroup(id, axis) {
    const fields = cameraSheetSections().find(section => section.id === axis).fields.map(field => ({ ...field, group: axis }));
    const saved = cameraLayout(id).groups[axis];
    const order = [...new Set([...(saved?.order ?? []), ...fields.map(field => field.id)])];
    return {
      id: axis, label: axisName(axis), columns: order.flatMap(id => fields.filter(field => field.id === id)),
      expanded: axisGroups(id)[axis], collapsedColumnIds: (saved?.collapsed ?? []).filter(id => fields.some(column => column.id === id)),
    };
  }
  function cameraAxisColumns(id, axis) {
    if (cameraLayout(id).hiddenGroups.includes(axis)) return [];
    const group = cameraAxisGroup(id, axis);
    const columns = group.columns.filter(column => cameraFieldVisible(id, column.id) && (group.expanded || group.collapsedColumnIds.includes(column.id)));
    return columns.length ? columns : [lanePlaceholder(id, axis, axisName(axis), group.columns.filter(column => cameraFieldVisible(id, column.id)), true)];
  }
  // A column nobody has sized is as wide as its text needs: the widths are drawn for text of 13 and grow with it.
  const widthAtText = (width, size) => size > 13 ? Math.round(width * size / 13) : width;
  function cameraColumnWidth(id, column) { return cameraLayouts.get(id)?.columns[column.id] ?? (id === cameraSetupSheet && !column.placeholder && !column.gap ? widthAtText(column.width, cameraLayouts.get(id)?.textSize ?? 13) : column.width); }
  function pruneCameraLayout(id, layout) {
    const ids = new Set(sheetCameras(id).map(camera => camera.id));
    const kept = sizes => Object.fromEntries(Object.entries(sizes).filter(([cameraId]) => ids.has(cameraId)));
    return { ...layout, rows: kept(layout.rows), ...(layout.cameraWidths && { cameraWidths: kept(layout.cameraWidths) }) };
  }
  function saveCameraLayouts() {
    return Object.fromEntries([...cameraLayouts].filter(([id]) => sheetOwner(id)).map(([id, layout]) => [id, pruneCameraLayout(id, layout)]));
  }
  function restoreCameraLayouts(data) {
    cameraLayouts.clear();
    // A sheet the workspace has no layout for starts at the page's text size, Camera Configuration's (ui-text-size.js).
    const page = cleanCameraLayout(cameraSetupSheet, data.cameraLayouts?.[cameraSetupSheet]).textSize;
    for (const d of sheetOwners()) {
      const saved = data.cameraLayouts?.[d.id];
      cameraLayouts.set(d.id, saved ? cleanCameraLayout(d.id, saved) : { ...cleanCameraLayout(d.id), textSize: page });
    }
  }
  function cleanCameraLayout(id, saved = {}) {
    const layout = { version: 2, columns: {}, rows: {}, groups: {}, hiddenGroups: [], textSize: 13 };
    const columnIds = cameraSheetSections().flatMap(section => section.fields.map(field => field.id));
    const cameraIds = new Set(sheetCameras(id).map(camera => camera.id));
    const within = (value, least, most) => Number.isInteger(value) && value >= least && value <= most;
    for (const [column, size] of Object.entries(saved.columns ?? {})) if (columnIds.includes(column) && within(size, 36, 640)) layout.columns[column] = size;
    for (const [rowId, size] of Object.entries(saved.rows ?? {})) if (cameraIds.has(rowId) && within(size, 30, 240)) layout.rows[rowId] = size;
    for (const [camera, size] of Object.entries(saved.cameraWidths ?? {})) if (cameraIds.has(camera) && within(size, 72, 640)) (layout.cameraWidths ??= {})[camera] = size;
    for (const [field, size] of Object.entries(saved.settingHeights ?? {})) if (columnIds.includes(field) && within(size, 30, 240)) (layout.settingHeights ??= {})[field] = size;
    if (within(saved.settingWidth, 100, 640)) layout.settingWidth = saved.settingWidth;
    for (const axis of cameraAxes) {
      const group = saved.groups?.[axis], ids = [axis + 'Summary', ...axisDefinitions[axis].map(field => field.id)];
      const valid = values => [...new Set(values.filter(value => ids.includes(value)))];
      if (Array.isArray(group?.order) && Array.isArray(group.collapsed)) layout.groups[axis] = { order: valid(group.order), collapsed: valid(group.collapsed) };
      else if (saved.version !== 2) layout.groups[axis] = { order: ids, collapsed: [axis + 'Summary'] };
    }
    if (Array.isArray(saved.hiddenGroups)) {
      // Configuration's sheet has two lanes the other sheets keep inside Camera: Control and Sync.
      const known = new Set([...cameraSheetSections().map(section => section.id), ...(id === cameraSetupSheet ? ['control', 'sync'] : [])]);
      layout.hiddenGroups = [...new Set(saved.hiddenGroups.filter(group => known.has(group)))];
      // A layout saved before those were lanes hid them with Camera, so they stay hidden with it.
      if (id === cameraSetupSheet && !Array.isArray(saved.laneOrder) && layout.hiddenGroups.includes('camera')) layout.hiddenGroups.push(...['control', 'sync'].filter(group => !layout.hiddenGroups.includes(group)));
    }
    // Configuration's folding lanes keep their order and what stays when folded, as an axis does.
    if (id === cameraSetupSheet) for (const lane of foldingSetupLanes) {
      const group = saved.groups?.[lane], valid = values => [...new Set(values.filter(value => typeof value === 'string' && setupLaneOwns(lane, value)))];
      if (Array.isArray(group?.order) && Array.isArray(group.collapsed)) layout.groups[lane] = { order: valid(group.order), collapsed: valid(group.collapsed) };
    }
    if (within(saved.textSize, 9, 24)) layout.textSize = saved.textSize;
    // The order Configuration's lanes were dragged into. A layout saved before lanes could move has none, and opens in
    // the first order. A lane this version doesn't know is dropped, and one the saved order lacks goes at its end.
    if (id === cameraSetupSheet) layout.laneOrder = cleanLaneOrder(saved.laneOrder);
    return layout;
  }
  // The headings stay at the top of the sheet's scroller as the rows go under them (data-hubble-pinned): the bands
  // at its very top, the field names under them, and the names of Iris, Zoom and Focus's settings under those. A band
  // and the cell that holds Iris, Zoom or Focus's header are the Button Matrix's lane header (data-hubble-lane-header):
  // Hubble draws them a lane header high at every text size.
  const pinnedAt = top => ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + top + '"';
  function cameraGridHeader(columns, deviceId) {
    // Configuration's sheet has one row of lane headers and one of names: Iris, Zoom and Focus are lanes like the rest.
    const flat = deviceId === cameraSetupSheet;
    const hasGroups = !flat && columns.some(column => column.group), top = [], fields = [];
    const second = 'var(--hubble-lane-header-height)', third = 'calc(var(--hubble-lane-header-height) * 2)';
    for (const [index, column] of columns.entries()) {
      const id = column.id;
      // The gap before a lane is bare sheet, in every row (module-spreadsheet-lanes-v1).
      if (column.gap) { top.push('<th aria-hidden="true" ' + SPREADSHEET_LANE_ATTRIBUTES.gap + pinnedAt(second) + '></th>'); continue; }
      const quiet = column.placeholder || column.tool;
      // A field's name is the column's heading; the row gutter's place is the corner where the gutters meet the headings.
      const attributes = id === 'addRcp' ? ' data-add-rcp' : quiet ? ' aria-hidden="true"' : ' data-field-header="' + id + '"' + (id === 'row' ? ' data-hubble-corner' : ' data-hubble-column-heading data-hubble-column="' + esc(id) + '"') + cameraSortAria(column, deviceId);
      // Priority's heading carries All Camera and All Post for the sheet (ui-camera-priority.js).
      const heading = id === 'addRcp' ? '<button type="button" data-hubble-button="quiet" data-hubble-key="add-rcp" data-action="add-rcp" data-hubble-tip="Add an RCP">+ RCP</button>' : quiet ? '' : cameraSortHeading(column, deviceId) + (id === 'priority' ? cameraPriorityHeader(deviceId) : '');
      if (column.group && !flat) {
        if (columns[index - 1]?.group !== column.group) top.push('<th class="hc-camera-group-header" data-hubble-lane-header scope="colgroup" colspan="' + columns.filter(field => field.group === column.group).length + '"' + pinnedAt(second) + '><div data-axis-header="' + column.group + '"></div></th>');
        fields.push('<th scope="col"' + attributes + ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + third + '">' + heading + '</th>');
      } else {
        const frozen = column.frozen === undefined ? '' : ' class="hc-camera-frozen' + (column.tool && id !== 'addRcp' ? ' hc-row-remove' : '') + '" data-hubble-frozen' + (column.edge ? '="edge"' : '');
        const place = ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + second + (column.frozen === undefined ? '' : ';left:' + column.frozen + 'px;--hubble-frozen-left:' + column.frozen + 'px') + '"';
        top.push('<th scope="col" rowspan="' + (hasGroups ? 2 : 1) + '"' + frozen + attributes + place + '>' + heading + '</th>');
      }
    }
    return '<colgroup>' + columns.map(column => '<col' + (column.gap ? ' data-camera-gap' : column.placeholder ? ' data-camera-placeholder="' + (column.group ?? column.lane) + '" data-own-width="' + column.ownWidth + '" data-open-width="' + column.openWidth + '"' : column.tool ? '' : ' data-hubble-column="' + column.id + '" data-label="' + esc(column.label) + '"') + ' style="width:' + column.width + 'px">').join('') + '</colgroup><thead>' + cameraColumnBands(columns, deviceId) + '<tr>' + top.join('') + '</tr>' + (fields.length ? '<tr>' + fields.join('') + '</tr>' : '') + '</thead>';
  }
  // The sheet's sections as the page draws them, Iris, Zoom and Focus in their saved order.
  // On Configuration every lane that folds is a section that collapses, so the Columns list has its Expanded /
  // Collapsed word and its When collapsed ticks, as Iris, Zoom and Focus have on every sheet (asked Dec 14, 2026: "in
  // the entire module i need to be able to set when collapsed"). Until then only the lane's own header could say it.
  const sectionLane = section => section.id === 'source' ? 'controller' : section.id;
  const sectionFolds = (id, section) => id === cameraSetupSheet && !section.axis && foldingSetupLanes.includes(sectionLane(section));
  function cameraColumnSectionList(id) {
    return sheetSections(id).map(section => section.axis ? { ...section, fields: cameraAxisGroup(id, section.axis).columns } : sectionFolds(id, section) ? { ...section, axis: sectionLane(section) } : section);
  }
  function cameraColumnSectionState(id) {
    const lanes = id === cameraSetupSheet ? foldingSetupLanes : [];
    return {
      hidden: [...hiddenCameraColumns(id)], hiddenGroups: cameraLayout(id).hiddenGroups,
      expanded: { ...axisGroups(id), ...Object.fromEntries(lanes.map(lane => [lane, setupLaneExpanded(id, lane)])) },
      kept: { ...Object.fromEntries(cameraAxes.map(axis => [axis, cameraAxisGroup(id, axis).collapsedColumnIds])),
        // The frozen number and name always stay, so they read as kept.
        ...Object.fromEntries(lanes.map(lane => [lane, [...(lane === 'camera' ? setupLaneFixed : []), ...setupLaneKeptIds(id, lane)]])) },
    };
  }
  function cameraColumnItems(id) {
    return columnSectionItems(cameraColumnSectionList(id), cameraColumnSectionState(id));
  }
  function changeCameraVisibility(id, changes) {
    changeCameraPresentation(id, () => {
      const next = withSectionVisibility(cameraColumnSectionList(id), cameraColumnSectionState(id), changes);
      const hidden = hiddenCameraColumns(id);
      hidden.clear();
      for (const field of next.hidden) hidden.add(field);
      cameraLayout(id).hiddenGroups = [...next.hiddenGroups];
    });
  }
  // Column sections: the Expanded / Collapsed word on Iris, Zoom or Focus does what the band's + and − do.
  function changeCameraExpanded(id, item, expanded) {
    const axis = cameraColumnSectionList(id).find(section => sectionItemId(section.id) === item)?.axis;
    if (axis) changeCameraPresentation(id, () => { axisGroups(id)[axis] = expanded; });
  }
  // Column sections: When collapsed ticks change only what a collapsed section keeps, never Show.
  function changeCameraShownWhenCollapsed(id, changes) {
    changeCameraPresentation(id, () => {
      const kept = withShownWhenCollapsed(cameraColumnSectionList(id), cameraColumnSectionState(id), changes);
      for (const axis of cameraAxes) {
        const group = cameraAxisGroup(id, axis);
        if (kept[axis].length !== group.collapsedColumnIds.length || kept[axis].some(field => !group.collapsedColumnIds.includes(field)))
          cameraLayout(id).groups[axis] = { order: group.columns.map(column => column.id), collapsed: kept[axis] };
      }
      if (id === cameraSetupSheet) for (const lane of foldingSetupLanes) {
        const next = (kept[lane] ?? []).filter(field => setupLaneOwns(lane, field)), now = setupLaneKeptIds(id, lane);
        if (next.length !== now.length || next.some(field => !now.includes(field))) cameraLayout(id).groups[lane] = { order: cameraLayout(id).groups[lane]?.order ?? [], collapsed: next };
      }
    });
  }
  function cameraColumnSectionHandlers(id) {
    return {
      onExpandedChange: (item, expanded) => changeCameraExpanded(id, item, expanded),
      onShownWhenCollapsedChanges: changes => changeCameraShownWhenCollapsed(id, changes),
    };
  }
  function mountCameraLayoutControls(table, viewport, sheet) {
    const id = table.dataset.cameraDevice, groups = new Map();
    let resize, disposed = false;
    // Each lane that shows no column is as wide as Hubble's header for it, and no wider than the lane open.
    function sizeLanePlaceholders() {
      let changed = false;
      for (const col of table.querySelectorAll('col[data-camera-placeholder]')) {
        const lane = col.dataset.cameraPlaceholder, open = Number(col.dataset.openWidth), own = Number(col.dataset.ownWidth);
        const width = groups.get(lane)?.controls?.emptyWidth?.(open || undefined) || (open ? Math.min(own, open) : own);
        lanePlaceholderWidths.set(id + '/' + lane + '/' + open, width);
        if (Number.parseInt(col.style.width, 10) !== width) { col.style.width = width + 'px'; changed = true; }
      }
      if (changed && table.style.width) table.style.width = [...table.querySelectorAll('col')].reduce((width, col) => width + Number.parseInt(col.style.width, 10), 0) + 'px';
    }
    // A sheet kept at another zoom is hidden until Hubble has its zoom (the opening mark), and a hidden header has no
    // width to measure. The table's own size changes as it is shown, and its lanes are measured then.
    const shown = new ResizeObserver(() => { if (!disposed) sizeLanePlaceholders(); });
    shown.observe(table);
    const emptyLanes = new Set();
    function refresh() {
      // Show may hide even the fields kept when folded. Only a placeholder track has no cells.
      emptyLanes.clear();
      for (const col of table.querySelectorAll('col[data-camera-placeholder]')) emptyLanes.add(col.dataset.cameraPlaceholder);
      const slots = new Map([...table.querySelectorAll('[data-axis-header]')].map(slot => [slot.dataset.axisHeader, slot]));
      for (const [axis, group] of groups) {
        const slot = slots.get(axis);
        if (slot) { if (slot !== group.slot) slot.replaceWith(group.slot); group.controls?.refresh(); slots.delete(axis); }
        else { group.controls?.dispose(); groups.delete(axis); }
      }
      for (const [axis, slot] of slots) {
        const group = { slot }; groups.set(axis, group);
        // On Configuration every lane's header is Hubble's: its name, its fold and how many more it holds.
        const setup = id === cameraSetupSheet;
        void mountSpreadsheetColumnGroup({ root: slot, getGroup: () => ({
          ...(setup ? setupLaneGroup(id, axis) : cameraAxisGroup(id, axis)),
          empty: emptyLanes.has(axis),
        }),
          onChange(next) {
            const focused = slot.contains(document.activeElement) ? document.activeElement : null;
            if (setup && !cameraAxes.includes(axis)) {
              if (axis === 'remi' && next.toggle && next.toggle.checked !== show.master.autoAdd) { editPlan(next.toggle.checked ? 'Auto Master on' : 'Auto Master off', plan => setAutoMaster(plan, next.toggle.checked)); group.controls?.refresh(); return; }
              if (foldingSetupLanes.includes(axis)) changeCameraPresentation(id, () => changeSetupLaneGroup(id, axis, next));
              focused?.focus({ preventScroll: true });
              return;
            }
            changeCameraPresentation(id, () => {
              axisGroups(id)[axis] = next.expanded;
              cameraLayout(id).groups[axis] = { order: next.columns.map(column => column.id), collapsed: [...next.collapsedColumnIds] };
              // Only Show shows a setting; picking it here does not.
            });
            focused?.focus({ preventScroll: true });
          }, onError: error => sheetProblem(error, sheetHitProblem(cameraSheetName(id))),
        }).then(controls => { if (disposed || groups.get(axis) !== group) controls.dispose(); else { group.controls = controls; sizeLanePlaceholders(); resize?.refresh(); } }).catch(error => { if (!disposed) sheetProblem(error, sheetNotSetUp(cameraSheetName(id))); });
      }
      sizeLanePlaceholders();
      resize?.refresh();
    }
    void mountSpreadsheetResize({ root: table, viewport, getScale: () => sheet.scale ?? 1,
      getItems: () => cameraSheetView(id) === 'columns' ? flippedResizeItems(table) : [
        ...[...table.querySelectorAll('th[data-field-header]:not([data-field-header="row"])')].map(header => ({ id: header.dataset.fieldHeader, header, axis: 'column', label: cameraFieldName(header.dataset.fieldHeader), size: header.offsetWidth, min: header.dataset.fieldHeader.endsWith('Summary') ? 72 : 36, max: 640 })),
        ...[...table.tBodies[0].rows].map(row => ({ id: row.dataset.id, header: row.cells[0], axis: 'row', label: 'camera ' + (cameras.find(item => item.id === row.dataset.id)?.number ?? row.sectionRowIndex + 1) + ' row', size: row.offsetHeight, min: 30, max: 240 })),
      ], onResize({ id: item, axis }, size) { changeCameraPresentation(id, () => { if (cameraSheetView(id) === 'columns') resizeFlippedSheet(id, item, axis, size); else cameraLayout(id)[axis === 'row' ? 'rows' : 'columns'][item] = size; }); },
    }).then(controls => { if (disposed) controls.dispose(); else { resize = controls; resize.refresh(); } }).catch(error => { if (!disposed) sheetProblem(error, sheetNotSetUp(cameraSheetName(id))); });
    // Configuration's lanes are dragged by their headers, as the Button Matrix's action columns are (hold, then drag).
    // Camera stays first: it holds the frozen number and name.
    let reorder;
    if (id === cameraSetupSheet) void mountSpreadsheetReorder({ root: table,
      getItems: () => cameraSheetView(id) === 'columns' ? [] : [...table.querySelectorAll('thead th[data-camera-lane]:not([data-camera-lane="camera"])')].map(head => {
        const lane = head.dataset.cameraLane, names = setupLaneColumnIds(table, lane).map(field => table.querySelector('thead th[data-field-header="' + CSS.escape(field) + '"]')).filter(Boolean);
        return { id: lane, label: setupLaneLabels[lane] + ' lane', axis: 'column', scope: 'lanes', handle: head, elements: [head, ...names] };
      }),
      onMove(move) { if (move.scope === 'lanes' && move.ids.length === 1) moveSetupLane(move.ids[0], move.beforeId); },
      onError: error => sheetProblem(error, 'That lane could not be moved. Close the Cyanview page and open it again.'),
    }).then(controls => { if (disposed) controls.dispose(); else { reorder = controls; reorder.refresh(); } }).catch(() => {});
    const refreshAll = () => { refresh(); reorder?.refresh(); };
    refresh();
    return { refresh: refreshAll, dispose() { disposed = true; shown.disconnect(); for (const group of groups.values()) group.controls?.dispose(); resize?.dispose(); reorder?.dispose(); } };
  }
  // Configuration: a header for each lane, each holding Hubble's group control (its name, its collapse box and how many
  // more columns it holds), with the gap's bare sheet between. A lane is dragged by its header (data-camera-lane,
  // mountCameraLayoutControls). The header has no hint: until Dec 14, 2026 each one but Camera said "Drag to move the
  // Controller lane" in a bubble that lay over the column headings and the first row ("this tool tip is too invasive, we
  // should remove it, the user KNOWs inherently that you can drag rows"). It is named by the lane's name inside it.
  function setupLaneHeads(columns){
    const lanes=[];
    for(const column of columns){const last=lanes.at(-1);if(last?.id===column.lane)last.count++;else lanes.push({id:column.lane,count:1});}
    return '<tr class="hc-camera-bands">'+lanes.map(lane=>lane.id==='gutter'
      ?'<th colspan="'+lane.count+'" scope="colgroup" class="hc-camera-band hc-camera-band-gutter" data-hubble-lane-header data-hubble-pinned></th>'
      :lane.id==='gap'?'<th aria-hidden="true" '+SPREADSHEET_LANE_ATTRIBUTES.gap+' data-hubble-pinned></th>'
      :'<th colspan="'+lane.count+'" scope="colgroup" class="hc-camera-band hc-camera-band-'+lane.id+'" data-hubble-lane-header data-hubble-pinned data-camera-lane="'+lane.id+'"'+'><div data-axis-header="'+lane.id+'"></div>'+(lane.id==='controller'?masterPicker():'')+'</th>').join('')+'</tr>';
  }
  function cameraColumnBands(columns,deviceId){
    if(deviceId===cameraSetupSheet)return setupLaneHeads(columns);
    const cameraFields=new Set(['number','name','model','ip','port','login','password','controlEnabled','control','cameraEnabled','priority','recording','cameraStatus']);
    const all=deviceId===allCamerasSheet;
    const labels={gutter:'',route:'REMI',camera:'Camera',lens:'Lens',sync:all?'':'Sync',remi:'REMI to'};
    const kindOf=column=>column.id==='row'?'gutter':column.tool?'camera':String(column.id).startsWith('remi:')?'remi':isAssignmentField(column.id)?(all?'route':'camera'):column.id==='sync'?'sync':all||cameraFields.has(column.id)?'camera':'lens';
    const bands=[];
    for(const column of columns){
      const kind=kindOf(column),last=bands.at(-1);
      if(last?.kind===kind)last.count++;else bands.push({kind,count:1,left:column.frozen});
    }
    // The bands stay at the very top of the scroller; on the REMI Matrix the Camera band stays at the left too.
    return '<tr class="hc-camera-bands">'+bands.map(band=>{
      const frozen=all&&band.left!==undefined;
      return '<th colspan="'+band.count+'" scope="colgroup" class="hc-camera-band hc-camera-band-'+band.kind+(frozen?' hc-camera-frozen':'')+'" data-hubble-lane-header data-hubble-pinned'+(frozen?' data-hubble-frozen style="left:'+band.left+'px;--hubble-frozen-left:'+band.left+'px"':'')+'>'+labels[band.kind]+'</th>';
    }).join('')+'</tr>';
  }

  // The sheet's view controls sit at the end of its toolbar. The selected cell's address and value
  // are still kept up to date for screen readers, out of sight. A controller's sheet, under its header, has its zoom here;
  // a sheet that fills its tab has the page's text size and its zoom in a group of their own before these
  // (sheetSizeGroup, ui-text-size.js), so a narrow toolbar wraps between them and Layout and Columns.
  function cameraSelectionStrip(deviceId){
    return '<div class="hc-camera-selection" data-hubble-group data-camera-selection="'+esc(deviceId)+'">'+
      '<span class="hc-camera-location hc-visually-hidden" data-camera-location>Select a cell</span>'+
      '<span class="hc-camera-value hc-visually-hidden" data-camera-value></span>'+
      '<span data-camera-search-hint hidden></span>'+
      (deviceId===cameraSetupSheet||deviceId===allCamerasSheet?'':sheetZoomSlot(deviceId))+
      (deviceId===cameraSetupSheet?'':cameraViewControl(deviceId))+'<div data-camera-columns data-hubble-tip="Choose which settings this sheet shows"></div>'+
      '</div>';
  }

  /** A sheet's view controls: in its own strip under a controller's header, or in the tab's strip for a sheet that fills its tab. */
  const selectionStripOf=table=>table.closest('.hc-controller').querySelector('[data-camera-selection]')??table.closest('.hc-panel').querySelector('[data-strip="view"] [data-camera-selection]');
  function paintCameraSelectionSummary(strip,cell){
    const location=strip.querySelector('[data-camera-location]'),value=strip.querySelector('[data-camera-value]');
    const search=strip.querySelector('[data-camera-search-hint]');
    search.hidden=true;
    value.textContent='';
    value.removeAttribute('title');
    if(!cell){location.textContent='Select a cell';return;}
    const input=cell.querySelector('[data-field]'),column=cell.dataset.column;
    const row=cameras.find(camera=>camera.id===cell.dataset.camera);
    const choice=input?.hasAttribute('data-camera-choice');
    const axisSetup=column.endsWith('Summary');
    const label=isAssignmentField(column)?assignmentLabel(column):choice?choiceLabel(input.dataset.field):axisSetup?'Use '+axisName(column.replace(/Summary$/,'')):cameraSortLabels[column]||column;
    location.textContent='Camera '+(row?.number||'—')+' · '+label;
    if(axisSetup&&cell.classList.contains('hc-axis-inactive'))value.textContent='Unavailable for this camera';
    else if(cell.querySelector('[role="checkbox"]'))value.textContent=cell.querySelector('[role="checkbox"]').getAttribute('aria-checked')==='true'?'On':'Off';
    else value.textContent=input?.hasAttribute('data-cv-off')?'':input?input.textContent.trim():cell.textContent.trim();
    // A camera that couldn't come off its controller says why here too (ui-blank-devices.js).
    const refused=row&&['sourceType','source'].includes(column)?'':'';
    if(refused)value.textContent=[value.textContent,refused].filter(Boolean).join(' · ');
    setTip(value,value.textContent);
    search.hidden=!choice||input.hasAttribute('data-cv-off');
  }
