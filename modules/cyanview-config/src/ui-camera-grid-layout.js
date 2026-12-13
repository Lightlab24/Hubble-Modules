  const cameraLayouts = new Map();
  // The All Cameras tab is one more sheet with its own layout, sort and tabs, but no controller of its own.
  const allCamerasSheet = '__all-cameras__';
  const cameraSetupSheet = '__camera-setup__';
  function virtualSheet(name) { return name === 'assignment' ? allCamerasSheet : name === 'setup' ? cameraSetupSheet : null; }
  const canBeMaster = d => d?.kind === 'RCP' || d?.kind === 'Gateway';
  const remiControllers = () => orderedDevices().filter(canBeMaster);
  const routeReceivers = remiControllers;
  // Source type sits beside Source on Camera Configuration: RIO or RCP gives the camera one of its own, numbered after it,
  // and Master RCP puts it on the project's master (ui-blank-devices.js).
  const isAssignmentField = field => field === 'source' || field === 'sourceType' || field === 'remiMaster' || String(field).startsWith('remi:');
  const assignmentLabel = field => field === 'source' ? 'Source device' : field === 'sourceType' ? 'Source type' : field === 'remiMaster' ? 'Master RCP' : 'REMI to ' + (device(field.slice(5))?.name ?? field.slice(5));
  // The matrix shows where each camera goes, Camera Configuration its settings and Source, and a
  // controller's own sheet its settings and master.
  const sheetSections = id => cameraSheetSections().filter(section => id === allCamerasSheet ? ['source', 'remi', 'route'].includes(section.id) : id === cameraSetupSheet ? !['remi', 'route'].includes(section.id) : !['source', 'route'].includes(section.id))
    .map(section => id === cameraSetupSheet ? section : { ...section, fields: section.fields.filter(field => field.id !== 'sourceType') });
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
    });
    return cameraLayouts.get(id);
  }
  function cameraSheetSections() {
    return [
      { id: 'source', label: 'Source', fields: [{ id: 'sourceType', label: 'Source type' }, { id: 'source', label: 'Source device' }] },
      { id: 'route', label: 'REMI to', fields: routeReceivers().map(d => ({ id: 'remi:' + d.id, label: d.name })) },
      { id: 'remi', label: 'REMI', fields: [{ id: 'remiMaster', label: 'Master RCP' }] },
      { id: 'camera', label: 'Camera', fields: [
        { id: 'number', label: 'Camera number' }, { id: 'name', label: 'Camera name' },
        { id: 'model', label: 'Camera model' }, { id: 'ip', label: 'Camera IP / interface' },
        { id: 'port', label: 'Port' }, { id: 'login', label: 'Username' }, { id: 'password', label: 'Password' },
        { id: 'controlEnabled', label: 'Camera Control Enabled' }, { id: 'control', label: 'Control status' }, { id: 'cameraEnabled', label: 'Camera Enabled' }, { id: 'priority', label: 'Priority (camera or post)' },
        { id: 'recording', label: 'Recording' }, { id: 'cameraStatus', label: 'Recording status' }, { id: 'sync', label: 'Sync status' },
      ] },
      { id: 'lens', label: 'Lens', fields: [{ id: 'lens', label: 'Lens model' }, { id: 'connection', label: 'Lens connection' }] },
      ...cameraAxes.map(axis => ({ id: axis, axis, label: axisName(axis), fields: [
        { id: axis + 'Summary', label: 'Use ' + axisName(axis), width: 88, summary: true }, ...axisDefinitions[axis],
      ] })),
    ];
  }
  function cameraFieldVisible(id, field, ignoreGroup = false) {
    const section = cameraSheetSections().find(section => section.fields.some(column => column.id === field));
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
    return columns.length ? columns : [{ id: axis + 'Placeholder', group: axis, placeholder: true, label: '', width: Math.max(130, axisName(axis).length * 12 + 50) }];
  }
  function cameraColumnWidth(id, column) { return cameraLayouts.get(id)?.columns[column.id] ?? column.width; }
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
    if (Array.isArray(saved.hiddenGroups)) layout.hiddenGroups = [...new Set(saved.hiddenGroups.filter(group => cameraSheetSections().some(section => section.id === group)))];
    if (within(saved.textSize, 9, 24)) layout.textSize = saved.textSize;
    return layout;
  }
  // The headings stay at the top of the sheet's scroller as the rows go under them (data-hubble-pinned): the bands
  // at its very top, the field names under them, and the names of Iris, Zoom and Focus's settings under those. A band
  // and the cell that holds Iris, Zoom or Focus's header are the Button Matrix's lane header (data-hubble-lane-header):
  // Hubble draws them a lane header high at every text size.
  const pinnedAt = top => ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + top + '"';
  function cameraGridHeader(columns, deviceId) {
    const hasGroups = columns.some(column => column.group), top = [], fields = [];
    const second = 'var(--hubble-lane-header-height)', third = 'calc(var(--hubble-lane-header-height) * 2)';
    for (const [index, column] of columns.entries()) {
      const id = column.id;
      const quiet = column.placeholder || column.tool;
      // A field's name is the column's heading; the row gutter's place is the corner where the gutters meet the headings.
      const attributes = quiet ? ' aria-hidden="true"' + (column.tool ? '' : ' data-hubble-corner') : ' data-field-header="' + id + '"' + (id === 'row' ? ' data-hubble-corner' : ' data-hubble-column-heading data-hubble-column="' + esc(id) + '"') + cameraSortAria(column, deviceId);
      // Priority's heading carries All Camera and All Post for the sheet (ui-camera-priority.js).
      const heading = quiet ? '' : cameraSortHeading(column, deviceId) + (id === 'priority' ? cameraPriorityHeader(deviceId) : '');
      if (column.group) {
        if (columns[index - 1]?.group !== column.group) top.push('<th class="hc-camera-group-header" data-hubble-lane-header scope="colgroup" colspan="' + columns.filter(field => field.group === column.group).length + '"' + pinnedAt(second) + '><div data-axis-header="' + column.group + '"></div></th>');
        fields.push('<th scope="col"' + attributes + ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + third + '">' + heading + '</th>');
      } else {
        const frozen = column.frozen === undefined ? '' : ' class="hc-camera-frozen' + (column.tool ? ' hc-row-remove' : '') + '" data-hubble-frozen' + (column.edge ? '="edge"' : '');
        const place = ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + second + (column.frozen === undefined ? '' : ';left:' + column.frozen + 'px;--hubble-frozen-left:' + column.frozen + 'px') + '"';
        top.push('<th scope="col" rowspan="' + (hasGroups ? 2 : 1) + '"' + frozen + attributes + place + '>' + heading + '</th>');
      }
    }
    return '<colgroup>' + columns.map(column => '<col' + (column.placeholder || column.tool ? '' : ' data-hubble-column="' + column.id + '" data-label="' + esc(column.label) + '"') + ' style="width:' + column.width + 'px">').join('') + '</colgroup><thead>' + cameraColumnBands(columns, deviceId) + '<tr>' + top.join('') + '</tr>' + (fields.length ? '<tr>' + fields.join('') + '</tr>' : '') + '</thead>';
  }
  // The sheet's sections as the page draws them, Iris, Zoom and Focus in their saved order.
  function cameraColumnSectionList(id) {
    return sheetSections(id).map(section => section.axis ? { ...section, fields: cameraAxisGroup(id, section.axis).columns } : section);
  }
  function cameraColumnSectionState(id) {
    return {
      hidden: [...hiddenCameraColumns(id)], hiddenGroups: cameraLayout(id).hiddenGroups, expanded: axisGroups(id),
      kept: Object.fromEntries(cameraAxes.map(axis => [axis, cameraAxisGroup(id, axis).collapsedColumnIds])),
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
    function refresh() {
      const slots = new Map([...table.querySelectorAll('[data-axis-header]')].map(slot => [slot.dataset.axisHeader, slot]));
      for (const [axis, group] of groups) {
        const slot = slots.get(axis);
        if (slot) { if (slot !== group.slot) slot.replaceWith(group.slot); group.controls?.refresh(); slots.delete(axis); }
        else { group.controls?.dispose(); groups.delete(axis); }
      }
      for (const [axis, slot] of slots) {
        const group = { slot }; groups.set(axis, group);
        void mountSpreadsheetColumnGroup({ root: slot, getGroup: () => cameraAxisGroup(id, axis),
          onChange(next) {
            const focused = slot.contains(document.activeElement) ? document.activeElement : null;
            changeCameraPresentation(id, () => {
              axisGroups(id)[axis] = next.expanded;
              cameraLayout(id).groups[axis] = { order: next.columns.map(column => column.id), collapsed: [...next.collapsedColumnIds] };
              // Only Show shows a setting; picking it here does not.
            });
            focused?.focus({ preventScroll: true });
          }, onError: error => toast(error.message),
        }).then(controls => { if (disposed || groups.get(axis) !== group) controls.dispose(); else group.controls = controls; }).catch(error => { if (!disposed) toast(error.message); });
      }
      resize?.refresh();
    }
    void mountSpreadsheetResize({ root: table, viewport, getScale: () => sheet.scale ?? 1,
      getItems: () => cameraSheetView(id) === 'columns' ? flippedResizeItems(table) : [
        ...[...table.querySelectorAll('th[data-field-header]:not([data-field-header="row"])')].map(header => ({ id: header.dataset.fieldHeader, header, axis: 'column', label: cameraFieldName(header.dataset.fieldHeader), size: header.offsetWidth, min: header.dataset.fieldHeader.endsWith('Summary') ? 72 : 36, max: 640 })),
        ...[...table.tBodies[0].rows].map(row => ({ id: row.dataset.id, header: row.cells[0], axis: 'row', label: 'camera ' + (cameras.find(item => item.id === row.dataset.id)?.number ?? row.sectionRowIndex + 1) + ' row', size: row.offsetHeight, min: 30, max: 240 })),
      ], onResize({ id: item, axis }, size) { changeCameraPresentation(id, () => { if (cameraSheetView(id) === 'columns') resizeFlippedSheet(id, item, axis, size); else cameraLayout(id)[axis === 'row' ? 'rows' : 'columns'][item] = size; }); },
    }).then(controls => { if (disposed) controls.dispose(); else { resize = controls; resize.refresh(); } }).catch(error => { if (!disposed) toast(error.message); });
    refresh();
    return { refresh, dispose() { disposed = true; for (const group of groups.values()) group.controls?.dispose(); resize?.dispose(); } };
  }
  function cameraColumnBands(columns,deviceId){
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
      cameraViewControl(deviceId)+'<div data-camera-columns data-hubble-tip="Choose which settings this sheet shows"></div>'+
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
    setTip(value,value.textContent);
    search.hidden=!choice||input.hasAttribute('data-cv-off');
  }
