import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
export async function buildUiAdapter() {
  let source = await readFile(path.join(root, 'src/approved-ui.js'), 'utf8');
  const replace = (before, after) => {
    if (source.split(before).length !== 2) throw new Error('Approved UI adapter no longer matches: ' + before.slice(0, 70));
    source = source.replace(before, after);
  };
  const replaceBetween = (start, end, after) => {
    const first=source.indexOf(start),last=source.indexOf(end,first+start.length);
    if(first<0||last<0||source.indexOf(start,first+start.length)>=0)throw new Error('UI workflow anchor no longer matches: '+start);
    source=source.slice(0,first)+after+source.slice(last);
  };
  replace("const status=online=>'<span class=\"hc-status '+(online?'hc-online':'hc-offline')+'\"><span class=\"hc-dot\"></span>'+(online?'Online':'Offline')+'</span>';", "// Null means nothing has answered yet, which isn't the same as Offline.\n  const connectionText=online=>online==null?'Not checked':online?'Online':'Offline';\n  const status=online=>'<span class=\"hc-status '+(online==null?'hc-unchecked':online?'hc-online':'hc-offline')+'\"'+(online==null?' title=\"Nothing has reported this yet.\"':'')+'><span class=\"hc-dot\"></span>'+connectionText(online)+'</span>';");
  // One name for a change that has not reached its device: Not sent, and Waiting when its device is the reason
  // (DESIGN.md, Voice). The result codes underneath (Pending, Queued, Offline · unsent) are kept as they are, since saved
  // workspaces and the page's own checks use them; only what the page says changes.
  replace("const resultMark=result=>", "const resultWords=result=>result==='Pending'?'Not sent':result==='Queued'?'Sends next':result==='Offline · unsent'?'Waiting':result;\n  const resultMark=result=>");
  replace("+esc(result)+'</span>';", "+esc(resultWords(result))+'</span>';");
  replace("+' pending':nl+nc?(nl+nc)+' changes pending':", "+' not sent':nl+nc?(nl+nc)+((nl+nc)===1?' change':' changes')+' not sent':");
  replace("nc+' pending · '", "nc+' not sent · '");
  replace("Existing staged edits stay pending.", "Changes made before stay Not sent until you send them.");
  replace("pending?pending+' pending':''", "pending?pending+' not sent':''");
  replace("Complete the pending rows before sending", "Complete the rows marked Not sent before sending");
  replace("devices.filter(d=>!d.online).length+' offline';", "devices.filter(d=>d.online===false).length+' offline'+uncheckedCount(devices,' / ');");
  replace("cameras.filter(c=>!c.online).length+' cameras offline';", "cameras.filter(c=>c.online===false).length+' cameras offline'+uncheckedCount(cameras,' · ');");
  replace("lensPort:'None',online:false,pending:true,result:model==='Alpha-USB'", "lensPort:'None',online:null,pending:true,result:model==='Alpha-USB'");
  replace("toast('Status refreshed · edits retained');},500);", "toast('Settings refreshed · edits retained');},500);");
  replace("  const $=role=>", "  const moduleBridge=globalThis.cyanviewModuleBridge;\n  if(moduleBridge)root.hidden=true;\n  let persistence='saved',saveSequence=0,capturingUiState=false;\n  const $=role=>");
  // ui-plan-follow.js takes the page's state without saving it.
  replace("const p=window.openai?.setWidgetState?.(snapshot);", "if(capturingUiState)return snapshot;if(moduleBridge){return persistPlan(snapshot);}const p=window.openai?.setWidgetState?.(snapshot);");
  replace("$('saved-label').textContent='Workspace saved · '+ui.sendMode;", "$('saved-label').textContent=(moduleBridge?.preview||!moduleBridge?'Sample data · ':persistence==='saving'?'Saving… · ':persistence==='failed'?'Changes not saved · ':persistence==='draft'?'Unsaved edits · ':moduleBridge.simulated?'Simulated · ':'Workspace saved · ')+ui.sendMode;action('add-lan').disabled=!devices.length;");
  replace("    button.setAttribute('aria-label'", "    button.disabled=!ordered.length;\n    button.setAttribute('aria-label'");
  replace("    const nums=cameras.filter(c=>c.device===id)", "    if(cameras.length>=512){toast('Camera capacity reached');return;}\n    const nums=(id?cameras.filter(c=>c.device===id):cameras)");
  replace("toast('Camera row added to '+device(id).name);remember();", "toast(id?'Camera row added to '+device(id).name:'Camera added · choose its Source');remember();");
  replace("const pendingCameras=id=>cameras.filter(c=>c.pending&&(!id||c.device===id));", "const pendingCameras=id=>cameras.filter(c=>c.pending&&c.device!==''&&(!id||c.device===id));");
  replace("==='all'?'rio1':", "==='all'?(orderedDevices()[0]?.id||''):");
  replace("selectedCameras=new Set(),selectedResults=new Set(),deviceQueues=new Map()", "selectedResults=new Set()");
  replaceBetween("  function sendItems(", "  function showReview(", await readFile(path.join(root, 'src/ui-send-workflows.js'), 'utf8'));
  replace("group.querySelector('[data-action=\"delete-controller\"]').disabled=!cameras.some(c=>c.device===d.id&&selectedCameras.has(c.id));", "syncCameraDeleteButton(group);");
  // A camera deleted or moved while its controller was off is out of the workspace, though that controller still has it.
  replace("const rows=cameras.filter(c=>c.device===d.id),open=openControllers.has(d.id)", "const rows=cameras.filter(c=>c.device===d.id&&!c.leftBehind&&!c.foreign),open=openControllers.has(d.id)");
  replace("    syncSummary();icons();\n  }\n  function inputCell", "    if(item.deleting&&row)row.querySelectorAll('[data-field],input[data-lens-axis]').forEach(el=>el.disabled=true);\n    paintCameraColumn(item);\n    paintIrisSwap(item);\n    syncSummary();icons();\n  }\n  function inputCell");
  replace("row.querySelectorAll('input[data-field],select[data-field]')", "row.querySelectorAll('[data-field]')");
  replace("+' for '+(device(row.device)?.name||'new row'))+'\"'+(disabled?' disabled':'')", "+' for '+(device(row.device)?.name||'new row'))+'\"'+(disabled||row.deleting?' disabled':'')");
  replace("if(!item)return;\n    if(!isLan&&isLensSetting", "if(!item||item.deleting)return;\n    if(!isLan&&isLensSetting");
  replace("    if(!device(item.device)?.online)return 'Offline · unsent';\n", "");
  // A camera can be added and sent with no address (Nov 24, 2026). Only an address that isn't one is refused.
  replace("    if(item.model!=='Alpha-USB'&&!ipv4(item.ip))return 'Incomplete';", "    if(item.model!=='Alpha-USB'&&String(item.ip??'').trim()&&!ipv4(String(item.ip).trim()))return 'Invalid IP';");
  replace("result:model==='Alpha-USB'?'Pending':'Incomplete',port", "result:model==='Choose model…'?'Incomplete':'Pending',port");
  // A WAN on Static can be sent with no address, as the RIO's own page allows (Nov 17, 2026).
  // So can the removal of a LAN address, which has no new address to check (Nov 23, 2026).
  replace("if(kind==='lan'){if(item.dhcp&&item.type==='WAN')return '';", "if(kind==='lan'){if(item.operation==='Delete'||item.type==='WAN'&&(item.dhcp||!String(item.planned||'').trim()))return '';");
  replace("b.disabled=!pending||!d.online||", "b.disabled=!pending||");
  replace("<span>'+esc(d.online?'Connected at '+d.base:'Offline · edits stay pending')+'</span>", "<span data-connection-note>'+esc(connectionNote(d))+'</span>");
  replace("'Manual · edit, then Send changes.'", "'Manual · edit, then Send settings.'");
  replace("    syncOrganization();\n  }\n  function paintItem", "    syncOrganization();syncDeviceControls();scheduleSetupGuide();\n  }\n  function paintItem");
  replace("openControllers:[...openControllers],", "openControllers:[...openControllers],cameraSortByDevice:JSON.parse(JSON.stringify(cameraSortByDevice)),cameraLayouts:saveCameraLayouts(),cameraSheetsByDevice:saveCameraSheets(),remiDrafts:saveRemiDrafts(),remiView:saveRemiView(),");
  replace("restoreColumnVisibility(data);", "restoreColumnVisibility(data);restoreCameraSorting(data);restoreCameraLayouts(data);restoreRemiDrafts(data);restoreRemiView(data);");
  replace("remiSharing:'Deferred until a later capture'", "remiSharing:'Managed camera sources'");
  replace("  function cameraGrid(rows,deviceId){", "  function cameraGrid(rows,deviceId){rows=sortCameraRows(rows,deviceId);");
  replace("    const groups=axisGroups(deviceId);\n", "");
  replaceBetween("{id:'selected',label:", "{id:'number',", "");
  replaceBetween("    for(const axis of ['iris','zoom','focus']){\n", "    function cell(camera,", `    for (const axis of ['iris', 'zoom', 'focus']) {
      columns.push(...cameraAxisColumns(deviceId, axis));
    }
    // The Source or Master RCP goes after the settings people paste as a block, and the frozen
    // columns keep the delete button on screen however far the sheet scrolls.
    if (deviceId !== allCamerasSheet) {
      columns.splice(columns.findIndex(column => column.id === 'password') + 1, 0, ...(deviceId === cameraSetupSheet ? [{ id: 'sourceType', label: 'Source type', width: 164 }, { id: 'source', label: 'Source', width: 140 }] : [{ id: 'remiMaster', label: 'Master RCP', width: 130 }]));
      columns.splice(columns.findIndex(column => column.id === 'name') + 1, 0, { id: 'remove', label: '', width: 58, tool: true, frozen: 0 });
    }
    columns.push({ id: 'sync', label: 'Sync', width: 70 });
    if (deviceId === allCamerasSheet) columns = arrangeAllCameraColumns(columns);
    columns = columns.filter(column => column.id === 'row' || column.group || column.tool || cameraColumnVisible(deviceId, column.id));
    let frozenLeft = 0;
    for (const column of columns) {
      column.width = cameraColumnWidth(deviceId, column);
      if (column.frozen !== undefined) {
        column.frozen = frozenLeft;
        frozenLeft += column.width;
      }
    }
    const header = cameraGridHeader(columns, deviceId);
`);
  replaceBetween("      case 'toggle-axis':", "      case 'toggle-controller':", "");
  replaceBetween("      case 'delete-controller':", "      case 'review-lan':", "      case 'delete-controller':reviewCameraDeletion(activeCamera(b.closest('[data-controller]').querySelector('table[data-camera-device]')));break;\n");
  replace("sendItems(items,kind,b.dataset.delete==='true');", "if(kind==='camera'&&b.dataset.delete==='true')deleteReviewedCamera(items[0]);else sendItems(items,kind);");
  replace("    const title=deleting?'Delete cameras from device'", "    const remiRemoval=deleting&&importedCamera(items[0]);\n    const title=deleting?(remiRemoval?'Remove REMI camera':'Delete camera from device')");
  // The review dialog's buttons say their kind where they are written (module-buttons-v1), so Hubble draws them from
  // their first frame instead of after ui-guide-layout.js dresses them.
  replace("<div class=\"hc-modal-foot\"><button class=\"hc-button\" data-action=\"close-modal\">Cancel</button><button class=\"'+(deleting?'hc-button hc-danger':'hc-primary')+'\" data-action=\"confirm-send\"", "<div class=\"hc-modal-foot\"><button class=\"hc-button\" data-hubble-button=\"quiet\" data-action=\"close-modal\">Cancel</button><button class=\"'+(deleting?'hc-button hc-danger':'hc-primary')+'\" data-hubble-button=\"'+(deleting?'danger':'main')+'\" data-action=\"confirm-send\"");
  replace("deleting?'Delete selected cameras'", "deleting?(remiRemoval&&ui.sendMode==='Manual'?'Stage removal':remiRemoval?'Remove camera':'Delete camera')");
  replace("Delete selected</button>", "<span data-camera-delete-label>Delete camera</span></button>'+cameraControlTools(d)+'");
  replace("'</span>'+status(d.online)+'<span class=\"hc-controller-pending\" data-controller-pending></span>", "'</span>'+cameraControlCount(d)+status(d.online)+'<span class=\"hc-controller-pending\" data-controller-pending></span>");
  replaceBetween("if(el.dataset.selectCamera){", "if(el.dataset.selectFound){", "");
  replaceBetween("      if(field==='row'){classes.push('hc-num');", "      else if(field==='number'", "      if(field==='row')classes.push('hc-camera-row-gutter');\n");
  replace("{id:'number',label:'Camera number'}", "{id:'controlEnabled',label:'Camera Control Enabled'},{id:'number',label:'Camera number'}");
  replace("    columns.push({id:'control'", "    columns.push({id:'controlEnabled',label:'Camera Control Enabled',width:175});\n    columns.push({id:'control'");
  replace("columns.push({id:'control',label:'Control',width:72});", "columns.push({id:'control',label:'Control',width:104},{id:'cameraEnabled',label:'Camera Enabled',width:236},{id:'priority',label:'Priority',width:190},{id:'recording',label:'Recording',width:96},{id:'cameraStatus',label:'Status',width:200});");
  replace("else if(field==='control')content=status(camera.online);", "else if(field==='control')content=status(camera.online);\n      else if(field==='cameraEnabled')content=cameraEnabledCell(camera);\n      else if(field==='priority')content=cameraPriorityCell(camera);\n      else if(field==='recording')content=cameraRecordingCell(camera.id);\n      else if(field==='cameraStatus')content=cameraStatusCell(camera.id);");
  replace("      else if(field==='number'||field==='name')", "      else if(field==='controlEnabled'){classes.push('hc-check');content=cameraControlCell(camera);}\n      else if(isAssignmentField(field)){if(field.startsWith('remi:'))classes.push('hc-check');content=assignmentCell(camera,field,deviceId);}\n      else if(field==='number'||field==='name')");
  replace("    function cell(camera,column,index){", "    function cell(camera,column){\n      if(column.placeholder)return '<td class=\"hc-empty-axis\" aria-hidden=\"true\"></td>';\n      if(column.tool)return removeCell(camera,column);");
  replaceBetween("    return header+'<tbody>'+rows.map((camera,index)=>{", "\n  }\n  function renderCameras", `    if(cameraSheetView(deviceId)==='columns')return flippedCameraGrid(rows,columns,deviceId,cell);
    return header+'<tbody>'+rows.map(camera=>{
      initializeLensFields(camera);
      return '<tr data-id="'+esc(camera.id)+'"'+(removalStaged(camera)?' class="hc-remove-staged"':'')+'>'+columns.map(column=>cell(camera,column)).join('')+'</tr>';
    }).join('')+'</tbody>';`);
  replace('<table class="hc-grid" data-camera-device=', '<table class="hc-grid" role="grid" data-camera-device=');
  replace("changed=camera.dirty.has(field)", "changed=camera.dirty.has(cameraField(camera,field))||routeChanged(camera,field)");
  replace("attrs=' data-column=\"'+field+'\"'", "attrs=' data-column=\"'+field+'\"'+(field==='row'?' role=\"rowheader\" aria-label=\"Camera '+esc(camera.number)+'\"':' role=\"gridcell\"'+cameraCellPosition(deviceId,camera.id,field))");
  replace("id:'number',label:'#',width:28", "id:'number',label:'#',width:42");
  replace("id:'name',label:'Camera name',width:100", "id:'name',label:'Camera name',width:160");
  replace("id:'connection',label:'Lens connection',width:100", "id:'connection',label:'Lens connection',width:116");
  replace("id:'login',label:'Username',width:96", "id:'login',label:'Username',width:88");
  replace("id:'password',label:'Password',width:114", "id:'password',label:'Password',width:96");
  replace("    if(ui.sendMode==='Auto send')sendItems([item],isLan?'lan':'camera',false,item.isNew?[...item.dirty]:fields);", "    if(ui.sendMode==='Auto send')sendItems([item],isLan?'lan':'camera',false,item.isNew?[...item.dirty]:fields);\n    if(!isLan&&cameraSort(item.device).field===field)renderCameras();");
  replace("  function renderLans(){", "  function renderLans(){syncSummary();renderDeviceSheet();}\n  function renderLegacyLans(){");
  replace("  function emptyRows(cols,start,count=2){return", "  function emptyRows(){return '';}\n  function legacyEmptyRows(cols,start,count=2){return");
  replaceBetween('<div class="hc-formula">', '<div class="hc-scroll">', '');
  replace("<button data-action=\"camera-columns\"", "<button class=\"hc-danger\" data-action=\"clear-device-cameras\" data-id=\"'+d.id+'\"'+(rows.length?'':' disabled')+'>'+icon('eraser')+'Clear all cameras</button><button class=\"hc-danger\" data-action=\"remove-device\" data-id=\"'+d.id+'\" aria-label=\"Remove '+esc(d.name)+' from managed list\">'+icon('trash-2')+'Remove device</button><button data-action=\"camera-columns\"");
  replace("<button data-action=\"camera-columns\" data-id=\"'+d.id+'\">'+icon('columns-3')+'Columns</button>", "");
  replace("<div class=\"hc-column-menu\" data-columns-for=\"'+d.id+'\" hidden>'+cameraColumnMenu(d.id)+'</div></div><div class=\"hc-sheet\">", "'+cameraSelectionStrip(d.id)+'</div><div class=\"hc-sheet\">");
  replace("function setTab(next,save=true){tab=next;", "function setTab(next,save=true){if(next==='discovery')next='devices';tab=next;");
  replace("for(const id of ['devices','discovery','cameras'])", "for(const id of ['devices','setup','cameras','assignment'])");
  replace("if(['devices','discovery','cameras'].includes(data.tab))", "if(['devices','discovery','setup','cameras','assignment'].includes(data.tab))");
  replace("if(!device(id)||!groups||typeof groups!=='object')continue;", "if(!sheetOwner(id)||!groups||typeof groups!=='object')continue;");
  replace("if(device(id)&&Array.isArray(fields))", "if(sheetOwner(id)&&Array.isArray(fields))");
  replace("content=resultMark(camera.result);", "content=resultMark(syncResult(camera));");
  replace("el.innerHTML=resultMark(item.result));", "el.innerHTML=resultMark(syncResult(item)));");
  replace("classList.toggle('hc-changed',item.dirty.has(el.dataset.field)));", "classList.toggle('hc-changed',item.dirty.has(el.dataset.field)||routeChanged(item,el.dataset.field)));");
  replace("if(focusId)root.querySelector('[data-reorder-handle=\"'+focusId+'\"]')?.focus();", "if(focusId)root.querySelector('#hc-'+tab+' [data-reorder-handle=\"'+focusId+'\"]')?.focus();");
  source=source.replaceAll("el.closest('table')===$('lan-grid')", "!!el.closest('table[data-lan-device]')");
  source=source.replaceAll("$('lan-value').textContent=el.value;", "if($('lan-value'))$('lan-value').textContent=el.value;");
  replace("else{const id=item.device;root.querySelector('[data-formula-value=\"'+id+'\"]').textContent=el.value;}", "");
  replace("  function startScan(){\n", "  function startScan(){\n    if(moduleBridge&&!moduleBridge.preview){startLiveScan();return;}\n");
  replace("  function addResults(){", "  function addResults(){if(moduleBridge&&!moduleBridge.preview){void addLiveResults();return;}");
  replace("  function probeIP(){", "  function probeIP(){if(moduleBridge&&!moduleBridge.preview){void probeLiveIP();return;}");
  // A button that is working isn't greyed out: it says what it is doing (setButtonBusy, ui-hubble-controls.js). So Add
  // selected stays as approved, and Refresh all turns its icon while it waits.
  replace("case 'stop-scan':if(scanTimer)", "case 'stop-scan':if(moduleBridge&&!moduleBridge.preview)void moduleBridge.stopScan().catch(error=>toast(error.message));if(scanTimer)");
  replace("case 'refresh-all':action('refresh-all').disabled=true;setTimeout(()=>{action('refresh-all').disabled=false;", "case 'refresh-all':if(moduleBridge&&!moduleBridge.preview){void refreshLive();break;}setButtonBusy(action('refresh-all'),'Refreshing…');setTimeout(()=>{setButtonBusy(action('refresh-all'),'');");
  replace("const isLan=!!el.closest('table[data-lan-device]'),item=(isLan?lans:cameras).find", "persistence='draft';saveSequence++;const isLan=!!el.closest('table[data-lan-device]'),item=(isLan?lans:cameras).find");
  replace("content=inputCell(l,'planned',l.planned,'hc-mono',wan&&l.dhcp)", "content=inputCell(l,'planned',l.planned,'hc-mono',l.readOnly||wan&&l.dhcp)");
  replace("options(wan?['Keep','Edit']:['Keep','Add','Replace'],l.operation)", "options(l.readOnly?['']:wan?['Keep','Edit']:['Keep','Add','Replace'],l.readOnly?'':l.operation)");
  replace("data-field=\"operation\" aria-label=", "data-field=\"operation\"'+(l.readOnly?' disabled':'')+' aria-label=");
  replace("else if(field==='model')content=selectCell(camera,field,['Choose model…','Venice-IP','Alpha-USB','Alpha-IP','Sony FX6','Sony FX9','Sony FR7']);", "else if(field==='model')content=cameraChoiceCell(camera,field);");
  replace("else if(field==='lens')content=selectCell(camera,field,lensModels);", "else if(field==='lens')content=cameraChoiceCell(camera,field);");
  replace("function lensCapabilities(camera){const torque=camera.lens==='ARRI - cforce'||camera.lens==='cmotion cGate',motor=camera.lens==='Tilta - Nucleus-M';", "function lensCapabilities(camera){const editable=camera.lensParamsEditable!==false,torque=editable&&(camera.lens==='ARRI - cforce'||camera.lens==='cmotion cGate'),motor=editable&&camera.lens==='Tilta - Nucleus-M';");
  replace("    if(field.endsWith('Motor'))return p.motor;", "    const axis=lensAxisForField(field);if(axis&&!lensAxisEnabled(camera,axis))return false;\n    if(field.endsWith('Motor'))return p.motor;");
  replaceBetween("  function lensParameters(camera){", "  function cameraGrid(", "");
  replace("      else if(column.summary){classes.push('hc-axis-summary');if(!p.iris)classes.push('hc-axis-inactive');content=esc(axisSummary(camera,column.group));}", "      else if(column.summary){classes.push('hc-axis-summary');if(!lensAxisAvailable(camera))classes.push('hc-axis-inactive');content=lensAxisControl(camera,column.group,!axisGroups(deviceId)[column.group]);}");
  replace("Expand Iris, Zoom or Focus in the sheet headers to edit each axis.", "Expand Iris, Zoom or Focus, then tick Use Iris, Use Zoom or Use Focus for a camera to configure that axis.");
  replace("    const defaults={irisMotor:'3',zoomMotor:'5',focusMotor:'2',irisMin:'1.6',irisMax:'32',irisTorque:'2',zoomTorque:'2',focusTorque:'2',irisDirection:'left',zoomDirection:'left',focusDirection:'left',lensIp:''};\n    for(const [field,value] of Object.entries(defaults))if(camera[field]===undefined)camera[field]=value;", "    // Blank until someone enters a value or the controller reports one.\n    for(const field of ['irisMotor','zoomMotor','focusMotor','irisMin','irisMax','irisTorque','zoomTorque','focusTorque','irisDirection','zoomDirection','focusDirection','lensIp'])if(camera[field]===undefined)camera[field]='';");
  replace("if(axis==='iris'&&p.iris)return camera.irisMin+'–'+camera.irisMax;", "if(axis==='iris'&&p.iris)return camera.irisMin&&camera.irisMax?camera.irisMin+'–'+camera.irisMax:'';");
  replace("if(p.motor)return 'Motor '+camera[axis+'Motor'];", "if(p.motor)return camera[axis+'Motor']?'Motor '+camera[axis+'Motor']:'';");
  replace("if(p.torque)return 'T'+camera[axis+'Torque']+' '+(camera[axis+'Direction']==='left'?'Left':'Right');", "if(p.torque)return camera[axis+'Torque']&&camera[axis+'Direction']?'T'+camera[axis+'Torque']+' '+(camera[axis+'Direction']==='left'?'Left':'Right'):'';");
  // Room for "Swapped" beside the list arrow.
  replace("{id:'irisDirection',label:'Direction',width:85}", "{id:'irisDirection',label:'Direction',width:100}");
  // A Tilta iris has no direction of its own, so its Direction cell stays live and swaps Open and Closed.
  replace("inactive=isLensSetting(field)&&!lensFieldUsed(camera,field);", "inactive=isLensSetting(field)&&!lensFieldUsed(camera,field)&&!irisSwapCell(camera,field);");
  replace("  function valid(item,kind){", "  function valid(item,kind,fields=[]){");
  replace("    if(p.iris&&(!(Number(item.irisMin)>0)||!(Number(item.irisMax)>Number(item.irisMin))))return 'Incomplete';", "    const filled=fields.filter(field=>!lensAxisBeingCleared(item,field));\n    if(filled.some(field=>field==='irisMin'||field==='irisMax')&&!irisRangeValid(item))return 'Incomplete';");
  replace("    if(p.motor){const ids=[item.irisMotor,item.zoomMotor,item.focusMotor];if(ids.some(id=>!/^\\d+$/.test(id)||Number(id)<1)||new Set(ids.map(Number)).size!==3)return 'Incomplete';}", "    const ids=filled.filter(field=>lensAxisForField(field)&&field.endsWith('Motor')).map(field=>item[field]);\n    if(ids.some(id=>!/^\\d+$/.test(id)||Number(id)<1)||new Set(ids.map(Number)).size!==ids.length)return 'Incomplete';\n    for(const axis of new Set(filled.map(lensAxisForField).filter(Boolean)))if(axisDefinitions[axis].some(definition=>lensFieldUsed(item,definition.id)&&!item[definition.id]))return 'Incomplete';");
  replace("if(!isLan&&field==='lens'){initializeLensFields(item);", "if(!isLan&&field==='lens'){delete item.lensParamsEditable;initializeLensFields(item);for(const setting of [...Object.values(axisDefinitions).flatMap(definitions=>definitions.map(definition=>definition.id)),'lensIp','lensPort'])if(lensFieldUsed(item,setting)&&(setting!=='lensPort'||item.lensPort&&item.lensPort!=='None')){item.dirty.add(setting);fields.push(setting);}");
  replace("else if(field==='lens'&&item.lens==='None'){item.lensPort='None';item.dirty.add('lensPort');fields.push('lensPort');}", "else if(field==='lens'&&item.lens==='None'){item.lensPort='None';}");
  replace("selectCell(camera,'usb',['USB · Automatic','USB · FX3A 00421'])", "cameraChoiceCell(camera,'usb')");
  replace("selectCell(camera,'lensPort',camera.lens==='ARRI - cforce'?['None','USB · CAN adapter']:['None','RIO 01 : 1','RIO 01 : 2','RIO 02 : 1','RIO 02 : 2','USB · Serial converter'],!p.port)", "cameraChoiceCell(camera,'lensPort',!p.port)");
  replace("selectCell(camera,field,['1','2','3','4'],inactive)", "cameraChoiceCell(camera,field,inactive)");
  replace("selectCell(camera,field,[{id:'left',label:'Left'},{id:'right',label:'Right'}],inactive)", "cameraChoiceCell(camera,field,inactive)");
  replaceBetween("  root.addEventListener('focusin',event=>{", "  root.addEventListener('input',event=>{", "");
  replace("action('scan').disabled=!$('scan-range').value;syncFilter();renderLans();renderCameras();}", "action('scan').disabled=!$('scan-range').value;syncFilter();if(data.deviceFilter==='all'||devices.some(item=>item.id===data.deviceFilter))$('device-filter').value=data.deviceFilter;renderLans();renderCameras();}");
  replaceBetween("  function commitCell(el){", "  function updateDesign(){", await readFile(path.join(root, 'src/ui-sheet-edits.js'), 'utf8'));
  replace("$('drawer').hidden=true;if(save)remember();}", "$('drawer').hidden=true;refreshCameraSheets();if(save)remember();}");
  replace("if(!el.dataset?.row||el.type==='checkbox')return;", "if(!el.dataset?.row||el.type==='checkbox'||el.closest('table[data-camera-device]'))return;");
  replace("if(el.dataset.row&&el.dataset.field)commitCell(el);", "if(el.dataset.row&&el.dataset.field&&!el.closest('table[data-camera-device]'))commitCell(el);");
  replaceBetween("  function cameraColumnSections(){", "  function hiddenCameraColumns", "  function cameraColumnSections(){return cameraSheetSections();}\n");
  replace("function cameraColumnVisible(id,field){return !hiddenCameraColumns(id).has(field);}", "function cameraColumnVisible(id,field){return cameraFieldVisible(id,field);}");
  replace("<div class=\"hc-sheet-tabs\"><span class=\"hc-sheet-tab\">'+esc(d.name)+' cameras</span><span class=\"hc-sheet-caption\">'+esc(d.alias||d.base)+'</span></div>", "");
  replace("<div class=\"hc-controller-bottom\"><span>Camera &amp; lens settings</span><span data-connection-note>'+esc(connectionNote(d))+'</span></div>", "<span class=\"hc-visually-hidden\" data-connection-note>'+esc(connectionNote(d))+'</span>");
  // A controller's camera count is set with a number box rather than added one row at a time.
  replace("<select data-new-camera=\"'+d.id+'\" aria-label=\"Add camera to '+esc(d.name)+'\"><option value=\"\">+ Add camera…</option><option value=\"Venice-IP\">Sony · Venice-IP</option><option value=\"Alpha-USB\">Sony · Alpha-USB</option><option value=\"Alpha-IP\">Sony · Alpha-IP</option><option value=\"Choose model…\">Blank camera row</option></select>", "'+cameraCountControl(d.id)+'");
  replace("if(Array.isArray(data.deviceOrder))", "restoreCameraSheets(data);if(Array.isArray(data.deviceOrder))");
  const hooks = (await Promise.all(['src/ui-hubble-controls.js','src/ui-firmware.js','src/ui-camera-control.js','src/ui-device-workflows.js','src/ui-camera-grid-layout.js','src/ui-camera-sheets.js','src/ui-camera-sorting.js','src/ui-backend-hooks.js','src/ui-remi-workflows.js','src/ui-lens-axes.js','src/ui-camera-choices.js','src/ui-sheet-history.js','src/ui-camera-workbook.js','src/ui-camera-assignment.js','src/ui-camera-enabled.js','src/ui-camera-priority.js','src/ui-rig.js','src/ui-device-sheet.js','src/ui-setup-mode.js','src/ui-dropdowns.js','src/ui-camera-count.js','src/ui-camera-clear.js','src/ui-text-size.js','src/ui-saved-lists.js','src/ui-defaults.js','src/ui-master.js','src/ui-blank-devices.js','src/ui-prep-assign.js','src/ui-number-conflicts.js','src/ui-device-grid.js','src/ui-device-swap.js','src/ui-sheet-zoom.js','src/ui-defaults-grid.js','src/ui-feedback-defaults.js','src/ui-setup-guide.js','src/ui-plan-follow.js','src/ui-projects.js','src/ui-panel-settings.js','src/ui-panel-presets.js','src/ui-support-capture.js','src/ui-part-window.js','src/ui-guide-layout.js'].map(file=>readFile(path.join(root,file),'utf8')))).join('\n');
  replace("  syncFilter();renderLans();renderCameras();setTab('cameras',false);restore(window.openai?.widgetState);", hooks + "\n  initializeDeviceWorkflow();initializeFirmwareTab();syncFilter();renderLans();renderCameras();setTab('devices',false);restore(window.openai?.widgetState);\n  if(moduleBridge)void initializeBackend();else root.hidden=false;");
  const imports = [
    "import { createSpreadsheetContextMenu, MODULE_SPREADSHEET_HISTORY_FEATURE, mountSpreadsheetControls, mountSpreadsheetColumnGroup, mountSpreadsheetResize, mountSpreadsheetColumnEditor, mountSpreadsheetViewport, spreadsheetColumnSectionsSupported, spreadsheetCellStatesSupported, spreadsheetLanesSupported, spreadsheetLaneCell, mountSpreadsheetLaneHeading, SPREADSHEET_LANE_ATTRIBUTES } from '@hubble/module-sdk/spreadsheet-controls';",
    "import { columnSectionItems, sectionItemId, withSectionVisibility, withShownWhenCollapsed } from './column-sections-model.js';",
    "import { cameraChoiceKey } from './choice-context.js';",
    "import { cyanviewCameraModels } from './camera-models.js';",
    "import { PresentationLedger } from './presentation-ledger.js';",
    "import { lensConnectionShown, lensConnectionTarget, lensConnectionValue, portLabel } from './lens-connection.js';",
    "import { nextSetupGuideProgress, parseSetupGuideProgress, setupGuideStartsItself, setupGuideSteps } from './setup-guide-model.js';",
    "import { addressPatternProblem, deviceKinds, deviceNumber, fillAddress, fillName, firstNumberIn, highestNumber, initialDefaults, numberFromName, validateDefaults } from './defaults-model.js';",
    "import { same as samePlanValue } from './plan-merge.js';",
    "import { windowParts, windowPartOfTab, windowPartTabs } from './window-parts.js';",
    "import { confirm as hubbleConfirm, mountMeter as hubbleMeter, mountSegmented as hubbleSegmented, mountStepper as hubbleStepper, mountSwitch as hubbleSwitch, showToast as hubbleToast } from '@hubble/module-sdk/controls';",
    "import { mountSlider as hubbleSlider } from '@hubble/module-sdk/slider-controls';",
    "import { SECTIONS as PANEL_SECTIONS, SETTINGS as PANEL_SETTINGS, SETTING_BY_ID as PANEL_SETTING_BY_ID, choicesFor as panelChoicesFor, copyPlan as panelCopyPlan, encodeValue as panelEncodeValue, firmwareFamily as panelFirmwareFamily, presetPlan as panelPresetPlan, presetValues as panelPresetValues, readSetting as panelReadSetting, unreportedKey as panelUnreportedKey } from './panel-settings/model.js';",
    "import { stopReasonText as captureStopReasonText } from './support-capture/protocol.js';",
  ].join('\n');
  await writeFile(path.join(root, 'src/ui-controller.js'), imports + '\n' + source);
  // The approved stylesheet stays as approved as well (test/backend.test.ts checks it), so what must change in it is
  // changed here, in the copy the page loads (src/approved-ui-adapted.css). Its rules that draw a button stand aside for
  // a button Hubble draws (data-hubble-button, module-buttons-v1): each applies under .own-buttons, which frontend.ts sets
  // on a Hubble that doesn't draw them, or to a button that says no kind. Its mark for a changed cell stands aside on a
  // sheet whose cell states Hubble draws (data-cv-states, module-spreadsheet-cell-states-v1). :where() keeps each rule's
  // earlier weight, so every later rule that overrides one of these still does.
  let css = await readFile(path.join(root, 'src/approved-ui.css'), 'utf8');
  const restyle = (before, after) => {
    if (css.split(before).length !== 2) throw new Error('Approved stylesheet adapter no longer matches: ' + before.slice(0, 70));
    css = css.replace(before, after);
  };
  const own = ':where(.own-buttons *, :not([data-hubble-button]))', ownStates = ':where(:not([data-cv-states] *))';
  restyle('#cyanview-design :is(button, input, select) { font: inherit; color: inherit; }', '#cyanview-design :is(button' + own + ', input, select) { font: inherit; color: inherit; }');
  restyle('#cyanview-design button { display: inline-flex;', '#cyanview-design button' + own + ' { display: inline-flex;');
  restyle('#cyanview-design button:hover:not(:disabled) { background: var(--hc-hover); }', '#cyanview-design button:hover:not(:disabled)' + own + ' { background: var(--hc-hover); }');
  restyle('#cyanview-design button:disabled { opacity: .43; cursor: default; }', '#cyanview-design button:disabled' + own + ' { opacity: .43; cursor: default; }');
  restyle('#cyanview-design .hc-button { background', '#cyanview-design .hc-button' + own + ' { background');
  restyle('#cyanview-design .hc-primary { background', '#cyanview-design .hc-primary' + own + ' { background');
  restyle('#cyanview-design .hc-primary:hover:not(:disabled) { background', '#cyanview-design .hc-primary:hover:not(:disabled)' + own + ' { background');
  restyle('#cyanview-design .hc-danger { color: var(--hc-red); }', '#cyanview-design .hc-danger' + own + ' { color: var(--hc-red); }');
  restyle('#cyanview-design .hc-controller-tools button { font-size: 11px; padding: 4px 6px; }', '#cyanview-design .hc-controller-tools button' + own + ' { font-size: 11px; padding: 4px 6px; }');
  restyle('  #cyanview-design .hc-module-header button { font-size: 11px; padding: 5px; }', '  #cyanview-design .hc-module-header button' + own + ' { font-size: 11px; padding: 5px; }');
  restyle('#cyanview-design .hc-grid td.hc-changed { background: var(--hc-pending); position: relative; }', '#cyanview-design .hc-grid td.hc-changed' + ownStates + ' { background: var(--hc-pending); position: relative; }');
  restyle("#cyanview-design .hc-grid td.hc-changed::after { content: '';", "#cyanview-design .hc-grid td.hc-changed" + ownStates + "::after { content: '';");
  await writeFile(path.join(root, 'src/approved-ui-adapted.css'), '/* Written by tools/adapt-ui.mjs from approved-ui.css, which stays as approved. Change that file or the adapter, not this one. */\n' + css);
}
