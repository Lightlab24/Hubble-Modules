import { createSpreadsheetContextMenu, prepareSpreadsheetRuntime, mountSpreadsheetControls, mountSpreadsheetColumnGroup, mountSpreadsheetReorder, mountSpreadsheetResize, mountSpreadsheetColumnEditor, mountSpreadsheetViewport, seedSpreadsheetZoom, mountSpreadsheetToolbar, spreadsheetLaneCell, mountSpreadsheetLaneHeading, SPREADSHEET_LANE_ATTRIBUTES } from '@hubble/module-sdk/spreadsheet-controls';
import { columnSectionItems, sectionItemId, withSectionVisibility, withShownWhenCollapsed } from './column-sections-model.js';
import { cameraChoiceKey } from './choice-context.js';
import { cyanviewCameraModels } from './camera-models.js';
import { PresentationLedger } from './presentation-ledger.js';
import { lensConnectionShown, lensConnectionTarget, lensConnectionValue, portLabel } from './lens-connection.js';
import { nextSetupGuideProgress, parseSetupGuideProgress, setupGuideStartsItself, setupGuideSteps } from './setup-guide-model.js';
import { addressPatternProblem, deviceKinds, deviceNumber, fillAddress, fillName, firstNumberIn, highestNumber, initialDefaults, numberFromName, validateDefaults } from './defaults-model.js';
import { same as samePlanValue } from './plan-merge.js';
import { windowParts, windowPartOfTab, windowPartTabs } from './window-parts.js';
import { confirm as hubbleConfirm, mountMeter as hubbleMeter, mountSegmented as hubbleSegmented, mountStepper as hubbleStepper, mountSwitch as hubbleSwitch, showToast as hubbleToast } from '@hubble/module-sdk/controls';
import { mountDialog, mountMenu, mountPopover, mountSidePanel, sheetChoicesValue, sheetChosenValues } from '@hubble/module-sdk/page-kit';
import { mountSlider as hubbleSlider } from '@hubble/module-sdk/slider-controls';
import { SECTIONS as PANEL_SECTIONS, SETTINGS as PANEL_SETTINGS, SETTING_BY_ID as PANEL_SETTING_BY_ID, choicesFor as panelChoicesFor, copyPlan as panelCopyPlan, encodeValue as panelEncodeValue, firmwareFamily as panelFirmwareFamily, presetPlan as panelPresetPlan, presetValues as panelPresetValues, readSetting as panelReadSetting, unreportedKey as panelUnreportedKey } from './panel-settings/model.js';
import { stopReasonText as captureStopReasonText } from './support-capture/protocol.js';
// Hubble's sheet runtime starts loading now, so each sheet is drawn at its kept zoom from its first frame.
prepareSpreadsheetRuntime();
(() => {
  const root=document.getElementById('cyanview-design'); if(!root)return;
  const moduleBridge=globalThis.cyanviewModuleBridge;
  if(moduleBridge)root.hidden=true;
  let persistence='saved',saveSequence=0,capturingUiState=false;
  const $=role=>root.querySelector('[data-role="'+role+'"]');
  const action=name=>root.querySelector('[data-action="'+name+'"]');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // A cell of a sheet Hubble draws (the page kit's sheet) holds its value as text. An empty one holds Hubble's empty mark,
  // which Hubble draws as its dash and names Empty; the page never types a dash itself.
  const sheetText=v=>{const text=String(v??'');return text===''?'<span data-hubble-cell-empty></span>':esc(text);};
  const icon=name=>'<i data-lucide="'+name+'" class="hc-icon" aria-hidden="true"></i>';
  const icons=()=>{if(globalThis.lucide)globalThis.lucide.createIcons({attrs:{width:15,height:15}});};
  const ui={density:'Comfortable',networkAdvanced:false,cameraCredentials:true,lensColumns:true,cameraCore:true,serials:false,sendMode:'Manual'};
  const lensModels=['None','DC Motors','B4 Generic','B4 Fuji','Canon Remote','Cyan Motors','Tilta - Nucleus-M','Tilta - Nucleus-M II','Tilta - Nano-II','ARRI - cforce','DJI - Ronin CAN','cmotion cGate'];
  const devices = [
    { id:'rcp1', name:'RCP 01', kind:'RCP', serial:'CY-RCP-10-54', base:'10.192.10.54', alias:'10.20.101.200', online:true },
    { id:'rcp2', name:'RCP 02', kind:'RCP', serial:'CY-RCP-10-55', base:'10.192.10.55', alias:'', online:true },
    { id:'rio1', name:'RIO 01', kind:'RIO', serial:'CY-RIO-54-19', base:'10.192.54.19', alias:'10.20.100.13', online:true },
    { id:'rio2', name:'RIO 02', kind:'RIO', serial:'CY-RIO-90-153', base:'10.192.90.153', alias:'10.20.101.108', online:true },
    { id:'rio3', name:'RIO 03', kind:'RIO', serial:'CY-RIO-24-87', base:'10.192.24.87', alias:'10.20.101.110', online:false },
  ];
  let lans = [
    { id:'lan1', device:'rcp1', type:'LAN', iface:'LAN1', current:'10.20.101.200/16', planned:'10.20.101.200/16', operation:'Keep', result:'In sync', dhcp:false, gateway:'', dns1:'', dns2:'' },
    { id:'lan2', device:'rcp2', type:'LAN', iface:'LAN1', current:'', planned:'10.20.101.201/16', operation:'Add', result:'Pending', dhcp:false, gateway:'', dns1:'', dns2:'' },
    { id:'lan3', device:'rio1', type:'LAN', iface:'LAN1', current:'10.20.100.13/16', planned:'10.20.101.106/16', operation:'Replace', result:'Pending', dhcp:false, gateway:'', dns1:'', dns2:'' },
    { id:'lan4', device:'rio2', type:'LAN', iface:'LAN1', current:'10.20.101.108/16', planned:'10.20.101.108/16', operation:'Keep', result:'In sync', dhcp:false, gateway:'', dns1:'', dns2:'' },
    { id:'lan5', device:'rio3', type:'LAN', iface:'LAN1', current:'10.20.101.110/16', planned:'10.20.101.110/16', operation:'Keep', result:'Last seen', dhcp:false, gateway:'', dns1:'', dns2:'' },
    { id:'wan1', device:'rio2', type:'WAN', iface:'LAN1', current:'DHCP', planned:'DHCP', operation:'Keep', result:'In sync', dhcp:true, gateway:'', dns1:'', dns2:'' },
  ];
  let cameras = [
    { id:'cam1', device:'rcp1', number:'1', name:'Venice 2 — tight', model:'Venice-IP', ip:'10.20.100.101', lens:'B4 Generic', lensPort:'RIO 01 : 1', online:true, pending:false, result:'In sync', port:'80', login:'admin', password:'demo' },
    { id:'cam2', device:'rcp1', number:'2', name:'Venice 2 — wide', model:'Venice-IP', ip:'10.20.100.102', lens:'B4 Generic', lensPort:'RIO 01 : 2', online:true, pending:true, result:'Pending', port:'80', login:'admin', password:'demo' },
    { id:'cam3', device:'rcp1', number:'3', name:'Venice 2 — handheld', model:'Venice-IP', ip:'10.20.100.103', lens:'None', lensPort:'None', online:true, pending:false, result:'In sync', port:'80', login:'admin', password:'demo' },
    { id:'cam4', device:'rcp2', number:'1', name:'Venice 2 — tight', model:'Venice-IP', ip:'10.20.100.101', lens:'None', lensPort:'None', online:true, pending:false, result:'In sync', port:'80', login:'admin', password:'demo' },
    { id:'cam5', device:'rcp2', number:'2', name:'Venice 2 — wide', model:'Venice-IP', ip:'10.20.100.102', lens:'None', lensPort:'None', online:true, pending:false, result:'In sync', port:'80', login:'admin', password:'demo' },
    { id:'cam6', device:'rio1', number:'11', name:'FX3 — remote', model:'Alpha-USB', ip:'', lens:'B4 Generic', lensPort:'RIO 01 : 1', online:false, pending:false, result:'In sync', port:'', login:'', password:'' },
    { id:'cam7', device:'rio2', number:'9', name:'FX3 — lens test', model:'Alpha-USB', ip:'', lens:'B4 Generic', lensPort:'RIO 02 : 1', online:false, pending:false, result:'In sync', port:'', login:'', password:'' },
    { id:'cam8', device:'rcp1', number:'4', name:'Venice 2 — reverse', model:'Venice-IP', ip:'10.20.100.104', lens:'None', lensPort:'None', online:true, pending:false, result:'In sync', port:'80', login:'admin', password:'demo' },
  ];

  let tab='cameras',results=[],scanTimer=null,reviewItems=[];
  const openControllers=new Set(['rcp1']);
  let deviceOrder=devices.map(d=>d.id),draggedDevice=null;
  const orderedDevices=()=>[...deviceOrder.map(id=>devices.find(d=>d.id===id)).filter(Boolean),...devices.filter(d=>!deviceOrder.includes(d.id))];
  const selectedResults=new Set();
  const cellSelections=new Map();
  const device=id=>devices.find(d=>d.id===id);
  const options=(list,current)=>list.map(v=>'<option value="'+esc(typeof v==='string'?v:v.id)+'"'+((typeof v==='string'?v:v.id)===current?' selected':'')+'>'+esc(typeof v==='string'?v:v.label)+'</option>').join('');
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  // Null means nothing has answered yet, which isn't the same as Offline.
  const connectionText=online=>online==null?'Not checked':online?'Online':'Offline';
  // A dot and words, drawn by Hubble: green when it answers, grey when it doesn't, as installed (owner decision 15),
  // and grey with no tone when nothing has answered yet. Hubble's dot is still when healthy, breathing only while busy
  // (decision 31).
  const status=online=>'<span class="hc-status '+(online==null?'hc-unchecked':online?'hc-online':'hc-offline')+'" data-hubble-status'+(online==null?' data-hubble-tip="Nothing has reported this yet."':' data-tone="'+(online?'healthy':'off')+'"')+'>'+connectionText(online)+'</span>';
  // The result Pending is a change not sent, so it reads Not sent. A change that waits for its controller to come back reads
  // Pending, the word of Hubble's tag in the row's cells for it (owner decision 61): the saved result Offline · unsent, and
  // Offline · waiting, which the camera's Sync column gives it (syncResult). Neither is the result Pending.
  const resultWords=result=>result==='Pending'?'Not sent':result==='Queued'?'Sends next':result==='Offline · unsent'||result==='Offline · waiting'?'Pending':result;
  // What became of a change, as Hubble's tag: Not sent while it waits, a tick's green once the device has it, red when it can't go.
  const resultTone=result=>result==='Verified'?'healthy':['No controller','No Master RCP'].includes(result)?'attention':['Sending','Verifying','Queued','Pending'].includes(result)?'not-sent':['Invalid IP','Incomplete','Offline · unsent'].includes(result)?'failure':'';
  // A result in a tone is Hubble's tag straight in the cell, centred in the row at every text size. One with no tone ("In
  // sync", "Error") is the cell's own words, which Hubble draws in a read-only cell's grey at the sheet's size, and a cell
  // with nothing to say holds Hubble's empty dash (the page kit's words in a cell).
  const resultMark=result=>{const tone=resultTone(result),words=esc(resultWords(result));return tone?'<span data-hubble-tag data-tone="'+tone+'">'+words+'</span>':words&&words!=='—'?words:'<span data-hubble-cell-empty></span>';};
  lans.forEach(l=>{l.pending=l.result==='Pending';l.dirty=new Set(l.pending?['planned']:[]);l.revision=0;l.jobs=0;});
  cameras.forEach(c=>{c.dirty=new Set(c.pending?['name']:[]);c.revision=0;c.jobs=0;});
  const pendingLans=()=>lans.filter(l=>l.pending);
  const pendingCameras=id=>cameras.filter(c=>c.pending&&c.device!==''&&(!id||c.device===id));
  // A message about what was just done is Hubble's toast: a pill for news, the failure card for a refusal or a failure.
  // `undo` puts back what the message is about: the pill then carries Undo, and ⌘Z runs it while it shows.
  function toast(message,{undo,detail}={}){
    const failed=/couldn’t|could not|can’t|cannot|^not |^no |^there is no|^nothing was|failed|refused|error|invalid|is offline|unavailable|didn’t|wasn’t/i.test(String(message));
    void hubbleToast({...(failed?{kind:'failure'}:{}),title:String(message),...(detail?{message:detail}:{}),...(undo?{undo}:{})});
  }
  let lastSavedPrivateContent='';
  function remember(){
    try{const snapshot={modelContent:{activeTab:tab,layout:'Fleet LAN sheet',cameraOrganization:'Expandable spreadsheet per RCP/RIO',sendMode:ui.sendMode,sendModeScope:'Camera/lens and LAN',density:ui.density,lensColumns:ui.lensColumns,deviceOrder:orderedDevices().slice(0,16).map(d=>d.name),lensPresentation:'Inline Iris, Zoom and Focus column groups',axisGroups:axisGroups('rcp1'),reordering:'Drag handles with Alt+Up/Down keyboard support',columnVisibility:'Individual column checkboxes per sheet',hiddenCameraColumns:[...hiddenCameraColumns('rcp1')],hiddenLanColumns:[...hiddenLanColumns],remiSharing:'Managed camera sources'},privateContent:{revision:6,hiddenCameraColumnsByDevice:Object.fromEntries(Object.entries(hiddenCameraColumnsByDevice).map(([id,fields])=>[id,[...fields]])),hiddenLanColumns:[...hiddenLanColumns],tab,ui:{...ui},axisGroupsByDevice:JSON.parse(JSON.stringify(axisGroupsByDevice)),deviceOrder:orderedDevices().map(d=>d.id),openControllers:[...openControllers],cameraSortByDevice:JSON.parse(JSON.stringify(cameraSortByDevice)),cameraLayouts:saveCameraLayouts(),cameraSheetsByDevice:saveCameraSheets(),remiDrafts:saveRemiDrafts(),remiView:saveRemiView(),scanRange:$('scan-range').value,deviceFilter:$('device-filter').value}};lastSavedPrivateContent=JSON.stringify(snapshot.privateContent);if(capturingUiState)return snapshot;if(moduleBridge){return persistPlan(snapshot);}const p=window.openai?.setWidgetState?.(snapshot);if(p?.catch)p.catch(()=>{});}catch{}
  }
  function syncFilter(){const select=$('device-filter'),old=select.value;select.innerHTML='<option value="all">All devices</option>'+options(orderedDevices().map(d=>({id:d.id,label:d.name+' · '+d.serial})),old);select.value=devices.some(d=>d.id===old)?old:'all';}
  function syncOrganization(){
    const ordered=orderedDevices(),allOpen=ordered.length>0&&ordered.every(d=>openControllers.has(d.id)),button=action('toggle-all-controllers');
    if(!button)return;
    setText(button.querySelector('[data-role="expand-all-label"]'),allOpen?'Collapse all':'Expand all');
    button.disabled=!ordered.length;
    setAttr(button,'aria-label',(allOpen?'Collapse':'Expand')+' all device spreadsheets');
  }
  function setOrder(ids,focusId=null){
    const known=new Set(devices.map(d=>d.id));deviceOrder=[...new Set(ids.filter(id=>known.has(id)))];devices.forEach(d=>{if(!deviceOrder.includes(d.id))deviceOrder.push(d.id);});
    const list=$('controllers');
    deviceOrder.forEach(id=>{const section=root.querySelector('[data-controller="'+id+'"]');if(section)list.append(section);});
    syncFilter();renderLans();syncOrganization();remember();
    if(focusId)root.querySelector('#hc-'+tab+' [data-reorder-handle="'+focusId+'"]')?.focus();
  }
  function moveDevice(id,direction){
    const ids=orderedDevices().map(d=>d.id),index=ids.indexOf(id),target=index+(direction==='up'?-1:1);
    if(index<0||target<0||target>=ids.length)return;
    [ids[index],ids[target]]=[ids[target],ids[index]];setOrder(ids,id);
  }
  function dropDevice(id,target,after){
    if(!id||id===target)return;
    const ids=orderedDevices().map(d=>d.id).filter(value=>value!==id),index=ids.indexOf(target);if(index<0)return;
    ids.splice(index+(after?1:0),0,id);setOrder(ids,id);
  }
  function clearDrag(){draggedDevice=null;root.querySelectorAll('[data-drop],[data-dragging]').forEach(el=>{delete el.dataset.drop;delete el.dataset.dragging;});}
  function syncSummary(){
    const nl=pendingLans().length,nc=pendingCameras().length,inFlight=[...lans,...cameras].filter(i=>i.jobs>0).length;
    setTabCount(root.querySelector('#hc-tab-devices'),devices.length);
    // What the header's status says: how many of the controllers answer. The dot is green only when every one does;
    // none at all is off, not healthy.
    const online=devices.filter(d=>d.online).length,live=$('live-summary');
    setText(live,online+' of '+devices.length+(devices.length===1?' device online':' devices online')+uncheckedCount(devices,' · '));
    setAttr(live,'data-tone',!devices.length?'off':online===devices.length?'healthy':'attention');
    // The installed module's look (owner decision 15): grey words, and a still dot in the tone's colour. Hubble's status
    // colours attention's words amber; its dot is still when healthy, breathing only while busy (decision 31).
    setAttr(live,'data-hubble-own',"The controllers' count keeps the installed module's look (owner decision 15): grey words, and a still dot in the state's colour");
    const waiting=inFlight?inFlight+' sending · '+Math.max(0,nl+nc-inFlight)+' not sent':nl+nc?(nl+nc)+((nl+nc)===1?' change':' changes')+' not sent':'All changes verified';
    setText($('pending-summary'),waiting);
    setAttr($('pending-summary'),'data-tone',nl+nc?'attention':null);
    setText($('saved-label'),(moduleBridge?.preview||!moduleBridge?'Sample data · ':persistence==='saving'?'Saving… · ':persistence==='failed'?'Changes not saved · ':persistence==='draft'?'Unsaved edits · ':moduleBridge.simulated?'Simulated · ':'Workspace saved · ')+ui.sendMode);
    setAttr($('saved-label'),'data-tone',persistence==='failed'?'failure':null);
    action('add-lan').disabled=!devices.length;
    sendModeControl?.refresh();
    devices.forEach(d=>{
      const group=root.querySelector('[data-controller="'+d.id+'"]');if(!group)return;
      const pending=pendingCameras(d.id).length;
      group.querySelector('[data-controller-pending]').textContent=pending?pending+' not sent':'';
      const b=group.querySelector('[data-action="send-controller"]');b.disabled=!pending||cameras.some(c=>c.device===d.id&&c.jobs>0);setAttr(b,'data-hubble-count',pending);
      syncCameraDeleteButton(group);
    });
    syncOrganization();syncDeviceControls();scheduleSetupGuide();
  }
  // Send mode is Hubble's segmented choice in the header.
  let sendModeControl=null;
  function setSendMode(mode){if(ui.sendMode===mode)return;ui.sendMode=mode;syncSummary();toast(ui.sendMode==='Auto send'?'Auto send enabled · existing edits remain staged':'Manual mode · use Send changes');remember();}
  void hubbleSegmented({root:root.querySelector('[data-slot="send-mode"]'),label:'Send mode',layout:'inline',getState:()=>({value:ui.sendMode,options:[{value:'Manual',label:'Manual'},{value:'Auto send',label:'Auto send'}]}),onValueChange:setSendMode}).then(mounted=>{sendModeControl=mounted;});
  function paintItem(item){
    root.querySelectorAll('[data-sync-id="'+item.id+'"]').forEach(el=>el.innerHTML=resultMark(syncResult(item)));
    const row=root.querySelector('tr[data-id="'+item.id+'"]');
    if(row)row.querySelectorAll('[data-field]').forEach(el=>el.closest('td').classList.toggle('hc-changed',item.dirty.has(el.dataset.field)||routeChanged(item,el.dataset.field)));
    if(item.deleting&&row)row.querySelectorAll('[data-field]').forEach(el=>el.toggleAttribute('data-cv-off',true));
    paintCameraColumn(item);
    paintIrisSwap(item);
    syncSummary();icons();
  }
  // A camera sheet's cell holds its value as text, and Hubble's editor opens over it to type in (the page kit's sheet).
  // `data-row` and `data-field` say which camera and setting it is, and `data-cv-off` that it can't be changed now.
  function inputCell(row,key,value,cls='',disabled=false){return '<span class="cv-cell-value'+(cls?' '+cls:'')+'" data-row="'+esc(row.id)+'" data-field="'+key+'"'+(disabled||row.deleting?' data-cv-off':'')+'>'+(disabled?'':sheetText(value))+'</span>';}
  // A column that stays put when the sheet scrolls sideways: Hubble keeps it there and the active cell clear of it.
  function frozenMark(column){return ' style="left:'+column.frozen+'px;--hubble-frozen-left:'+column.frozen+'px" data-hubble-frozen'+(column.edge?'="edge"':'');}
  const hiddenCameraColumnsByDevice={};
  let hiddenLanColumns=new Set(['dhcp','gateway','dns1','dns2']);
  const lanColumnDefinitions=[
    {id:'device',label:'Device',width:124},{id:'status',label:'Status',width:76},{id:'iface',label:'Interface',width:83},
    {id:'current',label:'Current address',width:144},{id:'planned',label:'Planned address',width:144},{id:'operation',label:'Operation',width:93},
    {id:'sync',label:'Sync',width:90},{id:'dhcp',label:'DHCP',width:58},{id:'gateway',label:'Gateway',width:135},{id:'dns1',label:'DNS 1',width:135},{id:'dns2',label:'DNS 2',width:135},
  ];
  function cameraColumnSections(){return cameraSheetSections();}
  function hiddenCameraColumns(id){return hiddenCameraColumnsByDevice[id]||(hiddenCameraColumnsByDevice[id]=new Set());}
  function cameraColumnVisible(id,field){return cameraFieldVisible(id,field);}
  function restoreColumnVisibility(data){
    const known=new Set(cameraColumnSections().flatMap(section=>section.fields.map(field=>field.id)));
    if(data.hiddenCameraColumnsByDevice&&typeof data.hiddenCameraColumnsByDevice==='object'){
      for(const [id,fields] of Object.entries(data.hiddenCameraColumnsByDevice))if(sheetOwner(id)&&Array.isArray(fields))hiddenCameraColumnsByDevice[id]=new Set(fields.filter(field=>known.has(field)));
    }else if(data.revision<6){
      devices.forEach(d=>{
        const hidden=hiddenCameraColumns(d.id);
        if(!ui.cameraCore)['model','ip','control'].forEach(field=>hidden.add(field));
        if(!ui.cameraCredentials)['port','login','password'].forEach(field=>hidden.add(field));
        if(!ui.lensColumns)['lens','connection',...Object.values(axisDefinitions).flatMap(fields=>fields.map(field=>field.id))].forEach(field=>hidden.add(field));
      });
    }
    if(Array.isArray(data.hiddenLanColumns)){const knownLan=new Set(lanColumnDefinitions.map(field=>field.id));hiddenLanColumns=new Set(data.hiddenLanColumns.filter(field=>knownLan.has(field)));}
    else if(data.revision<6)hiddenLanColumns=ui.networkAdvanced?new Set():new Set(['dhcp','gateway','dns1','dns2']);
  }
  function renderLans(){syncSummary();renderDeviceSheet();}
  const axisGroupsByDevice={};
  const axisDefinitions={
    iris:[{id:'irisMotor',label:'Motor ID',width:66},{id:'irisMin',label:'Open',width:65},{id:'irisMax',label:'Closed',width:65},{id:'irisTorque',label:'Torque',width:65},{id:'irisDirection',label:'Direction',width:100}],
    zoom:[{id:'zoomMotor',label:'Motor ID',width:66},{id:'zoomTorque',label:'Torque',width:65},{id:'zoomDirection',label:'Direction',width:85}],
    focus:[{id:'focusMotor',label:'Motor ID',width:66},{id:'focusTorque',label:'Torque',width:65},{id:'focusDirection',label:'Direction',width:85}],
  };
  const axisName=axis=>axis[0].toUpperCase()+axis.slice(1);
  function axisGroups(deviceId){return axisGroupsByDevice[deviceId]||(axisGroupsByDevice[deviceId]={iris:false,zoom:false,focus:false});}
  function initializeLensFields(camera){
    // Blank until someone enters a value or the controller reports one.
    for(const field of ['irisMotor','zoomMotor','focusMotor','irisMin','irisMax','irisTorque','zoomTorque','focusTorque','irisDirection','zoomDirection','focusDirection','lensIp'])if(camera[field]===undefined)camera[field]='';
  }
  function lensCapabilities(camera){const editable=camera.lensParamsEditable!==false,torque=editable&&(camera.lens==='ARRI - cforce'||camera.lens==='cmotion cGate'),motor=editable&&camera.lens==='Tilta - Nucleus-M';return {torque,direction:torque,motor,iris:torque||motor,ip:camera.lens==='cmotion cGate',port:camera.lens!=='None'&&camera.lens!=='cmotion cGate'};}
  function lensFieldUsed(camera,field){
    const p=lensCapabilities(camera);
    if(field==='lensIp')return p.ip;if(field==='lensPort')return p.port;
    const axis=lensAxisForField(field);if(axis&&!lensAxisEnabled(camera,axis))return false;
    if(field.endsWith('Motor'))return p.motor;
    if(field.endsWith('Torque'))return p.torque;
    if(field.endsWith('Direction'))return p.direction;
    if(field==='irisMin'||field==='irisMax')return p.iris;
    return true;
  }
  function isLensSetting(field){return ['lensIp','lensPort','irisMin','irisMax'].includes(field)||/^(iris|zoom|focus)(Motor|Torque|Direction)$/.test(field);}
  function axisSummary(camera,axis){
    const p=lensCapabilities(camera);
    if(axis==='iris'&&p.iris)return camera.irisMin&&camera.irisMax?camera.irisMin+'–'+camera.irisMax:'';
    if(p.motor)return camera[axis+'Motor']?'Motor '+camera[axis+'Motor']:'';
    if(p.torque)return camera[axis+'Torque']&&camera[axis+'Direction']?'T'+camera[axis+'Torque']+' '+(camera[axis+'Direction']==='left'?'Left':'Right'):'';
    return '';
  }
  // # is wide enough for Hubble's heading with its sort arrow, and Priority for its heading's All Camera | Post switch.
  function cameraGrid(rows,deviceId){rows=sortCameraRows(rows,deviceId);
    let columns=[{id:'row',label:'',width:26,frozen:0},{id:'number',label:'#',width:52,frozen:50},{id:'name',label:'Camera name',width:160,frozen:78}];
    columns.push({id:'model',label:'Camera model',width:120},{id:'ip',label:'Camera IP / interface',width:142});
    columns.push({id:'port',label:'Port',width:55},{id:'login',label:'Username',width:88},{id:'password',label:'Password',width:96});
    columns.push({id:'controlEnabled',label:'Camera Control Enabled',width:175});
    columns.push({id:'control',label:'Control',width:104},{id:'cameraEnabled',label:'Camera Enabled',width:236},{id:'priority',label:'Priority',width:250},{id:'recording',label:'Recording',width:96},{id:'cameraStatus',label:'Recording status',width:200});
    columns.push({id:'lens',label:'Lens model',width:126},{id:'connection',label:'Lens connection',width:116});
    for (const axis of ['iris', 'zoom', 'focus']) {
      columns.push(...cameraAxisColumns(deviceId, axis));
    }
    // The Source or Master RCP goes after the settings people paste as a block, and the frozen
    // columns keep the delete button on screen however far the sheet scrolls.
    if (deviceId !== allCamerasSheet) {
      columns.splice(columns.findIndex(column => column.id === 'password') + 1, 0, ...(deviceId === cameraSetupSheet ? [{ id: 'sourceType', label: 'Type', width: 96 }, { id: 'source', label: 'Device', width: 190 }] : [{ id: 'remiMaster', label: 'Master RCP', width: 130 }]));
      columns.splice(columns.findIndex(column => column.id === 'name') + 1, 0, { id: 'remove', label: '', width: 58, tool: true, frozen: 0 });
    }
    columns.push({ id: 'sync', label: 'Sync', width: 70 });
    if (deviceId === allCamerasSheet) columns = arrangeAllCameraColumns(columns);
    if (deviceId === cameraSetupSheet) columns = arrangeSetupColumns(columns);
    columns = columns.filter(column => column.id === 'row' || column.group || column.tool || cameraColumnVisible(deviceId, column.id));
    if (deviceId === cameraSetupSheet) columns = finishSetupColumns(columns);
    let frozenLeft = 0;
    for (const column of columns) {
      column.width = cameraColumnWidth(deviceId, column);
      if (column.frozen !== undefined) {
        column.frozen = frozenLeft;
        frozenLeft += column.width;
      }
    }
    // The last frozen column casts the frozen columns' one shadow (the page kit's sheet).
    const lastFrozen = columns.filter(column => column.frozen !== undefined).at(-1);
    if (lastFrozen) lastFrozen.edge = true;
    const header = cameraGridHeader(columns, deviceId);
    function cell(camera,column){
      if(column.gap)return '<td aria-hidden="true" '+SPREADSHEET_LANE_ATTRIBUTES.gap+'></td>';
      if(column.placeholder)return '<td class="hc-empty-axis" aria-hidden="true"></td>';
      if(column.tool)return removeCell(camera,column,deviceId);
      const p=lensCapabilities(camera),field=column.id,changed=camera.dirty.has(cameraField(camera,field))||routeChanged(camera,field),inactive=isLensSetting(field)&&!lensFieldUsed(camera,field)&&!irisSwapCell(camera,field);
      let content='',attrs=' data-column="'+field+'"'+(field==='row'?' role="rowheader" aria-label="Camera '+esc(camera.number)+'" data-hubble-row-number':' role="gridcell"'+cameraCellPosition(deviceId,camera.id,field)),classes=[];
      if(column.frozen!==undefined){classes.push('hc-camera-frozen');attrs+=frozenMark(column);}
      if(changed)classes.push('hc-changed');if(inactive)classes.push('hc-axis-inactive');
      if(field==='row')classes.push('hc-camera-row-gutter');
      else if(field==='controlEnabled'){classes.push('hc-check');content=cameraControlCell(camera);}
      else if(isAssignmentField(field)){if(field.startsWith('remi:'))classes.push('hc-check');content=assignmentCell(camera,field,deviceId);}
      else if(field==='number'||field==='name')content=inputCell(camera,field,camera[field]);
      else if(field==='model')content=cameraChoiceCell(camera,field);
      else if(field==='ip')content=camera.model==='Alpha-USB'?cameraChoiceCell(camera,'usb'):inputCell(camera,'ip',camera.ip,'hc-mono');
      else if(field==='control')content=status(camera.online);
      else if(field==='cameraEnabled')content=cameraEnabledCell(camera);
      else if(field==='priority')content=cameraPriorityCell(camera);
      else if(field==='recording')content=cameraRecordingCell(camera.id);
      else if(field==='cameraStatus')content=cameraStatusCell(camera.id);
      else if(field==='lens')content=cameraChoiceCell(camera,field);
      else if(field==='connection'){
        if(p.ip)content=inputCell(camera,'lensIp',camera.lensIp,'hc-mono');
        else content=cameraChoiceCell(camera,'lensPort',!p.port);
        if(!p.ip&&!p.port)classes.push('hc-axis-inactive');
      }
      else if(column.summary){classes.push('hc-axis-summary');if(!lensAxisAvailable(camera))classes.push('hc-axis-inactive');content=lensAxisControl(camera,column.group,!axisGroups(deviceId)[column.group]);}
      else if(field.endsWith('Torque'))content=cameraChoiceCell(camera,field,inactive);
      else if(field.endsWith('Direction'))content=cameraChoiceCell(camera,field,inactive);
      else if(isLensSetting(field))content=inputCell(camera,field,camera[field],'hc-mono',inactive);
      else if(['port','login','password'].includes(field))content=inputCell(camera,field,camera[field],field==='port'?'hc-mono':'',camera.model==='Alpha-USB');
      else if(field==='sync'){attrs+=' data-sync-id="'+camera.id+'"';content=resultMark(syncResult(camera));}
      return '<td'+attrs+(classes.length?' class="'+classes.join(' ')+'"':'')+'>'+content+'</td>';
    }
    if(cameraSheetView(deviceId)==='columns')return flippedCameraGrid(rows,columns,deviceId,cell);
    return header+'<tbody>'+rows.map(camera=>{
      initializeLensFields(camera);
      return '<tr data-id="'+esc(camera.id)+'"'+(removalStaged(camera)?' class="hc-remove-staged"':'')+'>'+columns.map(column=>cell(camera,column)).join('')+'</tr>';
    }).join('')+'</tbody>';
  }
  // REMI's By controller is a list of sheets that scrolls as one, and each controller's sheet scrolls only sideways in
  // its own box, marked as the sheet's scroller (data-hubble-sheet-scroll). Hubble stops a pan there only in the ways the
  // box scrolls in (data-hubble-sheet-scrolls, which the sheet's viewport writes), so a scroll down over a sheet goes on
  // moving the list. Each sheet zooms in it (ui-camera-workbook.js), and the tab stops a pan at its end (frame.css).
  function renderCameras(){
    const scrolls=new Map([...root.querySelectorAll('[data-controller]')].map(el=>[el.dataset.controller,el.querySelector('.hc-scroll')?.scrollLeft||0]));
    $('controllers').innerHTML=orderedDevices().map(d=>{
      const rows=cameras.filter(c=>c.device===d.id&&!c.leftBehind&&!c.foreign),open=openControllers.has(d.id),selection=cellSelections.get(d.id)||['C2',rows[0]?.name||''];
      return '<section class="hc-controller" data-controller="'+d.id+'"><div class="hc-controller-header"><button type="button" class="hc-controller-handle" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="reorder:'+d.id+'" draggable="true" data-reorder-handle="'+d.id+'" aria-label="Reorder '+esc(d.name)+'" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" data-hubble-tip="Drag to reorder; Alt + up/down also moves this device">'+icon('grip-vertical')+'</button><button type="button" class="hc-controller-expander" data-hubble-button="quiet" data-hubble-key="expand:'+d.id+'" data-action="toggle-controller" data-id="'+d.id+'" aria-expanded="'+open+'" aria-controls="hc-controller-'+d.id+'">'+icon(open?'chevron-down':'chevron-right')+'<strong>'+esc(d.name)+'</strong><span class="hc-device-type">'+d.kind+'</span><span class="hc-controller-serial">'+esc(d.serial)+'</span></button><span class="hc-controller-camera-count">'+rows.length+' camera'+(rows.length===1?'':'s')+'</span>'+cameraControlCount(d)+status(d.online)+'<span class="hc-controller-pending" data-controller-pending></span></div><div id="hc-controller-'+d.id+'"'+(!open?' hidden':'')+'><div class="hc-controller-tools" data-hubble-strip="toolbar" role="toolbar" aria-label="'+esc(d.name)+' tools">'+cameraCountControl(d.id)+'<button type="button" data-hubble-button="danger" data-hubble-key="delete-camera:'+d.id+'" data-action="delete-controller" data-id="'+d.id+'" disabled>'+icon('trash-2')+'<span data-camera-delete-label>Delete camera</span></button>'+cameraControlTools(d)+'<span data-hubble-spacer></span><div data-hubble-group><button type="button" data-hubble-button="danger" data-hubble-key="clear-cameras:'+d.id+'" data-action="clear-device-cameras" data-id="'+d.id+'"'+(rows.length?'':' disabled')+'>'+icon('eraser')+'Clear all cameras</button><button type="button" data-hubble-button="danger" data-hubble-key="remove-device:'+d.id+'" data-action="remove-device" data-id="'+d.id+'" aria-label="Remove '+esc(d.name)+' from managed list">'+icon('trash-2')+'Remove device</button><button type="button" data-hubble-button="other" data-hubble-key="send-controller:'+d.id+'" data-busy-verb="Sending" data-hubble-count="0" data-action="send-controller" data-id="'+d.id+'">'+icon('send')+'Send changes</button></div>'+cameraSelectionStrip(d.id)+'</div><div class="hc-sheet"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" role="grid" data-hubble-sheet data-camera-device="'+d.id+'" aria-label="Camera and lens spreadsheet for '+esc(d.name)+'">'+cameraGrid(rows,d.id)+'</table></div></div><span class="hc-visually-hidden" data-connection-note>'+esc(connectionNote(d))+'</span></div></section>';
    }).join('');syncSummary();icons();
    for(const [id,left] of scrolls){const scroll=root.querySelector('[data-controller="'+id+'"] .hc-scroll');if(scroll)scroll.scrollLeft=left;}
  }
  function setTab(next,save=true){if(next==='discovery')next='devices';tab=next;root.querySelectorAll('[data-tab]').forEach(el=>setAttr(el,'aria-selected',String(el.dataset.tab===next)));for(const id of ['devices','setup','cameras','assignment'])root.querySelector('#hc-'+id).hidden=id!==next;refreshCameraSheets();if(save)remember();}
  const ipv4=s=>/^\d{1,3}(\.\d{1,3}){3}$/.test(s)&&s.split('.').every(x=>Number(x)<=255);
  function valid(item,kind,fields=[]){
    if(kind==='lan'){if(item.operation==='Delete'||item.type==='WAN'&&(item.dhcp||!String(item.planned||'').trim()))return '';const parts=String(item.planned).split('/');return parts.length===2&&ipv4(parts[0])&&/^\d{1,2}$/.test(parts[1])&&Number(parts[1])<=32?'':'Invalid IP';}
    if(!item.number||!item.name||item.model==='Choose model…')return 'Incomplete';
    if(item.model!=='Alpha-USB'&&String(item.ip??'').trim()&&!ipv4(String(item.ip).trim()))return 'Invalid IP';
    initializeLensFields(item);const p=lensCapabilities(item);
    const filled=fields.filter(field=>!lensAxisBeingCleared(item,field));
    if(filled.some(field=>field==='irisMin'||field==='irisMax')&&!irisRangeValid(item))return 'Incomplete';
    const ids=filled.filter(field=>lensAxisForField(field)&&field.endsWith('Motor')).map(field=>item[field]);
    if(ids.some(id=>!/^\d+$/.test(id)||Number(id)<1)||new Set(ids.map(Number)).size!==ids.length)return 'Incomplete';
    for(const axis of new Set(filled.map(lensAxisForField).filter(Boolean)))if(axisDefinitions[axis].some(definition=>lensFieldUsed(item,definition.id)&&!item[definition.id]))return 'Incomplete';
    if(p.ip&&!ipv4(item.lensIp))return 'Incomplete';return '';
  }
  // `waited` is a send that waited for its controller to connect (sendWhenConnected below).
  async function sendItems(items,kind,deleting=false,fields=null,waited=false){
    const jobs=[],held=new Set();
    for(const item of items){
      if(item.deleting)continue;
      const selectedFields=fields instanceof Map?fields.get(item.id):fields;
      const sendable=field=>kind==='lan'||!isLensSetting(field)||lensFieldUsed(item,field)||lensAxisBeingCleared(item,field);
      const sentFields=(selectedFields||[...item.dirty]).filter(sendable);
      // An axis reaches the controller whole, so parts held back while it was incomplete go with the last one.
      if(kind==='camera')for(const field of item.dirty)if(lensAxisForField(field)&&sendable(field)&&!sentFields.includes(field)&&sentFields.some(sent=>lensAxisForField(sent)===lensAxisForField(field)))sentFields.push(field);
      if(!sentFields.length&&!deleting)continue;
      const error=deleting?'':valid(item,kind,sentFields);
      if(error){item.result=error;paintItem(item);continue;}
      const captured={...item};
      jobs.push({item,captured,sentFields,before:item.result});item.jobs++;if(deleting)item.deleting=true;item.result='Sending';paintItem(item);
    }
    // A single auto-sent edit says so in its Sync cell, and more typing is usually on the way.
    if(!jobs.length){if(!fields)toast('Complete the pending rows before sending');return;}
    remember();
    let results,shared=new Set();
    try{
      if(moduleBridge&&!moduleBridge.preview){
        // Every open copy of the page sees a controller connect. The worker gives each waiting camera to the first copy
        // that claims it (sendWhenConnected), and tells any other that sends it anyway that it is shared: that copy
        // leaves the row as it was and follows the plan the sending copy saves.
        const report=await moduleBridge.send({items:jobs.map(({captured,sentFields})=>({kind,deleting,item:plainRow(captured),fields:sentFields})),...(waited&&moduleBridge.copyId?{waiting:moduleBridge.copyId}:{})});
        results=report.results;shared=new Set(report.shared||[]);
      }else{
        await sleep(350);for(const {item} of jobs){item.result='Verifying';paintItem(item);}await sleep(400);
        results=jobs.map(({item})=>({id:item.id,verified:true}));
      }
    }catch(error){results=jobs.map(({item})=>({id:item.id,error:error.message||'Settings could not be confirmed'}));}
    const errors=[], remiWarnings=[];
    let remiChanged=false,axisCleared=false;
    for(const {item,captured,sentFields,before} of jobs){
      if(shared.has(item.id)){item.jobs=Math.max(0,item.jobs-1);item.result=before;paintItem(item);continue;}
      const report=results?.find(result=>result.id===item.id)||{error:'Settings could not be confirmed'};
      if(report.remiRefresh)remiChanged=true;
      if(report.remiError)remiWarnings.push({device:item.device,error:report.remiError});
      for(const field of ['elementKey','newElementKey','createState','needsInitialization'])if(report[field]!==undefined)item[field]=report[field];
      // A new camera or model shows the port the controller gave it, unless someone has typed one.
      if(kind==='camera'&&typeof report.port==='string'&&!item.dirty.has('port'))item.port=report.port;
      if(report.unreachable&&kind==='camera'&&!deleting&&!movesInFlight.has(item)){holdUntilConnected(item,sentFields);held.add(item.device);}
      else if(report.error){
        if(deleting)item.deleting=false;item.result='Error';errors.push(report.error);
        // A send that reached its controller and failed doesn't wait any more: it shows its error under Not sent.
        if(item.waitingFields)stopWaiting(item,sentFields);
      }
      else{
        if(report.devicePatch)Object.assign(device(item.device),report.devicePatch);
        item.newElementKey=null;item.createState=null;item.needsInitialization=false;
        if(deleting)cameras=cameras.filter(camera=>camera.id!==item.id);
        // An address taken off its controller leaves the sheet.
        else if(kind==='lan'&&report.deleted)lans=lans.filter(row=>row!==item);
        else{
          if(kind==='lan'&&sentFields.some(field=>['planned','dhcp'].includes(field))){item.current=captured.planned;const cell=root.querySelector('[data-current="'+item.id+'"]');if(cell)cell.textContent=item.current;if(item.type==='LAN')device(item.device).alias=captured.planned.split('/')[0];}
          for(const field of sentFields)if(item[field]===captured[field])item.dirty.delete(field);
          // Its controller answered, so nothing that went waits any more. A value typed again meanwhile is pending as usual.
          if(item.waitingFields)stopWaiting(item,sentFields);
          if(kind==='camera'&&settleClearedLensAxes(item,captured,sentFields))axisCleared=true;
          if(item.isNew){item.isNew=false;for(const field of [...item.dirty])if(kind==='camera'&&isLensSetting(field)&&!lensFieldUsed(item,field))item.dirty.delete(field);}
          item.pending=item.dirty.size>0;item.result=item.pending?'Pending':'Verified';
        }
      }
      item.jobs=Math.max(0,item.jobs-1);if(item.deleting)item.result='Sending';paintItem(item);
    }
    if(deleting||axisCleared)renderCameras();
    // After an address change that wasn't confirmed, the controller is read again, so the sheet shows what it has.
    if(kind==='lan'&&errors.length&&moduleBridge&&!moduleBridge.preview){
      for(const {item} of jobs)if(item.result==='Error'&&device(item.device))autoReads.add(item.device);
      scheduleAutoRead(50);
    }
    if(errors.length)toast(errors.length+' '+(errors.length===1?'change':'changes')+' could not be confirmed: '+errors[0]);
    else if(held.size)tellHeld(held);
    remember();
    if(remiChanged){
      try{await remiRefreshSheets();}
      catch(error){toast(error.message||'REMI camera sheets could not be refreshed');}
      if(remiWarnings.length){
        for(const warning of remiWarnings){
          const state=remiPanelState(warning.device);state.open=true;state.retry=true;state.error=warning.error;
        }
        renderCameras();
        toast('Camera saved. REMI refresh needs attention.');
      }
    }
  }
  // A camera send that never reached its controller keeps what it was sending, and the edits stay as they are. A RIO
  // that is off or not on the network yet is the usual reason (Nov 19 and Dec 3, 2026: the user presets a show before
  // the boxes are there). Offline in the header is only the controller's MQTT link, and a send can still reach its
  // settings socket, so only a send that tried and couldn't get through waits, or one the worker knows answers on
  // neither. When that controller's settings socket connects, the send goes on its own with whatever of it is still
  // unsent, from whichever open copy of the page sees it first, or when the page next opens. A lens connection is
  // Port 1 or Port 2 until then, and the controller's own IDs for it are asked for then.
  // The worker can't do this with the page closed: Hubble refuses a module's saves outside a page call or key press,
  // so it couldn't record what it sent.
  function holdUntilConnected(item,fields){
    item.waitingFields=[...new Set([...(item.waitingFields||[]),...fields])];
    item.result=item.pending||item.dirty.size?'Pending':item.result;
    paintItem(item);
  }
  /** What of a camera's unsent changes waits for its controller to connect. */
  function waitingFields(item){return (item.waitingFields||[]).filter(field=>item.dirty.has(field));}
  /** A field that was sent, failed for a reason of its own, or was cancelled no longer waits. */
  function stopWaiting(item,fields=[]){
    const left=(item.waitingFields||[]).filter(field=>!fields.includes(field)&&item.dirty.has(field));
    if(left.length)item.waitingFields=left;else delete item.waitingFields;
  }
  function tellHeld(ids){
    const names=[...ids].map(id=>device(id)?.name||id);
    // News rather than a failure, so it isn't painted red: nothing is lost, and it goes on its own.
    toast(names.join(' and ')+(names.length===1?' isn’t':' aren’t')+' answering · '+(names.length===1?'its':'their')+' changes send when '+(names.length===1?'it connects':'they connect'));
  }
  // The controllers whose settings socket the worker holds open, from its state. Undefined until it has said, and null
  // when it holds none (some tests), when the page goes by Online in the header instead.
  let heldConnections;
  const connectedBefore=new Map();
  function controllerConnected(id){return heldConnections?heldConnections.has(id):device(id)?.online===true;}
  function noticeHeldConnections(changes){
    if(changes===undefined)return;
    heldConnections=Array.isArray(changes?.connected)?new Set(changes.connected):null;
  }
  function sendWhenConnected(){
    if(!moduleBridge||moduleBridge.preview||heldConnections===undefined)return;
    const arrived=new Set();
    for(const d of devices){const now=controllerConnected(d.id);if(now&&connectedBefore.get(d.id)!==true)arrived.add(d.id);connectedBefore.set(d.id,now);}
    if(!arrived.size)return;
    const ready=cameras.filter(camera=>arrived.has(camera.device)&&waitingFields(camera).length&&!camera.jobs&&!camera.deleting&&!queuedSends.has(camera));
    if(!ready.length)return;
    const fields=new Map(ready.map(camera=>[camera.id,waitingFields(camera)]));
    for(const camera of ready){queuedSends.add(camera);paintItem(camera);}
    void enqueueSend(async()=>{
      try{
        // Every open copy sees the controller connect. This copy sends only what the worker lets it claim, and claims
        // before it marks anything as sending; a camera another copy claimed is left alone, and follows that copy's save.
        let claimed=new Set(ready.map(camera=>camera.id));
        if(moduleBridge.copyId){
          try{claimed=new Set((await moduleBridge.send({claim:moduleBridge.copyId,ids:ready.map(camera=>camera.id)})).claimed||[]);}
          catch{ /* Sent as before; a copy that also sends it is told it is shared. */ }
        }
        const rows=ready.filter(camera=>claimed.has(camera.id)&&queuedSends.has(camera)&&cameras.includes(camera)&&waitingFields(camera).length);
        if(!rows.length)return;
        const names=[...new Set(rows.map(camera=>device(camera.device)?.name||camera.device))];
        toast(names.join(' and ')+(names.length===1?' is':' are')+' connected · sending '+rows.length+(rows.length===1?' camera':' cameras')+' that waited for '+(names.length===1?'it':'them'));
        await sendItems(rows,'camera',false,new Map(rows.map(camera=>[camera.id,waitingFields(camera).filter(field=>fields.get(camera.id).includes(field))])),true);
      }finally{for(const camera of ready){queuedSends.delete(camera);if(cameras.includes(camera))paintItem(camera);}}
    });
  }
  function showReview(items,kind,deleting=false){
    if(!items.length)return;reviewItems=items.map(i=>i.id);
    const remiRemoval=deleting&&importedCamera(items[0]);
    const title=deleting?(remiRemoval?'Remove REMI camera':'Delete camera from device'):kind==='lan'?'Send LAN changes':'Send camera changes';
    modalLayer.innerHTML='<section class="hc-modal" aria-labelledby="hc-review-title"><div class="hc-modal-head"><div><h3 id="hc-review-title">'+title+'</h3><p>'+items.length+' '+(deleting?'camera':'change')+(items.length===1?'':'s')+' · '+new Set(items.map(i=>i.device)).size+' devices</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">'+icon('x')+'</button></div><div class="hc-modal-body">'+items.map(item=>'<div class="hc-change-item"><div><strong>'+esc(device(item.device).name)+(kind==='camera'?' · Camera '+esc(item.number):'')+'</strong><span class="hc-caption">'+esc(deleting?'Delete':kind==='lan'?item.operation:item.isNew?'Create':'Update')+'</span></div>'+(kind==='lan'?'<div class="hc-diff hc-mono"><span class="hc-before">'+esc(item.current||'Not assigned')+'</span>'+icon('arrow-right')+'<span class="hc-after">'+esc(item.planned)+'</span></div><small>Management retained · '+esc(device(item.device).base)+'</small>':'<div>'+esc(item.name)+'</div><small>'+esc(item.model+(item.lens!=='None'?' · '+item.lens+' / '+item.lensPort:''))+'</small>')+'</div>').join('')+'</div><div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="'+(deleting?'hc-button hc-danger':'hc-primary')+'" data-hubble-button="'+(deleting?'danger':'main')+'" data-action="confirm-send" data-kind="'+kind+'" data-delete="'+deleting+'">'+(deleting?(remiRemoval&&ui.sendMode==='Manual'?'Stage removal':remiRemoval?'Remove camera':'Delete camera'):'Send '+items.length+' changes')+'</button></div></section>';openPageDialog();icons();
  }
  function addCamera(id,model){
    if(cameras.length>=512){toast('Camera capacity reached');return;}
    const nums=(id?cameras.filter(c=>c.device===id):cameras).map(c=>Number(c.number));
    const c={id:'new-camera-'+Date.now(),device:id,number:String(Math.max(0,...nums)+1),name:'New camera',model,ip:'',lens:'None',lensPort:'None',online:null,pending:true,result:model==='Choose model…'?'Incomplete':'Pending',port:model==='Alpha-USB'?'':'80',login:model==='Alpha-USB'?'':'admin',password:'',isNew:true,dirty:new Set(['number','name','model','ip','lens','lensPort']),revision:0,jobs:0};
    cameras.push(c);openControllers.add(id);renderCameras();if(ui.sendMode==='Auto send'&&!valid(c,'camera'))sendItems([c],'camera');toast(id?'Camera row added to '+device(id).name:'Camera added · choose its Type');remember();
  }
  function addLan(){const id=$('device-filter').value==='all'?(orderedDevices()[0]?.id||''):$('device-filter').value;lans.push({id:'new-lan-'+Date.now(),device:id,type:'LAN',iface:'LAN1',current:'',planned:'',operation:'Add',pending:true,result:'Incomplete',dhcp:false,gateway:'',dns1:'',dns2:'',dirty:new Set(['planned']),revision:0,jobs:0});renderLans();remember();}
  function renderResults(){renderDeviceSheet();}
  /** How far a scan has got, as Hubble's progress bar beside the scan's words. */
  function paintScanProgress(percent){const bar=$('scan-progress');bar.hidden=percent===null;if(percent!==null)bar.value=percent;}
  function startScan(){
    if(moduleBridge&&!moduleBridge.preview){startLiveScan();return;}
    if(scanTimer)return;const range=$('scan-range').value==='custom'?$('custom-range').value.trim():$('scan-range').value;
    const parts=range.split('/');if(!ipv4(parts[0])||!/^\d{1,2}$/.test(parts[1]||'')||Number(parts[1])<16||Number(parts[1])>32){toast('Not a network range. Enter one such as 10.20.101.0/24.');return;}
    const candidates=[...devices.filter(d=>['rcp1','rio1','rio2'].includes(d.id)),{id:'rcp3',name:'RCP 03',kind:'RCP',serial:'CY-RCP-10-56',base:'10.192.10.56',alias:'10.20.101.202',online:true},{id:'rio4',name:'RIO 04',kind:'RIO',serial:'CY-RIO-62-21',base:'10.192.62.21',alias:'10.20.101.111',online:true}].map(d=>({...d,base:range.startsWith('10.20')?(d.alias||d.base):d.base,alias:range.startsWith('10.20')?d.base:d.alias}));
    let tick=0;const total=Math.max(1,2**(32-Number(parts[1]))-(Number(parts[1])<31?2:0));results=[];selectedResults.clear();action('scan').disabled=true;action('stop-scan').hidden=false;$('scan-label').textContent='Scanning '+range;
    scanTimer=setInterval(()=>{tick++;const percent=Math.min(tick*10,100);paintScanProgress(percent);$('scan-addresses').textContent=Math.round(total*percent/100).toLocaleString()+' / '+total.toLocaleString();results=candidates.slice(0,Math.min(5,Math.ceil(tick/2)));results.forEach(r=>{if(!devices.some(d=>d.serial===r.serial))selectedResults.add(r.id);});renderResults();if(percent===100){clearInterval(scanTimer);scanTimer=null;action('scan').disabled=false;action('stop-scan').hidden=true;paintScanProgress(null);$('scan-label').textContent='Scan complete · '+range;remember();}},240);
  }
  function addResults(){if(moduleBridge&&!moduleBridge.preview){void addLiveResults();return;}let count=0;for(const r of results)if(selectedResults.has(r.id)&&!devices.some(d=>d.serial===r.serial)){const d={...r};if(d.base.startsWith('10.20.')&&d.alias.startsWith('10.192.')){const before=d.base;d.base=d.alias;d.alias=before;}devices.push(d);count++;lans.push({id:'lan-'+d.id,device:d.id,type:'LAN',iface:'LAN1',current:d.alias?d.alias+'/16':'',planned:d.alias?d.alias+'/16':'',operation:'Keep',pending:false,result:'In sync',dhcp:false,gateway:'',dns1:'',dns2:'',dirty:new Set(),revision:0,jobs:0});}selectedResults.clear();syncFilter();renderResults();renderLans();renderCameras();toast(count+' devices added');remember();}
  // A device looked up by its address, as typed into the Devices sheet's new row.
  function probeIP(ip){if(moduleBridge&&!moduleBridge.preview)return probeLiveIP(ip);if(!ipv4(ip)){toast('Not an IPv4 address. Enter one such as 10.20.101.200.');return;}const existing=devices.find(d=>d.base===ip||d.alias===ip),parts=ip.split('.'),candidate=existing||{id:'manual-'+parts.join('-'),name:'RCP '+String(devices.filter(d=>d.kind==='RCP').length+1).padStart(2,'0'),kind:'RCP',serial:'CY-RCP-'+parts.slice(2).join('-'),base:ip,alias:'',online:true};if(!results.some(r=>r.serial===candidate.serial))results.push({...candidate});if(!existing)selectedResults.add(candidate.id);$('scan-label').textContent='Device lookup complete · '+ip;renderResults();remember();}
  function stageCell(item,field,value,isLan){
    if(item.deleting||!isLan&&isLensSetting(field)&&!lensFieldUsed(item,field))return [];
    item[field]=value;
    item.revision++;
    item.dirty.add(field);
    item.pending=true;
    item.result='Pending';
    const fields=[field];
    if(!isLan&&field==='lens'){
      delete item.lensParamsEditable;
      initializeLensFields(item);
      for(const setting of [...Object.values(axisDefinitions).flatMap(definitions=>definitions.map(definition=>definition.id)),'lensIp','lensPort']){
        const blankAxis=lensAxisForField(setting)&&!item[setting];
        if(!blankAxis&&lensFieldUsed(item,setting)&&(setting!=='lensPort'||item.lensPort&&item.lensPort!=='None')){
          item.dirty.add(setting);
          fields.push(setting);
        }
      }
      for(const dirty of item.dirty)if(isLensSetting(dirty)&&!lensFieldUsed(item,dirty))item.dirty.delete(dirty);
      if(item.lens!=='None')prefetchLensConnections(item);
      if(item.lens==='None'){
        item.lensPort='None';
        // Nothing about a lens is sent for None, so a camera not on a controller yet has nothing to send.
        item.dirty.delete('lensPort');
        if(!item.elementKey)item.dirty.delete('lens');
        // No lens leaves nothing to set up, so choosing one later starts clean.
        item.enabledLensAxes=[];
        for(const definition of Object.values(axisDefinitions).flat())item[definition.id]='';
      }
    }
    if(isLan){
      const wan=item.type==='WAN';
      if(field==='dhcp'){
        item.planned=value?'DHCP':'';
        item.operation='Edit';
        item.dirty.add('planned');
        fields.push('planned');
        // Turning DHCP on blanks a WAN's gateway and DNS on the controller in the same command, so they show blank here.
        if(wan&&value)for(const setting of ['gateway','dns1','dns2'])if(item[setting]){item[setting]='';item.dirty.add(setting);fields.push(setting);}
      }else if(item.operation==='Keep'&&field!=='operation'){
        item.operation=wan?'Edit':item.current?'Replace':'Add';
      }else if(!wan&&field==='planned'&&item.operation==='Delete'){
        // An address that was going to be removed is typed over instead.
        item.operation=item.current?'Replace':'Add';
      }
      // A WAN's mode and its address go to the controller together.
      if(wan&&field==='planned'&&item.dirty.has('dhcp'))fields.push('dhcp');
      // Keep puts a WAN back the way the controller has it, which it says again for the gateway and DNS.
      if(wan&&field==='operation'&&item.operation==='Keep'&&item.elementKey){cancelLanDrafts(item.device,item.id);return [];}
      if(field==='operation'&&item.operation==='Keep'){
        item.planned=item.current;
        item.dirty.clear();
        item.pending=false;
        item.result='In sync';
        return [];
      }
    }
    return fields;
  }

  function commitCell(el){
    const isLan=!!el.closest('table[data-lan-device]');
    const item=(isLan?lans:cameras).find(row=>row.id===el.dataset.row);
    if(!item||item.deleting)return;
    const field=el.dataset.field;
    if(!isLan&&isLensSetting(field)&&!lensFieldUsed(item,field))return;
    const fields=stageCell(item,field,el.type==='checkbox'?el.checked:el.value,isLan);
    if(isLan&&['dhcp','operation'].includes(field))renderLans();
    else if(!isLan&&(['model','lens'].includes(field)||cameraSort(item.device).field===field))renderCameras();
    else paintItem(item);
    if(fields.length&&ui.sendMode==='Auto send')sendItems([item],isLan?'lan':'camera',false,item.isNew?[...item.dirty]:fields);
    remember();
  }
  function updateDesign(){renderLans();renderCameras();remember();}
  function restore(snapshot){const data=snapshot?.privateContent;if(!data||![2,3,4,5,6].includes(data.revision))return;if(data.ui)for(const k of Object.keys(ui))if(typeof data.ui[k]===typeof ui[k])ui[k]=data.ui[k];if(data.revision<5){ui.cameraCore=true;ui.cameraCredentials=true;}restoreColumnVisibility(data);restoreCameraSorting(data);restoreCameraLayouts(data);restoreRemiDrafts(data);restoreRemiView(data);if(data.axisGroupsByDevice&&typeof data.axisGroupsByDevice==='object'){for(const [id,groups] of Object.entries(data.axisGroupsByDevice)){if(!sheetOwner(id)||!groups||typeof groups!=='object')continue;for(const axis of [...cameraAxes,...(id===cameraSetupSheet?foldingSetupLanes:[])])if(typeof groups[axis]==='boolean')axisGroups(id)[axis]=groups[axis];}}restoreCameraSheets(data);if(Array.isArray(data.deviceOrder)){const known=new Set(devices.map(d=>d.id));deviceOrder=[...new Set(data.deviceOrder.filter(id=>known.has(id)))];devices.forEach(d=>{if(!deviceOrder.includes(d.id))deviceOrder.push(d.id);});}if(Array.isArray(data.openControllers)){openControllers.clear();data.openControllers.forEach(id=>{if(device(id))openControllers.add(id);});}if(['devices','discovery','setup','cameras','assignment'].includes(data.tab))setTab(data.tab,false);if(['','10.192.0.0/16','10.20.0.0/16','custom'].includes(data.scanRange))$('scan-range').value=data.scanRange;$('custom-range').hidden=$('scan-range').value!=='custom';action('scan').disabled=!$('scan-range').value;syncFilter();if(data.deviceFilter==='all'||devices.some(item=>item.id===data.deviceFilter))$('device-filter').value=data.deviceFilter;renderLans();renderCameras();}
  root.addEventListener('click',event=>{
    const b=event.target.closest('button');if(!b||!root.contains(b))return;
    if(b.dataset.tab){setTab(b.dataset.tab);return;}
    switch(b.dataset.action){
      case 'toggle-all-controllers':{const ordered=orderedDevices(),allOpen=ordered.every(d=>openControllers.has(d.id));if(allOpen)openControllers.clear();else ordered.forEach(d=>openControllers.add(d.id));renderCameras();remember();break;}
      case 'toggle-controller':if(openControllers.has(b.dataset.id))openControllers.delete(b.dataset.id);else openControllers.add(b.dataset.id);renderCameras();remember();break;
      case 'send-controller':sendItems(pendingCameras(b.dataset.id),'camera');break;
      case 'delete-controller':reviewCameraDeletion(activeCamera((b.closest('[data-controller]')??root.querySelector('[data-controller="'+CSS.escape(b.dataset.id)+'"]'))?.querySelector('table[data-camera-device]')));break;
      case 'review-lan':showReview(pendingLans(),'lan');break;
      case 'close-modal':closePageDialog();break;
      case 'confirm-send':{const kind=b.dataset.kind,items=(kind==='lan'?lans:cameras).filter(i=>reviewItems.includes(i.id));closePageDialog();if(kind==='camera'&&b.dataset.delete==='true')deleteReviewedCamera(items[0]);else sendItems(items,kind);break;}
      case 'add-lan':addLan();break;
      case 'scan':startScan();break;
      case 'stop-scan':if(moduleBridge&&!moduleBridge.preview)void moduleBridge.stopScan().catch(error=>toast(error.message));if(scanTimer)clearInterval(scanTimer);scanTimer=null;action('scan').disabled=false;action('stop-scan').hidden=true;paintScanProgress(null);$('scan-label').textContent='Scan stopped · partial results';break;
      case 'refresh-all':if(moduleBridge&&!moduleBridge.preview){requestRefreshAll();break;}setButtonBusy(refreshAllButton,true);setTimeout(()=>{setButtonBusy(refreshAllButton,false);toast('Settings refreshed · edits retained');},500);break;
    }
  });
  root.addEventListener('dragstart',event=>{const handle=event.target.closest('[data-reorder-handle]');if(!handle||!root.contains(handle))return;draggedDevice=handle.dataset.reorderHandle;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',draggedDevice);handle.closest('[data-controller]').dataset.dragging='true';});
  root.addEventListener('dragover',event=>{const group=event.target.closest('[data-controller]');if(!draggedDevice||!group)return;event.preventDefault();event.dataTransfer.dropEffect='move';root.querySelectorAll('[data-drop]').forEach(el=>delete el.dataset.drop);if(group.dataset.controller!==draggedDevice){const rect=group.querySelector('.hc-controller-header').getBoundingClientRect();group.dataset.drop=event.clientY>rect.top+rect.height/2?'after':'before';}});
  root.addEventListener('drop',event=>{const group=event.target.closest('[data-controller]');if(!draggedDevice||!group)return;event.preventDefault();const source=draggedDevice,target=group.dataset.controller,rect=group.querySelector('.hc-controller-header').getBoundingClientRect(),after=event.clientY>rect.top+rect.height/2;clearDrag();dropDevice(source,target,after);});
  root.addEventListener('dragend',clearDrag);
  root.addEventListener('keydown',event=>{const handle=event.target.closest('[data-reorder-handle]');if(event.key==='Escape')clearDrag();if(handle&&event.altKey&&['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();moveDevice(handle.dataset.reorderHandle,event.key==='ArrowUp'?'up':'down');}});
  root.addEventListener('input',event=>{const el=event.target;if(!el.dataset?.row||el.type==='checkbox'||el.closest('table[data-camera-device]'))return;persistence='draft';saveSequence++;const isLan=!!el.closest('table[data-lan-device]'),item=(isLan?lans:cameras).find(i=>i.id===el.dataset.row);if(!item)return;if(!isLan&&isLensSetting(el.dataset.field)&&!lensFieldUsed(item,el.dataset.field))return;item[el.dataset.field]=el.value;item.dirty.add(el.dataset.field);item.pending=true;item.result='Pending';if(isLan){if(item.operation==='Keep')item.operation=item.current?'Replace':'Add';}paintItem(item);});
  root.addEventListener('change',event=>{const el=event.target;if(el===$('device-filter')){renderLans();remember();return;}if(el===$('scan-range')){$('custom-range').hidden=el.value!=='custom';action('scan').disabled=!el.value;remember();return;}if(el.dataset.row&&el.dataset.field&&!el.closest('table[data-camera-device]'))commitCell(el);});
  root.addEventListener('keydown',event=>{if(event.target.dataset?.row&&event.key==='Enter'){event.preventDefault();event.target.blur();}});
  // ── Hubble's pieces ──────────────────────────────────────────────────────────────────────────────
  // Every general piece of this page is Hubble's (the page kit, module-page-kit-v1): its buttons, fields, strips,
  // switches, segmented choices, steppers, sliders, dialogs, menus, tips and toasts. The page writes the marks in its
  // markup and calls the mounts here; it draws none of them itself and has no copy for a Hubble without the kit.
  const dropdownChevron = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  // The tick beside a chosen camera in the Devices sheet's Cameras list (the page's own list, a declared exception).
  const dropdownCheck = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  /** Writes text only where it differs, so a state message leaves what hasn't changed alone. */
  function setText(element, text) { if (element && element.textContent !== String(text)) element.textContent = text; }
  /** Sets or takes away an attribute only where it differs. `null` or `false` takes it away. */
  function setAttr(element, name, value) {
    if (!element) return;
    if (value === null || value === undefined || value === false) { if (element.hasAttribute(name)) element.removeAttribute(name); }
    else if (element.getAttribute(name) !== String(value)) element.setAttribute(name, String(value));
  }
  /** Hubble's tip on a control: what it does, or why it is off. '' takes it away. */
  function setTip(element, words) { setAttr(element, 'data-hubble-tip', words || null); }
  /**
   * A tab one part of the page adds to Hubble's row of tabs. Where the row has no room for every tab, and on a page
   * 480px wide or less, it leaves the row (data-hubble-tab-fold, the kit's narrow rule) and More in the header lists it
   * (ui-tab-fold.js), so Devices, Camera Configuration and REMI Matrix stay whole on one line down to 420px.
   */
  function pageTab(name, label, panelId) {
    const tab = document.createElement('button');
    Object.assign(tab, { type: 'button', id: 'hc-tab-' + name, textContent: label });
    for (const [attribute, value] of [['role', 'tab'], ['aria-controls', panelId], ['aria-selected', 'false'], ['data-tab', name], ['data-label', label], ['data-hubble-key', 'tab-' + name], ['data-hubble-tab-fold', '']]) tab.setAttribute(attribute, value);
    return tab;
  }
  /** A tab's count, drawn by Hubble after its words, and read out with them. */
  function setTabCount(tab, count) {
    if (!tab) return;
    setAttr(tab, 'data-hubble-count', count);
    setAttr(tab, 'aria-label', tab.dataset.label + ', ' + count);
  }
  /**
   * A button that is working keeps its look and shows Hubble's spinner and its verb (data-busy-verb, written in its
   * markup). It isn't greyed out, since nothing is wrong with it; presses on it are ignored until it is done.
   */
  function setButtonBusy(button, busy) { setAttr(button, 'aria-busy', busy ? 'true' : null); }
  root.addEventListener('click', event => { if (event.target.closest?.('button[aria-busy="true"]')) { event.preventDefault(); event.stopImmediatePropagation(); } }, true);
  /** A control that is off says why in its tip, for as long as it is off. `reason()` gives the words, or '' for none. */
  function explainDisabled(control, reason) {
    if (!control) return;
    const paint = () => setTip(control, control.disabled ? reason() : control.dataset.hubbleTipWhenOn ?? '');
    new MutationObserver(paint).observe(control, { attributes: true, attributeFilter: ['disabled'] });
    paint();
    return paint;
  }
  /** A choice of two or three. `state()` gives `{ value, options, disabled }`; `onChange(value)` is called once per pick. */
  const segmentedControl = (root, label, state, onChange, layout = 'inline') => root ? hubbleSegmented({ root, label, layout, getState: state, onValueChange: onChange }) : Promise.resolve(null);
  /** An On/Off switch. `state()` gives `{ checked, disabled }`. */
  const switchControl = (root, label, state, onChange) => root ? hubbleSwitch({ root, label, layout: 'inline', getState: state, onCheckedChange: onChange }) : Promise.resolve(null);
  // A Hubble control in a strip the page draws again (a controller's own sheet): the strip's markup names the place,
  // and the control mounted there the first time is put back each time, so it never blinks out and in.
  const controlMounts = {}, placedControls = new Map();
  const controlSlot = (kind, id, classes = '') => '<span class="cv-control-slot' + (classes ? ' ' + classes : '') + '" data-control="' + kind + '" data-control-id="' + esc(id) + '"></span>';
  function placeControls() {
    for (const place of root.querySelectorAll('[data-control]')) {
      const key = place.dataset.control + ':' + place.dataset.controlId, kept = placedControls.get(key);
      if (kept) { if (kept.slot !== place) place.replaceWith(kept.slot); continue; }
      const entry = { slot: place, control: null };
      placedControls.set(key, entry);
      void controlMounts[place.dataset.control](place, place.dataset.controlId).then(mounted => { entry.control = mounted; });
    }
    for (const [key, entry] of placedControls) {
      if (entry.slot.isConnected) entry.control?.refresh();
      else if (entry.control) { entry.control.dispose(); placedControls.delete(key); }
    }
  }
  /** Asks before something that can't simply be undone. */
  const askFirst = ({ title, message = '', confirmLabel = 'Continue', cancelLabel = 'Cancel', danger = false, details }) => hubbleConfirm({ title, message, confirmLabel, cancelLabel, danger, ...(details ? { details } : {}) });

  // ── A dialog is Hubble's ─────────────────────────────────────────────────────────────────────────
  // The page writes a dialog's content into its one dialog element: a heading and a line under it (.hc-modal-head), the
  // body (.hc-modal-body) and its commands (.hc-modal-foot). Hubble draws the dialog around that body (mountDialog):
  // the title, Cancel and the commands as its own buttons, the veil, the keyboard held inside and focus given back.
  // The commands the page wrote stay in the body, out of sight, and a press on Hubble's button presses its one, so
  // each command still runs from the page's one click handler.
  const modalLayer = $('modal-layer'), modalHome = modalLayer.parentElement;
  let pageDialog = null;
  const pageDialogOpen = () => pageDialog !== null;
  function endPageDialog() {
    if (!pageDialog) return;
    const { dialog, watcher } = pageDialog;
    pageDialog = null;
    watcher.disconnect();
    dialog.dispose();
  }
  function closePageDialog() {
    if (!pageDialog) return;
    endPageDialog();
    modalLayer.hidden = true;
    modalLayer.replaceChildren();
    modalHome.append(modalLayer);
  }
  /** Shows what the page has just written into its dialog element. One that is still open gives way to it. */
  function openPageDialog() {
    endPageDialog();
    const card = modalLayer.firstElementChild, head = card?.querySelector('.hc-modal-head'), foot = card?.querySelector('.hc-modal-foot');
    if (!card || !head) return;
    const title = head.querySelector('h3').textContent.trim(), note = head.querySelector('p');
    // The head's close button names what cancelling does. Hubble's Cancel and Escape then press it.
    // Without a close button in the head, the foot's own cancel command (data-action="cancel-…") is the one.
    const cancelButton = head.querySelector('button[data-action]') ?? foot?.querySelector('button[data-action^="cancel"]');
    const cancelAction = cancelButton?.dataset.action ?? 'close-modal';
    const cancelProxy = cancelAction === 'close-modal' ? null : cancelButton;
    if (note?.textContent.trim()) { note.setAttribute('data-hubble-dialog-text', ''); card.prepend(note); }
    head.hidden = true;
    if (foot) foot.hidden = true;
    const proxies = () => [...(foot?.querySelectorAll('button') ?? [])].filter(button => !button.hidden);
    const cancelLabel = proxies().find(button => button.dataset.action === cancelAction)?.textContent.trim() || 'Cancel';
    const commands = () => proxies().filter(button => button.dataset.action !== cancelAction);
    const danger = commands().some(button => button.matches('.hc-danger, .hc-danger-solid'));
    // A review the operator reads before pressing (each device or camera on its own lines) is Hubble's wide dialog, and so
    // is Not here yet's form, whose three fields in a row each keep a line for their message (cut short at 380px).
    const size = card.matches('.hc-setup-review, .hc-takeover-review, .hc-rename-review, .hc-blank-add-modal') ? 'wide' : 'normal';
    modalLayer.hidden = false;
    let entry = null;
    const dialog = mountDialog({
      title, body: modalLayer, cancelLabel, danger, size,
      actions: () => commands().map((button, index, all) => ({
        id: 'command-' + index, label: button.textContent.trim() || button.getAttribute('aria-label') || 'Continue',
        kind: button.matches('.hc-danger, .hc-danger-solid') ? 'danger' : button.matches('.hc-primary') || index === all.length - 1 ? 'main' : 'other',
        disabledReason: button.disabled ? button.dataset.hubbleTip || 'Not ready yet' : undefined,
        // The page's handler closes the dialog itself when the command goes ahead, and leaves it open when it doesn't.
        onPress: () => { button.click(); return false; },
      })),
      // Cancel and Escape press the page's own cancel command, with the dialog's body back in the page so the page's
      // click handler hears it. That command may open the next dialog itself; otherwise the body is emptied.
      onClose: () => {
        if (pageDialog !== entry) return;
        endPageDialog();
        modalHome.append(modalLayer);
        if (cancelProxy?.isConnected) cancelProxy.click();
        if (!pageDialog) { modalLayer.hidden = true; modalLayer.replaceChildren(); }
      },
      onError: error => console.error(error),
    });
    // A command's words or whether it can be pressed change as the body is filled in.
    const watcher = new MutationObserver(() => { if (pageDialog === entry) dialog.update(); });
    if (foot) watcher.observe(foot, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'data-hubble-tip', 'class'] });
    pageDialog = entry = { dialog, watcher };
  }

  // Firmware: one SWU file goes to the RIOs, RCPs or Gateways chosen with it, and they all install at the same time.
  // A device that the file can't be for is never offered a checkbox; the backend refuses it again.
  // The file goes to the worker in parts of 180,000 bytes, six at a time. The first part names the package, so the devices
  // are listed, and their own update pages read, while the rest is sent; Install waits until all of it has arrived.
  const firmwarePartBytes=180000,firmwareLanes=6;
  const firmware={file:null,pkg:null,targets:[],selected:new Set(),touched:new Set(),error:'',summary:'',sending:false,sent:0,drawn:0,job:null,timer:null,confirming:false,confirmTimer:null};
  const firmwareApi={begin:value=>moduleBridge.firmwareBegin(value),part:value=>moduleBridge.firmwarePart(value),targets:value=>moduleBridge.firmwareTargets(value),commit:value=>moduleBridge.firmwareCommit(value),install:value=>moduleBridge.firmwareInstall(value),status:value=>moduleBridge.firmwareStatus(value)};
  // Devices are named by the kind the file is for: RIOs, RCPs or Gateways.
  const firmwareKind=()=>firmware.pkg&&['RIO','RCP','Gateway'].includes(firmware.pkg.kind)?firmware.pkg.kind:'device';
  const firmwareCount=n=>n+' '+firmwareKind()+(n===1?'':'s');
  /** One part of the file as base64, read and encoded by the browser itself. */
  function firmwareRead(file,index){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>{const url=String(reader.result||'');resolve(url.slice(url.indexOf(',')+1));};
      reader.onerror=()=>reject(reader.error||new Error('The file could not be read. Choose it again.'));
      reader.readAsDataURL(file.slice(index*firmwarePartBytes,(index+1)*firmwarePartBytes));
    });
  }
  // Progress changes only the summary, at most ten times a second, so the rows and their ticks are never redrawn under a click.
  function firmwareShowProgress(force){
    const now=performance.now();
    if(!force&&now-firmware.drawn<100)return;
    firmware.drawn=now;
    const size=firmware.file?firmware.file.size:0;
    firmware.summary='Sending file, '+(size?Math.floor(firmware.sent/size*100):0)+'%';
    const summary=root.querySelector('#hc-firmware [data-role="fw-summary"]');
    if(summary)summary.textContent=firmware.summary;
  }
  // Parts after the first, several in flight at once. Each goes to its own place in the worker's copy, so their order doesn't matter.
  async function firmwareSend(file,id){
    const count=Math.ceil(file.size/firmwarePartBytes);
    let next=1,failure=null;
    const lane=async()=>{
      while(!failure&&next<count){
        const index=next++;
        try{
          const text=await firmwareRead(file,index);
          if(failure)return;
          await firmwareApi.part({id,index,text});
          firmware.sent+=Math.min(firmwarePartBytes,file.size-index*firmwarePartBytes);
          firmwareShowProgress(false);
        }catch(error){failure=failure||error;}
      }
    };
    await Promise.all(Array.from({length:Math.min(firmwareLanes,Math.max(0,count-1))},lane));
    if(failure)throw failure;
  }
  // A new list keeps any tick the operator changed; the rest start as the worker suggests.
  function firmwareTargets(targets){
    if(!Array.isArray(targets))return;
    firmware.targets=targets;
    firmware.selected=new Set(targets.filter(target=>target.selectable&&(firmware.touched.has(target.deviceId)?firmware.selected.has(target.deviceId):target.checked)).map(target=>target.deviceId));
  }
  async function firmwareChoose(file){
    if(!file)return;
    firmware.file=file;firmware.pkg=null;firmware.targets=[];firmware.selected=new Set();firmware.touched=new Set();firmware.error='';firmware.confirming=false;firmware.sending=true;firmware.sent=0;firmware.job=null;
    firmware.summary='Reading file';renderFirmware();
    try{
      if(!file.size)throw new Error('This file is empty. Choose the file that came from Cyanview.');
      const begun=await firmwareApi.begin({fileName:file.name,size:file.size,partBytes:firmwarePartBytes,text:await firmwareRead(file,0)});
      firmware.pkg=begun.package;firmwareTargets(begun.targets);
      if(!begun.id){firmware.summary='This file can’t be sent';}
      else{
        firmware.sent=Math.min(firmwarePartBytes,file.size);firmwareShowProgress(true);renderFirmware();
        // Each device's own update page is read while the rest of the file goes. The commit brings the same list if this fails.
        firmwareApi.targets({packageId:begun.package.id}).then(targets=>{if(firmware.file===file&&firmware.sending){firmwareTargets(targets);renderFirmware();}},()=>undefined);
        await firmwareSend(file,begun.id);
        firmware.summary='Checking the file';renderFirmware();
        const result=await firmwareApi.commit({id:begun.id,fileName:file.name});
        firmware.pkg=result.package;firmwareTargets(result.targets);
        firmware.summary=result.package.problems.length?'This file can’t be sent':'Choose the '+firmwareKind()+'s to update';
      }
    }catch(error){firmware.error=String(error&&error.message||error);firmware.summary='';}
    firmware.sending=false;renderFirmware();
  }
  function firmwareSelect(deviceId,checked){
    const target=firmware.targets.find(item=>item.deviceId===deviceId);
    if(!target||!target.selectable||firmware.job)return;
    if(checked)firmware.selected.add(deviceId);else firmware.selected.delete(deviceId);
    firmware.touched.add(deviceId);
    firmware.confirming=false;renderFirmware();
  }
  async function firmwarePoll(){
    if(!firmware.job)return;
    const status=await firmwareApi.status({jobId:firmware.job.id});
    if(!status)return;
    firmware.job=status;
    if(status.state==='done'){clearInterval(firmware.timer);firmware.timer=null;firmware.summary='Updates finished';}
    renderFirmware();
  }
  async function firmwareInstall(){
    const ids=[...firmware.selected];
    if(!ids.length||firmware.job||firmware.sending||!firmware.pkg||!firmware.pkg.ready)return;
    // Hubble's own question first, naming the device, or how many restart; Cancel sends nothing.
    // A Gateway carries cameras besides its own: REMI cameras reach their RCPs through it, and they drop while it restarts.
    const one=ids.length===1?(firmware.targets.find(target=>target.deviceId===ids[0])||{}).name:'';
    let message=firmwareKind()==='Gateway'
      ?(one?one+' restarts to install it. Its cameras, and the REMI cameras that reach RCPs through it, drop until it is back, so only go ahead if none of them is on air.':'Each one restarts to install it. Their cameras, and the REMI cameras that reach RCPs through them, drop until each is back, so only update Gateways whose cameras aren’t on air.')
      :one?one+' restarts to install it, so only go ahead if it isn’t on air.':'Each one restarts to install it, so only update '+firmwareKind()+'s that aren’t on air.';
    // An RCP's panel settings are saved before the file goes and put back once it is up again (0.6.8). One whose settings
    // haven't been read is named, since its settings may start afresh with nothing to put back.
    const unread=firmwareKind()==='RCP'?firmware.targets.filter(target=>ids.includes(target.deviceId)&&target.panel&&!/^Keeps/.test(target.panel)).map(target=>target.name):[];
    const panelLine=firmwareKind()!=='RCP'?'':' Hubble saves '+(one?'its':'each one’s')+' panel settings first and puts them back once it is up again.'+(unread.length?' '+unread.join(', ')+(unread.length===1?' hasn’t':' haven’t')+' reported its panel settings, so they can’t be put back.':'');
    message+=panelLine;
    if(!await askFirst({title:'Install this firmware on '+(one||firmwareCount(ids.length))+'?',message,confirmLabel:'Install'}))return;
    try{
      const started=await firmwareApi.install({packageId:firmware.pkg.id,deviceIds:ids});
      firmware.job={id:started.jobId,state:'running',targets:[]};
      firmware.summary='Installing on '+firmwareCount(ids.length);
      clearInterval(firmware.timer);firmware.timer=setInterval(firmwarePoll,1000);
      await firmwarePoll();
    }catch(error){firmware.error=String(error&&error.message||error);}
    renderFirmware();
  }
  // Installing or finished: the file was used, so nothing else can be chosen until a new file is sent.
  // While the file is still being sent, the rows can be ticked; only Install waits for it.
  const firmwareLocked=()=>Boolean(firmware.job)||firmware.sending;
  function firmwareRow(target){
    const job=firmware.job, progress=job?job.targets.find(item=>item.deviceId===target.deviceId):null;
    const checked=firmware.selected.has(target.deviceId);
    const disabled=!target.selectable||Boolean(firmware.job);
    // Once a device is back, its row shows what its own page says it runs now, not what it ran when the file was chosen.
    const info=progress&&progress.current||target.current;
    const current=info?(esc(info.osVersion||'Unknown')+' · '+esc(info.rootfs||'')):target.checking?'<span class="hc-muted">Reading…</span>':'Not read';
    let status=target.checking?'<span class="hc-muted">Checking…</span>':target.selectable?(target.reason?'<span class="hc-pending-text">'+esc(target.reason)+'</span>':'Ready'):esc(target.reason||'Not available');
    let result='<span class="hc-muted">'+(target.selectable?'Not started':'Not sent')+'</span>';
    // What becomes of an RCP's panel settings: kept, or why not, and once it is back how many were put back.
    const panelText=progress&&progress.panel||(target.selectable?target.panel:'');
    const panelWarn=/couldn’t|weren’t|haven’t|not confirmed|not on this firmware/.test(panelText||'');
    const panelNote=panelText?'<div class="'+(panelWarn?'hc-pending-text':'hc-muted')+' cv-fw-panel" data-role="fw-panel">'+esc(panelText)+'</div>':'';
    if(progress){
      status=esc(progress.step||'');
      const percent=progress.percent==null?0:Math.max(0,Math.min(100,progress.percent));
      result=progress.phase==='failed'?'<span data-hubble-status data-tone="failure">'+esc(progress.error||progress.result||'Failed')+'</span>'
        :progress.phase==='done'?'<span data-hubble-status data-tone="healthy">'+esc(progress.result||'Installed')+'</span>'
        :'<progress data-hubble-progress aria-label="Install progress for '+esc(target.name)+'" max="100" value="'+percent+'"></progress>';
    }
    return '<tr data-device="'+esc(target.deviceId)+'"><td><input type="checkbox" data-hubble-check data-fw-select="'+esc(target.deviceId)+'" aria-label="Install on '+esc(target.name)+'"'+(checked?' checked':'')+(disabled?' disabled':'')+'></td>'
      +'<td>'+esc(target.name)+'</td><td>'+esc(target.kind)+'</td><td class="hc-mono">'+esc(target.address)+'</td><td>'+current+'</td><td>'+status+'</td><td>'+result+panelNote+'</td></tr>';
  }
  function renderFirmware(){
    const panel=root.querySelector('#hc-firmware');
    if(!panel)return;
    const pkg=firmware.pkg, job=firmware.job, n=firmware.selected.size, running=Boolean(job&&job.state!=='done');
    const warnings=pkg?pkg.warnings.map(text=>'<div class="hc-pending-text">'+esc(text)+'</div>').join(''):'';
    const problems=pkg?pkg.problems.map(text=>'<div class="hc-error-text">'+esc(text)+'</div>').join(''):'';
    const error=firmware.error?'<div data-hubble-notice data-tone="failure" role="status"><p data-hubble-notice-body>'+esc(firmware.error)+'</p></div>':'';
    // The button keeps its label and width while it works; the count of devices is in the rows' ticks.
    panel.querySelector('[data-role="fw-summary"]').textContent=firmware.summary||(pkg?'':'Choose a file to start');
    panel.querySelector('[data-role="fw-file-name"]').textContent=pkg?pkg.fileName+' · '+(pkg.version||'version unknown')+(pkg.family?' · '+pkg.family:''):(firmware.file?firmware.file.name:'No file chosen');
    panel.querySelector('[data-role="fw-messages"]').innerHTML=error+problems+warnings;
    const install=panel.querySelector('[data-action="fw-install"]');
    setButtonBusy(install,running);setAttr(install,'aria-label','Install on '+firmwareCount(n));
    install.disabled=!n||firmwareLocked()||!pkg||!pkg.ready||pkg.problems.length>0;
    // Off, it says what it is waiting for.
    const why=!install.disabled||firmwareLocked()?'':!pkg?'Choose a firmware file first':pkg.problems.length>0?'This file can’t be installed':!pkg.ready?'The file is still being read':'Tick a device to install on';
    setTip(install,why);
    panel.querySelector('[data-action="fw-choose"]').disabled=running||firmware.sending;
    const body=panel.querySelector('[data-role="fw-rows"]');
    body.innerHTML=firmware.targets.length?firmware.targets.map(firmwareRow).join(''):'<tr data-hubble-table-empty><td colspan="7">No firmware file yet. Choose a RIO, RCP or Gateway firmware file (.swu). Hubble checks it against each device and lists the ones it can go to before anything is sent.</td></tr>';
  }
  function initializeFirmwareTab(){
    const nav=root.querySelector('.hc-tabs'), main=root.querySelector('.hc-main');
    if(!nav||!main||!moduleBridge||typeof moduleBridge.firmwareBegin!=='function')return;
    const tab=pageTab('firmware','Firmware','hc-firmware');
    nav.appendChild(tab);
    const panel=document.createElement('section');
    panel.id='hc-firmware';panel.className='hc-panel cv-tab';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','hc-tab-firmware');panel.hidden=true;
    panel.innerHTML='<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Firmware tools"><div data-hubble-group data-strip="start"><button type="button" data-hubble-button="other" data-hubble-key="fw-choose" data-action="fw-choose">Choose file</button><input type="file" accept=".swu" hidden data-role="fw-input" aria-label="Firmware file">'
      +'<span class="cv-file-name" data-hubble-strip-text data-role="fw-file-name">No file chosen</span></div>'
      +'<div data-hubble-group data-strip="commands"><button type="button" data-hubble-button="main" data-hubble-key="fw-install" data-busy-verb="Installing" data-action="fw-install" disabled>Install</button></div>'
      +'<span data-hubble-spacer></span><span data-hubble-strip-text data-role="fw-summary">Choose a file to start</span></div>'
      +'<div class="cv-work" data-hubble-region><div data-role="fw-messages"></div>'
      +'<table data-hubble-table class="hc-results-table" aria-label="Devices for firmware update"><thead><tr><th scope="col"><span class="hc-visually-hidden">Install on</span></th><th scope="col">Device</th><th scope="col">Type</th><th scope="col">Address</th><th scope="col">Running now</th><th scope="col">Status</th><th scope="col">Result</th></tr></thead><tbody data-role="fw-rows"></tbody></table></div>';
    main.insertBefore(panel,main.querySelector('.hc-global-foot'));
    const input=panel.querySelector('[data-role="fw-input"]');
    // Only real changes are written: a write that repeats a value would send this observer round again forever.
    const setSelected=(el,value)=>{if(el.getAttribute('aria-selected')!==value)el.setAttribute('aria-selected',value);};
    const show=on=>{
      if(!on&&panel.hidden)return;
      panel.hidden=!on;setSelected(tab,String(on));
      if(on){
        nav.querySelectorAll('[data-tab]').forEach(el=>{if(el!==tab)setSelected(el,'false');});
        root.querySelectorAll('.hc-panel').forEach(el=>{if(el!==panel&&!el.hidden)el.hidden=true;});
      }
    };
    tab.addEventListener('click',()=>show(true));
    nav.addEventListener('click',event=>{const other=event.target.closest('[data-tab]');if(other&&other!==tab)show(false);});
    new MutationObserver(()=>{if(!panel.hidden&&nav.querySelector('[data-tab]:not([data-tab="firmware"])[aria-selected="true"]'))show(false);}).observe(nav,{attributes:true,subtree:true,attributeFilter:['aria-selected']});
    panel.addEventListener('click',event=>{
      if(event.target.closest('[data-action="fw-choose"]'))input.click();
      if(event.target.closest('[data-action="fw-install"]'))void firmwareInstall();
    });
    input.addEventListener('change',()=>{const file=input.files&&input.files[0];input.value='';void firmwareChoose(file);});
    panel.addEventListener('change',event=>{const box=event.target.closest('[data-fw-select]');if(box)firmwareSelect(box.dataset.fwSelect,box.checked);});
    renderFirmware();
  }

  let cameraControlState={epoch:null,sequence:-1,enabled:{},singleSwitch:{},controllers:{},cameras:{}};
  const cameraControlDrafts=new Map();
  let cameraControlEdit=0;
  function cameraControlDevice(d){return ['RCP','RIO','Gateway'].includes(d?.kind);}
  // Edits still saving replay over the module's last state, so the page is right before any save returns.
  function cameraControlProjection(){
    const enabled={...cameraControlState.enabled},singleSwitch={...cameraControlState.singleSwitch};
    for(const mutations of cameraControlDrafts.values())for(const mutation of mutations){
      const rows=cameras.filter(camera=>camera.device===mutation.controllerId);
      if(mutation.kind==='all'){
        if(mutation.enabled)singleSwitch[mutation.controllerId]=false;
        for(const camera of rows)enabled[camera.id]=mutation.enabled;
      }else if(mutation.kind==='single'){
        singleSwitch[mutation.controllerId]=mutation.enabled;
        if(mutation.enabled){const first=rows.find(camera=>enabled[camera.id]);for(const camera of rows)enabled[camera.id]=camera===first;}
      }else{
        if(mutation.enabled&&singleSwitch[mutation.controllerId])for(const camera of rows)enabled[camera.id]=false;
        enabled[mutation.cameraId]=mutation.enabled;
      }
    }
    return {enabled,singleSwitch};
  }
  function cameraControlFlags(){return cameraControlProjection().enabled;}
  function cameraControlEnabled(camera){return cameraControlFlags()[camera.id]===true;}
  function cameraControlCell(camera){
    return '<span data-hubble-boolean data-field="controlEnabled" data-row="'+esc(camera.id)+'"></span>';
  }
  function cameraRecordingText(id){
    const recording=cameraControlState.cameras?.[id]?.recording;
    return recording==='recording'?'Recording':recording==='stopped'?'Stopped':recording==='unknown'?'Unknown':'';
  }
  function cameraRecordingCell(id){
    const text=cameraRecordingText(id);
    // Nothing is watching this controller yet, so there is no state to show.
    if(!text)return '<span data-hubble-cell-empty></span>';
    return '<span class="hc-status" data-hubble-status data-tone="'+(text==='Recording'?'failure':'off')+'">'+text+'</span>';
  }
  function cameraStatusText(id){return cameraControlState.cameras?.[id]?.message||'';}
  // The camera's own message is the cell's words, which Hubble draws in a read-only cell's grey and cuts at the cell's
  // edge; the span says them whole to a resting pointer. Nothing reported yet is Hubble's empty dash, as Recording's.
  function cameraStatusCell(id){
    const text=esc(cameraStatusText(id));
    return text?'<span data-hubble-tip="'+text+'">'+text+'</span>':'<span data-hubble-cell-empty></span>';
  }
  function cameraControlRows(id){return cameras.filter(camera=>camera.device===id);}
  function cameraControlAllLabel(id,enabled){
    const rows=cameraControlRows(id);
    return rows.length&&rows.every(camera=>enabled[camera.id]===true)?'Disable all':'Enable all';
  }
  function cameraControlCountMarkup(id,enabled){
    const rows=cameraControlRows(id).filter(camera=>enabled[camera.id]===true);
    const unavailable=rows.filter(camera=>cameraControlState.cameras?.[camera.id]?.available===false).length;
    return rows.length+' enabled'+(unavailable?' · <span class="hc-pending-text">'+unavailable+' unavailable</span>':'');
  }
  function cameraControlCount(d){
    if(!cameraControlDevice(d))return '';
    return '<span class="hc-controller-camera-count" data-control-count="'+esc(d.id)+'">'+cameraControlCountMarkup(d.id,cameraControlFlags())+'</span>';
  }
  function cameraControlTools(d){
    if(!cameraControlDevice(d))return '';
    const {enabled,singleSwitch}=cameraControlProjection(),label=cameraControlAllLabel(d.id,enabled);
    return '<label class="hc-control-single"><input type="checkbox" data-hubble-check data-control-single="'+esc(d.id)+'" aria-label="Single switch for '+esc(d.name)+'"'+(singleSwitch[d.id]===true?' checked':'')+'>Single switch</label>'+
      '<button type="button" data-hubble-button="quiet" data-hubble-key="control-enable-all:'+esc(d.id)+'" class="hc-button" data-action="control-enable-all" data-id="'+esc(d.id)+'" aria-label="'+label+' cameras on '+esc(d.name)+'"'+(cameraControlRows(d.id).length?'':' disabled')+'>'+label+'</button>';
  }
  let paintedCameraFlags='';
  function paintCameraControl(){
    const {enabled,singleSwitch}=cameraControlProjection();
    // The host draws these checkboxes from getCell, so it only needs telling when one changed.
    const flags=JSON.stringify(enabled);
    if(flags!==paintedCameraFlags){paintedCameraFlags=flags;for(const sheet of cameraSheets.values())sheet.controls?.refresh();}
    root.querySelectorAll('input[data-control-single]').forEach(input=>{input.checked=singleSwitch[input.dataset.controlSingle]===true;});
    root.querySelectorAll('button[data-action="control-enable-all"]').forEach(button=>{
      const id=button.dataset.id,label=cameraControlAllLabel(id,enabled);
      const name=label+' cameras on '+(device(id)?.name||'controller'),none=!cameraControlRows(id).length;
      setText(button,label);if(button.getAttribute('aria-label')!==name)button.setAttribute('aria-label',name);if(button.disabled!==none)button.disabled=none;
    });
    root.querySelectorAll('[data-control-count]').forEach(count=>{
      const markup=cameraControlCountMarkup(count.dataset.controlCount,enabled);
      if(paintedMarkup(count)!==markup){count.innerHTML=markup;count.paintedMarkup=markup;}
    });
    let painted=false;
    root.querySelectorAll('td[data-column="recording"],td[data-column="cameraStatus"]').forEach(cell=>{
      const id=cell.dataset.camera,markup=cell.dataset.column==='recording'?cameraRecordingCell(id):cameraStatusCell(id);
      if(paintedMarkup(cell)!==markup){cell.innerHTML=markup;cell.paintedMarkup=markup;painted=true;}
    });
    // Hubble reads these cells' words from the cell, so it is told once, after a report that changed one.
    if(painted)refreshCameraStates();
  }
  // What was last written into a cell the page paints in place, or what the cell holds when nothing has been yet. A
  // cell is compared with that and not with its own markup: the browser writes an empty mark back as
  // data-hubble-cell-empty="", which never matched, so every Recording status and Status cell of every camera was
  // written again at each report from the controllers (5,184 times in 3 s on 288 cameras, Dec 13, 2026).
  const paintedMarkup=cell=>cell.paintedMarkup??cell.innerHTML;
  function applyCameraControlState(state){
    if(!state||typeof state.sequence!=='number')return;
    // A restarted worker counts from zero again, so only compare within one worker.
    if(state.epoch===cameraControlState.epoch&&state.sequence<cameraControlState.sequence)return;
    cameraControlState=state;paintCameraControl();syncConnections();noticeCameraChanges(state.cameraChanges);
  }
  function controlBoolean(value){
    const text=String(value).trim().toLowerCase();
    if(['true','1','yes','on','✓'].includes(text))return true;
    if(['false','0','no','off',''].includes(text))return false;
    throw new Error('Use TRUE or FALSE for Camera Control Enabled');
  }
  function submitCameraControl(mutations){
    if(!mutations.length)return;
    const requestId='sheet-'+Date.now()+'-'+(++cameraControlEdit);
    cameraControlDrafts.set(requestId,mutations);paintCameraControl();
    if(!moduleBridge){
      cameraControlState={...cameraControlState,...cameraControlProjection()};cameraControlDrafts.delete(requestId);return;
    }
    // Sample rows are initially frontend fixtures; save their workspace identities first.
    if(moduleBridge.preview)remember();
    void moduleBridge.controlMutate({requestId,mutations}).then(state=>{
      cameraControlDrafts.delete(requestId);applyCameraControlState(state);paintCameraControl();
    }).catch(async error=>{
      cameraControlDrafts.delete(requestId);paintCameraControl();toast(error.message||'Cyanview camera selection could not be saved');
      try{applyCameraControlState(await moduleBridge.controlState());}catch{}
    });
  }
  function editCameraControl(edits){
    const mutations=[];
    try{
      for(const {rowId,value}of edits){
        const camera=cameras.find(row=>row.id===rowId);
        if(!camera||camera.deleting||!cameraControlDevice(device(camera.device)))continue;
        mutations.push({kind:'camera',controllerId:camera.device,cameraId:camera.id,enabled:controlBoolean(value)});
      }
    }catch(error){toast(error.message);return;}
    submitCameraControl(mutations);
  }
  root.addEventListener('change',event=>{
    const input=event.target;
    if(input.matches('input[data-control-single]'))submitCameraControl([{kind:'single',controllerId:input.dataset.controlSingle,enabled:input.checked}]);
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('button[data-action="control-enable-all"]');if(!button)return;
    const id=button.dataset.id,enabled=cameraControlFlags();
    // Says which way it goes, so the edit reads the same however many times it replays.
    submitCameraControl([{kind:'all',controllerId:id,enabled:!cameraControlRows(id).every(camera=>enabled[camera.id]===true)}]);
  });

  const removedDevices=[];
  // A redraw leaves the element in use where it is. The cell being typed in and the path down to it
  // stay in the page, and everything around them is replaced. Replacing the cell itself made the
  // browser commit its half-typed text, so an unfinished address was refused and cleared, and a
  // name lost the keyboard, whenever a controller reported a change (Nov 17, 2026).
  let redrawing=0;
  function copyAttributes(element,other,skip=[]){
    for(const name of element.getAttributeNames())if(!other.hasAttribute(name)&&!skip.includes(name))element.removeAttribute(name);
    for(const name of other.getAttributeNames())if(!skip.includes(name)&&element.getAttribute(name)!==other.getAttribute(name))element.setAttribute(name,other.getAttribute(name));
  }
  /** Draws markup into host around kept. Returns what kept would have been replaced with, or null when everything was replaced. */
  function redrawAround(host,markup,kept,findTwin){
    // Parsed as the host's own kind of element, so a table's sections survive.
    const next=document.createElement(host.tagName);next.innerHTML=markup;
    const twin=kept&&host.contains(kept)?findTwin(next):null;
    const path=(top,leaf)=>{const nodes=[];for(let node=leaf;node&&node!==top;node=node.parentElement)nodes.unshift(node);return nodes;};
    const from=twin?path(host,kept):[],to=twin?path(next,twin):[];
    if(!twin||from.length!==to.length||from.some((node,index)=>node.tagName!==to[index].tagName)){
      // Removing a focused box makes the browser report it as left; nothing is committed from that.
      redrawing++;try{host.innerHTML=markup;}finally{redrawing--;}
      return null;
    }
    let parent=host,source=next;
    for(const[index,child]of from.entries()){
      const other=to[index];let before=true;
      for(const sibling of[...parent.childNodes])if(sibling!==child)sibling.remove();
      for(const sibling of[...source.childNodes]){if(sibling===other){before=false;continue;}if(before)parent.insertBefore(sibling,child);else parent.append(sibling);}
      if(child!==kept)copyAttributes(child,other);
      parent=child;source=other;
    }
    return twin;
  }
  function deviceBusy(id){return [...cameras,...lans].some(row=>row.device===id&&row.jobs>0);}
  // The Devices tab is the device sheet. The old finder panel stays out of sight: the sheet's toolbar
  // takes its scan controls, and found devices list as rows in the sheet.
  function initializeDeviceWorkflow(){
    const undo=where=>'<button type="button" data-hubble-button="quiet" data-hubble-key="undo-removal:'+where+'" data-action="undo-remove-device" hidden>Undo removal</button>';
    $('scan-bar').insertAdjacentHTML('afterend','<div data-hubble-group data-strip="commands">'+undo('devices')+'</div>');
    root.querySelector('#hc-cameras [data-strip="start"]').insertAdjacentHTML('beforeend',undo('cameras'));
  }
  function syncDeviceControls(){
    root.querySelectorAll('[data-action="undo-remove-device"]').forEach(button=>button.hidden=!removedDevices.length);
    root.querySelectorAll('[data-action="remove-device"]').forEach(button=>button.disabled=deviceBusy(button.dataset.id));
  }
  // The project's cameras are its own, not the device's (asked Dec 4, 2026). Removing a device used to take every camera
  // on it out of Camera Configuration with it, so removing an RCP lost the cameras set up on it. Now a camera of the
  // project's that was on it stays, with no Source, to be given another device. Where its REMI copies went is kept on
  // it (`preset`, ui-blank-devices.js) and goes in again once it has a Source. Its copies on other controllers come from
  // a device that isn't in the project any more, so they are listed under Not set up by Hubble. Nothing is sent.
  const keptOnRemoval=camera=>!importedCamera(camera)&&!camera.foreign&&!camera.leftBehind&&!camera.removeStaged&&!camera.deleting;
  function cameraWithoutDevice(camera,removedId){
    const route=wantedRoute(camera),master=masterOf(route,camera.remiMaster),circles=routeCircles(route,camera.remiMaster);
    // A new id: the worker remembers this one as deleted once the plan is saved without it (repository.ts).
    const row=cameraToAddAgain(camera);
    for(const field of ['routeDraft','moveTo','removeStaged','masterAuto','remiMaster','blankDevice','leftBehind','movedAway','foreign'])delete row[field];
    row.device='';
    setPreset(row,{master:master===removedId?'':master,to:circles.filter(other=>other!==removedId),auto:camera.masterAuto===true});
    // Where it was, so the same box added back brings it back as the project's camera rather than as one Hubble didn't set up.
    // It also says, in its Source, which device it was on (ui-device-swap.js).
    const was=device(removedId);
    row.wasOn={device:removedId,...(camera.elementKey?{key:camera.elementKey}:{}),name:String(was?.name??''),serial:String(was?.serial??'')};
    return row;
  }
  // A device added again: each camera on it that was kept when it was removed, and still has no Source, is that camera
  // again. The kept row gives way to the one the device reports, which isn't listed under Not set up by Hubble.
  // A box taking over a device that isn't here yet asks about the cameras it holds itself (ui-blank-devices.js).
  var reclaimPaused=0;
  function reclaimKeptCameras(id){
    if(reclaimPaused)return;
    for(const row of cameras.filter(camera=>camera.device===''&&camera.wasOn?.device===id&&camera.wasOn.key&&!camera.blankDevice&&!camera.jobs)){
      const back=cameras.find(camera=>camera.device===id&&camera.elementKey===row.wasOn.key&&camera.foreign&&!importedCamera(camera));
      if(!back)continue;
      delete back.foreign;
      cameras=cameras.filter(camera=>camera!==row);
    }
    routeTreeMemo=null;
  }
  const cameraCountText=count=>count===1?'1 camera':count+' cameras';
  function removeManagedDevice(id){
    if(deviceBusy(id)){toast('Wait for this device’s current send to finish');return;}
    const index=devices.findIndex(d=>d.id===id);if(index<0)return;
    // The project still remembers it as the master, so it is the master again when it is back (Undo, or added again).
    // Until then the Master RCP reads Not set, which the message now says (Dec 12, 2026).
    const wasMaster=masterController()?.id===id;
    const d=devices[index],own=cameras.filter(row=>row.device===id),kept=own.filter(keptOnRemoval).map(camera=>({camera,row:cameraWithoutDevice(camera,id)}));
    removedDevices.push({device:{...d},index,orderIndex:deviceOrder.indexOf(id),lans:lans.filter(row=>row.device===id),cameras:own,kept,cameraOpen:openControllers.has(id)});
    devices.splice(index,1);lans=lans.filter(row=>row.device!==id);cameras=[...cameras.filter(row=>row.device!==id),...kept.map(entry=>entry.row)];deviceOrder=deviceOrder.filter(value=>value!==id);openControllers.delete(id);
    routeTreeMemo=null;
    syncFilter();renderLans();renderCameras();renderResults();syncSummary();remember();
    toast(d.name+' removed from managed list'+(kept.length?' · '+(kept.length===1?'Camera '+kept[0].row.number+' stays':cameraCountText(kept.length)+' stay')+' in the project with no controller':'')+(wasMaster?' · Master RCP is Not set until it is back or you choose another':''),{undo:()=>undoRemovedDevice(id)});
  }
  function undoDeviceRemoval(){
    const entry=removedDevices.pop();if(!entry)return;if(device(entry.device.id)){syncSummary();toast('This device is already managed');return;}
    // A camera that was kept goes back on the device, unless it has been given another Source since.
    let back=entry.cameras;
    for(const {camera,row} of entry.kept||[]){
      if(cameras.includes(row)&&row.device===''&&!row.jobs)cameras=cameras.filter(item=>item!==row);
      else back=back.filter(item=>item!==camera);
    }
    devices.splice(Math.min(entry.index,devices.length),0,{...entry.device,online:null});deviceOrder.splice(Math.max(0,entry.orderIndex),0,entry.device.id);lans.push(...entry.lans);cameras.push(...back);
    if(entry.cameraOpen)openControllers.add(entry.device.id);
    routeTreeMemo=null;
    syncFilter();renderLans();renderCameras();renderResults();syncSummary();remember();toast('Device restored to managed list');
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;const id=button.dataset.id;
    switch(button.dataset.action){
      case 'remove-device':removeManagedDevice(id);break;
      case 'undo-remove-device':undoDeviceRemoval();break;
    }
  });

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
  const assignmentLabel = field => field === 'source' ? 'Controller device' : field === 'sourceType' ? 'Controller type' : field === 'remiMaster' ? 'Master RCP' : 'REMI to ' + (device(field.slice(5))?.name ?? blankDevice(field.slice(5))?.name ?? field.slice(5));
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
  const setupLaneLabels = { camera: 'Camera', controller: 'Controller', remi: 'REMI', control: 'Control', lens: 'Lens', iris: 'Iris', zoom: 'Zoom', focus: 'Focus', sync: 'Sync' };
  const movableSetupLanes = ['controller', 'remi', 'control', 'lens', 'iris', 'zoom', 'focus', 'sync'];
  const setupLaneFields = { camera: ['number', 'name', 'remove', 'model', 'ip', 'port', 'login', 'password'], controller: ['sourceType', 'source'], control: ['control', 'cameraEnabled', 'priority', 'recording', 'cameraStatus'], lens: ['lens', 'connection'], sync: ['sync'] };
  // Each lane stands apart, with a gap before it, and folds as Iris, Zoom and Focus do, as the owner's mockup draws the
  // sheet (Dec 12, 2026: "it was more about the lanes"). Folded, Camera keeps its model and address (the number and name
  // always stay: they are frozen), REMI its Master RCP, Control its Control and Enabled, and Lens its model; the + says
  // how many more it holds. Controller and Sync keep every column, so their box is grayed. A lane opens unfolded, so a
  // sheet shows every column it showed before lanes folded (the REMI circles above all); the mockup draws them folded,
  // one press each. The fold and what stays are saved with the sheet's layout (groups), as an axis's are.
  const foldingSetupLanes = ['camera', 'remi', 'control', 'lens'];
  const setupLaneKept = { camera: ['model', 'ip'], remi: ['remiMaster'], control: ['control', 'cameraEnabled'], lens: ['lens'] };
  const setupLaneFixed = new Set(['number', 'name', 'remove']);
  const setupLaneOwns = (lane, field) => lane === 'remi' ? field === 'remiMaster' || String(field).startsWith('remi:') : setupLaneFields[lane].includes(field) && !setupLaneFixed.has(field);
  const cleanLaneOrder = saved => [...new Set([...(Array.isArray(saved) ? saved.filter(lane => movableSetupLanes.includes(lane)) : []), ...movableSetupLanes])];
  const setupLaneOrder = () => cleanLaneOrder(cameraLayout(cameraSetupSheet).laneOrder);
  function setupLaneOf(column) {
    if (column.id === 'row') return 'gutter';
    if (column.group) return column.group;
    if (column.id === 'remiMaster' || String(column.id).startsWith('remi:')) return 'remi';
    return Object.keys(setupLaneFields).find(lane => setupLaneFields[lane].includes(column.id)) ?? 'camera';
  }
  // The columns the core drew, as lanes in their saved order, with the REMI lane's circles put in.
  function arrangeSetupColumns(columns) {
    const receiverWidth = (name, opener) => Math.max(84, Math.min(150, name.length * 8 + 24)) + (opener ? 22 : 0);
    const remi = [{ id: 'remiMaster', label: 'Master RCP', width: 140 },
      ...routeReceivers().map(d => ({ id: 'remi:' + d.id, label: d.name, width: receiverWidth(d.name, controllerOpener(d.id)) })),
      // RCPs and Gateways that are only planned have a column each, after the ones that are here.
      ...blankReceivers().map(blank => ({ id: 'remi:' + blank.id, label: blank.name, width: receiverWidth(blank.name, false) }))];
    const all = [...columns.filter(column => !offConfiguration.has(column.id)), ...remi].map(column => ({ ...column, lane: setupLaneOf(column) }));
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
      if (!mine.length && foldingSetupLanes.includes(lane) && !hidden.includes(lane)) mine = [{ id: lane + 'Placeholder', lane, placeholder: true, label: '', width: Math.max(130, setupLaneLabels[lane].length * 12 + 50) }];
      if (!mine.length) continue;
      // 12px is HUBBLE_LANE_GAP (DESIGN.md, Spacing), in pixels: the table's width is the sum of its columns' (ui-camera-workbook.js).
      if (out.length && out.at(-1).lane !== 'gutter') out.push({ id: 'gap:' + lane, lane: 'gap', gap: true, label: '', width: 12 });
      out.push(...mine);
    }
    return out;
  }
  const setupLaneExpanded = (id, lane) => axisGroups(id)[lane] !== false;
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
      remi: { id: 'remi', label: 'REMI', fields: [...sections.find(section => section.id === 'remi').fields, ...sections.find(section => section.id === 'route').fields,
        ...blankReceivers().map(blank => ({ id: 'remi:' + blank.id, label: blank.name }))] },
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
      { id: 'source', label: 'Controller', fields: [{ id: 'sourceType', label: 'Type' }, { id: 'source', label: 'Device' }] },
      { id: 'route', label: 'REMI to', fields: routeReceivers().map(d => ({ id: 'remi:' + d.id, label: d.name })) },
      { id: 'remi', label: 'REMI', fields: [{ id: 'remiMaster', label: 'Master RCP' }] },
      { id: 'camera', label: 'Camera', fields: [
        { id: 'number', label: 'Camera number' }, { id: 'name', label: 'Camera name' },
        { id: 'model', label: 'Camera model' }, { id: 'ip', label: 'Camera IP / interface' },
        { id: 'port', label: 'Port' }, { id: 'login', label: 'Username' }, { id: 'password', label: 'Password' },
        { id: 'controlEnabled', label: 'Camera Control Enabled' }, { id: 'control', label: 'Control' }, { id: 'cameraEnabled', label: 'Camera Enabled' }, { id: 'priority', label: 'Priority (camera or post)' },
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
      const attributes = quiet ? ' aria-hidden="true"' + (column.tool ? '' : ' data-hubble-corner') : ' data-field-header="' + id + '"' + (id === 'row' ? ' data-hubble-corner' : ' data-hubble-column-heading data-hubble-column="' + esc(id) + '"') + cameraSortAria(column, deviceId);
      // Priority's heading carries All Camera and All Post for the sheet (ui-camera-priority.js).
      const heading = quiet ? '' : cameraSortHeading(column, deviceId) + (id === 'priority' ? cameraPriorityHeader(deviceId) : '');
      if (column.group && !flat) {
        if (columns[index - 1]?.group !== column.group) top.push('<th class="hc-camera-group-header" data-hubble-lane-header scope="colgroup" colspan="' + columns.filter(field => field.group === column.group).length + '"' + pinnedAt(second) + '><div data-axis-header="' + column.group + '"></div></th>');
        fields.push('<th scope="col"' + attributes + ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + third + '">' + heading + '</th>');
      } else {
        const frozen = column.frozen === undefined ? '' : ' class="hc-camera-frozen' + (column.tool ? ' hc-row-remove' : '') + '" data-hubble-frozen' + (column.edge ? '="edge"' : '');
        const place = ' data-hubble-pinned style="--hubble-sheet-pinned-top:' + second + (column.frozen === undefined ? '' : ';left:' + column.frozen + 'px;--hubble-frozen-left:' + column.frozen + 'px') + '"';
        top.push('<th scope="col" rowspan="' + (hasGroups ? 2 : 1) + '"' + frozen + attributes + place + '>' + heading + '</th>');
      }
    }
    return '<colgroup>' + columns.map(column => '<col' + (column.gap ? ' data-camera-gap' : column.placeholder || column.tool ? '' : ' data-hubble-column="' + column.id + '" data-label="' + esc(column.label) + '"') + ' style="width:' + column.width + 'px">').join('') + '</colgroup><thead>' + cameraColumnBands(columns, deviceId) + '<tr>' + top.join('') + '</tr>' + (fields.length ? '<tr>' + fields.join('') + '</tr>' : '') + '</thead>';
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
        // On Configuration every lane's header is Hubble's: its name, its fold and how many more it holds.
        const setup = id === cameraSetupSheet;
        void mountSpreadsheetColumnGroup({ root: slot, getGroup: () => setup ? setupLaneGroup(id, axis) : cameraAxisGroup(id, axis),
          onChange(next) {
            const focused = slot.contains(document.activeElement) ? document.activeElement : null;
            if (setup && !cameraAxes.includes(axis)) {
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
    // Configuration's lanes are dragged by their headers, as the Button Matrix's action columns are (hold, then drag).
    // Camera stays first: it holds the frozen number and name.
    let reorder;
    if (id === cameraSetupSheet) void mountSpreadsheetReorder({ root: table,
      getItems: () => cameraSheetView(id) === 'columns' ? [] : [...table.querySelectorAll('thead th[data-camera-lane]:not([data-camera-lane="camera"])')].map(head => {
        const lane = head.dataset.cameraLane, names = setupLaneColumnIds(table, lane).map(field => table.querySelector('thead th[data-field-header="' + CSS.escape(field) + '"]')).filter(Boolean);
        return { id: lane, label: setupLaneLabels[lane] + ' lane', axis: 'column', scope: 'lanes', handle: head, elements: [head, ...names] };
      }),
      onMove(move) { if (move.scope === 'lanes' && move.ids.length === 1) moveSetupLane(move.ids[0], move.beforeId); },
      onError: error => toast(error.message),
    }).then(controls => { if (disposed) controls.dispose(); else { reorder = controls; reorder.refresh(); } }).catch(() => {});
    const refreshAll = () => { refresh(); reorder?.refresh(); };
    refresh();
    return { refresh: refreshAll, dispose() { disposed = true; for (const group of groups.values()) group.controls?.dispose(); resize?.dispose(); reorder?.dispose(); } };
  }
  // Configuration: a header for each lane, each holding Hubble's group control (its name, its collapse box and how many
  // more columns it holds), with the gap's bare sheet between. A lane is dragged by its header (data-camera-lane,
  // mountCameraLayoutControls).
  function setupLaneHeads(columns){
    const lanes=[];
    for(const column of columns){const last=lanes.at(-1);if(last?.id===column.lane)last.count++;else lanes.push({id:column.lane,count:1});}
    return '<tr class="hc-camera-bands">'+lanes.map(lane=>lane.id==='gutter'
      ?'<th colspan="'+lane.count+'" scope="colgroup" class="hc-camera-band hc-camera-band-gutter" data-hubble-lane-header data-hubble-pinned></th>'
      :lane.id==='gap'?'<th aria-hidden="true" '+SPREADSHEET_LANE_ATTRIBUTES.gap+' data-hubble-pinned></th>'
      :'<th colspan="'+lane.count+'" scope="colgroup" class="hc-camera-band hc-camera-band-'+lane.id+'" data-hubble-lane-header data-hubble-pinned data-camera-lane="'+lane.id+'"'+(lane.id==='camera'?'':' data-hubble-tip="Drag to move the '+setupLaneLabels[lane.id]+' lane"')+'><div data-axis-header="'+lane.id+'"></div></th>').join('')+'</tr>';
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

  // A tab is a saved way of looking at one controller's cameras: which settings it
  // shows, their sizes, and which way round the sheet is. The tab strip is gone from the
  // page, so each sheet shows the tab it was last on, and the saved tabs are kept as they
  // were so an older version of this module still opens them.
  const cameraSheetsByDevice = {};
  const settingHeaderId = 'hc:setting';
  function cameraSheetState(id) {
    return cameraSheetsByDevice[id] ??= { activeSheetId: 'settings', sheets: [{ id: 'settings', name: 'Settings', view: 'rows' }] };
  }
  function activeCameraSheet(id) {
    const state = cameraSheetState(id);
    return state.sheets.find(sheet => sheet.id === state.activeSheetId) ?? state.sheets[0];
  }
  function cameraSheetView(id) { return activeCameraSheet(id).view; }
  function liveCameraSheet(id) {
    return { layout: cameraLayout(id), hidden: [...hiddenCameraColumns(id)], expanded: axisGroups(id) };
  }
  function cameraSheetList(id) {
    const active = activeCameraSheet(id);
    return cameraSheetState(id).sheets.map(sheet => ({ ...sheet, ...(sheet === active ? liveCameraSheet(id) : {}) }));
  }
  function showCameraSheet(id, sheet) {
    cameraSheetState(id).activeSheetId = sheet.id;
    cameraLayouts.set(id, copyPresentation(sheet.layout));
    hiddenCameraColumnsByDevice[id] = new Set(sheet.hidden);
    axisGroupsByDevice[id] = { ...sheet.expanded };
  }
  function setCameraSheetView(id, view) {
    if (cameraSheetView(id) !== view) changeCameraPresentation(id, () => { activeCameraSheet(id).view = view; });
  }
  // The tab on screen is saved in the existing layout fields, so an older version of
  // this module still opens the workspace showing that tab.
  function cameraSheetsRecord(id, sheets, activeSheetId) {
    return { activeSheetId, sheets: sheets.map(({ layout, hidden, expanded, ...sheet }) => sheet.id === activeSheetId ? sheet : { ...sheet, layout: pruneCameraLayout(id, layout), hidden, expanded }) };
  }
  function saveCameraSheets() {
    return Object.fromEntries(sheetOwners().map(d => [d.id, cameraSheetsRecord(d.id, cameraSheetList(d.id), cameraSheetState(d.id).activeSheetId)]));
  }
  function restoreCameraSheets(data) {
    for (const id of Object.keys(cameraSheetsByDevice)) delete cameraSheetsByDevice[id];
    const known = new Set(cameraSheetSections().flatMap(section => section.fields.map(field => field.id)));
    for (const d of sheetOwners()) {
      const saved = data.cameraSheetsByDevice?.[d.id];
      if (!Array.isArray(saved?.sheets)) continue;
      const sheets = [];
      for (const sheet of saved.sheets) {
        const name = typeof sheet?.name === 'string' ? sheet.name.trim() : '';
        if (typeof sheet?.id !== 'string' || !sheet.id || !name || sheets.some(item => item.id === sheet.id)) continue;
        const expanded = Object.fromEntries([...cameraAxes, ...(d.id === cameraSetupSheet ? foldingSetupLanes : [])].map(axis => [axis, cameraAxes.includes(axis) ? sheet.expanded?.[axis] === true : sheet.expanded?.[axis] !== false]));
        sheets.push({ id: sheet.id, name, view: sheet.view === 'columns' ? 'columns' : 'rows', layout: cleanCameraLayout(d.id, sheet.layout), hidden: Array.isArray(sheet.hidden) ? sheet.hidden.filter(field => known.has(field)) : [], expanded });
      }
      if (!sheets.length) continue;
      const active = sheets.find(sheet => sheet.id === saved.activeSheetId);
      cameraSheetsByDevice[d.id] = { activeSheetId: (active ?? sheets[0]).id, sheets };
      if (!active) showCameraSheet(d.id, sheets[0]);
    }
  }
  function cameraCellPosition(deviceId, cameraId, field) {
    const flipped = cameraSheetView(deviceId) === 'columns';
    return ' data-camera="' + esc(cameraId) + '" data-hubble-column="' + esc(flipped ? cameraId : field) + '" data-hubble-row="' + esc(flipped ? field : cameraId) + '"';
  }
  // Rows or columns is Hubble's segmented choice, in a place the sheet's strip keeps for it.
  function cameraViewControl(id) { return controlSlot('camera-view', id, 'hc-camera-view'); }
  controlMounts['camera-view'] = (root, id) => hubbleSegmented({ root, label: 'Layout', layout: 'inline',
    getState: () => ({ value: cameraSheetView(id), options: [{ value: 'rows', label: 'Cameras in rows' }, { value: 'columns', label: 'Cameras in columns' }] }),
    onValueChange: view => setCameraSheetView(id, view) });
  function paintCameraView() { placeControls(); }
  const cameraHeading = camera => '<strong>' + esc(camera.number) + '</strong><span>' + esc(camera.name) + '</span>';
  function cameraColumnSection(field) {
    if (field.lane && !field.group) return { id: field.lane, label: setupLaneLabels[field.lane] ?? '', ...(foldingSetupLanes.includes(field.lane) ? { axis: field.lane } : {}) };
    if (field.group) return { id: field.group, label: axisName(field.group), axis: field.group };
    if (isAssignmentField(field.id)) return { id: 'route', label: 'REMI' };
    if (field.id === 'sync') return { id: 'sync', label: 'Sync' };
    if (field.id === 'lens' || field.id === 'connection') return { id: 'lens', label: 'Lens' };
    return { id: 'camera', label: 'Camera' };
  }
  function flippedCameraGrid(rows, columns, deviceId, cell) {
    const layout = cameraLayout(deviceId), width = camera => layout.cameraWidths?.[camera.id] ?? 168;
    const fields = columns.filter(column => column.id !== 'row' && !column.tool && !column.gap).map(({ frozen, ...field }) => ({ ...field, label: cameraSortLabels[field.id] ?? field.label }));
    // The settings' names stay at the left (frozen, casting the shadow) and the cameras' headings at the top (pinned).
    const frozen = ' class="hc-camera-frozen" data-hubble-frozen="edge" style="left:0;--hubble-frozen-left:0px"';
    const head = '<colgroup><col style="width:' + (layout.settingWidth ?? 190) + 'px">' + rows.map(camera => '<col data-hubble-column="' + esc(camera.id) + '" data-label="Camera ' + esc(camera.number) + '" style="width:' + width(camera) + 'px">').join('') + '</colgroup>' +
      '<thead><tr><th scope="col"' + frozen + ' data-hubble-corner data-hubble-pinned data-setting-header>Setting</th>' + rows.map(camera => '<th scope="col" data-camera-header="' + esc(camera.id) + '" data-hubble-column-heading data-hubble-column="' + esc(camera.id) + '" data-hubble-pinned data-hubble-tip="' + esc(camera.name) + '"><div class="hc-camera-heading" data-camera-heading="' + esc(camera.id) + '">' + cameraHeading(camera) + '</div></th>').join('') + '</tr></thead>';
    let section = null, body = '';
    for (const field of fields) {
      const band = cameraColumnSection(field);
      if (band.id !== section) {
        section = band.id;
        body += '<tr class="hc-camera-section-row"><td class="hc-camera-frozen hc-camera-section-label" data-hubble-lane-header data-hubble-frozen="edge" style="left:0;--hubble-frozen-left:0px" role="rowheader">' + (band.axis ? '<div data-axis-header="' + band.axis + '"></div>' : esc(band.label)) + '</td>' + (rows.length ? '<td class="hc-camera-section-rest" data-hubble-lane-header colspan="' + rows.length + '"></td>' : '') + '</tr>';
      }
      if (field.placeholder) continue;
      body += '<tr data-setting="' + field.id + '"><td class="hc-camera-frozen hc-camera-setting-label" data-hubble-column-heading data-hubble-frozen="edge" style="left:0;--hubble-frozen-left:0px" role="rowheader"' + cameraSortAria(field, deviceId) + '>' + cameraSortHeading(field, deviceId) + '</td>' + rows.map(camera => { initializeLensFields(camera); return cell(camera, field); }).join('') + '</tr>';
    }
    return head + '<tbody>' + body + '</tbody>';
  }
  // Cameras as columns have no row of their own, so their cells are found by camera.
  function paintCameraColumn(item) {
    const id = CSS.escape(item.id);
    root.querySelectorAll('tr[data-setting] td[data-camera="' + id + '"]').forEach(cell => {
      const control = cell.querySelector('[data-field]');
      if (control) cell.classList.toggle('hc-changed', item.dirty.has(control.dataset.field) || routeChanged(item, control.dataset.field));
      if (item.deleting) cell.querySelectorAll('[data-field]').forEach(element => { element.toggleAttribute('data-cv-off', true); });
    });
    root.querySelectorAll('[data-camera-heading="' + id + '"]').forEach(heading => {
      const markup = cameraHeading(item);
      if (heading.innerHTML !== markup) heading.innerHTML = markup;
      setTip(heading.closest('th'), item.name);
    });
  }
  function flippedResizeItems(table) {
    return [
      ...[...table.querySelectorAll('th[data-setting-header],th[data-camera-header]')].map(header => {
        const camera = header.dataset.cameraHeader;
        return { id: camera ?? settingHeaderId, header, axis: 'column', label: camera ? 'camera ' + (cameras.find(item => item.id === camera)?.number ?? '') : 'setting names', size: header.offsetWidth, min: camera ? 72 : 100, max: 640 };
      }),
      ...[...table.tBodies[0].querySelectorAll('tr[data-setting]')].map(row => ({ id: row.dataset.setting, header: row.cells[0], axis: 'row', label: cameraFieldName(row.dataset.setting) + ' row', size: row.offsetHeight, min: 30, max: 240 })),
    ];
  }
  function resizeFlippedSheet(id, item, axis, size) {
    const layout = cameraLayout(id);
    if (axis === 'row') (layout.settingHeights ??= {})[item] = size;
    else if (item === settingHeaderId) layout.settingWidth = size;
    else (layout.cameraWidths ??= {})[item] = size;
  }

  const cameraSortByDevice={};
  const cameraSortFields=cameraColumnSections().flatMap(section=>section.fields.filter(field=>!field.summary&&!field.id.startsWith('remi:')).map(field=>field.id));
  const cameraSortLabels=Object.fromEntries(cameraColumnSections().flatMap(section=>section.fields.filter(field=>!field.summary).map(field=>[field.id,field.label])));
  function cameraSort(id){return cameraSortByDevice[id]||(cameraSortByDevice[id]={field:'number',direction:'asc'});}
  function sortCameraValue(camera,field){
    if(field==='controlEnabled')return cameraControlEnabled(camera)?'1':'0';
    if(isAssignmentField(field))return assignmentSortValue(camera,field);
    if(field==='model'&&importedCamera(camera))return remiModelName(camera);
    if(irisSwapCell(camera,field))return irisSwapValue(camera);
    if(isLensSetting(field)&&!lensFieldUsed(camera,field))return '';
    if(field==='control')return connectionText(camera.online);
    if(field==='recording')return cameraRecordingText(camera.id);
    if(field==='priority')return cameraPriorityShown(camera)??'';
    if(field==='cameraStatus')return cameraStatusText(camera.id);
    if(field==='sync')return camera.result||'';
    if(field==='ip'&&camera.model==='Alpha-USB')return camera.usb||'';
    if(['port','login','password'].includes(field)&&camera.model==='Alpha-USB')return '';
    if(field==='connection'){const capabilities=lensCapabilities(camera);return capabilities.ip?camera.lensIp||'':capabilities.port?camera.lensPort||'':'';}
    return String(camera[field]??'').trim();
  }
  function sortCameraRows(rows,id){
    const sort=cameraSort(id),direction=sort.direction==='desc'?-1:1;
    return rows.map((row,index)=>({row,index})).sort((a,b)=>{
      const left=sortCameraValue(a.row,sort.field),right=sortCameraValue(b.row,sort.field);
      if(!left||!right)return left? -1:right?1:a.index-b.index;
      return direction*left.localeCompare(right,undefined,{numeric:true,sensitivity:'base'})||a.index-b.index;
    }).map(entry=>entry.row);
  }
  function cameraSortAria(column,id){
    if(!cameraSortFields.includes(column.id))return '';
    const sort=cameraSort(id);return ' data-sort-header="'+column.id+'" aria-sort="'+(sort.field===column.id?(sort.direction==='asc'?'ascending':'descending'):'none')+'"';
  }
  function cameraSortHeading(column,id){
    // A REMI Matrix column is a controller, and its heading carries the link to that controller's page.
    if(!cameraSortFields.includes(column.id))return String(column.id).startsWith('remi:')?'<span class="hc-controller-heading'+(blankDevice(column.id.slice(5))?' hc-not-here" data-hubble-tip="'+esc(column.label+' isn’t here yet. What you set is kept for when it arrives.'):'')+'">'+esc(column.label)+'</span>'+controllerOpener(column.id.slice(5)):esc(column.label);
    const sort=cameraSort(id),label=cameraSortLabels[column.id]||column.label;
    return '<button type="button" class="hc-sort-heading" data-hubble-sort="'+(sort.field===column.id?sort.direction==='asc'?'ascending':'descending':'none')+'" data-hubble-key="sort-cameras:'+id+':'+column.id+'" data-action="sort-cameras" data-id="'+id+'" data-sort-field="'+column.id+'" aria-label="Sort by '+esc(label)+'">'+column.label+'</button>';
  }
  function restoreCameraSorting(data){
    for(const[id,sort]of Object.entries(data.cameraSortByDevice||{}))if(sheetOwner(id)&&sort&&cameraSortFields.includes(sort.field)&&['asc','desc'].includes(sort.direction))cameraSortByDevice[id]={field:sort.field,direction:sort.direction};
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-action="sort-cameras"]');if(!button)return;
    const id=button.dataset.id,field=button.dataset.sortField,previous=cameraSort(id);
    cameraSortByDevice[id]={field,direction:previous.field===field&&previous.direction==='asc'?'desc':'asc'};
    renderCameras();remember();root.querySelector('[data-controller="'+id+'"] [data-sort-field="'+field+'"]')?.focus({preventScroll:true});
  });

  function plainRow(item){const {deleting,...saved}=item;return {...saved,dirty:[...(item.dirty||[])],jobs:0};}
  function snapshotPlan(uiState){return {formatVersion:1,devices:devices.map(({modelCatalog,models,lensOptions,snapshot,...item})=>({...item})),cameras:cameras.filter(row=>row.device!=='').map(plainRow),lans:lans.map(plainRow),uiState,cameraLogins:savedCameraLogins(),savedDevices:savedDeviceList(),defaults:savedDefaults()};}
  // Where the page is goes to this copy's own place, and the plan is written only when something in it changed. What a
  // save writes is taken when its turn comes, after the edit is on screen, so a save queued behind another writes what
  // the page holds then (ui-plan-follow.js). The page says Saving at once, as it always has, unless all that moved is
  // where the page is (a tab, sort or expand), which writes nothing; a write that starts anyway says so then.
  let rememberedPlace='';
  function persistPlan(uiState){
    const place=splitUiState(uiState).view,placeText=JSON.stringify(place),moved=placeText!==rememberedPlace;
    rememberedPlace=placeText;savePageView(place);
    const sequence=++saveSequence;
    if(!moved&&persistence!=='saving'){persistence='saving';syncSummary();}
    let ticket=null;
    return moduleBridge.save(()=>{ticket=presentationLedger.ticket();return repairPresentationPlan(currentPlan(),ticket);},()=>{if(ticket)presentationLedger.saved(ticket);},()=>{if(ticket)rejectPresentation(ticket);},()=>{persistence='saving';syncSummary();}).then(()=>{if(sequence===saveSequence&&persistence!=='saved'){persistence='saved';syncSummary();}}).catch(error=>{
      // Another project was opened while this was on its way: the page reads that project, and this edit belonged to the one before.
      if(moduleBridge.isProjectChanged?.(error)){void reloadOpenProject();return;}
      if(sequence===saveSequence){persistence='failed';syncSummary();}toast(error.message||'Changes could not be saved');});
  }
  function restoredRow(row){
    const dirty=new Set(row.dirty||[]);
    // Lens None sends nothing, so it is never an unsent change: earlier versions marked it on every new
    // row. A camera already on a controller keeps a changed lens, since None then takes its lens off.
    if(!row.lens||row.lens==='None'){dirty.delete('lensPort');if(!row.elementKey)dirty.delete('lens');}
    const restored={...row,deleting:false,dirty,revision:Number(row.revision||0),jobs:0};
    // Earlier versions kept a RIO's own lens port as RIO-90-153 : 1, which reads Port 1 now (lens-connection.ts).
    const serial=device(row.device)?.serial;
    if(serial&&row.lensPort)restored.lensPort=lensConnectionShown(serial,row.lensPort);
    if(serial&&row.sentValues&&typeof row.sentValues.lensPort==='string')restored.sentValues={...row.sentValues,lensPort:lensConnectionShown(serial,row.sentValues.lensPort)};
    if(row.lens!==undefined&&!Array.isArray(row.enabledLensAxes)){
      restored.enabledLensAxes=[...new Set([...dirty].map(lensAxisForField).filter(Boolean))];
    }
    // A live update used to put a changed address back on Keep, which Send then refused. Typing an
    // address picks Replace or Add (Edit on a WAN), so a row saved that way gets the same again.
    if(row.operation==='Keep'&&row.planned!==undefined&&dirty.has('planned')&&row.planned!==row.current){
      restored.operation=row.type==='WAN'?'Edit':!row.current?'Add':row.planned?'Replace':'Delete';
    }
    return restored;
  }
  // One controller element is one row. A row whose send created an element the controller had already
  // reported was briefly listed twice; the copy that holds no edit of its own goes.
  function withoutDuplicateRows(collection){
    const kept=new Map();
    for(const row of collection){
      if(!row.elementKey){continue;}
      const id=row.device+'\u0000'+row.elementKey,other=kept.get(id);
      const ownsWork=item=>item.pending||item.jobs||item.dirty?.size;
      if(!other||ownsWork(row)&&!ownsWork(other))kept.set(id,row);
    }
    return collection.filter(row=>!row.elementKey||kept.get(row.device+'\u0000'+row.elementKey)===row);
  }
  // Earlier versions stored made-up motor and limit values on every camera, even with the axis off.
  const formerLensDefaults={irisMotor:'3',zoomMotor:'5',focusMotor:'2',irisMin:'1.6',irisMax:'32',irisTorque:'2',zoomTorque:'2',focusTorque:'2',irisDirection:'left',zoomDirection:'left',focusDirection:'left'};
  function withoutFormerLensDefaults(row){
    for(const [field,value] of Object.entries(formerLensDefaults)){
      if(row[field]===value&&!row.dirty.has(field)&&!row.enabledLensAxes?.includes(lensAxisForField(field)))delete row[field];
    }
    return row;
  }
  const manualDiscoveries=new Map();let scanDiscoveries=[],addingDiscovered=false;
  function mergeDiscoveries(){
    const merged=new Map();
    for(const candidate of [...scanDiscoveries,...manualDiscoveries.values()]){const previous=merged.get(candidate.serial);merged.set(candidate.serial,{...previous,...candidate,addresses:[...new Set([...(previous?.addresses||[]),...(candidate.addresses||[]),candidate.address].filter(Boolean))]});}
    results=[...merged.values()];renderResults();
  }
  function applyReceipts(plan){
    for(const collection of ['cameras','lans'])for(const saved of plan[collection]||[]){const local=(collection==='cameras'?cameras:lans).find(item=>item.id===saved.id);if(local)for(const field of ['elementKey','newElementKey','createState','needsInitialization'])if(saved[field]!==undefined)local[field]=saved[field];}
    const before=lans.length;
    lans=withoutDuplicateRows(lans);
    if(lans.length!==before){renderLans();remember();}
  }
  let liveObservations={};
  // Online and Offline only come from something that answered, or from a connection that was tried and failed.
  // An RCP, RIO or Gateway reads only from its MQTT connection.
  function controllerConnection(d){return (cameraControlDevice(d)?cameraControlState.controllers?.[d.id]:null)??null;}
  function cameraConnection(camera,controller){
    // Status reads the same MQTT state, so the two columns can't disagree.
    const reported=cameraControlDevice(controller)?cameraControlState.cameras?.[camera.id]?.online:null;
    return typeof reported==='boolean'?reported:controller?.online===false?false:null;
  }
  function connectionNote(d){
    if(d.online==null)return 'Not checked yet';
    if(!d.online)return 'Last reported offline';
    return 'Connected at '+(d.address||d.base);
  }
  function uncheckedCount(rows,separator){const count=rows.filter(row=>row.online==null).length;return count?separator+count+' not checked':'';}
  function syncConnections(){
    if(!moduleBridge||moduleBridge.preview)return;
    const turned=new Set();
    for(const d of devices){
      const was=d.online;
      d.online=controllerConnection(d);d.lastSeen=liveObservations[d.id]?.lastSeen||d.lastSeen;
      if(d.online!==was)turned.add(d.id);
      const markup=status(d.online);
      root.querySelectorAll('[data-controller="'+d.id+'"] .hc-controller-header > .hc-status,[data-network-controller="'+d.id+'"] .hc-controller-header > .hc-status').forEach(mark=>{
        // Compared by what it says: the browser writes the markup back differently than it was given, so the text of it never matches.
        const next=document.createElement('template');next.innerHTML=markup;const drawn=next.content.firstElementChild;
        if(mark.className!==drawn.className||mark.textContent!==drawn.textContent)mark.replaceWith(drawn);
      });
      const note=root.querySelector('[data-controller="'+d.id+'"] [data-connection-note]');setText(note,connectionNote(d));
    }
    const rows=new Map();
    for(const camera of cameras){camera.online=cameraConnection(camera,device(camera.device));rows.set(camera.id,camera);}
    // A camera send that waited for its controller goes once that controller's settings socket is open (ui-send-workflows.js).
    sendWhenConnected();
    let painted=false;
    root.querySelectorAll('td[data-column="control"]').forEach(cell=>{
      const camera=rows.get(cell.dataset.camera);if(!camera)return;
      const markup=status(camera.online);if(paintedMarkup(cell)!==markup){cell.innerHTML=markup;cell.paintedMarkup=markup;painted=true;}
    });
    // A change not sent says Pending in Sync while its controller is offline, as Hubble's tag on its cell does (syncResult),
    // so a camera's Sync is drawn again when its controller goes offline or comes back.
    if(turned.size)for(const camera of cameras)if(turned.has(camera.device))root.querySelectorAll('[data-sync-id="'+camera.id+'"]').forEach(el=>{el.innerHTML=resultMark(syncResult(camera));painted=true;});
    if(painted)refreshCameraStates();
  }
  async function initializeBackend(){
    action('scan').insertAdjacentHTML('beforebegin','<select data-hubble-field data-hubble-key="discovery-method" data-role="discovery-method" aria-label="Discovery method"><option value="ping">Fast IP discovery</option><option value="broadcast">Broadcast discovery</option></select>');ui.discoveryMethod='ping';ui.discoveryVersion=2;
    $('discovery-method').addEventListener('change',()=>{ui.discoveryMethod=$('discovery-method').value;remember();});
    try{
      // Which Columns menu this Hubble has decides what the first drawing of the sheets shows.
      const [plan,place]=await Promise.all([moduleBridge.read(),readPageView()]);
      applyCameraControlState(await moduleBridge.controlState());
      await restoreCameraChoiceCatalogs();
      if(plan){restoreSavedLists(plan);devices.splice(0,devices.length,...plan.devices);cameras=(plan.cameras||[]).map(row=>withoutFormerLensDefaults(restoredRow(row)));lans=withoutDuplicateRows((plan.lans||[]).map(restoredRow));deviceOrder=devices.map(item=>item.id);openControllers.clear();if(devices[0])openControllers.add(devices[0].id);syncConnections();syncFilter();renderLans();renderCameras();const saved=withPageView(plan.uiState,place,true);if(saved)restore(saved);}
      rememberedPlace=JSON.stringify(splitUiState(uiStateSnapshot())?.view??null);
      moduleBridge.onReceipt(applyReceipts);
      moduleBridge.subscribe(applyLiveState);
      if(plan?.uiState?.privateContent?.ui?.discoveryVersion!==2&&ui.discoveryMethod==='broadcast')ui.discoveryMethod='ping';
      $('discovery-method').value=['ping','broadcast'].includes(ui.discoveryMethod)?ui.discoveryMethod:'ping';
      persistence='saved';syncSummary();preferBaseAddresses();void setupGuideLoadedNow();
    }catch(error){devices.splice(0);cameras=[];lans=[];renderLans();renderCameras();toast(error.message||'Configuration could not be loaded');}
    root.hidden=false;icons();
  }
  // The models a camera can be given when its controller's own list isn't loaded: the list its controller
  // gave in this session's read, otherwise every model any controller has listed plus every model
  // Cyanview offers, so a new camera with no Source yet can be any camera.
  function modelChoices(camera){
    const catalog=device(camera.device)?.modelCatalog;
    if(catalog?.length)return controllerChoices('model',catalog);
    return everyModelChoice();
  }
  function everyModelChoice(){
    const labels=[];
    for(const [key,{entries}] of cameraChoiceCatalogs){
      let parts;try{parts=JSON.parse(key);}catch{continue;}
      if(parts?.[1]==='Model')for(const item of entries)labels.push(String(item?.label??''));
    }
    // Brands stay together however the lists interleave them.
    const groups=new Map(),seen=new Set();
    for(const option of controllerChoices('model',[...labels,...cyanviewCameraModels].filter(label=>label&&label!=='Cyan - Imported').map(label=>({label})))){
      if(seen.has(option.value))continue;
      seen.add(option.value);
      const group=option.group??'';
      if(!groups.has(group))groups.set(group,[]);
      groups.get(group).push(option);
    }
    return [...groups.values()].flat();
  }
  function mergeSnapshot(snapshot){
    const current=device(snapshot.device.id);if(!current)return;
    // A snapshot is a one-off read, so it says nothing about live status.
    const savedName=current.name,online=current.online;Object.assign(current,snapshot.device);current.online=online;if(savedName&&savedName!==current.serial)current.name=savedName;
    for(const [name,remoteRows] of [['cameras',snapshot.cameras||[]],['lans',snapshot.lans||[]]]){
      const collection=name==='cameras'?cameras:lans;
      for(const remote of remoteRows){
        let local=collection.find(item=>item.device===current.id&&item.elementKey===remote.elementKey);
        // An element a row's own send is making right now is that row's, and the send links it when it finishes.
        // Once no send is running, everything the controller lists is shown: an address a failed change left
        // behind used to stay hidden here, on the device and not on the sheet (Nov 23, 2026).
        if(!local&&collection.some(item=>item.device===current.id&&item.newElementKey===remote.elementKey&&item.jobs>0))continue;
        if(local){
          const changingLens=name==='cameras'&&local.dirty.has('lens')&&local.lens!==remote.lens;
          for(const [field,value]of Object.entries(remote)){
            if(['id','device','dirty','pending','result','revision','jobs','online'].includes(field)||local.dirty.has(field))continue;
            // Replace, Add or Edit is what an unsent address change is for; the controller only ever says Keep.
            if(field==='operation'&&(local.pending||local.dirty.size))continue;
            if(changingLens&&(isLensSetting(field)||field.startsWith('lensParams')))continue;
            local[field]=value;
          }
          if(!local.pending)local.result=remote.result;
        }
        else{const row=restoredRow(remote);while(collection.some(item=>item.id===row.id))row.id+='-observed';collection.push(row);}
      }
      for(let index=collection.length-1;index>=0;index--){const local=collection[index];if(local.device===current.id&&local.elementKey&&!local.pending&&!local.jobs&&!remoteRows.some(item=>item.elementKey===local.elementKey))collection.splice(index,1);}
    }
    lans=withoutDuplicateRows(lans);
  }
  // Every report carries the last discovery's results, and each is merged: a planned box is taken over from them
  // once nothing is in its way (ui-prep-assign.js). The Devices sheet is drawn again from them only when that would
  // change it (deviceSheetIfChanged, ui-device-sheet.js): once anything had been discovered the whole sheet was drawn
  // again about three times a second with nothing changing (Dec 13, 2026).
  function mergeReportedDiscoveries(){
    deviceSheetIfChanged=true;
    try{mergeDiscoveries();}finally{deviceSheetIfChanged=false;}
  }
  function applyLiveState(values){
    if(values.observations)liveObservations=values.observations;
    if(values.cameraControl)applyCameraControlState(values.cameraControl);
    if(moduleBridge.preview)return;
    noticeConfigChanges(values.configChanges);
    noticeHeldConnections(values.configChanges);
    applyCameraEnabledJobs(values.cameraEnabledJobs);
    syncConnections();
    syncSummary();
    for(const candidate of values.lookupResults||[])manualDiscoveries.set(candidate.serial,candidate);
    const scan=values.discovery;
    if(!scan){if(values.lookupResults)mergeReportedDiscoveries();return;}
    const quick=scan.method==='broadcast',percent=quick?(scan.state==='scanning'?40:100):scan.total?Math.round(100*scan.checked/scan.total):0;
    paintScanProgress(quick||scan.state!=='scanning'?null:percent);
    $('scan-addresses').textContent=quick?(scan.results||[]).length+' found':scan.checked.toLocaleString()+' / '+scan.total.toLocaleString();
    $('scan-label').textContent=(quick?(scan.state==='scanning'?'Live discovery · ':scan.state==='complete'?'Discovery complete · ':'Discovery stopped · '):(scan.state==='scanning'?'Pinging IP addresses · ':scan.state==='complete'?'Discovery complete · ':'Discovery stopped · '))+scan.range;
    setButtonBusy(action('scan'),scan.state==='scanning'&&!quick);action('scan').disabled=!$('scan-range').value;action('stop-scan').hidden=scan.state!=='scanning';
    scanDiscoveries=scan.results||[];mergeReportedDiscoveries();
    // A failure is said once, when it is first reported, as Hubble's failure card.
    if(scan.error&&scan.error!==scanErrorSaid)toast('Discovery failed on '+scan.range,{detail:scan.error});
    scanErrorSaid=scan.error||'';
  }
  async function startLiveScan(){
    const range=$('scan-range').value==='custom'?$('custom-range').value.trim():$('scan-range').value;
    if(!range)return;
    scanDiscoveries=[];mergeDiscoveries();setButtonBusy(action('scan'),true);action('stop-scan').hidden=false;
    try{await moduleBridge.scan(range,$('discovery-method').value);}catch(error){toast('Discovery failed on '+range,{detail:error.message});setButtonBusy(action('scan'),false);action('stop-scan').hidden=true;}
  }
  let scanErrorSaid='';
  async function probeLiveIP(address){
    if(!ipv4(address)){toast('Not an IPv4 address. Enter one such as 10.20.101.200.');return;}
    try{const reply=await moduleBridge.probe(address),candidate=reply.device;manualDiscoveries.set(candidate.serial,candidate);if(!devices.some(item=>item.serial===candidate.serial))selectedResults.add(candidate.id);$('scan-label').textContent='Device lookup complete · '+address;mergeDiscoveries();}
    catch(error){toast('No device was found at '+address,{detail:error.message});}
  }
  async function addLiveResults(){
    if(addingDiscovered)return;addingDiscovered=true;let count=0;
    try{for(const candidate of results.filter(item=>selectedResults.has(item.id)&&!devices.some(d=>d.serial===item.serial))){
      if(devices.length>=128)throw new Error('Controller capacity reached');
      const snapshot=await moduleBridge.importDevice(candidate);if(cameras.length+snapshot.cameras.length>512)throw new Error('Camera capacity reached');
      devices.push(snapshot.device);
      // Adding a controller doesn't make what is already on it yours: its cameras are listed under Not set up by Hubble (Nov 21, 2026).
      // The Simulated rig is the exception, since it stands in for a rig already set up and its tour counts those cameras as yours.
      const foreign=!moduleBridge?.simulated;cameras.push(...snapshot.cameras.map(row=>({...restoredRow(row),...(foreign?{foreign:true}:{})})));lans.push(...snapshot.lans.map(restoredRow));
      // One removed earlier gets back the cameras that were kept from it (ui-device-workflows.js).
      reclaimKeptCameras(snapshot.device.id);selectedResults.delete(candidate.id);count++;
    }}catch(error){toast(error.message);}
    if(count)await restoreCameraChoiceCatalogs();
    addingDiscovered=false;syncFilter();renderResults();renderLans();renderCameras();if(count)toast(count+' devices added');remember();
  }
  async function refreshLive(){
    setButtonBusy(refreshAllButton,true);
    try{const reply=await moduleBridge.refresh();const cleared=clearPendingSends();for(const snapshot of reply.snapshots||[])mergeSnapshot(snapshot);await restoreCameraChoiceCatalogs();renderLans();renderCameras();applyLiveState({observations:reply.observations});const failed=(reply.failed||[]).map(id=>device(id)?.name||id);const clearedText=cleared?' · '+cleared+(cleared===1?' change':' changes')+' not sent cleared':'';toast((failed.length?'Could not read '+(failed.length===1?failed[0]:failed.length+' controllers'):'Settings refreshed')+clearedText);remember();}
    catch(error){toast(error.message);}
    finally{setButtonBusy(refreshAllButton,false);}
  }

  const remiPanels = new Map();
  let remiReview = '';
  const remiGroup = id => root.querySelector('[data-controller="'+id+'"]');
  const importedCamera = row => !!row.remi || [row.modelLabel,row.model].some(label => /^cyan\s*-\s*imported$/i.test(String(label||'').trim()));
  const remiModelName = row => row.remi?.origin?.model || row.name || 'Remote camera';
  const remiPeers = id => orderedDevices().filter(item => item.id !== id);
  const remiDeviceName = peer => devices.find(item => item.serial.toLowerCase() === String(peer || '').toLowerCase())?.name || peer || 'Remote source';
  function remiPanelState(id) {
    if (!remiPanels.has(id)) remiPanels.set(id, {
      // The first other device with cameras of its own, since RCPs now come first in the list (0.1.105).
      source: (remiPeers(id).find(item => cameras.some(camera => camera.device === item.id && !importedCamera(camera))) ?? remiPeers(id)[0])?.id || '', drafts: new Map(), overrides: {}, picks: new Set(),
      data: null, open: false, settings: false, busy: false, loading: false, error: '', retry: false,
    });
    return remiPanels.get(id);
  }
  function saveRemiDrafts() {
    return Object.fromEntries([...remiPanels].filter(([id,state]) => device(id) &&
      (state.drafts.size || Object.keys(state.overrides).length)).map(([id,state]) =>
      [id,{ drafts:[...state.drafts.values()], overrides:state.overrides }]));
  }
  function restoreRemiDrafts(data) {
    for (const [id,value] of Object.entries(data.remiDrafts || {})) {
      if (!device(id) || !value || !Array.isArray(value.drafts)) continue;
      const state = remiPanelState(id);
      state.drafts = new Map(value.drafts.filter(item => item?.id && ['camera','remove','tag'].includes(item.kind)).map(item => [item.id,item]));
      state.overrides = Object.fromEntries(Object.entries(value.overrides || {}).filter(([source,address]) => device(source) && typeof address === 'string' && ipv4(address)));
    }
  }
  // Each button keeps its place across a redraw by a key of its own: the panel's controller, the command and the row.
  let remiDrawing = '';
  function remiButton(name,label,disabled=false,extra='') {
    const row = /data-key="([^"]*)"/.exec(extra)?.[1];
    return '<button data-hubble-button="quiet" data-hubble-key="remi:'+esc(remiDrawing)+':'+name+(row?':'+row:'')+'" type="button" class="hc-button" data-remi-action="'+name+'"'+(disabled?' disabled':'')+extra+'>'+label+'</button>';
  }
  function remiDraw(id, panel) {
    remiDrawing = id;
    if (!panel) return;
    const state = remiPanelState(id), source = device(state.source), data = state.data;
    state.settings = panel.querySelector('details')?.open ?? state.settings;
    const unavailable = state.busy || state.loading || !data || !!data.refreshes.length || state.retry;
    const rows = data?.cameras || [], tags = data?.tags;
    const peers = remiPeers(id).map(item => {
      const duplicate = devices.some(other => other.id !== item.id && other.id !== id && other.kind === item.kind && other.name === item.name);
      return {id:item.id,label:item.name+' · '+item.kind+(duplicate?' · '+item.serial:'')};
    });
    const cameraChange = row => state.drafts.get('camera:'+state.source+':'+row.key) ||
      (row.localKey && state.drafts.get('remove:'+row.localKey));
    const wanted = row => cameraChange(row)?.enable ?? row.assigned;
    const can = (enable, selected) => rows.some(row => !row.ambiguous && (!selected || state.picks.has(row.key)) && wanted(row) !== enable);
    const tagNames = new Set([...(tags || []), ...[...state.drafts.values()].filter(item => item.kind === 'tag').map(item => item.tag)]);
    panel.innerHTML =
      '<div class="hc-remi-row"><strong>REMI cameras</strong><span class="hc-caption">Receiving on '+esc(device(id).name)+'</span><span class="hc-right"></span>'+
        remiButton('refresh','Refresh source',state.loading||state.busy)+remiButton('close','Close',state.busy)+'</div>'+
      '<div class="hc-remi-row"><label>Source <select data-hubble-field data-hubble-key="remi:'+esc(id)+':source" data-remi-source aria-label="REMI source"'+(state.busy?' disabled':'')+'>'+
        (peers.length?options(peers,state.source):'<option>Add a source in Devices</option>')+'</select></label>'+
        '<span class="hc-caption">'+esc(state.loading?'Loading cameras…':data?rows.length+' cameras on source':'')+'</span></div>'+
      (state.error?'<div class="hc-remi-row" data-hubble-notice data-tone="failure" role="status"><p data-hubble-notice-body>'+esc(state.error)+'</p>'+
        (data?.addresses.length?'<div data-hubble-notice-actions>'+remiButton('source-ip','Change source IP',state.busy)+'</div>':'')+'</div>':'')+
      (data?.refreshes.length||state.retry?'<div class="hc-remi-row"><span class="hc-pending-text">REMI refresh pending</span>'+
        remiButton('retry','Retry REMI refresh',state.busy)+'</div>':'')+
      // Hubble's table draws the rows (data-hubble-table); the state's tone is on its words, since the cell's look is Hubble's.
      (rows.length?'<div class="hc-remi-catalog" data-hubble-region><table data-hubble-table aria-label="Remote cameras">'+
        '<colgroup><col style="width:36px"><col style="width:44px"><col><col style="width:120px"><col style="width:84px"></colgroup>'+
        '<thead><tr><th scope="col"></th><th scope="col" data-hubble-table-cell="number">#</th><th scope="col">Camera name</th><th scope="col">On receiver</th><th scope="col"></th></tr></thead><tbody>'+
        rows.map(row => {
          const draft = cameraChange(row), label = row.ambiguous?'Ambiguous':draft?(draft.enable?'Not sent · add':'Not sent · removal'):row.assigned?'Added':'Available';
          return '<tr><td><input type="checkbox" data-hubble-check data-remi-pick="'+esc(row.key)+'" aria-label="Select camera '+esc(row.number+' '+row.name)+'"'+
            (state.picks.has(row.key)?' checked':'')+(unavailable||row.ambiguous?' disabled':'')+'></td><td data-hubble-table-cell="number">'+esc(row.number)+'</td><td>'+esc(row.name)+
            '</td><td><span class="'+(draft?'hc-pending-text':row.assigned?'hc-online':'hc-muted')+'">'+label+'</span></td><td>'+
            remiButton('camera',draft?'Undo':row.assigned?'Remove':'Add',unavailable||row.ambiguous,' data-key="'+esc(row.key)+'"')+'</td></tr>';
        }).join('')+'</tbody></table></div><div class="hc-remi-row">'+remiButton('add-selected','Add selected',unavailable||!can(true,true))+
        remiButton('add-all','Add all',unavailable||!can(true,false))+remiButton('remove-selected','Remove selected',unavailable||!can(false,true))+
        remiButton('remove-all','Remove all',unavailable||!can(false,false))+'</div>':'')+
      '<details class="hc-remi-settings"'+(state.settings?' open':'')+'><summary>REMI settings</summary>'+
        (source?'<div class="hc-remi-row"><label>Source IP <select data-hubble-field data-hubble-key="remi:'+esc(id)+':address" data-remi-address aria-label="Source IP"'+(state.busy?' disabled':'')+'><option value="">Automatic</option>'+
          options((data?.addresses||[]).map(address => ({id:address,label:address+(address===source.base?' · Factory':'')})),state.overrides[source.id])+'</select></label></div>':'')+
        '<div class="hc-remi-row"><span class="hc-caption">REMI tags</span>'+
        [...tagNames].map(tag => '<span class="hc-remi-chip"><span data-hubble-tag>'+esc(tag)+'</span>'+
          remiButton('tag-remove','×',state.busy,' data-tag="'+esc(tag)+'" aria-label="Remove or undo tag '+esc(tag)+'"')+'</span>').join('')+
        (Array.isArray(tags)?'<input class="hc-input" data-hubble-field data-hubble-key="remi:'+esc(id)+':new-tag" data-remi-tag aria-label="New REMI tag" placeholder="New tag" maxlength="160">'+
          remiButton('tag-add','Add tag',state.busy):'<span class="hc-caption">Tags unavailable</span>')+'</div></details>';
    icons();
  }
  async function remiLoad(id) {
    const state = remiPanelState(id);
    if (!moduleBridge || moduleBridge.preview) {
      state.error = 'REMI is available for managed devices.';
      remiDraw(id,remiGroup(id)?.querySelector('[data-remi-panel]'));
      return;
    }
    if (!device(state.source)) state.source = remiPeers(id)[0]?.id || '';
    const source = state.source, request = Symbol();
    state.request = request;
    state.loading = true;
    state.error = '';
    state.data = null;
    remiDraw(id,remiGroup(id)?.querySelector('[data-remi-panel]'));
    try {
      const data = await moduleBridge.remiState({receiver:id,source});
      if (state.request !== request) return;
      state.data = data;
      state.retry = !!data.refreshes.length;
    } catch (error) {
      if (state.request === request) state.error = error.message || 'REMI cameras could not be read';
    } finally {
      if (state.request === request) {
        state.loading = false;
        remiDraw(id,remiGroup(id)?.querySelector('[data-remi-panel]'));
      }
    }
  }
  function remiOpen(id) {
    const state = remiPanelState(id);
    state.open = true;
    renderCameras();
    void remiLoad(id);
  }
  async function remiRefreshSheets() {
    const result = await moduleBridge.refresh();
    for (const snapshot of result.snapshots || []) mergeOwn(snapshot);
    applyLiveState({observations:result.observations});
    renderLans();
    renderCameras();
    remember();
    await Promise.all([...remiPanels].filter(([id,state]) => state.open && device(id)).map(([id]) => remiLoad(id)));
  }
  async function remiSend(id, items, retry = false) {
    const state = remiPanelState(id);
    if (state.busy) return;
    state.busy = true;
    state.error = '';
    syncSummary();
    remiDraw(id,remiGroup(id)?.querySelector('[data-remi-panel]'));
    try {
      const report = await moduleBridge.remiSend({receiver:id,items,...(retry?{operation:'retry'}:{})});
      for (const result of report.results || []) {
        const sent = items.find(item => item.id === result.id);
        if (sent && result.verified && state.drafts.get(sent.id) === sent) state.drafts.delete(sent.id);
      }
      if (report.snapshot) mergeOwn(report.snapshot);
      if (report.refresh) await remiRefreshSheets();
      if (state.open) await remiLoad(id);
      const failed = report.results?.filter(item => item.error) || [];
      state.error = failed.length ? failed[0].error : '';
      toast(failed.length ? state.error : retry ? 'REMI refresh complete' : 'REMI changes verified');
    } catch (error) {
      state.error = error.message || 'REMI changes could not be confirmed';
      toast(state.error);
    } finally {
      state.busy = false;
      renderCameras();
      remember();
    }
  }
  function remiStage(id, items) {
    const state = remiPanelState(id);
    for (const item of items) {
      if (item.kind === 'camera' && item.enable === item.assigned) state.drafts.delete(item.id);
      else state.drafts.set(item.id,item);
    }
    renderCameras();
    remember();
    if (ui.sendMode === 'Auto send') {
      const pending = items.filter(item => state.drafts.get(item.id) === item);
      if (pending.length) void remiSend(id,pending);
    }
  }
  function remiShowReview(id) {
    remiReview = id;
    const drafts = [...remiPanelState(id).drafts.values()];
    const local = pendingCameras(id);
    const changes = [...drafts.map(item => {
      if (item.kind === 'tag') return item.enable?'Add REMI tag':'Remove REMI tag';
      return (item.enable?'Import ':'Remove ')+item.label+(item.source&&device(item.source)?' · '+device(item.source).name:'');
    }), ...local.map(row => 'Update camera '+row.number+' · '+row.name)];
    modalLayer.innerHTML = '<section class="hc-modal" aria-label="Send camera changes">'+
      '<div class="hc-modal-head"><div><h3>Send camera changes</h3><p>'+esc(device(id).name)+'</p></div>'+
      '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">'+icon('x')+'</button></div>'+
      '<div class="hc-modal-body">'+changes.map(label => '<div class="hc-change-item">'+esc(label)+'</div>').join('')+'</div>'+
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button>'+
      '<button class="hc-primary" data-hubble-button="main" data-remi-apply>Send '+changes.length+(changes.length===1?' change':' changes')+'</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-remi-apply]').focus();
  }
  const syncCameraSummary = syncSummary;
  syncSummary = function() {
    syncCameraSummary();
    let total = 0;
    for (const [id,state] of remiPanels) {
      const group = remiGroup(id);
      if (!group) continue;
      const pending = state.drafts.size+pendingCameras(id).length;
      total += state.drafts.size;
      if (state.drafts.size || state.busy || state.retry) {
        group.querySelector('[data-controller-pending]').textContent = state.retry?'REMI refresh not sent':state.busy?'Sending REMI changes':pending+' not sent';
        const send = group.querySelector('[data-action="send-controller"]');
        send.disabled = !pending || state.busy || cameras.some(row => row.device===id&&row.jobs);
        setAttr(send, 'data-hubble-count', pending);
      }
    }
    if (total) {
      $('pending-summary').textContent = (total+pendingCameras().length+pendingLans().length)+' changes not sent';
      $('pending-summary').classList.add('hc-changes-label');
    }
  };
  const renderCameraSheets = renderCameras;
  renderCameras = function() {
    const focus = cameraSheetFocus();
    for (const panel of root.querySelectorAll('[data-remi-panel]')) {
      const state = remiPanelState(panel.dataset.remiPanel);
      state.settings = panel.querySelector('details')?.open ?? state.settings;
    }
    renderCameraSheets();
    for (const item of devices) {
      const group = remiGroup(item.id);
      if (!group) continue;
      group.querySelector('[data-control="camera-count"]')?.insertAdjacentHTML('afterend', '<button data-hubble-button="quiet" data-hubble-key="open-remi-panel:' + esc(item.id) + '" type="button" class="hc-button" data-action="open-remi-panel" data-id="' + esc(item.id) + '" aria-expanded="' + !!remiPanels.get(item.id)?.open + '">REMI cameras</button>');
      const state = remiPanels.get(item.id);
      if (state?.open) {
        const panel = document.createElement('section');
        panel.className = 'hc-remi-panel';
        panel.dataset.remiPanel = item.id;
        panel.setAttribute('aria-label','REMI on '+item.name);
        group.querySelector('.hc-controller-tools').after(panel);
        remiDraw(item.id,panel);
      }
      for (const row of cameras.filter(row => row.device===item.id&&importedCamera(row))) {
        const selector = 'td[data-camera="'+CSS.escape(row.id)+'"]';
        for (const field of group.querySelectorAll(selector+' [data-field]:not([data-field="controlEnabled"])')) field.toggleAttribute('data-cv-off', true);
        const model = group.querySelector(selector+'[data-column="model"]');
        if (model) {
          const origin = row.remi?.origin, camera = remiModelName(row);
          const source = remiDeviceName(origin?.serial || row.remi?.peer || row.remiPeer);
          // Hubble's two lines in a cell: the model, and under it (beside it from 14px text) where the copy is from.
          model.innerHTML = '<span data-hubble-cell-lines data-hubble-tip="'+esc(camera+' · '+source)+'">'+
            '<span data-remi-model>'+esc(camera)+'</span><span data-hubble-cell-note data-remi-model-source>'+esc(source)+'</span></span>';
        }
      }
    }
    icons();
    refreshCameraSheets(focus);
  };
  root.addEventListener('change',event => {
    const input = event.target;
    const panel = input.closest('[data-remi-panel]');
    if (!panel) return;
    const id = panel.dataset.remiPanel, state = remiPanelState(id);
    if (input.hasAttribute('data-remi-source')) {
      state.source = input.value;
      state.picks.clear();
      void remiLoad(id);
    } else if (input.hasAttribute('data-remi-address')) {
      if (input.value) state.overrides[state.source] = input.value;
      else delete state.overrides[state.source];
      for (const item of state.drafts.values()) if (item.kind==='camera' && item.source===state.source && item.enable) {
        item.address = input.value || '';
      }
      remember();
    } else if (input.dataset.remiPick) {
      const key = input.dataset.remiPick;
      if (input.checked) state.picks.add(key); else state.picks.delete(key);
      remiDraw(id,panel);
      [...panel.querySelectorAll('[data-remi-pick]')].find(input=>input.dataset.remiPick===key)?.focus();
    }
  },true);
  root.addEventListener('click',event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.action === 'open-remi-panel' && device(button.dataset.id)) {
      const id = button.dataset.id;
      if (remiPanelState(id).open) { remiPanelState(id).open = false; renderCameras(); return; }
      remiOpen(id);
      remiGroup(id)?.querySelector('[data-remi-source]')?.focus();
      return;
    }
    if (button.hasAttribute('data-remi-apply')) {
      const id = remiReview;
      closePageDialog();
      const local = pendingCameras(id);
      void remiSend(id,[...remiPanelState(id).drafts.values()]).then(() => {
        if (local.length) void sendItems(local,'camera');
      });
      return;
    }
    const id = button.dataset.id;
    if (button.dataset.action==='send-controller' && remiPanels.get(id)?.drafts.size) {
      event.stopImmediatePropagation();
      remiShowReview(id);
      return;
    }
    const panel = button.closest('[data-remi-panel]'), command = button.dataset.remiAction;
    if (!panel || !command) return;
    const receiver = panel.dataset.remiPanel, state = remiPanelState(receiver);
    if (command==='close') {
      state.open = false;
      renderCameras();
      remiGroup(receiver)?.querySelector('[data-action="open-remi-panel"]')?.focus();
    } else if (command==='refresh') void remiLoad(receiver);
    else if (command==='retry') void remiSend(receiver,[],true);
    else if (command==='source-ip') {
      panel.querySelector('details').open=true;
      panel.querySelector('[data-remi-address]')?.focus();
    }
    else if (command==='tag-add'||command==='tag-remove') {
      const enable = command==='tag-add', tag = enable?panel.querySelector('[data-remi-tag]').value.trim():button.dataset.tag;
      if (!tag || tag.includes(',')) { toast('Enter a tag without commas'); return; }
      const key = 'tag:'+tag;
      if (!enable && state.drafts.delete(key)) { renderCameras(); remember(); }
      else remiStage(receiver,[{id:key,kind:'tag',tag,enable}]);
    } else {
      const rows = state.data?.cameras || [];
      const make = (row,enable) => ({id:'camera:'+state.source+':'+row.key,kind:'camera',source:state.source,key:row.key,
        enable,assigned:row.assigned,address:state.overrides[state.source]||'',label:row.number+' · '+row.name});
      if (command==='camera') {
        const row = rows.find(row=>row.key===button.dataset.key);
        if (!row) return;
        const key = 'camera:'+state.source+':'+row.key;
        if (state.drafts.delete(key) || (row.localKey && state.drafts.delete('remove:'+row.localKey))) { renderCameras(); remember(); }
        else remiStage(receiver,[make(row,!row.assigned)]);
      } else {
        const enable = command.startsWith('add');
        const items = rows.filter(row => !row.ambiguous && (command.endsWith('all')||state.picks.has(row.key)) &&
          (state.drafts.get('camera:'+state.source+':'+row.key)?.enable??row.assigned)!==enable).map(row=>make(row,enable));
        remiStage(receiver,items);
      }
    }
  },true);

  function lensAxisForField(field){
    return /^(iris|zoom|focus)(Motor|Min|Max|Torque|Direction)$/.exec(field)?.[1];
  }
  function lensAxisForUseColumn(column){
    return /^(iris|zoom|focus)Summary$/.exec(column)?.[1];
  }
  // A Tilta motor has no direction setting, so its iris is reversed by swapping Open and Closed. Its
  // Direction cell says which way round they are, and picking the other one swaps the two numbers.
  const irisSwapChoices=[{value:'normal',label:'Normal'},{value:'swapped',label:'Swapped'}];
  function irisSwapCell(camera,field){
    return field==='irisDirection'&&lensCapabilities(camera).motor&&lensAxisEnabled(camera,'iris');
  }
  function irisSwapValue(camera){
    const open=Number(camera.irisMin),closed=Number(camera.irisMax);
    return open>0&&closed>0&&open!==closed?(open>closed?'swapped':'normal'):'';
  }
  // Open below Closed, except on a Tilta, where either order is a range.
  function irisRangeValid(camera){
    const open=Number(camera.irisMin),closed=Number(camera.irisMax);
    return open>0&&(lensCapabilities(camera).motor?closed>0&&closed!==open:closed>open);
  }
  // Open and Closed can change from a typed value, a paste, undo or a read, so the cell follows the row.
  function paintIrisSwap(camera){
    root.querySelectorAll('table[data-camera-device] [data-row="'+CSS.escape(camera.id)+'"][data-field="irisDirection"]').forEach(control=>{
      const swap=irisSwapCell(camera,'irisDirection');
      const markup=cameraChoiceCell(camera,'irisDirection',!swap&&!lensFieldUsed(camera,'irisDirection'));
      if(control.outerHTML!==markup)control.outerHTML=markup;
    });
  }
  function lensAxisAvailable(camera){
    return lensCapabilities(camera).iris&&camera.lens!=='cmotion cGate'&&!importedCamera(camera);
  }
  function lensAxisEnabled(camera,axis){
    return lensAxisAvailable(camera)&&camera.enabledLensAxes?.includes(axis);
  }
  function lensAxisControl(camera,axis,summary){
    if(!lensAxisAvailable(camera))return '<span data-hubble-cell-empty data-hubble-tip="Unavailable for this camera"></span>';
    const text=summary?(lensAxisEnabled(camera,axis)?axisSummary(camera,axis):'Off'):'';
    return '<div class="hc-axis-toggle"><span data-hubble-boolean data-lens-axis="'+axis+'"></span>'+(text?'<span>'+esc(text)+'</span>':'')+'</div>';
  }
  // The settings this lens has for an axis, whether or not the axis is in use.
  function lensAxisSettings(camera,axis){
    const p=lensCapabilities(camera);
    return axisDefinitions[axis].map(field=>field.id).filter(field=>field.endsWith('Motor')?p.motor:field==='irisMin'||field==='irisMax'?p.iris:p.torque);
  }
  // Someone deleted a setting of this axis. One that was never filled in doesn't count.
  function lensAxisBeingCleared(camera,field){
    const axis=lensAxisForField(field);
    return !!axis&&lensAxisAvailable(camera)&&lensAxisSettings(camera,axis).some(setting=>camera.dirty.has(setting)&&!camera[setting]);
  }
  // The controller can't hold part of an axis, so once a deletion lands the sheet shows what's left of it.
  // Only a Tilta iris can lose part: it keeps its motor without limits. Returns whether a cell changed.
  function settleClearedLensAxes(item,captured,sentFields){
    let changed=false;
    for(const axis of new Set(sentFields.map(lensAxisForField).filter(Boolean))){
      const settings=lensAxisSettings(captured,axis);
      if(!settings.some(setting=>sentFields.includes(setting)&&!captured[setting]))continue;
      const keepsMotor=captured.lens==='Tilta - Nucleus-M'&&axis==='iris'&&captured.irisMotor;
      for(const setting of settings)if(!(keepsMotor&&setting==='irisMotor')&&item[setting]&&item[setting]===captured[setting]){item[setting]='';changed=true;}
    }
    return changed;
  }
  // Returns the settings to send, or null when the axis was already that way.
  function setLensAxis(camera,axis,on){
    const enabled=new Set(camera.enabledLensAxes);
    if(enabled.has(axis)===on)return null;
    // Turning an axis off drops its pending edits, unless one of them deleted a setting.
    const deleted=!on&&lensAxisSettings(camera,axis).some(field=>camera.dirty.has(field)&&!camera[field]);
    if(on)enabled.add(axis);
    else enabled.delete(axis);
    camera.enabledLensAxes=[...enabled];
    if(!deleted)for(const field of axisDefinitions[axis])camera.dirty.delete(field.id);
    // A setting nobody has filled in has nothing to send yet.
    const fields=axisDefinitions[axis].map(field=>field.id).filter(field=>lensFieldUsed(camera,field)&&camera[field]);
    for(const field of fields)camera.dirty.add(field);
    camera.revision++;
    camera.pending=camera.dirty.size>0;
    camera.result=camera.jobs?'Sending':camera.pending?'Pending':'In sync';
    return fields;
  }

  const cameraChoiceSources={model:'Model',lens:'LensModel',lensPort:'LensInterface',usb:'Interface'};
  const cameraChoiceCatalogs=new Map();
  function choiceContext(camera,field){
    const source=cameraChoiceSources[field],controller=device(camera.device);
    return source&&controller?cameraChoiceKey(controller.serial,source,camera.elementKey,camera.model,camera.lens):null;
  }
  async function restoreCameraChoiceCatalogs(){
    if(!moduleBridge||moduleBridge.preview)return;
    const before=new Map(cameraChoiceCatalogs);
    try{
      const {catalogs}=await moduleBridge.choiceCatalogs();
      for(const [key,entries] of Object.entries(catalogs)){
        if(cameraChoiceCatalogs.get(key)===before.get(key))cameraChoiceCatalogs.set(key,{entries,saved:true});
      }
    }catch{ /* Built-in options and any choices already loaded remain usable. */ }
  }
  function choiceLabel(field){
    if(isAssignmentField(field))return assignmentLabel(field);
    return ({model:'Camera model',lens:'Lens model',lensPort:'Lens connection',usb:'Camera interface'})[field]
      ||axisDefinitions[lensAxisForField(field)]?.find(item=>item.id===field)?.label||field;
  }
  function choiceEntry(value,label=value,group){
    return {value,label,group};
  }
  // A port on the camera's own RIO is Port 1 or Port 2, which can be picked before that RIO has ever answered, or
  // before it is even here. Send turns it into the RIO's own connection (lens-connection.ts). A port on
  // another device keeps that device's name, and sits under it in the list.
  function lensConnectionChoice(camera,label){
    const controller=device(camera?.device),target=lensConnectionTarget(controller?.serial,label);
    if(!target)return choiceEntry('None');
    const value=lensConnectionValue(controller?.serial,target.device,target.port);
    return value.includes(' : ')?choiceEntry(value,value,target.device):choiceEntry(value);
  }
  // The RIO a camera's lens plugs into: the one it is on, or the one it waits for that isn't here yet.
  function cameraRio(camera){
    const blank=cameraBlankDevice(camera);
    if(blank)return blank.kind==='RIO';
    const controller=device(camera?.device);
    return !!controller&&(/^CY-RIO-/i.test(String(controller.serial??''))||controller.kind==='RIO');
  }
  // Every RIO has the same two lens ports, so a RIO's list never waits on the RIO.
  function ownLensPorts(camera){
    return cameraRio(camera)?[1,2].map(port=>choiceEntry(portLabel(port))):[];
  }
  function controllerChoices(field,entries,camera){
    return entries.flatMap(item=>{
      const label=String(item.label??'');
      if(field==='model'){
        if(!label)return [];
        const value=label.replace(/^Sony\s*-\s*/i,'');
        return [choiceEntry(value,value,label.includes(' - ')?label.split(' - ')[0]:undefined)];
      }
      if(field==='usb')return item.port==null?[]:[item.port==='*'?choiceEntry('USB · Automatic'):choiceEntry(String(item.port),label||String(item.port))];
      if(field==='lensPort')return label&&label.toLowerCase()!=='none'?[lensConnectionChoice(camera,label)]:[];
      return [choiceEntry(label||'None')];
    });
  }
  // A controller lists the connections for the lens a camera has on it now, so a lens picked but not
  // sent yet, or a camera not on its controller yet, has no list of its own. It is offered what the
  // same controller listed before: for this lens if it ever did, otherwise for this camera, otherwise
  // for any of its cameras. Send sets the lens first and then checks the connection against it.
  function knownLensConnections(camera){
    const controller=device(camera.device);
    if(!controller)return null;
    const lens=String(camera.lens||'None').trim().toLowerCase();
    let best=null,rank=3;
    for(const [key,{entries}] of cameraChoiceCatalogs){
      let parts;try{parts=JSON.parse(key);}catch{continue;}
      if(parts?.[0]!==controller.serial||parts[1]!=='LensInterface'||!entries?.length)continue;
      const order=parts[4]===lens?0:camera.elementKey&&parts[2]===camera.elementKey?1:2;
      if(order<rank){rank=order;best=[];}
      if(order===rank)best.push(...entries);
    }
    return best&&controllerChoices('lensPort',best,camera);
  }
  // Picking a lens asks its controller for the connections straight away, so they are ready to open.
  function prefetchLensConnections(camera){
    const controller=device(camera.device);
    if(!moduleBridge||moduleBridge.preview||!camera.elementKey||!controller||controller.online===false)return;
    moduleBridge.options({device:camera.device,rowId:camera.id,field:'LensInterface'})
      .then(({key,entries,saved})=>{if(key&&entries?.length)cameraChoiceCatalogs.set(key,{entries,saved});})
      .catch(()=>{ /* The list still opens from what is known, and asks again when opened. */ });
  }
  function cameraCellChoices(camera,field){
    const catalog=cameraChoiceCatalogs.get(choiceContext(camera,field));
    const live=catalog&&controllerChoices(field,catalog.entries,camera);
    let entries=[];
    if(field==='model'){
      entries=(live||modelChoices(camera)).filter(option=>option.value!=='Choose model…');
    }else if(field==='lens'){
      entries=live||lensModels.map(value=>choiceEntry(value));
    }else if(field==='lensPort'){
      const sample=(!moduleBridge||moduleBridge.preview)
        ?camera.lens==='ARRI - cforce'?['USB · CAN adapter']:['RIO 01 : 1','RIO 01 : 2','RIO 02 : 1','RIO 02 : 2','USB · Serial converter']
        :[];
      entries=[choiceEntry('None'),...ownLensPorts(camera),...(live||knownLensConnections(camera)||sample.map(value=>lensConnectionChoice(camera,value)))];
    }else if(field==='usb'){
      entries=[choiceEntry('USB · Automatic'),...(live||[])];
    }else if(field.endsWith('Torque')){
      entries=['1','2','3','4'].map(value=>choiceEntry(value));
    }else if(field.endsWith('Direction')){
      entries=irisSwapCell(camera,field)?irisSwapChoices.map(option=>choiceEntry(option.value,option.label)):[choiceEntry('left','Left'),choiceEntry('right','Right')];
    }
    // A swap cell shows which way round the numbers are, not a saved value.
    const current=irisSwapCell(camera,field)?'':camera[field];
    if(current&&current!=='Choose model…'&&!entries.some(option=>option.value===current))entries=[...entries,choiceEntry(current)];
    return [...new Map(entries.map(option=>[option.value,option])).values()];
  }
  // A list cell holds the words of what is chosen; Hubble's list opens on it (the cell's `choices`, ui-camera-workbook.js).
  function cameraChoiceCell(camera,field,disabled=false){
    const inactive=disabled||camera.deleting||importedCamera(camera);
    const value=inactive?'':irisSwapCell(camera,field)?irisSwapValue(camera):camera[field]??(field==='usb'?'USB · Automatic':'');
    const label=cameraCellChoices(camera,field).find(option=>option.value===value)?.label??value;
    return '<span class="cv-cell-value hc-choice-cell" data-row="'+esc(camera.id)+'" data-field="'+field+'" data-camera-choice data-value="'+esc(value)+'"'+(inactive?' data-cv-off':'')+'>'+(inactive?'':sheetText(label))+'</span>';
  }
  function cameraChoiceProvider(camera, field, context){
    let request;
    let warning = '';
    let reported = false;
    const tell = message => { if(message&&!reported) { reported = true; toast(message); } };
    const ask = () => request ??= moduleBridge.options({device:camera.device,rowId:camera.id,field:cameraChoiceSources[field]})
      .then(({key,entries,saved}) => {
        if(key&&entries.length)cameraChoiceCatalogs.set(key,{entries,saved});
        if(key!==context) warning = 'Controller is using a different configuration';
        else if(!entries.length) warning = 'Controller returned no choices';
        else if(!saved) warning = 'Live choices could not be saved for offline use';
      }).catch(() => {
        const available = cameraChoiceCatalogs.get(context);
        warning = (available?.saved ? 'Using saved choices' : 'Showing available choices') + ' · controller unavailable';
      });
    // Asking the controller opens a new connection, and an unreachable one takes 5 seconds to give up.
    // So a list we already have shows straight away and the controller only freshens it for next time.
    return (_query, signal) => {
      const known = field !== 'lensPort' || cameraChoiceCatalogs.has(context) || !!knownLensConnections(camera)?.length || !!ownLensPorts(camera).length;
      // A camera with no controller yet has no one to ask.
      if(!device(camera.device)) return cameraCellChoices(camera,field);
      if(device(camera.device)?.online === false) {
        if(!known) tell('Controller offline · its lens connections will list once it is reachable');
        return cameraCellChoices(camera,field);
      }
      const answered = ask();
      if(known) return cameraCellChoices(camera,field);
      return answered.then(() => {
        signal.throwIfAborted();
        const choices = cameraCellChoices(camera,field);
        // The controller's list for the lens it has now still offers its ports for the one picked.
        if(field !== 'lensPort' || choices.length <= 1) tell(warning);
        return choices;
      });
    };
  }

  const presentationLedger = new PresentationLedger();
  const cameraHistories = new Map();
  const copyPresentation = value => JSON.parse(JSON.stringify(value));
  function cameraHistory(id) {
    if (!cameraHistories.has(id)) cameraHistories.set(id, { undo: [], redo: [] });
    return cameraHistories.get(id);
  }
  function cameraPresentation(id) {
    return copyPresentation({ sheets: cameraSheetList(id) });
  }
  function applyCameraPresentation(id, value, preferred) {
    const state = cameraSheetState(id), sheets = copyPresentation(value.sheets);
    const find = sheetId => sheets.find(sheet => sheet.id === sheetId);
    state.sheets = sheets;
    showCameraSheet(id, find(preferred) ?? find(state.activeSheetId) ?? find(value.activeSheetId) ?? sheets[0]);
  }
  function recordCameraHistory(id, entry) {
    const history = cameraHistory(id);
    history.undo.push(entry); history.undo = history.undo.slice(-200); history.redo = [];
  }
  // A change to a sheet's presentation, kept in the ledger so a save that fails puts it back; nothing is drawn or saved.
  // Returns what changeCameraPresentation records, or nothing when the change changed nothing.
  function stageCameraPresentation(id, change) {
    const before = cameraPresentation(id), activeBefore = cameraSheetState(id).activeSheetId;
    change();
    const after = cameraPresentation(id);
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    // Which tab was open only matters if the change that opened another one fails.
    const epoch = presentationLedger.change('camera:' + id, { ...before, activeSheetId: activeBefore }, after);
    return { before, after, epoch, activeBefore };
  }
  function changeCameraPresentation(id, change, redraw = true, record = true) {
    const staged = stageCameraPresentation(id, change);
    if (!staged) return;
    const { before, after, epoch, activeBefore } = staged;
    if (record) recordCameraHistory(id, { kind: 'layout', before, after, epoch, activeBefore, activeAfter: cameraSheetState(id).activeSheetId });
    if (redraw) renderCameras();
    else for (const [table, sheet] of cameraSheets) if (table.dataset.cameraDevice === id) sheet.refresh?.();
    remember();
    return epoch;
  }
  function repairPresentationPlan(plan, ticket) {
    const data = plan.uiState?.privateContent;
    if (!data) return plan;
    for (const { key, value } of presentationLedger.repairs(ticket)) {
      const id = key.slice(key.indexOf(':') + 1);
      if (key.startsWith('camera:')) {
        const active = value.sheets.find(sheet => sheet.id === data.cameraSheetsByDevice?.[id]?.activeSheetId) ?? value.sheets[0];
        (data.cameraLayouts ??= {})[id] = copyPresentation(active.layout);
        (data.hiddenCameraColumnsByDevice ??= {})[id] = [...active.hidden];
        (data.axisGroupsByDevice ??= {})[id] = { ...active.expanded };
        (data.cameraSheetsByDevice ??= {})[id] = copyPresentation(cameraSheetsRecord(id, value.sheets, active.id));
      }
    }
    return plan;
  }
  function rejectPresentation(ticket) {
    const rejected = presentationLedger.failed(ticket);
    for (const { key, value, epochs } of rejected) {
      const id = key.slice(key.indexOf(':') + 1);
      if (key.startsWith('camera:')) {
        applyCameraPresentation(id, value);
        const history = cameraHistory(id);
        for (const side of ['undo', 'redo']) history[side] = history[side].filter(entry => !epochs.includes(entry.epoch));
      }
    }
    if (rejected.length) renderCameras();
  }
  function cameraDraftSnapshot(rows) {
    const skipped = new Set(['id', 'dirty', 'pending', 'result', 'revision', 'jobs', 'online', 'deleting', 'elementKey', 'newElementKey', 'createState', 'needsInitialization', 'sentValues']);
    return rows.map(row => ({ id: row.id, values: copyPresentation(Object.fromEntries(Object.entries(row).filter(([key]) => !skipped.has(key)))), dirty: [...row.dirty], pending: row.pending, result: row.result }));
  }
  function recordCameraDrafts(before, rows) {
    const after = cameraDraftSnapshot(rows), byDevice = new Map();
    for (const old of before) {
      const next = after.find(row => row.id === old.id);
      if (!next) continue;
      const fields = [...new Set([...Object.keys(old.values), ...Object.keys(next.values)])].filter(key => JSON.stringify(old.values[key]) !== JSON.stringify(next.values[key]));
      if (!fields.length) continue;
      // What it was before the first edit since the last send, which is what Cancel goes back to.
      const row = rows.find(item => item.id === old.id);
      for (const field of fields) if (!['routeDraft', 'device', 'remiMaster', 'removeStaged', 'leftBehind', 'movedAway', 'followMaster', 'masterAuto'].includes(field) && !(field in (row.sentValues ??= {}))) row.sentValues[field] = old.values[field] ?? null;
      // Undo belongs to the sheet the edit was made on.
      const id = virtualSheet(tab) ?? row.device;
      if (!byDevice.has(id)) byDevice.set(id, []);
      byDevice.get(id).push({ before: old, after: next, fields });
    }
    for (const [id, patches] of byDevice) recordCameraHistory(id, { kind: 'cells', patches });
  }
  // The text size is the page's, set for every sheet at once and never a step to undo (ui-text-size.js), so a layout step
  // is compared and put back with each of the sheet's layouts at the size it has now: a press after the step leaves it to
  // undo and redo, and the undo leaves the size where the press put it.
  function atTextSizeNow(id, presentation) {
    const now = new Map(cameraPresentation(id).sheets.map(sheet => [sheet.id, sheet.layout?.textSize]));
    return { ...presentation, sheets: presentation.sheets.map(sheet => sheet.layout && now.has(sheet.id) ? { ...sheet, layout: { ...sheet.layout, textSize: now.get(sheet.id) } } : sheet) };
  }
  function cameraHistoryStep(id, direction) {
    const history = cameraHistory(id), forward = direction === 'redo';
    const from = history[forward ? 'redo' : 'undo'], to = history[forward ? 'undo' : 'redo'];
    const entry = from.at(-1);
    if (!entry) return;
    const source = forward ? 'before' : 'after', target = forward ? 'after' : 'before';
    if (entry.kind === 'layout') {
      if (JSON.stringify(cameraPresentation(id)) !== JSON.stringify(atTextSizeNow(id, entry[source]))) { toast('The sheet layout has changed; this history entry is no longer available'); return; }
      const next = atTextSizeNow(id, entry[target]);
      entry.epoch = changeCameraPresentation(id, () => applyCameraPresentation(id, next, forward ? entry.activeAfter : entry.activeBefore), true, false);
    } else {
      for (const patch of entry.patches) {
        const row = cameras.find(row => row.id === patch[source].id);
        if (!row || row.jobs || row.deleting || patch.fields.some(field => JSON.stringify(row[field]) !== JSON.stringify(patch[source].values[field]) || row.dirty.has(field) !== patch[source].dirty.includes(field))) {
          toast('This camera has changed since the edit; its current settings are retained'); return;
        }
      }
      for (const patch of entry.patches) {
        const row = cameras.find(row => row.id === patch[target].id);
        for (const field of patch.fields) {
          if (field in patch[target].values) row[field] = copyPresentation(patch[target].values[field]); else delete row[field];
          if (patch[target].dirty.includes(field)) row.dirty.add(field); else row.dirty.delete(field);
        }
        row.pending = row.isNew || row.dirty.size > 0;
        row.result = row.pending ? 'Pending' : patch[target].result; row.revision++;
      }
      renderCameras(); remember();
    }
    from.pop(); to.push(entry);
  }

  const cameraSheets = new Map();
  const cameraAddresses = new Map();
  let spreadsheetUnavailable = false;
  const cameraAddress = cell => ({ rowId: cell.dataset.hubbleRow, columnId: cell.dataset.hubbleColumn });
  const cameraCellSelector = '[data-hubble-row][data-hubble-column]';
  const activeCameraCell = cameraCellSelector + '[data-hubble-spreadsheet-active="true"]';
  const cameraCellKey = ({ rowId, columnId }) => JSON.stringify([rowId, columnId]);
  const seriesFields = ['number', 'name', 'ip'];
  // ── Hubble's design on the camera sheets (Camera Configuration, REMI Matrix and each controller's sheet) ──
  // Hubble draws each cell's state (module-spreadsheet-cell-states-v1): a change its controller does not
  // have yet carries Not sent, or Pending while that controller is offline, and what an offline controller last reported
  // is dimmed. It also draws the sheet as lanes (module-spreadsheet-lanes-v1): planes with no grid lines. Configuration
  // draws each group as its own lane with a gap before it, as the owner's mockup does (Dec 12, 2026; DESIGN.md, Lanes);
  // the REMI Matrix and a controller's sheet are one lane of joined groups, with a divider between them.
  // What a camera's controller reports about it, dimmed while that controller is offline.
  const cameraReportedColumns = new Set(['control', 'cameraStatus', 'sync', 'recording', 'cameraEnabled']);
  // Hubble fits the Not sent tag to a cell too narrow for all of it (#, Port, an iris limit), over the row's tint, so
  // every changed cell just says so.
  function cameraCellState(cell, camera) {
    const d = device(camera.device), offline = d?.online === false, state = {};
    if (cell.classList.contains('hc-changed')) state.notSent = offline ? { waitingFor: d.name } : true;
    if (offline && cameraReportedColumns.has(cell.dataset.column)) state.stale = { reason: d.name + ' is offline' };
    // An address that is not one stays as typed, refused, until it is mended; Enter, Enter on it asks again.
    const field = cell.querySelector('[data-field]')?.dataset.field;
    if ((field === 'ip' || field === 'lensIp') && !cell.querySelector('[data-cv-off]')) {
      const typed = String(camera[field] ?? '').trim();
      if (typed && !ipv4(typed)) state.invalid = 'Enter an address such as 10.20.20.101';
    }
    return state;
  }
  /** A camera sheet's lanes: a divider before each group of columns (the bands over them) that is not after a gap. */
  function markCameraLane(table) {
    const marked = table.isConnected;
    table.closest('.hc-scroll')?.toggleAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, marked);
    if (marked) markLaneCells(table);
  }
  /**
   * Marks every cell of a table with its place in its lane: corners at the table's edges and at each gap (a column
   * marked data-camera-gap, whose cells are bare sheet), and a divider at the first column of each band that joins the
   * one before it.
   */
  function markLaneCells(table) {
    const cols = [...table.querySelectorAll(':scope > colgroup > col')];
    const total = cols.length || Math.max(0, ...[...table.rows].map(row => [...row.cells].reduce((sum, cell) => sum + (cell.colSpan || 1), 0)));
    const gaps = new Set(cols.flatMap((col, index) => col.hasAttribute('data-camera-gap') ? [index] : []));
    const rows = [...table.rows], last = rows.length - 1, taken = [], dividers = new Set();
    const bands = table.tHead?.querySelector('tr.hc-camera-bands');
    if (bands) {
      let index = 0;
      for (const band of bands.cells) {
        // The row number's narrow gutter joins the Camera group: no divider straight after it.
        if (index && !gaps.has(index) && !gaps.has(index - 1) && !band.previousElementSibling?.classList.contains('hc-camera-band-gutter')) dividers.add(index);
        index += band.colSpan || 1;
      }
    }
    for (const [rowIndex, row] of rows.entries()) {
      let index = 0;
      for (const cell of row.cells) {
        while (taken[rowIndex]?.[index]) index++;
        const span = cell.colSpan || 1, down = cell.rowSpan || 1;
        for (let r = rowIndex; r < rowIndex + down; r++) for (let c = index; c < index + span; c++) (taken[r] ??= [])[c] = true;
        if (gaps.has(index)) { cell.removeAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell); index += span; continue; }
        const words = [index === 0 || gaps.has(index - 1) ? 'start' : '', index + span >= total || gaps.has(index + span) ? 'end' : '', rowIndex === 0 ? 'top' : '', rowIndex + down - 1 >= last ? 'bottom' : '', dividers.has(index) ? 'divider' : ''].filter(Boolean).join(' ');
        if (cell.getAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell) !== words) cell.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell, words);
        index += span;
      }
    }
  }
  // A cell's state is read from its marks, which the page paints in place between draws: Hubble follows each paint.
  let cameraStatesQueued = false;
  function refreshCameraStates() {
    if (cameraStatesQueued) return;
    cameraStatesQueued = true;
    queueMicrotask(() => { cameraStatesQueued = false; for (const sheet of cameraSheets.values()) sheet.controls?.refresh(); });
  }
  const paintItemBeforeStates = paintItem;
  paintItem = function(...args) { const painted = paintItemBeforeStates(...args); refreshCameraStates(); return painted; };

  function activeCamera(table) {
    const cell = table?.querySelector(activeCameraCell);
    return cell && sheetCameras(table.dataset.cameraDevice).find(camera => camera.id === cell.dataset.camera);
  }

  function selectedCameras(table) {
    const ids = new Set([...(table?.querySelectorAll('[data-hubble-spreadsheet-selected]') ?? [])].map(cell => cell.dataset.camera));
    return table ? sheetCameras(table.dataset.cameraDevice).filter(camera => ids.has(camera.id) && !camera.jobs && !camera.deleting) : [];
  }

  function syncCameraDeleteButton(group) {
    // A controller's own sheet has the button in its header; a sheet that fills its tab has it in the tab's strip.
    const button = group.querySelector('[data-action="delete-controller"]') ?? root.querySelector('[data-action="delete-controller"][data-id="' + CSS.escape(group.dataset.controller ?? group.querySelector('[data-controller]')?.dataset.controller ?? '') + '"]');
    if (!button) return;
    const camera = activeCamera(group.querySelector('table[data-camera-device]:not([data-cv-sheet])'));
    const label = button.querySelector('[data-camera-delete-label]');
    const text = !camera?.number ? 'Delete camera' : (removalStaged(camera) ? 'Keep camera ' : 'Delete camera ') + camera.number;
    if (label.textContent !== text) label.textContent = text;
    button.disabled = !camera || !!camera.deleting;
    setTip(button, camera ? camera.name : 'Select a camera cell to delete');
  }

  function reviewCameraDeletion(camera) {
    if (!camera || camera.deleting) return;
    if (importedCamera(camera) && !camera.elementKey) {
      toast('Refresh this controller before removing this copy');
      return;
    }
    showReview([camera], 'camera', true);
    modalLayer.querySelector('.hc-modal-foot [data-action="close-modal"]').focus();
  }

  // A copy whose source is off or gone isn't imported any more, so its controller deletes it on its own.
  function deleteReviewedCamera(camera) {
    if (!camera || camera.deleting) return;
    if (!importedCamera(camera)) {
      void sendItems([camera], 'camera', true);
    } else if (camera.elementKey) {
      remiStage(camera.device, [{
        id: 'remove:' + camera.elementKey, kind: 'remove', key: camera.elementKey, enable: false,
        ...(camera.remi ? { selector: camera.remi.selector, connection: camera.remi.connection } : {}), label: camera.name,
      }]);
    }
  }

  function cameraField(camera, column) {
    if (column === 'ip') return camera.model === 'Alpha-USB' ? 'usb' : 'ip';
    if (column === 'connection') return lensCapabilities(camera).ip ? 'lensIp' : 'lensPort';
    return column;
  }

  function cameraSheetFocus() {
    const element = document.activeElement;
    // Tabs and view buttons survive a redraw, but moving them drops their focus.
    if (element?.closest('[data-camera-selection]')) return { chrome: element };
    const table = element?.closest('table[data-camera-device]:not([data-cv-sheet])');
    if (!table) return null;
    const cell = element.closest(cameraCellSelector);
    // A sort heading or a row's button (hide, bin) that has the keyboard gets it back in the sheet as drawn again.
    // Hubble's editor is Hubble's: it lies over the grid, not in a cell, so a redraw keeps it and its text.
    const pressed = element.closest('button[data-action]'), row = pressed?.closest('tbody tr[data-id]');
    return {
      button: pressed ? { action: pressed.dataset.action, sort: pressed.dataset.sortField ?? '', row: row?.dataset.id ?? '', index: row ? [...table.querySelectorAll('tbody tr[data-id]')].indexOf(row) : -1 } : null,
      deviceId: table.dataset.cameraDevice,
      address: cell ? cameraAddress(cell) : cameraAddresses.get(table.dataset.cameraDevice),
    };
  }

  function refreshCameraSheets(focus) {
    const tables = new Map([...root.querySelectorAll('table[data-camera-device]:not([data-cv-sheet])')].map(table => [table.dataset.cameraDevice, table]));
    for (const [table, sheet] of cameraSheets) {
      // A table drawn again in place (drawVirtualSheet) has new rows: index them again.
      if (table.isConnected) { sheet.refresh?.(true); continue; }
      const replacement = tables.get(table.dataset.cameraDevice);
      if (replacement && sheet.refresh) {
        // Keep the mounted grid and viewport so the host retains the range.
        const viewport = replacement.closest('.hc-scroll');
        const scrollLeft = viewport.scrollLeft;
        // The view controls live in the sheet's toolbar, which a redraw may or may not have replaced.
        const strip = selectionStripOf(replacement);
        if (strip && strip !== sheet.strip) strip.replaceWith(sheet.strip);
        table.setAttribute('aria-label', replacement.getAttribute('aria-label'));
        table.replaceChildren(...replacement.childNodes);
        viewport.replaceWith(sheet.viewport);
        sheet.refresh(true);
        sheet.viewport.scrollLeft = scrollLeft;
        sheet.restoreFocus(focus);
        tables.set(table.dataset.cameraDevice, table);
        continue;
      }
      sheet.listeners.abort();
      sheet.menu?.dispose();
      sheet.layout?.dispose();
      sheet.presentation?.forEach(control => control.dispose());
      sheet.controls?.dispose();
      cameraSheets.delete(table);
    }
    for (const id of cameraAddresses.keys()) if (!sheetOwner(id)) cameraAddresses.delete(id);
    if (focus?.chrome?.isConnected) focus.chrome.focus({ preventScroll: true });
    if (spreadsheetUnavailable) return;
    for (const table of tables.values()) {
      if (!cameraSheets.has(table)) void mountCameraSheet(table, focus);
    }
  }

  async function mountCameraSheet(table, focus) {
    const deviceId = table.dataset.cameraDevice;
    let rows, columns, cells, cameraById;
    const providers = new Map();
    const listeners = new AbortController();
    const sheet = { listeners, controls: null, viewport: table.closest('.hc-scroll'), strip: selectionStripOf(table), presentation: [], scale: 1 };
    cameraSheets.set(table, sheet);
    // Hubble's zoom (ui-sheet-zoom.js) is asked for as the sheet is first drawn, before its controls load, as Devices'
    // is: the SDK hides a sheet kept at another zoom until Hubble has laid it out at it, so it is never shown at 100%
    // first. Its control goes in the place the sheet's toolbar keeps for it, and the zoom is kept under the sheet's
    // name. The column handles measure in the sheet's own pixels at its zoom (sheet.scale).
    const viewportReady = mountSpreadsheetViewport({
      root: table, viewport: sheet.viewport, sheet: sheetZoomName(deviceId), zoomControl: sheet.strip?.querySelector('[data-sheet-zoom]') ?? table.closest('.hc-panel')?.querySelector('[data-sheet-zoom="' + CSS.escape(deviceId) + '"]') ?? undefined,
      getFrozen: () => frozenCellsOf(table),
      onZoom(ratio) { sheet.scale = ratio; sheet.controls?.refresh(); sheet.layout?.refresh(); },
    });
    const dropViewport = () => void viewportReady.then(view => view.dispose(), () => {});
    viewportReady.catch(() => {});

    function indexSheet() {
      const flipped = cameraSheetView(deviceId) === 'columns';
      const visibleRows = [...table.tBodies[0].rows].filter(row => flipped ? row.dataset.setting : row.dataset.id);
      const visibleColumns = [...table.querySelectorAll('col[data-hubble-column]')];
      rows = visibleRows.map(row => flipped ? row.dataset.setting : row.dataset.id);
      columns = visibleColumns.filter(col => col.dataset.hubbleColumn !== 'row').map(col => ({
        id: col.dataset.hubbleColumn,
        label: col.dataset.label,
        fill: seriesFields.includes(col.dataset.hubbleColumn) ? 'series' : 'copy',
      }));
      table.style.width = [...table.querySelectorAll('col')].reduce((width, col) => width + Number.parseInt(col.style.width, 10), 0) + 'px';
      // A row the operator resized keeps its own height on its row; Hubble's row is its least.
      const heights = flipped ? cameraLayouts.get(deviceId)?.settingHeights : cameraLayouts.get(deviceId)?.rows;
      for (const row of visibleRows) {
        const height = heights?.[flipped ? row.dataset.setting : row.dataset.id];
        row.style.height = height ? height + 'px' : '';
      }
      cells = new Map([...table.querySelectorAll(cameraCellSelector)].map(cell => [cameraCellKey(cameraAddress(cell)), cell]));
      cameraById = new Map(sheetCameras(deviceId).map(camera => [camera.id, camera]));
      for (const cell of cells.values()) {
        if (!cell.querySelector('[data-field]:not([data-cv-off]),[data-hubble-boolean],[data-hubble-cell-control]')) cell.setAttribute('aria-readonly', 'true');
      }
      providers.clear();
      markCameraLane(table);
    }
    if (!table.isConnected || listeners.signal.aborted) { dropViewport(); return; }
    table.dataset.cvStates = 'hubble';
    indexSheet();

    function showSelection(address) {
      const strip = selectionStripOf(table);
      paintCameraSelectionSummary(strip, address && cells.get(cameraCellKey(address)));
      syncCameraDeleteButton(table.closest('[data-controller]'));
      if (deviceId === cameraSetupSheet) markCameraDevice(address && cells.get(cameraCellKey(address))?.dataset.camera);
    }

    // Across cameras the host fills per column, but here it's the setting that decides.
    function selectedFill() {
      const selected = [...table.querySelectorAll('[data-hubble-spreadsheet-selected]')];
      return selected.length && selected.every(cell => seriesFields.includes(cell.dataset.column)) ? 'series' : 'copy';
    }
    // The host names a dropdown after its column, but across cameras that should be the setting.
    function flippedColumns() {
      const fill = selectedFill(), open = sheet.selected && cameraSortLabels[sheet.selected.field];
      return columns.map(column => ({ ...column, fill, label: open && column.id === sheet.selected.camera ? open : column.label }));
    }
    function logicalEdits(edits) {
      return cameraSheetView(deviceId) === 'columns' ? edits.map(({ rowId, columnId, ...edit }) => ({ ...edit, rowId: columnId, columnId: rowId })) : edits;
    }
    // Keep the same camera and setting selected when the sheet flips or changes tab.
    function followSelection() {
      if (!sheet.selected) return;
      const cell = table.querySelector('td[data-camera="' + CSS.escape(sheet.selected.camera) + '"][data-column="' + sheet.selected.field + '"]');
      const address = cell && cameraAddress(cell), current = cameraAddresses.get(deviceId);
      if (address && (!current || cameraCellKey(address) !== cameraCellKey(current))) sheet.controls.select(address, address, { focus: false });
    }

    // A camera waiting to be deleted can't be edited until that is cancelled.
    function getCell(address) {
      const shown = cellFor(address), cell = shown && cells.get(cameraCellKey(address)), camera = cell && cameraById.get(cell.dataset.camera);
      const state = camera ? cameraCellState(cell, camera) : {};
      if (!shown) return shown;
      if (camera?.removeStaged) return { ...shown, ...state, readOnly: true, choices: undefined };
      return Object.keys(state).length ? { ...shown, ...state } : shown;
    }
    function cellFor(address) {
      const key = cameraCellKey(address);
      const cell = cells.get(key);
      const camera = cell && cameraById.get(cell.dataset.camera);
      if (!cell || !camera || cell.classList.contains('hc-axis-inactive')) return null;
      if (isAssignmentField(cell.dataset.column)) return assignmentSheetCell(camera, cell.dataset.column, deviceId);
      const axis = lensAxisForUseColumn(cell.dataset.column);
      if (axis) return { kind: 'boolean', value: lensAxisEnabled(camera, axis) ? 'TRUE' : 'FALSE', readOnly: !!camera.deleting };
      // Camera Enabled and Priority are switches Hubble draws in the cell (ui-camera-enabled.js, ui-camera-priority.js).
      if (cell.dataset.column === 'cameraEnabled') return cameraEnabledSheetCell(camera);
      if (cell.dataset.column === 'priority') return cameraPrioritySheetCell(camera);
      const control = cell.querySelector('[data-field]');
      if (!control) {
        return ['control', 'recording', 'cameraStatus', 'sync'].includes(cell.dataset.column)
          ? { value: cell.textContent.trim(), readOnly: true }
          : null;
      }
      if (control.hasAttribute('data-cv-off')) return null;
      const field = control.dataset.field;
      if (field === 'controlEnabled') return { kind: 'boolean', value: cameraControlEnabled(camera) ? 'TRUE' : 'FALSE', readOnly: !!camera.deleting || !cameraControlDevice(device(camera.device)) };
      const value = irisSwapCell(camera, field) ? irisSwapValue(camera) : String(camera[field] ?? (field === 'usb' ? 'USB · Automatic' : ''));
      if (camera.deleting || importedCamera(camera)) return { value, readOnly: true };
      if (!control.hasAttribute('data-camera-choice')) return { value };
      const context = choiceContext(camera, field);
      if (!context || !moduleBridge || moduleBridge.preview || !camera.elementKey) {
        return { value, choices: cameraCellChoices(camera, field) };
      }
      let provider = providers.get(key);
      if (provider?.context !== context) {
        provider = { context, choices: cameraChoiceProvider(camera, field, context) };
        providers.set(key, provider);
      }
      return { value, choices: provider.choices };
    }

    try {
      sheet.controls = await mountSpreadsheetControls({
        root: table,
        viewport: sheet.viewport,
        extendedEditing: true,
        cellStates: true,
        // Typing is Hubble's editor (the page kit's sheet): it opens over the cell and what is typed comes to onEdit.
        cellEditor: true,
        textSize: cameraLayout(deviceId).textSize ?? 13,
        // While it is open the saved plan isn't followed under it (ui-plan-follow.js).
        onEditStart({ address }) { sheet.editing = address; },
        onEditEnd() { sheet.editing = null; },
        getRows: () => rows,
        getColumns: () => cameraSheetView(deviceId) === 'columns' ? flippedColumns() : columns,
        getCell,
        onHistory(direction) { cameraHistoryStep(deviceId, direction); },
        onSelection(address) {
          const cell = address && cells.get(cameraCellKey(address));
          if (address) cameraAddresses.set(deviceId, address);
          else cameraAddresses.delete(deviceId);
          if (cell) sheet.selected = { camera: cell.dataset.camera, field: cell.dataset.column };
          else if (!address) sheet.selected = null;
          if (cameraSheetView(deviceId) === 'columns') sheet.controls?.refresh();
          showSelection(address);
        },
        // A typed value, a choice from a list, a press on Source type, a paste, a fill and a clear all come here. Camera
        // Enabled and Priority go to the camera at once, so only a press on them (a `choice`) changes them.
        onEdit({ source, edits }) {
          const logical = logicalEdits(edits), pressed = logical.filter(edit => cameraSwitchColumns.has(edit.columnId));
          if (pressed.length) pressCameraSwitches(pressed, cameraById, source);
          // A press on Source type waits under Not sent, even in Auto send, as its switch always did.
          const sourceTypes = source === 'choice' ? logical.filter(edit => edit.columnId === 'sourceType') : [];
          if (sourceTypes.length) editCameraRoutes(sourceTypes, cameraById, true);
          const rest = logical.filter(edit => !cameraSwitchColumns.has(edit.columnId) && !sourceTypes.includes(edit));
          if (rest.length) applyCameraGridEdits(rest, cameraById);
        },
        onError(error) { toast(error.message); },
      });
    } catch (error) {
      if (table.isConnected && !spreadsheetUnavailable) {
        spreadsheetUnavailable = true;
        toast(error.message);
      }
      dropViewport();
      return;
    }
    const controls = sheet.controls;
    if (!table.isConnected || listeners.signal.aborted) { controls.dispose(); dropViewport(); return; }
    followSheetTextSize(controls, table, () => cameraLayout(deviceId).textSize ?? 13);
    listeners.signal.addEventListener('abort', () => forgetSheetTextSize(controls), { once: true });
    const activeCellObserver = new MutationObserver(() => {
      const group = table.closest('[data-controller]');
      if (group) syncCameraDeleteButton(group);
    });
    // The shared fill handle can move the active cell without a selection callback.
    activeCellObserver.observe(table, { subtree: true, attributeFilter: ['data-hubble-spreadsheet-active'] });
    listeners.signal.addEventListener('abort', () => activeCellObserver.disconnect(), { once: true });
    sheet.refresh = (reindex = false) => {
      if (reindex) indexSheet();
      controls.setTextSize(cameraLayout(deviceId).textSize ?? 13);
      paintCameraView(sheet.strip, deviceId);
      controls.refresh();
      if (reindex) followSelection();
      for (const control of sheet.presentation) control.refresh?.();
      if (table.closest('.hc-panel[hidden], [id^="hc-controller-"][hidden]')) {
        sheet.layout?.dispose();
        sheet.layout = null;
      } else if (sheet.layout) sheet.layout.refresh();
      else sheet.layout = mountCameraLayoutControls(table, sheet.viewport, sheet);
      showSelection(cameraAddresses.get(deviceId));
    };
    sheet.refresh();
    const presentation = await Promise.all([
      mountSpreadsheetColumnEditor({ root: sheet.strip.querySelector('[data-camera-columns]'), getItems: () => cameraColumnItems(deviceId), onVisibilityChange: (id, visible) => changeCameraVisibility(deviceId, [{ id, visible }]), onVisibilityChanges: changes => changeCameraVisibility(deviceId, changes), ...cameraColumnSectionHandlers(deviceId) }),
      viewportReady,
    ]);
    if (listeners.signal.aborted) { presentation.forEach(control => control.dispose()); return; }
    sheet.presentation = presentation;

    let menuReady;
    function openCameraMenu(camera, cell, x, y) {
      if (!camera) return;
      if (cell) {
        const address = cameraAddress(cell);
        controls.select(address, address, { focus: false });
      }
      menuReady ??= createSpreadsheetContextMenu({ root: table, onError: error => toast(error.message) })
        .then(menu => {
          if (listeners.signal.aborted) { menu.dispose(); return; }
          sheet.menu = menu;
          return menu;
        }).catch(error => {
          if (!listeners.signal.aborted) toast(error.message);
          menuReady = null;
        });
      void menuReady.then(menu => {
        if (!menu || !table.isConnected || table.closest('[hidden]')) return;
        menu.open({
          x, y, label: 'Camera ' + camera.number + ' · ' + camera.name,
          items: cameraMenuItems(camera, cameraById, deviceId),
        });
      });
    }

    const options = { signal: listeners.signal };
    table.addEventListener('contextmenu', event => {
      const cell = event.target.closest(cameraCellSelector) ?? event.target.closest('tbody tr[data-id]')?.querySelector(cameraCellSelector);
      const camera = cameraById.get(cell?.dataset.camera ?? event.target.closest('th[data-camera-header]')?.dataset.cameraHeader);
      if (!camera) return;
      event.preventDefault();
      openCameraMenu(camera, cell, event.clientX, event.clientY);
    }, options);
    table.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.target !== table || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
        const cell = table.querySelector(activeCameraCell);
        if (!cell) return;
        const { left, bottom } = cell.getBoundingClientRect();
        event.preventDefault();
        event.stopPropagation();
        openCameraMenu(cameraById.get(cell.dataset.camera), cell, left, bottom);
        return;
      }
      const address = cameraAddresses.get(deviceId);
      if (!address) return;
      const selected = getCell(address);
      if (selected?.kind === 'boolean' && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        if (!selected.readOnly) applyCameraGridEdits(logicalEdits([{ ...address, value: selected.value === 'TRUE' ? 'FALSE' : 'TRUE' }]), cameraById);
      }
    }, options);
    sheet.restoreFocus = focus => {
      if (focus?.deviceId !== deviceId || document.activeElement !== document.body || table.closest('[hidden]')) return;
      table.focus({ preventScroll: true });
      if (focus.button) {
        // The same heading, or the same button of the same row. When that row is gone, the row now in its place.
        const { action, sort, row, index } = focus.button, rows = [...table.querySelectorAll('tbody tr[data-id]')];
        const scope = sort || index < 0 ? table : rows.find(item => item.dataset.id === row) ?? rows[Math.min(index, rows.length - 1)];
        scope?.querySelector('button[data-action="' + CSS.escape(action) + '"]' + (sort ? '[data-sort-field="' + CSS.escape(sort) + '"]' : '') + ':not(:disabled)')?.focus({ preventScroll: true });
      }
    };
    const selected = cameraAddresses.get(deviceId);
    if (selected && cells.has(cameraCellKey(selected))) controls.select(selected, selected, { focus: false });
    sheet.restoreFocus(focus);
  }

  // Camera Enabled and Priority: Hubble's switch in the cell, whose press goes to the camera straight away.
  const cameraSwitchColumns = new Set(['cameraEnabled', 'priority']);
  function pressCameraSwitches(edits, cameraById, source) {
    // Pasted, filled or cleared, they stay as the cameras have them: each change is a command to a camera, as a press is.
    if (source !== 'choice') { refreshCameraStates(); return; }
    for (const { rowId, columnId, value } of edits) {
      const camera = cameraById.get(rowId);
      if (!camera) continue;
      if (columnId === 'cameraEnabled') {
        const on = value === 'on';
        if (['on', 'off'].includes(value) && camera.cameraEnabled !== on) void runCameraEnabled(camera, on);
      } else if (['camera', 'post'].includes(value) && cameraPriorityShown(camera) !== value) void sendCameraPriority([camera], value === 'camera');
    }
  }

  // What pressing Delete leaves behind in a choice cell that always holds something.
  const clearedCameraChoices = { model: 'Choose model…', usb: 'USB · Automatic', lens: 'None', lensPort: 'None' };

  function applyCameraGridEdits(edits, cameraById) {
    const controlEdits=edits.filter(edit=>edit.columnId==='controlEnabled');
    if(controlEdits.length)editCameraControl(controlEdits);
    const routeEdits=edits.filter(edit=>isAssignmentField(edit.columnId));
    if(routeEdits.length)editCameraRoutes(routeEdits,cameraById);
    edits=edits.filter(edit=>edit.columnId!=='controlEnabled'&&!isAssignmentField(edit.columnId));
    const historyRows = [...new Set(edits.map(edit => cameraById.get(edit.rowId)).filter(Boolean))];
    const historyBefore = cameraDraftSnapshot(historyRows);
    const changed = new Map();
    // Model and lens change what the other columns mean. A Use box going on has to land before its
    // settings, and one going off after them, so a Delete across both still empties the settings.
    const order = ({ columnId, value }) => ({ model: 0, lens: 1 })[columnId] ??
      (!lensAxisForUseColumn(columnId) ? 3 : value.trim().toUpperCase() === 'TRUE' ? 2 : 4);
    let invalid = 0;
    let redraw = false;
    for (const { rowId, columnId, value } of [...edits].sort((a, b) => order(a) - order(b))) {
      const camera = cameraById.get(rowId);
      if (!camera || camera.deleting || importedCamera(camera)) continue;
      const axis = lensAxisForUseColumn(columnId);
      if (axis) {
        if (!lensAxisAvailable(camera)) continue;
        const text = value.trim().toUpperCase();
        if (!['', 'TRUE', 'FALSE'].includes(text)) { invalid++; continue; }
        const staged = setLensAxis(camera, axis, text === 'TRUE');
        if (!staged) continue;
        const fields = changed.get(camera) ?? new Set();
        for (const edited of staged) fields.add(edited);
        changed.set(camera, fields);
        redraw = true;
        continue;
      }
      const field = cameraField(camera, columnId);
      if (irisSwapCell(camera, field)) {
        // Picking the other direction swaps Open and Closed, which is all a Tilta has for it.
        const text = value.trim().toLocaleLowerCase(), current = irisSwapValue(camera);
        const wanted = irisSwapChoices.find(option => option.value === text || option.label.toLocaleLowerCase() === text)?.value;
        // Left and Right belong to another lens, so a row pasted from one leaves this cell alone.
        if (text && !wanted && !['left', 'right'].includes(text)) invalid++;
        if (!wanted || !current || wanted === current) continue;
        const fields = changed.get(camera) ?? new Set(), open = camera.irisMin, closed = camera.irisMax;
        for (const edited of [...stageCell(camera, 'irisMin', closed, false), ...stageCell(camera, 'irisMax', open, false)]) fields.add(edited);
        changed.set(camera, fields);
        continue;
      }
      if (isLensSetting(field) && !lensFieldUsed(camera, field)) continue;
      if (camera.model === 'Alpha-USB' && ['port', 'login', 'password'].includes(field)) continue;
      let next = value;
      if (cameraChoiceSources[field] || field.endsWith('Torque') || field.endsWith('Direction')) {
        const text = value.trim().toLocaleLowerCase();
        if (!text) next = clearedCameraChoices[field] ?? '';
        else {
          const choices = cameraCellChoices(camera, field);
          const choice = choices.find(option => option.value === value) ??
            choices.find(option => option.value.toLocaleLowerCase() === text || option.label.toLocaleLowerCase() === text);
          if (!choice) { invalid++; continue; }
          next = choice.value;
        }
      }
      if (String(camera[field] ?? '') === next) continue;
      const fields = changed.get(camera) ?? new Set();
      for (const edited of stageCell(camera, field, next, false)) fields.add(edited);
      changed.set(camera, fields);
      redraw ||= field === 'model' || field === 'lens' || cameraSort(virtualSheet(tab) ?? camera.device).field === field;
    }
    if (changed.size) {
      recordCameraDrafts(historyBefore, historyRows);
      if (redraw) renderCameras();
      else {
        for (const [camera, fields] of changed) {
          for (const field of fields) {
            for (const control of root.querySelectorAll('table[data-camera-device] [data-row="' + CSS.escape(camera.id) + '"][data-field="' + field + '"]')) {
              if (control.hasAttribute('data-camera-choice')) control.outerHTML = cameraChoiceCell(camera, field, control.hasAttribute('data-cv-off'));
              else if (!control.hasAttribute('data-cv-off')) control.innerHTML = sheetText(camera[field]);
            }
          }
          paintItem(camera);
        }
        for (const sheet of cameraSheets.values()) sheet.refresh?.();
      }
      remember();
      if (ui.sendMode === 'Auto send') {
        const jobs = [...changed.keys()].filter(camera => changed.get(camera).size);
        const fields = new Map(jobs.map(camera => [camera.id, [...(camera.isNew ? camera.dirty : changed.get(camera))]]));
        if (jobs.length) void sendItems(jobs, 'camera', false, fields);
      }
    }
    if (invalid) toast(invalid + ' ' + (invalid === 1 ? 'choice is' : 'choices are') + ' unavailable for the destination');
  }

  window.addEventListener('pagehide', () => {
    for (const sheet of cameraSheets.values()) {
      sheet.listeners.abort();
      sheet.menu?.dispose();
      sheet.layout?.dispose();
      sheet.presentation?.forEach(control => control.dispose());
      sheet.controls?.dispose();
    }
    cameraSheets.clear();
  }, { once: true });

  // Whether a camera sheet has Hubble's editor open on one of its cells: the plan is not followed under it.
  function cameraSheetEditing() { for (const sheet of cameraSheets.values()) if (sheet.controls?.editing?.()) return true; return false; }

  // Camera Configuration is one list of every camera and where each one is set up. The REMI Matrix
  // is where a camera is attached to other RCPs, and it can also show the sheets of each controller.
  // A REMI copy is the same camera on another controller, so it shows in its source's row.
  //
  // A camera's copies go from its Source device to its Master RCP, then from the master to each
  // filled circle. With no master they go straight from the source. Nothing changes a controller
  // until it is sent from Not sent, which every view shares.
  const controllerName = id => device(id)?.name || id;
  // A camera whose Source is Master RCP sits on whichever controller the project names as its master (ui-master.js).
  // It keeps saying Master RCP on Camera Configuration, and with no master named yet it waits with no controller.
  const MASTER_SOURCE = 'master-rcp';
  const masterSourceLabel = name => 'Master RCP · ' + (name || 'not set');
  // A small link beside a RIO or RCP wherever a camera names one, opening that controller's own web page as its Base IP
  // does on Devices. A controller with no address to open yet gets none. It never takes the keyboard, so the cell keeps it.
  function controllerOpener(id) {
    const d = device(id), address = d ? openableAddress(d.base) : '';
    if (!address) return '';
    return '<button type="button" class="hc-controller-open" data-hubble-button="quiet" data-icon-only="true" tabindex="-1" data-action="open-controller-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + d.name + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + d.name + '’s page in Safari') + '">' + icon('external-link') + '</button>';
  }
  root.addEventListener('mousedown', event => { if (event.target.closest?.('.hc-controller-open')) event.preventDefault(); });
  const sampleRouteMessage = 'REMI is available for managed devices.';
  let movedCameraSequence = 0;
  // The new copy of a camera being moved. The row on screen stays the original until the move is done.
  const movesInFlight = new Set();
  let routeTreeMemo = null;
  let pendingSendsOpen = false;
  let remiByController = false;
  // Configuration's two parts, each open or folded (ui-configuration.js). Where the page is, so it is this copy's own.
  const configurationParts = { cameras: true, devices: true };
  // How tall the Devices part is, in px, once the line between the parts has been dragged; null until then, when the
  // devices take what their rows need up to under half the work area (ui-configuration.js). Kept with the folds.
  let devicesPartHeight = null;
  const queuedSends = new Set();
  const routeErrors = new Map();
  // A camera with no Source yet isn't on any controller, so it is only ever saved with the page.
  const unassigned = camera => camera.device === '';

  // What is not sent lists in Hubble's side panel, over the right edge of the open tab's work area. The list and its
  // two commands are the page's; the panel, its heading, its close button and the keyboard are Hubble's.
  const pendingAside = document.createElement('div'), pendingFoot = document.createElement('div');
  let pendingPanel = null, pendingPanelHost = null, pendingTotal = 0;
  /** A tab's strip: its tools at the left, then what reaches the controllers, then how the sheet looks at the right. */
  const tabStrip = (label, start, end = '') => '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="' + label + '"><div data-hubble-group data-strip="start">' + start + '</div><div data-hubble-group data-strip="commands"></div><span data-hubble-spacer></span><div data-hubble-group data-strip="view">' + end + '</div></div>';
  const remiViewSlot = '<span class="cv-control-slot" data-slot="remi-view"></span>';
  const remiViewControls = [];
  (function createCameraTabs() {
    const configTab = root.querySelector('#hc-tab-cameras');
    configTab.dataset.tab = 'setup';
    configTab.setAttribute('aria-controls', 'hc-setup');
    configTab.insertAdjacentHTML('afterend', '<button type="button" role="tab" id="hc-tab-assignment" aria-controls="hc-assignment" aria-selected="false" data-tab="assignment" data-label="REMI Matrix" data-hubble-key="tab-assignment">REMI Matrix</button>');
    const deleteButton = id => '<button type="button" data-hubble-button="danger" data-hubble-key="delete-camera:' + id + '" data-action="delete-controller" data-id="' + id + '" disabled>' + icon('trash-2') + '<span data-camera-delete-label>Delete camera</span></button>';
    const tabPanel = (id, tab, strip, sheet, host) => {
      const panel = document.createElement('section');
      Object.assign(panel, { id, className: 'hc-panel cv-tab', hidden: true });
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab);
      // The tab shows one sheet, whose scroller is the only one (cv-sheet-work, guide-layout.css).
      panel.innerHTML = strip + '<div class="hc-assignment-body cv-work cv-sheet-work" data-pending-host="' + host + '"><div class="hc-controller-list cv-sheet-fill"><section class="hc-controller cv-sheet-fill" data-role="' + host + '-group"><div class="cv-sheet-fill" data-role="' + sheet + '"></div></section></div></div>';
      return panel;
    };
    const setup = tabPanel('hc-setup', 'hc-tab-cameras', tabStrip('Camera Configuration tools', remiViewSlot + cameraCountControl(cameraSetupSheet),
      '<span class="cv-destructive-end" data-hubble-group><span data-hubble-divider></span>' + deleteButton(cameraSetupSheet) + '<button type="button" data-hubble-button="danger" data-hubble-key="clear-workspace" data-action="clear-workspace" data-tip-when-on="Clear every camera from this workspace. Nothing on the controllers changes, and ⌘Z puts them back." data-hubble-tip="Clear every camera from this workspace. Nothing on the controllers changes, and ⌘Z puts them back." disabled>' + icon('eye-off') + 'Clear workspace</button></span>'), 'setup-sheet', 'setup');
    const panel = tabPanel('hc-assignment', 'hc-tab-assignment', tabStrip('REMI Matrix tools', remiViewSlot,
      '<span class="cv-destructive-end" data-hubble-group><span data-hubble-divider></span>' + deleteButton(allCamerasSheet) + '</span>'), 'assignment-sheet', 'assignment');
    const cameraPanel = root.querySelector('#hc-cameras');
    cameraPanel.before(setup);
    cameraPanel.after(panel);
    cameraPanel.setAttribute('aria-labelledby', 'hc-tab-assignment');
    // The sheets of each controller are another view of the matrix, beside the same list.
    const controllers = $('controllers'), body = document.createElement('div');
    body.className = 'hc-assignment-body cv-work';
    // This work area scrolls the list of sheets: a region, so Hubble says where a pan on it stops (frame.css).
    body.setAttribute('data-hubble-region', '');
    body.dataset.pendingHost = 'cameras';
    controllers.before(body);
    body.append(controllers);
    // Each controller's sheet has its zoom under its header; the page's text size is the tab's (ui-text-size.js).
    $('cameras-strip').outerHTML = tabStrip('Cameras by controller tools', remiViewSlot + '<button type="button" data-hubble-button="quiet" data-hubble-key="toggle-all-controllers" data-action="toggle-all-controllers" aria-label="Expand all device spreadsheets">' + icon('chevrons-up-down') + '<span data-role="expand-all-label">Expand all</span></button>', textSizeSlot());
    for (const [host, panelElement] of [['setup', setup], ['assignment', panel], ['cameras', cameraPanel]]) panelElement.querySelector('[data-strip="commands"]').innerHTML = pendingSendsToggle(host);
    for (const slot of root.querySelectorAll('[data-slot="remi-view"]')) void hubbleSegmented({ root: slot, label: 'View', layout: 'inline',
      getState: () => ({ value: remiByController ? 'controllers' : 'matrix', options: [{ value: 'matrix', label: 'All cameras' }, { value: 'controllers', label: 'By controller' }] }),
      onValueChange: value => { remiByController = value === 'controllers'; setTab(remiByController ? 'cameras' : 'assignment'); } }).then(mounted => remiViewControls.push(mounted));
    pendingAside.className = 'hc-pending-sends';
    pendingAside.dataset.role = 'pending-sends';
    pendingAside.innerHTML = '<p data-role="pending-sends-summary"></p><div class="hc-pending-list" data-hubble-region data-role="pending-sends-list"></div>';
    pendingFoot.className = 'hc-pending-actions';
    pendingFoot.innerHTML = '<button type="button" data-hubble-button="quiet" data-hubble-key="cancel-all-pending" data-action="cancel-all-pending">Cancel all</button><button type="button" data-hubble-button="main" data-hubble-key="send-all-pending" data-busy-verb="Sending" data-action="send-all-pending">Send all</button>';
  })();
  const pendingPart = name => pendingAside.querySelector('[data-role="' + name + '"]');
  /** The Not sent button of a tab's strip, with its count, and Send all beside it. */
  function pendingSendsToggle(host) {
    return '<button type="button" class="hc-pending-toggle" data-hubble-button="quiet" data-hubble-key="not-sent:' + host + '" data-hubble-count="0" data-action="toggle-pending-sends" data-pending="false">Not sent</button>' +
      '<button type="button" class="hc-pending-quick" data-hubble-button="main" data-hubble-key="send-all:' + host + '" data-busy-verb="Sending" data-action="send-all-pending-quick">' + icon('send') + 'Send all</button>';
  }
  /** The panel belongs to the open tab: it lies over that tab's work area and its Not sent button opens it. */
  function placePendingSends() {
    const host = root.querySelector('[data-pending-host="' + tab + '"]'), opener = host?.closest('.hc-panel')?.querySelector('[data-action="toggle-pending-sends"]') ?? null;
    if (host !== pendingPanelHost) {
      pendingPanel?.dispose();
      pendingPanelHost = host;
      pendingPanel = host && opener ? mountSidePanel({ root: host, title: () => pendingTotal ? pendingTotal + ' not sent' : 'Not sent', body: pendingAside, footer: pendingFoot, opener,
        onClose: () => { if (pendingSendsOpen) setPendingSendsOpen(false); } }) : null;
    }
    if (pendingPanel && pendingPanel.isOpen() !== pendingSendsOpen) { if (pendingSendsOpen) pendingPanel.open(); else pendingPanel.close(); }
  }

  // Number and name stay frozen, then where the camera starts and its master, then a circle per RCP.
  function arrangeAllCameraColumns(columns) {
    const frozen = columns.filter(column => column.frozen !== undefined), sync = columns.filter(column => column.id === 'sync');
    // A heading that carries a link to its controller's page has room for it.
    return [...frozen, { id: 'source', label: 'Source', width: 140 }, { id: 'remiMaster', label: 'Master RCP', width: 140 },
      ...routeReceivers().map(d => ({ id: 'remi:' + d.id, label: d.name, width: Math.max(84, Math.min(150, d.name.length * 8 + 24)) + (controllerOpener(d.id) ? 22 : 0) })),
      // RCPs and Gateways that aren't here yet have a column each, after the ones that are.
      ...blankReceivers().map(blank => ({ id: 'remi:' + blank.id, label: blank.name, width: Math.max(84, Math.min(150, blank.name.length * 8 + 24)) })), ...sync];
  }

  // Which row each copy came from. Reading a copy's source is a search of every row, and a
  // redraw asks for each row's route several times, so one pass answers a whole draw.
  function routeTree() {
    if (routeTreeMemo) return routeTreeMemo;
    const owners = new Map(devices.map(d => [String(d.serial).toLowerCase(), d]));
    const byKey = new Map(cameras.filter(row => row.elementKey).map(row => [row.device + '\n' + row.elementKey, row]));
    const parents = new Map(), children = new Map();
    for (const row of cameras) {
      const info = row.remi, owner = info && owners.get(String(info.peer ?? '').toLowerCase());
      if (!owner) continue;
      let parent = info.sourceKey ? byKey.get(owner.id + '\n' + info.sourceKey) : undefined;
      if (!info.sourceKey && info.label) {
        const named = cameras.filter(camera => camera.device === owner.id && camera.elementKey && (camera.number + ' ' + camera.name).trim() === info.label);
        if (named.length === 1) parent = named[0];
      }
      if (!parent || parent === row) continue;
      parents.set(row, parent);
      children.set(parent, [...(children.get(parent) ?? []), row]);
    }
    routeTreeMemo = { parents, children };
    queueMicrotask(() => { routeTreeMemo = null; });
    return routeTreeMemo;
  }
  // Something Hubble didn't set up is listed apart, under Not set up by Hubble, until it is moved in. So is a copy whose
  // camera isn't in this project, such as one left on an RCP by a RIO that was removed: Camera Configuration is the
  // project's own list of cameras, and a copy of a camera that isn't on it isn't one of them (asked Dec 4, 2026). Until
  // then such a copy had a row of its own among the cameras, named after a controller that wasn't in the project.
  // A copy, or a copy of a copy, that leads back to no camera of the project's.
  const orphanCopy = camera => importedCamera(camera) && !camera.foreign && !sourceRowOf(camera);
  function assignmentRows() {
    return cameras.filter(camera => !movesInFlight.has(camera) && !camera.leftBehind && !camera.foreign && !importedCamera(camera));
  }
  function sheetCameras(id) {
    return id === cameraSetupSheet ? assignmentRows() : id === allCamerasSheet ? matrixRows() : cameras.filter(camera => camera.device === id && !camera.leftBehind && !camera.foreign);
  }
  // A camera deleted or moved while its controller was off is out of the workspace, but that controller still
  // has it. Its delete waits under Not sent until the controller is back.
  function leaveBehind(camera) {
    camera.removeStaged = true;
    camera.leftBehind = true;
    delete camera.routeDraft;
    routeErrors.delete(camera.id);
    if (camera.result === 'Error') camera.result = 'In sync';
    routeTreeMemo = null;
  }
  // Cancelling that delete keeps the camera where it is, so it is back in the sheets. One that was left by a move is
  // different: the project's camera is on its new controller, so putting this one back would make two of it (found
  // Dec 12, 2026, after a box took an offline one's place). It stays on the old controller, listed under Not set up
  // by Hubble, where it can be moved in or cleared.
  function keepLeftBehind(camera) {
    delete camera.removeStaged;
    delete camera.leftBehind;
    if (camera.movedAway) { delete camera.movedAway; camera.foreign = true; }
    routeTreeMemo = null;
  }
  // A camera waiting on a device that isn't here yet is a row too, so its REMI can be set ahead (ui-blank-devices.js).
  function matrixRows() { return assignmentRows().filter(camera => !unassigned(camera) || cameraWaits(camera)); }
  // The camera a copy was made from, however many copies away.
  function sourceRowOf(copy) {
    const { parents } = routeTree();
    let row = copy;
    for (let hops = 0; parents.has(row) && hops < 8; hops++) row = parents.get(row);
    return row === copy || importedCamera(row) ? null : row;
  }

  // Where the camera really is: the controller it is set up on, and every copy and where that comes from.
  function actualRoute(camera) {
    const { children } = routeTree(), kids = row => children.get(row) ?? [];
    const links = {}, keys = {}, copies = [], seen = new Set([camera]);
    (function walk(row) {
      for (const copy of kids(row)) {
        if (seen.has(copy)) continue;
        seen.add(copy);
        copies.push(copy);
        links[copy.device] = row.device;
        // Where the copy sits on its controller, so a send can go straight to it.
        if (copy.elementKey) keys[copy.device] = copy.elementKey;
        walk(copy);
      }
    })(camera);
    const fixed = copies.length !== Object.keys(links).length || copies.some(copy => !canBeMaster(device(copy.device)));
    return { source: camera.device, links, fixed, keys };
  }
  function wantedRoute(camera) {
    const actual = actualRoute(camera), draft = camera.routeDraft ?? {};
    return { source: draft.source ?? actual.source, links: draft.links ?? actual.links };
  }
  // The one RCP everything goes through. A camera with a single copy only has a master if one was chosen.
  function masterOf(route, chosen) {
    const receivers = Object.keys(route.links), first = receivers.filter(rcp => route.links[rcp] === route.source);
    return first.length === 1 && (receivers.length > 1 || chosen === first[0]) ? first[0] : '';
  }
  const wantedMaster = camera => masterOf(wantedRoute(camera), camera.remiMaster);
  const actualMaster = camera => masterOf(actualRoute(camera), camera.remiMaster);
  const routeCircles = (route, chosen) => { const master = masterOf(route, chosen); return Object.keys(route.links).filter(rcp => rcp !== master); };
  function routeFromSource(source, master, circles) {
    const links = {}, hub = master || source;
    if (master && master !== source) links[master] = source;
    for (const rcp of circles) if (rcp !== source && rcp !== master) links[rcp] = hub;
    return links;
  }
  const routeText = value => JSON.stringify(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
  const sameRoute = (a, b) => routeText(a) === routeText(b);
  const sameSet = (a, b) => a.length === b.length && a.every(item => b.includes(item));
  const routeHasChanges = camera => !!camera.routeDraft;
  const isMove = camera => !!camera.elementKey && !!camera.routeDraft?.source;
  const masterChanged = camera => routeHasChanges(camera) && wantedMaster(camera) !== actualMaster(camera);
  // These delete a camera or re-route all of its copies, so Auto send leaves them under Not sent.
  const waitsForSend = camera => isMove(camera) || masterChanged(camera) || !!camera.removeStaged;
  function copyRemoval(copy) {
    if (!importedCamera(copy)) return false;
    const source = sourceRowOf(copy);
    return !!source && (!!source.removeStaged || routeHasChanges(source) && !(copy.device in wantedRoute(source).links));
  }
  function removalStaged(camera) { return !!camera.removeStaged || copyRemoval(camera); }
  function routeChanged(camera, field) {
    if (!isAssignmentField(field) || !routeHasChanges(camera) || camera.removeStaged) return false;
    if (field === 'sourceType' || field.startsWith('remi:blank-')) return false;
    const actual = actualRoute(camera), wanted = wantedRoute(camera);
    if (field === 'source') return wanted.source !== actual.source;
    const before = masterOf(actual, camera.remiMaster), after = masterOf(wanted, camera.remiMaster);
    if (field === 'remiMaster') return before !== after;
    const rcp = field.slice(5);
    // A move or a new master re-routes every copy, and the cell that changed already says so.
    return wanted.source !== actual.source || before !== after ? rcp in wanted.links !== rcp in actual.links : (wanted.links[rcp] ?? '') !== (actual.links[rcp] ?? '');
  }
  function syncResult(camera) {
    // With no controller a camera says what it lacks: none at all, an RCP still to choose, or a Master RCP for the project.
    if (unassigned(camera)) return cameraWaits(camera) ? 'Waiting' : camera.followMaster === true ? 'No Master RCP' : 'No controller';
    if (removalStaged(camera) && !camera.jobs && !camera.deleting) return 'Delete';
    if (queuedSends.has(camera) && !camera.jobs) return 'Queued';
    // A send that couldn't reach its controller: the narrow Sync column says Pending, as Hubble's tag in the row's cells does
    // (owner decision 61), and Not sent says what for. Offline · waiting, which resultWords reads as Pending: the result
    // Pending would read Not sent.
    if (!camera.jobs && waitingFields(camera).length) return 'Offline · waiting';
    const result = !camera.jobs && routeHasChanges(camera) && ['In sync', 'Verified'].includes(camera.result) ? 'Pending' : camera.result;
    // A change not sent yet, Send not pressed, while its controller is offline: Hubble's tag in its changed cells says
    // Pending (cameraCellState names the controller whenever it is offline), as Devices' Sync does, so Sync says Pending
    // too and the row says one word. With the controller online it is Not sent.
    return result === 'Pending' && !camera.jobs && device(camera.device)?.online === false ? 'Offline · waiting' : result;
  }
  function setRouteDraft(camera, wanted) {
    const actual = actualRoute(camera), draft = {};
    if (wanted.source !== actual.source) draft.source = wanted.source;
    if (!sameRoute(wanted.links, actual.links)) draft.links = wanted.links;
    if (Object.keys(draft).length) camera.routeDraft = draft;
    else delete camera.routeDraft;
  }
  function settleRouteDraft(camera) {
    if (camera.routeDraft) setRouteDraft(camera, wantedRoute(camera));
  }
  // A camera that isn't on any controller yet has nothing to move, only somewhere to be created.
  function applyWantedRoute(camera, wanted) {
    if (!camera.elementKey && !camera.createState && wanted.source !== camera.device) {
      camera.device = wanted.source;
      routeTreeMemo = null;
    }
    setRouteDraft(camera, wanted);
  }

  function assignmentDisplay(camera, field, sheetId = allCamerasSheet) {
    if (importedCamera(camera)) {
      const peer = camera.remi?.origin?.serial || camera.remi?.peer || camera.remiPeer;
      const label = field !== 'source' ? '' : peer ? remiDeviceName(peer) : 'Copy on ' + controllerName(camera.device);
      return { value: '', label, locked: peer ? 'Its source controller is not in this workspace.' : 'This is a REMI copy and its source is not known yet. Press Refresh all while this controller is reachable.' };
    }
    const wanted = wantedRoute(camera), noSource = 'Give the camera a controller first: choose its Type and Device.';
    const locked = camera.removeStaged ? 'This camera is waiting to be deleted. Cancel that under Not sent to change it.' : camera.deleting ? 'This camera is being deleted.' : actualRoute(camera).fixed ? 'This camera’s REMI copies don’t fit this table. Use the REMI panel on that controller’s own sheet (View › By controller).' : '';
    // What kind of thing the camera is on: the project's master, or a RIO or RCP of its own, here or not yet.
    if (field === 'sourceType') { const type = cameraSourceType(camera); return { value: type, label: sourceTypeLabel(type), none: !type, locked, readOnly: '' }; }
    // A camera waiting on a planned device names it. The cell's quiet note says it is planned (ui-prep-assign.js).
    const blank = field === 'source' && sheetId === cameraSetupSheet ? cameraBlankDevice(camera) : null;
    if (blank) return { value: blank.id, label: blank.name, none: false, locked, readOnly: '' };
    // RCP was chosen as its Type and the RCP itself has not been.
    if (field === 'source' && sheetId === cameraSetupSheet && !wanted.source && cameraSourceType(camera) === 'RCP') return { value: '', label: 'Choose an RCP', none: true, locked, readOnly: '' };
    // On Camera Configuration, where the Source is chosen, a camera that follows the master says so. The REMI Matrix
    // shows where the camera is.
    if (field === 'source' && sheetId === cameraSetupSheet && camera.followMaster === true && (!wanted.source || wanted.source === masterController()?.id))
      return { value: MASTER_SOURCE, opens: wanted.source, label: (wanted.source ? controllerName(wanted.source) : masterBlank()?.name) || 'No Master RCP', none: !(wanted.source || masterBlank()), locked, readOnly: masterName() ? 'This camera follows the project’s Master RCP. Change its Type to choose another device.' : 'Choose the project’s Master RCP at the top of the page, or change this camera’s Type.' };
    // On the REMI Matrix a camera that waits says what it waits on.
    if (field === 'source' && !wanted.source && cameraWaits(camera)) return { value: '', label: cameraWaitsOn(camera), locked, readOnly: 'Change the Device in the Controller lane.' };
    if (field === 'source') return { value: wanted.source, label: wanted.source ? controllerName(wanted.source) : 'Not set', none: !wanted.source, locked, readOnly: sheetId === cameraSetupSheet ? '' : 'Change the Device on Configuration.' };
    // REMI set ahead: everything for a camera that waits, and anything that names a device that isn't here yet.
    const ahead = presetDisplay(camera, field, wanted, locked);
    if (ahead) return ahead;
    const master = masterOf(wanted, camera.remiMaster);
    if (field === 'remiMaster') return { value: master, label: master ? controllerName(master) : 'None', none: !master, locked: locked || (wanted.source ? '' : noSource) };
    const rcp = field.slice(5);
    if (rcp === wanted.source) return { label: 'Source', locked: 'This is the device the camera is on.' };
    if (rcp === master) return { label: 'Master', master: true, locked: 'This is the camera’s Master RCP. Change it in the Master RCP column.' };
    return { circle: true, on: rcp in wanted.links, locked: locked || (wanted.source ? '' : noSource) };
  }
  function assignmentCell(camera, field, sheetId = allCamerasSheet) {
    const shown = assignmentDisplay(camera, field, sheetId), why = shown.locked || shown.readOnly, title = why ? ' data-hubble-tip="' + esc(why) + '"' : '';
    if (shown.circle) return '<span data-hubble-boolean data-field="' + esc(field) + '" data-row="' + esc(camera.id) + '"' + title + '></span>';
    if (shown.master) return '<span class="hc-route-master"' + title + '>Master</span>';
    // Type is a drop-down of RIO, RCP, Master and Not set (ui-blank-devices.js).
    if (field === 'sourceType' && !shown.locked) return '<span class="cv-cell-value hc-choice-cell' + (shown.none ? ' hc-route-none' : '') + '" data-row="' + esc(camera.id) + '" data-field="sourceType" data-camera-choice data-value="' + esc(sourceTypeWord(shown.value)) + '">' + esc(shown.label) + '</span>';
    // Source and Master RCP name a controller, so each carries the link to that controller's page.
    const opener = (field === 'remiMaster' || field === 'source') && shown.value ? controllerOpener(shown.opens ?? shown.value) : '';
    if ((field === 'remiMaster' || field === 'source') && !shown.locked && !shown.readOnly) return '<span class="cv-cell-value hc-choice-cell' + (shown.none ? ' hc-route-none' : '') + '" data-row="' + esc(camera.id) + '" data-field="' + field + '" data-camera-choice data-value="' + esc(shown.value) + '">' + esc(shown.label) + '</span>' + opener;
    return shown.label ? '<span class="hc-route-text' + (shown.none || shown.label === 'Source' ? ' hc-route-none' : '') + '"' + title + '>' + esc(shown.label) + '</span>' + opener : '';
  }
  function assignmentSheetCell(camera, field, sheetId = allCamerasSheet) {
    const shown = assignmentDisplay(camera, field, sheetId);
    if (shown.circle) return { kind: 'boolean', value: shown.on ? 'TRUE' : 'FALSE', readOnly: !!shown.locked };
    // The switch's cell is still a list cell to the keyboard: typing or Enter picks RIO, RCP or Master RCP, which is
    // the switch off, and it pastes, fills down and empties like any other.
    // What it holds is the word on the switch, so a copied cell reads Master, RCP or RIO and pastes anywhere.
    if (field === 'sourceType') return shown.locked ? { value: shown.label, readOnly: true } : { value: sourceTypeWord(shown.value), choices: sourceTypeChoices(camera) };
    if ((field === 'remiMaster' || field === 'source') && !shown.locked && !shown.readOnly) return { value: shown.value || 'None', choices: field === 'source' ? sourceChoices(camera) : masterChoices(camera) };
    return { value: shown.label, readOnly: true };
  }
  const assignmentSortValue = (camera, field) => assignmentDisplay(camera, field).label ?? '';
  function controllerChoice(d) {
    const twin = devices.some(other => other !== d && other.name === d.name);
    return { value: d.id, label: d.name + (twin ? ' · ' + d.serial : ''), group: d.kind };
  }
  // Once a camera is on a controller it can move, but it can't go back to being nowhere.
  // Found devices and Discover come last (ui-device-swap.js, 0.6.16).
  // Taken off a device's name when it is typed or pasted with it, as a note copied beside a name would be.
  const PLANNED_MARK = ' · planned';
  // Plan an RCP, in the Device list of a camera whose Type is RCP: a planned RCP numbered after the camera.
  const PLAN_SOURCE = 'plan:';
  // The kind a camera's Device list is for when its Type could not change yet (a camera on a device whose Type was
  // set to RCP, or to RIO with no RIO of its number): the list shows that kind until a device is chosen.
  const controllerListKind = new Map();
  // Device lists every device, the ones of the camera's Type first, so the usual choice is at the top and a device of
  // another kind is still one pick away: choosing it changes the Type with it. A device says what it already carries
  // after its name ("Stage RIO · 1 camera", "Truck RCP · master"), so a RIO shared by two cameras is seen as one: Hubble's
  // list of single choices has no note beside a choice. A camera whose Type is not set sees them in the sheet's own order.
  // A camera on a device can't be Not set again, or go to a planned one.
  // Found devices and Discover come last (ui-device-swap.js, 0.6.16).
  // How many of the project's cameras each device carries, or will. Hubble's sheet asks every Device cell for its
  // choices each time it reads the sheet, so this is counted once for a reading and kept with the routes it was
  // counted from (routeTree's memo, which a redraw starts again). Counted for each cell, it was every camera's route
  // for every device for every camera: on 24 controllers and 288 cameras a text-size press spent most of its time
  // there (measured Dec 13, 2026).
  function deviceLoads() {
    const memo = routeTree();
    if (!memo.loads) { memo.loads = new Map(); for (const row of assignmentRows()) { const source = wantedRoute(row).source; if (source) memo.loads.set(source, (memo.loads.get(source) ?? 0) + 1); } }
    return memo.loads;
  }
  function sourceChoices(camera) {
    const type = controllerListKind.get(camera.id) ?? cameraSourceType(camera), sent = !!(camera.elementKey || camera.createState);
    const kinds = type === 'RIO' ? ['RIO'] : type === 'RCP' || type === 'Gateway' ? ['RCP', 'Gateway'] : null, fits = kind => !kinds || kinds.includes(kind);
    const first = list => kinds ? [...list.filter(item => fits(item.kind)), ...list.filter(item => !fits(item.kind))] : list;
    const master = masterController()?.id, loads = deviceLoads(), own = assignmentRows().includes(camera) ? wantedRoute(camera).source : '';
    const carries = d => { const count = (loads.get(d.id) ?? 0) - (own === d.id ? 1 : 0); return [d.id === master ? 'master' : '', count > 0 ? cameraCountText(count) : ''].filter(Boolean).join(' · '); };
    return [{ value: MASTER_SOURCE, label: masterSourceLabel(masterName()) }, ...(sent ? [] : [{ value: 'None', label: 'Not set' }]),
      ...first(orderedDevices().map(d => { const choice = controllerChoice(d), note = carries(d); return { kind: kindOf(d), choice: note ? { ...choice, label: choice.label + ' · ' + note } : choice }; })).map(item => item.choice),
      ...(sent ? [] : first(blankDeviceList().map(blank => ({ kind: blank.kind, choice: { value: blank.id, label: blank.name, group: 'Planned' } }))).map(item => item.choice)),
      ...(!sent && kinds?.includes('RCP') ? [{ value: PLAN_SOURCE + 'RCP', label: 'Plan an RCP', group: 'Planned' }] : []),
      ...first(foundSourceChoices().map(choice => ({ kind: choice.value === DISCOVER_SOURCE ? '' : choice.kind, choice }))).map(item => item.choice).sort((x, y) => (x.value === DISCOVER_SOURCE) - (y.value === DISCOVER_SOURCE))];
  }
  const masterChoices = camera => [{ value: 'None', label: 'None' }, ...remiControllers().filter(d => d.id !== wantedRoute(camera).source).map(controllerChoice),
    ...blankReceivers().filter(blank => blank.id !== camera.blankDevice).map(blank => ({ value: blank.id, label: blank.name, group: 'Planned' }))];
  function assignmentTarget(field, value) {
    // A planned device's name is copied from a cell with its mark, which is not part of the name.
    const raw = String(value).trim().toLocaleLowerCase(), text = field === 'source' && raw.endsWith(PLANNED_MARK) ? raw.slice(0, -PLANNED_MARK.length).trim() : raw, match = list => list.map(controllerChoice).find(choice => choice.value.toLocaleLowerCase() === text || choice.label.toLocaleLowerCase() === text)?.value;
    // A controller that is itself called Master RCP is still found by its name; otherwise those words mean the project's master.
    if (field === 'source' && text === PLAN_SOURCE + 'rcp') return PLAN_SOURCE + 'RCP';
    if (field === 'source') return !text || ['none', 'not assigned', 'not set'].includes(text) ? '' : match(orderedDevices()) ?? blankDeviceList().find(blank => blank.id.toLowerCase() === text || blank.name.toLocaleLowerCase() === text)?.id ?? ([MASTER_SOURCE, 'master', 'master rcp'].includes(text) || text.startsWith('master rcp ·') ? MASTER_SOURCE : undefined);
    if (field === 'remiMaster') return !text || text === 'none' ? '' : match(remiControllers()) ?? blankReceivers().find(blank => blank.id.toLowerCase() === text || blank.name.toLocaleLowerCase() === text)?.id;
    if (field === 'sourceType') return sourceTypeTarget(text);
    return ['true', '1', 'yes', 'on', '✓', '●'].includes(text) ? true : ['false', '0', 'no', 'off', ''].includes(text) ? false : undefined;
  }
  // Returns whether anything changed. Back where the controllers already are, their chain of copies
  // is kept as it is, so clicking one RCP doesn't re-route the others.
  function stageRoute(camera, field, next) {
    const before = JSON.stringify([camera.routeDraft ?? null, camera.remiMaster ?? null, camera.device]);
    const wanted = wantedRoute(camera), actual = actualRoute(camera), master = masterOf(wanted, camera.remiMaster);
    if (field === 'source' || field === 'remiMaster') {
      const source = field === 'source' ? next : wanted.source;
      if (field === 'source' && (next === wanted.source || !next && (camera.elementKey || camera.createState))) return false;
      const chosen = field === 'remiMaster' ? (next === source ? '' : next) : master === source ? '' : master;
      const circles = routeCircles(wanted, camera.remiMaster).filter(rcp => rcp !== source && rcp !== chosen);
      const unchanged = source === actual.source && chosen === masterOf(actual, chosen) && sameSet(circles, routeCircles(actual, chosen));
      camera.remiMaster = chosen;
      applyWantedRoute(camera, { source, links: unchanged ? actual.links : routeFromSource(source, chosen, circles) });
    } else {
      const rcp = field.slice(5), links = { ...wanted.links }, hub = master || wanted.source;
      // Clicking a circle shouldn't undo a master that was only known from how the copies are chained.
      if (master) camera.remiMaster = master;
      if (next) {
        const parent = actual.links[rcp];
        links[rcp] = parent && (parent === wanted.source || parent in links) ? parent : hub;
      } else {
        delete links[rcp];
        for (const [child, parent] of Object.entries(links)) if (parent === rcp) links[child] = hub;
      }
      applyWantedRoute(camera, { source: wanted.source, links });
    }
    return before !== JSON.stringify([camera.routeDraft ?? null, camera.remiMaster ?? null, camera.device]);
  }
  // Sends a camera on to the project's master when that is done automatically: a camera on a RIO or its own RCP, with
  // no Master RCP of its own, gets the project's. Returns whether it changed anything.
  function placeOnMaster(camera) {
    const master = masterAutoAdds() ? masterController() : null, wanted = wantedRoute(camera);
    if (!master || !wanted.source || wanted.source === master.id || masterOf(wanted, camera.remiMaster) || importedCamera(camera)) return false;
    if (!stageRoute(camera, 'remiMaster', master.id)) return false;
    camera.masterAuto = true;
    return true;
  }
  function paintRoute(camera) {
    for (const field of ['sourceType', 'source', 'remiMaster', ...routeReceivers().map(d => 'remi:' + d.id), ...blankReceivers().map(blank => 'remi:' + blank.id)]) {
      for (const cell of root.querySelectorAll('table[data-camera-device] td[data-camera="' + CSS.escape(camera.id) + '"][data-column="' + CSS.escape(field) + '"]')) {
        const markup = assignmentCell(camera, field, cell.closest('table').dataset.cameraDevice);
        // The host draws the circle or the switch inside its slot, so a slot that stays a slot is left for it to update.
        // A switch's slot is written again only when what the page wrote in it changed.
        const slot = markup.includes('data-hubble-boolean') ? '[data-hubble-boolean]' : markup.includes('data-hubble-cell-control') ? '[data-hubble-cell-control]' : '';
        if (!slot || !cell.querySelector(slot) || slot === '[data-hubble-cell-control]' && cell.paintedRoute !== markup) cell.innerHTML = markup;
        cell.paintedRoute = markup;
        if (cell.querySelector('[data-field]:not([data-cv-off]),[data-hubble-boolean],[data-hubble-cell-control]')) cell.removeAttribute('aria-readonly');
        else cell.setAttribute('aria-readonly', 'true');
        cell.classList.toggle('hc-changed', routeChanged(camera, field));
      }
    }
    paintItem(camera);
  }
  function editCameraRoutes(edits, cameraById, hold = false) {
    const rows = [...new Set(edits.map(edit => cameraById.get(edit.rowId)).filter(Boolean))];
    const before = cameraDraftSnapshot(rows), changed = new Set();
    // Where it starts and its master decide what the circles mean, so they go first.
    const order = ({ columnId }) => columnId === 'source' ? 0 : columnId === 'remiMaster' ? 1 : 2;
    let invalid = 0, noMaster = 0, notHere = 0;
    for (const edit of [...edits].sort((a, b) => order(a) - order(b))) {
      const camera = cameraById.get(edit.rowId);
      if (!camera || assignmentDisplay(camera, edit.columnId).locked) continue;
      let next = assignmentTarget(edit.columnId, edit.value);
      if (next === undefined) { invalid++; continue; }
      if (edit.columnId === 'sourceType') { if (setSourceType(camera, next)) { changed.add(camera); routeErrors.delete(camera.id); } continue; }
      // REMI set ahead is kept on the camera until the devices it names are here. Nothing is staged for it.
      const ahead = presetEdit(camera, edit.columnId, next, edit.auto === true);
      if (ahead !== null) { if (ahead) changed.add(camera); continue; }
      // Plan an RCP: a planned RCP numbered after the camera, the one already planned with that number if there is one.
      if (edit.columnId === 'source' && next === PLAN_SOURCE + 'RCP') {
        const number = Number(camera.number);
        if (camera.elementKey || camera.createState) { notHere++; continue; }
        if (!Number.isInteger(number) || number < 1 || number > highestNumber) { toast('Give ' + (camera.name || 'the camera') + ' a number from 1 to ' + highestNumber + ' first. Its RCP is numbered after it.'); continue; }
        next = (blankDeviceList().find(item => item.kind === 'RCP' && item.number === number) ?? addBlankDevice('RCP', number)).id;
      }
      // Choosing a device, or none, settles what the camera's Type was waiting for.
      if (edit.columnId === 'source') { if (camera.wantedKind) { delete camera.wantedKind; changed.add(camera); } controllerListKind.delete(camera.id); }
      // A planned device can only hold a camera that hasn't been sent anywhere: it waits there with no controller.
      if (edit.columnId === 'source' && blankDevice(next)) {
        if (camera.elementKey || camera.createState) { notHere++; continue; }
        if (camera.blankDevice !== next || camera.followMaster) { camera.blankDevice = next; delete camera.followMaster; changed.add(camera); }
        presetAutoMaster(camera);
        next = '';
      } else if (edit.columnId === 'source' && camera.blankDevice) { delete camera.blankDevice; changed.add(camera); }
      if (edit.columnId === 'source') {
        // Master RCP is the controller the project names now. A camera already on a controller can't go back to none,
        // so it can only follow a master that has been picked.
        const follow = next === MASTER_SOURCE;
        if (follow) next = masterController()?.id ?? '';
        if (follow && !next && (camera.elementKey || camera.createState)) { noMaster++; continue; }
        if ((camera.followMaster === true) !== follow) { if (follow) camera.followMaster = true; else delete camera.followMaster; changed.add(camera); }
      }
      // A Master RCP filled in for the camera stays known as that, so a new master can take it over. One chosen by hand is left alone.
      if (edit.columnId === 'remiMaster' && camera.masterAuto && !edit.auto) { delete camera.masterAuto; changed.add(camera); }
      if (stageRoute(camera, edit.columnId, next)) { changed.add(camera); routeErrors.delete(camera.id); if (edit.columnId === 'remiMaster' && edit.auto) camera.masterAuto = true; }
      // With cameras added to the master automatically, one given a RIO or its own RCP is sent on to the master too.
      if (edit.columnId === 'source' && (placeOnMaster(camera) || presetAutoMaster(camera))) changed.add(camera);
    }
    if (invalid) toast(invalid + ' ' + (invalid === 1 ? 'choice is' : 'choices are') + ' unavailable for that camera');
    if (noMaster) toast('Pick a Master RCP first. A camera already on a controller can’t be left on none.');
    if (notHere) toast('A camera already on a device can’t move to a planned one.');
    // Type was set to RCP on one camera and there is more than one to choose: its Device list opens.
    const listFor = deviceListWanted;
    deviceListWanted = '';
    if (listFor && edits.length === 1) setTimeout(() => openControllerDeviceList(listFor), 0);
    // Source type and Source can add or remove a blank device, which is a row of the Devices sheet.
    if (changed.size && edits.some(edit => edit.columnId === 'sourceType' || edit.columnId === 'source')) renderLans();
    // A camera that has just got a Source that is here takes the REMI that was set ahead for it.
    if (changed.size && !applyingPresets && edits.some(edit => edit.columnId === 'sourceType' || edit.columnId === 'source')) queueMicrotask(applyPresets);
    if (!changed.size) return;
    recordCameraDrafts(before, rows);
    // A circle only changes its own row, so it needn't redraw the sheet. The rest can change which columns say what.
    if (hold || !edits.every(edit => edit.columnId.startsWith('remi:')) || isAssignmentField(cameraSort(virtualSheet(tab) ?? allCamerasSheet).field)) renderCameras();
    else {
      for (const camera of changed) paintRoute(camera);
      for (const sheet of cameraSheets.values()) sheet.refresh?.();
    }
    remember();
    const waiting = [...changed].filter(camera => hold || waitsForSend(camera)), rest = [...changed].filter(camera => !waiting.includes(camera));
    if (ui.sendMode === 'Auto send' && rest.length) void sendRoutes(rest);
  }

  /** Opens a camera's Device list on Configuration, with the keyboard in it. */
  function openControllerDeviceList(cameraId) {
    for (const [table, sheet] of cameraSheets) {
      if (table.dataset.cameraDevice !== cameraSetupSheet || !table.isConnected) continue;
      sheet.controls?.editCell?.(cameraSheetView(cameraSetupSheet) === 'columns' ? { rowId: 'source', columnId: cameraId } : { rowId: cameraId, columnId: 'source' });
      return;
    }
  }
  // Delete only marks the camera. It goes to the controller from Not sent, like everything else.
  function stageRemoval(rows, on) {
    rows = rows.filter(camera => !camera.jobs && !camera.deleting && !importedCamera(camera) && !!camera.removeStaged !== on);
    if (!rows.length) return;
    const before = cameraDraftSnapshot(rows), gone = [];
    for (const camera of rows) {
      routeErrors.delete(camera.id);
      // A camera that never reached a controller has nothing to delete there, so it leaves the sheet at once.
      if (on && camera.isNew && !camera.elementKey && !camera.createState) { gone.push({ camera, index: cameras.indexOf(camera) }); queuedSends.delete(camera); continue; }
      if (on) camera.removeStaged = true;
      else delete camera.removeStaged;
    }
    if (gone.length) {
      cameras = cameras.filter(camera => !gone.some(entry => entry.camera === camera));
      // What was typed into it is not thrown away: ⌘Z puts the row back, as it does for Clear from workspace
      // (ui-camera-clear.js). Until Dec 12, 2026 it was gone for good.
      recordCameraHistory(virtualSheet(tab) ?? gone[0].camera.device, { kind: 'cleared', entries: gone });
      const filled = gone.filter(({ camera }) => camera.model !== 'Choose model…' || String(camera.ip ?? '').trim() || camera.device !== '' || camera.blankDevice);
      if (filled.length) toast(filled.length === 1 ? 'Camera ' + filled[0].camera.number + ' removed · ⌘Z puts it back' : filled.length + ' cameras removed · ⌘Z puts them back');
    }
    recordCameraDrafts(before, rows.filter(camera => cameras.includes(camera)));
    renderCameras();
    remember();
  }
  function cameraMenuItems(camera, cameraById, sheetId) {
    const staged = removalStaged(camera);
    // On Configuration a camera of the project is deleted with one command, which asks where (ui-camera-clear.js).
    if (sheetId === cameraSetupSheet && !staged && !importedCamera(camera)) return [{ id: 'refresh-camera', label: 'Refresh camera', disabled: !camera.elementKey || !!camera.deleting || !!camera.jobs || cameraEnabledSent.has(camera.id) || !!cameraEnabledJob(camera), run: () => runCameraEnabled(cameraById.get(camera.id) ?? camera, 'refresh') },
      { id: 'delete-camera', label: 'Delete camera…', icon: 'delete', danger: true, disabled: !!camera.deleting || !!camera.jobs, run: () => reviewDeleteCamera(cameraById.get(camera.id) ?? camera) }];
    return [{ id: 'refresh-camera', label: 'Refresh camera', disabled: !camera.elementKey || !!camera.deleting || !!camera.jobs || cameraEnabledSent.has(camera.id) || !!cameraEnabledJob(camera), run: () => runCameraEnabled(cameraById.get(camera.id) ?? camera, 'refresh') }, { id: 'clear-workspace', label: 'Clear from workspace', disabled: !!camera.deleting || !!camera.jobs, run: () => { const row = cameraById.get(camera.id) ?? camera; clearFromWorkspace([row], virtualSheet(tab) ?? row.device); } }, { id: 'clear-rcp', label: staged ? 'Keep camera' : 'Clear from RCP', icon: staged ? undefined : 'delete', danger: !staged, disabled: !!camera.deleting || !!camera.jobs, run: () => reviewClearFromRcp(cameraById.get(camera.id) ?? camera) }];
  }
  // The eye clears a camera from the workspace only and the bin clears it from its controller; see ui-camera-clear.js.
  function removeCell(camera, column, sheetId) {
    const staged = removalStaged(camera), copy = importedCamera(camera), busy = camera.deleting || camera.jobs, number = esc(camera.number), where = esc(controllerName(camera.device) || 'its controller'), id = esc(camera.id);
    const hide = 'Clear camera ' + number + ' from the workspace. Nothing on ' + where + ' changes, and if Hubble reads it there again it is listed under Not set up by Hubble.';
    const binLabel = staged ? 'Keep camera ' + number : (copy ? 'Clear the REMI copy of camera ' : 'Clear camera ') + number + ' from ' + where;
    const binTitle = staged ? binLabel : copy ? binLabel + '. The camera it copies stays where it is.' : binLabel + '. It is deleted there, with its REMI copies.';
    const disabled = busy ? ' disabled' : '';
    // On Configuration a camera of the project has one bin, which asks where to delete it (ui-camera-clear.js). A
    // controller's own sheet keeps the eye and the bin, which say where by themselves.
    if (sheetId === cameraSetupSheet && !copy && !staged) return '<td class="hc-camera-frozen hc-row-remove"' + frozenMark(column) + '>' +
      '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-camera-row:' + id + '" type="button" class="hc-row-remove-button" data-action="delete-camera-row" data-clear-row="' + id + '" aria-label="Delete camera ' + number + '" data-hubble-tip="Delete camera ' + number + '. It asks whether to delete it from ' + where + ' too."' + disabled + '>' + icon('trash-2') + '</button></td>';
    return '<td class="hc-camera-frozen hc-row-remove"' + frozenMark(column) + '>' +
      '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="clear-workspace-row:' + id + '" type="button" class="hc-row-remove-button hc-row-hide-button" data-action="clear-workspace-row" data-clear-row="' + id + '" aria-label="Clear camera ' + number + ' from the workspace" data-hubble-tip="' + hide + '"' + disabled + '>' + icon('eye-off') + '</button>' +
      '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="button:' + (staged ? 'stage-remove' : 'clear-rcp-row') + '" type="button" class="hc-row-remove-button" data-action="' + (staged ? 'stage-remove' : 'clear-rcp-row') + '" data-remove-row="' + id + '" data-clear-row="' + id + '" aria-label="' + binLabel + '" data-hubble-tip="' + binTitle + '"' + disabled + '>' + icon(staged ? 'undo-2' : 'trash-2') + '</button></td>';
  }

  const requestFailure = (items, error) => ({ results: items.map(item => ({ id: item.id, error: error.message || 'REMI changes could not be confirmed' })), refresh: true });
  async function requestRoutes(items) {
    let report;
    try { report = await moduleBridge.remiRoute({ items }); }
    catch (error) { report = requestFailure(items, error); }
    for (const snapshot of report.snapshots || []) mergeOwn(snapshot);
    if (report.refresh) {
      try { await remiRefreshSheets(); }
      catch (error) { toast(error.message || 'Camera sheets could not be refreshed'); }
    }
    return report;
  }
  async function runRoutes(rows) {
    if (!moduleBridge || moduleBridge.preview) { toast(sampleRouteMessage); return; }
    const jobs = [];
    for (const camera of rows) {
      if (!cameras.includes(camera) || !camera.elementKey || !routeHasChanges(camera) || isMove(camera)) continue;
      const actual = actualRoute(camera), tree = wantedRoute(camera).links;
      if (sameRoute(tree, actual.links)) { delete camera.routeDraft; continue; }
      jobs.push({ camera, draft: camera.routeDraft, item: { id: camera.id, camera: camera.device, key: camera.elementKey, tree, expected: actual.links, copies: actual.keys } });
      camera.jobs++;
      camera.result = 'Sending';
      routeErrors.delete(camera.id);
      paintItem(camera);
    }
    if (!jobs.length) { renderCameras(); remember(); return; }
    const report = await requestRoutes(jobs.map(job => job.item));
    const errors = [];
    for (const { camera, draft } of jobs) {
      camera.jobs = Math.max(0, camera.jobs - 1);
      queuedSends.delete(camera);
      const result = report.results?.find(row => row.id === camera.id) ?? { error: 'REMI changes could not be confirmed' };
      if (result.error) {
        camera.result = 'Error';
        routeErrors.set(camera.id, result.error);
        errors.push(result.error);
        settleRouteDraft(camera);
        continue;
      }
      if (camera.routeDraft === draft) delete camera.routeDraft;
      else settleRouteDraft(camera);
      camera.result = camera.pending ? 'Pending' : 'Verified';
    }
    renderCameras();
    remember();
    toast(errors.length ? errors.length + ' ' + (errors.length === 1 ? 'assignment' : 'assignments') + ' could not be confirmed: ' + errors[0] : 'Camera assignments verified');
  }
  // One at a time, so each send starts from what the last one left on the controllers.
  let routeQueue = Promise.resolve();
  let sendsRunning = 0;
  function enqueueSend(run) {
    sendsRunning++;
    routeQueue = routeQueue.catch(() => undefined).then(run).finally(() => { sendsRunning--; schedulePendingSends(); });
    return routeQueue;
  }
  function sendRoutes(rows) {
    const ready = rows.filter(camera => !camera.jobs && camera.elementKey && !isMove(camera));
    for (const camera of ready) { queuedSends.add(camera); paintItem(camera); }
    return enqueueSend(async () => {
      try { await runRoutes(ready.filter(camera => queuedSends.has(camera))); }
      finally { for (const camera of ready) { queuedSends.delete(camera); if (cameras.includes(camera)) paintItem(camera); } }
    });
  }
  // What Pending sends sends: deletions first, then settings, since a new camera can't be REMI'd
  // until it exists, then copies, then moves. Cancel takes a queued camera out at any point here.
  function sendPending(rows) {
    const ready = rows.filter(camera => !camera.jobs && !queuedSends.has(camera) && !pendingState(camera).blocked);
    if (!ready.length) return;
    for (const camera of ready) { queuedSends.add(camera); routeErrors.delete(camera.id); paintItem(camera); }
    return enqueueSend(async () => {
      const waiting = () => ready.filter(camera => queuedSends.has(camera) && cameras.includes(camera));
      try {
        const removals = waiting().filter(row => row.removeStaged);
        if (removals.length) await removeCameras(removals);
        const settings = waiting().filter(camera => camera.pending && !isMove(camera));
        if (settings.length) {
          await sendItems(settings, 'camera');
          for (const camera of settings) if (camera.pending || !routeHasChanges(camera)) queuedSends.delete(camera);
        }
        const routes = waiting().filter(camera => routeHasChanges(camera) && !isMove(camera));
        if (routes.length) await runRoutes(routes);
        for (const camera of waiting()) {
          queuedSends.delete(camera);
          if (isMove(camera)) await moveCamera(camera);
        }
      } finally {
        for (const camera of ready) { queuedSends.delete(camera); if (cameras.includes(camera)) paintItem(camera); }
        renderCameras();
        schedulePendingSends();
        void loadRemiJobs();
      }
    });
  }
  // One request for all the copies and one for all the deletes, so each controller sees one socket
  // however many cameras go. The copies come off first, or they'd be left pointing at nothing.
  async function removeCameras(rows) {
    for (const camera of rows) queuedSends.delete(camera);
    const chained = rows.map(camera => ({ camera, ...actualRoute(camera) })).filter(item => Object.keys(item.links).length), stuck = new Set();
    if (chained.length && moduleBridge && !moduleBridge.preview) {
      for (const { camera } of chained) { camera.jobs++; paintItem(camera); }
      const report = await requestRoutes(chained.map(({ camera, links, keys }) => ({ id: camera.id, camera: camera.device, key: camera.elementKey, tree: {}, expected: links, copies: keys })));
      for (const { camera } of chained) {
        camera.jobs = Math.max(0, camera.jobs - 1);
        const result = report.results?.find(row => row.id === camera.id);
        if (result?.verified) continue;
        stuck.add(camera);
        camera.result = 'Error';
        routeErrors.set(camera.id, 'Not deleted: ' + (result?.error || 'its REMI copies could not be removed'));
        paintItem(camera);
      }
    }
    const ready = rows.filter(camera => !stuck.has(camera) && cameras.includes(camera));
    // A controller that is off can't delete its camera yet. Its copies are already off, so the camera leaves
    // the workspace and the delete waits for that controller.
    const away = ready.filter(camera => !camera.leftBehind && device(camera.device)?.online === false);
    for (const camera of away) { leaveBehind(camera); paintItem(camera); }
    if (away.length) toast(away.length === 1 ? 'Camera ' + away[0].number + ' is out of the workspace. Deleting it from ' + controllerName(away[0].device) + ' waits until it is back online.' : away.length + ' cameras are out of the workspace. Deleting them waits until their controllers are back online.');
    const reachable = ready.filter(camera => !away.includes(camera));
    if (!reachable.length) return;
    await sendItems(reachable, 'camera', true);
    for (const camera of reachable) if (cameras.includes(camera)) routeErrors.set(camera.id, 'Not deleted from ' + controllerName(camera.device) + '.');
  }

  // Everything the sheet shows travels with the camera. Port 1 is Port 1 on whichever RIO the camera is on now, so
  // it comes straight along to another RIO. Any other lens connection is a physical port on a device, so it only
  // comes along if the new controller offers that same port.
  async function restoreLensConnection(moved, port, oldSerial) {
    try {
      const serial = device(moved.device)?.serial;
      if (ownLensPorts(moved).some(choice => choice.value === port) && /^port\s+\d+$/i.test(port)) moved.lensPort = port;
      else {
        const wanted = lensConnectionTarget(oldSerial, port);
        if (!wanted) return false;
        const { key, entries, saved } = await moduleBridge.options({ device: moved.device, rowId: moved.id, field: 'LensInterface' });
        if (key && entries.length) cameraChoiceCatalogs.set(key, { entries, saved });
        const offered = entries.map(entry => lensConnectionTarget(serial, entry.label)).find(target => target && target.device === wanted.device && target.port.toLowerCase() === wanted.port.toLowerCase());
        if (!offered) return false;
        moved.lensPort = lensConnectionValue(serial, offered.device, offered.port);
      }
      moved.dirty.add('lensPort');
      await sendItems([moved], 'camera', false, ['lensPort']);
      return moved.result === 'Verified';
    } catch { return false; }
  }
  async function moveCamera(camera) {
    if (!moduleBridge || moduleBridge.preview) { toast(sampleRouteMessage); return; }
    camera.jobs++;
    routeErrors.delete(camera.id);
    try { await carryCameraToController(camera); }
    finally { camera.jobs = Math.max(0, camera.jobs - 1); paintItem(camera); }
  }
  async function carryCameraToController(camera) {
    const wanted = wantedRoute(camera), actual = actualRoute(camera), target = device(wanted.source);
    const fail = message => { camera.result = 'Error'; routeErrors.set(camera.id, message); paintItem(camera); toast(message); };
    if (!target) { fail('Choose a device for this camera'); return; }
    if (camera.lensParams && !camera.lensParamsEditable) { fail('Camera ' + camera.number + '’s lens parameters can’t be carried over. Set it up on ' + target.name + ' by hand.'); return; }
    const hasCopies = Object.keys(actual.links).length > 0, holdsCopy = target.id in actual.links, oldName = controllerName(camera.device);
    const takeCopiesOff = async () => {
      const result = (await requestRoutes([{ id: camera.id, camera: camera.device, key: camera.elementKey, tree: {}, expected: actual.links, copies: actual.keys }])).results?.[0];
      if (!result?.verified) fail('Camera ' + camera.number + ' was not fully moved: ' + (result?.error || 'its REMI copies could not be removed'));
      return !!result?.verified;
    };
    camera.result = 'Sending';
    paintItem(camera);
    // A controller already holding a copy would refuse a second camera with the same number.
    if (holdsCopy && !await takeCopiesOff()) { renderCameras(); remember(); return; }
    initializeLensFields(camera);
    const { id, elementKey, newElementKey, createState, needsInitialization, remi, remiPeer, routeDraft, sentValues, jobs, deleting, dirty, ...settings } = camera;
    const moved = { ...settings, id: 'moved-camera-' + Date.now() + '-' + (++movedCameraSequence), device: target.id, enabledLensAxes: [...(camera.enabledLensAxes ?? [])], usb: 'USB · Automatic', lensPort: 'None', online: null, isNew: true, pending: true, result: 'Sending', revision: 0, jobs: 0, dirty: new Set() };
    const lensFields = [...Object.values(axisDefinitions).flat().map(definition => definition.id), 'lensIp'].filter(field => lensFieldUsed(moved, field) && moved[field]);
    // Lens None sends nothing, so a camera with no lens arrives with no lens change.
    const fields = ['number', 'name', 'model', 'ip', 'port', 'login', 'password', 'usb', ...(moved.lens && moved.lens !== 'None' ? ['lens'] : []), ...lensFields];
    moved.dirty = new Set(fields);
    const controlWasOn = cameraControlEnabled(camera);
    movesInFlight.add(moved);
    cameras.push(moved);
    await sendItems([moved], 'camera', false, fields);
    if (!moved.elementKey || moved.result !== 'Verified') {
      movesInFlight.delete(moved);
      // Nothing reached the new controller, so the row has nothing to stand for. The original is untouched.
      if (!moved.elementKey && !moved.createState) cameras = cameras.filter(row => row !== moved);
      if (holdsCopy) setRouteDraft(camera, wanted);
      fail('Camera ' + camera.number + ' was not moved to ' + target.name + '. It is still on ' + oldName + (holdsCopy ? ', with its REMI copies removed.' : '.'));
      renderCameras();
      remember();
      return;
    }
    const lensKept = !lensCapabilities(moved).port || !camera.lensPort || camera.lensPort === 'None' || await restoreLensConnection(moved, camera.lensPort, device(camera.device)?.serial);
    if (hasCopies && !holdsCopy && !await takeCopiesOff()) {
      movesInFlight.delete(moved);
      toast('Camera ' + camera.number + ' is now on both ' + target.name + ' and ' + oldName + '.');
      renderCameras();
      remember();
      return;
    }
    delete camera.routeDraft;
    // The old controller may be off, which is often why the camera is moving. It keeps the camera until it is
    // back, and deleting it there waits under Not sent.
    const oldAway = device(camera.device)?.online === false;
    if (oldAway) { leaveBehind(camera); camera.movedAway = target.id; }
    else await sendItems([camera], 'camera', true);
    movesInFlight.delete(moved);
    if (!oldAway && cameras.includes(camera)) {
      fail('Camera ' + camera.number + ' is now on both ' + target.name + ' and ' + oldName + ': it could not be deleted from the old controller.');
      renderCameras();
      return;
    }
    if (controlWasOn && cameraControlDevice(target)) submitCameraControl([{ kind: 'camera', controllerId: target.id, cameraId: moved.id, enabled: true }]);
    routeTreeMemo = null;
    setRouteDraft(moved, wanted);
    if (routeHasChanges(moved)) await runRoutes([moved]);
    renderCameras();
    remember();
    toast('Camera moved to ' + target.name + (lensKept ? '' : ' · choose its lens connection there') + (oldAway ? ' · deleting it from ' + oldName + ' waits until it is back online' : ''));
  }

  function describeRoute({ source, links }) {
    const stops = [controllerName(source)];
    for (let level = [source]; level.length;) {
      level = Object.keys(links).filter(rcp => level.includes(links[rcp]));
      if (level.length) stops.push(level.map(controllerName).join(', '));
    }
    return stops.join(' → ');
  }
  function settingLabel(field) {
    const axis = lensAxisForField(field);
    if (axis) return axisName(axis) + ' · ' + (axisDefinitions[axis].find(definition => definition.id === field)?.label ?? field);
    return { usb: 'Camera interface', lensPort: 'Lens connection', lensIp: 'Lens IP' }[field] ?? cameraSortLabels[field] ?? field;
  }
  function settingText(field, value) {
    if (value === null || value === undefined || value === '') return 'Blank';
    return String(value);
  }
  function routeLines(camera) {
    if (!routeHasChanges(camera)) return [];
    const actual = actualRoute(camera), wanted = wantedRoute(camera), lines = [], moving = wanted.source !== actual.source;
    const before = masterOf(actual, camera.remiMaster), after = masterOf(wanted, camera.remiMaster);
    if (moving) lines.push({ id: 'source', label: 'Source device', change: controllerName(actual.source) + ' → ' + controllerName(wanted.source),
      note: !camera.elementKey ? '' : 'Moves the camera. Created on ' + controllerName(wanted.source) + ' with all its settings, then deleted from ' + controllerName(actual.source) + (Object.keys(actual.links).length ? '. It drops off the other RCPs until their REMIs are rebuilt.' : '.') });
    if (before !== after) lines.push({ id: 'master', label: 'Master RCP', change: (before ? controllerName(before) : 'None') + ' → ' + (after ? controllerName(after) : 'None') });
    for (const rcp of new Set([...Object.keys(actual.links), ...Object.keys(wanted.links)])) {
      if (rcp === wanted.source || before !== after && (rcp === before || rcp === after) || rcp in actual.links === rcp in wanted.links) continue;
      lines.push({ id: 'remi:' + rcp, label: 'REMI to ' + controllerName(rcp), change: rcp in actual.links ? 'On → Off' : 'Off → On' });
    }
    const repathed = Object.keys(wanted.links).some(rcp => rcp in actual.links && wanted.links[rcp] !== actual.links[rcp]);
    if (!moving && before === after && repathed) lines.push({ id: 'route', label: 'Route', change: describeRoute(wanted), note: 'Currently ' + describeRoute(actual) });
    if (!moving && lines.length) lines[lines.length - 1].note ??= 'Goes ' + describeRoute(wanted);
    return lines;
  }
  function settingLines(camera) {
    if (camera.isNew) return camera.pending ? [{ id: 'new', label: 'New camera', change: 'Created on ' + controllerName(camera.device), cancellable: !camera.createState }] : [];
    return [...camera.dirty].map(field => {
      const known = camera.sentValues && field in camera.sentValues;
      return { id: 'setting:' + field, label: settingLabel(field), change: (known ? settingText(field, camera.sentValues[field]) + ' → ' : 'Now ') + settingText(field, camera[field]) };
    });
  }
  function pendingLines(camera) {
    if (importedCamera(camera) || unassigned(camera)) return [];
    if (camera.leftBehind) return [{ id: 'delete', label: 'Delete camera', change: 'Deleted from ' + controllerName(camera.device), note: camera.movedAway ? 'It moved to ' + controllerName(camera.movedAway) + '. Cancel leaves this one on ' + controllerName(camera.device) + ', outside the project.' : 'It is out of the workspace. Cancel puts it back.' }];
    if (camera.removeStaged) {
      const copies = Object.keys(actualRoute(camera).links).map(controllerName);
      return [{ id: 'delete', label: 'Delete camera', change: 'Deleted from ' + controllerName(camera.device), note: copies.length ? 'Its REMI copies on ' + copies.join(' and ') + ' come off first.' : '' }];
    }
    return [...routeLines(camera), ...settingLines(camera)];
  }
  // The controllers a re-route opens, the way remi-route does it: a copy that comes off needs only the
  // controller holding it, and a new copy needs its controller and the one it comes from. A copy that stays,
  // and the controllers it comes through, are never asked. So once a Master RCP holds a camera, copies from
  // the master go ahead while the RIO the camera is on is off (Nov 23, 2026).
  function routeReach(camera) {
    const actual = actualRoute(camera).links, wanted = wantedRoute(camera).links, kept = new Set([camera.device]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [rcp, parent] of Object.entries(actual)) if (!kept.has(rcp) && wanted[rcp] === parent && kept.has(parent)) { kept.add(rcp); grew = true; }
    }
    const added = Object.entries(wanted).filter(([rcp]) => !kept.has(rcp));
    return { added, reach: [...new Set([...Object.keys(actual).filter(rcp => !kept.has(rcp)), ...added.flat()])] };
  }
  // A delete or a move can go ahead with the camera's own controller off: everything else is done, and the
  // camera waits to be deleted there. Every other controller it involves has to be on.
  const ownMayBeOff = camera => !camera.leftBehind && !!camera.elementKey && (!!camera.removeStaged || isMove(camera));
  const controllerList = ids => ids.map(controllerName).join(' and ');
  // A device refuses a camera number it already has. A camera waiting to go on one that holds that number, set up by
  // Hubble or not, says so before it is sent, and Send leaves it (Dec 12, 2026). The device used to refuse it, as an Error.
  function numberTakenOn(camera) {
    const target = wantedRoute(camera).source, number = String(camera.number ?? '').trim();
    if (!target || !number || camera.elementKey && camera.device === target && !camera.dirty?.has?.('number')) return '';
    const holder = cameras.find(other => other !== camera && other.device === target && other.elementKey && !other.removeStaged && !other.deleting && !importedCamera(other) && String(other.number) === number && !movesInFlight.has(other));
    return holder ? 'Number ' + number + ' is taken on ' + controllerName(target) : '';
  }
  const cameraNeeds = camera => !String(camera.number ?? '').trim() ? 'Give it a number first' : !String(camera.name ?? '').trim() ? 'Give it a name first' : camera.model === 'Choose model…' ? 'Choose its camera model first' : numberTakenOn(camera);
  function pendingState(camera) {
    if (camera.deleting || camera.jobs) return { text: 'Sending…', kind: 'active', blocked: true };
    if (queuedSends.has(camera)) return { text: 'Sends next', kind: 'active', blocked: true };
    // It goes on its own when its controller connects. Send tries again now if that controller reads Online.
    if (waitingFields(camera).length) return { text: 'Sends when ' + controllerName(camera.device) + ' connects', kind: 'offline', blocked: device(camera.device)?.online !== true };
    const wanted = wantedRoute(camera), actual = actualRoute(camera);
    // A setting change rebuilds every copy, so it needs the camera and every controller holding one.
    const route = routeHasChanges(camera) && !ownMayBeOff(camera) && !camera.pending ? routeReach(camera) : null;
    const needed = route ? route.reach : [camera.device, wanted.source, ...Object.keys(actual.links), ...Object.keys(wanted.links)];
    const involved = [...new Set(needed)].filter(id => device(id)?.online === false);
    const ownDown = !camera.leftBehind && !!camera.elementKey && device(camera.device)?.online === false;
    const ownOff = ownDown && (ownMayBeOff(camera) || !!route && !involved.includes(camera.device)), offline = ownOff ? involved.filter(id => id !== camera.device) : involved;
    // A camera with no number, name or model can't be sent at all (`valid`, ui-send-workflows.js). It says what it
    // needs and isn't counted in Send all: until Dec 12, 2026 it read Incomplete and Send all counted it, then left it.
    const needs = camera.pending && !camera.removeStaged && !camera.leftBehind ? cameraNeeds(camera) : '';
    if (needs) return { text: needs, kind: 'failed', blocked: true };
    const error = routeErrors.get(camera.id) ?? (['Pending', 'Verified', 'In sync', 'Queued', 'Sending', 'Verifying', 'Error'].includes(camera.result) ? '' : camera.result);
    if (error) return { text: error, kind: 'failed', blocked: !!offline.length };
    if (camera.leftBehind && offline.length) return { text: 'Waits until ' + controllerName(camera.device) + ' is back online', kind: 'offline', blocked: true };
    if (offline.length) {
      // Only a copy taken straight from the camera's own controller needs it on.
      const direct = route && offline.includes(camera.device) ? route.added.filter(([, parent]) => parent === camera.device).map(([rcp]) => rcp) : [];
      return { text: 'Won’t send while ' + controllerList(offline) + (offline.length === 1 ? ' is' : ' are') + ' offline' +
        (direct.length ? '. ' + controllerList(direct) + (direct.length === 1 ? ' takes its copy' : ' take their copies') + ' straight from ' + controllerName(camera.device) : ''), kind: 'offline', blocked: true };
    }
    if (ownOff) {
      const from = [...new Set(route?.added.map(([, parent]) => parent) ?? [])], to = route?.added.map(([rcp]) => rcp) ?? [];
      return { text: controllerName(camera.device) + ' is offline. ' + (camera.removeStaged ? 'Its REMI copies come off now and deleting it there waits until it is back.' : isMove(camera) ? 'The camera moves now and deleting it there waits until it is back.' :
        to.length ? controllerList(to) + (to.length === 1 ? ' gets its copy' : ' get their copies') + ' from ' + controllerList(from) + ', so ' + (to.length === 1 ? 'it' : 'they') + ' can still be sent.' : 'Its REMI copies can still come off.'), kind: 'offline', blocked: false };
    }
    return { text: camera.result === 'Error' ? 'Could not be confirmed' : '', kind: camera.result === 'Error' ? 'failed' : '', blocked: false };
  }
  const pendingRows = () => sortCameraRows([...assignmentRows(), ...cameras.filter(camera => camera.leftBehind || camera.foreign && !importedCamera(camera))], allCamerasSheet).flatMap(camera => { const lines = pendingLines(camera); return lines.length ? [{ camera, lines }] : []; });
  // REMI changes staged per controller have no camera row to sit on, but they still wait to be sent.
  const remiDraftGroups = () => [...remiPanels].filter(([id, state]) => device(id) && state.drafts.size).map(([id, state]) => ({ id, state, items: [...state.drafts.values()] }));
  const remiDraftLabel = item => item.kind === 'tag' ? (item.enable ? 'Add REMI tag' : 'Remove REMI tag') : item.enable ? 'Import REMI camera' : 'Remove REMI copy';
  const remiGroupBlocked = ({ id, state }) => state.busy || device(id)?.online === false;
  function remiGroupMarkup(group) {
    const { id, state, items } = group, name = esc(controllerName(id));
    return '<div class="hc-pending-camera" data-pending-remi="' + esc(id) + '"><div><strong>' + name + '</strong><small>REMI copies</small></div>' +
      pendingButton('Send', 'data-pending-remi-send="' + esc(id) + '" aria-label="Send REMI changes on ' + name + '"', remiGroupBlocked(group)) +
      pendingButton('Cancel', 'data-pending-remi-cancel="' + esc(id) + '" aria-label="Cancel REMI changes on ' + name + '"', state.busy) + '</div>' +
      items.map((item, index) => '<div class="hc-pending-item" data-pending-remi-line="' + esc(item.id) + '"><div class="hc-pending-setting">' + esc(remiDraftLabel(item)) + '</div><div class="hc-pending-change">' + esc(item.label ?? item.tag ?? '') + '</div>' +
        (index === 0 && device(id)?.online === false ? '<div class="hc-pending-status" data-kind="offline">Won’t send while ' + name + ' is offline</div>' : '') +
        pendingButton('Cancel', 'data-pending-remi-item="' + esc(item.id) + '" data-pending-remi-device="' + esc(id) + '" aria-label="Cancel ' + esc(remiDraftLabel(item)) + ' on ' + name + '"', state.busy) + '</div>').join('');
  }
  // Any change to a camera with copies is finished on each controller that has one. If one
  // of them can't be reached it stays unfinished, and that camera's copies can't change until it is
  // retried or dismissed.
  let remiJobs = [];
  async function loadRemiJobs() {
    if (!moduleBridge || moduleBridge.preview) return;
    try {
      const reply = await moduleBridge.remiSend({ operation: 'jobs' });
      const next = Array.isArray(reply.jobs) ? reply.jobs : [];
      if (JSON.stringify(next) === JSON.stringify(remiJobs)) return;
      remiJobs = next;
      schedulePendingSends();
    } catch { /* The list is read again after the next send or refresh. */ }
  }
  let remiJobBusy = false;
  function remiJobMarkup(job) {
    const where = job.receivers.map(controllerName), id = esc(job.source + '\n' + job.key), name = 'camera ' + esc(job.number);
    return '<div class="hc-pending-camera" data-pending-job="' + esc(job.key) + '"><div><strong>' + esc(job.number + ' · ' + job.name) + '</strong><small>Unfinished REMI refresh · ' + esc(controllerName(job.source)) + '</small></div>' +
      pendingButton('Retry', 'data-pending-job-retry="' + id + '" aria-label="Retry the REMI refresh for ' + name + '"', remiJobBusy) +
      pendingButton('Dismiss', 'data-pending-job-dismiss="' + id + '" aria-label="Dismiss the REMI refresh for ' + name + '"', remiJobBusy) + '</div>' +
      '<div class="hc-pending-item"><div class="hc-pending-setting">A change to this camera wasn’t finished' + (where.length ? ' on ' + esc(where.join(' and ')) : '') + '</div>' +
      '<div class="hc-pending-note">Until then this camera’s copies can’t be changed. Retry needs ' + esc([controllerName(job.source), ...where].join(', ')) + ' to be reachable. Dismiss it if those copies already look right.</div></div>';
  }
  async function settleRemiJob(value, operation) {
    const [source, key] = value.split('\n');
    if (remiJobBusy || !device(source)) return;
    remiJobBusy = true;
    paintPendingSends();
    try {
      const reply = await moduleBridge.remiSend({ receiver: source, operation, source, key });
      const failed = (reply.results || []).find(result => result.error);
      toast(failed ? failed.error : operation === 'retry' ? 'REMI refresh complete' : 'REMI refresh dismissed');
      if (operation === 'retry') { try { await remiRefreshSheets(); } catch { /* Refresh all reads them again. */ } }
    } catch (error) { toast(error.message || 'The REMI refresh could not be settled'); }
    remiJobBusy = false;
    await loadRemiJobs();
    renderCameras();
    schedulePendingSends();
  }
  // Network changes made on the Devices sheet wait here too, one group per device.
  function lanColumnLabel(row) {
    if (row.type === 'WAN') return 'WAN';
    // The same order the Devices sheet's columns are in.
    const owner = device(row.device), index = owner ? deviceNetwork(owner).lan.indexOf(row) : -1;
    return index <= 0 ? 'LAN IP' : 'LAN IP ' + (index + 1);
  }
  const lanDraftGroups = () => orderedDevices().map(d => ({ id: d.id, rows: lans.filter(row => row.device === d.id && row.pending) })).filter(group => group.rows.length);
  const lanGroupBlocked = group => group.rows.some(row => row.jobs > 0) || device(group.id)?.online === false;
  function lanChangeText(row) {
    const extras = [['gateway', 'gateway'], ['dns1', 'DNS 1'], ['dns2', 'DNS 2']].filter(([field]) => row.dirty.has(field)).map(([field, label]) => label + ' ' + (row[field] || 'blank'));
    // An address being taken off the device says so, not that it goes blank.
    if (row.operation === 'Delete') return (row.current || 'Blank entry') + ' → Removed';
    return (row.current || 'Blank') + ' → ' + (row.type === 'WAN' && row.dhcp ? 'DHCP' : row.planned || 'Blank') + (extras.length ? ' · ' + extras.join(' · ') : '');
  }
  function lanGroupMarkup(group) {
    const { id, rows } = group, name = esc(controllerName(id)), busy = rows.some(row => row.jobs > 0);
    return '<div class="hc-pending-camera" data-pending-lan="' + esc(id) + '"><div><strong>' + name + '</strong><small>Network settings</small></div>' +
      pendingButton('Send', 'data-pending-lan-send="' + esc(id) + '" aria-label="Send network changes to ' + name + '"', lanGroupBlocked(group)) +
      pendingButton('Cancel', 'data-pending-lan-cancel="' + esc(id) + '" aria-label="Cancel network changes for ' + name + '"', busy) + '</div>' +
      rows.map((row, index) => {
        const failed = !row.jobs && !['Pending', 'In sync', 'Verified', 'Sending', 'Verifying'].includes(row.result) ? row.result : '';
        const state = row.jobs ? ['Sending…', 'active'] : failed ? [failed === 'Error' ? 'Could not be confirmed' : failed, 'failed'] : index === 0 && device(id)?.online === false ? ['Won’t send while ' + controllerName(id) + ' is offline', 'offline'] : null;
        return '<div class="hc-pending-item" data-pending-lan-line="' + esc(row.id) + '"><div class="hc-pending-setting">' + esc(lanColumnLabel(row)) + '</div><div class="hc-pending-change">' + esc(lanChangeText(row)) + '</div>' +
          (state ? '<div class="hc-pending-status" data-kind="' + state[1] + '">' + esc(state[0]) + '</div>' : '') +
          pendingButton('Cancel', 'data-pending-lan-item="' + esc(row.id) + '" data-pending-lan-device="' + esc(id) + '" aria-label="Cancel ' + esc(lanColumnLabel(row)) + ' for ' + name + '"', row.jobs > 0) + '</div>';
      }).join('');
  }
  function cancelLanDrafts(id, rowId) {
    const rows = lans.filter(row => row.device === id && row.pending && !row.jobs && (!rowId || row.id === rowId));
    if (!rows.length) return;
    lans = lans.filter(row => !rows.includes(row) || row.elementKey);
    for (const row of rows) {
      if (!row.elementKey) continue;
      row.planned = row.current;
      row.operation = 'Keep';
      row.dirty.clear();
      row.pending = false;
      row.result = 'In sync';
      if (row.type === 'WAN') row.dhcp = row.current === 'DHCP';
    }
    renderLans();
    remember();
    // A WAN's gateway and DNS have no earlier value kept here, so the controller says what they were.
    if (rows.some(row => row.elementKey && row.type === 'WAN') && moduleBridge && !moduleBridge.preview) { autoReads.add(id); scheduleAutoRead(50); }
  }
  const sendLanGroup = group => sendItems(group.rows.filter(row => !row.jobs), 'lan').then(() => { renderLans(); });
  const pendingButton = (label, attributes, disabled) => '<button data-hubble-button="quiet" type="button" ' + attributes + (disabled ? ' disabled' : '') + '>' + label + '</button>';
  function pendingGroupMarkup({ camera, lines }) {
    const state = pendingState(camera), id = esc(camera.id), name = 'camera ' + esc(camera.number), busy = !!camera.jobs || !!camera.deleting;
    return '<div class="hc-pending-camera" data-pending-camera="' + id + '"><div><strong>' + esc(camera.number) + ' · ' + esc(camera.name) + '</strong><small>' + esc(controllerName(camera.device)) + '</small></div>' +
      pendingButton('Send', 'data-pending-send="' + id + '" aria-label="Send all changes to ' + name + '"', state.blocked) +
      pendingButton('Cancel', 'data-pending-cancel="' + id + '" aria-label="Cancel all changes for ' + name + '"', busy) + '</div>' +
      lines.map((line, index) => '<div class="hc-pending-item" data-pending-line="' + esc(line.id) + '"><div class="hc-pending-setting">' + esc(line.label) + '</div><div class="hc-pending-change">' + esc(line.change) + '</div>' +
        (line.note ? '<div class="hc-pending-note">' + esc(line.note) + '</div>' : '') + (index === 0 && state.text ? '<div class="hc-pending-status" data-kind="' + state.kind + '">' + esc(state.text) + '</div>' : '') +
        pendingButton('Cancel', 'data-pending-cancel-line="' + esc(line.id) + '" data-pending-camera-id="' + id + '" aria-label="Cancel ' + esc(line.label) + ' for ' + name + '"', busy || line.cancellable === false) + '</div>').join('');
  }
  let paintedPending = null, pendingPaintQueued = false;
  function schedulePendingSends() {
    if (pendingPaintQueued) return;
    pendingPaintQueued = true;
    queueMicrotask(() => { pendingPaintQueued = false; paintPendingSends(); });
  }
  /**
   * Other kinds of change that wait under Not sent, each from a part of the page of its own (Panel settings).
   * A kind lists its groups and draws, sends, cancels and clears them; Pending sends lists them with the rest.
   */
  var extraPendingKinds = extraPendingKinds || [];
  const extraPendingGroups = () => extraPendingKinds.flatMap(kind => kind.groups().map(group => ({ kind, group })));
  /** What Pending sends lists, and how much of it Send would send now. The setup tour reads the same counts. */
  function pendingSendCounts() {
    const rows = pendingRows(), groups = remiDraftGroups(), networks = lanDraftGroups(), extras = extraPendingGroups();
    const total = rows.reduce((count, row) => count + row.lines.length, 0) + groups.reduce((count, group) => count + group.items.length, 0) + networks.reduce((count, group) => count + group.rows.length, 0) + remiJobs.length + extras.reduce((count, item) => count + item.kind.count(item.group), 0);
    const ready = rows.filter(row => !pendingState(row.camera).blocked).reduce((sum, row) => sum + row.lines.length, 0) + groups.filter(group => !remiGroupBlocked(group)).reduce((sum, group) => sum + group.items.length, 0) + networks.filter(group => !lanGroupBlocked(group)).reduce((sum, group) => sum + group.rows.length, 0) + extras.filter(item => !item.kind.blocked(item.group)).reduce((sum, item) => sum + item.kind.count(item.group), 0);
    return { rows, groups, networks, extras, total, ready };
  }
  function paintPendingSends() {
    scheduleSetupGuide();
    const { rows, groups, networks, extras, total, ready: readyCount } = pendingSendCounts();
    // The page's guide (Dec 3, 2026): the button always reads Not sent with its count, even at 0, and Send all
    // keeps its label and place, greyed out when nothing can go, so neither moves what is beside it.
    pendingTotal = total;
    for (const toggle of root.querySelectorAll('[data-action="toggle-pending-sends"]')) { setAttr(toggle, 'data-pending', String(total > 0)); setAttr(toggle, 'data-hubble-count', total); }
    if (total && !cameras.some(camera => camera.jobs > 0) && !lans.some(lan => lan.jobs > 0)) {
      setText($('pending-summary'), total + (total === 1 ? ' change not sent' : ' changes not sent'));
      setAttr($('pending-summary'), 'data-tone', 'attention');
    }
    for (const quick of root.querySelectorAll('[data-action="send-all-pending-quick"]')) {
      if (quick.disabled !== !readyCount) quick.disabled = !readyCount;
      setTip(quick, readyCount ? '' : total ? 'Nothing can be sent yet: what is waiting can’t reach its device' : 'Nothing is waiting to send');
      setAttr(quick, 'aria-label', 'Send ' + readyCount + (readyCount === 1 ? ' change' : ' changes'));
    }
    placePendingSends();
    pendingPanel?.update();
    if (!pendingPanel?.isOpen()) { paintedPending = null; return; }
    const markup = remiJobs.map(remiJobMarkup).join('') + networks.map(lanGroupMarkup).join('') + extras.map(item => item.kind.markup(item.group)).join('') + rows.map(pendingGroupMarkup).join('') + groups.map(remiGroupMarkup).join('');
    if (markup !== paintedPending) { pendingPart('pending-sends-list').innerHTML = markup; paintedPending = markup; }
    setText(pendingPart('pending-sends-summary'), !total ? (sendsRunning ? 'Sending…' : 'Nothing is waiting to send.') : total + (groups.length + networks.length + remiJobs.length + extras.length ? (total === 1 ? ' item. ' : ' items. ') : total === 1 ? ' change on ' : ' changes on ') + (groups.length + networks.length + remiJobs.length ? '' : rows.length + (rows.length === 1 ? ' camera. ' : ' cameras. ')) + (ui.sendMode === 'Auto send' ? 'New edits send as you make them. Deletes, moves and Master RCP changes stay here until you press Send.' : 'Nothing goes to a controller until you press Send.'));
    const all = pendingFoot.querySelector('[data-action="send-all-pending"]');
    setAttr(all, 'data-hubble-count', readyCount || null);
    all.disabled = !readyCount;
    pendingFoot.querySelector('[data-action="cancel-all-pending"]').disabled = total === remiJobs.length || !groups.length && !networks.length && !extras.some(item => !item.kind.busy(item.group)) && rows.every(row => row.camera.jobs || row.camera.deleting);
  }
  function setPendingSendsOpen(open) {
    if (pendingSendsOpen === open) return;
    pendingSendsOpen = open;
    paintPendingSends();
    remember();
  }
  const lensBlock = field => field === 'lens' || field === 'enabledLensAxes' || field === 'lensParamsEditable' || isLensSetting(field);
  function pruneSentValues(camera) {
    if (!camera.sentValues) return;
    if (!camera.dirty.size) { delete camera.sentValues; return; }
    if (camera.dirty.has('model')) return;
    const lensWaiting = [...camera.dirty].some(lensBlock);
    for (const field of Object.keys(camera.sentValues)) if (!camera.dirty.has(field) && !(lensWaiting && lensBlock(field))) delete camera.sentValues[field];
  }
  // A model or lens decides what the settings around it mean, so those go back together. An edit
  // saved by an older version has no earlier value here, so only the controller can say what it was.
  function cancelSetting(camera, field) {
    const saved = camera.sentValues ?? {}, all = [...new Set([...camera.dirty, ...Object.keys(saved)])];
    let unknown = false;
    for (const name of field === 'model' ? all : lensBlock(field) ? all.filter(lensBlock) : [field]) {
      if (!(name in saved)) { unknown ||= camera.dirty.has(name); camera.dirty.delete(name); continue; }
      if (saved[name] === null) delete camera[name];
      else camera[name] = saved[name];
      delete saved[name];
      camera.dirty.delete(name);
    }
    return unknown;
  }
  function cancelRouteLine(camera, line) {
    const wanted = wantedRoute(camera), actual = actualRoute(camera);
    if (line === 'source') { stageRoute(camera, 'source', actual.source); return; }
    if (line === 'master') { stageRoute(camera, 'remiMaster', masterOf(actual, camera.remiMaster)); return; }
    const hub = masterOf(wanted, camera.remiMaster) || wanted.source, links = { ...wanted.links };
    if (line === 'route') {
      for (const rcp of Object.keys(links)) { const parent = actual.links[rcp]; links[rcp] = parent && (parent === wanted.source || parent in links) ? parent : hub; }
    } else {
      const rcp = line.slice(5);
      if (rcp in actual.links) { const parent = actual.links[rcp]; links[rcp] = parent === wanted.source || parent in links ? parent : hub; }
      else { delete links[rcp]; for (const [child, parent] of Object.entries(links)) if (parent === rcp) links[child] = hub; }
    }
    setRouteDraft(camera, { source: wanted.source, links });
  }
  function cancelLine(camera, line) {
    // A camera that never reached a controller has nothing to take back there. Cancel only takes it off the controller
    // it was going to: it keeps what was typed and where its REMI was to go, and has no Source, as after Refresh all.
    // It removed the row until Dec 12, 2026, with no way back. Cameras − is what removes one.
    if (line === 'new') {
      const route = wantedRoute(camera), master = masterOf(route, camera.remiMaster), circles = routeCircles(route, camera.remiMaster), auto = camera.masterAuto === true;
      for (const field of ['routeDraft', 'moveTo', 'masterAuto', 'remiMaster', 'blankDevice', 'followMaster']) delete camera[field];
      camera.device = '';
      setPreset(camera, { master, to: circles, auto });
      queuedSends.delete(camera);
      routeErrors.delete(camera.id);
      stopWaiting(camera);
      if (!['Incomplete', 'Pending'].includes(camera.result)) camera.result = camera.model === 'Choose model…' ? 'Incomplete' : 'Pending';
      camera.revision++;
      return false;
    }
    if (line === 'delete') { keepLeftBehind(camera); routeErrors.delete(camera.id); if (camera.result === 'Error') camera.result = camera.pending ? 'Pending' : 'In sync'; return false; }
    const unknown = line.startsWith('setting:') && cancelSetting(camera, line.slice(8));
    if (!line.startsWith('setting:')) cancelRouteLine(camera, line);
    camera.pending = !!camera.isNew || camera.dirty.size > 0;
    camera.revision++;
    camera.result = camera.pending ? 'Pending' : 'In sync';
    routeErrors.delete(camera.id);
    if (!pendingLines(camera).length) queuedSends.delete(camera);
    // A cancelled change no longer waits for its controller, and typing it again later doesn't send it on its own.
    stopWaiting(camera);
    return unknown;
  }
  // Cancel clears a staged change as one Undo step. Whatever is being sent right now has already gone.
  function cancelPending(targets) {
    const open = targets.filter(({ camera }) => !camera.jobs && !camera.deleting);
    if (!open.length) return;
    const rows = [...new Set(open.map(target => target.camera))], before = cameraDraftSnapshot(rows);
    let reread = false;
    for (const { camera, line } of open) if (cameras.includes(camera) && cancelLine(camera, line)) reread = true;
    recordCameraDrafts(before, rows.filter(camera => cameras.includes(camera)));
    routeTreeMemo = null;
    renderCameras();
    remember();
    if (reread && moduleBridge && !moduleBridge.preview) void refreshLive();
  }
  // A camera's lines are worked out again after each one, since cancelling a move changes the others.
  function cancelCamera(camera) {
    const lines = pendingLines(camera).filter(line => line.cancellable !== false);
    if (lines.some(line => line.id === 'delete' || line.id === 'new')) { cancelPending(lines.filter(line => line.id === 'delete' || line.id === 'new').map(line => ({ camera, line: line.id }))); return; }
    const rows = [camera], before = cameraDraftSnapshot(rows);
    let reread = false;
    if (camera.routeDraft) { setRouteDraft(camera, actualRoute(camera)); }
    for (const line of settingLines(camera)) if (cancelLine(camera, line.id)) reread = true;
    camera.pending = !!camera.isNew || camera.dirty.size > 0;
    camera.result = camera.pending ? 'Pending' : 'In sync';
    routeErrors.delete(camera.id);
    queuedSends.delete(camera);
    stopWaiting(camera);
    recordCameraDrafts(before, rows);
    routeTreeMemo = null;
    renderCameras();
    remember();
    if (reread && moduleBridge && !moduleBridge.preview) void refreshLive();
  }
  function cancelRemiDrafts(id, itemId) {
    const state = remiPanels.get(id);
    if (!state || state.busy) return;
    if (itemId) state.drafts.delete(itemId);
    else state.drafts.clear();
    renderCameras();
    remember();
  }
  function cancelAllPending() {
    for (const { camera } of pendingRows()) if (!camera.jobs && !camera.deleting) cancelCamera(camera);
    for (const { id } of remiDraftGroups()) cancelRemiDrafts(id);
    for (const { id } of lanDraftGroups()) cancelLanDrafts(id);
    for (const kind of extraPendingKinds) kind.cancelAll();
  }
  async function sendAllPending() {
    // An address coming off one device goes before the rest, so a device given that address isn't refused because the
    // other one still answers on it, as when a box takes another's place (ui-device-swap.js).
    for (const group of lanDraftGroups()) {
      const removals = group.rows.filter(row => row.operation === 'Delete' && !row.jobs);
      if (removals.length && !lanGroupBlocked(group)) await sendItems(removals, 'lan');
    }
    for (const group of lanDraftGroups()) if (!lanGroupBlocked(group)) await sendLanGroup(group);
    for (const kind of extraPendingKinds) await kind.sendAll();
    await sendPending(pendingRows().map(item => item.camera));
    for (const group of remiDraftGroups()) if (!remiGroupBlocked(group)) await remiSend(group.id, group.items);
    // A new camera starts with no controller, so some usually have none: Send all sends the rest and names them.
    const none = assignmentRows().filter(camera => unassigned(camera) && !cameraWaits(camera));
    if (none.length) toast((none.length === 1 ? 'Camera ' + none[0].number + ' has' : cameraNumbersLabel(none) + ' have') + ' no controller, so ' + (none.length === 1 ? 'it was' : 'they were') + ' not sent');
  }
  // Refresh all asks before it drops anything (Dec 12, 2026). It went straight ahead until then, and the only word
  // of what it had dropped was in a message that the next message replaced.
  function unsentForRefresh() {
    const { rows, groups, networks, extras } = pendingSendCounts(), own = rows.filter(row => !row.camera.leftBehind);
    const changes = own.reduce((count, row) => count + row.lines.length, 0) + groups.reduce((count, group) => count + group.items.length, 0) + networks.reduce((count, group) => count + group.rows.length, 0) + extras.reduce((count, item) => count + item.kind.count(item.group), 0);
    return { changes, fresh: own.map(row => row.camera).filter(camera => camera.isNew && !camera.elementKey && !camera.createState) };
  }
  function requestRefreshAll() {
    const { changes, fresh } = unsentForRefresh();
    if (!changes) { void refreshLive(); return; }
    const one = changes === 1, lines = [
      (one ? 'The change' : 'The ' + changes + ' changes') + ' waiting under Not sent ' + (one ? 'is' : 'are') + ' dropped. Send ' + (one ? 'it' : 'them') + ' first to keep ' + (one ? 'it' : 'them') + '.',
      fresh.length === 1 ? 'Camera ' + esc(fresh[0].number) + ' was never sent: it keeps what you typed and loses its Device.' : fresh.length ? fresh.length + ' cameras were never sent: they keep what you typed and lose their Device.' : '',
    ].filter(Boolean);
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review" aria-label="Refresh all"><div class="hc-modal-head"><div><h3>Refresh all and drop ' + (one ? '1 change that isn’t' : changes + ' changes that aren’t') + ' sent?</h3><p>Refresh all reads every controller again and starts from what they say.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-refresh-all">Refresh and drop ' + (one ? 'it' : 'them') + '</button></div></section>';
    openPageDialog();
    icons();
  }
  root.addEventListener('click', event => {
    if (!event.target.closest?.('button[data-action="confirm-refresh-all"]')) return;
    closePageDialog();
    void refreshLive();
  });
  // Refresh all starts again from what the controllers say, so nothing is left waiting to be sent.
  function clearPendingSends() {
    const cleared = pendingRows().filter(row => !row.camera.leftBehind).reduce((count, row) => count + row.lines.length, 0) + pendingLans().length + [...remiPanels.values()].reduce((count, state) => count + state.drafts.size, 0);
    queuedSends.clear();
    routeErrors.clear();
    routeQueue = Promise.resolve();
    for (const kind of extraPendingKinds) kind.clear();
    for (const camera of [...cameras]) {
      camera.jobs = 0;
      camera.deleting = false;
      if (unassigned(camera)) continue;
      // A create with an unknown outcome: the read shows whether it happened.
      if (camera.createState) { cameras = cameras.filter(row => row !== camera); continue; }
      // A camera already out of the workspace stays out. Its controller still has it, and a read can't change that.
      if (camera.leftBehind) continue;
      delete camera.routeDraft;
      delete camera.removeStaged;
      // A camera that never reached a controller keeps what was typed, and goes back to having no Source.
      if (camera.isNew && !camera.elementKey) { camera.device = ''; continue; }
      for (const [field, value] of Object.entries(camera.sentValues ?? {})) {
        if (value === null) delete camera[field];
        else camera[field] = value;
      }
      delete camera.sentValues;
      delete camera.waitingFields;
      camera.dirty.clear();
      camera.pending = false;
      camera.result = 'In sync';
    }
    lans = lans.filter(lan => lan.elementKey || !lan.pending);
    for (const lan of lans) {
      lan.jobs = 0;
      if (!lan.pending && !lan.dirty.size) continue;
      lan.dirty.clear();
      lan.pending = false;
      lan.planned = lan.current;
      lan.operation = 'Keep';
      lan.result = 'In sync';
    }
    for (const state of remiPanels.values()) { state.drafts.clear(); state.picks.clear(); }
    routeTreeMemo = null;
    void loadRemiJobs();
    return cleared;
  }

  const virtualHosts = { [allCamerasSheet]: 'assignment', [cameraSetupSheet]: 'setup' };
  function drawVirtualSheet(sheetId) {
    const setup = sheetId === cameraSetupSheet, host = $(virtualHosts[sheetId] + '-sheet'), left = host.querySelector('.hc-scroll')?.scrollLeft || 0, rows = sheetCameras(sheetId);
    const tools = host.closest('.hc-panel').querySelector('[data-strip="view"]');
    if (!tools.querySelector('[data-camera-selection]')) tools.insertAdjacentHTML('afterbegin', cameraSelectionStrip(sheetId));
    if (!tools.parentElement.querySelector(':scope > [data-strip="size"]')) tools.insertAdjacentHTML('beforebegin', sheetSizeGroup(sheetId));
    // The sheet's table stays and only its rows and headings are drawn again, so the keyboard Hubble's sheet has (the
    // active cell, a switch whose arrows it holds) is never taken away by the redraw.
    const kept = host.querySelector(':scope > .hc-sheet > .hc-scroll > table[data-camera-device="' + sheetId + '"]');
    if (kept) kept.innerHTML = cameraGrid(rows, sheetId);
    else host.innerHTML = '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" role="grid" data-hubble-sheet data-camera-device="' + sheetId + '" aria-label="' + (setup ? 'Cameras' : 'REMI matrix') + '">' + cameraGrid(rows, sheetId) + '</table></div></div>';
    const scroll = host.querySelector('.hc-scroll');
    if (scroll && scroll.scrollLeft !== left) scroll.scrollLeft = left;
    if (!setup) return;
    // A copy with no source here can't be edited, and it says which controller it came from.
    for (const row of rows.filter(importedCamera)) {
      const selector = 'td[data-camera="' + CSS.escape(row.id) + '"]';
      for (const field of host.querySelectorAll(selector + ' [data-field]:not([data-field="controlEnabled"])')) field.toggleAttribute('data-cv-off', true);
      const model = host.querySelector(selector + '[data-column="model"]');
      if (model) model.textContent = remiModelName(row);
    }
  }
  const renderControllerSheets = renderCameras;
  renderCameras = function() {
    routeTreeMemo = null;
    // A read may have found the controllers already match what was waiting to be sent.
    for (const camera of cameras) if (!camera.jobs) settleRouteDraft(camera);
    const current = virtualSheet(tab);
    // A sheet only counts as being on the page while its tab has one drawn.
    for (const [sheet, name] of Object.entries(virtualHosts)) {
      if (sheet === current) continue;
      $(name + '-sheet').innerHTML = '';
      delete $(name + '-group').dataset.controller;
    }
    if (!current) { renderControllerSheets(); return; }
    $(virtualHosts[current] + '-group').dataset.controller = current;
    const focus = cameraSheetFocus();
    $('controllers').innerHTML = '';
    drawVirtualSheet(current);
    syncSummary();
    icons();
    refreshCameraSheets(focus);
  };
  function paintRemiView() { for (const control of remiViewControls) control.refresh(); }
  const showTab = setTab;
  setTab = function(next, save = true) {
    // Configuration's tab shows all the cameras over the devices. The sheets of each controller are its other view,
    // opened from View in its toolbar (ui-configuration.js).
    if (next === 'cameras') remiByController = true;
    else if (next === 'setup') remiByController = false;
    const crossing = virtualSheet(tab) !== virtualSheet(next);
    showTab(next, false);
    if (next === 'cameras') setAttr(root.querySelector('#hc-tab-cameras'), 'aria-selected', 'true');
    paintRemiView();
    if (crossing) renderCameras();
    placePendingSends();
    paintPendingSends();
    if (save) remember();
  };
  const saveRemiView = () => ({ panelOpen: pendingSendsOpen, byController: remiByController, parts: { ...configurationParts }, ...(devicesPartHeight === null ? {} : { devicesHeight: devicesPartHeight }), unassigned: cameras.filter(unassigned).map(plainRow), devices: { ...deviceSheet },
    ignored: [...ignoredControllers].filter(serial => !devices.some(d => d.serial === serial)).slice(0, 256), notOurs: [...notOursControllers].filter(serial => !devices.some(d => d.serial === serial)).slice(0, 256), cleared: saveClearedFromWorkspace() });
  function restoreRemiView(data) {
    const view = data.remiView, saved = Array.isArray(view?.unassigned) ? view.unassigned.filter(row => typeof row?.id === 'string' && row.device === '') : [];
    pendingSendsOpen = view?.panelOpen === true;
    remiByController = view?.byController === true;
    for (const part of Object.keys(configurationParts)) configurationParts[part] = view?.parts?.[part] !== false;
    devicesPartHeight = typeof view?.devicesHeight === 'number' && Number.isFinite(view.devicesHeight) && view.devicesHeight > 0 ? Math.round(view.devicesHeight) : null;
    ignoredControllers.clear();
    for (const serial of Array.isArray(view?.ignored) ? view.ignored : []) if (typeof serial === 'string' && serial && serial.length <= 160) ignoredControllers.add(serial);
    notOursControllers.clear();
    for (const serial of Array.isArray(view?.notOurs) ? view.notOurs : []) if (typeof serial === 'string' && serial && serial.length <= 160) notOursControllers.add(serial);
    restoreClearedFromWorkspace(view?.cleared);
    const sheet = view?.devices ?? {};
    Object.assign(deviceSheet, { lanOpen: sheet.lanOpen === true, wanOpen: sheet.wanOpen === true,
      sort: deviceSortable.has(sheet.sort?.field) && ['asc', 'desc'].includes(sheet.sort.direction) ? { field: sheet.sort.field, direction: sheet.sort.direction } : null });
    // A sheet's zoom is Hubble's, kept on this Mac (ui-sheet-zoom.js). The zoom an earlier version kept here
    // (sheet.zoom, sheet.cameraZoom) is held until Hubble has kept it for its sheet: the value is then taken out, and
    // the place is saved without it (seedSheetZooms).
    delete deviceSheet.zoom; delete deviceSheet.cameraZoom;
    if (typeof sheet.zoom === 'number' && Number.isFinite(sheet.zoom)) deviceSheet.zoom = sheet.zoom;
    const zooms = sheet.cameraZoom && typeof sheet.cameraZoom === 'object' && !Array.isArray(sheet.cameraZoom) ? Object.entries(sheet.cameraZoom).filter(([id, ratio]) => id.length <= 160 && typeof ratio === 'number' && Number.isFinite(ratio)).slice(0, 160) : [];
    if (zooms.length) deviceSheet.cameraZoom = Object.fromEntries(zooms);
    // Saved before Camera Configuration was one list, this tab meant that page and not the view under REMI Matrix.
    if (data.tab === 'cameras' && view?.byController === undefined) data.tab = 'setup';
    // By controller was a view of the REMI Matrix tab, and is a view of Configuration's cameras now.
    if (data.tab === 'assignment' && remiByController) data.tab = 'cameras';
    else if (data.tab !== 'cameras') remiByController = false;
    cameras = [...cameras.filter(camera => !unassigned(camera)), ...saved.map(restoredRow)];
  }
  const syncBeforeAssignment = syncSummary;
  syncSummary = function() {
    syncBeforeAssignment();
    const rows = assignmentRows(), matrix = matrixRows();
    setTabCount(root.querySelector('#hc-tab-assignment'), matrix.length);
    setTabCount(root.querySelector('#hc-tab-cameras'), rows.length);
    for (const name of Object.values(virtualHosts)) {
      const group = $(name + '-group');
      if (group.querySelector('table[data-camera-device]')) syncCameraDeleteButton(group);
    }
    if (['devices', 'setup', 'cameras', 'assignment', 'panel'].includes(tab)) schedulePendingSends();
  };
  const sendCameraItems = sendItems;
  sendItems = async function(items, kind, deleting = false, fields = null, waited = false) {
    if (kind === 'camera') items = items.filter(item => !unassigned(item));
    if (!items.length) return;
    await sendCameraItems(items, kind, deleting, fields, waited);
    if (kind !== 'camera' || deleting) return;
    for (const item of items) pruneSentValues(item);
    // A new camera can't be REMI'd until it exists on its controller.
    if (ui.sendMode !== 'Auto send') return;
    const ready = items.filter(item => item.elementKey && !item.jobs && !queuedSends.has(item) && routeHasChanges(item) && !waitsForSend(item));
    if (ready.length) void sendRoutes(ready);
  };
  const mergeControllerSnapshot = mergeSnapshot;
  mergeSnapshot = function(snapshot) {
    const id = snapshot.device.id, before = cameras.filter(row => row.device === id && row.elementKey), flags = cameraControlFlags();
    mergeControllerSnapshot(snapshot);
    routeTreeMemo = null;
    // A camera deleted and added back under a new identity is still that camera, matched by its number
    // on that controller, so it keeps its tick and its chosen master.
    const carried = [];
    for (const old of before) {
      if (cameras.includes(old)) continue;
      const replacement = cameras.find(row => row.device === id && row.elementKey && row.number === old.number && !before.includes(row));
      if (!replacement) continue;
      if (old.remiMaster !== undefined && replacement.remiMaster === undefined) replacement.remiMaster = old.remiMaster;
      if (flags[old.id] === true && flags[replacement.id] !== true) carried.push({ kind: 'camera', controllerId: id, cameraId: replacement.id, enabled: true });
    }
    // The tick is saved against the camera's row, so the row is saved first.
    if (carried.length) queueMicrotask(() => { remember(); submitCameraControl(carried); });
  };
  // A LAN address can be set on two controllers by mistake and a base address can't, so a controller
  // saved on a LAN address is read over its base as soon as the page opens.
  function preferBaseAddresses() {
    if (!moduleBridge || moduleBridge.preview) return;
    void loadRemiJobs();
    for (const d of devices) if (d.base && (d.address || d.base) !== d.base) autoReads.add(d.id);
    if (autoReads.size) scheduleAutoRead(1200);
  }
  // MQTT reports a camera added, deleted or renumbered on a controller, so read that controller again
  // and the lists catch up with no Refresh all. Unlike Refresh all, this leaves pending changes alone.
  const seenCameraChanges = new Map(), autoReads = new Set();
  let autoReadTimer = null;
  function noticeCameraChanges(changes) {
    if (!moduleBridge || moduleBridge.preview || !changes) return;
    for (const [id, count] of Object.entries(changes)) {
      if ((seenCameraChanges.get(id) ?? 0) !== count && device(id)) autoReads.add(id);
      seenCameraChanges.set(id, count);
    }
    if (autoReads.size) scheduleAutoRead(200);
  }
  // Each managed controller also keeps a settings socket open and reports every change to its
  // configuration, whoever made it, so any setting catches up the same way, not just the camera list.
  let configChangesEpoch = null;
  const seenConfigChanges = new Map();
  function noticeConfigChanges(changes) {
    if (!moduleBridge || moduleBridge.preview || !changes?.counts) return;
    // A restarted worker counts from zero again.
    if (changes.epoch !== configChangesEpoch) { configChangesEpoch = changes.epoch; seenConfigChanges.clear(); }
    for (const [id, count] of Object.entries(changes.counts)) {
      if (seenConfigChanges.get(id) !== count && device(id)) autoReads.add(id);
      seenConfigChanges.set(id, count);
    }
    // The worker has already waited for a burst of changes to finish.
    if (autoReads.size) scheduleAutoRead(30);
  }
  function scheduleAutoRead(wait) { autoReadTimer ??= setTimeout(runAutoRead, wait); }
  // Every change this page asks a controller for is counted as it starts and as it ends. A read that was out
  // while one started or ended may hold what the controller had before it, even when that change has finished
  // by the time the read comes back, so it is read again and never shown.
  let controllerWork = 0;
  if (moduleBridge) for (const name of ['send', 'remiSend', 'remiRoute', 'cameraEnabled', 'cameraRefresh']) {
    const ask = moduleBridge[name].bind(moduleBridge);
    moduleBridge[name] = (...values) => {
      controllerWork++;
      const settled = () => { controllerWork++; };
      let reply;
      try { reply = ask(...values); } catch (error) { settled(); throw error; }
      Promise.resolve(reply).then(settled, settled);
      return reply;
    };
  }
  // A send reports its own results, and a read partway through one would show half a change.
  const autoReadWaits = () => sendsRunning || cameras.some(camera => camera.jobs > 0 || camera.deleting) || [...remiPanels.values()].some(state => state.busy);
  // Changes going out to the controllers from every open copy of the page, this one included, as the worker counts
  // them. Another copy's send changes the controllers as much as this copy's own does.
  let controllersChanging = 0;
  const applyLiveStateBeforeReads = applyLiveState;
  applyLiveState = function(values) {
    if (values && 'controllersChanging' in values) controllersChanging = Number(values.controllersChanging) || 0;
    return applyLiveStateBeforeReads(values);
  };
  const readWaits = () => autoReadWaits() || controllersChanging > 0;
  async function runAutoRead() {
    autoReadTimer = null;
    if (!autoReads.size) return;
    if (readWaits()) { scheduleAutoRead(500); return; }
    const ids = [...autoReads], workBefore = controllerWork;
    autoReads.clear();
    try {
      const reply = await moduleBridge.refresh(ids, true);
      // A send that began during the read may already have changed what it read. The send's own change reads again after it.
      if (readWaits()) { for (const id of ids) autoReads.add(id); scheduleAutoRead(500); return; }
      // So may one that began and finished while the read was out.
      if (controllerWork !== workBefore) { for (const id of ids) autoReads.add(id); scheduleAutoRead(30); return; }
      // Another copy of the page is reading the rest (reply.shared), and this copy follows the plan that copy saves.
      if (!reply.snapshots?.length) return;
      for (const snapshot of reply.snapshots) mergeSnapshot(snapshot);
      renderLans();
      renderCameras();
      remember();
    } catch { /* The next change or Refresh all reads it again. */ }
  }
  // Delete marks the camera for Pending sends. A copy comes off by clearing its circle on the camera
  // it was made from, and one whose source isn't here still asks first, as it always has.
  const reviewDeletion = reviewCameraDeletion;
  reviewCameraDeletion = function(camera) {
    if (!camera || camera.deleting) return;
    if (!importedCamera(camera)) { stageRemoval([camera], !camera.removeStaged); return; }
    const source = sourceRowOf(camera);
    if (!source || assignmentDisplay(source, 'remi:' + camera.device).locked && wantedMaster(source) !== camera.device) { reviewDeletion(camera); return; }
    if (source.removeStaged) { stageRemoval([source], false); return; }
    const on = camera.device in wantedRoute(source).links, edit = wantedMaster(source) === camera.device
      ? { rowId: source.id, columnId: 'remiMaster', value: on ? 'None' : camera.device }
      : { rowId: source.id, columnId: 'remi:' + camera.device, value: on ? 'FALSE' : 'TRUE' };
    editCameraRoutes([edit], new Map([[source.id, source]]), true);
  };
  const deleteCameraRow = deleteReviewedCamera;
  deleteReviewedCamera = async function(camera) {
    const { links, keys } = camera && !importedCamera(camera) ? actualRoute(camera) : { links: {}, keys: {} };
    if (Object.keys(links).length) {
      const result = (await requestRoutes([{ id: camera.id, camera: camera.device, key: camera.elementKey, tree: {}, expected: links, copies: keys }])).results?.[0];
      if (!result?.verified) {
        camera.result = 'Error';
        paintItem(camera);
        toast('Camera ' + camera.number + ' was not deleted: ' + (result?.error || 'its REMI copies could not be removed'));
        return;
      }
    }
    deleteCameraRow(camera);
  };
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset, row = id => cameras.find(camera => camera.id === id);
    if (extraPendingKinds.some(kind => kind.click?.(button))) return;
    // Hubble's panel has already opened or closed on this press; the page follows it.
    if (data.action === 'toggle-pending-sends') setPendingSendsOpen(!!pendingPanel?.isOpen());
    else if (data.action === 'open-controller-page') void openDevicePage(data.address);
    else if (data.action === 'stage-remove' && row(data.removeRow)) reviewCameraDeletion(row(data.removeRow));
    else if (data.action === 'send-all-pending' || data.action === 'send-all-pending-quick') void sendAllPending();
    else if (data.pendingJobRetry) void settleRemiJob(data.pendingJobRetry, 'retry');
    else if (data.pendingJobDismiss) void settleRemiJob(data.pendingJobDismiss, 'dismiss');
    else if (data.pendingLanSend) { const group = lanDraftGroups().find(item => item.id === data.pendingLanSend); if (group) void sendLanGroup(group); }
    else if (data.pendingLanCancel) cancelLanDrafts(data.pendingLanCancel);
    else if (data.pendingLanItem) cancelLanDrafts(data.pendingLanDevice, data.pendingLanItem);
    else if (data.pendingRemiSend) { const group = remiDraftGroups().find(item => item.id === data.pendingRemiSend); if (group) void remiSend(group.id, group.items); }
    else if (data.pendingRemiCancel) cancelRemiDrafts(data.pendingRemiCancel);
    else if (data.pendingRemiItem) cancelRemiDrafts(data.pendingRemiDevice, data.pendingRemiItem);
    else if (data.action === 'cancel-all-pending') cancelAllPending();
    else if (data.pendingSend && row(data.pendingSend)) void sendPending([row(data.pendingSend)]);
    else if (data.pendingCancel && row(data.pendingCancel)) cancelCamera(row(data.pendingCancel));
    else if (data.pendingCancelLine && row(data.pendingCameraId)) cancelPending([{ camera: row(data.pendingCameraId), line: data.pendingCancelLine }]);
  });

  // Camera Enabled is Cyanview's own Enabled setting on each camera, not Hubble's Camera Control Enabled
  // checkmark. A REMI copy follows the camera it comes from, so its switch is locked. Refresh switches a
  // camera off and on again, then each copy made from it, which brings back a copy its RCP stopped selecting.
  let cameraEnabledJobs = [];
  const cameraEnabledSent = new Set();
  // The cameras whose Refresh is running: their Refresh is busy (Hubble's spinner and Refreshing), not greyed out.
  const cameraRefreshing = new Set();
  const cameraEnabledJob = camera => cameraEnabledJobs.find(job => job.device === camera.device && job.key === camera.elementKey);
  // The cell holds Hubble's On | Off switch (a segmented cell of the page kit's sheet, cameraEnabledSheetCell), then
  // Refresh, then a note while a job runs or when the camera follows another: Hubble's note in a cell, drawn at the
  // sheet's size in its grey and cut with its own ellipsis, which says itself whole to a resting pointer. All three
  // stand straight in the cell, as Hubble's contract writes them: Hubble keeps the switch and Refresh at their own
  // width, places Refresh 4px after the switch in the row's middle, and cuts only the note. In a box of the page's
  // own the note was cut mid-letter at 16 and 24px. Refresh is Hubble's quiet button; busy, Hubble draws its spinner
  // where its icon is. The keyboard reaches it through the row's menu (Refresh camera), since nothing inside the
  // sheet is a Tab stop.
  function cameraEnabledCell(camera) {
    if (!camera.elementKey || !camera.device) return '<span data-hubble-cell-empty></span>';
    const copy = importedCamera(camera), job = cameraEnabledJob(camera);
    const busy = !!job || cameraEnabledSent.has(camera.id) || !!camera.deleting || !!camera.jobs;
    const refreshing = cameraRefreshing.has(camera.id);
    const where = 'camera ' + camera.number + ' on ' + (device(camera.device)?.name || camera.device);
    const source = copy ? remiDeviceName(camera.remi?.peer || camera.remiPeer) : '';
    const refresh = '<button data-hubble-button="quiet" data-icon-only="true" tabindex="-1" data-hubble-key="refresh-camera:' + esc(camera.id) +
      '" type="button" class="hc-row-refresh-button" data-busy-verb="Refreshing"' + (refreshing ? ' aria-busy="true"' : '') + ' data-action="refresh-camera" data-refresh-row="' + esc(camera.id) +
      '" aria-label="Refresh ' + esc(where) + '" data-hubble-tip="' + esc(copy ? 'Off and on again on this RCP, then any copies made from it' : 'Off and on again, then its REMI copies') + '"' + (busy && !refreshing ? ' disabled' : '') + '>' + icon('refresh-cw') + '</button>';
    const note = job ? job.text : copy ? 'follows ' + source : '';
    return '<span data-hubble-cell-control></span>' + refresh + (note ? '<span data-hubble-cell-note data-camera-enabled-note data-hubble-tip="' + esc(note) + '">' + esc(note) + '</span>' : '');
  }
  /** What Hubble draws in the cell: the switch, off while a job runs on the camera, or locked on a REMI copy. */
  function cameraEnabledSheetCell(camera) {
    if (!camera.elementKey || !camera.device) return { value: '', readOnly: true };
    const copy = importedCamera(camera), job = cameraEnabledJob(camera);
    const busy = !!job || cameraEnabledSent.has(camera.id) || !!camera.deleting || !!camera.jobs;
    const cell = { kind: 'segmented', value: camera.cameraEnabled === true ? 'on' : camera.cameraEnabled === false ? 'off' : '', choices: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] };
    if (copy) return { ...cell, disabledReason: 'Follows ' + remiDeviceName(camera.remi?.peer || camera.remiPeer) };
    if (busy) return { ...cell, disabledReason: job ? job.text : camera.deleting ? 'This camera is being deleted' : 'Camera Enabled is being changed' };
    return cell;
  }
  // What Hubble's switch shows for each camera, as last told to Hubble. The switch's side and its lock come from the
  // camera and not from the cell, so a report can change them without a cell being written.
  const cameraEnabledShown = new Map();
  function paintCameraEnabled(rows = cameras) {
    let painted = false, changed = false;
    for (const camera of rows) for (const cell of root.querySelectorAll('td[data-column="cameraEnabled"][data-camera="' + CSS.escape(camera.id) + '"]')) {
      // Compared with what was last written: Hubble draws its switch into the slot, so the cell itself always differs.
      const markup = cameraEnabledCell(camera);
      if ((cell.paintedEnabled ?? cell.dataset.paintedEnabled) !== markup) { cell.innerHTML = markup; cell.paintedEnabled = markup; painted = true; }
    }
    for (const camera of rows) {
      const shown = JSON.stringify(cameraEnabledSheetCell(camera));
      if (cameraEnabledShown.get(camera.id) !== shown) { cameraEnabledShown.set(camera.id, shown); changed = true; }
    }
    if (painted) icons();
    // Hubble reads every cell of every camera sheet again when told to (12,096 cells on 288 cameras), so it is told
    // only after a paint that changed a cell or a switch, not at each report from the controllers (Dec 13, 2026).
    if (painted || changed) refreshCameraStates();
  }
  function applyCameraEnabledJobs(jobs) {
    if (!Array.isArray(jobs)) return;
    const text = JSON.stringify(jobs);
    if (text === JSON.stringify(cameraEnabledJobs)) return;
    cameraEnabledJobs = jobs;
    paintCameraEnabled();
  }
  async function runCameraEnabled(camera, mode) {
    if (!moduleBridge || moduleBridge.preview) { toast('Sample data does not send commands to equipment'); return; }
    if (!camera?.elementKey || cameraEnabledSent.has(camera.id)) return;
    const before = camera.cameraEnabled, where = 'Camera ' + camera.number + ' on ' + (device(camera.device)?.name || camera.device);
    cameraEnabledSent.add(camera.id);
    if (mode === 'refresh') cameraRefreshing.add(camera.id);
    // The switch moves at once. The controller's own report then confirms it, and a failure puts it back.
    if (mode !== 'refresh') camera.cameraEnabled = mode;
    paintCameraEnabled([camera]);
    try {
      const reply = mode === 'refresh' ? await moduleBridge.cameraRefresh(camera.device, camera.elementKey) : await moduleBridge.cameraEnabled(camera.device, camera.elementKey, mode);
      const copies = Number(reply?.copies) || 0, unread = (reply?.unread || []).map(id => device(id)?.name || id);
      const done = mode === 'refresh' ? where + ' refreshed' : where + ' switched ' + (mode ? 'on' : 'off');
      toast(done + (copies ? ' with ' + copies + (copies === 1 ? ' copy' : ' copies') : '') + (unread.length ? ' · could not reach ' + unread.join(', ') : ''));
    } catch (error) {
      if (mode !== 'refresh') camera.cameraEnabled = before;
      toast(error.message || 'Camera Enabled could not be changed');
    } finally {
      cameraEnabledSent.delete(camera.id);
      cameraRefreshing.delete(camera.id);
      paintCameraEnabled([camera]);
    }
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action="camera-enabled"],button[data-action="refresh-camera"]');
    if (!button || button.disabled || button.getAttribute('aria-busy') === 'true') return;
    const camera = cameras.find(row => row.id === (button.dataset.enabledRow || button.dataset.refreshRow));
    if (!camera) return;
    if (button.dataset.action === 'refresh-camera') { void runCameraEnabled(camera, 'refresh'); return; }
    const on = button.dataset.cameraEnabled === 'on';
    if (camera.cameraEnabled !== on) void runCameraEnabled(camera, on);
  });

  // ── Camera Priority (asked Dec 7, 2026) ────────────────────────────────────────────────────────────────────────────
  // "i wanted camera priority to be a switch that set all cameras ... easily, not an action", then "it should just be a
  // switch for the user, which has priority camera or post". A Priority column on the camera sheets with a Camera | Post
  // switch: Camera gives the camera priority over its post processor (VP4) and keeps the post processor in use, Post gives
  // the post processor priority, as the RCP panel's Proc/VP4 › Priority page does. The column's header has All camera and
  // All post for every camera on the sheet. Each goes at once, the switch moves straight away, and the camera's own report
  // then settles it. A camera that reports no priority, or a REMI copy, which follows its camera, has none to change.
  // A new camera Hubble adds takes Camera Priority from Defaults.
  const cameraPriorityDrafts = new Map();
  let cameraPriorityBusy = 0;
  // 'camera', 'post', or null while the camera reports none.
  function cameraPriorityShown(camera) {
    if (cameraPriorityDrafts.has(camera.id)) return cameraPriorityDrafts.get(camera.id);
    const reported = cameraControlState.cameras?.[camera.id]?.priority;
    return reported === 'camera' || reported === 'post' ? reported : null;
  }
  const cameraPriorityOwn = camera => !importedCamera(camera) && !!camera.elementKey && !camera.deleting && !camera.foreign;
  function cameraPriorityRows(sheetId) {
    return sheetCameras(sheetId).filter(camera => cameraPriorityOwn(camera) && cameraPriorityShown(camera) !== null);
  }
  // The cell holds Hubble's Camera | Post switch (a segmented cell of the page kit's sheet, cameraPrioritySheetCell).
  function cameraPriorityCell(camera) {
    const shown = cameraPriorityOwn(camera) ? cameraPriorityShown(camera) : null;
    if (shown === null) return '<span data-hubble-cell-empty data-hubble-tip="' + esc(importedCamera(camera) ? 'A REMI copy follows the camera it comes from' : 'This camera hasn’t reported a post processor priority') + '"></span>';
    return '<span data-hubble-cell-control data-hubble-tip="Which has priority: the camera, or its post processor"></span>';
  }
  /** What Hubble draws in the cell: the switch, off while a change to it is on its way. */
  function cameraPrioritySheetCell(camera) {
    const shown = cameraPriorityOwn(camera) ? cameraPriorityShown(camera) : null;
    if (shown === null) return { value: '', readOnly: true };
    const cell = { kind: 'segmented', value: shown, choices: [{ value: 'camera', label: 'Camera' }, { value: 'post', label: 'Post' }] };
    return cameraPriorityDrafts.has(camera.id) ? { ...cell, disabledReason: 'Priority is being changed on camera ' + camera.number } : cell;
  }
  // The column's heading carries Hubble's switch for every camera on the sheet: All Camera or All Post (a control the
  // heading's slot holds, ui-hubble-controls.js). Neither side is lit while the cameras differ.
  function cameraPriorityHeader(sheetId) {
    return '<span class="hc-camera-priority-all" data-priority-header="' + esc(sheetId) + '">' + controlSlot('priority-all', sheetId) + '</span>';
  }
  controlMounts['priority-all'] = (slot, sheetId) => segmentedControl(slot, 'All', () => {
    const rows = cameraPriorityRows(sheetId), states = rows.map(cameraPriorityShown);
    const all = value => states.length > 0 && states.every(state => state === value);
    return { value: all('camera') ? 'camera' : all('post') ? 'post' : '', options: [{ value: 'camera', label: 'Camera' }, { value: 'post', label: 'Post' }],
      disabled: !rows.length || cameraPriorityBusy > 0, disabledReason: !rows.length ? 'No camera on this sheet reports its priority' : cameraPriorityBusy ? 'Priority is being changed' : undefined };
  }, value => {
    void sendCameraPriority(cameraPriorityRows(sheetId).filter(camera => cameraPriorityShown(camera) !== value), value === 'camera');
  });
  // What Hubble's switch shows for each camera, as last told to Hubble: Camera and Post are the same cell, so a
  // report that moves the switch writes nothing.
  const cameraPriorityShownTold = new Map();
  let priorityHeadersTold = '';
  function paintCameraPriority() {
    let changed = false;
    for (const camera of cameras) {
      const shown = JSON.stringify(cameraPrioritySheetCell(camera));
      if (cameraPriorityShownTold.get(camera.id) !== shown) { cameraPriorityShownTold.set(camera.id, shown); changed = true; }
    }
    for (const cell of root.querySelectorAll('td[data-column="priority"][data-camera]')) {
      const camera = cameras.find(row => row.id === cell.dataset.camera);
      const markup = camera ? cameraPriorityCell(camera) : '';
      // Compared with what was last painted: Hubble draws its switch into the slot, so the cell itself always differs.
      if ((cell.paintedPriority ?? '') !== markup) { cell.innerHTML = markup; cell.paintedPriority = markup; changed = true; }
    }
    // The headings' All switch follows the cameras' switches and whether a change is on its way.
    const headers = cameraPriorityBusy + ' ' + [...placedControls.values()].filter(entry => entry.slot.dataset.control === 'priority-all').length;
    if (changed || headers !== priorityHeadersTold) {
      priorityHeadersTold = headers;
      for (const entry of placedControls.values()) if (entry.slot.dataset.control === 'priority-all') entry.control?.refresh();
    }
    // Told only after a change (see paintCameraEnabled).
    if (changed) refreshCameraStates();
  }
  const paintCameraControlBeforePriority = paintCameraControl;
  paintCameraControl = function() { paintCameraControlBeforePriority(); paintCameraPriority(); };
  async function sendCameraPriority(rows, cameraFirst) {
    rows = rows.filter(camera => cameraPriorityOwn(camera) && !cameraPriorityDrafts.has(camera.id));
    if (!rows.length) return;
    if (!moduleBridge || moduleBridge.preview) { toast('Sample data does not send commands to equipment'); return; }
    const wanted = cameraFirst ? 'camera' : 'post';
    for (const camera of rows) cameraPriorityDrafts.set(camera.id, wanted);
    cameraPriorityBusy++;
    paintCameraPriority();
    try {
      const reply = await moduleBridge.cameraPriority(rows.map(camera => ({ cameraId: camera.id, cameraFirst })));
      const results = Array.isArray(reply?.results) ? reply.results : [], failed = results.filter(result => !result.ok);
      const done = rows.length - failed.length, what = cameraFirst ? 'Camera has priority' : 'Post has priority';
      const named = id => { const camera = cameras.find(row => row.id === id); return camera ? 'camera ' + camera.number : 'a camera'; };
      toast((done ? what + ' on ' + (rows.length === 1 ? named(rows[0].id) : done + (done === 1 ? ' camera' : ' cameras')) : 'Priority not changed') +
        (failed.length ? ' · ' + (failed.length === 1 ? named(failed[0].cameraId) + ': ' + failed[0].message : failed.length + ' not set: ' + [...new Set(failed.map(result => result.message))].slice(0, 2).join(', ')) : ''));
    } catch (error) {
      toast(error.message || 'Priority could not be changed');
    } finally {
      cameraPriorityBusy--;
      for (const camera of rows) cameraPriorityDrafts.delete(camera.id);
      try { applyCameraControlState(await moduleBridge.controlState()); } catch { /* The next state brings it. */ }
      paintCameraPriority();
    }
  }
  // The heading's switch sits on the column's heading, so a press on it doesn't also select or sort the column.
  for (const type of ['pointerdown', 'mousedown']) root.addEventListener(type, event => {
    if (event.target.closest?.('[data-priority-header]')) event.stopPropagation();
  }, true);

  // ── Controllers the project's controllers have seen ────────────────────────
  // Each controller lists the others it has seen, old jobs included, so after a read the ones that answer are
  // looked up. Nothing is sent to a controller for any of this.
  // Until Dec 4, 2026 each one that answered was added to Devices with its cameras. Hubble is the project's own list
  // of how its Gateways, RCPs and RIOs are set up, and the user kept removing controllers it had added that way (five
  // RCPs and three RIOs on one project), so now they are listed under the devices as Found, as Discover lists what it
  // finds, to Add or Use as another device. One removed here is left out until it is added back by hand.
  const ignoredControllers = new Set();
  // Found devices the operator said are not this project's (Not ours on a found row, ui-device-sheet.js). Kept with
  // the project. A device removed from Devices is not one of these: Discover lists it again.
  const notOursControllers = new Set();
  let findingRig = false;
  async function findRig() {
    if (!moduleBridge || moduleBridge.preview || findingRig) return;
    findingRig = true;
    const listed = [];
    try {
      for (const serial of [...ignoredControllers]) if (devices.some(d => d.serial === serial)) ignoredControllers.delete(serial);
      const reply = await moduleBridge.findRig({ ignore: [...ignoredControllers] });
      for (const candidate of reply.found || []) {
        if (devices.some(d => d.serial === candidate.serial) || ignoredControllers.has(candidate.serial)) continue;
        if (!results.some(item => item.serial === candidate.serial)) listed.push(candidate);
        manualDiscoveries.set(candidate.serial, candidate);
      }
    } catch { /* A search that fails leaves the list as it was. */ }
    finally { findingRig = false; }
    if (!listed.length) return;
    mergeDiscoveries();
    toast('Found ' + listed.length + (listed.length === 1 ? ' controller' : ' controllers') + ' not in this project: ' + listed.map(candidate => candidate.name && candidate.name !== candidate.serial ? candidate.name + ' · ' + candidate.serial : candidate.serial).join(', ') + '. ' + (listed.length === 1 ? 'It is' : 'They are') + ' listed under Devices to add.');
  }
  const refreshBeforeRig = refreshLive;
  refreshLive = async function() { await refreshBeforeRig(); void findRig(); };
  const addBeforeRig = addLiveResults;
  addLiveResults = async function() {
    const before = devices.length;
    await addBeforeRig();
    if (devices.length > before) void findRig();
  };
  const removeBeforeRig = removeManagedDevice;
  removeManagedDevice = function(id) {
    const removed = device(id);
    removeBeforeRig(id);
    if (removed && !device(id)) { ignoredControllers.add(removed.serial); remember(); }
  };

  // ── What Hubble didn't configure ───────────────────────────────────────────
  // A camera or REMI copy that a read turns up, and that wasn't here before, was set up outside
  // Hubble. It shows up like anything else and is asked about once: keep it as it is, or clear it.
  // What Hubble sends itself comes back through mergeOwn and is never asked about.
  let ownMerge = 0;
  function mergeOwn(snapshot) {
    ownMerge++;
    try { mergeSnapshot(snapshot); } finally { ownMerge--; }
  }
  const mergeBeforeRig = mergeSnapshot;
  mergeSnapshot = function(snapshot) {
    const known = ownMerge ? null : new Set(cameras), id = snapshot.device?.id;
    const ours = known ? cameras.filter(camera => camera.device === id && camera.elementKey && !camera.foreign) : [];
    mergeBeforeRig(snapshot);
    if (!known) return;
    // A camera of ours deleted and added back under a new key, with the same number, is still ours.
    const replaced = ours.filter(camera => !cameras.includes(camera)).map(camera => String(camera.number));
    for (const camera of cameras) if (!known.has(camera) && camera.elementKey && camera.device === id) {
      const at = replaced.indexOf(String(camera.number));
      if (at >= 0) replaced.splice(at, 1);
      else camera.foreign = true;
    }
  };
  const copyLabel = camera => (String(camera.number ?? '') + ' ' + String(camera.name ?? '')).trim() || 'Camera';
  const listed = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  // A camera and the copies of it that also weren't configured here are one thing to decide. A copy of a camera that
  // isn't in this project is listed here too, though Hubble may have put it there: it can be cleared, not moved in.
  function foreignItems() {
    const rows = cameras.filter(camera => (camera.foreign || orphanCopy(camera)) && camera.elementKey && !camera.deleting && !movesInFlight.has(camera)), grouped = new Set(), items = [];
    for (const camera of rows.filter(row => !importedCamera(row))) {
      const copies = rows.filter(row => importedCamera(row) && sourceRowOf(row) === camera), on = Object.keys(actualRoute(camera).links).map(controllerName);
      for (const row of [camera, ...copies]) grouped.add(row);
      items.push({ id: camera.id, kind: 'camera', camera, rows: [camera, ...copies], title: copyLabel(camera) + ' · set up on ' + controllerName(camera.device),
        detail: on.length ? 'Also on ' + listed(on) + ' as ' + (on.length === 1 ? 'a REMI copy.' : 'REMI copies.') : 'Not REMI’d to another controller.' });
    }
    for (const copy of rows.filter(row => importedCamera(row) && !grouped.has(row))) {
      const source = sourceRowOf(copy);
      items.push({ id: copy.id, kind: 'copy', camera: copy, source, orphan: !copy.foreign, rows: [copy], title: copyLabel(copy) + ' on ' + controllerName(copy.device) + ' · REMI copy',
        detail: source ? 'A copy of ' + copyLabel(source) + ' from ' + controllerName(source.device) + '.' : 'Hubble can’t tell which camera it was made from.' });
    }
    return items;
  }
  // Listed apart from the cameras Hubble set up, with Move and Clear on each. Move makes it one of yours and
  // sends nothing. Clear marks it like a delete, and it goes from Not sent like every other delete.
  root.querySelector('[data-role="setup-group"]').insertAdjacentHTML('afterend',
    '<div class="hc-outside" data-role="outside" hidden><div class="hc-outside-tools" data-hubble-strip="actions"><span data-hubble-strip-title>Not set up by Hubble</span><span data-hubble-strip-text data-role="outside-summary"></span><span data-hubble-spacer></span>' +
    '<div data-hubble-group><button type="button" data-hubble-button="quiet" data-hubble-key="outside-move-all" data-action="outside-move-all">' + icon('plus') + 'Move all to my cameras</button><button type="button" data-hubble-button="danger" data-hubble-key="outside-clear-all" data-action="outside-clear-all">' + icon('trash-2') + 'Clear all</button></div></div>' +
    '<section class="hc-controller" data-role="outside-group"><p class="hc-outside-note">Cyanview has these, but they aren’t cameras of this project: Hubble didn’t set them up, or they are copies of a camera on a controller that isn’t here. Move one into your cameras to manage it here, or clear it from its controller.</p>' +
    '<div class="hc-sheet"><div class="hc-scroll"><table class="hc-outside-grid" data-hubble-table aria-label="Not set up by Hubble"></table></div></div></section></div>');
  const outsideDraft = item => remiPanels.get(item.camera.device)?.drafts.get('remove:' + item.camera.elementKey);
  // Whether Clear has marked it: a camera to delete, a copy whose circle is off, or a copy with no known source to remove.
  function outsideCleared(item) {
    if (item.kind === 'camera') return !!item.camera.removeStaged;
    return item.source && cameras.includes(item.source) ? copyRemoval(item.camera) : !!outsideDraft(item);
  }
  const outsideBusy = item => item.rows.some(row => row.jobs || row.deleting);
  function clearOutside(item, on) {
    if (outsideBusy(item) || outsideCleared(item) === on) return;
    const camera = item.camera;
    if (item.kind === 'camera') stageRemoval([camera], on);
    // A copy of a camera here comes off by clearing its circle, which waits under Not sent.
    else if (item.source && cameras.includes(item.source)) reviewCameraDeletion(camera);
    else {
      const state = remiPanelState(camera.device), id = 'remove:' + camera.elementKey;
      if (on) state.drafts.set(id, { id, kind: 'remove', key: camera.elementKey, enable: false, ...(camera.remi ? { selector: camera.remi.selector, connection: camera.remi.connection } : {}), label: camera.name });
      else state.drafts.delete(id);
      renderCameras();
      remember();
    }
  }
  function moveOutside(items) {
    items = items.filter(item => !outsideBusy(item) && !outsideCleared(item) && !item.orphan);
    if (!items.length) return;
    for (const item of items) for (const row of item.rows) { delete row.foreign; delete row.removedHere; }
    routeTreeMemo = null;
    renderCameras();
    remember();
    // Two of the project's cameras may share a number when they are on different controllers, and nothing else on the
    // page says so (Numbers used twice is per controller), so the move says it (Dec 12, 2026).
    const mine = assignmentRows(), sharing = number => mine.filter(camera => String(camera.number) === String(number)).length;
    const shared = [...new Set(items.map(item => String(item.camera.number)).filter(number => number && sharing(number) > 1))];
    toast(items.length === 1 ? copyLabel(items[0].camera) + ' is now one of your cameras' + (shared.length ? ' · you now have ' + conflictCount(sharing(shared[0])) + ' cameras numbered ' + shared[0] : '')
      : items.length + ' cameras moved to your cameras' + (shared.length ? ' · ' + (shared.length === 1 ? 'number ' + shared[0] + ' is' : 'numbers ' + conflictNames(shared) + ' are') + ' now used more than once' : ''));
  }
  function outsideRow(item) {
    const camera = item.camera, copy = item.kind === 'copy', cleared = outsideCleared(item), busy = outsideBusy(item), id = esc(item.id), label = esc(copyLabel(camera));
    const from = camera.remi?.origin?.serial || camera.remi?.peer || '';
    // One deleted from Hubble only is still on its device, so it shows here again: it says why (Dec 12, 2026).
    const removed = !copy && camera.removedHere === true;
    const source = copy ? 'Copy on ' + controllerName(camera.device) + (item.source ? ' · of ' + copyLabel(item.source) : from ? ' · from ' + remiDeviceName(from) : '') : controllerName(camera.device) + (removed ? ' · removed from this project' : '');
    const address = camera.model === 'Alpha-USB' ? camera.usb : camera.ip;
    const enabled = camera.cameraEnabled === true ? 'On' : camera.cameraEnabled === false ? 'Off' : '';
    // A copy of a camera that isn't in the project has nothing to be moved in as: its camera is on a controller that isn't here.
    const moveTip = item.orphan ? 'Its camera isn’t in this project. Add ' + (from ? remiDeviceName(from) : 'the controller it comes from') + ' on Devices to manage it here.' : 'Move to my cameras. Nothing is sent.';
    const tools = '<button data-hubble-button="quiet" data-hubble-key="button:' + id + '" type="button" class="hc-button" data-outside-move="' + id + '" aria-label="Move ' + label + ' to my cameras" data-hubble-tip="' + esc(moveTip) + '"' + (busy || cleared || item.orphan ? ' disabled' : '') + '>Move</button>' +
      '<button data-hubble-button="quiet" data-hubble-key="button:' + id + '" type="button" class="' + (cleared ? 'hc-button' : 'hc-danger') + '" data-outside-clear="' + id + '" aria-label="' + (cleared ? 'Keep ' : 'Clear ') + label + '" data-hubble-tip="' + (cleared ? 'Keep it on ' + esc(controllerName(camera.device)) : 'Delete it from ' + esc(controllerName(camera.device)) + ' when you send it') + '"' + (busy ? ' disabled' : '') + '>' + (cleared ? 'Keep' : 'Clear') + '</button>';
    // Hubble's table draws the rows (data-hubble-table). A camera Clear has marked keeps its words, struck through, in
    // the words' own span: the cell's look is Hubble's.
    const words = text => '<span class="hc-outside-words">' + esc(text) + '</span>';
    return '<tr data-outside-row="' + id + '"' + (cleared ? ' class="hc-remove-staged"' : '') + '><td data-hubble-table-cell="number">' + words(camera.number) + '</td><td>' + words(camera.name) + '</td><td>' + tools + '</td>' +
      '<td>' + words(importedCamera(camera) ? remiModelName(camera) : camera.model) + '</td><td>' + words(address ?? '') + '</td><td data-hubble-table-cell="number">' + words(copy ? '' : camera.port ?? '') + '</td><td>' + words(copy ? '' : camera.login ?? '') + '</td>' +
      '<td>' + words(source) + '</td><td>' + status(camera.online) + '</td><td>' + words(enabled) + '</td></tr>';
  }
  const outsideColumns = [['#', 42, 'number'], ['Camera name', 160], ['', 132], ['Camera model', 120], ['Camera IP / interface', 150], ['Port', 60, 'number'], ['Username', 110], ['Source', 200], ['Control', 110], ['Camera Enabled', 120]];
  let paintedOutside = '';
  function paintOutside() {
    const host = root.querySelector('[data-role="outside"]');
    if (!host) return;
    const items = foreignItems().sort((a, b) => (Number(a.camera.number) || 0) - (Number(b.camera.number) || 0) || String(a.camera.name).localeCompare(String(b.camera.name)));
    host.hidden = !items.length || tab !== 'setup';
    const summary = items.length + (items.length === 1 ? ' camera' : ' cameras');
    host.querySelector('[data-role="outside-summary"]').textContent = summary;
    host.querySelector('[data-action="outside-move-all"]').disabled = !items.some(item => !outsideBusy(item) && !outsideCleared(item) && !item.orphan);
    const clearAll = host.querySelector('[data-action="outside-clear-all"]');
    clearAll.disabled = !items.some(item => !outsideBusy(item) && !outsideCleared(item));
    const markup = '<colgroup>' + outsideColumns.map(([, width]) => '<col style="width:' + width + 'px">').join('') + '</colgroup><thead><tr>' + outsideColumns.map(([label, , kind]) => '<th scope="col"' + (kind ? ' data-hubble-table-cell="' + kind + '"' : '') + '>' + esc(label) + '</th>').join('') + '</tr></thead><tbody>' + items.map(outsideRow).join('') + '</tbody>';
    // Painting it again only when it changed keeps a pressed button under the pointer.
    if (markup === paintedOutside) return;
    paintedOutside = markup;
    host.querySelector('table').innerHTML = markup;
    icons();
  }
  const renderBeforeRig = renderCameras;
  renderCameras = function() { renderBeforeRig(); paintOutside(); };
  // A send that ends can take a row away or free its buttons.
  const paintPendingBeforeRig = paintPendingSends;
  paintPendingSends = function() { paintPendingBeforeRig(); paintOutside(); };
  const setTabBeforeRig = setTab;
  setTab = function(...args) { setTabBeforeRig(...args); paintOutside(); };
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-outside-move], [data-outside-clear], [data-action="outside-move-all"], [data-action="outside-clear-all"]');
    if (!button || button.disabled) return;
    const items = foreignItems(), item = id => items.find(entry => entry.id === id);
    if (button.dataset.outsideMove && item(button.dataset.outsideMove)) moveOutside([item(button.dataset.outsideMove)]);
    else if (button.dataset.outsideClear && item(button.dataset.outsideClear)) { const entry = item(button.dataset.outsideClear); clearOutside(entry, !outsideCleared(entry)); }
    else if (button.dataset.action === 'outside-move-all') moveOutside(items);
    else if (button.dataset.action === 'outside-clear-all') for (const entry of items) clearOutside(entry, true);
  });

  // The Devices tab as one sheet: a row per controller with its addresses as columns. LAN and WAN
  // settings fold away behind their own groups. A device is added by typing its IP in the last row,
  // and found devices list under the managed ones, each with its own Add. It replaced a card per
  // device, and its edits still go through the same LAN rows and sends those cards used.
  // The remove button sits beside the name, where it is on the camera sheets.
  const deviceSheet = { lanOpen: false, wanOpen: false, sort: null };
  let selectedDeviceId = '', deviceAddNote = '', deviceAddBusy = false;
  // Text committed while its device was mid-send waits here, and goes in when the send finishes.
  const heldDeviceEdits = new Map();
  // Every LAN address a device has gets a column (Nov 23, 2026: a third address, and one a failed change left
  // behind, were on the device and nowhere on the sheet). There is always one empty column more than the device
  // with the most, to type another address into.
  const lanColumnLimit = 8;
  const lanField = index => 'lan' + (index + 1);
  const lanIndex = field => /^lan[1-9]\d*$/.test(field) ? Number(field.slice(3)) - 1 : -1;
  const lanLabel = index => index ? 'LAN IP ' + (index + 1) : 'LAN IP';
  function lanColumnCount() {
    const most = devices.reduce((count, d) => Math.max(count, deviceNetwork(d).lan.length), 0);
    return Math.min(lanColumnLimit, Math.max(2, most + 1));
  }
  const deviceGroups = {
    // Folded away, a device with more addresses than the one shown says how many in More, a button of Hubble's that opens
    // the rest. The column is there only while some device has more than one.
    lan: { label: 'LAN IP settings', get open() { return Array.from({ length: lanColumnCount() }, (_, index) => [lanField(index), lanLabel(index), 158]); },
      get closed() { return devices.some(d => deviceNetwork(d).lan.length > 1) ? [['lan1', 'LAN IP', 200], ['lanMore', 'More', 84]] : [['lan1', 'LAN IP', 200]]; } },
    wan: { label: 'WAN settings', open: [['wanMode', 'Mode', 96], ['wanIp', 'WAN IP', 158], ['gateway', 'Gateway', 130], ['dns1', 'DNS 1', 122], ['dns2', 'DNS 2', 122]], closed: [['wan', 'WAN', 150]] },
  };
  const deviceSortable = { has: field => ['row', 'name', 'type', 'serial', 'status', 'base', 'wan', 'wanIp', 'connected', 'cameras'].includes(field) || lanIndex(field) >= 0 };

  function deviceNetwork(d) {
    const rows = lans.filter(row => row.device === d.id), wans = rows.filter(row => row.type === 'WAN' && !row.readOnly);
    // Every address the device has that isn't its own base address or its WAN, in the order it lists them. A blank
    // entry is among them. The WAN is the one the device itself keeps, which it marks as not deletable.
    // A blank entry comes after the addresses, so the first column is always an address when the device has one.
    const listed = rows.filter(row => row.type !== 'WAN' && !row.readOnly);
    return { lan: [...listed.filter(row => !row.blank), ...listed.filter(row => row.blank)], wan: wans.find(row => row.noDelete) ?? wans[0] };
  }
  // An address taken off the device: it waits under Not sent like any other address change.
  const lanRemoving = row => row?.operation === 'Delete';
  function stageLanRemoval(row) {
    if (!row || row.jobs || lanRemoving(row)) return;
    Object.assign(row, { planned: '', operation: 'Delete', pending: true, result: 'Pending', revision: (row.revision || 0) + 1 });
    row.dirty.add('planned');
  }
  const plainAddress = value => String(value ?? '').split('/')[0];
  // A controller's own web page, opened in Safari from its address. A module page can't open a window
  // itself, so it asks the module to. An address that isn't one yet stays plain text.
  const openableAddress = value => { const address = plainAddress(value).trim(); return moduleBridge?.openDevicePage && ipv4(address) ? address : ''; };
  // An address that is only shown is the link.
  function pageLink(value, name) {
    const address = openableAddress(value);
    if (!address) return '<span class="hc-mono hc-muted">' + esc(value || '') + '</span>';
    return '<button type="button" class="hc-ip-link" data-hubble-link data-hubble-key="open-page:' + esc(address) + '" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '">' + esc(address) + '</button>';
  }
  // An address that can be typed over keeps its box. A small button beside it opens the address the device has now.
  // The button never takes the keyboard: Tab still goes from one box to the next, and a box being typed in keeps its caret.
  function pageOpener(row, name) {
    const address = openableAddress(row?.current);
    return address ? '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="open-device-page:' + esc(address) + '" type="button" class="hc-ip-open" tabindex="-1" data-action="open-device-page" data-address="' + esc(address) + '" aria-label="' + esc('Open ' + name + ' at ' + address + ' in Safari') + '" data-hubble-tip="' + esc('Open ' + address + ' in Safari') + '">' + icon('external-link') + '</button>' : '';
  }
  // A press on it keeps the keyboard where it was.
  root.addEventListener('mousedown', event => { if (event.target.closest?.('.hc-ip-open')) event.preventDefault(); });
  const pagesOpening = new Set();
  async function openDevicePage(address) {
    // A second click while Safari is still coming up would open the page twice.
    if (!openableAddress(address) || pagesOpening.has(address)) return;
    pagesOpening.add(address);
    try { await moduleBridge.openDevicePage(address); }
    catch (error) { toast(error.message || 'Could not open ' + address); }
    finally { pagesOpening.delete(address); }
  }
  function deviceConnectedOn(d) {
    const address = d.address || d.base;
    if (d.online === false || d.online == null) return '—';
    if (address === d.base) return 'Base';
    const index = deviceNetwork(d).lan.findIndex(row => plainAddress(row.current) === address);
    return index < 0 ? address : index ? 'LAN IP ' + (index + 1) : 'LAN IP';
  }
  function deviceSyncText(d) {
    const rows = lans.filter(row => row.device === d.id);
    if (rows.some(row => row.jobs > 0)) return 'Sending';
    const failed = rows.find(row => row.pending && !['Pending', 'In sync', 'Verified', 'Sending', 'Verifying'].includes(row.result));
    if (failed) return failed.result;
    // A change the device does not have yet is Not sent, and Pending while the device itself is the reason, as Hubble's tag
    // in its cells says (owner decision 61). These are the words shown: deviceSyncMarkup draws both itself and never passes
    // them to resultMark, where the result Pending reads Not sent.
    return rows.some(row => row.pending) ? (d.online === false ? 'Pending' : 'Not sent') : d.online ? 'In sync' : '—';
  }
  // A clear under way says how it is going here instead (ui-box-clear.js).
  function deviceSyncMarkup(d) {
    const text = deviceSyncText(d);
    if (text === 'Not sent') return '<span data-hubble-tag data-tone="attention">Not sent</span>';
    if (text === 'Pending') return '<span data-hubble-tag data-tone="attention" data-hubble-tip="' + esc('Not sent. Waiting for ' + d.name) + '">Pending</span>';
    return resultMark(text);
  }
  const deviceCameraCount = d => cameras.filter(camera => camera.device === d.id).length;
  // What is on the device itself. A camera of the project that only waits to be sent to it is not: Clear has nothing
  // of it to delete, and no longer takes it out of the project.
  const deviceCamerasOnIt = d => cameras.filter(camera => camera.device === d.id && (camera.elementKey || camera.createState)).length;
  function deviceSortValue(d, field) {
    const net = deviceNetwork(d);
    return String({
      row: String(deviceNumber(d.number) ?? '').padStart(3, '0'), name: d.name, type: d.kind, serial: d.serial, status: d.online ? '1 Online' : d.online === false ? '2 Offline' : '3', base: d.base,
      ...(lanIndex(field) >= 0 ? { [field]: plainAddress(net.lan[lanIndex(field)]?.planned) } : {}), wan: net.wan ? (net.wan.dhcp ? 'DHCP' : plainAddress(net.wan.planned)) : '',
      wanIp: net.wan && !net.wan.dhcp ? plainAddress(net.wan.planned) : '', connected: deviceConnectedOn(d), cameras: String(deviceCameraCount(d)),
    }[field] ?? '');
  }
  // Sorting reorders the devices themselves, so every other list of them follows. RCPs, RIOs and Gateways
  // keep their own sections, so a sort orders each section on its own.
  function sortDevices(field) {
    const previous = deviceSheet.sort, direction = previous?.field === field && previous.direction === 'asc' ? 'desc' : 'asc', sign = direction === 'desc' ? -1 : 1;
    deviceSheet.sort = { field, direction };
    setOrder(orderedDevices().map((d, index) => ({ d, index, value: deviceSortValue(d, field) })).sort((a, b) => {
      const kinds = kindRank(kindOf(a.d)) - kindRank(kindOf(b.d)) || kindOf(a.d).localeCompare(kindOf(b.d));
      if (kinds) return kinds;
      if (!a.value || !b.value) return a.value ? -1 : b.value ? 1 : a.index - b.index;
      return sign * a.value.localeCompare(b.value, undefined, { numeric: true, sensitivity: 'base' }) || a.index - b.index;
    }).map(entry => entry.d.id));
  }

  function deviceSheetColumns() {
    // As lanes, the folded WAN column is wide enough for its header's name beside the count of what it hides. Where
    // Hubble draws the Not sent tag, an address column has room for the address beside it.
    const widthOf = (id, width) => id === 'wan' ? 176 : lanIndex(id) >= 0 || id === 'wanIp' ? Math.max(width, 200) : width;
    const group = name => (deviceGroups[name][deviceSheet[name + 'Open'] ? 'open' : 'closed']).map(([id, label, width]) => ({ id, label, width: widthOf(id, width), group: name }));
    const plain = list => list.map(([id, label, width]) => ({ id, label, width }));
    return [...plain([['row', '#', 44], ['name', 'Name', 170], ['remove', '', 40], ['type', 'Type', 82], ['serial', 'Serial', 172], ['status', 'Status', 104], ['base', 'Base IP', 130]]),
      ...group('lan'), ...group('wan'), ...plain([['connected', 'Connected on', 116], ['cameras', 'Cameras', 128], ['clearCameras', '', 104], ['sync', 'Sync', 96]])];
  }
  // As lanes (ui-device-grid.js) the sheet is one table of joined groups: the columns that name a device, its LAN
  // addresses, its WAN, and what it reports. Each group has a header and a footer that Hubble draws.
  const deviceLaneOf = column => column.group ?? (['connected', 'cameras', 'clearCameras', 'sync'].includes(column.id) ? 'state' : 'device');
  // On Hubble's sheet the columns that name a device (#, Name and its remove button) stay put when the sheet scrolls
  // sideways, as the Button Matrix's first lane does. Each is frozen at the width of those before it; Name's remove
  // button is the last, which casts the shadow.
  const deviceFrozenColumns = ['row', 'name', 'remove'];
  function deviceFrozen(column) {
    const at = deviceFrozenColumns.indexOf(column.id);
    if (at < 0) return '';
    const columns = deviceSheetColumns(), left = deviceFrozenColumns.slice(0, at).reduce((sum, id) => sum + (columns.find(item => item.id === id)?.width ?? 0), 0);
    return ' data-hubble-frozen' + (at === deviceFrozenColumns.length - 1 ? '="edge"' : '') + ' style="--hubble-frozen-left:' + left + 'px"';
  }
  // A column's name for the operator, where its heading has no words of its own.
  const deviceColumnName = column => column.label || (column.id === 'clearCameras' ? 'Clear cameras' : 'Remove');
  function deviceLanes(columns) {
    const lanes = [];
    for (const column of columns) { const id = deviceLaneOf(column); if (lanes.at(-1)?.id !== id) lanes.push({ id, columns: [] }); lanes.at(-1).columns.push(column); }
    return lanes;
  }
  /** An empty place in the markup that a lane's header, footer or heading is moved into once the sheet is drawn. */
  const deviceLaneSlot = key => '<div data-device-lane-slot="' + esc(key) + '"></div>';
  function deviceSheetHeader(columns) {
    const sortHead = column => {
      if (!deviceSortable.has(column.id)) return esc(column.label);
      const active = deviceSheet.sort?.field === column.id;
      return '<button type="button" class="hc-sort-heading" data-hubble-sort="' + (active ? deviceSheet.sort.direction === 'asc' ? 'ascending' : 'descending' : 'none') + '" data-hubble-key="sort-devices:' + column.id + '" data-device-sort="' + column.id + '">' + esc(column.label) + '</button>';
    };
    // As lanes, each group's header is Hubble's, in a cell Hubble draws as the Button Matrix's lane header
    // (data-hubble-lane-header), and every column's name sits in the row under it. Both rows stay at the top of the
    // sheet's scroller as the rows go under them (data-hubble-pinned); the names sit a lane header under it.
    return '<colgroup>' + columns.map(column => '<col style="width:' + column.width + 'px">').join('') + '</colgroup><thead><tr class="cv-lane-heads">' +
      deviceLanes(columns).map(lane => '<th scope="colgroup" class="cv-lane-head" data-hubble-lane-header data-hubble-pinned data-device-group-header="' + lane.id + '" colspan="' + lane.columns.length + '">' + deviceLaneSlot('header:' + lane.id) + '</th>').join('') +
      '</tr><tr class="cv-lane-names">' + columns.map(column => {
        const frozen = deviceFrozen(column), pinned = '--hubble-sheet-pinned-top:var(--hubble-lane-header-height)';
        const style = frozen ? frozen.replace(' style="', ' style="' + pinned + ';') : ' style="' + pinned + '"';
        return '<th scope="col" data-device-header="' + column.id + '" data-hubble-column-heading data-hubble-column="' + esc(column.id) + '" data-hubble-pinned' + style + '>' + (column.label ? sortHead(column) : '<span class="hc-visually-hidden">' + esc(deviceColumnName(column)) + '</span>') + '</th>';
      }).join('') + '</tr></thead>';
  }
  function deviceCell(d, column) {
    const net = deviceNetwork(d), id = esc(d.id);
    const held = field => heldDeviceEdits.get(d.id + ':' + field);
    const tip = words => ' data-hubble-tip="' + esc(words) + '"';
    // Every cell but the remove button's is a cell of Hubble's sheet (ui-device-grid.js): it holds its value as text, or an
    // empty slot Hubble draws a control in, and Hubble draws its editor, its states (Not sent, Pending, refused, read-only,
    // the status dot) and its controls. What a cell holds is what getCell says (deviceCellModel).
    const gridCell = column.id === 'remove' ? '' : ' data-hubble-row="' + id + '" data-hubble-column="' + esc(column.id) + '"';
    const cell = (content, changed = false, extra = '') => '<td data-device-column="' + column.id + '"' + gridCell + deviceFrozen(column) + (changed || held(column.id) !== undefined ? ' class="hc-changed"' : '') + extra + '>' + content + '</td>';
    const control = (changed = false, extra = '') => cell('<span data-hubble-cell-control></span>', changed, extra);
    // An address on its way off the device stays readable in its cell, struck through, until it is sent. Typing it again keeps it.
    const removingText = (words, tipWords) => cell('<span class="hc-device-removing">' + esc(words) + '</span>', true, tip(tipWords));
    // A value the page refused stays in its cell as it was typed, until it is mended (ui-device-grid.js).
    const refused = deviceRefused.get(d.id + ':' + column.id);
    if (refused) return cell(sheetText(refused.text));
    // One LAN address. A blank entry can't hold an address: its cell is Hubble's button that removes it.
    const lanCell = index => {
      const row = net.lan[index];
      if (row?.blank) return lanRemoving(row) ? removingText('Blank entry', 'This blank entry is removed from ' + d.name + ' when you press Send') : control(!!row.pending, tip('A blank address entry on ' + d.name + ' with nothing set. Remove it.'));
      if (lanRemoving(row)) return removingText(plainAddress(row.current), plainAddress(row.current) + ' is removed from ' + d.name + ' when you press Send. Type it again to keep it.');
      return cell(sheetText(held(column.id) ?? row?.planned) + pageOpener(row, d.name), !!row?.pending);
    };
    switch (column.id) {
      // The device's own number among its kind, which its default name and LAN IP are made from. Typing one renumbers it.
      case 'row': return cell(sheetText(held('row') ?? deviceNumber(d.number) ?? ''), false, tip('Type a number to renumber this ' + (kindSingular[kindOf(d)] ?? 'device')));
      // The project's Master RCP says so on its row. The mark is not part of the name and never takes a click.
      case 'name': return cell('<span class="hc-device-name">' + sheetText(d.name) + '</span>' + (isMasterController(d.id) ? '<span class="hc-master-mark" data-hubble-tag data-master-mark>Master</span>' : ''));
      case 'type': return cell(sheetText(d.kind));
      case 'serial': return cell(sheetText(d.serial));
      case 'status': return cell(deviceStatusMarkup(d), false, ' data-device-status="' + id + '"');
      case 'base': return cell(pageLink(d.base, d.name));
      // Folded away, the WAN shows what it will be once sent.
      case 'wan': return cell(net.wan ? (net.wan.dhcp ? esc('DHCP') : !net.wan.planned ? esc('Static') : plainAddress(net.wan.planned).startsWith('10.192.') ? '<span class="hc-setup-inside" data-hubble-tip="This WAN is inside 10.192, the factory network the base addresses use">' + esc(net.wan.planned) + '</span>' : esc(net.wan.planned)) : sheetText(''), !!net.wan?.pending);
      // Hubble's list: DHCP or Static.
      case 'wanMode': return cell(net.wan ? sheetText(held('wanMode') ?? (net.wan.dhcp ? 'DHCP' : 'Static')) : sheetText(''), !!net.wan?.dirty.has('dhcp'));
      case 'wanIp': return cell(net.wan ? sheetText(net.wan.dhcp ? '' : held('wanIp') ?? net.wan.planned) + pageOpener(net.wan, d.name) : sheetText(''), !!net.wan && !net.wan.dhcp && net.wan.dirty.has('planned'));
      case 'gateway': case 'dns1': case 'dns2': return cell(net.wan ? sheetText(held(column.id) ?? net.wan[column.id]) : sheetText(''), !!net.wan?.dirty.has(column.id));
      // Folded away, the one LAN column's neighbour counts the device's other addresses, and opens them.
      case 'lanMore': return net.lan.length > 1 ? control(net.lan.slice(1).some(row => row.pending), tip(deviceMoreList(d))) : cell('');
      case 'connected': return cell(deviceConnectedMarkup(d), false, ' data-device-connected="' + id + '"');
      // The cameras a device carries, read-only: a camera is given its device in its own row (ui-prep-assign.js).
      case 'cameras': return cell(sheetText(deviceCamerasText(d)), false, ' data-device-cameras="' + id + '"' + tip(camerasCellReason));
      // Clearing a controller's cameras starts from its own row, after a confirmation.
      case 'clearCameras': return deviceCamerasOnIt(d) ? control(false, tip('Clears cameras on ' + d.name + ', after you choose which')) : cell('');
      case 'sync': return cell(deviceSyncMarkup(d), false, ' data-device-sync="' + id + '"');
      default:
        if (lanIndex(column.id) >= 0) return lanCell(lanIndex(column.id));
        return cell('<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-device:' + id + '" type="button" class="hc-row-remove-button" data-action="remove-device" data-id="' + id + '" aria-label="Remove ' + esc(d.name) + ' from this list" data-hubble-tip="Remove ' + esc(d.name) + ' from this list. Nothing is deleted on the device."' + (deviceBusy(d.id) ? ' disabled' : '') + '>' + icon('trash-2') + '</button>');
    }
  }
  /** What More lists: every LAN address of a device after the first, and what happens to each. */
  function deviceMoreList(d) {
    return deviceNetwork(d).lan.slice(1).map(row => lanRemoving(row) ? (row.current || 'Blank entry') + ' (to be removed)' : (row.planned || row.current || 'Blank entry') + (row.pending ? ' (not sent)' : '')).join(', ');
  }
  // The Status cell: the page's dot and word, or the word alone where Hubble draws the dot before it.
  const deviceStatusMarkup = d => esc(connectionText(d.online));
  const deviceConnectedMarkup = d => esc(deviceConnectedOn(d));
  // Discover lists every Cyanview box it can reach, another production's too. One said to be Not ours is left out of
  // what was found, for this project, until its address is typed in the New device row (Dec 12, 2026). Add all only
  // adds: it never clears a box or takes its cameras.
  const foundDevices = () => results.filter(candidate => !devices.some(d => d.serial === candidate.serial) && !notOursControllers.has(candidate.serial));
  // What a redraw leaves in place: the New device box, or the cell around a list or button that is in use. A cell's
  // own value is typed in Hubble's editor, which lies over the sheet and is never redrawn (ui-device-grid.js).
  function deviceSheetFocus() {
    const element = document.activeElement;
    if (!element?.closest?.('[data-role="device-sheet"]') || !element.hasAttribute('data-device-add')) return null;
    return { value: element.value, start: element.selectionStart, end: element.selectionEnd };
  }
  function deviceSheetKept(host) {
    const active = document.activeElement;
    if (!active || !host.contains(active)) return null;
    // The New device box is put away while a lookup runs, as it always has been.
    if (active.hasAttribute('data-device-add')) return { kept: active, find: next => next.querySelector('[data-device-add]:not([disabled])') };
    // A list open on the New device row or beside Add on a found device stays open through a redraw too.
    const held = active.closest('td[data-device-keep]');
    if (!held) return null;
    const found = held.closest('tr[data-device-found]')?.dataset.deviceFound;
    return { kept: held, find: next => next.querySelector(found ? 'tr[data-device-found="' + CSS.escape(found) + '"] td[data-device-keep]' : 'tr.hc-device-add td[data-device-keep]') };
  }
  // While `deviceSheetIfChanged` is set, the sheet is drawn only if what it would draw differs from what was last
  // drawn: a report from the controllers asks for the sheet with nothing changed about three times a second.
  // `deviceSheetSkipped` tells the parts joined in after this one that nothing was drawn, so they don't have Hubble
  // read the sheet again. What is painted in place since the last draw (status, counts) is kept right by
  // paintDeviceSheet, which every report runs. `var`, because those parts come later.
  var deviceSheetIfChanged = false, deviceSheetSkipped = false;
  let deviceSheetDrawn = null;
  function renderDeviceSheet() {
    deviceSheetSkipped = false;
    const host = $('device-sheet');
    if (!host) return;
    const scroller = host.querySelector('[data-hubble-sheet-scroll]'), left = scroller?.scrollLeft || 0, top = scroller?.scrollTop || 0;
    const focus = deviceSheetFocus(), columns = deviceSheetColumns(), list = orderedDevices(), found = foundDevices();
    if (selectedDeviceId && !device(selectedDeviceId)) selectedDeviceId = '';
    // A section for each kind, each with its own numbers. The order within it is the list's own.
    // Devices that aren't here yet are rows of their kind too, in number order with the rest while the sheet is in number order.
    const blanks = blankDeviceList(), byNumber = deviceSheet.sort?.field === 'row', down = deviceSheet.sort?.direction === 'desc';
    const kinds = [...new Set([...list.map(kindOf), ...blanks.map(blank => blank.kind)])].sort((a, b) => kindRank(a) - kindRank(b) || a.localeCompare(b));
    const rows = kinds.map(kind => {
      const real = list.filter(d => kindOf(d) === kind).map(d => ({ d, number: deviceNumber(d.number) ?? highestNumber + 1 }));
      const waiting = blanks.filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number).map(blank => ({ blank, number: blank.number }));
      const members = byNumber ? [...real, ...waiting].sort((a, b) => (down ? b.number - a.number : a.number - b.number)) : [...real, ...waiting];
      // As lanes, the line over each kind's rows is a heading Hubble draws, with the way to Defaults after it.
      return '<tr class="hc-device-section" data-device-section="' + esc(kind) + '" data-device-section-count="' + members.length + '"><td colspan="' + columns.length + '" data-hubble-lane-heading><div class="cv-lane-heading-line">' + deviceLaneSlot('heading:' + kind) + '<button type="button" class="hc-ip-link hc-device-section-link" data-hubble-button="quiet" data-action="open-defaults">Defaults</button></div></td></tr>' +
        members.map(({ d, blank }) => blank ? blankDeviceRow(blank, columns) : '<tr data-device-row="' + esc(d.id) + '"' + (d.id === selectedDeviceId ? ' class="hc-device-selected"' : '') + '>' + columns.map(column => deviceCell(d, column)).join('') + '</tr>').join('');
    }).join('');
    const span = columns.length - 7;
    // Saved devices a search is checking come first, in the order they were saved.
    // A saved device shows here only once it answers, to be added. Until then it stays in Saved devices, which
    // says how its check went (Nov 21, 2026).
    const saved = savedSearchRows().filter(row => row.candidate), savedSerials = new Set(saved.map(row => savedKey(row.item.serial)));
    const foundRows = saved.map(row => savedSearchRowMarkup(row, span)).join('') + found.filter(candidate => !savedSerials.has(savedKey(candidate.serial))).map(candidate => '<tr class="hc-device-found" data-device-found="' + esc(candidate.id) + '"><td' + deviceFrozen({ id: 'row' }) + '><span class="hc-muted">+</span></td><td' + deviceFrozen({ id: 'name' }) + '>' + esc(candidate.name || candidate.serial) + '</td><td' + deviceFrozen({ id: 'remove' }) + '></td><td><span class="hc-muted">' + esc(candidate.kind || '') + '</span></td><td><span class="hc-mono hc-muted">' + esc(candidate.serial) + '</span></td><td><span data-hubble-tag data-tone="healthy">Found</span></td><td>' + pageLink(candidate.base || candidate.address, candidate.name || candidate.serial) + '</td><td colspan="' + span + '" data-device-keep="found"><button type="button" class="hc-primary hc-add-found" data-hubble-button="other" data-action="add-found-device" data-id="' + esc(candidate.id) + '" aria-label="Add ' + esc(candidate.name || candidate.serial) + '"' + (deviceAddBusy ? ' disabled' : '') + '>' + icon('plus') + 'Add</button>' + addAndClearButton(candidate) +
      // Not ours stands before Use as…, whose list takes the rest of the cell.
      '<button type="button" class="hc-button hc-not-ours" data-hubble-button="quiet" data-action="hide-found-device" data-id="' + esc(candidate.id) + '" aria-label="' + esc((candidate.name || candidate.serial) + ' is not ours') + '" data-hubble-tip="Not one of this project’s. It is left out of what Discover finds here; type its IP in New device to add it after all."' + (deviceAddBusy ? ' disabled' : '') + '>Not ours</button>' + blankUseAs(candidate) + '</td></tr>').join('');
    // The New device row: what it says, Not here yet (Hubble's select) and the address to add (Hubble's field). Its first
    // cells stay with the frozen columns.
    const addRow = '<tr class="hc-device-add"><td' + deviceFrozen({ id: 'row' }) + '><span class="hc-muted">+</span></td><td colspan="3" data-device-keep="add" data-hubble-frozen="edge" style="--hubble-frozen-left:' + deviceFrozen({ id: 'name' }).match(/left:(\d+)px/)[1] + 'px"><span class="hc-muted">New device</span>' + blankAddControl() + '</td><td colspan="2"></td>' +
      '<td><input data-hubble-field data-hubble-key="device-add" data-device-add placeholder="Type an IP" aria-label="IP address of a device to add" spellcheck="false" autocomplete="off"' + (deviceAddBusy ? ' disabled' : '') + '></td><td colspan="' + span + '"><span class="hc-muted" data-role="device-add-note">' + esc(deviceAddNote || 'Type or paste an IP and press Enter. Hubble finds the device and fills in the row. ' + 'Plan a device adds one to set up ahead.') + '</span></td></tr>';
    // As lanes, what was found on the network has a heading of its own, and a strip under the table counts what it holds.
    const foundHead = foundRows ? '<tr class="hc-device-section" data-device-section="found"><td colspan="' + columns.length + '" data-hubble-lane-heading><div class="cv-lane-heading-line">' + deviceLaneSlot('heading:found') + '</div></td></tr>' : '';
    const foot = '<tfoot><tr class="cv-lane-foots">' + deviceLanes(columns).map(lane => '<td class="cv-lane-foot" colspan="' + lane.columns.length + '">' + deviceLaneSlot('footer:' + lane.id) + '</td>').join('') + '</tr></tfoot>';
    // The sheet, its scroller and its table are made once and stay, so Hubble's sheet controls and viewport (pinch and
    // ⌘-scroll zoom) stay mounted on them and where the sheet is scrolled is kept. Only the table's rows are drawn again.
    // The scroller is the sheet's one scroller (cv-sheet-fill, guide-layout.css): it scrolls both ways, so the pinned
    // headings stay at its top.
    let table = host.querySelector(':scope > .hc-sheet > [data-hubble-sheet-scroll] > table[data-device-sheet]');
    if (!table) {
      host.innerHTML = '<div class="hc-sheet cv-sheet-fill"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid" data-hubble-sheet data-device-sheet aria-label="Devices"></table></div></div>';
      table = host.querySelector('table[data-device-sheet]');
    }
    const width = columns.reduce((total, column) => total + column.width, 0) + 'px';
    if (table.style.width !== width) table.style.width = width;
    const markup = deviceSheetHeader(columns) + '<tbody>' + rows + foundHead + foundRows + addRow + '</tbody>' + foot;
    if (deviceSheetIfChanged && markup === deviceSheetDrawn && table.tBodies.length) { deviceSheetSkipped = true; return; }
    deviceSheetDrawn = markup;
    const keeping = deviceSheetKept(host), twin = redrawAround(table, markup, keeping?.kept, keeping?.find ?? (() => null));
    // Where the sheet is scrolled stays where it was.
    const scroll = host.querySelector('[data-hubble-sheet-scroll]');
    if (scroll && scroll.scrollLeft !== left) scroll.scrollLeft = left;
    if (scroll && scroll.scrollTop !== top) scroll.scrollTop = top;
    icons();
    if (twin && keeping.kept.tagName === 'TD') {
      // A list or button in this cell has the keyboard. The cell stays and shows what the device has.
      const kept = keeping.kept;
      copyAttributes(kept, twin, ['data-painted']);
      const select = kept.querySelector('select'), other = twin.querySelector('select');
      if (select && other && select.value !== other.value) select.value = other.value;
      for (const button of kept.querySelectorAll('button[data-action]')) {
        const match = twin.querySelector('button[data-action="' + button.dataset.action + '"]');
        if (match && button.disabled !== match.disabled) button.disabled = match.disabled;
      }
    } else if (!twin && focus) {
      // The sheet changed shape under the New device box: it keeps what was typed and its caret.
      const element = host.querySelector('[data-device-add]');
      if (element && !element.disabled) {
        element.value = focus.value;
        element.focus({ preventScroll: true });
        try { element.setSelectionRange(focus.start, focus.end); } catch { /* Nothing to place. */ }
      }
    }
    paintDeviceSheet();
  }
  // Status and counts change without anyone editing, so they are painted in place and typing isn't interrupted.
  // `deviceSheetPainted` says whether the last paint wrote a cell: Hubble's sheet is told only then, or when what it
  // draws from the devices changed (ui-device-grid.js). `var`, because that part is joined in after this one.
  var deviceSheetPainted = false;
  function paintDeviceSheet() {
    deviceSheetPainted = false;
    const host = $('device-sheet');
    if (!host) return;
    // Compared with what was last painted, not with the cell, because icons are drawn in after the
    // markup lands. Redrawing a cell under a click would swallow the click.
    const set = (attribute, id, markup) => { const cell = host.querySelector('[' + attribute + '="' + CSS.escape(id) + '"]'); if (cell && (cell.dataset.painted ?? cell.innerHTML) !== markup) { cell.innerHTML = markup; cell.dataset.painted = markup; deviceSheetPainted = true; } };
    for (const d of devices) {
      set('data-device-status', d.id, deviceStatusMarkup(d));
      set('data-device-connected', d.id, deviceConnectedMarkup(d));
      set('data-device-sync', d.id, deviceSyncMarkup(d));
    }
    for (const row of host.querySelectorAll('tr[data-device-row]')) row.classList.toggle('hc-device-selected', row.dataset.deviceRow === selectedDeviceId);
    icons();
    const found = foundDevices().length;
    setText($('found-summary'), found ? found + ' found' : '');
    const addAll = action('add-all-found');
    if (addAll.hidden !== !found) addAll.hidden = !found;
    if (addAll.disabled !== deviceAddBusy) addAll.disabled = deviceAddBusy;
    setText(addAll.querySelector('[data-add-all-label]'), 'Add all ' + found);
    // Devices that aren't here yet are counted, and said to be that.
    const waitingDevices = blankDeviceList().length, allDevices = devices.length + waitingDevices;
    if (waitingDevices) setTabCount(root.querySelector('#hc-tab-devices'), allDevices);
    releaseHeldDeviceEdits();
  }
  function releaseHeldDeviceEdits() {
    for (const [key, value] of heldDeviceEdits) {
      const id = key.slice(0, key.lastIndexOf(':'));
      if (device(id) && deviceBusy(id)) continue;
      heldDeviceEdits.delete(key);
      setTimeout(() => runDeviceCommit(key, value), 0);
    }
  }
  // Every found device that isn't in the list yet is added in one go.
  async function addAllFound() {
    const found = foundDevices();
    if (!found.length || deviceAddBusy) return;
    selectedResults.clear();
    for (const candidate of found) selectedResults.add(candidate.id);
    deviceAddBusy = true;
    renderDeviceSheet();
    try {
      if (moduleBridge && !moduleBridge.preview) await addLiveResults();
      else addResults();
    } catch (error) { toast(error.message); }
    finally { deviceAddBusy = false; renderResults(); renderLans(); }
  }

  const maskOf = (value, fallback) => String(value ?? '').split('/')[1] || fallback;
  const cidr = value => { const parts = String(value).split('/'); return parts.length === 2 && ipv4(parts[0]) && /^\d{1,2}$/.test(parts[1]) && Number(parts[1]) <= 32; };
  function commitDeviceCell(id, field, raw) {
    const d = device(id);
    if (!d) return;
    // A value the page won't take stays in its cell as typed, with the reason (ui-device-grid.js).
    const value = String(raw).trim(), refuse = message => refuseDeviceCell(id, field, raw, message);
    // The value a device refused, entered again unchanged (Enter, Enter on it), is asked for again: it waits under Not
    // sent once more, and goes at once in Auto send.
    const askAgain = row => { if (!row?.pending || !row.result || deviceSendingResults.includes(row.result) || row.result === 'Error') return false; row.result = 'Pending'; row.revision = (row.revision || 0) + 1; renderLans(); remember(); return true; };
    // A number in # is taken by ui-defaults.js, which renumbers the device.
    if (field === 'name') {
      if (!value || value.length > 160) { refuse('Enter a device name'); return; }
      if (value !== d.name) { const other = sameNamedDevice(value, d); d.name = value; syncFilter(); renderLans(); renderCameras(); remember(); if (other) toast(sameNameNote(value, other)); }
      else renderLans();
      return;
    }
    // An address typed while this device is mid-send is kept, and goes in when the send finishes.
    if (deviceBusy(id)) { heldDeviceEdits.set(id + ':' + field, String(raw)); renderLans(); return; }
    const net = deviceNetwork(d), mask = maskOf(net.lan.find(row => row.current)?.current, '16');
    if (lanIndex(field) >= 0) {
      // A column past the device's last address adds one more.
      const row = net.lan[Math.min(lanIndex(field), net.lan.length)];
      if (row?.blank) { renderLans(); return; }
      if (!value) {
        // Emptying an address the device has takes it off the device, once sent. One that was only typed here just goes.
        if (row && !row.elementKey) cancelLanDrafts(id, row.id);
        else if (row && !lanRemoving(row)) { stageLanRemoval(row); renderLans(); remember(); }
        else renderLans();
        return;
      }
      const planned = value.includes('/') ? value : value + '/' + maskOf(row?.current, mask);
      if (!cidr(planned)) { refuse('Enter an address such as 10.20.101.212/16'); return; }
      if (lans.some(other => other !== row && other.device === id && !lanRemoving(other) && plainAddress(other.planned) === plainAddress(planned))) { refuse(plainAddress(planned) + ' is already on ' + d.name); return; }
      if (lans.some(other => other !== row && plainAddress(other.planned) === plainAddress(planned) && other.device !== id)) toast(plainAddress(planned) + ' is already set on ' + (device(lans.find(other => other !== row && plainAddress(other.planned) === plainAddress(planned)).device)?.name ?? 'another device'));
      else { const waiting = blankDeviceList().find(blank => plainAddress(blank.lan) === plainAddress(planned)); if (waiting) toast(plainAddress(planned) + ' is already set on ' + waiting.name); }
      if (!row) {
        if (lans.length >= 1024) { refuse('Network row capacity reached'); return; }
        lans.push({ id: 'new-lan-' + crypto.randomUUID(), device: id, type: 'LAN', iface: lans.find(item => item.device === id && item.readOnly)?.iface || d.interfaces?.[0] || 'LAN1', current: '', planned, operation: 'Add', pending: true, result: 'Pending', dhcp: false, gateway: '', dns1: '', dns2: '', dirty: new Set(['planned']), revision: 0, jobs: 0 });
      } else if (planned === row.current && row.elementKey) { if (row.pending) { cancelLanDrafts(id, row.id); return; } }
      else if (planned !== row.planned) stageCell(row, 'planned', planned, true);
      else if (askAgain(row)) return;
    } else {
      const wan = net.wan;
      if (!wan) return;
      const onlyAddress = () => [...wan.dirty].every(dirty => dirty === 'planned' || dirty === 'dhcp');
      if (field === 'wanMode') {
        const dhcp = value === 'DHCP';
        if (dhcp === wan.dhcp) return;
        // Choosing the mode the device already has puts the WAN back the way the device has it. Its
        // gateway and DNS go back too, since DHCP blanks them and they can't be edited under it.
        if (dhcp === (wan.current === 'DHCP') && wan.pending) { cancelLanDrafts(id, wan.id); return; }
        stageCell(wan, 'dhcp', dhcp, true);
      } else if (field === 'wanIp') {
        if (wan.dhcp) return;
        // A WAN on Static can be left with no address, as the RIO's own page allows.
        if (!value) {
          if (!wan.planned) return;
          if (!wan.current && wan.pending && !wan.dirty.has('dhcp') && onlyAddress()) { cancelLanDrafts(id, wan.id); return; }
          stageCell(wan, 'planned', '', true);
        } else {
          const planned = value.includes('/') ? value : value + '/' + maskOf(wan.current, mask);
          if (!cidr(planned)) { refuse('Enter an address such as 10.20.101.212/16'); return; }
          if (planned === wan.current && wan.pending && !wan.dirty.has('dhcp') && onlyAddress()) { cancelLanDrafts(id, wan.id); return; }
          if (planned !== wan.planned) stageCell(wan, 'planned', planned, true);
          else if (askAgain(wan)) return;
        }
      } else {
        if (!['gateway', 'dns1', 'dns2'].includes(field)) return;
        if (value && !ipv4(value)) { refuse('Enter a valid IP address'); return; }
        if (value !== String(wan[field] ?? '')) stageCell(wan, field, value, true);
        else if (askAgain(wan)) return;
      }
    }
    renderLans();
    remember();
  }

  // Adding by IP reads the device at that address and adds it, the same way Find by IP then Add does.
  async function addDevicesByIp(text) {
    const addresses = [...new Set(String(text).split(/[\s,;]+/).map(item => item.trim()).filter(Boolean))];
    if (!addresses.length || deviceAddBusy) return;
    const notes = [];
    deviceAddBusy = true;
    try {
      for (const address of addresses) {
        if (!ipv4(address)) { notes.push(address + ' is not a valid IP address.'); continue; }
        const known = devices.find(d => [d.base, d.address, d.alias].includes(address) || lans.some(row => row.device === d.id && plainAddress(row.current) === address));
        if (known) { notes.push(address + ' is already in the list as ' + known.name + '.'); continue; }
        deviceAddNote = 'Looking for a device at ' + address + '…';
        renderDeviceSheet();
        try {
          if (moduleBridge && !moduleBridge.preview) {
            const candidate = (await moduleBridge.probe(address)).device, existing = devices.find(d => d.serial === candidate.serial);
            if (existing) { notes.push(address + ' is ' + existing.name + ', which is already in the list.'); continue; }
            manualDiscoveries.set(candidate.serial, candidate);
            mergeDiscoveries();
            await addFoundDevice(candidate.id);
          } else {
            const before = devices.length;
            probeIP(address);
            await addFoundDevice(results.find(candidate => [candidate.base, candidate.alias].includes(address))?.id);
            if (devices.length === before) notes.push('No device was found at ' + address + '.');
          }
        } catch (error) { notes.push(address + ': ' + (error.message || 'no Cyanview device answered')); }
      }
    } finally {
      deviceAddBusy = false;
      deviceAddNote = notes.join(' ');
      renderLans();
    }
  }
  async function addFoundDevice(id) {
    if (!id) return;
    const kept = [...selectedResults].filter(other => other !== id);
    selectedResults.clear();
    selectedResults.add(id);
    try {
      if (moduleBridge && !moduleBridge.preview) await addLiveResults();
      else addResults();
    } finally { for (const other of kept) selectedResults.add(other); renderResults(); }
  }

  // Clear on a controller asks what to clear (Dec 3, 2026). The single "Clear all" before it took the cameras of yours
  // that were only waiting to be sent to the controller out of Camera Configuration without saying so, which emptied a
  // project of the cameras set to its Master RCP. What is on a controller, as the dialog lists it: cameras not set up by
  // Hubble, copies of your cameras, and your own cameras, sent there or waiting to be.
  function deviceClearGroups(id) {
    const rows = cameras.filter(camera => camera.device === id && !movesInFlight.has(camera));
    const outside = rows.filter(camera => camera.foreign), copies = rows.filter(camera => !camera.foreign && importedCamera(camera));
    const own = rows.filter(camera => !camera.foreign && !importedCamera(camera)), unsent = own.filter(camera => !camera.elementKey && !camera.createState);
    return { rows, outside, copies, own, unsent, sent: own.filter(camera => !unsent.includes(camera)) };
  }
  // Camera 3, Cameras 2 and 5, Cameras 2–9, Cameras 2–6 and 9: runs of three or more numbers read as a range.
  function cameraNumbersLabel(rows) {
    const numbers = [...new Set(rows.map(camera => String(camera.number ?? '').trim()).filter(Boolean))];
    if (!numbers.length) return rows.length === 1 ? 'One camera' : rows.length + ' cameras';
    const whole = numbers.filter(value => /^\d+$/.test(value)).map(Number).sort((a, b) => a - b), other = numbers.filter(value => !/^\d+$/.test(value)), parts = [];
    for (let index = 0; index < whole.length;) {
      let last = index;
      while (last + 1 < whole.length && whole[last + 1] === whole[last] + 1) last++;
      if (last - index >= 2) parts.push(whole[index] + '–' + whole[last]);
      else for (let at = index; at <= last; at++) parts.push(String(whole[at]));
      index = last + 1;
    }
    parts.push(...other);
    const single = parts.length === 1 && !parts[0].includes('–');
    return (single ? 'Camera ' : 'Cameras ') + (parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1));
  }
  let deviceClearId = '';
  function reviewDeviceClear(id) {
    const d = device(id);
    if (!d) return;
    deviceClearId = id;
    const { rows, outside, copies, own, unsent } = deviceClearGroups(id), name = esc(d.name), master = masterController()?.id === id;
    const shared = own.filter(camera => Object.keys(actualRoute(camera).links).length);
    const pick = outside.length ? 'outside' : 'all';
    const choice = (value, title, text, off) => '<label class="hc-project-choice" data-hubble-choice><input data-hubble-radio type="radio" name="hc-device-clear" value="' + value + '"' + (value === pick ? ' checked' : '') + (off ? ' disabled' : '') + '><span><span data-hubble-choice-title>' + title + '</span><span data-hubble-choice-text>' + text + '</span></span></label>';
    // Every row is there whichever is chosen, and only the words on its right change, so choosing moves nothing.
    const row = (what, where, fate) => '<div><span><b>' + what + '</b> · ' + where + '</span><span data-clear-fate="' + fate + '"></span></div>';
    const one = copies.length === 1 ? sourceRowOf(copies[0]) : null, from = [...new Set(copies.map(copy => sourceRowOf(copy)?.device).filter(Boolean))];
    const list = [
      ...(outside.length ? [row(outside.length + ' not set up by Hubble', 'on ' + name, 'outside')] : []),
      ...(copies.length ? [row(copies.length === 1 ? 'Camera ' + esc(copies[0].number) + '’s copy' : copies.length + ' copies of your cameras', from.length === 1 ? 'from ' + esc(controllerName(from[0])) : 'from other controllers', 'copies')] : []),
      ...(own.length ? [row(esc(cameraNumbersLabel(own)), 'yours' + (unsent.length === own.length ? ', waiting to be sent' + (master && own.every(camera => camera.followMaster === true) ? ' to the Master' : '') : ''), 'own')] : [])];
    const notes = ['What is deleted from ' + name + ' goes as soon as you confirm and can’t be undone from Hubble.'];
    if (shared.length) notes.push('With All cameras, ' + esc(cameraNumbersLabel(shared)) + ' also ' + (shared.length === 1 ? 'comes' : 'come') + ' off the other RCPs ' + (shared.length === 1 ? 'it is' : 'they are') + ' on.');
    if (d.online === false) notes.push('<span class="hc-error-text">' + name + ' reads Offline, so this will probably fail and change nothing.</span>');
    modalLayer.innerHTML = '<section class="hc-modal hc-device-clear" aria-label="Clear cameras on ' + name + '" data-copy-source="' + (one ? esc(controllerName(one.device)) : '') + '" data-copy-number="' + (one ? esc(one.number) : '') + '"><div class="hc-modal-head"><div><h3>Clear cameras on ' + name + '?</h3><p>' + esc(d.serial + ' · ' + (d.address || d.base)) + (master ? ' · Master RCP' : '') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-device-clear-what"><span id="hc-device-clear-what">What to clear</span><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-labelledby="hc-device-clear-what">' +
      choice('outside', 'Only cameras not set up by Hubble', outside.length ? outside.length + (outside.length === 1 ? ' camera' : ' cameras') + ' on ' + name + ' that ' + (outside.length === 1 ? 'isn’t' : 'aren’t') + ' in this project. Your cameras stay.' : 'There are none on ' + name + '.', !outside.length) +
      choice('all', 'All cameras, yours too', 'Everything on ' + name + ' is deleted from it. Your cameras stay in the project and wait under Not sent to be sent again.', rows.length === unsent.length) +
      '</div></div>' + (list.length ? '<div class="hc-device-clear-list">' + list.join('') + '</div>' : '') + notes.map(note => '<p class="hc-device-clear-note">' + note + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-clear-device-confirm="' + esc(id) + '"></button></div></section>';
    openPageDialog();
    icons();
    syncDeviceClear();
    modalLayer.querySelector('.hc-modal-foot [data-action="close-modal"]').focus();
  }
  // The choice decides the count on the button and what each row says happens to it.
  function syncDeviceClear() {
    const layer = modalLayer, dialog = layer.querySelector('.hc-device-clear');
    if (!dialog) return;
    const d = device(deviceClearId), { rows, outside, sent, unsent } = deviceClearGroups(deviceClearId), all = layer.querySelector('input[name="hc-device-clear"]:checked')?.value === 'all';
    const fates = {
      outside: 'Deleted from ' + (d?.name ?? 'it'),
      copies: !all ? 'Stays' : dialog.dataset.copyNumber ? 'Copy removed · Camera ' + dialog.dataset.copyNumber + ' stays on ' + dialog.dataset.copySource : 'Copies removed · the cameras stay where they are',
      own: !all ? 'Stays' : sent.length ? 'Deleted from ' + (d?.name ?? 'it') + ' · stays in the project, not sent' : 'Stays in the project',
    };
    for (const cell of layer.querySelectorAll('[data-clear-fate]')) { const fate = cell.dataset.clearFate; cell.textContent = fates[fate]; cell.className = fate === 'outside' || all ? 'hc-device-clear-go' : 'hc-device-clear-stay'; }
    // The button counts what is deleted from the device. A camera only waiting to be sent to it is not on it.
    const count = all ? rows.length - unsent.length : outside.length, confirm = layer.querySelector('[data-clear-device-confirm]');
    confirm.textContent = 'Clear ' + count + (count === 1 ? ' camera' : ' cameras');
    confirm.disabled = !count;
  }
  // Everything chosen on one controller goes at once, over one connection. A camera that lives on another controller
  // stays there and only its copy here is removed. 'all' clears everything on it. 'outside' clears the cameras not set
  // up by Hubble alone. No device action takes a camera out of the project (owner, Dec 11, 2026: "deleting a controller
  // device does NOT delete the camera ever"): until Configuration, All cameras took yours out of the project as well.
  // Now one of yours that was on the device is put back as a camera to send again, with its REMI, and one only waiting
  // to be sent to it stays as it was, as Clear RCPs and Gateways… ('prep') always did.
  // 'prep' (Clear RCPs and Gateways…, Prep mode until 0.9.0) empties the controller too, but your own cameras stay in Camera Configuration: one that was on it
  // is put back as a camera to send again, with its REMI, and one only waiting to be sent to it stays as it was.
  // Resolves to how many of the cameras it was to delete are still on the controller.
  function clearDeviceCameras(id, mode = 'all') {
    const d = device(id);
    if (!d) return;
    const clears = camera => mode !== 'outside' || !!camera.foreign;
    return enqueueSend(async () => {
      const rows = cameras.filter(camera => camera.device === id && !movesInFlight.has(camera) && clears(camera)), own = rows.filter(camera => !importedCamera(camera));
      const unsent = own.filter(camera => !camera.elementKey && !camera.createState);
      // That clear keeps your own cameras that were on the controller, to send again: what each had, and where its REMI went.
      const again = mode !== 'outside' ? own.filter(camera => !camera.foreign && !unsent.includes(camera)).map(camera => ({ camera, row: cameraToAddAgain(camera), route: wantedRoute(camera) })) : [];
      for (const camera of own) { if (unsent.includes(camera)) continue; delete camera.routeDraft; delete camera.removeStaged; }
      await removeCameras(own.filter(camera => camera.elementKey));
      if (moduleBridge && !moduleBridge.preview) {
        routeTreeMemo = null;
        const copies = cameras.filter(camera => camera.device === id && importedCamera(camera) && camera.elementKey && clears(camera)), items = [], routed = new Map();
        for (const copy of copies) {
          const source = sourceRowOf(copy);
          if (!source) continue;
          // Whatever came through this controller now comes from where it got the camera.
          const links = { ...actualRoute(source).links }, parent = links[id];
          delete links[id];
          for (const receiver of Object.keys(links)) if (links[receiver] === id) links[receiver] = parent;
          items.push({ id: source.id, camera: source.device, key: source.elementKey, tree: links, expected: actualRoute(source).links, copies: actualRoute(source).keys });
          routed.set(copy, source.id);
        }
        const report = items.length ? await requestRoutes(items) : { results: [] };
        // A copy whose camera can't be reached or traced is taken off this controller by itself.
        const left = copies.filter(copy => cameras.includes(copy) && !report.results?.find(result => result.id === routed.get(copy))?.verified);
        const entries = left.filter(copy => copy.remi), loose = left.filter(copy => !copy.remi);
        if (entries.length) {
          try {
            const removed = await moduleBridge.remiSend({ receiver: id, items: entries.map(copy => ({ id: 'remove:' + copy.elementKey, kind: 'remove', key: copy.elementKey, enable: false, selector: copy.remi.selector, connection: copy.remi.connection, label: copy.name })) });
            if (removed.snapshot) mergeOwn(removed.snapshot);
          } catch { /* What is left is counted below. */ }
        }
        if (loose.length) {
          try { await moduleBridge.send({ items: loose.map(copy => ({ kind: 'camera', deleting: true, orphan: true, item: plainRow(copy), fields: [] })) }); }
          catch { /* What is left is counted below. */ }
        }
        try { for (const snapshot of (await moduleBridge.refresh([id])).snapshots || []) mergeOwn(snapshot); } catch { /* The count below says what is still there. */ }
      }
      routeTreeMemo = null;
      for (const { camera, row, route } of again) {
        if (cameras.includes(camera)) continue;
        cameras.push(row);
        delete row.routeDraft;
        setRouteDraft(row, { source: row.device, links: route.links });
      }
      routeTreeMemo = null;
      renderLans();
      renderCameras();
      remember();
      const remaining = cameras.filter(camera => camera.device === id && clears(camera) && camera.elementKey).length;
      // A 'prep' clear says how it went itself.
      if (mode === 'all') toast(remaining ? remaining + (remaining === 1 ? ' camera is' : ' cameras are') + ' still on ' + d.name + '. Check that it is reachable, then try again.' : 'All cameras cleared from ' + d.name + (again.length ? ' · ' + cameraNumbersLabel(again.map(item => item.row)) + (again.length === 1 ? ' waits' : ' wait') + ' under Not sent' : ''));
      else if (mode === 'outside') toast(remaining ? remaining + (remaining === 1 ? ' camera' : ' cameras') + ' not set up by Hubble ' + (remaining === 1 ? 'is' : 'are') + ' still on ' + d.name + '. Check that it is reachable, then try again.' : (rows.length === 1 ? 'The camera' : 'The ' + rows.length + ' cameras') + ' not set up by Hubble ' + (rows.length === 1 ? 'is' : 'are') + ' cleared from ' + d.name + '. Yours stay.');
      void loadRemiJobs();
      return remaining;
    });
  }

  function createDeviceSheet() {
    const strip = $('devices-strip');
    strip.querySelector('[data-strip="commands"]').insertAdjacentHTML('beforeend', pendingSendsToggle('devices'));
    strip.querySelector('[data-role="devices-view-tools"]').insertAdjacentHTML('beforebegin', '<div data-hubble-group><span class="hc-found-count" data-hubble-strip-text data-role="found-summary"></span>' +
      '<button type="button" data-hubble-button="quiet" data-hubble-key="add-all-found" data-busy-verb="Adding" data-action="add-all-found" hidden>' + icon('plus') + '<span data-add-all-label>Add all</span></button></div>');
    const body = document.createElement('div');
    // The work area shows one sheet, which alone scrolls (cv-sheet-work, guide-layout.css); the Not sent panel sits beside it.
    body.className = 'hc-assignment-body cv-work cv-sheet-work';
    body.dataset.pendingHost = 'devices';
    body.innerHTML = '<div class="hc-device-column cv-sheet-fill"><div class="hc-controller-list cv-sheet-fill"><section class="hc-controller cv-sheet-fill" data-role="device-sheet-group"><div class="cv-sheet-fill" data-role="device-sheet"></div></section></div></div>';
    $('devices-work').replaceWith(body);
  }
  const initializeDevicePanel = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() {
    initializeDevicePanel(); createDeviceSheet();
    explainDisabled(action('scan'), () => $('scan-range').value ? '' : 'Choose a network first');
  };
  // Found devices are rows in the sheet. The old finder's own table, with a tick on each, is never drawn.
  renderResults = function() { renderDeviceSheet(); };
  const syncLiveConnections = syncConnections;
  syncConnections = function() { syncLiveConnections(); paintDeviceSheet(); };
  const syncBeforeDeviceSheet = syncSummary;
  syncSummary = function() { syncBeforeDeviceSheet(); paintDeviceSheet(); };

  root.addEventListener('click', event => {
    const row = event.target.closest('tr[data-device-row]');
    if (row && row.dataset.deviceRow !== selectedDeviceId) { selectedDeviceId = row.dataset.deviceRow; paintDeviceSheet(); }
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.deviceSort) sortDevices(data.deviceSort);
    else if (data.action === 'toggle-device-group') { deviceSheet[data.group + 'Open'] = !deviceSheet[data.group + 'Open']; renderDeviceSheet(); root.querySelector('[data-action="toggle-device-group"][data-group="' + data.group + '"]')?.focus({ preventScroll: true }); remember(); }
    else if (data.action === 'add-all-found') void addAllFound();
    else if (data.action === 'hide-found-device') {
      const candidate = results.find(item => item.id === data.id);
      if (!candidate?.serial) return;
      notOursControllers.add(candidate.serial);
      renderLans();
      remember();
      toast(candidate.serial + ' is left out of what is found in this project', { undo: () => { notOursControllers.delete(candidate.serial); renderLans(); remember(); } });
    }
    else if (data.action === 'add-found-device') { deviceAddBusy = true; renderDeviceSheet(); void addFoundDevice(data.id).catch(error => toast(error.message)).finally(() => { deviceAddBusy = false; renderLans(); }); }
    else if (data.action === 'clear-device-cameras' && device(data.id)) reviewDeviceClear(data.id);
    else if (data.action === 'open-device-page') void openDevicePage(data.address);
    else if (data.clearDeviceConfirm) { const mode = modalLayer.querySelector('input[name="hc-device-clear"]:checked')?.value === 'outside' ? 'outside' : 'all'; closePageDialog(); void clearDeviceCameras(data.clearDeviceConfirm, mode); }
  });
  root.addEventListener('focusin', event => {
    const row = event.target.closest?.('tr[data-device-row]');
    if (row && row.dataset.deviceRow !== selectedDeviceId) { selectedDeviceId = row.dataset.deviceRow; paintDeviceSheet(); }
  });
  // What was typed while a device was mid-send goes in once the send is done (releaseHeldDeviceEdits), through the same
  // commit as a cell's edit.
  function runDeviceCommit(key, value) {
    const id = key.slice(0, key.lastIndexOf(':')), field = key.slice(key.lastIndexOf(':') + 1);
    commitDeviceCell(id, field, value);
  }
  root.addEventListener('change', event => {
    if (event.target.name === 'hc-device-clear') syncDeviceClear();
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.hasAttribute?.('data-device-add')) { event.preventDefault(); void addDevicesByIp(event.target.value); }
  });
  root.addEventListener('paste', event => {
    const element = event.target, text = event.clipboardData?.getData('text') ?? '';
    // Several addresses pasted at once add several devices.
    if (!element.hasAttribute?.('data-device-add') || !/[\s,;]/.test(text.trim())) return;
    event.preventDefault();
    void addDevicesByIp(text);
  });

  // ── Clearing an RCP or a Gateway (Prep mode until 0.9.0) ───────────────────────
  // A box from another job is cleared so it can be set up again: its LAN addresses deleted, its WAN left Static with
  // no address, and its cameras deleted, as the review's ticks say. RIOs are left alone, since a RIO reaches its IP
  // cameras through its LAN address, and so is every box's own base address, which the clear goes over.
  // Your own cameras never leave the project: one that was on the box waits under Not sent to be sent again, and
  // one only waiting to be sent to it stays as it was. A clear once took those out of the project (Dec 3, 2026).
  // Until 0.9.0 this was a mode, Prep mode (Setup mode before 0.5.1): while it was on, every RCP and Gateway added was
  // cleared by itself. It was hidden state that deleted things, so it was dropped (asked Dec 11, 2026). A clear is now
  // asked for one box at a time: Add and clear… beside a found RCP or Gateway adds it and opens the review for it,
  // and Clear RCPs and Gateways… on the Devices toolbar opens it for the ones already here. Nothing is cleared
  // without that review, and nothing about it is saved.
  const setupChoices = { lans: true, wan: true, cameras: true };
  // Each RCP cleared or being cleared while this page is open: { phase: 'cameras' | 'network' | 'cleared' | 'failed', error }.
  const setupClears = new Map();
  // What the worker says of each network clear under way: { done, total }.
  let networkClears = {};
  const isRcp = d => d?.kind === 'RCP' || /^CY-RCP-/i.test(String(d?.serial ?? ''));
  const isGateway = d => d?.kind === 'Gateway' || /^CY-(GATEWAY|GWY)-/i.test(String(d?.serial ?? ''));
  const clearsBox = d => isRcp(d) || isGateway(d);
  // What a clear deletes from a box: everything on it. Your own cameras that were there wait to be sent again.
  const onTheBox = camera => !!(camera.elementKey || camera.createState);
  const setupClearRunning = id => ['cameras', 'network'].includes(setupClears.get(id)?.phase);
  const anySetupChoice = () => setupChoices.lans || setupChoices.wan || setupChoices.cameras;
  const insideFactoryNetwork = value => plainAddress(value).startsWith('10.192.');
  const boxClearLive = () => !!moduleBridge && !moduleBridge.preview;
  // Set by Add and clear… for the one add it starts.
  let clearOnAdd = false;
  // The review that is open: { ids, done }.
  let setupReview = null;

  function initializeBoxClear() {
    $('devices-strip').querySelector('[data-role="devices-view-tools"]').insertAdjacentHTML('beforebegin',
      '<div data-hubble-group><button type="button" data-hubble-button="quiet" data-hubble-key="review-setup-clear" data-action="review-setup-clear" data-hubble-tip="Clear RCPs and Gateways already on Devices of what an earlier job left, after a review">' + icon('eraser') + 'Clear RCPs and Gateways…</button></div>');
    syncBoxClear();
  }
  function syncBoxClear() {
    const button = action('review-setup-clear');
    if (button) button.disabled = !devices.some(clearsBox);
  }
  // Beside Add on a found RCP or Gateway: add it, then review what it would lose.
  function addAndClearButton(candidate) {
    if (!clearsBox(candidate) || !boxClearLive()) return '';
    const name = candidate.name || candidate.serial;
    return '<button type="button" class="hc-button hc-add-clear" data-hubble-button="quiet" data-action="add-and-clear-device" data-id="' + esc(candidate.id) + '" aria-label="' + esc('Clear ' + name + ' as it is added') + '" data-hubble-tip="Add it, then choose what to clear from an earlier job"' + (deviceAddBusy ? ' disabled' : '') + '>Add and clear…</button>';
  }

  // A clear runs the camera part the way Clear all does, then the network part in the worker.
  async function clearForSetup(id, choices = { ...setupChoices }) {
    const d = device(id);
    if (!d || !clearsBox(d) || setupClearRunning(id)) return;
    if (!boxClearLive()) { toast('RCPs and Gateways are cleared only when Hubble is connected to them'); return; }
    if (!choices.lans && !choices.wan && !choices.cameras) return;
    const step = phase => { setupClears.set(id, { phase }); renderLans(); };
    // Each tick is its own job. Cameras that couldn't be deleted used to stop the addresses from being
    // cleared at all (Nov 23, 2026), so what goes wrong with one part is kept and the next still runs.
    const problems = [], going = () => cameras.filter(camera => camera.device === id && onTheBox(camera)).length;
    let deleted = 0;
    try {
      if (choices.cameras && going()) {
        step('cameras');
        const before = going();
        try { await clearDeviceCameras(id, 'prep'); } catch (error) { problems.push(error?.message || 'its cameras could not be deleted'); }
        const left = going();
        deleted = Math.max(0, before - left);
        if (left && !problems.length) problems.push(left + (left === 1 ? ' camera is' : ' cameras are') + ' still on it');
      }
      if (choices.lans || choices.wan) {
        // Unsent address changes are about addresses that are going, so they go too.
        for (const row of lans.filter(row => row.device === id && row.pending && !row.jobs && (row.type === 'WAN' ? choices.wan : choices.lans))) cancelLanDrafts(id, row.id);
        step('network');
        try {
          const result = await moduleBridge.clearNetwork(id, choices.lans, choices.wan);
          if (result.snapshot && device(id)) mergeOwn(result.snapshot);
          // Said with whatever went wrong before it, so "Not cleared" doesn't read as nothing done.
          if (problems.length) problems.push('its addresses were cleared');
        } catch (error) { problems.push(error?.message || 'its addresses could not be cleared'); }
      }
      if (problems.length) throw new Error(problems.join('; '));
      setupClears.set(id, { phase: 'cleared' });
      const waiting = cameras.filter(camera => camera.device === id && !camera.foreign && !importedCamera(camera) && !onTheBox(camera));
      toast((device(id)?.name || d.name) + ' cleared' + (deleted ? ' · ' + deleted + (deleted === 1 ? ' camera' : ' cameras') + ' deleted' : '') + (waiting.length ? ' · ' + cameraNumbersLabel(waiting) + (waiting.length === 1 ? ' waits' : ' wait') + ' under Not sent' : ''));
    } catch (error) {
      const reason = error?.message || 'it could not be cleared';
      setupClears.set(id, { phase: 'failed', error: reason });
      toast((device(id)?.name || d.name) + ': ' + reason);
    } finally {
      delete networkClears[id];
      routeTreeMemo = null;
      renderLans();
      renderCameras();
      remember();
    }
  }

  // Add and clear…: the box is added as any other, then its review opens before Defaults names it and gives it its
  // LAN IP (ui-defaults.js wraps this), so the clear never takes off an address Hubble has just staged. Keep it as it
  // is leaves the box added and untouched.
  const addBeforeBoxClear = addLiveResults;
  addLiveResults = async function() {
    const before = new Set(devices.map(d => d.id)), wanted = clearOnAdd;
    clearOnAdd = false;
    await addBeforeBoxClear();
    if (!wanted) return;
    const added = devices.filter(d => !before.has(d.id) && clearsBox(d)).map(d => d.id);
    if (!added.length) return;
    const picked = await askSetupClear(added, true);
    if (picked) await Promise.all(picked.ids.map(id => clearForSetup(id, picked.choices)));
  };

  // The review for RCPs already in the list: each one, and what it will lose.
  function setupReviewLines(d) {
    const net = deviceNetwork(d), lines = [];
    if (setupChoices.lans) {
      const blanks = net.lan.filter(row => row.elementKey && row.blank).length;
      const addresses = [...net.lan.filter(row => row.elementKey && row.current).map(row => row.current), ...(blanks ? [blanks + (blanks === 1 ? ' blank entry' : ' blank entries')] : [])];
      lines.push('LAN: ' + (addresses.length ? 'deletes ' + esc(addresses.length === 1 ? addresses[0] : addresses.slice(0, -1).join(', ') + ' and ' + addresses.at(-1)) : 'none to delete'));
    }
    if (setupChoices.wan) {
      const wan = net.wan;
      const now = !wan ? '' : wan.current === 'DHCP' || wan.dhcp && !wan.current ? 'DHCP' : wan.current;
      const blank = wan && !now && !wan.gateway && !wan.dns1 && !wan.dns2;
      lines.push('WAN: ' + (!wan ? 'none on this RCP' : blank ? 'already Static with no address' :
        (insideFactoryNetwork(now) ? '<span class="hc-setup-inside">' + esc(now) + '</span> (inside the factory network)' : esc(now || 'Static')) + ' → Static, no address'));
    }
    if (setupChoices.cameras) {
      const { outside, copies, own, sent } = deviceClearGroups(d.id);
      const going = [...(outside.length ? [outside.length + ' not set up by Hubble'] : []), ...(copies.length ? [copies.length === 1 ? 'Camera ' + esc(copies[0].number) + '’s copy' : copies.length + ' copies of your cameras'] : []), ...(sent.length ? ['your ' + esc(cameraNumbersLabel(sent))] : [])];
      const listed = going.length > 1 ? going.slice(0, -1).join(', ') + ' and ' + going.at(-1) : going[0];
      lines.push('Cameras: ' + (going.length ? 'deletes ' + listed + '.' : 'none to delete.') + (own.length ? ' Your ' + esc(cameraNumbersLabel(own)) + (own.length === 1 ? ' stays' : ' stay') + ' in the project and ' + (own.length === 1 ? 'waits' : 'wait') + ' under Not sent.' : ''));
    }
    if (d.online === false) lines.push('<span class="hc-error-text">' + esc(d.name) + ' reads Offline, so it will probably be skipped.</span>');
    return lines;
  }
  // Resolves to { ids, choices } when confirmed and to null otherwise. `adding` is the review of boxes just added.
  function askSetupClear(only, adding = false) {
    if (setupReview) settleSetupReview(null);
    const boxes = orderedDevices().filter(d => clearsBox(d) && (!only || only.includes(d.id))), cleared = adding ? [] : boxes.filter(d => setupClears.get(d.id)?.phase === 'cleared'), listed = boxes.filter(d => !cleared.includes(d));
    const others = adding ? [] : devices.filter(d => !clearsBox(d));
    const names = list => list.length === 1 ? list[0].name : list.slice(0, -1).map(d => d.name).join(', ') + ' and ' + list.at(-1).name;
    const items = listed.map(d => {
      const busy = deviceBusy(d.id);
      return '<div class="hc-change-item hc-setup-review-item"><input type="checkbox" data-hubble-check data-setup-review="' + esc(d.id) + '" aria-label="' + esc('Clear ' + d.name) + '"' + (busy ? ' disabled' : ' checked') + '>' +
        '<div class="hc-setup-review-lines"><div><strong>' + esc(d.name) + '</strong> <span class="hc-mono hc-muted">' + esc(d.serial + ' · ' + d.base) + '</span></div>' +
        '<div class="hc-setup-review-lines" data-setup-lines="' + esc(d.id) + '">' + setupReviewLines(d).map(line => '<small>' + line + '</small>').join('') + '</div>' + (busy ? '<small class="hc-muted">Busy with a send, so it is left out.</small>' : '') + '</div></div>';
    });
    const notes = [];
    if (cleared.length) notes.push(esc(names(cleared)) + (cleared.length === 1 ? ' is' : ' are') + ' already cleared.');
    if (others.length) notes.push('RIOs aren’t cleared, so ' + (others.length === 1 ? esc(others[0].name) + ' isn’t' : 'they aren’t') + ' listed.');
    if (notes.length) items.push('<div class="hc-change-item"><small>' + notes.join(' ') + '</small></div>');
    if (listed.length) items.push('<div class="hc-change-item"><small>A box that doesn’t answer on its 10.192 address is skipped, and nothing on it changes. What is deleted from a box can’t be undone from Hubble.</small></div>');
    else items.unshift('<div class="hc-change-item"><strong>There are no RCPs or Gateways left to clear</strong></div>');
    const choice = (key, label) => '<label class="hc-setup-choice"><input type="checkbox" data-hubble-check data-hubble-key="clear-choice:' + key + '" data-setup-choice="' + key + '"' + (setupChoices[key] ? ' checked' : '') + '> ' + esc(label) + '</label>';
    const one = adding && listed.length === 1 ? esc(listed[0].name) : '';
    const title = one ? 'Clear ' + one + '?' : adding ? 'Clear the boxes just added?' : 'Clear RCPs and Gateways?';
    const lead = adding ? (one ? one + ' is' : 'They are') + ' on Devices now. Clearing takes off what an earlier job left, over ' + (one ? 'its' : 'each one’s') + ' 10.192 address, which stays.' : 'Each one is cleared over its 10.192 address, which stays.';
    modalLayer.innerHTML = '<section class="hc-modal hc-setup-review" aria-label="' + title + '"><div class="hc-modal-head"><div><h3>' + title + '</h3><p>' + lead + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="cancel-setup-clear" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + (listed.length ? '<div class="hc-change-item hc-setup-choices" role="group" aria-label="What to clear"><strong>What to clear</strong>' + choice('lans', 'Delete its LAN addresses') + choice('wan', 'WAN to Static, no address') + choice('cameras', 'Delete every camera') + '</div>' : '') +
      items.join('') + '</div><div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-setup-clear">' + (adding ? 'Keep ' + (listed.length === 1 ? 'it as it is' : 'them as they are') : 'Cancel') + '</button>' +
      (listed.length ? '<button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-action="confirm-setup-clear"></button>' : '') + '</div></section>';
    openPageDialog();
    icons();
    syncSetupReview();
    return new Promise(done => { setupReview = { done }; });
  }
  function settleSetupReview(result) {
    const review = setupReview;
    if (!review) return;
    setupReview = null;
    closePageDialog();
    review.done(result);
  }
  // Clear RCPs and Gateways… on the Devices toolbar: the ones already here.
  async function reviewSetupClear() {
    const picked = await askSetupClear();
    if (picked) await Promise.all(picked.ids.map(id => clearForSetup(id, picked.choices)));
  }
  function syncSetupReview() {
    const confirm = modalLayer.querySelector('[data-action="confirm-setup-clear"]');
    if (!confirm) return;
    const ids = [...modalLayer.querySelectorAll('[data-setup-review]:checked')].map(box => box.dataset.setupReview);
    const gateways = ids.filter(id => isGateway(device(id))).length, rcps = ids.length - gateways;
    const parts = [...(rcps ? [rcps + (rcps === 1 ? ' RCP' : ' RCPs')] : []), ...(gateways ? [gateways + (gateways === 1 ? ' Gateway' : ' Gateways')] : [])];
    confirm.textContent = parts.length ? 'Clear ' + parts.join(' and ') : 'Clear';
    confirm.disabled = !ids.length || !anySetupChoice();
  }
  // A tick under What to clear changes what each box is said to lose.
  function syncSetupChoices() {
    for (const lines of modalLayer.querySelectorAll('[data-setup-lines]')) { const d = device(lines.dataset.setupLines); if (d) lines.innerHTML = setupReviewLines(d).map(line => '<small>' + line + '</small>').join(''); }
    syncSetupReview();
  }
  function confirmSetupClear() {
    const ids = [...modalLayer.querySelectorAll('[data-setup-review]:checked')].map(box => box.dataset.setupReview);
    settleSetupReview(ids.length && anySetupChoice() ? { ids, choices: { ...setupChoices } } : null);
  }

  // The Sync column says where a clear is, and that it is done until something else is sent.
  const syncMarkupBeforeSetup = deviceSyncMarkup;
  deviceSyncMarkup = function(d) {
    const clear = setupClears.get(d.id);
    if (!clear) return syncMarkupBeforeSetup(d);
    // Hubble's status: a dot and the words, breathing while the clear runs.
    const tones = { running: 'attention', failed: 'failure', done: 'healthy' };
    const mark = (kind, text, title) => '<span class="hc-status" data-hubble-status data-tone="' + tones[kind] + '"' + (kind === 'running' ? ' data-busy' : '') + ' data-hubble-tip="' + esc(title) + '">' + esc(text) + '</span>';
    if (clear.phase === 'cameras') return mark('running', 'Clearing…', 'Deleting its cameras');
    if (clear.phase === 'network') {
      const progress = networkClears[d.id];
      return progress?.total ? mark('running', 'Clearing ' + Math.min(progress.done + 1, progress.total) + '/' + progress.total, 'Clearing its addresses: ' + progress.done + ' of ' + progress.total + ' done') : mark('running', 'Clearing…', 'Clearing its addresses');
    }
    if (clear.phase === 'failed') return mark('failed', 'Not cleared', clear.error || 'It could not be cleared');
    return deviceSyncText(d) === 'In sync' ? mark('done', 'Cleared', 'Cleared of what an earlier job left') : syncMarkupBeforeSetup(d);
  };
  const busyBeforeSetup = deviceBusy;
  deviceBusy = function(id) { return busyBeforeSetup(id) || setupClearRunning(id); };
  const liveStateBeforeSetup = applyLiveState;
  applyLiveState = function(values) {
    if (values?.networkClears && typeof values.networkClears === 'object') { networkClears = values.networkClears; paintDeviceSheet(); }
    return liveStateBeforeSetup(values);
  };
  // A device taken out of the list forgets how its clear went.
  const removeBeforeSetup = removeManagedDevice;
  removeManagedDevice = function(id) { removeBeforeSetup(id); if (!device(id)) setupClears.delete(id); syncBoxClear(); };
  const initializeBeforeSetup = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() { initializeBeforeSetup(); initializeBoxClear(); };
  const paintBeforeBoxClear = paintDeviceSheet;
  paintDeviceSheet = function() { paintBeforeBoxClear(); syncBoxClear(); };

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.action === 'add-and-clear-device') {
      if (deviceAddBusy) return;
      clearOnAdd = true;
      deviceAddBusy = true;
      renderDeviceSheet();
      void addFoundDevice(data.id).catch(error => toast(error.message)).finally(() => { clearOnAdd = false; deviceAddBusy = false; renderLans(); });
    }
    else if (data.action === 'review-setup-clear') void reviewSetupClear();
    else if (data.action === 'confirm-setup-clear') confirmSetupClear();
    else if (data.action === 'cancel-setup-clear') settleSetupReview(null);
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && setupReview && !modalLayer.hidden) { event.preventDefault(); event.stopPropagation(); settleSetupReview(null); }
  }, true);
  root.addEventListener('change', event => {
    const element = event.target;
    if (element.dataset?.setupChoice) { setupChoices[element.dataset.setupChoice] = element.checked; syncSetupChoices(); }
    else if (element.dataset?.setupReview) syncSetupReview();
  });

  // How many cameras a sheet has is a number box. Raising it adds rows at the end, numbered on from
  // the highest camera (the first on a RIO can take the RIO's own number, see ui-defaults.js), and lowering it takes rows off the end. A row that never reached a controller
  // goes at once; one that did is only marked for delete, and waits under Not sent like any delete.
  // Copies made on another controller aren't counted, because they're removed from where they came from.
  const cameraCountLimit = 512;
  // Cameras the count box marked for delete, so raising it again brings those back. One deleted
  // with its own bin stays deleted.
  const countMarked = new Set();
  // Cameras the count box took off that had never been sent, newest last, so raising it again brings those back
  // as they were instead of making blank rows (Dec 12, 2026).
  let countRemoved = [];
  function countedCameras(sheetId) {
    return sheetCameras(sheetId).filter(camera => !importedCamera(camera) && !camera.removeStaged && !camera.deleting);
  }
  // The count is Hubble's stepper, in a place its strip keeps for it.
  function cameraCountControl(sheetId) { return controlSlot('camera-count', sheetId, 'hc-count'); }
  controlMounts['camera-count'] = (root, sheetId) => hubbleStepper({ root, label: 'Cameras', layout: 'inline',
    getState: () => ({ value: countedCameras(sheetId).length, min: 0, max: Math.max(countedCameras(sheetId).length, cameraCountLimit), step: 1 }),
    onValueChange: value => setCameraCount(sheetId, value) });
  function paintCameraCounts() { placeControls(); }
  function setCameraCount(sheetId, wanted) {
    const own = countedCameras(sheetId), target = Math.max(0, Math.round(wanted));
    if (!Number.isFinite(target) || target === own.length) { paintCameraCounts(); return; }
    if (target > own.length) {
      // Cameras the count box marked for delete come back first, from the top, before any new row is made.
      const marked = sheetCameras(sheetId).filter(camera => countMarked.has(camera) && camera.removeStaged && !camera.jobs && !camera.deleting).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).slice(0, target - own.length);
      for (const camera of marked) countMarked.delete(camera);
      if (marked.length) stageRemoval(marked, false);
      let missing = target - own.length - marked.length;
      // Then the ones it removed that had never been sent, unless their number has been taken since or ⌘Z already
      // put them back.
      const taken = () => new Set(cameras.map(camera => String(camera.number)));
      const back = [];
      for (const entry of [...countRemoved].reverse()) {
        if (back.length >= missing) break;
        if (entry.sheetId !== sheetId || cameras.includes(entry.camera) || cameras.length + back.length >= cameraCountLimit) continue;
        if (taken().has(String(entry.camera.number)) || back.some(other => String(other.camera.number) === String(entry.camera.number))) continue;
        back.push(entry);
      }
      countRemoved = countRemoved.filter(entry => !back.includes(entry) && !cameras.includes(entry.camera));
      if (back.length) { restoreToWorkspace(back); missing -= back.length; if (missing <= 0) { renderCameras(); remember(); } }
      if (missing > 0) addCameraRows(sheetId === cameraSetupSheet ? '' : sheetId, missing, countedCameras(sheetId));
      else paintCameraCounts();
    } else {
      // From the end, so the cameras at the top keep their place.
      let rows = [...own].filter(camera => !camera.jobs).sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0)).slice(0, own.length - target);
      // On Configuration the count takes away only cameras that were never sent. It stops at one that is on a device:
      // deleting that one asks where, from its row (Dec 12, 2026). Until then it was marked for delete with no question.
      if (sheetId === cameraSetupSheet) {
        const stop = rows.findIndex(camera => camera.elementKey || camera.createState);
        if (stop >= 0) { const held = rows[stop]; rows = rows.slice(0, stop); toast('Camera ' + held.number + ' is on ' + controllerName(held.device) + '. Delete it with the bin on its row, which asks where.'); }
        if (!rows.length) { paintCameraCounts(); return; }
      }
      for (const camera of rows) countMarked.add(camera);
      // A row nothing was typed into has nothing to bring back: the count makes a new one, numbered on from the highest.
      const filledIn = camera => camera.model !== 'Choose model…' || !!String(camera.ip ?? '').trim() || camera.device !== '' || !!camera.blankDevice;
      const fresh = rows.filter(camera => camera.isNew && !camera.elementKey && !camera.createState && !camera.removeStaged && filledIn(camera)).map(camera => ({ camera, index: cameras.indexOf(camera), sheetId }));
      stageRemoval(rows, true);
      countRemoved = [...countRemoved, ...fresh.filter(entry => !cameras.includes(entry.camera))].slice(-cameraCountLimit);
      paintCameraCounts();
    }
  }
  function addCameraRows(deviceId, count, own) {
    const room = cameraCountLimit - cameras.length;
    if (room <= 0) { toast('Camera capacity reached'); paintCameraCounts(); return; }
    if (count > room) toast('Only ' + room + ' more ' + (room === 1 ? 'camera fits' : 'cameras fit'));
    // A new row starts with no model. It took the model of the last camera until Dec 4, 2026, when the user found new
    // cameras set to an FX3 (Alpha-USB) because camera 9 was one, and asked for that to stop. Choosing its model fills in
    // its name, address and login from Defaults, as it does on any camera whose name and address still follow them.
    const model = 'Choose model…', usb = false;
    const used = new Set((deviceId ? cameras.filter(camera => camera.device === deviceId) : cameras).map(camera => Number(camera.number)).filter(Number.isFinite));
    let next = Math.max(0, ...used) + 1;
    // On a RIO the first new camera takes the RIO's own number, when Defaults says so and it is free.
    const rio = deviceId ? rioCameraNumber(deviceId) : null;
    const added = Array.from({ length: Math.min(count, room) }, (_, index) => {
      let taken = index === 0 && rio !== null ? rio : next;
      while (used.has(taken)) taken++;
      used.add(taken);
      next = Math.max(next, taken + 1);
      const number = String(taken);
      const row = { id: 'new-camera-' + crypto.randomUUID(), device: deviceId, number, name: 'Camera ' + number, model, ip: '', lens: 'None', lensPort: 'None', online: null, pending: true, result: model === 'Choose model…' ? 'Incomplete' : 'Pending', port: usb ? '' : '80', login: usb ? '' : 'admin', password: '', isNew: true, dirty: new Set(['number', 'name', 'model', 'ip']), revision: 0, jobs: 0 };
      // With cameras added to the master automatically, a camera made with no controller starts on the master.
      if (!deviceId && masterAutoAdds()) { row.followMaster = true; row.device = masterController()?.id ?? ''; }
      // Its name, address and login from Defaults.
      applyCameraDefaults(row);
      return row;
    });
    cameras.push(...added);
    if (deviceId) openControllers.add(deviceId);
    renderCameras();
    if (ui.sendMode === 'Auto send' && deviceId) {
      const ready = added.filter(camera => !valid(camera, 'camera'));
      if (ready.length) sendItems(ready, 'camera');
    }
    remember();
  }
  const renderCamerasBeforeCounts = renderCameras;
  renderCameras = function(...args) { const drawn = renderCamerasBeforeCounts(...args); paintCameraCounts(); return drawn; };

  // ── Clear from workspace and Clear from RCP ──────────────────────────────────
  // Every camera row has two buttons. The eye clears the camera from this workspace only: nothing is sent,
  // so it works with every controller off, and ⌘Z puts it back. The bin clears it from its controller,
  // after a check, at once and whatever the Send mode. Clear workspace does what the eye does to every
  // camera on Camera Configuration. A camera cleared from the workspace that a later read finds on its
  // controller is listed under Not set up by Hubble (asked for Nov 21, 2026).

  // Where each camera cleared from the workspace was, as 'device\nkey'. A read that finds one again lists it
  // apart, even the read that follows one of Hubble's own sends, which would otherwise take it back in.
  const clearedFromWorkspace = new Set();
  const clearedLimit = 1024;
  const clearedId = camera => camera.device + '\n' + camera.elementKey;
  const clearBusy = camera => !!camera.jobs || !!camera.deleting || queuedSends.has(camera) || movesInFlight.has(camera);

  // A row and every copy made from it, however many copies away.
  function withCopies(rows) {
    const { children } = routeTree(), out = [], seen = new Set();
    const walk = row => { if (seen.has(row)) return; seen.add(row); out.push(row); for (const copy of children.get(row) ?? []) walk(copy); };
    for (const row of rows) walk(row);
    return out;
  }
  const cameraLabel = camera => 'camera ' + (camera.number || '') + (camera.name ? ' · ' + camera.name : '');
  function forgetRemiDrafts(camera) {
    if (!camera.elementKey) return;
    const state = remiPanels.get(camera.device);
    if (!state?.drafts) return;
    for (const [id, item] of [...state.drafts]) if (item.key === camera.elementKey) state.drafts.delete(id);
  }
  // Takes the rows, and the copies made from them, out of the workspace. Nothing is sent.
  function removeFromWorkspace(rows) {
    const gone = withCopies(rows.filter(camera => cameras.includes(camera) && !clearBusy(camera))).filter(camera => !clearBusy(camera));
    if (!gone.length) return [];
    const entries = gone.map(camera => ({ camera, index: cameras.indexOf(camera) }));
    cameras = cameras.filter(camera => !gone.includes(camera));
    for (const camera of gone) {
      countMarked.delete(camera);
      routeErrors.delete(camera.id);
      forgetRemiDrafts(camera);
      if (camera.elementKey) clearedFromWorkspace.add(clearedId(camera));
    }
    while (clearedFromWorkspace.size > clearedLimit) clearedFromWorkspace.delete(clearedFromWorkspace.values().next().value);
    routeTreeMemo = null;
    return entries;
  }
  function clearFromWorkspace(rows, sheetId) {
    const shown = rows.filter(camera => cameras.includes(camera) && !clearBusy(camera));
    const entries = removeFromWorkspace(shown);
    if (!entries.length) { if (rows.length) toast('Wait for its send to finish'); return; }
    const step = { kind: 'cleared', entries };
    recordCameraHistory(sheetId, step);
    renderCameras();
    schedulePendingSends();
    remember();
    const where = [...new Set(shown.map(camera => camera.device))];
    toast(shown.length === 1
      ? 'Camera ' + shown[0].number + ' deleted from Hubble. Nothing on ' + (where[0] && device(where[0]) ? controllerName(where[0]) : 'the devices') + ' changed · ⌘Z puts it back'
      : shown.length + ' cameras deleted from Hubble. Nothing on the devices changed · ⌘Z puts them back',
      // The toast's Undo is this sheet's own undo, for as long as clearing is still its latest step.
      { undo() { if (cameraHistory(sheetId).undo.at(-1) === step) cameraHistoryStep(sheetId, 'undo'); } });
  }
  // ⌘Z puts cleared cameras back where they were. One a read has already found again under Not set up by
  // Hubble goes back as it was before it was cleared.
  function restoreToWorkspace(entries) {
    for (const { camera, index } of [...entries].sort((a, b) => a.index - b.index)) {
      if (cameras.includes(camera)) continue;
      const found = cameras.findIndex(row => row.id === camera.id || camera.elementKey && row.device === camera.device && row.elementKey === camera.elementKey);
      if (found >= 0) cameras.splice(found, 1);
      cameras.splice(Math.min(index, cameras.length), 0, camera);
      if (camera.elementKey) clearedFromWorkspace.delete(clearedId(camera));
    }
    routeTreeMemo = null;
  }
  const historyStepBeforeClear = cameraHistoryStep;
  cameraHistoryStep = function(id, direction) {
    const history = cameraHistory(id), forward = direction === 'redo', from = history[forward ? 'redo' : 'undo'], to = history[forward ? 'undo' : 'redo'];
    const entry = from.at(-1);
    if (entry?.kind !== 'cleared') return historyStepBeforeClear(id, direction);
    if (forward) {
      const rows = entry.entries.map(item => item.camera).filter(camera => cameras.includes(camera));
      if (rows.some(clearBusy)) { toast('Wait for its send to finish'); return; }
      removeFromWorkspace(rows);
    } else restoreToWorkspace(entry.entries);
    from.pop();
    to.push(entry);
    renderCameras();
    schedulePendingSends();
    remember();
  };

  // A read that finds a cleared camera on its controller lists it under Not set up by Hubble, and one the
  // controller no longer has is forgotten.
  const mergeBeforeClear = mergeSnapshot;
  mergeSnapshot = function(snapshot) {
    mergeBeforeClear(snapshot);
    const id = snapshot?.device?.id;
    if (!clearedFromWorkspace.size || !id || !Array.isArray(snapshot.cameras)) return;
    const listed = new Set(snapshot.cameras.map(row => id + '\n' + row.elementKey));
    for (const camera of cameras) {
      if (camera.device !== id || !camera.elementKey || !clearedFromWorkspace.has(clearedId(camera))) continue;
      camera.foreign = true;
      // It is listed again because it was deleted from Hubble only, and its row says so (ui-rig.js).
      camera.removedHere = true;
      clearedFromWorkspace.delete(clearedId(camera));
    }
    for (const value of [...clearedFromWorkspace]) if (value.startsWith(id + '\n') && !listed.has(value)) clearedFromWorkspace.delete(value);
    routeTreeMemo = null;
  };
  const saveClearedFromWorkspace = () => [...clearedFromWorkspace].slice(-clearedLimit);
  function restoreClearedFromWorkspace(values) {
    clearedFromWorkspace.clear();
    for (const value of Array.isArray(values) ? values : []) if (typeof value === 'string' && value.includes('\n') && value.length <= 400) clearedFromWorkspace.add(value);
  }

  // ── Clear from RCP ──
  // What clearing a row from its controller takes with it, and what stops it now.
  function rcpClearPlan(camera) {
    const rows = withCopies([camera]), source = importedCamera(camera) ? sourceRowOf(camera) : null;
    const involved = [...new Set([camera.device, ...rows.map(row => row.device)])];
    const offline = involved.filter(id => device(id)?.online === false);
    const unread = rows.filter(row => !row.elementKey);
    const copies = rows.filter(row => row !== camera).map(row => controllerName(row.device));
    return { rows, source, offline, unread, copies };
  }
  function reviewClearFromRcp(camera) {
    if (!camera || clearBusy(camera)) return;
    // The bin on a camera marked for delete takes that back, as it always has.
    if (removalStaged(camera)) { reviewCameraDeletion(camera); return; }
    // A camera that never reached its controller has nothing to delete there.
    if (!importedCamera(camera) && camera.isNew && !camera.elementKey && !camera.createState) { clearFromWorkspace([camera], virtualSheet(tab) ?? camera.device); return; }
    const plan = rcpClearPlan(camera), where = controllerName(camera.device), copy = importedCamera(camera);
    const title = copy ? 'Clear the REMI copy of camera ' + esc(camera.number) + ' from ' + esc(where) + '?' : 'Clear camera ' + esc(camera.number) + ' from ' + esc(where) + '?';
    const lines = [];
    if (copy) lines.push(plan.source ? 'Its camera stays on ' + esc(controllerName(plan.source.device)) + '.' : 'The camera it copies isn’t in this workspace and stays where it is.');
    if (plan.copies.length) lines.push('Its REMI ' + (plan.copies.length === 1 ? 'copy' : 'copies') + ' on ' + esc([...new Set(plan.copies)].join(' and ')) + ' come' + (plan.copies.length === 1 ? 's' : '') + ' off first.');
    const blocked = plan.offline.length ? esc(plan.offline.map(controllerName).join(' and ')) + (plan.offline.length === 1 ? ' reads' : ' read') + ' Offline, so it can’t be cleared from there now. The eye clears it from the workspace without ' + (plan.offline.length === 1 ? 'it' : 'them') + '.'
      : plan.unread.length ? 'Refresh this controller first. Hubble hasn’t read where this camera sits on it.' : '';
    const detail = [camera.model && !copy ? camera.model : '', camera.model === 'Alpha-USB' ? camera.usb : camera.ip].filter(Boolean).join(' · ');
    modalLayer.innerHTML = '<section class="hc-modal" aria-labelledby="hc-clear-rcp-title"><div class="hc-modal-head"><div><h3 id="hc-clear-rcp-title">' + title + '</h3><p>It is deleted there as soon as you press Clear. Nothing waits under Not sent.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-change-item"><div><strong>' + esc(where) + ' · Camera ' + esc(camera.number) + '</strong><span class="hc-caption">Delete</span></div><div>' + esc(camera.name) + '</div>' + (detail ? '<small>' + esc(detail) + '</small>' : '') + lines.map(line => '<small>' + line + '</small>').join('') + '</div>' +
      (blocked ? '<div class="hc-change-item"><small class="hc-error-text" data-role="clear-rcp-blocked">' + blocked + '</small></div>' : '') +
      '<div class="hc-change-item"><small>This can’t be undone from Hubble.</small></div></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-clear-rcp-confirm="' + esc(camera.id) + '"' + (blocked ? ' disabled' : '') + '>Clear from ' + esc(where) + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('.hc-modal-foot [data-action="close-modal"]').focus();
  }
  // A copy comes off on the controller holding it. The ones made from it come off first.
  async function removeCopies(rows) {
    const errors = [];
    for (const copy of [...rows].reverse()) {
      if (!copy.elementKey) continue;
      try {
        const report = await moduleBridge.remiSend({ receiver: copy.device, items: [{ id: 'remove:' + copy.elementKey, kind: 'remove', key: copy.elementKey, enable: false, ...(copy.remi ? { selector: copy.remi.selector, connection: copy.remi.connection } : {}), label: copy.name }] });
        if (report.snapshot) mergeOwn(report.snapshot);
        const failed = (report.results || []).find(item => item.error);
        if (failed) errors.push(failed.error);
        if (report.refresh) await remiRefreshSheets();
      } catch (error) { errors.push(error.message || 'The REMI copy could not be removed'); }
      if (errors.length) break;
    }
    return errors;
  }
  function clearFromRcp(camera) {
    if (!camera || !cameras.includes(camera) || clearBusy(camera)) return;
    if (!moduleBridge || moduleBridge.preview) { toast(sampleRouteMessage); return; }
    const plan = rcpClearPlan(camera);
    if (plan.offline.length || plan.unread.length) return;
    delete camera.removeStaged;
    delete camera.routeDraft;
    queuedSends.add(camera);
    paintItem(camera);
    return enqueueSend(async () => {
      queuedSends.delete(camera);
      const where = controllerName(camera.device), name = 'Camera ' + camera.number;
      if (!importedCamera(camera)) {
        await removeCameras([camera]);
        routeTreeMemo = null;
        toast(cameras.includes(camera) ? name + ' was not cleared from ' + where + ': ' + (routeErrors.get(camera.id) || 'it could not be confirmed') : name + ' cleared from ' + where);
        return;
      }
      let errors;
      const source = plan.source;
      // Marked as deleting, not busy, so the read that confirms it takes the row away.
      for (const row of plan.rows) { row.deleting = true; paintItem(row); }
      if (source && source.elementKey) {
        // A copy of one of your cameras comes off by routing that camera without it and the copies made from it.
        const actual = actualRoute(source), drop = new Set(plan.rows.map(row => row.device)), tree = Object.fromEntries(Object.entries(actual.links).filter(([rcp]) => !drop.has(rcp)));
        const report = await requestRoutes([{ id: source.id, camera: source.device, key: source.elementKey, tree, expected: actual.links, copies: actual.keys }]);
        const result = report.results?.find(row => row.id === source.id);
        errors = result?.verified ? [] : [result?.error || 'its REMI copies could not be removed'];
      } else {
        errors = await removeCopies(plan.rows);
      }
      routeTreeMemo = null;
      for (const row of plan.rows) if (cameras.includes(row)) { delete row.deleting; paintItem(row); }
      renderCameras();
      remember();
      toast(errors.length ? 'The REMI copy of ' + name.toLowerCase() + ' was not cleared from ' + where + ': ' + errors[0] : 'The REMI copy of ' + name.toLowerCase() + ' cleared from ' + where);
    });
  }

  // ── Deleting a camera asks where (asked Dec 11, 2026: "deleting a camera should ask if we want to delete from the
  // device also") ──
  // A camera of the project has one bin on its row. A camera that never reached a device just leaves Hubble, and ⌘Z
  // puts it back. One that is on a device is asked about: from Hubble only, which is chosen to begin with, sends
  // nothing and can be undone; from the devices too deletes it there, with its REMI copies, at once. A REMI copy's own
  // row (By controller) keeps its eye and its bin.
  function reviewDeleteCamera(camera) {
    if (!camera || clearBusy(camera)) return;
    if (removalStaged(camera)) { reviewCameraDeletion(camera); return; }
    if (importedCamera(camera)) { reviewClearFromRcp(camera); return; }
    if (camera.isNew && !camera.elementKey && !camera.createState) { clearFromWorkspace([camera], virtualSheet(tab) ?? camera.device); return; }
    const plan = rcpClearPlan(camera), where = controllerName(camera.device), copies = [...new Set(plan.copies)], number = esc(camera.number);
    const everywhere = esc(where) + (copies.length ? ', with its REMI ' + (copies.length === 1 ? 'copy' : 'copies') + ' on ' + esc(copies.length === 1 ? copies[0] : copies.slice(0, -1).join(', ') + ' and ' + copies.at(-1)) : '');
    const blocked = plan.offline.length ? esc(plan.offline.map(controllerName).join(' and ')) + (plan.offline.length === 1 ? ' reads' : ' read') + ' Offline, so it can’t be deleted from there now.'
      : plan.unread.length ? 'Refresh all first. Hubble hasn’t read where this camera sits on ' + esc(where) + '.' : !moduleBridge || moduleBridge.preview ? 'Hubble is not connected to the devices.' : '';
    const choice = (value, checked, heading, text, off) => '<label class="hc-project-choice" data-hubble-choice><input data-hubble-radio type="radio" name="hc-delete-camera" value="' + value + '"' + (checked ? ' checked' : '') + (off ? ' disabled' : '') + '><span><span data-hubble-choice-title>' + heading + '</span><span data-hubble-choice-text>' + text + '</span></span></label>';
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review hc-delete-camera" aria-label="Delete camera ' + number + '"><div class="hc-modal-head"><div><h3>Delete camera ' + number + (camera.name ? ' · ' + esc(camera.name) : '') + '?</h3><p>It is on ' + everywhere + '.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-device-clear-what"><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-label="Where to delete it">' +
      choice('hubble', true, 'Delete from Hubble only', 'It stays on ' + everywhere + ', and is listed under Not set up by Hubble. Nothing is sent, and ⌘Z puts it back.') +
      choice('devices', false, 'Delete from the devices too', blocked || 'It is deleted from ' + everywhere + ' as soon as you press Delete. Nothing waits under Not sent, and it can’t be undone from Hubble.', !!blocked) + '</div></div></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-delete-camera" data-camera="' + esc(camera.id) + '">Delete from Hubble</button></div></section>';
    openPageDialog();
    icons();
  }
  // The dialog's button says what it will do, and is the danger button only when it deletes on the devices.
  root.addEventListener('change', event => {
    if (event.target?.name !== 'hc-delete-camera') return;
    const button = modalLayer.querySelector('[data-action="confirm-delete-camera"]'), devicesToo = event.target.value === 'devices';
    if (!button) return;
    button.className = devicesToo ? 'hc-danger hc-danger-solid' : 'hc-primary';
    button.setAttribute('data-hubble-button', devicesToo ? 'danger' : 'main');
    button.textContent = devicesToo ? 'Delete from the devices' : 'Delete from Hubble';
  });
  function confirmDeleteCamera(camera) {
    const devicesToo = modalLayer.querySelector('input[name="hc-delete-camera"]:checked')?.value === 'devices';
    closePageDialog();
    if (!camera || !cameras.includes(camera)) return;
    if (devicesToo) void clearFromRcp(camera);
    else clearFromWorkspace([camera], virtualSheet(tab) ?? camera.device);
  }

  // The toolbar's Clear workspace is only there when there is something to clear.
  function paintClearWorkspace() {
    const button = root.querySelector('[data-action="clear-workspace"]');
    if (button) button.disabled = !assignmentRows().some(camera => !clearBusy(camera));
  }
  const renderBeforeClear = renderCameras;
  renderCameras = function(...args) { const drawn = renderBeforeClear(...args); paintClearWorkspace(); return drawn; };

  root.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (!button || button.disabled) return;
    const data = button.dataset, row = id => cameras.find(camera => camera.id === id);
    if (data.action === 'clear-workspace-row' && row(data.clearRow)) {
      const sheet = button.closest('table[data-camera-device]')?.dataset.cameraDevice ?? virtualSheet(tab) ?? row(data.clearRow).device;
      clearFromWorkspace([row(data.clearRow)], sheet);
    }
    else if (data.action === 'clear-rcp-row' && row(data.clearRow)) reviewClearFromRcp(row(data.clearRow));
    else if (data.action === 'delete-camera-row' && row(data.clearRow)) reviewDeleteCamera(row(data.clearRow));
    else if (data.action === 'confirm-delete-camera') confirmDeleteCamera(row(data.camera));
    else if (data.clearRcpConfirm) { closePageDialog(); void clearFromRcp(row(data.clearRcpConfirm)); }
    else if (data.action === 'clear-workspace') clearFromWorkspace(assignmentRows(), cameraSetupSheet);
  });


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
    if (changed) remember();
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

  // Saved devices, kept with the workspace's configuration so they go into its exports. They hold every
  // controller ever added. Discover checks the ones that aren't in the list before anything else and lists
  // them straight away. Camera logins moved to the Defaults tab in 0.1.105 (ui-defaults.js).
  let savedDevices = null, savedScan = null, savedPopover = null;
  const savedKey = serial => String(serial ?? '').toUpperCase();
  const savedSerial = serial => /^CY-[A-Z0-9-]+$/i.test(String(serial ?? '')) && String(serial).length <= 64;
  const shortText = value => String(value ?? '').slice(0, 160);

  function restoreSavedLists(plan) {
    // A workspace saved before Saved devices existed starts from the devices in it.
    savedDevices = Array.isArray(plan?.savedDevices) ? plan.savedDevices.filter(item => savedSerial(item.serial)).map(item => ({ serial: item.serial, kind: item.kind, base: item.base, address: item.address })) : null;
  }
  // Every device in the list is on the saved list, by serial, with its addresses. Its name isn't
  // kept: a device is named for the job it is on, and that changes from one job to the next.
  function savedDeviceList() {
    const list = (savedDevices ?? []).filter(item => savedSerial(item.serial)).map(item => ({ ...item }));
    for (const d of devices) {
      if (!savedSerial(d.serial)) continue;
      const entry = { serial: String(d.serial), kind: String(d.kind || '').slice(0, 32), base: ipv4(d.base || '') ? d.base : '', address: ipv4(d.address || '') ? d.address : '' };
      if (!entry.base && !entry.address) continue;
      const at = list.findIndex(item => savedKey(item.serial) === savedKey(d.serial));
      if (at >= 0) list[at] = entry; else list.push(entry);
    }
    const managed = new Set(devices.map(d => savedKey(d.serial)));
    while (list.length > 256) { const oldest = list.findIndex(item => !managed.has(savedKey(item.serial))); if (oldest < 0) break; list.splice(oldest, 1); }
    savedDevices = list;
    return list.map(item => ({ serial: item.serial, kind: item.kind, base: item.base, address: item.address }));
  }
  const savedNotInList = () => savedDeviceList().filter(item => !devices.some(d => savedKey(d.serial) === savedKey(item.serial)));

  // ----- Saved devices -----
  function savedDevicesButton() { return '<button type="button" class="hc-saved-devices-button" data-hubble-button="quiet" data-hubble-key="saved-devices" data-hubble-count="0" data-action="toggle-saved-devices">' + icon('bookmark') + 'Saved devices</button>'; }
  function paintSavedDevicesButton() { setAttr(action('toggle-saved-devices'), 'data-hubble-count', savedDeviceList().length); }
  function savedDevicesMarkup() {
    const managed = new Set(devices.map(d => savedKey(d.serial)));
    const checks = new Map(savedSearchRows().map(row => [savedKey(row.item.serial), row]));
    const checkText = row => !row ? '' : row.candidate ? 'Found · add it on the sheet' : { checking: 'Checking…', missing: 'Didn’t answer', found: 'Found' }[row.state] ?? '';
    const rows = savedDeviceList().map(item => {
      const inList = managed.has(savedKey(item.serial)), name = item.serial, check = inList ? null : checks.get(savedKey(item.serial));
      return '<tr data-saved-device="' + esc(item.serial) + '"' + (check ? ' data-saved-state="' + esc(check.candidate ? 'found' : check.state) + '"' : '') + '><td>' + esc(item.serial) + '</td><td data-hubble-table-cell="secondary">' + esc(item.kind) + '</td><td data-hubble-table-cell="secondary">' + esc(item.address || item.base) + '</td>' +
        '<td data-hubble-table-cell="secondary" data-saved-check>' + (inList ? 'In this sheet' : esc(checkText(check))) + '</td>' +
        '<td class="hc-list-remove"><button type="button" class="hc-row-remove-button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="forget:' + esc(item.serial) + '" data-action="forget-saved-device" data-serial="' + esc(item.serial) + '" aria-label="Forget ' + esc(name) + '" data-hubble-tip="' + (inList ? 'Remove ' + esc(name) + ' from the sheet first' : 'Forget ' + esc(name) + '. Nothing changes on the device.') + '"' + (inList ? ' disabled' : '') + '>' + icon('trash-2') + '</button></td></tr>';
    }).join('');
    return '<strong data-hubble-popover-title>Saved devices</strong>' +
      '<span data-hubble-popover-text>Every device you add is saved here by its serial. Discover checks these first, whichever network you pick. One that answers is listed on the sheet to add; one that doesn’t stays here.</span>' +
      '<table data-hubble-table class="hc-list-table" aria-label="Saved devices"><thead><tr><th scope="col">Serial</th><th scope="col">Type</th><th scope="col">Address</th><th scope="col">Check</th><th scope="col"><span class="hc-visually-hidden">Forget</span></th></tr></thead><tbody>' + (rows || '<tr data-hubble-table-empty><td colspan="5">No saved devices yet. Every device you add is saved here.</td></tr>') + '</tbody></table>' +
      '<span data-hubble-popover-text>Forget removes a device from this list only. Nothing changes on the device.</span>';
  }
  function forgetSavedDevice(serial) {
    if (devices.some(d => savedKey(d.serial) === savedKey(serial))) return;
    savedDevices = savedDeviceList().filter(item => savedKey(item.serial) !== savedKey(serial));
    renderSavedPopover();
    renderDeviceSheet();
    paintSavedDevicesButton();
    remember();
  }
  // The saved devices a search lists first, each with how its check went.
  function savedSearchRows() {
    if (!savedScan) return [];
    return savedNotInList().map(item => {
      const candidate = results.find(found => savedKey(found.serial) === savedKey(item.serial));
      const reported = savedScan.checks.get(savedKey(item.serial));
      const state = candidate ? 'found' : reported === 'missing' ? 'missing' : savedScan.state === 'scanning' ? 'checking' : reported === 'found' ? 'found' : 'unchecked';
      return { item, candidate, state };
    });
  }
  function savedSearchRowMarkup({ item, candidate, state }, span) {
    // A saved device that answers shows the name it has now.
    const name = candidate?.name || item.serial, address = candidate ? candidate.base || candidate.address : item.address || item.base;
    const status = state === 'found' ? '<span data-hubble-tag data-tone="healthy">Found</span>' : '<span class="hc-muted">' + (state === 'checking' ? 'Checking…' : state === 'missing' ? 'Not found' : 'Not checked') + '</span>';
    // Use as… too, as beside any found device: a saved box can go on a camera, or take another's place (0.6.16).
    const last = state === 'found' && candidate ? '<button type="button" class="hc-primary hc-add-found" data-hubble-button="other" data-action="add-found-device" data-id="' + esc(candidate.id) + '" aria-label="Add ' + esc(name) + '"' + (deviceAddBusy ? ' disabled' : '') + '>' + icon('plus') + 'Add</button>' + addAndClearButton(candidate) + blankUseAs(candidate)
      : state === 'missing' ? '<span class="hc-muted">Didn’t answer · stays on the saved list</span>' : '';
    return '<tr class="hc-device-found hc-device-saved" data-device-found="' + esc(candidate?.id ?? item.serial) + '" data-device-saved="' + esc(item.serial) + '" data-saved-state="' + state + '"><td' + deviceFrozen({ id: 'row' }) + '><span class="hc-muted" data-hubble-tip="Saved device">' + icon('bookmark') + '</span></td><td' + deviceFrozen({ id: 'name' }) + '>' + (candidate ? esc(name) : '<span class="hc-muted">Saved device</span>') + '</td><td' + deviceFrozen({ id: 'remove' }) + '></td><td><span class="hc-muted">' + esc(item.kind) + '</span></td><td><span class="hc-mono hc-muted">' + esc(item.serial) + '</span></td><td>' + status + '</td><td><span class="hc-mono hc-muted">' + esc(address) + '</span></td><td colspan="' + span + '">' + last + '</td></tr>';
  }
  const startLiveScanBeforeSaved = startLiveScan;
  startLiveScan = function() {
    const range = $('scan-range').value === 'custom' ? $('custom-range').value.trim() : $('scan-range').value;
    // Saved devices says Checking at once, before the first word back from the search.
    if (range) { savedScan = { id: '', state: 'scanning', checks: new Map() }; renderSavedPopover(); }
    return startLiveScanBeforeSaved();
  };
  const applyLiveStateBeforeSaved = applyLiveState;
  applyLiveState = function(values) {
    const scan = values?.discovery;
    let changed = false;
    if (scan && Array.isArray(scan.saved)) {
      const next = { id: scan.id, state: scan.state, checks: new Map(scan.saved.map(item => [savedKey(item.serial), item.state])) };
      changed = JSON.stringify([savedScan?.id, savedScan?.state, [...(savedScan?.checks ?? [])]]) !== JSON.stringify([next.id, next.state, [...next.checks]]);
      savedScan = next;
    }
    const applied = applyLiveStateBeforeSaved(values);
    // Saved devices, open, says how each check is going.
    if (changed) renderSavedPopover();
    return applied;
  };

  // ----- The Saved devices pop-up: Hubble's popover under its button -----
  function renderSavedPopover() {
    if (!savedPopover?.isOpen()) return;
    const body = savedPopover.body, focused = document.activeElement, key = body.contains(focused) ? focused.dataset.hubbleKey : '';
    const markup = savedDevicesMarkup();
    if (body.dataset.painted === markup) return;
    body.innerHTML = markup;
    body.dataset.painted = markup;
    icons();
    if (key) [...body.querySelectorAll('[data-hubble-key]')].find(element => element.dataset.hubbleKey === key)?.focus({ preventScroll: true });
  }
  const initializeBeforeSavedLists = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() {
    initializeBeforeSavedLists();
    action('stop-scan')?.insertAdjacentHTML('afterend', savedDevicesButton());
    const body = document.createElement('div');
    body.className = 'hc-list-popover';
    body.dataset.role = 'saved-devices';
    savedPopover = Object.assign(mountPopover({ anchor: action('toggle-saved-devices'), body, label: 'Saved devices', onOpen: () => { delete body.dataset.painted; renderSavedPopover(); } }), { body });
    // A popover's width is the page's to set (Hubble's is 260px): Saved devices is a table as wide as it was before the kit.
    savedPopover.element.style.width = 'min(640px, calc(100vw - 16px))';
    paintSavedDevicesButton();
    icons();
  };
  const renderLansBeforeSavedLists = renderLans;
  // Live updates redraw the sheet often, so the device list follows them.
  renderLans = function(...args) { const drawn = renderLansBeforeSavedLists(...args); paintSavedDevicesButton(); renderSavedPopover(); return drawn; };

  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="forget-saved-device"]');
    if (button) forgetSavedDevice(button.dataset.serial);
  });

  // ── Defaults ───────────────────────────────────────────────────────────────
  // One tab for what a new device or camera is called and where it is (asked for Nov 21, 2026): a name
  // and LAN IP pattern for RCPs, RIOs and Gateways, a camera name and IP pattern, and a row per camera
  // model with the type %type% puts in its name, its own IP pattern if it needs one, and its login.
  // It replaced the Camera logins pop-up. RCPs, RIOs and Gateways are numbered separately, so there can
  // be an RCP 1 and a RIO 1, and numbers can have gaps. A device's number is saved on the device.
  // Patterns are read by defaults-model.ts, which the worker shares. A name or address only changes
  // while it still matches what its pattern made, so anything typed over by hand stays.
  let defaults = initialDefaults();
  // One row per camera model: { model, type, ip, login, password }, saved as the plan's cameraLogins.
  let cameraTypes = [];
  let defaultsPanel = null;
  // The cameras listed by Rename cameras to this pattern, and the last rename, which Undo takes back.
  let cameraRenames = [], cameraRenamesDone = null;
  // Cameras whose number was typed. Choosing a RIO as their Source leaves that number alone.
  const typedCameraNumbers = new Set();
  const defaultsText = value => String(value ?? '').slice(0, 160);
  const kindSingular = { RCP: 'RCP', RIO: 'RIO', Gateway: 'Gateway' };
  const kindPlural = { RCP: 'RCPs', RIO: 'RIOs', Gateway: 'Gateways' };
  // A device's kind as Defaults groups it. One Hubble can't place has its own numbers and no defaults.
  const kindOf = d => deviceKinds.includes(d?.kind) ? d.kind : String(d?.kind || 'Other');
  const kindRank = kind => { const index = deviceKinds.indexOf(kind); return index < 0 ? deviceKinds.length : index; };
  const kindDefaults = d => defaults.devices[kindOf(d)] ?? null;

  function restoreDefaults(plan) {
    try { defaults = validateDefaults(plan?.defaults) ?? initialDefaults(); } catch { defaults = initialDefaults(); }
    cameraTypes = Array.isArray(plan?.cameraLogins) ? plan.cameraLogins.slice(0, 128).map(item => ({ model: defaultsText(item.model), type: defaultsText(item.type), ip: defaultsText(item.ip), login: defaultsText(item.login), password: defaultsText(item.password) })) : [];
    renderDefaults();
  }
  const restoreSavedListsBeforeDefaults = restoreSavedLists;
  restoreSavedLists = function(plan) { restoreSavedListsBeforeDefaults(plan); restoreDefaults(plan); };
  function savedDefaults() { return JSON.parse(JSON.stringify(defaults)); }
  function savedCameraLogins() {
    return cameraTypes.slice(0, 128).map(item => ({ model: item.model, login: item.login, password: item.password, ...(item.type ? { type: item.type } : {}), ...(item.ip ? { ip: item.ip } : {}) }));
  }

  // ----- Device numbers -----
  function numberTaken(d, number, kind = kindOf(d)) { return devices.find(other => other !== d && kindOf(other) === kind && deviceNumber(other.number) === number) ?? null; }
  // Kinds in their own order, then by number, so every list of devices follows the Devices sheet.
  function numberOrder() {
    return orderedDevices().map((d, index) => ({ d, index })).sort((a, b) => kindRank(kindOf(a.d)) - kindRank(kindOf(b.d)) || kindOf(a.d).localeCompare(kindOf(b.d)) ||
      (deviceNumber(a.d.number) ?? highestNumber + 1) - (deviceNumber(b.d.number) ?? highestNumber + 1) || a.index - b.index).map(entry => entry.d.id);
  }
  // Every device has a number. One saved before numbers existed keeps the number in its name when that is
  // free ("Cam 12" is RIO 12, "Cam 6 Tally" RIO 6), and one with none, like a device just added, takes the
  // next number after the highest of its kind. A number two devices share stays with the first.
  function ensureDeviceNumbers() {
    const list = orderedDevices(), used = new Map(), key = (kind, number) => kind + ':' + number;
    let changed = false;
    for (const d of list) {
      const number = deviceNumber(d.number);
      if (number !== null && !used.has(key(kindOf(d), number))) used.set(key(kindOf(d), number), d);
      if (number !== null && d.number !== number) d.number = number;
    }
    const waiting = list.filter(d => used.get(key(kindOf(d), deviceNumber(d.number))) !== d);
    for (const d of waiting) {
      const kind = kindOf(d), named = d.name && d.name !== d.serial ? numberFromName(kindDefaults(d)?.name, d.name) ?? firstNumberIn(d.name) : null;
      if (named !== null && !used.has(key(kind, named))) { d.number = named; used.set(key(kind, named), d); changed = true; }
    }
    for (const d of waiting) {
      const kind = kindOf(d);
      if (used.get(key(kind, deviceNumber(d.number))) === d) continue;
      let number = Math.max(0, ...[...used.values()].filter(other => kindOf(other) === kind).map(other => deviceNumber(other.number) ?? 0)) + 1;
      while (used.has(key(kind, number)) && number < highestNumber) number++;
      d.number = number;
      used.set(key(kind, number), d);
      changed = true;
    }
    return changed;
  }
  // Number order is the list's own order, shown as a sort on #.
  function orderByNumber() { deviceOrder = numberOrder(); deviceSheet.sort = { field: 'row', direction: 'asc' }; }
  let orderByNumberAfterRestore = false;
  const renderLansBeforeDefaults = renderLans;
  renderLans = function(...args) {
    // A device that has just come in, or a workspace saved before numbers, is put in its place by number.
    if (ensureDeviceNumbers()) { orderByNumber(); orderByNumberAfterRestore = true; }
    return renderLansBeforeDefaults(...args);
  };
  // A workspace saved before numbers brings back its old order and sort after its devices are read, so the
  // numbers given out then put the list in number order again.
  const restoreBeforeDefaults = restore;
  restore = function(...args) {
    const restored = restoreBeforeDefaults(...args);
    if (orderByNumberAfterRestore) { orderByNumberAfterRestore = false; orderByNumber(); renderLans(); }
    return restored;
  };

  // ----- Device names and LAN IPs -----
  function deviceDefaultName(d, number = deviceNumber(d.number)) {
    const pattern = kindDefaults(d)?.name;
    return pattern && number !== null ? fillName(pattern, { number }) : '';
  }
  function deviceDefaultAddress(d, number = deviceNumber(d.number)) {
    const pattern = kindDefaults(d)?.lan;
    return pattern && number !== null ? fillAddress(pattern, number) : { address: '', problem: '' };
  }
  // A name or LAN IP follows the defaults while it is still what its pattern made from the old number.
  const deviceNameFollows = (d, number) => d.name === d.serial || (!!deviceDefaultName(d, number) && d.name === deviceDefaultName(d, number));
  function deviceLanFollows(d, number) {
    const row = deviceNetwork(d).lan[0];
    if (!row) return true;
    const { address } = deviceDefaultAddress(d, number);
    return !!address && plainAddress(row.planned) === address;
  }
  // The LAN IP the device's number makes goes in as an address change, which waits under Not sent.
  function stageDefaultLan(d) {
    const { address, problem } = deviceDefaultAddress(d);
    if (problem) { toast(d.name + ': ' + problem + '. Its LAN IP is left as it is.'); return; }
    if (!address) return;
    const row = deviceNetwork(d).lan[0];
    if (row && plainAddress(row.planned) === address) return;
    commitDeviceCell(d.id, 'lan1', address + '/' + (kindDefaults(d)?.mask || maskOf(row?.current, '16')));
  }
  // A box added to Devices keeps the name it came with, its serial, until it is named (asked Dec 11, 2026: "add RCPs on
  // here without auto assigning them a name"). Its first naming is where Defaults come in: a number typed in #, or a
  // name that fits the pattern, gives it the name and the LAN IP that number makes.
  const deviceUnnamed = d => String(d.name ?? '').trim() === String(d.serial ?? '').trim();
  function renumberDevice(d, number, keepName = false, first = !keepName && deviceUnnamed(d)) {
    const previous = deviceNumber(d.number), nameFollows = !keepName && (first || deviceNameFollows(d, previous)), lanFollows = first || deviceLanFollows(d, previous);
    d.number = number;
    if (nameFollows) d.name = deviceDefaultName(d) || d.name;
    if (lanFollows) stageDefaultLan(d);
    orderByNumber();
    syncFilter();
    renderLans();
    renderCameras();
    remember();
  }
  // # takes a number now, not a place in the list. A name that fits its pattern ("Cam 20") renumbers too.
  const commitDeviceCellBeforeDefaults = commitDeviceCell;
  commitDeviceCell = function(id, field, raw) {
    const d = device(id);
    if (!d || (field !== 'row' && field !== 'name')) return commitDeviceCellBeforeDefaults(id, field, raw);
    const kind = kindOf(d), label = kindSingular[kind] ?? kind;
    if (field === 'row') {
      const value = String(raw).trim(), number = /^\d{1,3}$/.test(value) ? Number(value) : NaN;
      if (!Number.isInteger(number) || number < 1) { refuseDeviceCell(id, field, raw, 'Enter a number from 1 to ' + highestNumber); return; }
      // Its own number typed on a box that has no name yet names it.
      if (number === deviceNumber(d.number) && !deviceUnnamed(d)) { renderLans(); return; }
      const other = numberTaken(d, number);
      if (other) { refuseDeviceCell(id, field, raw, label + ' ' + number + ' is already ' + other.name); return; }
      renumberDevice(d, number);
      return;
    }
    const before = d.name, first = deviceUnnamed(d);
    commitDeviceCellBeforeDefaults(id, field, raw);
    if (d.name === before) return;
    const number = numberFromName(kindDefaults(d)?.name, d.name);
    if (number === null) return;
    if (number === deviceNumber(d.number)) { if (first) { stageDefaultLan(d); renderLans(); remember(); } return; }
    const other = numberTaken(d, number);
    if (other) { toast(label + ' ' + number + ' is already ' + other.name + ', so ' + d.name + ' stays ' + label + ' ' + d.number); return; }
    renumberDevice(d, number, true, first);
  };
  // A device added by hand takes the next number of its kind, so the sheet can list it, and nothing else: it keeps the
  // name it came with and its addresses until it is named (until 0.9.0 it took Defaults' name and LAN IP as it was
  // added). This runs after Add and clear… has cleared a box (ui-box-clear.js).
  const addBeforeDefaults = addLiveResults;
  addLiveResults = async function() {
    const before = new Set(devices.map(d => d.id));
    await addBeforeDefaults();
    const added = devices.filter(d => !before.has(d.id));
    if (!added.length) return;
    ensureDeviceNumbers();
    orderByNumber();
    syncFilter();
    renderLans();
    renderCameras();
    remember();
  };
  // What the Devices sheet says above each kind's rows.
  function deviceSectionNote(kind) {
    const row = defaults.devices[kind];
    if (!row) return 'No defaults';
    const parts = [row.name ? 'Name ' + row.name : '', row.lan ? 'LAN IP ' + row.lan : 'no default LAN IP'].filter(Boolean);
    return parts.join(' · ');
  }

  // ----- Cameras -----
  const usbCamera = model => model === 'Alpha-USB';
  const cameraTypeRow = model => { const key = String(model ?? ''); return key && key !== 'Choose model…' ? cameraTypes.find(item => item.model === key) ?? null : null; };
  // What %type% puts in a camera's name: its model's type, otherwise the model itself.
  function cameraTypeLabel(model) {
    const row = cameraTypeRow(model), key = String(model ?? '');
    return row?.type || (key && key !== 'Choose model…' ? key : 'Camera');
  }
  function cameraDefaultName(model, number) {
    const pattern = defaults.camera.name;
    return pattern ? fillName(pattern, { number, type: cameraTypeLabel(model) }) : 'Camera ' + number;
  }
  // None in a model's Camera IP means its cameras have no address, such as a virtual camera (Nov 24, 2026).
  const noCameraIp = value => /^none$/i.test(String(value ?? '').trim());
  const modelHasNoIp = model => noCameraIp(cameraTypeRow(model)?.ip);
  function cameraDefaultIp(model, number) {
    if (usbCamera(model) || modelHasNoIp(model)) return '';
    const pattern = cameraTypeRow(model)?.ip || defaults.camera.ip, value = Number(number);
    return pattern && Number.isInteger(value) ? fillAddress(pattern, value).address : '';
  }
  // "Camera 7" is what new cameras were called before Defaults, so it counts as following them too.
  const cameraNameFollows = camera => !camera.name || camera.name === cameraDefaultName(camera.model, camera.number) || camera.name === 'Camera ' + camera.number;
  const cameraIpFollows = camera => !camera.ip || camera.ip === cameraDefaultIp(camera.model, camera.number);
  /** Fills a camera's Username and Password from its model's row. A USB camera has neither. */
  function applyCameraLogin(camera, fields) {
    if (!camera || usbCamera(camera.model)) return false;
    const row = cameraTypeRow(camera.model);
    if (!row) return false;
    // None in a model's Username means its cameras have none, where an empty box takes the Username above.
    const values = { login: noCameraIp(row.login) ? '' : row.login || defaults.camera.login, password: row.password };
    for (const field of ['login', 'password']) {
      camera[field] = values[field];
      camera.dirty?.add(field);
      if (fields && !fields.includes(field)) fields.push(field);
    }
    return true;
  }
  // The number a camera added to this RIO takes: the RIO's own, if nothing on the RIO has it yet.
  function rioCameraNumber(deviceId, except = null) {
    const d = device(deviceId);
    if (!d || kindOf(d) !== 'RIO' || !defaults.camera.rioNumber) return null;
    const number = deviceNumber(d.number);
    return number !== null && !cameras.some(camera => camera !== except && camera.device === deviceId && Number(camera.number) === number) ? number : null;
  }
  /** A new camera row's name, address and login. Its number is already set. */
  function applyCameraDefaults(row) {
    row.name = cameraDefaultName(row.model, row.number);
    if (!usbCamera(row.model)) {
      row.ip = cameraDefaultIp(row.model, row.number) || row.ip;
      if (defaults.camera.login) row.login = defaults.camera.login;
    }
    applyCameraLogin(row);
  }
  // A model or number change carries the name and address along while they still follow the defaults.
  const stageCellBeforeDefaults = stageCell;
  stageCell = function(item, field, value, isLan) {
    if (isLan || (field !== 'model' && field !== 'number') || importedCamera(item) || item.foreign) return stageCellBeforeDefaults(item, field, value, isLan);
    const nameFollows = cameraNameFollows(item), ipFollows = cameraIpFollows(item);
    const fields = stageCellBeforeDefaults(item, field, value, isLan);
    if (!fields.length) return fields;
    if (field === 'number') typedCameraNumbers.add(item.id);
    if (field === 'model') applyCameraLogin(item, fields);
    const put = (key, next) => { if (!next || next === item[key]) return; item[key] = next; item.dirty?.add(key); if (!fields.includes(key)) fields.push(key); };
    if (nameFollows) put('name', cameraDefaultName(item.model, item.number));
    if (ipFollows) put('ip', cameraDefaultIp(item.model, item.number));
    // A model with no address takes away the one that came from Defaults.
    if (ipFollows && field === 'model' && modelHasNoIp(item.model) && item.ip) { item.ip = ''; item.dirty?.add('ip'); if (!fields.includes('ip')) fields.push('ip'); }
    return fields;
  };
  // A camera made on Camera Configuration has no controller until its Source is chosen. Choosing a RIO
  // gives it the RIO's number, unless its number, name or address was typed.
  const applyWantedRouteBeforeDefaults = applyWantedRoute;
  applyWantedRoute = function(camera, wanted) {
    const from = camera.device, nameFollows = cameraNameFollows(camera), ipFollows = cameraIpFollows(camera);
    applyWantedRouteBeforeDefaults(camera, wanted);
    if (camera.device === from || camera.elementKey || importedCamera(camera) || camera.foreign || typedCameraNumbers.has(camera.id) || !nameFollows || !ipFollows) return;
    const number = rioCameraNumber(camera.device, camera);
    if (number === null || String(number) === String(camera.number)) return;
    camera.number = String(number);
    camera.dirty?.add('number');
    camera.name = cameraDefaultName(camera.model, camera.number);
    camera.dirty?.add('name');
    const ip = cameraDefaultIp(camera.model, camera.number);
    if (ip) { camera.ip = ip; camera.dirty?.add('ip'); }
  };

  // ----- The Defaults tab -----
  const code = value => '<code class="hc-defaults-code">' + esc(value) + '</code>';
  const chip = (token, target = '') => '<button data-hubble-button="quiet" data-hubble-key="insert-wildcard:' + esc(token) + '" type="button" class="hc-defaults-chip" data-action="insert-wildcard" data-insert="' + esc(token) + '"' + (target ? ' data-target="' + esc(target) + '"' : '') + ' aria-label="Insert ' + esc(token) + '">+ ' + esc(token) + '</button>';
  // A box on its own, outside the tables, is Hubble's field. The tables' cells are Hubble's sheet (ui-defaults-grid.js).
  function defaultsInput(key, value, label, { placeholder = '', mono = true, pattern = false, problem = '', width = '', disabled = false } = {}) {
    return '<input class="' + (mono ? 'hc-mono' : '') + (problem ? ' hc-defaults-invalid' : '') + '" data-hubble-field data-hubble-key="defaults:' + esc(key) + '" data-defaults-field="' + esc(key) + '"' + (pattern ? ' data-pattern' : '') + ' value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" aria-label="' + esc(label) + '"' +
      (problem ? ' aria-invalid="true" data-hubble-tip="' + esc(problem) + '"' : '') + (width ? ' style="width:' + width + '"' : '') + (disabled ? ' disabled' : '') + ' maxlength="160" spellcheck="false" autocomplete="off">';
  }
  // A model row's Camera model is a choice of Hubble's sheet: every model, less those another row already has.
  function typeModelChoices(current) {
    const taken = new Set(cameraTypes.map(item => item.model).filter(model => model && model !== current));
    const list = everyModelChoice().filter(option => !taken.has(option.value)).map(option => ({ value: option.value, label: option.label, ...(option.group ? { group: option.group } : {}) }));
    return current && !list.some(option => option.value === current) ? [{ value: current, label: current }, ...list] : list;
  }
  // What is wrong with each pattern, said under its table. The line keeps its height so nothing moves.
  function defaultsProblems() {
    const devicesFound = [], camerasFound = [];
    for (const kind of deviceKinds) {
      const row = defaults.devices[kind], problem = addressPatternProblem(row.lan);
      if (problem) devicesFound.push({ key: 'device:' + kind + ':lan', text: kindPlural[kind] + ' LAN IP: ' + problem });
      if (row.name && !/%number%/i.test(row.name)) devicesFound.push({ key: 'device:' + kind + ':name', text: kindPlural[kind] + ' name has no %number%, so every one gets the same name', warning: true });
    }
    const ip = addressPatternProblem(defaults.camera.ip);
    if (ip) camerasFound.push({ key: 'camera:ip', text: 'Camera IP: ' + ip });
    if (defaults.camera.name && !/%number%/i.test(defaults.camera.name)) camerasFound.push({ key: 'camera:name', text: 'Camera name has no %number%, so cameras get the same name', warning: true });
    // An empty name box looks like one with nothing to do, but it names cameras Camera 1, Camera 2 (Dec 4, 2026).
    if (!defaults.camera.name && cameraTypes.some(row => row.type)) camerasFound.push({ key: 'camera:name', text: 'Camera name is empty, so cameras are named Camera 1, Camera 2 and so on, and no model’s %type% is used', warning: true });
    cameraTypes.forEach((row, index) => { const problem = noCameraIp(row.ip) || usbCamera(row.model) ? '' : addressPatternProblem(row.ip); if (problem) camerasFound.push({ key: 'type:' + index + ':ip', text: (row.model || 'Row ' + (index + 1)) + ' camera IP: ' + problem }); });
    return { devices: devicesFound, cameras: camerasFound };
  }
  const problemFor = (list, key) => list.find(item => item.key === key && !item.warning)?.text ?? '';
  const problemLine = (list, role) => '<p class="hc-defaults-problem" data-role="' + role + '" aria-live="polite">' + list.map(item => '<span class="' + (item.warning ? 'hc-defaults-warning' : 'hc-error-text') + '">' + esc(item.text) + '</span>').join('') + '</p>';
  function defaultsMarkup() {
    const problems = defaultsProblems();
    // Each table is a sheet Hubble draws (ui-defaults-grid.js): a cell holds its value as text, or the words for what an
    // empty one means in quieter text, and Hubble's editor opens over it to type in.
    const deviceRows = deviceKinds.map(kind => '<tr data-defaults-kind="' + kind + '">' + ['type', 'name', 'lan', 'mask'].map(column => defaultsCellMarkup('devices', kind, column)).join('') + '</tr>').join('');
    const typeRows = cameraTypes.map((row, index) => {
      const named = row.model || 'row ' + (index + 1), id = cameraTypeId(row);
      return '<tr data-defaults-type="' + index + '">' + ['model', 'type', 'ip', 'login', 'password'].map(column => defaultsCellMarkup('types', id, column)).join('') +
        '<td class="hc-defaults-remove"><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-camera-type:' + index + '" type="button" class="hc-row-remove-button" data-action="remove-camera-type" data-index="' + index + '" aria-label="Remove the row for ' + esc(named) + '" data-hubble-tip="Remove this row. Cameras already set up keep their names, addresses and logins.">' + icon('trash-2') + '</button></td></tr>';
    }).join('');
    const field = (key, value, label, under, options = {}, after = '') => '<label class="hc-defaults-field"><span>' + esc(label) + '</span>' + defaultsInput(key, value, label, options) + '<span class="hc-defaults-under">' + under + '</span>' + after + '</label>';
    const renameButton = '<span class="hc-defaults-under"><button data-hubble-button="quiet" data-hubble-key="review-camera-renames" type="button" class="hc-defaults-chip hc-defaults-rename" data-action="review-camera-renames">Rename cameras to this pattern…</button></span>';
    return '<div class="hc-defaults cv-work">' +
      '<p class="hc-defaults-intro">Type a wildcard between % signs, or click a <b>+</b> button to put one where the cursor is. ' + code('%number%') + ' is the device or camera number, and ' + code('%type%') + ' is the camera type. ' +
      'In an address, ' + code('%number%') + ' and the digits next to it always make three digits: ' + code('10.20.101.1%number%') + ' gives RIO 5 the address 10.20.101.105 and RIO 21 the address 10.20.101.121, and ' + code('10.20.101.%number%') + ' gives RIO 21 10.20.101.21. ' +
      'A name or address that came from here follows its device or camera to a new number. One you typed yourself is never replaced.</p>' +
      '<section class="hc-defaults-section" aria-labelledby="hc-defaults-devices"><div class="hc-defaults-heading"><h4 id="hc-defaults-devices">Devices</h4><span>RCPs, RIOs and Gateways are numbered separately, so RCP 1 and RIO 1 can both exist.</span></div>' +
      '<div class="hc-sheet"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid hc-defaults-table" data-hubble-sheet data-defaults-table="devices" aria-label="Device defaults"><colgroup><col style="width:120px"><col><col><col style="width:90px"></colgroup><thead><tr>' + defaultsHeadings('devices') + '</tr></thead><tbody>' + deviceRows + '</tbody></table></div></div>' +
      '<div class="hc-defaults-chips"><span>Insert into the box you’re in:</span>' + chip('%number%') + sheetZoomSlot('defaults-devices') + '</div>' + problemLine(problems.devices, 'defaults-device-problems') + '</section>' +
      '<section class="hc-defaults-section" aria-labelledby="hc-defaults-cameras"><div class="hc-defaults-heading"><h4 id="hc-defaults-cameras">Cameras</h4><span>A model without a row below uses its own model name for %type%. Type None in a model’s Camera IP or Username when its cameras have none.</span></div>' +
      '<div class="hc-defaults-fields">' +
      field('camera:name', defaults.camera.name, 'Camera name', chip('%number%', 'camera:name') + chip('%type%', 'camera:name'), { placeholder: 'Empty: Camera 1, 2, 3…', pattern: true }, renameButton) +
      field('camera:ip', defaults.camera.ip, 'Camera IP', chip('%number%', 'camera:ip'), { placeholder: 'No default', pattern: true, problem: problemFor(problems.cameras, 'camera:ip') }) +
      field('camera:login', defaults.camera.login, 'Username', 'Used when a model’s row has none', { mono: false }) +
      '<label class="hc-defaults-check"><input type="checkbox" data-hubble-check data-defaults-field="camera:rioNumber"' + (defaults.camera.rioNumber ? ' checked' : '') + '>A camera added to a RIO takes the RIO’s number</label>' +
      '<label class="hc-defaults-field"><span>Priority</span><select data-hubble-field data-hubble-key="defaults:camera:priority" data-defaults-field="camera:priority" aria-label="Priority for a new camera">' +
      [['post', 'Post · the post processor has priority'], ['camera', 'Camera · the camera has priority'], ['keep', 'Leave as the camera has it']].map(([value, label]) => '<option value="' + value + '"' + (defaults.camera.priority === value ? ' selected' : '') + '>' + label + '</option>').join('') +
      '</select><span class="hc-defaults-under">Set on each camera Hubble adds, once it reports in. Change the cameras you have in Configuration’s Priority column.</span></label></div>' +
      cameraRenamesDoneLine() +
      '<div class="hc-sheet"><div class="hc-scroll" data-hubble-sheet-scroll><table class="hc-grid hc-defaults-table" data-hubble-sheet data-defaults-table="types" aria-label="Camera models"><colgroup><col style="width:220px"><col style="width:150px"><col><col style="width:160px"><col style="width:160px"><col style="width:44px"></colgroup><thead><tr>' + defaultsHeadings('types', true) + '<th scope="col" data-hubble-column-heading="end"><span class="hc-visually-hidden">Remove</span></th></tr></thead><tbody>' +
      (typeRows || '<tr><td colspan="6" class="hc-muted hc-defaults-empty">No camera models yet. Add one to give it a type, an address or a login.</td></tr>') + '</tbody></table></div></div>' +
      '<div class="hc-defaults-actions"><button data-hubble-button="quiet" data-hubble-key="add-camera-type" type="button" class="hc-button" data-action="add-camera-type"' + (cameraTypes.length >= 128 ? ' disabled' : '') + '>' + icon('plus') + 'Add a camera model</button><span class="hc-muted">Usernames and passwords show as typed.</span>' + sheetZoomSlot('defaults-camera-models') + '</div>' +
      problemLine(problems.cameras, 'defaults-camera-problems') + '</section>' +
      '<p class="hc-defaults-intro">Saved and exported with the workspace. Changing a default leaves the devices and cameras you already have as they are. Rename cameras to this pattern puts the cameras you have on it.</p></div>';
  }
  function renderDefaults() {
    if (!defaultsPanel) return;
    // A list's button stands for the select under it.
    const focused = document.activeElement, source = focused;
    const key = defaultsPanel.contains(focused) ? source?.dataset?.defaultsField || (focused.dataset.action ? 'action:' + focused.dataset.action : '') : '';
    const caret = key && focused.tagName === 'INPUT' && focused.setSelectionRange ? [focused.selectionStart, focused.selectionEnd] : null;
    defaultsPanel.innerHTML = defaultsMarkup();
    icons();
    if (!key) return;
    const element = key.startsWith('action:') ? defaultsPanel.querySelector('[data-action="' + key.slice(7) + '"]') : defaultsPanel.querySelector('[data-defaults-field="' + CSS.escape(key) + '"]');
    const target = element?.tagName === 'SELECT' ? defaultsDropdown(element) : element;
    target?.focus?.({ preventScroll: true });
    if (caret) try { element.setSelectionRange(caret[0], caret[1]); } catch { /* Not a text box. */ }
  }
  const defaultsDropdown = select => select;
  // Only the problem lines and markings change while typing, so the box in use is never redrawn.
  function paintDefaultsProblems() {
    if (!defaultsPanel) return;
    const problems = defaultsProblems();
    for (const [list, role] of [[problems.devices, 'defaults-device-problems'], [problems.cameras, 'defaults-camera-problems']]) {
      const line = defaultsPanel.querySelector('[data-role="' + role + '"]');
      if (line) line.outerHTML = problemLine(list, role);
    }
    for (const input of defaultsPanel.querySelectorAll('[data-pattern]')) {
      const problem = problemFor([...problems.devices, ...problems.cameras], input.dataset.defaultsField);
      input.classList.toggle('hc-defaults-invalid', !!problem);
      setAttr(input, 'aria-invalid', problem ? 'true' : null); setTip(input, problem);
    }
    paintDefaultsCells();
  }
  function commitDefaultsField(element) {
    const key = element.dataset.defaultsField;
    if (!key) return;
    const kept = commitDefaultsValue(key, element.type === 'checkbox' ? element.checked : element.value);
    // A box shows what was kept: the mask it had, or None for an address or login typed as nothing.
    if (kept !== undefined && element.type !== 'checkbox' && element.value !== String(kept)) element.value = kept;
  }
  // Takes one value of Defaults, by its key, from a box or a cell of the tables. Returns what is kept, or undefined
  // when nothing is.
  function commitDefaultsValue(key, raw) {
    const [scope, first, second] = key.split(':'), value = typeof raw === 'boolean' ? raw : defaultsText(raw).trim();
    let kept = value;
    if (scope === 'device') {
      const row = defaults.devices[first];
      if (!row || !(second in row)) return undefined;
      if (second === 'mask' && value !== '' && (!/^\d{1,2}$/.test(value) || Number(value) > 32)) { toast('A mask is a number from 0 to 32, such as 16'); return row.mask; }
      if (row[second] === value) return value;
      row[second] = value;
      renderLans();
    } else if (scope === 'camera') {
      if (!(first in defaults.camera) || defaults.camera[first] === value) return value;
      defaults.camera[first] = value;
      // The model rows show the camera IP and username as what an empty cell of theirs means.
      if (first === 'ip' || first === 'login') paintDefaultsCells();
    } else if (scope === 'type') {
      const row = cameraTypes[Number(first)];
      if (!row || !(second in row)) return undefined;
      kept = (second === 'ip' || second === 'login') && noCameraIp(value) ? 'None' : value;
      if (row[second] === kept) return kept;
      row[second] = kept;
      // What was typed for another model doesn't stay behind cells that are now off.
      if (second === 'model' && usbCamera(kept)) row.ip = row.login = row.password = '';
      if (second === 'model') renderDefaults();
    } else return undefined;
    paintDefaultsProblems();
    remember();
    return kept;
  }
  // A wildcard goes in where the cursor is, in the box it is beside. The one under the device table goes in where the
  // caret is in the Name or LAN IP cell being typed in, or else after what the one last used holds (ui-defaults-grid.js).
  function insertWildcard(button) {
    if (!button.dataset.target) { insertDevicePattern(button.dataset.insert); return; }
    const input = defaultsPanel.querySelector('[data-defaults-field="' + CSS.escape(button.dataset.target) + '"]');
    if (!input) return;
    const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? start, token = button.dataset.insert;
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    input.focus({ preventScroll: true });
    input.setSelectionRange(start + token.length, start + token.length);
    commitDefaultsField(input);
  }
  function showDefaults() { root.querySelector('.hc-tabs [data-tab="defaults"]')?.click(); }
  function initializeDefaultsTab() {
    const nav = root.querySelector('.hc-tabs'), main = root.querySelector('.hc-main');
    if (!nav || !main || defaultsPanel) return;
    const tab = pageTab('defaults', 'Defaults', 'hc-defaults');
    nav.appendChild(tab);
    const panel = document.createElement('section');
    panel.id = 'hc-defaults'; panel.className = 'hc-panel cv-tab'; panel.setAttribute('data-hubble-region', ''); panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'hc-tab-defaults'); panel.hidden = true;
    main.insertBefore(panel, main.querySelector('.hc-global-foot'));
    defaultsPanel = panel;
    // The same switching as the Firmware tab: the page's own tabs don't know this one.
    const setSelected = (element, value) => { if (element.getAttribute('aria-selected') !== value) element.setAttribute('aria-selected', value); };
    const show = on => {
      if (!on && panel.hidden) return;
      panel.hidden = !on;
      setSelected(tab, String(on));
      if (on) {
        nav.querySelectorAll('[data-tab]').forEach(element => { if (element !== tab) setSelected(element, 'false'); });
        root.querySelectorAll('.hc-panel').forEach(element => { if (element !== panel && !element.hidden) element.hidden = true; });
      }
    };
    tab.addEventListener('click', () => show(true));
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== tab) show(false); });
    new MutationObserver(() => { if (!panel.hidden && nav.querySelector('[data-tab]:not([data-tab="defaults"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    // A + button never takes the keyboard from the box it writes into: beside a box, from that box; under the device
    // table, from Hubble's editor, which would close and keep what was typed (ui-defaults-grid.js).
    panel.addEventListener('mousedown', event => {
      if (event.button === 0 && event.target.closest('[data-action="insert-wildcard"]')) event.preventDefault();
    });
    panel.addEventListener('change', event => { if (event.target.dataset?.defaultsField) commitDefaultsField(event.target); });
    panel.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.tagName === 'INPUT' && event.target.dataset?.defaultsField) { event.preventDefault(); commitDefaultsField(event.target); } });
    panel.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button || button.disabled) return;
      if (button.dataset.action === 'insert-wildcard') insertWildcard(button);
      else if (button.dataset.action === 'add-camera-type') {
        if (cameraTypes.length >= 128) return;
        cameraTypes.push({ model: '', type: '', ip: '', login: '', password: '' });
        renderDefaults();
        remember();
      } else if (button.dataset.action === 'remove-camera-type') {
        cameraTypes.splice(Number(button.dataset.index), 1);
        renderDefaults();
        remember();
      } else if (button.dataset.action === 'review-camera-renames') reviewCameraRenames();
      else if (button.dataset.action === 'undo-camera-renames') undoCameraRenames();
    });
    renderDefaults();
  }
  // ----- Putting the cameras you have on the pattern -----
  // Asked for Dec 4, 2026: "there's no way to default them right? how do we do that". A pattern only names new
  // cameras, so Rename cameras to this pattern lists every camera whose name it would change, each ticked, and
  // renames the ticked ones as typed name edits: they wait under Not sent, or go at once in Auto send. A REMI
  // copy takes its name from the camera it copies, and a camera Hubble didn't set up is left alone until it is
  // moved in, so neither is listed. A camera with no Source yet is renamed on the page, with nothing to send.
  const renameCount = count => count + ' camera' + (count === 1 ? '' : 's');
  function cameraRenameCandidates() {
    const order = new Map(orderedDevices().map((d, index) => [d.id, index])), left = { remi: 0, outside: 0 }, list = [];
    for (const camera of cameras) {
      if (camera.leftBehind || camera.deleting) continue;
      if (importedCamera(camera)) { left.remi++; continue; }
      if (camera.foreign) { left.outside++; continue; }
      const number = Number(camera.number);
      if (!Number.isInteger(number) || number < 1 || number > highestNumber) continue;
      const from = String(camera.name ?? ''), to = cameraDefaultName(camera.model, number);
      if (to && to !== from) list.push({ camera, from, to, number, ticked: true });
    }
    const place = camera => order.get(camera.device) ?? order.size;
    list.sort((a, b) => place(a.camera) - place(b.camera) || a.number - b.number);
    return { list, left };
  }
  function cameraRenameWhere(camera) {
    if (device(camera.device)) return device(camera.device).name;
    const blank = camera.device === '' ? cameraBlankDevice(camera) : null;
    return blank ? blank.name + ' (planned)' : 'No controller yet';
  }
  function reviewCameraRenames() {
    const { list, left } = cameraRenameCandidates(), pattern = defaults.camera.name, auto = ui.sendMode === 'Auto send';
    cameraRenames = list;
    const lines = list.map((item, index) => '<label><input type="checkbox" data-hubble-check data-camera-rename="' + index + '" checked aria-label="' + esc('Rename ' + (item.from || 'camera ' + item.number) + ' on ' + cameraRenameWhere(item.camera) + ' to ' + item.to) + '">' +
      '<span class="hc-rename-where">' + esc(cameraRenameWhere(item.camera)) + ' · ' + item.number + '</span>' +
      '<span class="hc-diff hc-rename-names"><span class="hc-before">' + esc(item.from || 'No name') + '</span>' + icon('arrow-right') + '<span class="hc-after">' + esc(item.to) + '</span></span></label>').join('');
    const notes = [];
    if (!pattern) notes.push('<b>The Camera name box is empty</b>, so cameras are named Camera and their number, and no model’s %type% is used. To use it, close this, type a pattern such as ' + code('%type% %number%') + ' in Camera name and press Enter, then come back here.');
    if (list.length) notes.push(auto ? 'Send mode is <b>Auto send</b>, so the new names are sent to their controllers when you rename.' : 'The new names wait under <b>Not sent</b> until you press Send.');
    const away = list.filter(item => !device(item.camera.device)).length;
    if (away) notes.push((away === 1 ? 'A camera that isn’t on a controller yet is' : away + ' cameras that aren’t on a controller yet are') + ' renamed here, with nothing to send.');
    if (left.remi) notes.push((left.remi === 1 ? 'A REMI copy isn’t listed: it takes' : left.remi + ' REMI copies aren’t listed: each takes') + ' its name from the camera it copies.');
    if (left.outside) notes.push((left.outside === 1 ? 'A camera' : left.outside + ' cameras') + ' not set up by Hubble ' + (left.outside === 1 ? 'isn’t' : 'aren’t') + ' listed until moved in on Configuration.');
    const title = 'Rename cameras to ' + (pattern || 'Camera %number%') + '?';
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review hc-rename-review" aria-label="' + esc(title) + '"><div class="hc-modal-head"><div><h3>' + esc(title) + '</h3><p>' +
      (list.length ? renameCount(list.length) + ' would get a new name. Untick any to leave as ' + (list.length === 1 ? 'it is.' : 'they are.') : 'Every camera already has the name this pattern gives it.') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + (list.length ? '<label class="hc-rename-all"><input type="checkbox" data-hubble-check data-camera-rename-all checked>All ' + list.length + '</label><div class="hc-rename-list">' + lines + '</div>' : '') +
      notes.map(note => '<p class="hc-takeover-note">' + note + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">' + (list.length ? 'Cancel' : 'Close') + '</button>' + (list.length ? '<button class="hc-primary" data-hubble-button="main" data-action="confirm-camera-renames">Rename ' + renameCount(list.length) + '</button>' : '') + '</div></section>';
    openPageDialog();
    icons();
    (modalLayer.querySelector('[data-action="confirm-camera-renames"]') ?? modalLayer.querySelector('.hc-modal-foot [data-action="close-modal"]'))?.focus();
  }
  function syncCameraRenameTicks() {
    const layer = modalLayer, ticked = cameraRenames.filter(item => item.ticked).length, all = layer.querySelector('[data-camera-rename-all]');
    if (all) { all.checked = ticked === cameraRenames.length; all.indeterminate = ticked > 0 && ticked < cameraRenames.length; }
    const button = layer.querySelector('[data-action="confirm-camera-renames"]');
    if (button) { button.disabled = !ticked; button.textContent = 'Rename ' + renameCount(ticked); }
  }
  root.addEventListener('change', event => {
    const box = event.target;
    if (!box?.closest?.('.hc-rename-review')) return;
    if (box.hasAttribute('data-camera-rename-all')) {
      for (const item of cameraRenames) item.ticked = box.checked;
      for (const input of modalLayer.querySelectorAll('[data-camera-rename]')) input.checked = box.checked;
    } else if (box.dataset.cameraRename !== undefined) {
      const item = cameraRenames[Number(box.dataset.cameraRename)];
      if (item) item.ticked = box.checked;
    }
    syncCameraRenameTicks();
  });
  function confirmCameraRenames() {
    // A camera renamed or deleted while the review was open keeps what it has now.
    const chosen = cameraRenames.filter(item => item.ticked && cameras.includes(item.camera) && !item.camera.deleting && String(item.camera.name ?? '') === item.from);
    cameraRenames = [];
    closePageDialog();
    if (!chosen.length) return;
    const auto = ui.sendMode === 'Auto send';
    const entries = chosen.map(({ camera, from, to }) => ({ camera, from, to, wasPending: camera.dirty.has('name'), result: camera.result }));
    // The same path as names typed into the sheet: staged, kept for the sheet's undo, and sent in Auto send.
    applyCameraGridEdits(entries.map(({ camera, to }) => ({ rowId: camera.id, columnId: 'name', value: to })), new Map(entries.map(({ camera }) => [camera.id, camera])));
    const renamed = entries.filter(entry => entry.camera.name === entry.to);
    cameraRenamesDone = renamed.length ? { entries: renamed, auto } : null;
    renderDefaults();
    defaultsPanel?.querySelector('[data-action="undo-camera-renames"]')?.focus({ preventScroll: true });
    toast(renameCount(renamed.length) + ' renamed' + (auto ? ' · sending' : ' · waiting under Not sent'));
  }
  function cameraRenamesDoneLine() {
    const done = cameraRenamesDone;
    if (!done) return '';
    return '<p class="hc-defaults-renamed" data-role="camera-renames-done" role="status">' + esc(renameCount(done.entries.length) + ' renamed. ' + (done.auto ? 'Auto send sends the new names, and any it can’t send wait under Not sent.' : 'The new names wait under Not sent.')) +
      ' <button data-hubble-button="quiet" data-hubble-key="undo-camera-renames" type="button" class="hc-defaults-chip hc-defaults-rename" data-action="undo-camera-renames">Undo</button></p>';
  }
  function undoCameraRenames() {
    const done = cameraRenamesDone;
    cameraRenamesDone = null;
    if (!done) return;
    const changed = [], busy = [], unsent = [], sent = [];
    for (const entry of done.entries) {
      const { camera } = entry;
      if (!cameras.includes(camera) || camera.deleting || String(camera.name ?? '') !== entry.to) changed.push(entry);
      else if (camera.jobs) busy.push(entry);
      else (camera.dirty.has('name') ? unsent : sent).push(entry);
    }
    // A new name not sent yet is taken back, so nothing of it is left under Not sent.
    for (const { camera, from, wasPending, result } of unsent) {
      camera.name = from;
      if (!wasPending) { camera.dirty.delete('name'); if (camera.sentValues) delete camera.sentValues.name; stopWaiting(camera, ['name']); }
      camera.pending = !!camera.isNew || camera.dirty.size > 0;
      camera.result = camera.pending ? 'Pending' : result;
      camera.revision++;
    }
    if (unsent.length) { renderCameras(); remember(); }
    // A name its controller has already taken goes back the way it went: as a name edit, sent at once in Auto send.
    if (sent.length) applyCameraGridEdits(sent.map(({ camera, from }) => ({ rowId: camera.id, columnId: 'name', value: from })), new Map(sent.map(({ camera }) => [camera.id, camera])));
    renderDefaults();
    const back = unsent.length + sent.length, notes = [];
    if (changed.length) notes.push(renameCount(changed.length) + ' changed since, so ' + (changed.length === 1 ? 'it keeps its' : 'they keep their') + ' name');
    if (busy.length) notes.push(renameCount(busy.length) + ' still sending, so ' + (busy.length === 1 ? 'it keeps its' : 'they keep their') + ' new name');
    toast([back ? renameCount(back) + ' back to ' + (back === 1 ? 'its old name' : 'their old names') : 'No camera was renamed back', ...notes].join(' · '));
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="confirm-camera-renames"]');
    if (button && !button.disabled) confirmCameraRenames();
  });

  root.addEventListener('click', event => { if (event.target.closest?.('[data-action="open-defaults"]')) showDefaults(); });
  // The tab goes after Firmware.
  const initializeFirmwareBeforeDefaults = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeDefaults(); initializeDefaultsTab(); };

  // The project's Master RCP: the one RCP or Gateway that keys set to Master RCP go to. It is picked here, in the
  // header of every tab, and saved with the plan. Nothing picks it for you. A master that has left the Devices list
  // reads Not set, and is the master again if the device comes back. Declared with var because the Devices sheet,
  // set up before this, asks which row is the master each time it draws.
  var masterRcp = { id: '', autoAdd: false };
  // Whether the saved plan holds a master setting at all. Until it does, or one is picked here, this copy writes none:
  // a copy that never touched the master must not put Not set over the one another window just picked.
  let masterKnown = false;
  const masterCandidates = () => devices.filter(d => ['RCP', 'Gateway'].includes(kindOf(d)));
  // Asked from sheets set up before this file runs, so it answers none until there is a master to look for.
  function masterController() { return masterRcp && masterRcp.id ? masterCandidates().find(d => d.id === masterRcp.id) ?? null : null; }
  function isMasterController(id) { return !!id && masterController()?.id === id; }
  // The master can be an RCP or Gateway that isn't here yet. Cameras that follow it wait until the real one arrives.
  function masterBlank() { const blank = masterRcp && masterRcp.id ? blankDevice(masterRcp.id) : null; return blank && ['RCP', 'Gateway'].includes(blank.kind) ? blank : null; }
  const masterName = () => masterController()?.name ?? masterBlank()?.name ?? '';
  function savedMaster() { return masterKnown ? { id: masterRcp.id, autoAdd: masterRcp.autoAdd } : undefined; }
  const masterControl = document.createElement('div');
  masterControl.className = 'hc-send-control hc-master-control';
  masterControl.setAttribute('data-hubble-group', '');
  masterControl.innerHTML = '<span data-hubble-label>Master RCP</span><select data-hubble-field data-hubble-key="master-rcp" data-role="master-rcp" aria-label="Master RCP"></select>' +
    '<span class="cv-control-slot cv-auto-add" data-slot="auto-add" data-hubble-tip="A camera on a RIO or its own RCP is sent on to the master, and a camera with no controller gets the master as its Source."></span>';
  root.querySelector('.hc-module-title').after(masterControl);
  const masterSelect = masterControl.querySelector('select');
  function masterAutoAdds() { return !!masterRcp && masterRcp.autoAdd === true; }
  // Auto add is Hubble's switch: on or off, at once.
  let masterAutoSwitch = null;
  void hubbleSwitch({ root: masterControl.querySelector('[data-slot="auto-add"]'), label: 'Auto add', layout: 'inline', getState: () => ({ checked: masterAutoAdds() }), onCheckedChange: setMasterAuto }).then(mounted => { masterAutoSwitch = mounted; });
  let masterOptions = '';
  function paintMaster() {
    const kinds = [['RCP', 'RCPs'], ['Gateway', 'Gateways']], candidates = masterCandidates();
    const markup = '<option value="">Not set</option>' + kinds.map(([kind, label]) => {
      const list = candidates.filter(d => kindOf(d) === kind);
      return list.length ? '<optgroup label="' + label + '">' + list.map(d => '<option value="' + esc(d.id) + '">' + esc(d.name || d.serial) + '</option>').join('') + '</optgroup>' : '';
    }).join('') + (() => {
      const waiting = blankDeviceList().filter(blank => ['RCP', 'Gateway'].includes(blank.kind)).sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.number - b.number);
      return waiting.length ? '<optgroup label="Planned">' + waiting.map(blank => '<option value="' + esc(blank.id) + '">' + esc(blank.name) + '</option>').join('') + '</optgroup>' : '';
    })();
    if (markup !== masterOptions) { masterSelect.innerHTML = markup; masterOptions = markup; }
    const value = masterController()?.id ?? masterBlank()?.id ?? '';
    if (masterSelect.value !== value) masterSelect.value = value;
    masterAutoSwitch?.refresh();
    // It sits right after the title, ahead of the modes, whichever was added to the header first.
    // The Project picker, when there is one, comes first (ui-projects.js).
    const title = root.querySelector('.hc-project-control') ?? root.querySelector('.hc-module-title');
    if (title.nextElementSibling !== masterControl) title.after(masterControl);
  }
  const workingCameras = () => cameras.filter(camera => !importedCamera(camera) && !camera.removeStaged && !camera.deleting);
  // What a new master takes over from the old one: the cameras whose Source is Master RCP, and the cameras that were
  // sent on to the master automatically. A Master RCP chosen for a camera by hand stays as it is.
  function masterMoves(next) {
    const working = workingCameras();
    return {
      followers: working.filter(camera => camera.followMaster === true && camera.device !== next && !cameraBlankDevice(camera)),
      sent: working.filter(camera => camera.masterAuto === true && camera.device !== '' && wantedRoute(camera).source !== next && masterOf(wantedRoute(camera), camera.remiMaster) !== next),
    };
  }
  // Cameras added to the master: one with no controller gets the master as its Source, and one on a RIO or its own
  // RCP with no Master RCP of its own gets the project's. Everything is staged as if it had been typed.
  function autoAddEdits() {
    const master = masterController(), edits = [];
    for (const camera of workingCameras()) {
      const wanted = wantedRoute(camera);
      if (!wanted.source) { if (camera.followMaster !== true) edits.push({ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE }); }
      else if (master && wanted.source !== master.id && !masterOf(wanted, camera.remiMaster)) edits.push({ rowId: camera.id, columnId: 'remiMaster', value: master.id, auto: true });
    }
    return edits;
  }
  function setMaster(next, moving) {
    masterRcp = { ...masterRcp, id: next };
    masterKnown = true;
    // A master set ahead for a camera automatically follows the new one, and cameras that wait get it too.
    for (const camera of workingCameras()) { if (camera.preset?.auto) setPreset(camera, { ...presetOf(camera), master: next === waitingSource(camera) ? '' : next }); presetAutoMaster(camera); }
    const edits = device(next) ? [
      ...moving.followers.map(camera => ({ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE })),
      ...moving.sent.map(camera => ({ rowId: camera.id, columnId: 'remiMaster', value: next, auto: true })),
    ] : [];
    if (device(next) && masterAutoAdds()) for (const edit of autoAddEdits()) if (!edits.some(item => item.rowId === edit.rowId && item.columnId === edit.columnId)) edits.push(edit);
    // The Devices sheet marks the master's row and Camera Configuration names it, so both are drawn again with the choice.
    renderLans();
    renderCameras();
    remember();
    if (edits.length) editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true);
  }
  // Changing from one master to another moves cameras between two controllers, so it asks first, saying how many.
  function reviewMasterChange(from, next, moving) {
    const to = device(next)?.name ?? next, old = device(from)?.name ?? from, plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);
    const lines = [
      moving.followers.length ? plural(moving.followers.length, 'camera whose Type is Master moves', 'cameras whose Type is Master move') + ' from ' + esc(old) + ' to ' + esc(to) + '.' : '',
      moving.sent.length ? plural(moving.sent.length, 'camera that is sent on to the master is', 'cameras that are sent on to the master are') + ' sent on to ' + esc(to) + ' instead.' : '',
      'Keys set to Master RCP go to ' + esc(to) + ' at once. ' + (ui.sendMode === 'Auto send' ? 'The camera changes wait under Not sent until you press Send, also in Auto send: a move between controllers is never sent on its own.' : 'The camera changes wait under Not sent until you press Send.'),
    ].filter(Boolean);
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review" aria-label="Change the Master RCP"><div class="hc-modal-head"><div><h3>Make ' + esc(to) + ' the Master RCP?</h3><p>' + esc(old) + ' is the master now.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-master-change" data-master="' + esc(next) + '">Change master</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-master-change"]').focus();
  }
  masterSelect.addEventListener('change', () => {
    const from = masterController()?.id ?? masterBlank()?.id ?? '', next = masterSelect.value;
    if (next === from) return;
    const moving = device(next) ? masterMoves(next) : { followers: [], sent: [] };
    // Only a change from one master that is here to another moves cameras between controllers, so only that asks.
    const leaving = [...moving.followers, ...moving.sent].filter(camera => camera.device !== '');
    if (device(from) && device(next) && leaving.length) { masterSelect.value = from; reviewMasterChange(from, next, moving); return; }
    setMaster(next, moving);
    // A first master moves nothing between devices, but the cameras whose Type is Master now have somewhere to go: it
    // says how many, and that they wait to be sent (Dec 12, 2026).
    if (device(next) && !device(from) && moving.followers.length) toast(moving.followers.length + (moving.followers.length === 1 ? ' camera goes' : ' cameras go') + ' on ' + device(next).name + ' · ' + (moving.followers.length === 1 ? 'it waits' : 'they wait') + ' under Not sent');
    // One that isn't here yet takes nothing now: the cameras that follow the master move to it when it arrives.
    if (blankDevice(next) && workingCameras().some(camera => camera.followMaster === true && camera.device !== '')) toast(blankDevice(next).name + ' is planned. Cameras on the master move to it when its box arrives.');
  });
  function setMasterAuto(on) {
    masterRcp = { ...masterRcp, autoAdd: on };
    masterKnown = true;
    if (on) for (const camera of workingCameras()) presetAutoMaster(camera);
    renderCameras();
    remember();
    const edits = on ? autoAddEdits() : [];
    if (edits.length) editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true);
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action="confirm-master-change"]');
    if (!button) return;
    const from = masterController()?.id ?? '', next = button.dataset.master;
    closePageDialog();
    if (device(next) && next !== from) setMaster(next, masterMoves(next));
  });
  // The list follows the Devices list: a renamed, added or removed controller shows at once.
  const renderLansBeforeMaster = renderLans;
  renderLans = function() { renderLansBeforeMaster(); paintMaster(); };
  const restoreSavedListsBeforeMaster = restoreSavedLists;
  function restoreMaster(plan) {
    const saved = plan?.master;
    masterKnown = !!saved && typeof saved === 'object';
    masterRcp = { id: typeof saved?.id === 'string' ? saved.id : '', autoAdd: saved?.autoAdd === true };
    paintMaster();
  }
  restoreSavedLists = function(plan) { restoreSavedListsBeforeMaster(plan); restoreMaster(plan); };
  // Another copy's saved master is drawn into this one unless this copy has changed its own since the plan it held.
  function adoptSavedMaster(from, to) {
    const of = plan => JSON.stringify({ id: typeof plan?.master?.id === 'string' ? plan.master.id : '', autoAdd: plan?.master?.autoAdd === true });
    if (of(from) === of(to) || from && JSON.stringify({ id: masterRcp.id, autoAdd: masterRcp.autoAdd }) !== of(from)) return;
    restoreMaster(to);
  }
  const snapshotPlanBeforeMaster = snapshotPlan;
  snapshotPlan = function(uiState) { const master = savedMaster(); return { ...snapshotPlanBeforeMaster(uiState), ...(master ? { master } : {}) }; };
  paintMaster();

  // Blank devices: RCPs and RIOs planned for a show before the equipment is there. A blank device has a kind, a
  // number, a name and the LAN IP it will get, and no serial or address, so nothing is ever sent to one. It is a row
  // on the Devices sheet that reads Not here yet. A camera can have one as its Source, and waits there with the
  // cameras that have no controller. When the real controller arrives it takes the blank one over, by its IP typed
  // on the row or from Discover's list, and gets the name, number, LAN IP and cameras that were waiting.
  // Source type on Camera Configuration makes a camera's RIO or RCP this way, numbered after the camera.
  // Declared with var because the sheets, set up before this file runs, ask for them each time they draw.
  var blankDevices = [];
  // Whether the saved plan holds a list at all. A copy that has none writes none, so it can't empty another window's.
  let blankKnown = false;
  function blankDeviceList() { return blankDevices ?? []; }
  function blankDevice(id) { return typeof id === 'string' && id.startsWith('blank-') ? blankDeviceList().find(blank => blank.id === id) ?? null : null; }
  // The controller each blank device became, so a key set up on the blank one still finds it (model.ts).
  var deviceAliases = {};
  function savedAliases() { return deviceAliases && Object.keys(deviceAliases).length ? { ...deviceAliases } : undefined; }
  function savedBlankDevices() { return blankKnown ? blankDeviceList().map(blank => ({ id: blank.id, kind: blank.kind, number: blank.number, name: blank.name, lan: blank.lan, ...(blank.expect ? { expect: blank.expect } : {}) })) : undefined; }
  const blankCameras = id => cameras.filter(camera => camera.device === '' && camera.blankDevice === id);
  // The blank device a camera is waiting on, if it still exists.
  function cameraBlankDevice(camera) { return camera.device === '' && camera.blankDevice ? blankDevice(camera.blankDevice) : null; }
  function restoreBlankDevices(plan) {
    const saved = plan?.blankDevices;
    blankKnown = Array.isArray(saved);
    deviceAliases = plan?.aliases && typeof plan.aliases === 'object' && !Array.isArray(plan.aliases) ? { ...plan.aliases } : {};
    blankDevices = blankKnown ? saved.filter(row => typeof row?.id === 'string' && row.id.startsWith('blank-') && deviceKinds.includes(row.kind)).map(row => ({ id: row.id, kind: row.kind, number: Number(row.number) || 1, name: String(row.name ?? ''), lan: String(row.lan ?? ''), ...(typeof row.expect === 'string' && ipv4(row.expect) ? { expect: row.expect } : {}) })) : [];
  }
  const restoreSavedListsBeforeBlank = restoreSavedLists;
  restoreSavedLists = function(plan) { restoreSavedListsBeforeBlank(plan); restoreBlankDevices(plan); };
  const snapshotPlanBeforeBlank = snapshotPlan;
  snapshotPlan = function(uiState) { const list = savedBlankDevices(), aliases = savedAliases(); return { ...snapshotPlanBeforeBlank(uiState), ...(list ? { blankDevices: list } : {}), ...(aliases ? { aliases } : {}) }; };
  // Another copy's saved list is drawn into this one unless this copy has changed its own since the plan it held.
  function adoptSavedBlankDevices(from, to) {
    const of = plan => JSON.stringify([Array.isArray(plan?.blankDevices) ? plan.blankDevices : [], plan?.aliases ?? {}]);
    if (of(from) === of(to) || from && JSON.stringify([savedBlankDevices() ?? [], savedAliases() ?? {}]) !== of(from)) return;
    restoreBlankDevices(to);
  }

  // ----- Names, numbers and LAN IPs from Defaults -----
  function blankDefaults(kind, number) {
    const row = defaults.devices[kind], name = row?.name ? fillName(row.name, { number }) : '';
    let lan = '';
    if (row?.lan) { const { address, problem } = fillAddress(row.lan, number); if (address && !problem) lan = address + '/' + (row.mask || '16'); }
    return { name: name || (kindSingular[kind] ?? kind) + ' ' + number, lan };
  }
  // Two devices may share a name, and a LAN IP may be typed that another device has: neither is refused, since the
  // other one may be about to change, but both are said. Until Dec 12, 2026 a device that isn't here yet said nothing.
  function sameNamedDevice(name, except) {
    const wanted = String(name ?? '').trim().toLocaleLowerCase(), same = item => item !== except && String(item.name ?? '').trim().toLocaleLowerCase() === wanted;
    return wanted ? devices.find(same) ?? blankDeviceList().find(same) ?? null : null;
  }
  const sameNameNote = (name, other) => name + ' is also the name of ' + (other.serial || 'a planned device');
  function lanOwnerName(address, except) {
    const plain = String(address ?? '').split('/')[0];
    if (!plain) return '';
    const row = lans.find(other => other.device !== except?.id && other.operation !== 'Delete' && String(other.planned ?? '').split('/')[0] === plain);
    if (row) return device(row.device)?.name ?? 'another device';
    return blankDeviceList().find(blank => blank !== except && String(blank.lan ?? '').split('/')[0] === plain)?.name ?? '';
  }
  const blankNumberOwner = (kind, number, except = null) => devices.find(d => kindOf(d) === kind && deviceNumber(d.number) === number) ?? blankDeviceList().find(blank => blank !== except && blank.kind === kind && blank.number === number) ?? null;
  function addBlankDevice(kind, number) {
    const blank = { id: 'blank-' + kind.toLowerCase() + '-' + crypto.randomUUID(), kind, number, ...blankDefaults(kind, number) };
    blankDevices = [...blankDeviceList(), blank];
    blankKnown = true;
    return blank;
  }
  function removeBlankDevice(blank) { blankDevices = blankDeviceList().filter(item => item !== blank); blankKnown = true; }
  function redrawBlankDevices() { renderLans(); renderCameras(); remember(); }

  // ----- The Devices sheet -----
  // A blank device's row is a row of Hubble's sheet like any other (ui-device-grid.js): its number, name, LAN IP and the
  // address of the real box are typed in Hubble's editor, its Cameras are picked in Hubble's list, and what is typed
  // comes back through commitDeviceCell below.
  function blankDeviceRow(blank, columns) {
    const id = esc(blank.id), tip = words => ' data-hubble-tip="' + esc(words) + '"';
    const cell = (column, content, extra = '') => '<td data-device-column="' + column.id + '"' + (column.id === 'remove' ? '' : ' data-hubble-row="' + id + '" data-hubble-column="' + esc(column.id) + '"') + deviceFrozen(column) + extra + '>' + content + '</td>';
    const model = column => blankDeviceCellModel(blank, column.id);
    return '<tr class="hc-device-blank-row" data-device-row="' + id + '" data-device-blank="' + esc(blank.kind) + '">' + columns.map(column => {
      // A value the page refused stays in its cell as it was typed, until it is mended (ui-device-grid.js).
      const refused = deviceRefused.get(blank.id + ':' + column.id);
      if (refused) return cell(column, sheetText(refused.text));
      switch (column.id) {
        case 'name': return cell(column, '<span class="hc-device-name">' + sheetText(blank.name) + '</span>' + (masterBlank() === blank ? '<span class="hc-master-mark" data-hubble-tag data-master-mark>Master</span>' : ''));
        case 'remove': return cell(column, '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-blank-device:' + id + '" type="button" class="hc-row-remove-button" data-action="remove-blank-device" data-id="' + id + '" aria-label="' + esc('Remove ' + blank.name + ' from this list') + '" data-hubble-tip="' + esc('Remove ' + blank.name + '. It isn’t here yet, so nothing is deleted anywhere.') + '">' + icon('trash-2') + '</button>');
        // A box said to be at an address that hasn't answered there yet reads Not answering (0.5.4).
        case 'status': return cell(column, sheetText(model(column).value), blank.expect ? tip('Nothing answers at ' + blank.expect + ' yet. ' + blank.name + ' takes that box over when Refresh all or Discover finds it.') : '');
        // Typing the real controller's address here makes it this device. One that doesn't answer yet is kept, quieter.
        case 'base': return cell(column, sheetText(model(column).value), tip('Type the IP of the real ' + (kindSingular[blank.kind] ?? blank.kind) + ' to make it ' + blank.name));
        // The cameras it will carry, read-only: a camera is given its device in its own row (ui-prep-assign.js).
        case 'cameras': return cell(column, sheetText(deviceCamerasText(blank)), ' data-device-cameras="' + id + '"' + tip(camerasCellReason));
        default: return cell(column, sheetText(model(column)?.value ?? ''));
      }
    }).join('') + '</tr>';
  }
  /** What a blank device's cell holds, for Hubble's sheet. */
  function blankDeviceCellModel(blank, column) {
    switch (column) {
      case 'row': return { value: String(blank.number) };
      case 'name': return { value: blank.name };
      case 'type': return { value: blank.kind, readOnly: true };
      case 'status': return { value: blank.expect ? 'Not answering' : 'Planned', readOnly: true };
      // A box expected at an address shows it in quieter text until it answers.
      case 'base': return { value: blank.expect ?? '', ...(blank.expect ? { inherited: true } : {}), ...(deviceAddBusy ? { disabledReason: 'Looking for a device' } : {}) };
      case 'lan1': return { value: blank.lan };
      case 'cameras': return deviceCamerasCell(blank);
      case 'sync': return { value: 'Waiting', readOnly: true };
      default: return { value: '', readOnly: true };
    }
  }
  // Beside Add on a device Discover found: the blank devices of its kind it could be.
  function blankUseAs(candidate) {
    const kind = deviceKinds.includes(candidate.kind) ? candidate.kind : '', waiting = blankDeviceList().filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number);
    if (!waiting.length) return '';
    return '<select class="hc-use-as" data-hubble-field data-hubble-key="use-as:' + esc(candidate.id) + '" data-use-as="' + esc(candidate.id) + '" aria-label="' + esc('Use ' + (candidate.name || candidate.serial) + ' as') + '"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Use as…</option>' +
      waiting.map(blank => { const count = blankCameras(blank.id).length; return '<option value="' + esc(blank.id) + '">' + esc(blank.name + (count ? ' · ' + count + (count === 1 ? ' camera' : ' cameras') : '')) + '</option>'; }).join('') + '</select>';
  }
  // On the New device row: a device that isn't here yet, of the kind picked, with the next number of that kind.
  function blankAddControl() {
    return '<select class="hc-blank-add" data-hubble-field data-hubble-key="blank-add" data-blank-add aria-label="Plan a device"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Plan a device…</option>' + deviceKinds.map(kind => '<option value="' + esc(kind) + '">' + esc(kindSingular[kind] ?? kind) + '</option>').join('') + '</select>';
  }
  // Devices that aren't here yet can always be added. They were only made in Prep mode from 0.5.1 until 0.6.7, when the
  // user asked to tie a RIO to a camera without turning it on (Dec 4, 2026). Prep mode itself went in 0.9.0
  // (ui-box-clear.js).
  function nextBlankNumber(kind) {
    let number = Math.max(0, ...devices.filter(d => kindOf(d) === kind).map(d => deviceNumber(d.number) ?? 0), ...blankDeviceList().filter(blank => blank.kind === kind).map(blank => blank.number)) + 1;
    while (blankNumberOwner(kind, number) && number < highestNumber) number++;
    return number;
  }
  function renumberBlankDevice(blank, number) {
    const was = blankDefaults(blank.kind, blank.number), now = blankDefaults(blank.kind, number);
    // A name or LAN IP that came from Defaults follows the number. One that was typed stays.
    if (blank.name === was.name) blank.name = now.name;
    if (blank.lan === was.lan) blank.lan = now.lan;
    blank.number = number;
    blankKnown = true;
  }
  const commitDeviceCellBeforeBlank = commitDeviceCell;
  // A box on Devices given the name or the number of a device that isn't here yet is that device (asked Dec 11, 2026:
  // "when we have a camera and its assigned to RCP 1 and we name an RCP that name how do we add the camera to the RCP").
  // Either can come first: the camera and its RCP 1 set up ahead and the box named later, or the box named RCP 1 and
  // the camera given it as its Source.
  function waitingDeviceFor(d, field, text) {
    const kind = kindOf(d), waiting = blankDeviceList().filter(blank => blank.kind === kind);
    if (!waiting.length || !text) return null;
    if (field === 'row') return /^\d{1,3}$/.test(text) ? waiting.find(blank => blank.number === Number(text)) ?? null : null;
    const same = value => String(value ?? '').trim().toLowerCase() === text.toLowerCase();
    const number = numberFromName(defaults.devices[kind]?.name, text);
    return waiting.find(blank => same(blank.name)) ?? (number === null ? null : waiting.find(blank => blank.number === number) ?? null);
  }
  commitDeviceCell = function(id, field, raw) {
    const blank = blankDevice(id), here = blank ? null : device(id);
    if (here && (field === 'name' || field === 'row')) {
      const waiting = waitingDeviceFor(here, field, String(raw ?? '').trim());
      if (waiting) { takeOverHere(waiting, here); return; }
    }
    if (!blank) return commitDeviceCellBeforeBlank(id, field, raw);
    const text = String(raw ?? '').trim(), label = kindSingular[blank.kind] ?? blank.kind;
    if (field === 'base') {
      if (text) void takeOverByAddress(blank, text);
      // Emptying it forgets the address the box was expected at.
      else if (blank.expect) { delete blank.expect; blankKnown = true; redrawBlankDevices(); }
      else renderLans();
      return;
    }
    if (field === 'name') {
      if (!text) { refuseDeviceCell(id, field, raw, 'A device needs a name'); return; }
      const other = text.slice(0, 160) !== blank.name ? sameNamedDevice(text.slice(0, 160), blank) : null;
      blank.name = text.slice(0, 160);
      if (other) toast(sameNameNote(blank.name, other));
    } else if (field === 'row') {
      const number = /^\d{1,3}$/.test(text) ? Number(text) : NaN, other = Number.isInteger(number) && number >= 1 ? blankNumberOwner(blank.kind, number, blank) : null;
      if (!Number.isInteger(number) || number < 1) { refuseDeviceCell(id, field, raw, 'Enter a number from 1 to ' + highestNumber); return; }
      if (other) { refuseDeviceCell(id, field, raw, label + ' ' + number + ' is already ' + other.name); return; }
      renumberBlankDevice(blank, number);
    } else if (field === 'lan1') {
      if (!text) blank.lan = '';
      else {
        const [address, mask = String(defaults.devices[blank.kind]?.mask || '16')] = text.split('/');
        if (!ipv4(address) || !/^\d{1,2}$/.test(mask) || Number(mask) > 32) { refuseDeviceCell(id, field, raw, 'Enter a LAN IP such as 10.20.101.105/16'); return; }
        blank.lan = address + '/' + Number(mask);
        const owner = lanOwnerName(address, blank);
        if (owner) toast(address + ' is already set on ' + owner);
      }
    }
    blankKnown = true;
    redrawBlankDevices();
  };
  // Removing one sends its cameras back to the master, as choosing Master RCP for them does.
  function discardBlankDevice(blank) {
    const waiting = blankCameras(blank.id);
    removeBlankDevice(blank);
    for (const camera of waiting) delete camera.blankDevice;
    for (const camera of movingCameras(blank.id)) delete camera.moveTo;
    renamePresetTarget(blank.id, '');
    redrawBlankDevices();
    if (waiting.length) editCameraRoutes(waiting.map(camera => ({ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE })), new Map(cameras.map(camera => [camera.id, camera])), true);
  }

  // ----- A real controller takes a blank one over -----
  let takeoverPending = null;
  // An RCP, a RIO, a Gateway: RCP is said letter by letter.
  const aKind = kind => (kind === 'RCP' ? 'an ' : 'a ') + kind;
  async function takeOverByAddress(blank, address) {
    const label = kindSingular[blank.kind] ?? blank.kind;
    if (deviceAddBusy) { renderLans(); return; }
    if (!ipv4(address)) { toast(address + ' is not a valid IP address'); renderLans(); return; }
    const known = devices.find(d => [d.base, d.address, d.alias].includes(address) || lans.some(row => row.device === d.id && plainAddress(row.current) === address));
    if (known) { toast(address + ' is already in the list as ' + known.name + '.'); renderLans(); return; }
    const other = blankDeviceList().find(item => item !== blank && item.expect === address);
    if (other) { toast(other.name + ' is already waiting for the box at ' + address + '.'); renderLans(); return; }
    // The address is kept at once, so the row shows it while Hubble looks, and stays if nothing answers yet (0.5.4).
    const had = blank.expect;
    blank.expect = address;
    blankKnown = true;
    remember();
    if (!moduleBridge || moduleBridge.preview) { toast('Nothing answers at ' + address + ' yet. ' + blank.name + ' takes that box over when it is found there.'); renderLans(); return; }
    deviceAddBusy = true;
    deviceAddNote = 'Looking for a ' + label + ' at ' + address + '…';
    renderDeviceSheet();
    let candidate = null, note = '';
    try {
      candidate = (await moduleBridge.probe(address)).device;
      const existing = devices.find(d => d.serial === candidate.serial);
      if (existing) { note = address + ' is ' + existing.name + ', which is already in the list.'; candidate = null; }
      else if (candidate.kind !== blank.kind) { note = address + ' is ' + aKind(candidate.kind) + ', and ' + blank.name + ' is ' + aKind(label) + '. Nothing was changed.'; candidate = null; }
      else { manualDiscoveries.set(candidate.serial, candidate); mergeDiscoveries(); }
      // A box that answers as something else is not the one expected there.
      if (!candidate) { if (had) blank.expect = had; else delete blank.expect; remember(); }
    } catch (error) {
      // Nothing answers there yet: the address waits on the row for the box (0.5.4).
      note = 'Nothing answers at ' + address + ' yet. ' + blank.name + ' takes that box over when Refresh all or Discover finds it.';
    }
    deviceAddBusy = false;
    deviceAddNote = note;
    if (note) toast(note);
    renderLans();
    if (candidate) await takeOver(blank, candidate.id);
  }
  // Adds the real controller, then asks about cameras it already holds before anything of the blank one is put on it.
  async function takeOver(blank, candidateId) {
    if (!blankDeviceList().includes(blank) || deviceAddBusy) return;
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(candidateId); }
    catch (error) { toast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    if (added.kind !== blank.kind) { toast(added.name + ' was added as ' + aKind(added.kind) + '. ' + blank.name + ' is still waiting for ' + aKind(blank.kind) + '.'); renderLans(); return; }
    const held = cameras.filter(camera => camera.device === added.id && camera.elementKey);
    if (!held.length) { finishTakeOver(blank, added); return; }
    takeoverPending = { blank: blank.id, device: added.id };
    reviewTakeoverCameras(blank, added, held);
  }
  // The box is on Devices already, so nothing is added and Cancel leaves it there.
  function takeOverHere(blank, d) {
    if (deviceBusy(d.id) || deviceAddBusy) { toast(d.name + ' is busy. Try again when its send is done.'); renderLans(); return; }
    const held = cameras.filter(camera => camera.device === d.id && camera.elementKey && (camera.foreign || importedCamera(camera)));
    if (!held.length) { finishTakeOver(blank, d); return; }
    takeoverPending = { blank: blank.id, device: d.id, here: true };
    reviewTakeoverCameras(blank, d, held);
  }
  function reviewTakeoverCameras(blank, d, held) {
    const label = kindSingular[blank.kind] ?? blank.kind, count = held.length, noun = count === 1 ? 'camera' : 'cameras';
    const rows = held.slice().sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).map(camera => '<div><span class="hc-mono">' + esc(camera.number) + '</span><b>' + esc(camera.name || 'Camera') + '</b><span>' + esc(importedCamera(camera) ? 'A copy from another controller' : cameraModelName(camera)) + '</span><span class="hc-mono">' + esc(camera.ip || '') + '</span></div>').join('');
    const waiting = blankCameras(blank.id), brings = [blank.name + '’s name', 'number', ...(blank.lan ? ['LAN IP'] : []), ...(waiting.length ? [waiting.length === 1 ? 'Camera ' + waiting[0].number : waiting.length + ' cameras'] : [])];
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review" aria-label="Cameras already on this ' + esc(label) + '"><div class="hc-modal-head"><div><h3>This ' + esc(label) + ' already has ' + count + ' ' + noun + ' on it</h3><p>' + esc(d.serial + ' at ' + (d.address || d.base) + ' is about to become ' + blank.name + '.') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel-takeover" data-action="cancel-takeover" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras">' + rows + '</div><p class="hc-takeover-note"><b>Clear them</b> deletes ' + (count === 1 ? 'this camera' : 'these ' + count + ' cameras') + ' from the ' + esc(label) + '.<br><b>Keep them</b> leaves ' + (count === 1 ? 'it' : 'them') + ' on the ' + esc(label) + ' and lists ' + (count === 1 ? 'it' : 'them') + ' under Not set up by Hubble on Configuration.<br>Either way the ' + esc(label) + ' takes ' + esc(brings.slice(0, -1).join(', ') + (brings.length > 1 ? ' and ' : '') + brings.at(-1)) + ', which wait under Not sent.</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-takeover">Cancel</button><button class="hc-button" data-hubble-button="quiet" data-action="keep-takeover-cameras">Keep them</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-action="clear-takeover-cameras">Clear them</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="keep-takeover-cameras"]').focus();
  }
  function cameraModelName(camera) { return String(camera.modelLabel || camera.model || ''); }
  // The real controller gets the blank one's number, name and LAN IP, and its cameras get it as their Source.
  function finishTakeOver(blank, d) {
    const waiting = blankCameras(blank.id), label = kindSingular[blank.kind] ?? blank.kind;
    const wasMaster = masterBlank() === blank;
    removeBlankDevice(blank);
    for (const camera of waiting) delete camera.blankDevice;
    // Keys set up on the blank device find the real one from now on.
    deviceAliases = { ...deviceAliases, [blank.id]: d.id };
    renamePresetTarget(blank.id, d.id);
    const other = numberTaken(d, blank.number);
    if (other) toast(label + ' ' + blank.number + ' is already ' + other.name + ', so ' + d.serial + ' keeps number ' + d.number + '.');
    else d.number = blank.number;
    d.name = blank.name;
    orderByNumber();
    syncFilter();
    renderLans();
    renderCameras();
    remember();
    // The LAN IP goes in as an address change, which waits under Not sent like any other.
    if (blank.lan && plainAddress(deviceNetwork(d).lan[0]?.planned) !== plainAddress(blank.lan)) commitDeviceCellBeforeBlank(d.id, 'lan1', blank.lan);
    // Cameras that stayed on a device that is here until this one arrived move to it now (0.5.4).
    const moving = movingCameras(blank.id);
    for (const camera of moving) delete camera.moveTo;
    if (waiting.length || moving.length) editCameraRoutes([...waiting, ...moving].map(camera => ({ rowId: camera.id, columnId: 'source', value: d.id })), new Map(cameras.map(camera => [camera.id, camera])), true);
    // The master was waiting for this one: it is the master now, and the cameras that follow it take it as their Source.
    if (wasMaster) setMaster(d.id, masterMoves(d.id));
    // REMI that was set ahead for this device, or for cameras that now have a Source that is here.
    applyPresets();
    toast(d.serial + ' is now ' + d.name + '.' + (waiting.length || moving.length || blank.lan ? ' What it needs waits under Not sent.' : ''));
  }
  function settleTakeover(answer) {
    const pending = takeoverPending, blank = pending && blankDevice(pending.blank), d = pending && device(pending.device);
    takeoverPending = null;
    closePageDialog();
    if (!pending || !d) return;
    // Cancel takes the controller back off the list. Nothing was sent to it, and the blank device still waits, no longer
    // expecting that box, so Refresh all doesn't ask again.
    if (answer === 'cancel' || !blank) {
      if (pending.here) renderLans();
      else if (answer === 'cancel') {
        if (blank?.expect && [d.base, d.address, d.alias].includes(blank.expect)) { delete blank.expect; blankKnown = true; }
        removeManagedDevice(d.id);
      }
      return;
    }
    if (answer === 'clear') { void Promise.resolve(clearDeviceCameras(d.id, pending.here ? 'outside' : 'all')).finally(() => { if (blankDeviceList().includes(blank) && device(d.id)) finishTakeOver(blank, d); }); return; }
    finishTakeOver(blank, d);
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'remove-blank-device') { const blank = blankDevice(button.dataset.id); if (blank) discardBlankDevice(blank); }
    else if (action === 'cancel-takeover') settleTakeover('cancel');
    else if (action === 'keep-takeover-cameras') settleTakeover('keep');
    else if (action === 'clear-takeover-cameras') settleTakeover('clear');
    else if (action === 'confirm-leave-rio') { const camera = cameras.find(row => row.id === button.dataset.camera); closePageDialog(); if (camera) editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE }], new Map(cameras.map(row => [row.id, row])), true); }
  });
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName === 'SELECT' && select.hasAttribute('data-blank-add')) {
      const kind = select.value;
      if (!deviceKinds.includes(kind)) return;
      if (blankDeviceList().length >= 128) { toast('That is as many devices as can wait at once'); renderLans(); return; }
      // Which camera it is for, its number, name, LAN IP and box are asked first (ui-prep-assign.js).
      select.value = '';
      openBlankAddDialog(kind);
      return;
    }
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs) return;
    const blank = blankDevice(select.value);
    if (blank) void takeOver(blank, select.dataset.useAs);
  });

  // ----- Controller type on Configuration -----
  // A camera's controller is two cells: Type (RIO, RCP, Master or Not set) and Device, which one. Both can be changed
  // at any time (asked Dec 11, 2026: "we need to be able to set if its a RIO or on an RCP or on the master. and also be
  // able to change it"). A new camera starts as Not set.
  // - RIO gives the camera a RIO of its own, numbered after it: the one in Devices with that number, or else a planned
  //   one made from Defaults. A camera that already has a RIO keeps it. Device can then name any RIO, one that already
  //   carries a camera too: a RIO can carry several.
  // - RCP puts it on an RCP or Gateway that is chosen in Device, since those are shared. The only one besides the
  //   master is chosen at once. Otherwise the camera says RCP and its Device waits to be chosen (wantedKind), and when
  //   one cell was changed by hand the Device list opens on it.
  // - Master puts it on the project's Master RCP, and it follows when that changes.
  // - Not set takes a camera that was never sent off its device. One that is on a device can't be left on none.
  // It was a list until 0.5.0, then a switch with three sides until Configuration, where every choice is a drop-down.
  const sourceTypeNames = { master: 'Master', RIO: 'RIO', RCP: 'RCP', Gateway: 'Gateway' };
  const sourceTypeLabel = type => type ? sourceTypeNames[type] ?? type : 'Not set';
  // The word each choice carries, which is also what its cell holds, copies and lists.
  const sourceTypeWord = type => type === 'master' ? 'Master' : type || 'Not set';
  // The device a camera is on, here or not yet.
  function cameraOwnDevice(camera) { return cameraBlankDevice(camera) ?? device(wantedRoute(camera).source) ?? null; }
  const ownDeviceKind = own => own ? (blankDeviceList().includes(own) ? own.kind : kindOf(own)) : '';
  const ownDeviceNumber = own => blankDeviceList().includes(own) ? own.number : deviceNumber(own.number);
  // The kind a camera with no device was given, which its Device then waits on.
  const wantedKinds = ['RCP'];
  function cameraSourceType(camera) {
    const own = cameraOwnDevice(camera);
    if (camera.followMaster === true && (!own || own.id === masterController()?.id)) return 'master';
    return ownDeviceKind(own) || (camera.device === '' && wantedKinds.includes(camera.wantedKind) ? camera.wantedKind : '');
  }
  function sourceTypeChoices(camera) {
    const type = cameraSourceType(camera), offered = ['RIO', 'RCP', 'master', ''];
    return [...offered, ...(type && !offered.includes(type) ? [type] : [])].map(value => ({ value: sourceTypeWord(value), label: sourceTypeLabel(value) }));
  }
  // What a typed or pasted cell means. Emptying the cell is Not set.
  function sourceTypeTarget(text) {
    if (text === 'rio') return 'RIO';
    if (text === 'rcp') return 'RCP';
    if (['master', 'master rcp'].includes(text)) return 'master';
    if (['', 'none', 'not set', 'not assigned', 'neither', 'off'].includes(text)) return '';
    return text === 'gateway' ? 'Gateway' : undefined;
  }
  // The RCPs and Gateways a camera whose Type is RCP could go on, the project's master apart: Master is how a camera
  // goes there and follows it.
  const sharedControllers = camera => orderedDevices().filter(d => canBeMaster(d) && d.id !== masterController()?.id && d.id !== wantedRoute(camera).source);
  // The camera whose Device list should open once the sheet is drawn: its Type was set to RCP and there is more than
  // one to choose from (editCameraRoutes opens it when that was the only cell changed).
  let deviceListWanted = '';
  // Takes the camera off a blank device, and removes the device if that leaves it with no camera.
  function leaveBlankDevice(camera) {
    const blank = cameraBlankDevice(camera);
    delete camera.blankDevice;
    // A planned device that still reads as Defaults made it goes with its last camera. One whose name, LAN IP or box
    // was typed is kept, planned, with no camera: what was typed is not thrown away (Dec 12, 2026).
    if (blank && !blankCameras(blank.id).length && !blankEdited(blank)) removeBlankDevice(blank);
  }
  function blankEdited(blank) {
    const made = blankDefaults(blank.kind, blank.number);
    return blank.name !== made.name || String(blank.lan ?? '') !== String(made.lan ?? '') || !!blank.expect;
  }
  function setSourceType(camera, type) {
    const own = cameraOwnDevice(camera), current = cameraSourceType(camera), number = Number(camera.number), sent = !!(camera.elementKey || camera.createState);
    if (type === current || type === 'Gateway') return false;
    if (type === '') {
      // A camera on a device can move or be deleted, but it can't go back to being nowhere.
      if (sent) { toast('Camera ' + camera.number + ' is on ' + controllerName(camera.device) + '. Move it to another device, or delete the camera.'); return false; }
      leaveBlankDevice(camera);
      delete camera.followMaster;
      delete camera.wantedKind;
      if (camera.device !== '') stageRoute(camera, 'source', '');
      return true;
    }
    if (type === 'master') {
      // A device that is here is asked about first, since the camera moves off it.
      // With no Master RCP chosen a camera that is on a controller has nowhere to go, so it is said at once. Until
      // Dec 12, 2026 the question was asked first and its answer refused.
      if (own && !blankDeviceList().includes(own) && !masterController() && sent) { toast('Pick a Master RCP first. A camera already on a controller can’t be left on none.'); return false; }
      if (own && !blankDeviceList().includes(own) && own.id !== masterController()?.id) { reviewLeaveDevice(camera, own); return false; }
      leaveBlankDevice(camera);
      delete camera.wantedKind;
      camera.followMaster = true;
      const master = masterController();
      if (master) stageRoute(camera, 'source', master.id);
      return true;
    }
    if (type === 'RCP') {
      const others = sharedControllers(camera), planned = blankDeviceList().filter(blank => ['RCP', 'Gateway'].includes(blank.kind) && blank.id !== camera.blankDevice);
      // The only one there is besides the master is the one meant.
      if (others.length === 1 && !planned.length) {
        leaveBlankDevice(camera);
        delete camera.followMaster;
        delete camera.wantedKind;
        stageRoute(camera, 'source', others[0].id);
        placeOnMaster(camera);
        return true;
      }
      deviceListWanted = camera.id;
      // A camera on a device stays there until another is chosen in Device, whose list opens for RCPs.
      if (sent) { controllerListKind.set(camera.id, 'RCP'); return false; }
      leaveBlankDevice(camera);
      delete camera.followMaster;
      if (camera.device !== '') stageRoute(camera, 'source', '');
      camera.wantedKind = 'RCP';
      return true;
    }
    const label = kindSingular[type] ?? type;
    if (!Number.isInteger(number) || number < 1 || number > highestNumber) { toast('Give ' + (camera.name || 'the camera') + ' a number from 1 to ' + highestNumber + ' first. Its ' + label + ' is numbered after it.'); return false; }
    const real = devices.find(d => kindOf(d) === type && deviceNumber(d.number) === number);
    if (real) { leaveBlankDevice(camera); delete camera.followMaster; delete camera.wantedKind; stageRoute(camera, 'source', real.id); return true; }
    if (sent) { toast('Camera ' + camera.number + ' is already on ' + controllerName(camera.device) + '. Choose its ' + label + ' in Device once the ' + label + ' is in Devices.'); controllerListKind.set(camera.id, type); deviceListWanted = camera.id; return false; }
    const waiting = blankDeviceList().find(item => item.kind === type && item.number === number);
    const blank = waiting ?? addBlankDevice(type, number);
    if (cameraBlankDevice(camera) !== blank) leaveBlankDevice(camera);
    delete camera.followMaster;
    delete camera.wantedKind;
    if (camera.device !== '') stageRoute(camera, 'source', '');
    camera.blankDevice = blank.id;
    presetAutoMaster(camera);
    return true;
  }
  function reviewLeaveDevice(camera, own) {
    const master = masterController(), kind = kindSingular[kindOf(own)] ?? kindOf(own);
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review" aria-label="Take the camera off its ' + esc(kind) + '"><div class="hc-modal-head"><div><h3>Take camera ' + esc(camera.number) + ' off ' + esc(own.name) + '?</h3><p>' + esc(own.name) + ' is ' + esc(aKind(kind)) + ' that is here.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><p class="hc-master-review-line">' + esc(camera.name || 'The camera') + '’s Device becomes the Master RCP' + (master ? ', which is ' + esc(master.name) : '') + '. ' + esc(own.name) + ' stays on Devices.</p><p class="hc-master-review-line">' + (ui.sendMode === 'Auto send' ? 'The move waits under Not sent until you press Send, also in Auto send: a move between controllers is never sent on its own.' : 'The move waits under Not sent until you press Send.') + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-leave-rio" data-camera="' + esc(camera.id) + '">Take it off the ' + esc(kind) + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-leave-rio"]').focus();
  }

  // ----- Renumbering a camera whose RIO or RCP is numbered after it -----
  // The device keeps its number unless you say so: its name and LAN IP come from that number, so changing it
  // re-addresses the device. Asked once for everything renumbered in one edit.
  let rioRenumbers = [];
  const applyCameraGridEditsBeforeBlank = applyCameraGridEdits;
  applyCameraGridEdits = function(edits, cameraById) {
    const numbered = [...new Set(edits.filter(edit => edit.columnId === 'number').map(edit => cameraById.get(edit.rowId)).filter(Boolean))].map(camera => ({ camera, was: Number(camera.number) }));
    const result = applyCameraGridEditsBeforeBlank(edits, cameraById);
    const moves = [];
    for (const { camera, was } of numbered) {
      const now = Number(camera.number), own = cameraOwnDevice(camera), kind = ownDeviceKind(own), rio = ['RIO', 'RCP'].includes(kind) && cameraSourceType(camera) !== 'master' ? own : null, blank = !!rio && blankDeviceList().includes(rio);
      if (!rio || now === was || !Number.isInteger(now) || now < 1 || now > highestNumber || moves.some(move => move.rio === rio)) continue;
      // Only a device still numbered after the camera follows it, and only to a number no other of its kind has.
      if (ownDeviceNumber(rio) !== was) continue;
      // An RCP is the camera's own only when this is the one camera on it and it isn't the master: an RCP holding
      // several cameras is not numbered after any one of them.
      if (kind === 'RCP' && (rio.id === masterRcp.id || cameras.filter(row => !importedCamera(row) && cameraOwnDevice(row) === rio).length !== 1)) continue;
      if (blank ? blankNumberOwner(kind, now, rio) : numberTaken(rio, now) ?? blankDeviceList().find(item => item.kind === kind && item.number === now)) continue;
      moves.push({ rio, blank, kind, from: was, to: now });
    }
    if (moves.length) reviewRioRenumber(moves);
    return result;
  };
  function reviewRioRenumber(moves) {
    rioRenumbers = moves;
    const one = moves.length === 1, lanOf = move => move.blank ? plainAddress(move.rio.lan) : plainAddress(deviceNetwork(move.rio).lan[0]?.planned);
    const kinds = [...new Set(moves.map(move => move.kind))], what = kinds.length === 1 ? kinds[0] : 'device', whats = kinds.length === 1 ? kinds[0] + 's' : 'devices';
    const lines = moves.map(move => {
      const next = blankDefaults(move.kind, move.to), was = blankDefaults(move.kind, move.from), name = move.rio.name === was.name ? next.name : move.rio.name;
      const lan = lanOf(move), follows = !!lan && lan === plainAddress(was.lan) && !!next.lan;
      return '<div><span class="hc-mono">' + move.from + ' → ' + move.to + '</span><b>' + esc(move.rio.name) + (name !== move.rio.name ? ' becomes ' + esc(name) : ' keeps its name') + '</b><span class="hc-mono">' + (follows ? esc(lan + ' → ' + plainAddress(next.lan)) : lan ? esc(lan) + ' stays' : '') + '</span></div>';
    }).join('');
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review" aria-label="Renumber the ' + esc(what) + ' too"><div class="hc-modal-head"><div><h3>Renumber ' + (one ? 'its ' + esc(what) : 'their ' + esc(whats)) + ' too?</h3><p>' + (one ? 'This camera’s ' + esc(what) + ' is numbered after it.' : 'These cameras’ ' + esc(whats) + ' are numbered after them.') + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras hc-rio-renumbers">' + lines + '</div><p class="hc-takeover-note">A device’s name and LAN IP from Defaults follow its number. ' + (moves.some(move => !move.blank) ? 'One that is here gets its new address as a change that waits under Not sent.' : 'Nothing is sent: ' + (one ? 'this ' + esc(what) + ' isn’t' : 'these ' + esc(whats) + ' aren’t') + ' here yet.') + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Leave ' + (one ? 'it' : 'them') + '</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-rio-renumber">Renumber</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-rio-renumber"]').focus();
  }
  root.addEventListener('click', event => {
    if (!event.target.closest('button[data-action="confirm-rio-renumber"]')) return;
    const moves = rioRenumbers;
    rioRenumbers = [];
    closePageDialog();
    for (const move of moves) {
      if (move.blank) { if (blankDeviceList().includes(move.rio) && !blankNumberOwner(move.kind, move.to, move.rio)) renumberBlankDevice(move.rio, move.to); }
      else if (device(move.rio.id) && !numberTaken(move.rio, move.to)) renumberDevice(move.rio, move.to);
    }
    redrawBlankDevices();
  });

  // ----- REMI set ahead -----
  // A camera's REMI can be set before the devices are there: which RCP it goes through and which RCPs get it. For a
  // camera that waits on a blank device, all of it is kept on the camera as `preset` ({ master, to, auto }). For a camera
  // on a controller that is here, only what names a blank device is. Nothing is staged or sent for a preset. When a
  // blank device is taken over, its id in every preset becomes the real controller's, and each camera that has a real
  // Source by then gets what was set for it as ordinary changes that wait under Not sent.
  let applyingPresets = false;
  const blankReceivers = () => blankDeviceList().filter(blank => ['RCP', 'Gateway'].includes(blank.kind)).sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.number - b.number);
  // Waiting: no controller yet, and something named to wait for.
  function cameraWaits(camera) { return camera.device === '' && (!!cameraBlankDevice(camera) || camera.followMaster === true && (!!masterBlank() || !!masterController())); }
  function cameraWaitsOn(camera) { const blank = cameraBlankDevice(camera); return blank ? blank.name : 'Master RCP' + (masterName() ? ' · ' + masterName() : ''); }
  const presetOf = camera => ({ master: typeof camera.preset?.master === 'string' ? camera.preset.master : '', to: Array.isArray(camera.preset?.to) ? camera.preset.to.filter(id => typeof id === 'string') : [], auto: camera.preset?.auto === true });
  function setPreset(camera, preset) {
    const to = [...new Set(preset.to)].filter(id => id && id !== preset.master);
    if (!preset.master && !to.length) delete camera.preset;
    else camera.preset = { master: preset.master, to, ...(preset.auto && preset.master ? { auto: true } : {}) };
  }
  const targetName = id => blankDevice(id)?.name ?? controllerName(id);
  // The place a waiting camera will be on, which can't also receive it.
  const waitingSource = camera => camera.blankDevice ?? (camera.followMaster === true ? masterRcp.id : '');
  function presetDisplay(camera, field, wanted, locked) {
    const waits = !wanted.source && cameraWaits(camera), preset = presetOf(camera);
    if (field === 'remiMaster') {
      if (!waits && !blankDevice(preset.master)) return null;
      return { value: preset.master, label: preset.master ? targetName(preset.master) : 'None', none: !preset.master, locked };
    }
    if (!field.startsWith('remi:')) return null;
    const rcp = field.slice(5), blank = blankDevice(rcp);
    if (!waits && !blank) return null;
    if (rcp === (waits ? waitingSource(camera) : wanted.source)) return { label: 'Source', locked: 'This is the device the camera is on.' };
    if (rcp === preset.master) return { label: 'Master', master: true, locked: 'This is the camera’s Master RCP. Change it in the Master RCP column.' };
    return { circle: true, on: preset.to.includes(rcp), locked };
  }
  // Returns null when the edit isn't a preset, otherwise whether it changed anything.
  function presetEdit(camera, columnId, next, auto) {
    const waits = !wantedRoute(camera).source && cameraWaits(camera), preset = presetOf(camera);
    if (columnId === 'remiMaster') {
      if (!waits && !blankDevice(next)) {
        // A master that is here replaces one that was set ahead.
        if (blankDevice(preset.master)) setPreset(camera, { ...preset, master: '', auto: false });
        return null;
      }
      if (next === waitingSource(camera) && waits) next = '';
      if (preset.master === next) return false;
      setPreset(camera, { master: next, to: preset.to.filter(id => id !== next), auto });
      return true;
    }
    if (!columnId.startsWith('remi:')) return null;
    const rcp = columnId.slice(5);
    if (!waits && !blankDevice(rcp)) return null;
    if (rcp === preset.master || rcp === (waits ? waitingSource(camera) : wantedRoute(camera).source) || preset.to.includes(rcp) === !!next) return false;
    setPreset(camera, { ...preset, to: next ? [...preset.to, rcp] : preset.to.filter(id => id !== rcp) });
    return true;
  }
  // What was set ahead for a camera goes in as ordinary changes once its Source and the devices named are here.
  function applyPresets() {
    if (applyingPresets) return;
    const edits = [];
    for (const camera of cameras) {
      if (!camera.preset) continue;
      const source = wantedRoute(camera).source, preset = presetOf(camera);
      if (!source || !device(source)) continue;
      const keep = { master: preset.master, to: [], auto: preset.auto };
      if (preset.master && device(preset.master)) { if (preset.master !== source) edits.push({ rowId: camera.id, columnId: 'remiMaster', value: preset.master, auto: preset.auto }); keep.master = ''; }
      for (const id of preset.to) { if (device(id)) { if (id !== source) edits.push({ rowId: camera.id, columnId: 'remi:' + id, value: 'TRUE' }); } else if (blankDevice(id)) keep.to.push(id); }
      if (keep.master && !blankDevice(keep.master)) keep.master = '';
      setPreset(camera, keep);
    }
    if (!edits.length) { renderCameras(); remember(); return; }
    applyingPresets = true;
    try { editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true); } finally { applyingPresets = false; }
  }
  // A blank device that became a controller is that controller in every preset; one that was removed is dropped.
  function renamePresetTarget(from, to) {
    for (const camera of cameras) {
      if (!camera.preset) continue;
      const preset = presetOf(camera), swap = id => id === from ? to : id;
      setPreset(camera, { master: swap(preset.master), to: preset.to.map(swap).filter(Boolean), auto: preset.auto });
    }
  }
  // With cameras added to the master automatically, one on a RIO or its own RCP is set to go through the master ahead
  // of time too, when either of them isn't here yet.
  function presetAutoMaster(camera) {
    if (!masterAutoAdds() || !masterRcp.id || importedCamera(camera)) return false;
    const master = masterRcp.id, waits = cameraWaits(camera), source = wantedRoute(camera).source, preset = presetOf(camera);
    if (!waits && !(source && blankDevice(master))) return false;
    if (waits && (waitingSource(camera) === master || camera.followMaster === true)) return false;
    if (!waits && (source === master || masterOf(wantedRoute(camera), camera.remiMaster))) return false;
    if (preset.master) return false;
    setPreset(camera, { master, to: preset.to.filter(id => id !== master), auto: true });
    return true;
  }

  // ── A device that isn't here yet, for the camera it serves (0.5.4) ─────────────────────────────────────────────────
  // Asked for Dec 3, 2026: in Prep mode (a mode until 0.9.0), adding a RIO or RCP gave no way to say which camera it was for, and no way to
  // give it the IP of a box that wasn't answering yet. Approved from a mock-up the same day ("Yes, build it").
  // - Not here yet on the New device row opens a dialog: the camera, the number (the camera's), the name and LAN IP from
  //   Defaults, and, if known, the box (a saved one, or its 10.192 IP). A number another device of that kind already has
  //   means that device: one with no camera of its own (or any RCP or Gateway) takes the camera, a RIO with one doesn't.
  // - The Cameras column on Devices lists the cameras a device carries and picks them, on every row: a RIO's list starts
  //   with the camera of its number and closes on a pick; an RCP's or a Gateway's takes several.
  // - A camera already sent to a controller that is here stays there until the device it was given is found, then moves
  //   (`moveTo`, kept on the camera). A camera never sent goes straight to the device, here or not yet, as Source does.
  // - A box's address typed before it answers is kept on the device (`expect`). Refresh all, and a Discover started in
  //   this window, look for it there, and the box takes the device over when it answers (Clear them or Keep them when
  //   it holds cameras of its own).
  const ownCameraRows = () => cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.removeStaged && !camera.deleting);
  const cameraSent = camera => !!(camera.elementKey || camera.createState);
  const byCameraNumber = (a, b) => (Number(a.number) || 0) - (Number(b.number) || 0) || String(a.name).localeCompare(String(b.name));
  const cameraWord = camera => 'Camera ' + camera.number;
  const deviceKindOf = target => blankDevice(target.id) ? target.kind : kindOf(target);
  const deviceNumberOf = target => blankDevice(target.id) ? target.number : deviceNumber(target.number);
  // Cameras that stay on a controller that is here until the device they were given is found.
  function movingCameras(id) { return cameras.filter(camera => camera.moveTo === id); }
  // Cameras a device carries, or will: on a device that isn't here yet, the ones waiting on it and the ones moving to it.
  function deviceHolds(target) {
    const blank = blankDevice(target.id);
    return ownCameraRows().filter(camera => blank ? cameraBlankDevice(camera) === blank || camera.moveTo === blank.id : wantedRoute(camera).source === target.id).sort(byCameraNumber);
  }
  // Where a camera is now, in a few words.
  function cameraWhere(camera) {
    const blank = cameraBlankDevice(camera);
    if (blank) return { text: 'on ' + blank.name, name: blank.name, blank };
    const source = wantedRoute(camera).source, master = masterController();
    if (camera.followMaster === true && (!source || source === master?.id)) return { text: 'on Master', name: 'Master RCP' + (masterName() ? ' · ' + masterName() : ''), master: true, here: source ? device(source) : null };
    if (source && device(source)) return { text: 'on ' + controllerName(source), name: controllerName(source), here: device(source) };
    return { text: 'no controller', name: '', none: true };
  }

  // ----- Putting a camera on a device, or taking it off -----
  function assignCameraTo(camera, target) {
    const locked = assignmentDisplay(camera, 'source', cameraSetupSheet).locked;
    if (locked) { toast(locked); return false; }
    const blank = blankDevice(target.id), cameraById = new Map(cameras.map(row => [row.id, row]));
    // Sent to a controller that is here, it stays there until the device that isn't here yet is found.
    if (blank && cameraSent(camera)) {
      if (camera.moveTo === blank.id) return false;
      camera.moveTo = blank.id;
      renderLans(); renderCameras(); remember();
      toast(cameraWord(camera) + ' stays on ' + controllerName(camera.device) + ' until ' + blank.name + ' is found, then moves to it.');
      return true;
    }
    if (camera.moveTo) delete camera.moveTo;
    // As if picked in Source on Camera Configuration: Undo, Pending sends and Auto send behave the same.
    editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: target.id }], cameraById);
    return true;
  }
  function unassignCamera(camera, target) {
    if (camera.moveTo === target.id) { delete camera.moveTo; renderLans(); renderCameras(); remember(); return true; }
    const cameraById = new Map(cameras.map(row => [row.id, row]));
    // Off the master, a camera that was never sent goes back to having no Source. One that was can only move elsewhere.
    if (target.id === masterController()?.id) {
      if (cameraSent(camera)) { toast(cameraWord(camera) + ' is on ' + target.name + '. Tick it on the device it should move to.'); return false; }
      editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: 'None' }], cameraById);
      return true;
    }
    // Off any other device, it goes back to the master.
    editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: MASTER_SOURCE }], cameraById);
    return true;
  }

  // ----- The Cameras column: what a device carries, picked in Hubble's list -----
  // The cell is Hubble's multi-choice cell (the page kit's sheet): it writes the names of the cameras a device carries and
  // picks them in its list, with a check circle on each. Each pick reaches the sheet's onEdit at once with the cell's whole
  // new set (ui-device-grid.js), and pickDeviceCameras puts on or takes off what changed, as Source on Camera
  // Configuration does. A pick the page doesn't take (a camera that can only move elsewhere) leaves its circle as it was.
  // Cameras on a controller that aren't this project's own (not set up by Hubble, copies, ones being removed) are listed
  // chosen, and can't be changed here, so the cell still counts them. A RIO carries one camera: its list closes after a
  // pick and puts the keyboard back on the cell (closeAfterPick, owner decision 18). It can still hold several, and taking
  // one off leaves the list open for another. An RCP's list stays open for the next pick.
  // On Configuration a camera is given its device in its own row, and only there (owner, Dec 11, 2026: "cameras are
  // assigned only from the camera's own row, and the Cameras column on Devices becomes read-only"). The cell lists what
  // the device carries, or will: the project's cameras first, then what else is on it.
  const camerasCellReason = 'A camera is given its device in its own row, under Controller.';
  function deviceCamerasText(target) {
    const list = ownCameraRows(), held = deviceHolds(target).sort(byCameraNumber);
    const others = blankDevice(target.id) ? [] : cameras.filter(camera => camera.device === target.id && !list.includes(camera)).sort(byCameraNumber);
    return [...held, ...others.filter(camera => !held.includes(camera))].map(camera => camera.number + ' · ' + (camera.name || 'Camera')).join(', ');
  }
  function deviceCamerasCell(target) { return { value: deviceCamerasText(target), readOnly: true }; }
  // The column is wide enough for a camera's number and name.
  const deviceSheetColumnsBeforePick = deviceSheetColumns;
  deviceSheetColumns = function(...args) { return deviceSheetColumnsBeforePick(...args).map(column => column.id === 'cameras' ? { ...column, width: 180 } : column); };
  // A pick, or a set pasted, filled, cleared or undone into the cell. Returns whether anything changed.
  function pickDeviceCameras(id, value) {
    const target = device(id) ?? blankDevice(id), chosen = sheetChosenValues(value);
    if (!target) return false;
    if (chosen === undefined) { toast('Pick cameras from the list in the cell'); renderLans(); return false; }
    const want = new Set(chosen), held = deviceHolds(target), heldIds = new Set(held.map(camera => camera.id));
    let changed = false;
    for (const camera of ownCameraRows().sort(byCameraNumber)) if (want.has(camera.id) && !heldIds.has(camera.id)) changed = assignCameraTo(camera, target) || changed;
    for (const camera of held) if (!want.has(camera.id) && cameras.includes(camera)) changed = unassignCamera(camera, device(id) ?? blankDevice(id) ?? target) || changed;
    if (!changed) renderLans();
    return changed;
  }

  // ----- Camera Configuration says when a camera's Source isn't here yet, or where it is moving -----
  const assignmentCellBeforePick = assignmentCell;
  assignmentCell = function(camera, field, sheetId = allCamerasSheet) {
    const markup = assignmentCellBeforePick(camera, field, sheetId);
    if (field !== 'source' || sheetId !== cameraSetupSheet) return markup;
    const moving = camera.moveTo ? blankDevice(camera.moveTo) : null;
    const blank = cameraBlankDevice(camera), note = blank ? 'planned' : moving ? 'moving to ' + moving.name : '';
    const tip = blank ? blank.name + ' is planned: its box isn’t here yet' : moving ? 'Stays on ' + controllerName(camera.device) + ' until ' + moving.name + ' is found, then moves to it' : '';
    // Drawn beside the name (workbook-controls.css), so the cell still reads, copies and sorts as the device's name.
    return note && markup.startsWith('<span class="cv-cell-value') ? '<span data-later="' + esc(note) + '" data-hubble-tip="' + esc(tip) + '" ' + markup.slice(6) : markup;
  };

  // ----- The dialog for Not here yet -----
  let blankAdd = null;
  const lanWithMask = (text, kind) => { const [address, mask = String(defaults.devices[kind]?.mask || '16')] = String(text).trim().split('/'); return { address, mask, value: address + '/' + Number(mask), valid: ipv4(address) && /^\d{1,2}$/.test(mask) && Number(mask) <= 32 }; };
  // Who already uses an address: a device in the list, by its own addresses or a LAN one, or one that isn't here yet.
  function addressOwner(address, { lan = true, expect = true, except = null } = {}) {
    const d = devices.find(item => [item.base, item.address, item.alias].includes(address) || lans.some(row => row.device === item.id && [row.current, row.planned].some(value => plainAddress(value) === address)));
    if (d) return { name: d.name, here: true };
    const blank = blankDeviceList().find(item => item !== except && ((lan && plainAddress(item.lan) === address) || (expect && item.expect === address)));
    return blank ? { name: blank.name, here: false, expect: blank.expect === address } : null;
  }
  function blankAddFirstCamera(kind) {
    // The first camera with no device of its own yet: on the master, or with no Source.
    return ownCameraRows().sort(byCameraNumber).find(camera => !camera.moveTo && !cameraBlankDevice(camera) && (cameraWhere(camera).master || cameraWhere(camera).none)) ?? null;
  }
  function openBlankAddDialog(kind) {
    if (!deviceKinds.includes(kind)) return;
    const camera = blankAddFirstCamera(kind);
    blankAdd = { kind, camera: camera?.id ?? '', number: '', name: '', lan: '', box: '', typed: { number: false, name: false, lan: false } };
    followBlankAddCamera();
    const label = kindSingular[kind] ?? kind, field = (name, title, control, wide = true) => '<div class="hc-project-field' + (wide ? '' : ' hc-blank-add-narrow') + '">' + title + control + '<span class="hc-field-line" data-blank-add-line="' + name + '"></span></div>';
    const input = (name, extra = '') => '<input data-hubble-field data-hubble-key="blank-add:' + name + '" data-blank-add-field="' + name + '" spellcheck="false" autocomplete="off"' + extra + '>';
    const cameraOptions = ownCameraRows().sort(byCameraNumber).map(row => {
      const model = String(row.model || '').startsWith('Choose') ? '' : String(row.model || '');
      return '<option value="' + esc(row.id) + '" data-note="' + esc(row.moveTo ? 'moving to ' + (blankDevice(row.moveTo)?.name ?? 'another device') : cameraWhere(row).text) + '">' + esc(row.number + ' · ' + (row.name || 'Camera') + (model ? ' · ' + model : '')) + '</option>';
    }).join('');
    modalLayer.innerHTML = '<section class="hc-modal hc-project-modal hc-blank-add-modal" aria-label="' + esc('Plan ' + aKind(label)) + '"><div class="hc-modal-head"><div><h3>Plan ' + esc(aKind(label)) + '</h3><p>It waits in Devices, planned, until its box is found. Nothing is sent now.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-project-form">' +
      field('camera', 'For camera', '<select data-hubble-field data-hubble-key="blank-add:camera" data-blank-add-field="camera" aria-label="For camera">' + (cameraOptions ? '<optgroup label="Cameras">' + cameraOptions + '</optgroup><optgroup data-separator>' : '') + '<option value="">No camera yet</option>' + (cameraOptions ? '</optgroup>' : '') + '</select>') +
      '<div class="hc-blank-add-row">' + field('number', 'Number', input('number', ' inputmode="numeric" maxlength="3"')) + field('name', 'Name', input('name', ' maxlength="160"')) + field('lan', 'LAN IP', input('lan')) + '</div>' +
      field('box', 'Which box', '<div class="hc-box-combo">' + input('box', ' placeholder="Not known yet · pick a saved ' + esc(label) + ' or type its 10.192 IP"') + '<button type="button" class="hc-box-combo-open" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="blank-add:box-list" data-action="blank-add-box-list" aria-label="' + esc('Saved and found ' + (kindPlural[kind] ?? kind)) + '" tabindex="-1">' + dropdownChevron + '</button></div>') +
      '</div><p class="hc-project-note hc-blank-add-note" data-blank-add-note></p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-blank-add"></button></div></section>';
    openPageDialog();
    icons();
    mountBoxMenu(modalLayer.querySelector('[data-action="blank-add-box-list"]'));
    const select = modalLayer.querySelector('[data-blank-add-field="camera"]');
    select.value = blankAdd.camera;
    syncBlankAdd({ fill: true });
    // The keyboard starts on the main button when everything is filled in, else on the camera list.
    const confirm = modalLayer.querySelector('[data-action="confirm-blank-add"]');
    (confirm.disabled ? modalLayer.querySelector('[data-blank-add-field="camera"]') : confirm)?.focus();
  }
  // Number, name and LAN IP follow the camera until they are typed over.
  function followBlankAddCamera() {
    const f = blankAdd, camera = cameras.find(row => row.id === f.camera), from = Number(camera?.number);
    if (!f.typed.number) f.number = String(Number.isInteger(from) && from >= 1 && from <= highestNumber ? from : nextBlankNumber(f.kind));
    followBlankAddNumber();
  }
  function followBlankAddNumber() {
    const f = blankAdd, number = Number(f.number), made = Number.isInteger(number) && number >= 1 && number <= highestNumber ? blankDefaults(f.kind, number) : null;
    if (made && !f.typed.name) f.name = made.name;
    if (made && !f.typed.lan) f.lan = made.lan;
  }
  function blankAddCheck() {
    const f = blankAdd, kind = f.kind, label = kindSingular[kind] ?? kind, camera = cameras.find(row => row.id === f.camera) ?? null;
    const out = { camera: ['', ''], number: ['', ''], name: ['', ''], lan: ['', ''], box: ['', ''], note: '', primary: '', blocked: false, owner: null, defer: false };
    const bad = (key, text) => { out[key] = [text, 'bad']; out.blocked = true; };
    const number = /^\d{1,3}$/.test(f.number.trim()) ? Number(f.number) : NaN;
    if (!Number.isInteger(number) || number < 1 || number > highestNumber) bad('number', 'Enter a number from 1 to ' + highestNumber);
    // A number a device of this kind already has means that device.
    const owner = Number.isInteger(number) ? devices.find(d => kindOf(d) === kind && deviceNumber(d.number) === number) ?? blankDeviceList().find(blank => blank.kind === kind && blank.number === number) ?? null : null;
    const ownerBlank = owner ? blankDevice(owner.id) : null, others = owner ? deviceHolds(owner).filter(row => row !== camera) : [];
    out.owner = owner;
    if (owner) {
      if (camera && deviceHolds(owner).includes(camera)) bad('camera', cameraWord(camera) + ' is already on ' + owner.name);
      else if (!camera) bad('number', label + ' ' + number + ' is already ' + owner.name + '. Type another number.');
      else if (kind === 'RIO' && others.length) bad('number', label + ' ' + number + ' is ' + owner.name + ', which has ' + cameraWord(others[0]));
      else out.number = [label + ' ' + number + ' is ' + owner.name, 'warn'];
      out.name = [ownerBlank ? 'Already on Devices, ' + (others.length ? others.length + (others.length === 1 ? ' camera' : ' cameras') : 'no camera yet') : 'Here now', 'warn'];
      out.lan = [owner.name + '’s LAN IP', ''];
    } else {
      const made = Number.isInteger(number) ? blankDefaults(kind, number) : null, row = defaults.devices[kind];
      if (Number.isInteger(number)) out.number = [camera && Number(camera.number) === number ? 'Same as camera' : '', ''];
      if (!f.name.trim()) bad('name', 'A device needs a name');
      else out.name = [made && f.name === made.name && row?.name ? 'Defaults: ' + row.name : '', ''];
      if (!f.lan.trim()) out.lan = [row?.lan ? 'No LAN IP' : 'Defaults have none for ' + (kindPlural[kind] ?? kind), ''];
      else {
        const lan = lanWithMask(f.lan, kind), taken = lan.valid ? addressOwner(lan.address, { expect: false }) : null;
        if (!lan.valid) bad('lan', 'Enter a LAN IP such as 10.20.101.105/16');
        else if (taken) bad('lan', 'Already ' + taken.name + '’s LAN IP');
        else out.lan = [made && plainAddress(f.lan) === plainAddress(made.lan) && row?.lan ? 'Defaults: ' + row.lan : '', ''];
      }
    }
    // The box: optional, and only for a device that isn't here.
    const box = f.box.trim();
    if (owner && !ownerBlank) out.box = [owner.name + ' is here', ''];
    else if (box) {
      const taken = ipv4(box) ? addressOwner(box, { lan: true, expect: true, except: ownerBlank }) : null;
      if (!ipv4(box)) bad('box', 'Enter an IP address such as 10.192.90.153');
      else if (taken?.here) bad('box', 'That is ' + taken.name + ', which is already on Devices');
      else if (taken) bad('box', taken.expect ? taken.name + ' is already waiting for that box' : 'That is ' + taken.name + '’s LAN IP');
      else out.box = ['Hubble takes it over when that box answers there.', ''];
    } else out.box = ['Optional. Hubble takes it over the moment that box answers.', ''];
    // What happens to the camera.
    const target = owner?.name ?? (f.name.trim() || label), targetHere = !!owner && !ownerBlank, where = camera ? cameraWhere(camera) : null;
    if (camera && !out.camera[0]) {
      if (cameraSent(camera) && !targetHere) { out.defer = true; out.camera = [cameraWord(camera) + ' is on ' + controllerName(camera.device) + ', which is here. It stays there until ' + target + ' is found.', 'warn']; }
      else if (cameraSent(camera)) out.camera = [cameraWord(camera) + ' moves from ' + controllerName(camera.device) + ' to ' + target + '.', 'warn'];
      else if (where.blank) out.camera = ['Waits on ' + where.blank.name + ' now. It moves to this ' + label + '.', ''];
      else if (where.master) out.camera = ['On ' + where.name + ' now. Its Device becomes this ' + label + '.', ''];
      else if (where.here) out.camera = ['On ' + where.name + ' now. Its Device becomes this ' + label + '.', ''];
      else out.camera = ['No controller yet. Its Device becomes this ' + label + '.', ''];
    } else if (!camera) out.camera = ['No camera for now. Pick one later in the Cameras column on Devices.', ''];
    // The note under the fields, and the button.
    const master = masterController() ?? masterBlank(), autoTo = camera && masterAutoAdds() && master && master.id !== owner?.id;
    if (!camera) out.note = 'Nothing is sent now.';
    else if (out.defer) out.note = 'When ' + target + ' is found, ' + cameraWord(camera) + ' moves to it from ' + controllerName(camera.device) + '. The move waits under Not sent.';
    else if (targetHere) out.note = cameraWord(camera) + '’s Device becomes ' + target + '. ' + (ui.sendMode === 'Auto send' ? 'Send mode is Auto send, so the move is sent now.' : 'The move waits under Not sent until you press Send.');
    else out.note = cameraWord(camera) + '’s Device becomes ' + target + '.' + (autoTo ? ' Auto add sends it on to ' + master.name + ', the Master, once it’s here.' : ' Nothing is sent now.');
    out.primary = owner ? 'Use ' + owner.name + (camera ? ' for ' + cameraWord(camera) : '') : 'Add ' + target + (out.defer ? ' for ' + cameraWord(camera) : '');
    return out;
  }
  function syncBlankAdd({ fill = false } = {}) {
    const layer = modalLayer, form = layer.querySelector('.hc-blank-add-modal');
    if (!blankAdd || !form) return;
    const check = blankAddCheck(), owner = check.owner, ownerBlank = owner ? blankDevice(owner.id) : null;
    const field = name => form.querySelector('[data-blank-add-field="' + name + '"]');
    // A device that is already in the list shows its own name and LAN IP, which are changed on its row.
    const shown = { number: blankAdd.number, name: owner ? owner.name : blankAdd.name, lan: owner ? (ownerBlank ? owner.lan : deviceNetwork(owner).lan[0]?.planned ?? '') : blankAdd.lan, box: owner && !ownerBlank ? '' : ownerBlank && !blankAdd.box && owner.expect ? owner.expect : blankAdd.box };
    for (const name of ['number', 'name', 'lan', 'box']) {
      const box = field(name);
      if (!box) continue;
      if ((fill || document.activeElement !== box) && box.value !== shown[name]) box.value = shown[name] ?? '';
      const fixed = !!owner && (name === 'name' || name === 'lan') || name === 'box' && !!owner && !ownerBlank;
      box.readOnly = fixed;
      box.classList.toggle('hc-mono', (name === 'lan' || name === 'box') && !!box.value);
      if (check[name][1] === 'bad') box.setAttribute('aria-invalid', 'true'); else box.removeAttribute('aria-invalid');
    }
    form.querySelector('[data-action="blank-add-box-list"]').disabled = !!owner && !ownerBlank;
    for (const name of ['camera', 'number', 'name', 'lan', 'box']) {
      const line = form.querySelector('[data-blank-add-line="' + name + '"]');
      line.textContent = check[name][0];
      setTip(line, check[name][0]);
      line.dataset.tone = check[name][1];
    }
    form.querySelector('[data-blank-add-note]').textContent = check.note;
    const confirm = form.querySelector('[data-action="confirm-blank-add"]');
    confirm.textContent = check.primary;
    confirm.disabled = check.blocked;
  }
  function confirmBlankAdd() {
    if (!blankAdd) return;
    const check = blankAddCheck();
    if (check.blocked) return;
    const f = blankAdd, camera = cameras.find(row => row.id === f.camera) ?? null, box = f.box.trim();
    let target = check.owner;
    if (!target) {
      if (blankDeviceList().length >= 128) { toast('That is as many devices as can wait at once'); return; }
      target = addBlankDevice(f.kind, Number(f.number));
      target.name = f.name.trim().slice(0, 160);
      target.lan = f.lan.trim() ? lanWithMask(f.lan, f.kind).value : '';
    }
    blankAdd = null;
    forgetBoxMenu();
    closePageDialog();
    if (camera) assignCameraTo(camera, target);
    redrawBlankDevices();
    toast((check.owner ? camera ? cameraWord(camera) + ' is on ' + target.name + '.' : '' : target.name + ' added' + (camera ? ' for ' + cameraWord(camera) : '') + '.') + (blankDevice(target.id) ? ' Nothing is sent: ' + target.name + ' is planned.' : ''));
    // A box said to be somewhere is looked for there now, and kept on the row if it doesn't answer yet.
    if (box && blankDevice(target.id) && box !== target.expect) void takeOverByAddress(target, box);
  }
  // Which box: the saved and found boxes of the kind, in Hubble's menu from the button at the end of the box. A pick puts
  // its address in the box, which can also be typed in.
  let boxMenu = null;
  function forgetBoxMenu() { boxMenu?.close(); boxMenu?.dispose?.(); boxMenu = null; }
  const savedBoxesGroup = plural => 'Saved ' + plural + ' that aren’t on Devices';
  function boxMenuItems() {
    const f = blankAdd;
    if (!f) return [];
    const label = kindSingular[f.kind] ?? f.kind, plural = kindPlural[f.kind] ?? f.kind, address = item => item.base || item.address, current = f.box.trim();
    const saved = savedNotInList().filter(item => item.kind === f.kind && (item.base || item.address)), found = foundDevices().filter(candidate => candidate.kind === f.kind);
    const pick = value => () => {
      if (!blankAdd) return;
      blankAdd.box = value;
      const input = modalLayer.querySelector('[data-blank-add-field="box"]');
      if (input) { input.value = value; input.focus(); }
      syncBlankAdd();
    };
    // The box chosen now says so at its end, after its address.
    const item = (id, name, value, group) => ({ id, label: name, group, onSelect: pick(value), ...(value || id === 'none' ? { note: [value, current === value ? 'chosen' : ''].filter(Boolean).join(' · ') } : {}) });
    return [item('none', 'Not known yet', '', 'none'),
      ...saved.map(entry => item('saved:' + address(entry), entry.serial, address(entry), savedBoxesGroup(plural))),
      ...found.map(candidate => item('found:' + address(candidate), candidate.name || candidate.serial, address(candidate), 'Found by Discover')),
      ...(!saved.length && !found.length ? [{ id: 'nothing', label: 'No saved or found ' + label, group: 'Found by Discover', disabledReason: 'Type its 10.192 IP' }] : [])];
  }
  function mountBoxMenu(button) {
    forgetBoxMenu();
    if (!button || !blankAdd) return;
    const plural = kindPlural[blankAdd.kind] ?? blankAdd.kind;
    boxMenu = mountMenu({ anchor: button, items: boxMenuItems, label: 'Saved and found ' + plural,
      groupLabels: { [savedBoxesGroup(plural)]: savedBoxesGroup(plural), 'Found by Discover': 'Found by Discover' }, onError: error => toast(error.message) });
  }
  root.addEventListener('input', event => {
    const element = event.target;
    const name = blankAdd && element.dataset?.blankAddField;
    if (!name || name === 'camera') return;
    blankAdd[name] = element.value;
    if (name in blankAdd.typed) blankAdd.typed[name] = true;
    if (name === 'number') followBlankAddNumber();
    syncBlankAdd();
  });
  root.addEventListener('change', event => {
    const element = event.target;
    if (!blankAdd || element.dataset?.blankAddField !== 'camera') return;
    blankAdd.camera = element.value;
    followBlankAddCamera();
    syncBlankAdd({ fill: true });
  });
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (!button) return;
    if (button.dataset.action === 'confirm-blank-add') confirmBlankAdd();
    else if (button.dataset.action === 'close-modal' && blankAdd) { blankAdd = null; forgetBoxMenu(); }
  });
  root.addEventListener('keydown', event => {
    if (!blankAdd || !event.target.closest?.('.hc-blank-add-modal')) return;
    if (event.key === 'Escape') { if (boxMenu?.isOpen()) return; blankAdd = null; forgetBoxMenu(); return; }
    // Enter in a box adds, as the main button does. Down in Which box opens its menu.
    if (event.key === 'Enter' && event.target.matches('input[data-blank-add-field]')) { event.preventDefault(); confirmBlankAdd(); }
    if (event.key === 'ArrowDown' && event.target.matches('[data-blank-add-field="box"]') && boxMenu && !boxMenu.isOpen()) { event.preventDefault(); boxMenu.open(); }
  });

  // ----- A box expected at an address takes its device over once it answers there -----
  let lookingForBoxes = false, scanStartedAt = 0;
  async function lookForExpectedBoxes() {
    if (lookingForBoxes || !moduleBridge || moduleBridge.preview) return;
    lookingForBoxes = true;
    try {
      for (const blank of blankDeviceList().filter(item => item.expect)) {
        if (!blankDeviceList().includes(blank) || !blank.expect || deviceAddBusy || pageDialogOpen()) break;
        if (devices.some(d => [d.base, d.address, d.alias].includes(blank.expect))) continue;
        let candidate = null;
        try { candidate = (await moduleBridge.probe(blank.expect)).device; } catch { continue; }
        if (!candidate || candidate.kind !== blank.kind || devices.some(d => d.serial === candidate.serial)) continue;
        manualDiscoveries.set(candidate.serial, candidate);
        mergeDiscoveries();
        await takeOver(blank, candidate.id);
      }
    } finally { lookingForBoxes = false; }
  }
  const refreshLiveBeforeBoxes = refreshLive;
  refreshLive = async function(...args) { const result = await refreshLiveBeforeBoxes(...args); await lookForExpectedBoxes(); return result; };
  // Discover's finds are shared by every window. Only the window that started the search takes a box over, so two
  // windows never both add it.
  const startLiveScanBeforeBoxes = startLiveScan;
  // A search started here counts for five minutes, longer than a sweep of a /16 takes.
  startLiveScan = function(...args) { scanStartedAt = Date.now(); return startLiveScanBeforeBoxes(...args); };
  const mergeDiscoveriesBeforeBoxes = mergeDiscoveries;
  mergeDiscoveries = function(...args) {
    const result = mergeDiscoveriesBeforeBoxes(...args);
    if (Date.now() - scanStartedAt < 300000 && !lookingForBoxes && !deviceAddBusy && !pageDialogOpen()) {
      for (const blank of blankDeviceList().filter(item => item.expect)) {
        const candidate = results.find(item => item.kind === blank.kind && !devices.some(d => d.serial === item.serial) && [item.base, item.address, ...(item.addresses || [])].includes(blank.expect));
        if (candidate) { queueMicrotask(() => { if (blankDeviceList().includes(blank) && !deviceAddBusy && !pageDialogOpen()) void takeOver(blank, candidate.id); }); break; }
      }
    }
    return result;
  };


  // ── A camera number a controller has twice ─────────────────────────────────
  // A controller can list a number twice: its own camera and a copy of another controller's camera
  // under the same number, or two cameras of its own. Keys still work, because the controller's own
  // camera wins over a copy and its own cameras go together (`numberedCameras` in the control
  // service). This only says so: a mark in the row's gutter on Camera Configuration, a chip beside
  // Pending sends and a list that floats over the sheet. None of it moves anything on the page.
  const conflictCount = count => count === 2 ? 'two' : count === 3 ? 'three' : String(count);
  const conflictNames = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
  function numberConflicts() {
    const groups = new Map();
    for (const camera of cameras) {
      const number = Number(camera.number);
      if (!camera.device || !device(camera.device) || !Number.isInteger(number) || number < 1) continue;
      const key = camera.device + '\n' + number;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(camera);
    }
    const order = orderedDevices().map(item => item.id);
    return [...groups.values()].filter(rows => rows.length > 1).map(rows => {
      const controller = device(rows[0].device), number = Number(rows[0].number);
      const name = row => String(row.name || '').trim() || 'Camera ' + number;
      const own = rows.filter(row => !importedCamera(row)), used = own.length ? own : rows;
      // One the controller has that isn't the project's (Not set up by Hubble) was called its own until Dec 12, 2026.
      const parts = rows.map(row => ({ name: name(row), own: !importedCamera(row), outside: !importedCamera(row) && row.foreign === true, from: importedCamera(row) ? remiDeviceName(row.remi?.peer ?? row.remi?.origin?.serial) : '' }));
      const what = part => part.outside ? 'not set up by Hubble' : part.own ? 'its own' : 'copied from ' + part.from;
      const listed = parts.length === 2
        ? parts[0].name + ', ' + what(parts[0]) + ', and ' + parts[1].name + ', ' + what(parts[1])
        : conflictNames(parts.map(part => part.name + ' (' + what(part) + ')'));
      const where = 'Keys for camera ' + number + ' on ' + controller.name;
      const usedNames = used.map(name);
      return {
        controller, number, rows, parts, used, usedNames, where,
        tip: controller.name + ' has ' + conflictCount(rows.length) + ' cameras numbered ' + number + ': ' + listed + '. ' + where + (used.length === 1 ? ' use ' + usedNames[0] + '.' : ' act on ' + conflictNames(usedNames) + ' together.'),
      };
    }).sort((a, b) => order.indexOf(a.controller.id) - order.indexOf(b.controller.id) || a.number - b.number);
  }
  // A copy is folded into its camera's row on Camera Configuration, so that row carries the mark for it.
  function conflictTips(conflicts) {
    const tips = new Map(), { parents } = routeTree();
    for (const conflict of conflicts) for (let row of conflict.rows) {
      for (let hops = 0; parents.has(row) && hops < 8; hops++) row = parents.get(row);
      const lines = tips.get(row.id) ?? [];
      if (!lines.includes(conflict.tip)) lines.push(conflict.tip);
      tips.set(row.id, lines);
    }
    return tips;
  }
  let paintedConflicts = null;
  const conflictChip = document.createElement('button'), conflictList = document.createElement('div');
  Object.assign(conflictChip, { type: 'button', className: 'hc-conflict-chip', hidden: true });
  conflictChip.setAttribute('data-hubble-button', 'quiet');
  conflictChip.setAttribute('data-hubble-key', 'number-conflicts');
  conflictChip.innerHTML = icon('triangle-alert') + '<span data-role="number-conflict-count"></span>';
  // It comes and goes, so it leads the group held to the right edge: appearing moves nothing beside it.
  root.querySelector('#hc-setup [data-strip="view"]').prepend(conflictChip);
  conflictList.className = 'hc-conflict-list';
  conflictList.innerHTML = '<strong data-hubble-popover-title>Numbers used twice</strong><div data-role="number-conflict-items"></div>';
  // Hubble's popover under the button: it opens on a press, and Escape, a press elsewhere or the button again closes it.
  const conflictPopover = mountPopover({ anchor: conflictChip, body: conflictList, label: 'Numbers used twice', align: 'end', onOpen: () => { setPendingSendsOpen(false); paintNumberConflicts(); } });
  // A popover's width is the page's to set (Hubble's is 260px): the list is as wide as it was before the kit.
  conflictPopover.element.style.width = 'min(380px, calc(100vw - 16px))';
  function conflictItemMarkup(conflict) {
    const used = conflict.usedNames.map(name => '<b>' + esc(name) + '</b>');
    return '<div class="hc-conflict-item"><strong>' + esc('Camera ' + conflict.number + ' on ' + conflict.controller.name) + '</strong><ul>' +
      conflict.parts.map(part => '<li><span>' + esc(part.name) + '</span><span>' + esc(part.outside ? 'not set up by Hubble' : part.own ? 'its own camera' : 'copied from ' + part.from) + '</span></li>').join('') + '</ul>' +
      '<p>' + esc(conflict.where) + (used.length === 1 ? ' use ' + used[0] : ' act on ' + conflictNames(used) + ' together') + '. Renumber or remove one to clear this.</p></div>';
  }
  function paintNumberConflicts() {
    const conflicts = numberConflicts(), tips = conflictTips(conflicts);
    const sheet = $('setup-sheet');
    for (const mark of sheet.querySelectorAll('.hc-conflict-mark')) if (!tips.has(mark.closest('tr')?.dataset.id)) mark.remove();
    let drawn = false;
    for (const [id, lines] of tips) {
      const gutter = [...sheet.querySelectorAll('tr[data-id]')].find(row => row.dataset.id === id)?.querySelector('td.hc-camera-row-gutter');
      if (!gutter) continue;
      const tip = lines.join(' '), mark = gutter.querySelector('.hc-conflict-mark');
      if (mark?.dataset.hubbleTip === tip) continue;
      gutter.innerHTML = '<span class="hc-conflict-mark" data-hubble-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '">' + icon('triangle-alert') + '</span>';
      drawn = true;
    }
    if (conflictChip.hidden !== !conflicts.length) conflictChip.hidden = !conflicts.length;
    setText(conflictChip.querySelector('[data-role="number-conflict-count"]'), conflicts.length + (conflicts.length === 1 ? ' number used twice' : ' numbers used twice'));
    if ((!conflicts.length || tab !== 'setup') && conflictPopover.isOpen()) conflictPopover.close();
    if (conflictPopover.isOpen()) {
      const markup = conflicts.map(conflictItemMarkup).join('');
      if (markup !== paintedConflicts) { conflictList.querySelector('[data-role="number-conflict-items"]').innerHTML = markup; paintedConflicts = markup; }
    }
    if (drawn) icons();
  }
  const renderBeforeConflicts = renderCameras;
  renderCameras = function(...args) { const drawn = renderBeforeConflicts(...args); paintNumberConflicts(); return drawn; };
  // Every edit and every send ends here, so a number typed over, a camera moved or a copy taken off updates the marks.
  const paintPendingBeforeConflicts = paintPendingSends;
  paintPendingSends = function() { paintPendingBeforeConflicts(); paintNumberConflicts(); };
  const setPendingOpenBeforeConflicts = setPendingSendsOpen;
  setPendingSendsOpen = function(open) { if (open && conflictPopover.isOpen()) conflictPopover.close(); setPendingOpenBeforeConflicts(open); paintNumberConflicts(); };
  const setTabBeforeConflicts = setTab;
  setTab = function(...args) { setTabBeforeConflicts(...args); paintNumberConflicts(); };

  // ── Devices on Hubble's grid ─────────────────────────────────────────────────────────────────
  // The Devices sheet is a grid like the camera sheets (asked for Nov 27, 2026): click, drag or
  // Shift+arrows select, typing, F2 or a double-click edits a cell's box, Enter moves down as in the
  // Button Matrix, and Delete, paste and the fill handles work on a selection. Hubble keeps undo and
  // redo for it (module-spreadsheet-history-v1): Command+Z and Shift+Command+Z step back and forward
  // through cell edits and removed devices. An address change still waits under Not sent, or goes
  // at once in Auto send, whether it was typed or undone.
  let deviceGrid = null, deviceGridReady = null, replayingDeviceStep = false;
  // Hubble draws each cell's state (module-spreadsheet-cell-states-v1): what a device reports is read-only, Status is a
  // dot and a word, a change the device does not have yet carries Not sent (Pending while the device is offline), an
  // offline device's last known values are dimmed, and a value that was refused is outlined. It draws the sheet as lanes
  // too. `deviceGridDrawn` is true once Hubble's grid is mounted on the sheet. `var`, because the sheet is drawn before
  // this file is reached.
  var deviceGridDrawn = false;
  const deviceSendingResults = ['Pending', 'In sync', 'Verified', 'Sending', 'Verifying', 'Queued', 'Offline · unsent'];
  // ── Lanes ──
  // Hubble draws the sheet as lanes (module-spreadsheet-lanes-v1): one table of joined groups (Device, LAN
  // IP settings, WAN settings, State) with a divider between them, a header over each that Hubble draws with its
  // collapse box, a heading over each kind of device, and a strip under the table that counts the devices and what is
  // not sent. The sheet is drawn again from markup on every change, so each header, footer and heading is mounted once
  // in an element of its own and moved into its place in the new markup (ui-device-sheet.js leaves a slot for it).
  const deviceLaneParts = new Map();
  /** Changes on this sheet that their devices do not have yet: address rows, by LAN or WAN. */
  const deviceNotSent = wan => lans.filter(row => row.pending && !row.readOnly && (row.type === 'WAN') === wan && device(row.device));
  function deviceNotSentFooter(wan) {
    const rows = deviceNotSent(wan), held = new Set(rows.filter(row => device(row.device).online === false).map(row => device(row.device).name));
    if (!rows.length) return {};
    return { text: rows.length + ' not sent', ...(held.size ? { warning: 'Waiting for ' + (held.size === 1 ? [...held][0] : held.size + ' devices') } : {}) };
  }
  /** One group of the sheet's columns, as the lane Hubble draws over it. */
  function deviceLaneGroup(id) {
    const named = list => list.map(([column, label]) => ({ id: column, label: label || 'Remove' }));
    if (id === 'lan') return { id, label: deviceGroups.lan.label, columns: named(deviceGroups.lan.open), expanded: deviceSheet.lanOpen, collapsedColumnIds: ['lan1'], footer: deviceNotSentFooter(false) };
    if (id === 'wan') return { id, label: deviceGroups.wan.label, columns: named([...deviceGroups.wan.closed, ...deviceGroups.wan.open]), expanded: deviceSheet.wanOpen, collapsedColumnIds: ['wan'], footer: deviceNotSentFooter(true) };
    const columns = deviceSheetColumns().filter(column => deviceLaneOf(column) === id).map(column => ({ id: column.id, label: column.label || 'Remove' }));
    // These two have nothing to hide, so Hubble gives them no collapse box.
    const group = { id, label: id === 'device' ? 'Device' : 'State', columns, expanded: true, collapsedColumnIds: columns.map(column => column.id) };
    if (id !== 'device') return group;
    const waiting = blankDeviceList().length, offline = devices.filter(d => d.online === false).length;
    return { ...group, footer: { text: plural(devices.length, 'managed device') + (waiting ? ' · ' + waiting + ' planned' : ''), ...(offline ? { warning: offline + ' offline' } : {}) } };
  }
  /** The line over the rows of one kind of device, or over what was found on the network. */
  function deviceLaneHeading(kind) {
    if (kind === 'found') { const count = deviceGridHost()?.querySelectorAll('tr[data-device-found]').length ?? 0; return { label: 'Found on the network', subLabel: count + ' · Not added yet' }; }
    const count = deviceGridHost()?.querySelector('tr[data-device-section="' + CSS.escape(kind) + '"]')?.dataset.deviceSectionCount ?? '0';
    return { label: kindPlural[kind] ?? kind, subLabel: count + ' · Defaults: ' + deviceSectionNote(kind) };
  }
  function mountDeviceLanePart(key) {
    const [type, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    const part = { slot: document.createElement('div'), controls: null, gone: false };
    part.slot.className = 'cv-lane-slot';
    const keep = mounted => { if (part.gone) mounted.dispose(); else { part.controls = mounted; mounted.refresh(); } };
    if (type === 'heading') void mountSpreadsheetLaneHeading({ root: part.slot, getHeading: () => deviceLaneHeading(id), onError: error => toast(error.message) }).then(keep, () => {});
    else if (type === 'header') {
      // The header and the footer of a lane are one control. The footer's slot is placed like the header's.
      const footer = { slot: document.createElement('div'), controls: null, gone: false };
      footer.slot.className = 'cv-lane-slot';
      deviceLaneParts.set('footer:' + id, footer);
      void mountSpreadsheetColumnGroup({ root: part.slot, footer: footer.slot, getGroup: () => deviceLaneGroup(id),
        onChange(next) {
          if (id !== 'lan' && id !== 'wan' || next.expanded === deviceSheet[id + 'Open']) return;
          deviceSheet[id + 'Open'] = next.expanded; renderDeviceSheet(); remember();
        }, onError: error => toast(error.message) }).then(keep, () => {});
    }
    return part;
  }
  /** After a draw: every cell says where it is in the lane, and the headers, footers and headings go into their slots. */
  function placeDeviceLanes() {
    const host = deviceGridHost(), table = host?.querySelector('table[data-device-sheet]');
    if (!deviceGridDrawn || !table) return;
    const columns = deviceSheetColumns(), dividers = new Set();
    for (const [index, column] of columns.entries()) if (index && deviceLaneOf(column) !== deviceLaneOf(columns[index - 1])) dividers.add(index);
    const lastRow = table.tFoot?.rows[0] ?? table.tBodies[0]?.rows[table.tBodies[0].rows.length - 1];
    for (const row of table.rows) {
      let index = 0;
      for (const cell of row.cells) {
        const span = cell.colSpan || 1;
        if (!cell.hasAttribute(SPREADSHEET_LANE_ATTRIBUTES.heading)) {
          // One lane across the table: its outer corners are the table's, and a group's first column takes the divider.
          const words = [index === 0 ? 'start' : '', index + span >= columns.length ? 'end' : '', row === table.rows[0] ? 'top' : '', row === lastRow ? 'bottom' : '', dividers.has(index) ? 'divider' : ''].filter(Boolean).join(' ');
          if (cell.getAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell) !== words) cell.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.cell, words);
        }
        index += span;
      }
    }
    const seen = new Set();
    for (const place of table.querySelectorAll('[data-device-lane-slot]')) {
      const key = place.dataset.deviceLaneSlot;
      seen.add(key);
      if (key.startsWith('header:')) seen.add('footer:' + key.slice(7));
      const part = deviceLaneParts.get(key) ?? mountDeviceLanePart(key);
      deviceLaneParts.set(key, part);
      place.replaceWith(part.slot);
    }
    for (const [key, part] of deviceLaneParts) {
      if (seen.has(key)) part.controls?.refresh();
      else { part.gone = true; part.controls?.dispose(); part.slot.remove(); deviceLaneParts.delete(key); }
    }
  }
  /** The state of one cell, for Hubble to draw. */
  function deviceCellState(td, address) {
    const d = device(address.rowId), id = address.columnId, state = {};
    if (!deviceGridDrawn || !d) return state;
    const offline = d.online === false;
    if (id === 'status') return { status: { tone: d.online ? 'healthy' : 'off', text: connectionText(d.online) } };
    // What an offline device last said about itself. Its type and serial are the plan's own and stay as they are.
    if (offline && ['base', 'connected', 'cameras'].includes(id)) state.stale = { reason: d.name + ' is offline' };
    if (td.classList.contains('hc-changed')) {
      state.notSent = offline ? { waitingFor: d.name } : true;
      const net = deviceNetwork(d), row = lanIndex(id) >= 0 ? net.lan[lanIndex(id)] : net.wan;
      // A value Hubble would not send, or one whose send failed. Enter, Enter on a refused one asks again.
      if (row?.pending && row.result && !deviceSendingResults.includes(row.result)) {
        if (row.result === 'Error') state.attention = 'The last send to ' + d.name + ' failed. Refresh all, then send again.';
        else state.invalid = row.result;
      }
    }
    return state;
  }
  // ── What each cell holds, as Hubble's sheet asks for it ──
  // A cell holds its value as text (ui-device-sheet.js draws it), and this says what it is: text Hubble's editor types
  // over, a list (WAN Mode), the cameras a device carries (several of a list, ui-prep-assign.js), a button of Hubble's,
  // or read-only. A device mid-send takes no new typing until the send is done, except in the cell already being typed
  // in: what is typed there waits for the send (heldDeviceEdits).
  const deviceBusyReason = d => deviceBusy(d.id) ? 'A send to ' + d.name + ' is running' : undefined;
  const dhcpReason = 'WAN Mode is DHCP';
  const deviceText = (value, more = {}) => ({ value: String(value ?? ''), ...more });
  const deviceReadOnly = value => ({ value: String(value ?? ''), readOnly: true });
  function deviceCellModel(d, column) {
    const net = deviceNetwork(d), held = field => heldDeviceEdits.get(d.id + ':' + field), busy = deviceBusyReason(d);
    const off = reason => reason ? { disabledReason: reason } : {};
    if (lanIndex(column) >= 0) {
      const row = net.lan[lanIndex(column)];
      if (row?.blank) return lanRemoving(row) ? deviceReadOnly('') : { kind: 'button', value: 'Remove blank entry', ...off(busy) };
      return deviceText(held(column) ?? (lanRemoving(row) ? '' : row?.planned), off(busy));
    }
    switch (column) {
      case 'row': return deviceText(held('row') ?? deviceNumber(d.number) ?? '');
      case 'name': return deviceText(d.name);
      case 'type': return deviceReadOnly(d.kind);
      case 'serial': return deviceReadOnly(d.serial);
      case 'status': return deviceReadOnly(connectionText(d.online));
      case 'base': return deviceReadOnly(d.base);
      case 'wan': return deviceReadOnly(net.wan ? net.wan.dhcp ? 'DHCP' : net.wan.planned || 'Static' : '');
      case 'wanMode': return net.wan ? { value: held('wanMode') ?? (net.wan.dhcp ? 'DHCP' : 'Static'), choices: [{ value: 'DHCP', label: 'DHCP' }, { value: 'Static', label: 'Static' }], ...off(busy) } : deviceReadOnly('');
      case 'wanIp': return !net.wan ? deviceReadOnly('') : net.wan.dhcp ? deviceText('', off(dhcpReason)) : deviceText(held('wanIp') ?? net.wan.planned, off(busy));
      case 'gateway': case 'dns1': case 'dns2': return net.wan ? deviceText(held(column) ?? net.wan[column], off(net.wan.dhcp ? dhcpReason : busy)) : deviceReadOnly('');
      case 'lanMore': return net.lan.length > 1 ? { kind: 'button', value: '+' + (net.lan.length - 1) + ' more' } : deviceReadOnly('');
      case 'connected': return deviceReadOnly(deviceConnectedOn(d));
      case 'cameras': return deviceCamerasCell(d);
      case 'clearCameras': return deviceCamerasOnIt(d) ? { kind: 'button', value: 'Clear all', ...off(busy ?? (sendsRunning > 0 ? 'Wait for the sends to finish' : undefined)) } : deviceReadOnly('');
      // A device with nothing to say holds Hubble's empty dash (deviceSyncMarkup), so its value is empty, not the dash.
      case 'sync': { const text = deviceSyncText(d); return deviceReadOnly(text === '—' ? '' : text); }
      default: return null;
    }
  }
  // A value the page would not take (an address that isn't one, a number another device has) stays in its cell as it was
  // typed, outlined, with the reason, until it is mended: Enter, Enter on it asks again (the page kit's refused value).
  // It stands over what the cell held when it was refused: once that changes another way (a name that renumbers the
  // device, a controller's report), the refusal is about a value no longer there, and the cell shows what it holds.
  const deviceRefused = new Map();
  const deviceModelValue = (id, field) => { const blank = blankDevice(id), d = blank ? null : device(id); return (blank ? blankDeviceCellModel(blank, field) : d ? deviceCellModel(d, field) : null)?.value; };
  function refuseDeviceCell(id, field, raw, message) {
    deviceRefused.set(id + ':' + field, { text: String(raw ?? ''), reason: message, over: deviceModelValue(id, field) });
    toast(message);
    renderLans();
  }
  // The cell being typed in, from Hubble's editor (onEditStart and onEditEnd).
  let deviceTyping = null;
  // The sheet's own element, found once and kept while it is on the page. Hubble asks for every cell of the sheet each
  // time it is read, and each cell asked the whole page for this element: on Configuration the devices come after the
  // cameras, so that search went past every camera cell first (374 ms of a text-size press on 288 cameras, measured
  // Dec 13, 2026).
  let deviceGridHostKept = null;
  const deviceGridHost = () => deviceGridHostKept?.isConnected ? deviceGridHostKept : (deviceGridHostKept = $('device-sheet'));
  const deviceGridColumns = () => deviceSheetColumns().filter(column => column.id !== 'remove')
    .map(column => ({ id: column.id, label: deviceColumnName(column), fill: column.id === 'name' || column.id === 'row' || lanIndex(column.id) >= 0 || column.id === 'wanIp' ? 'series' : 'copy' }));
  const deviceGridRows = () => [...(deviceGridHost()?.querySelectorAll('tr[data-device-row]') ?? [])].map(row => row.dataset.deviceRow);
  function deviceGridElement({ rowId, columnId }) {
    return deviceGridHost()?.querySelector('td[data-hubble-row="' + CSS.escape(rowId) + '"][data-hubble-column="' + CSS.escape(columnId) + '"]') ?? null;
  }
  function deviceGridCell(address) {
    const { rowId, columnId } = address, td = deviceGridElement(address), blank = blankDevice(rowId), d = blank ? null : device(rowId);
    if (!td || (!blank && !d)) return null;
    const model = blank ? blankDeviceCellModel(blank, columnId) : deviceCellModel(d, columnId);
    if (!model) return null;
    const cell = { ...model, ...(d ? deviceCellState(td, address) : {}) };
    // The cell being typed in is never greyed out under the keyboard; what is typed in it during a send waits for it.
    if (cell.disabledReason && deviceTyping?.rowId === rowId && deviceTyping.columnId === columnId) delete cell.disabledReason;
    const refused = deviceRefused.get(rowId + ':' + columnId);
    if (refused && refused.over !== model.value) deviceRefused.delete(rowId + ':' + columnId);
    else if (refused) Object.assign(cell, { value: refused.text, invalid: refused.reason });
    return cell;
  }
  function commitDeviceGridEdits(batch) {
    newestRemovedDevice = '';
    let refused = 0;
    for (const edit of batch.edits) {
      const key = edit.rowId + ':' + edit.columnId;
      // A value typed or pasted over a refused one is the operator's next try.
      deviceRefused.delete(key);
      if (edit.columnId === 'cameras') { if (!pickDeviceCameras(edit.rowId, edit.value)) refused++; continue; }
      commitDeviceCell(edit.rowId, edit.columnId, edit.value);
      if (deviceRefused.has(key)) refused++;
    }
    // A step that changed nothing is not one Undo should bring back.
    if (refused === batch.edits.length) deviceGrid?.history?.forget(batch);
  }
  // Hubble's buttons in a cell: a blank address entry's Remove, More (the LAN addresses folded away) and Clear all.
  function pressDeviceCell({ rowId, columnId }) {
    const d = device(rowId);
    if (!d) return;
    if (columnId === 'lanMore') { if (!deviceSheet.lanOpen) { deviceSheet.lanOpen = true; renderDeviceSheet(); remember(); } return; }
    if (columnId === 'clearCameras') { reviewDeviceClear(d.id); return; }
    const row = lanIndex(columnId) >= 0 ? deviceNetwork(d).lan[lanIndex(columnId)] : null;
    if (row?.blank && !lanRemoving(row) && !deviceBusy(d.id)) { stageLanRemoval(row); renderLans(); remember(); }
  }
  async function mountDeviceGrid() {
    const host = deviceGridHost();
    if (!host || deviceGrid) return;
    deviceGridDrawn = true;
    host.dataset.cvStates = 'hubble';
    // Hubble's sheet (the page kit): it draws the cells, their states, its editor and its controls, as lanes. The
    // controls' root is the host, so the host is marked; the table carries the mark on its own tag too
    // (ui-device-sheet.js), as the validator asks of every table (kit-sheet-not-marked).
    host.setAttribute('data-hubble-sheet', '');
    host.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, '');
    renderDeviceSheet();
    const options = {
      root: host, viewport: host.querySelector('[data-hubble-sheet-scroll]') ?? host, extendedEditing: true, cellStates: true, cellEditor: true,
      getRows: deviceGridRows, getColumns: deviceGridColumns, getCell: deviceGridCell,
      onEdit: commitDeviceGridEdits,
      onCellAction: pressDeviceCell,
      onEditStart({ address }) { deviceTyping = { ...address }; },
      // Whatever waited while the cell was typed in (a send that started under it) is drawn now.
      onEditEnd(end) {
        deviceTyping = null;
        // A box that has no name yet is named by its own number typed in # (0.9.0). Hubble's editor reports only a
        // change, so the same number kept with Enter or Tab is taken here.
        if (end?.how === 'commit' && end.by === 'text' && end.address?.columnId === 'row' && String(end.text).trim() === String(end.was).trim()) {
          const d = device(end.address.rowId);
          if (d && deviceUnnamed(d) && !deviceBusy(d.id)) commitDeviceCell(d.id, 'row', end.text);
        }
        deviceGrid?.refresh();
      },
      onSelection(address) { if (address && address.rowId !== selectedDeviceId) { selectedDeviceId = address.rowId; paintDeviceSheet(); } },
      onError: error => toast(error.message),
    };
    try {
      deviceGrid = await mountSpreadsheetControls({ ...options, history: true });
    } catch (error) { toast(error.message); return; }
    // Hubble draws the sheet's text at the size the page keeps (ui-text-size.js).
    followSheetTextSize(deviceGrid, host);
    deviceGrid.refresh();
  }

  // Removing a device only takes it off this list, so Undo can put it back, as Undo removal does.
  function restoreRemovedDevice(id) {
    const index = removedDevices.map(entry => entry.device.id).lastIndexOf(id);
    if (index < 0 || device(id)) return;
    removedDevices.push(...removedDevices.splice(index, 1));
    undoDeviceRemoval();
  }
  // The toast's Undo for a removal. While the removal is still the grid's newest step it is undone as that step, so
  // Shift+Command+Z can take the device away again; after another edit it puts the device back directly.
  let newestRemovedDevice = '';
  function undoRemovedDevice(id) {
    if (newestRemovedDevice === id && deviceGrid?.history?.state().undo) deviceGrid.history.undo();
    else restoreRemovedDevice(id);
  }
  const removeManagedDeviceBeforeGrid = removeManagedDevice;
  removeManagedDevice = function(id) {
    const listed = !!device(id);
    const result = removeManagedDeviceBeforeGrid(id);
    if (listed && !device(id) && deviceGrid?.history) {
      const replay = run => () => { replayingDeviceStep = true; try { run(); } finally { replayingDeviceStep = false; } };
      if (!replayingDeviceStep) deviceGrid.history.recordChange({ undo: replay(() => { newestRemovedDevice = ''; restoreRemovedDevice(id); }), redo: replay(() => removeManagedDevice(id)) });
      // Removed just now or by Redo, the removal is the grid's newest step either way.
      newestRemovedDevice = id;
    }
    return result;
  };
  // A redraw draws new cells: the grid paints the selection onto them.
  const renderDeviceSheetBeforeGrid = renderDeviceSheet;
  let drawingDeviceSheet = false;
  // A button that has the keyboard when the sheet is drawn again keeps it: a sort heading, a lane's collapse box (Hubble's
  // own element, which is moved into the new markup), a kind's Defaults link, or a row's button. When that row has left
  // the list (its trash was pressed) the same button of the row now in its place takes the keyboard, and the grid does
  // when no row is left. A cell's box and the cell around a list are kept by the draw itself (deviceSheetKept).
  function deviceSheetButtonFocus(host) {
    const active = document.activeElement;
    if (!host || !active || active === host || !host.contains(active) || active.matches('input, select, textarea')) return null;
    if (active.closest('.cv-lane-slot')) return () => active;
    if (active.dataset.deviceSort) return () => host.querySelector('[data-device-sort="' + CSS.escape(active.dataset.deviceSort) + '"]');
    const section = active.closest('tr[data-device-section]');
    if (section) return () => host.querySelector('tr[data-device-section="' + CSS.escape(section.dataset.deviceSection) + '"] .hc-device-section-link');
    const row = active.closest('tr[data-device-row]'), column = active.closest('td[data-device-column]')?.dataset.deviceColumn;
    if (!row || !column) return null;
    const id = row.dataset.deviceRow, index = [...host.querySelectorAll('tr[data-device-row]')].indexOf(row), action = active.dataset.action;
    return () => {
      const rows = [...host.querySelectorAll('tr[data-device-row]')];
      const cell = (rows.find(item => item.dataset.deviceRow === id) ?? rows[Math.min(index, rows.length - 1)])?.querySelector('td[data-device-column="' + CSS.escape(column) + '"]');
      return (action ? cell?.querySelector('button[data-action="' + CSS.escape(action) + '"]:not(:disabled)') : null) ?? cell?.querySelector('button:not(:disabled)') ?? null;
    };
  }
  renderDeviceSheet = function(...args) {
    const host = deviceGridHost(), focused = deviceSheetButtonFocus(host);
    drawingDeviceSheet = true;
    let drawn;
    try { drawn = renderDeviceSheetBeforeGrid(...args); } finally { drawingDeviceSheet = false; }
    if (deviceSheetSkipped) return drawn;
    placeDeviceLanes();
    deviceGrid?.refresh();
    // Only when the draw took the keyboard away: an action that moved it on purpose (a dialog opening) keeps it.
    if (focused && (!document.activeElement || document.activeElement === document.body)) {
      const target = focused();
      (target?.isConnected && !target.disabled ? target : host).focus({ preventScroll: true });
    }
    return drawn;
  };
  // Status and counts are painted in place between draws. What Hubble draws from them follows: a cell's dot, the dimmed
  // values of a device that went offline, and the lanes' counts.
  // Hubble reads every cell of the sheet again when told to, so it is told only after a paint that wrote a cell or
  // changed what it draws: until Dec 13, 2026 that was at each report from the controllers, about three a second,
  // changed or not. What it draws is every cell's model (the same one deviceGridCell hands it, so a new column is
  // covered without a line here) and what a cell's state is read from: whether the device answers, its name, how its
  // sends went, the cell being typed in and the values refused. The lanes' counts come from the same devices.
  let deviceGridTold = '';
  function deviceGridShows() {
    const columns = deviceGridColumns().map(column => column.id);
    return JSON.stringify([
      devices.map(d => { const net = deviceNetwork(d); return [d.id, d.online, d.name, columns.map(column => deviceCellModel(d, column)), [...net.lan, net.wan].map(row => row ? [row.pending, row.result] : 0)]; }),
      blankDeviceList().map(blank => [blank.id, columns.map(column => blankDeviceCellModel(blank, column))]),
      deviceTyping, [...deviceRefused],
    ]);
  }
  const paintDeviceSheetBeforeGrid = paintDeviceSheet;
  paintDeviceSheet = function(...args) {
    const painted = paintDeviceSheetBeforeGrid(...args);
    if (!drawingDeviceSheet && deviceGridDrawn) {
      const shows = deviceGridShows();
      if (deviceSheetPainted || shows !== deviceGridTold) {
        deviceGridTold = shows;
        for (const part of deviceLaneParts.values()) part.controls?.refresh();
        deviceGrid?.refresh();
      }
    }
    return painted;
  };
  const initializeDeviceWorkflowBeforeGrid = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function(...args) { const result = initializeDeviceWorkflowBeforeGrid(...args); deviceGridReady = mountDeviceGrid(); return result; };

  // ── Giving a camera another box (asked Dec 4, 2026) ─────────────────────────────────────────────────────────────────
  // A RIO stopped working during a job and its camera had to go on another RIO. The project is the list of how its
  // Gateways, RCPs and RIOs are set up, so the box is what changes, not the camera. Choosing another device for a camera
  // that is already on one asks first, whichever way it is chosen: its Source on Camera Configuration, the camera in that
  // device's Cameras list on Devices, or Use as… beside a device Discover or a read found. The new box can take the old
  // one's place: its name, number and LAN IP, and every camera of the project's on it. The old box then stays on Devices
  // as Unassigned RIO 1 (the first number free), numbered after the others, and its LAN IP comes off it, so it reads as a
  // spare. Or only this camera moves, and both keep their names. Either way a camera moves as any move does: it is added
  // to the new box and deleted from the old one, which waits under Not sent while the old one is off.
  // A camera with no Source yet (one kept when its device was removed) goes on a spare box straight away, and can name
  // the box after itself: Rio C6, number 6 and its LAN IP, from Defaults.
  let reassignPending = null;
  // The project's own cameras a device carries, or will once what waits is sent.
  const projectCamerasOn = d => cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.leftBehind && !camera.removeStaged && !camera.deleting && wantedRoute(camera).source === d.id);
  const cameraSentSomewhere = camera => !!(camera.elementKey || camera.createState);
  const boxWord = d => d.serial && d.name !== d.serial ? d.serial : 'the box';
  function unassignedName(kind) {
    const label = kindSingular[kind] ?? kind, taken = new Set(devices.map(d => String(d.name).trim().toLowerCase()));
    let number = 1;
    while (taken.has(('Unassigned ' + label + ' ' + number).toLowerCase())) number++;
    return 'Unassigned ' + label + ' ' + number;
  }
  // The number a spare takes: after the highest of its kind, leaving the numbers the swap hands on.
  function spareNumber(kind, except, keep) {
    const used = new Set([keep, ...devices.filter(d => !except.includes(d) && kindOf(d) === kind).map(d => deviceNumber(d.number)), ...blankDeviceList().filter(blank => blank.kind === kind).map(blank => blank.number)].filter(Number.isInteger));
    let number = Math.max(0, ...used) + 1;
    while (used.has(number) && number < highestNumber) number++;
    return number;
  }
  const lanOf = d => { const row = deviceNetwork(d).lan[0]; return row ? String(row.planned || row.current || '') : ''; };

  // What choosing `to` for `camera` would do, or null when it needs no asking: a camera that was never sent anywhere
  // just goes, as before.
  function reassignment(camera, toId) {
    const to = device(toId);
    if (!to || !camera || !cameras.includes(camera) || importedCamera(camera) || camera.foreign || camera.jobs || camera.deleting) return null;
    if (assignmentDisplay(camera, 'source', cameraSetupSheet).locked) return null;
    const kind = kindOf(to), fromId = wantedRoute(camera).source, from = fromId ? device(fromId) : null;
    if (!deviceKinds.includes(kind) || from?.id === to.id) return null;
    const spare = !projectCamerasOn(to).length;
    if (from) {
      if (!cameraSentSomewhere(camera)) return null;
      // The new box can take the old one's place when it carries nothing of the project's and is the same kind.
      const place = spare && kindOf(from) === kind;
      return { camera, from, to, place, moving: place ? projectCamerasOn(from) : [camera] };
    }
    if (cameraSentSomewhere(camera) || cameraBlankDevice(camera)) return null;
    const number = Number(camera.number), named = blankDefaults(kind, number);
    // An RCP or a Gateway is shared by cameras, so one is never named after a camera: the camera just goes on it.
    if (!spare || kind !== 'RIO' || !Number.isInteger(number) || number < 1 || number > highestNumber || deviceNumber(to.number) === number || numberTaken(to, number) || blankNumberOwner(kind, number)) return null;
    return { camera, from: null, to, name: named };
  }

  function reviewReassign(plan) {
    reassignPending = plan;
    const { camera, from, to } = plan, label = kindSingular[kindOf(to)] ?? kindOf(to), word = 'camera ' + esc(camera.number), title = esc(camera.name || 'The camera');
    const auto = ui.sendMode === 'Auto send';
    const choice = (value, checked, heading, text) => '<label class="hc-project-choice" data-hubble-choice><input data-hubble-radio type="radio" name="hc-reassign" value="' + value + '"' + (checked ? ' checked' : '') + '><span><span data-hubble-choice-title>' + heading + '</span><span data-hubble-choice-text>' + text + '</span></span></label>';
    let head, sub, body, confirm;
    if (from) {
      const fromName = esc(from.name), toName = esc(to.name), offline = from.online === false, number = deviceNumber(from.number), lan = plainAddress(lanOf(from));
      const others = plan.moving.filter(row => row !== camera), spare = unassignedName(kindOf(from));
      head = 'Move ' + word + ' to ' + toName + '?';
      sub = title + ' is on ' + fromName + (from.serial ? ' (' + esc(from.serial) + ')' : '') + (offline ? ', which is offline' : '') + '.';
      const placeText = esc(to.name === to.serial ? to.serial : to.name + ' · ' + to.serial) + ' becomes ' + fromName + ', number ' + esc(number ?? '') + (lan ? ', LAN IP ' + esc(lan) : '') + '.' +
        (others.length ? ' ' + esc(cameraNumbersLabel(others)) + (others.length === 1 ? ' moves' : ' move') + ' with it.' : '') +
        ' The old box, ' + esc(boxWord(from)) + ', stays on Devices as ' + esc(spare) + (lan ? ' and gives up ' + esc(lan) : '') + '.';
      const lines = [
        'Camera ' + esc(camera.number) + ' is removed from ' + fromName + ' and added to ' + toName + ', with its settings and REMI.' + (offline ? ' ' + fromName + ' is offline, so removing it there waits under Not sent until it is back.' : ''),
        ...(projectCamerasOn(to).length && !plan.place ? [toName + ' keeps its name and the cameras it has.'] : []),
        auto ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits under Not sent until you press Send.',
      ];
      body = (plan.place ? '<div class="hc-device-clear-what"><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-label="What changes">' +
        choice('place', offline || plan.moving.length === 1, 'Give ' + toName + ' ' + fromName + '’s place', placeText) +
        choice('camera', !(offline || plan.moving.length === 1), 'Move only camera ' + esc(camera.number), 'Both keep their names, numbers and LAN IPs.') + '</div></div>' : '') +
        lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('');
      confirm = 'Move camera ' + esc(camera.number);
    } else {
      const name = plan.name, toName = esc(to.name);
      head = 'Put ' + word + ' on ' + toName + '?';
      sub = title + ' has no controller yet.';
      body = '<div class="hc-device-clear-what"><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-label="What to call it">' +
        choice('name', true, 'Name ' + toName + ' after camera ' + esc(camera.number), esc(to.name) + ' becomes ' + esc(name.name) + ', number ' + esc(camera.number) + (name.lan ? ', LAN IP ' + esc(plainAddress(name.lan)) : '') + ', from Defaults.') +
        choice('keep', false, 'Keep its name', toName + ' stays ' + label + ' ' + esc(deviceNumber(to.number) ?? '') + '.') + '</div></div>' +
        '<p class="hc-master-review-line">' + (auto ? 'Send mode is Auto send, so the camera is sent when you confirm.' : 'The camera waits under Not sent until you press Send.') + '</p>';
      confirm = 'Put camera ' + esc(camera.number) + ' there';
    }
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review" aria-label="' + esc(head.replace(/<[^>]+>/g, '')) + '"><div class="hc-modal-head"><div><h3>' + head + '</h3><p>' + sub + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel-reassign" data-action="cancel-reassign" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + body + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-reassign">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-reassign">' + confirm + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-reassign"]').focus();
  }

  // The new box takes the old one's place: name, number and LAN IP, the project's cameras on it, its REMI copies, and the
  // project's Master RCP if it was that. The old box is a spare.
  function takePlace(from, to, moving) {
    const kind = kindOf(from), number = deviceNumber(from.number), name = from.name, lanRow = deviceNetwork(from).lan[0], lan = lanOf(from);
    const wasMaster = masterController()?.id === from.id, spare = unassignedName(kind);
    from.number = spareNumber(kind, [from, to], number);
    from.name = spare;
    to.number = number;
    to.name = name;
    // The old box gives up the LAN IP first, so the new one isn't told it is already in use.
    if (lanRow) { if (lanRow.elementKey) stageLanRemoval(lanRow); else cancelLanDrafts(from.id, lanRow.id); }
    if (lan) commitDeviceCell(to.id, 'lan1', lan);
    if (wasMaster) { masterRcp = { ...masterRcp, id: to.id }; masterKnown = true; }
    // A key or a camera set ahead for the old box finds the new one.
    for (const [blank, id] of Object.entries(deviceAliases)) if (id === from.id) deviceAliases = { ...deviceAliases, [blank]: to.id };
    renamePresetTarget(from.id, to.id);
    const edits = moving.map(camera => ({ rowId: camera.id, columnId: 'source', value: wasMaster && camera.followMaster === true ? MASTER_SOURCE : to.id }));
    // Cameras on other devices that the old box received keep going to the new one.
    const receiving = [];
    for (const camera of cameras) {
      if (moving.includes(camera) || importedCamera(camera) || camera.foreign || camera.leftBehind || camera.removeStaged) continue;
      const wanted = wantedRoute(camera), master = masterOf(wanted, camera.remiMaster);
      if (wanted.source === from.id) continue;
      if (master === from.id) { edits.push({ rowId: camera.id, columnId: 'remiMaster', value: to.id }); receiving.push(camera); }
      else if (from.id in wanted.links) { edits.push({ rowId: camera.id, columnId: 'remi:' + from.id, value: 'FALSE' }, { rowId: camera.id, columnId: 'remi:' + to.id, value: 'TRUE' }); receiving.push(camera); }
    }
    orderByNumber();
    syncFilter();
    if (edits.length) editCameraRoutes(edits, new Map(cameras.map(camera => [camera.id, camera])), true);
    renderLans();
    renderCameras();
    remember();
    return [...moving, ...receiving];
  }
  // In Auto send: the LAN IP comes off the old box first, when it is on, then goes on the new one, then the cameras move.
  async function sendHandover(from, to, rows) {
    const waiting = id => lans.filter(row => row.device === id && row.pending && !row.jobs);
    if (from && device(from.id) && from.online !== false) { const off = waiting(from.id).filter(row => row.operation === 'Delete'); if (off.length) await sendItems(off, 'lan'); }
    if (device(to.id)) { const on = waiting(to.id); if (on.length) await sendItems(on, 'lan'); }
    renderLans();
    await sendPending(rows.filter(row => cameras.includes(row)));
  }
  function nameAfterCamera(to, number, name) {
    to.number = number;
    to.name = name.name;
    stageDefaultLan(to);
    orderByNumber();
    syncFilter();
  }
  function settleReassign(confirmed) {
    const plan = reassignPending;
    reassignPending = null;
    const choice = modalLayer.querySelector('input[name="hc-reassign"]:checked')?.value;
    closePageDialog();
    if (!plan) return;
    const { camera, from, to } = plan;
    // Nothing changed, so the cell goes back to what it held.
    if (!confirmed || !cameras.includes(camera) || !device(to.id) || from && !device(from.id)) { paintRoute(camera); renderLans(); return; }
    let sent = [camera];
    if (from && plan.place && choice === 'place') sent = takePlace(from, to, projectCamerasOn(from));
    else {
      editCameraRoutes([{ rowId: camera.id, columnId: 'source', value: to.id }], new Map(cameras.map(row => [row.id, row])), true);
      if (!from && choice !== 'keep') nameAfterCamera(to, Number(camera.number), plan.name);
      renderLans();
      renderCameras();
      remember();
    }
    // Confirming is pressing Send for these, in Auto send. Manual leaves them under Not sent.
    if (ui.sendMode === 'Auto send') void sendHandover(from, to, sent);
    toast(from && plan.place && choice === 'place' ? to.serial + ' is now ' + to.name + ' · ' + from.serial + ' is ' + from.name : 'Camera ' + camera.number + ' goes on ' + to.name + (ui.sendMode === 'Auto send' ? '' : ' when you send it'));
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-reassign"], [data-action="cancel-reassign"]');
    if (button) settleReassign(button.dataset.action === 'confirm-reassign');
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && reassignPending && pageDialogOpen()) { event.preventDefault(); event.stopPropagation(); settleReassign(false); }
  }, true);

  // A Source chosen for one camera on Camera Configuration. Pasting or filling Source across rows goes as before.
  const applyCameraGridEditsBeforeSwap = applyCameraGridEdits;
  applyCameraGridEdits = function(edits, cameraById) {
    if (edits.length === 1 && edits[0].columnId === 'source') {
      const camera = cameraById.get(edits[0].rowId), target = assignmentTarget('source', edits[0].value);
      const plan = camera && typeof target === 'string' && target && target !== MASTER_SOURCE ? reassignment(camera, target) : null;
      if (plan) { reviewReassign(plan); return []; }
    }
    return applyCameraGridEditsBeforeSwap(edits, cameraById);
  };
  // A camera picked in a device's Cameras list on Devices.
  const assignCameraToBeforeSwap = assignCameraTo;
  assignCameraTo = function(camera, target) {
    const plan = device(target.id) ? reassignment(camera, target.id) : null;
    if (plan) { reviewReassign(plan); return false; }
    return assignCameraToBeforeSwap(camera, target);
  };

  // ----- Use as… beside a device that was found -----
  // Besides the devices that aren't here yet, it lists the devices of its kind that are, so a box that turns up can take
  // the place of one that stopped working. A found RIO lists them by the cameras they carry (Replace a camera's RIO), and
  // the cameras with no Source too (For a camera with no RIO), so a box found for one goes straight on it, named after it
  // (asked Dec 6, 2026: "if a rio isn't assigned i should be able to do use as or even replace a cameras rio from that
  // page"). A saved device that answers a search has the same list (ui-saved-lists.js).
  const blankUseAsBeforeSwap = blankUseAs;
  // The project's own cameras with no Source at all, which a found box can be given.
  const camerasWithoutSource = () => cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.leftBehind && !camera.removeStaged && !camera.deleting && !camera.jobs
    && !wantedRoute(camera).source && !cameraBlankDevice(camera) && camera.followMaster !== true && !assignmentDisplay(camera, 'source', cameraSetupSheet).locked).sort(byCameraNumber);
  const cameraChoiceText = camera => camera.number + ' · ' + (camera.name || 'Camera');
  blankUseAs = function(candidate) {
    const kind = deviceKinds.includes(candidate.kind) ? candidate.kind : '';
    if (!kind) return blankUseAsBeforeSwap(candidate);
    const rio = kind === 'RIO', here = orderedDevices().filter(d => kindOf(d) === kind && d.serial !== candidate.serial);
    const waiting = blankDeviceList().filter(blank => blank.kind === kind).sort((a, b) => a.number - b.number), count = n => n ? ' · ' + (n === 1 ? '1 camera' : n + ' cameras') : '';
    const box = d => d.name + (d.name !== d.serial ? ' · ' + d.serial : '') + (d.online === false ? ' · offline' : '');
    const option = (value, text) => '<option value="' + esc(value) + '">' + esc(text) + '</option>';
    const group = (heading, options) => options.length ? '<optgroup label="' + esc(heading) + '">' + options.join('') + '</optgroup>' : '';
    const carrying = rio ? here.flatMap(d => projectCamerasOn(d).sort(byCameraNumber).map(camera => ({ camera, d }))) : [];
    const markup = (rio ? group('For a camera with no RIO', camerasWithoutSource().map(camera => option('camera:' + camera.id, cameraChoiceText(camera) + (camera.wasOn?.name ? ' · last on ' + camera.wasOn.name : '')))) : '') +
      group('Replace a camera’s RIO', carrying.map(({ camera, d }) => option('replace:' + d.id + '|' + camera.id, cameraChoiceText(camera) + ' · on ' + box(d)))) +
      group('Planned', waiting.map(blank => option(blank.id, blank.name + count(blankCameras(blank.id).length)))) +
      // A RIO carrying none of the project's cameras, or a device of another kind, is listed by itself.
      group('In place of', here.filter(d => !rio || !projectCamerasOn(d).length).map(d => option('replace:' + d.id, box(d) + count(projectCamerasOn(d).length))));
    if (!markup) return '';
    return '<select class="hc-use-as" data-hubble-field data-hubble-key="use-as:' + esc(candidate.id) + '" data-use-as="' + esc(candidate.id) + '" aria-label="' + esc('Use ' + (candidate.name || candidate.serial) + ' as') + '"' + (deviceAddBusy ? ' disabled' : '') + '><option value="">Use as…</option>' + markup + '</select>';
  };
  let useAsPending = null;
  // A box picked for one camera that is on a RIO (Replace a camera's RIO, or the camera's Source) is named after that
  // camera from Defaults, Rio C3 for camera 3, when the old box was a spare, or carried only that camera under a name
  // from Defaults (asked Dec 7, 2026: "what i wanted it to auto rename it Rio C3 but it was making it unassigned").
  // A name given by hand, such as Stage RIO, passes on with the number and LAN IP, as before.
  function useAsName(from, camera) {
    if (!camera || !cameras.includes(camera)) return null;
    const moving = projectCamerasOn(from), only = moving.length === 1 && moving[0] === camera;
    if (!/^unassigned /i.test(String(from.name)) && !(only && deviceNameFollows(from, deviceNumber(from.number)))) return null;
    return nameForCamera(kindOf(from), camera, from);
  }
  // A spare's Unassigned name never passes on: the box that takes its place is named for its kind and number.
  const spareName = from => /^unassigned /i.test(String(from.name)) ? deviceDefaultName(from) || (kindSingular[kindOf(from)] ?? kindOf(from)) + ' ' + deviceNumber(from.number) : null;
  function reviewUseAs(candidate, from, camera = null) {
    useAsPending = { candidate: candidate.id, from: from.id, camera: camera?.id ?? null };
    const named = useAsName(from, camera);
    const fromName = esc(from.name), box = esc(candidate.serial), number = deviceNumber(from.number), lan = plainAddress(lanOf(from)), moving = projectCamerasOn(from), spare = unassignedName(kindOf(from));
    const lines = [
      named ? box + ' is added to Devices as ' + esc(named.name) + ', number ' + named.number + ', the camera’s number' + (named.lan ? ', LAN IP ' + esc(plainAddress(named.lan)) : '') + ', from Defaults.'
        : box + ' is added to Devices as ' + esc(spareName(from) ?? from.name) + ', number ' + esc(number ?? '') + (lan ? ', LAN IP ' + esc(lan) : '') + '.',
      moving.length ? esc(cameraNumbersLabel(moving)) + (moving.length === 1 ? ' is' : ' are') + ' removed from ' + esc(boxWord(from)) + ' and added to ' + box + ', with ' + (moving.length === 1 ? 'its' : 'their') + ' settings and REMI.' + (from.online === false ? ' ' + fromName + ' is offline, so removing ' + (moving.length === 1 ? 'it' : 'them') + ' there waits under Not sent until it is back.' : '') : fromName + ' has no cameras of this project.',
      'The old box, ' + esc(boxWord(from)) + ', stays on Devices as ' + esc(spare) + (lan ? ' and gives up ' + esc(lan) : '') + '.',
      CLEARS_BOX(box),
      ui.sendMode === 'Auto send' ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits under Not sent until you press Send.',
    ];
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review" aria-label="Use ' + box + ' in place of ' + fromName + '"><div class="hc-modal-head"><div><h3>Use ' + box + ' in place of ' + fromName + '?</h3><p>' + fromName + ' is ' + esc(boxWord(from)) + (from.online === false ? ', which is offline' : '') + '.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="cancel-use-as" data-action="cancel-use-as" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-use-as">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-use-as">Use in place of ' + fromName + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-use-as"]').focus();
  }
  async function settleUseAs(confirmed) {
    const pending = useAsPending;
    useAsPending = null;
    closePageDialog();
    renderLans();
    if (!confirmed || !pending || deviceAddBusy) return;
    const from = device(pending.from);
    if (!from) return;
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(pending.candidate); }
    catch (error) { toast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    if (kindOf(added) !== kindOf(from) || !device(from.id)) { toast(added.name + ' was added as ' + (kindSingular[kindOf(added)] ?? kindOf(added)) + '. ' + from.name + ' is as it was.'); renderLans(); return; }
    // What was set up on the box before goes first, so the project's cameras don't land beside it.
    const cleared = await clearBoxCameras(added, projectCamerasOn(from));
    if (!device(added.id) || !device(from.id)) { renderLans(); renderCameras(); return; }
    const camera = cameras.find(row => row.id === pending.camera) ?? null, spare = spareName(from);
    const nameAfter = !!useAsName(from, camera);
    const sent = takePlace(from, added, projectCamerasOn(from));
    const named = nameAfter ? nameForCamera(kindOf(added), camera, added) : null;
    if (named && !numberTaken(added, named.number)) { nameAfterCamera(added, named.number, named); renderLans(); renderCameras(); remember(); }
    else if (spare) { added.name = spare; syncFilter(); renderLans(); renderCameras(); remember(); }
    if (ui.sendMode === 'Auto send') void sendHandover(from, added, sent);
    toast(added.serial + ' is now ' + added.name + ' · ' + from.serial + ' is ' + from.name + (cleared ? ' · ' + cleared + (cleared === 1 ? ' camera' : ' cameras') + ' it had before ' + (cleared === 1 ? 'was' : 'were') + ' cleared from it' : ''));
  }
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs || !select.value.startsWith('replace:')) return;
    const [fromId, cameraId] = select.value.slice(8).split('|'), candidate = results.find(item => item.id === select.dataset.useAs), from = device(fromId);
    select.value = '';
    if (candidate && from) reviewUseAs(candidate, from, cameraId ? cameras.find(row => row.id === cameraId) ?? null : null);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-use-as"], [data-action="cancel-use-as"]');
    if (button) void settleUseAs(button.dataset.action === 'confirm-use-as');
  });

  // ----- A found box for one camera (asked Dec 6, 2026) -----
  // From Use as… on a found RIO, or a found device picked in a camera's Source. It asks first, then adds the box and puts
  // the camera on it, as picking a device that is here does. The box is named after the camera from Defaults (RIO 1,
  // number 1 and its LAN IP) when that number is free, and a camera that has a Source moves from it. Nothing is made
  // unless the box is added.
  let useForCameraPending = null;
  // Defaults for the camera's number (Rio C3, number 3 and its LAN IP), unless another device, or one not here yet, has
  // that number. `except` is the box being replaced, or the box itself.
  function nameForCamera(kind, camera, except = null) {
    const number = Number(camera.number);
    if (kind === 'Gateway' || !Number.isInteger(number) || number < 1 || number > highestNumber) return null;
    const owner = blankNumberOwner(kind, number);
    if (owner && owner !== except) return null;
    return { number, ...blankDefaults(kind, number) };
  }
  // A box picked for a camera may have cameras set up on it before, from another job. They are cleared from it first
  // (asked Dec 7, 2026: "it was adding in a second camera instead of just replacing the rio on the camera"): one with the
  // same number made the controller refuse the camera ("That camera number is already used on this controller").
  // Until 0.9.0 they went without a question. Now Hubble asks once the box is added and it can see them (asked Dec 11,
  // 2026: "If there's a camera on there we should ask if it wants to clear that first"). A found box says nothing of its
  // cameras until it is added, so the question can't come before.
  function CLEARS_BOX(box) { return 'If ' + box + ' has cameras on it from another job, Hubble asks whether to clear them before the project’s go on.'; }
  let heldAsk = null;
  function settleHeldAsk(answer) {
    const ask = heldAsk;
    if (!ask) return;
    heldAsk = null;
    closePageDialog();
    ask.done(answer);
  }
  function askHeldCameras(d, held, goingOn) {
    if (heldAsk) settleHeldAsk('keep');
    const count = held.length, box = esc(d.serial), them = count === 1 ? 'it' : 'them';
    const rows = held.slice().sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).map(camera => '<div><span class="hc-mono">' + esc(camera.number) + '</span><b>' + esc(camera.name || 'Camera') + '</b><span>' + esc(String(camera.modelLabel || camera.model || '')) + '</span><span class="hc-mono">' + esc(camera.ip || '') + '</span></div>').join('');
    const clash = goingOn.filter(camera => held.some(other => String(other.number) === String(camera.number)));
    const note = '<b>Clear ' + them + '</b> deletes ' + (count === 1 ? 'this camera' : 'these ' + count + ' cameras') + ' from ' + box + ', so it carries only the project’s.<br><b>Keep ' + them + '</b> leaves ' + them + ' on ' + box + ', listed under Not set up by Hubble on Configuration.' +
      (clash.length ? '<br><span class="hc-error-text">' + esc(cameraNumbersLabel(clash)) + ' of the project ' + (clash.length === 1 ? 'has' : 'have') + ' a number already used on ' + box + ', and a controller refuses a number twice. Kept, ' + (clash.length === 1 ? 'it' : 'they') + ' can’t be sent there.</span>' : '');
    modalLayer.innerHTML = '<section class="hc-modal hc-takeover-review hc-held-ask" aria-label="' + esc('Cameras already on ' + d.serial) + '"><div class="hc-modal-head"><div><h3>' + box + ' already has ' + count + (count === 1 ? ' camera' : ' cameras') + ' on it</h3><p>From another job. Clear ' + them + ' before the project’s ' + (goingOn.length === 1 ? 'camera goes' : 'cameras go') + ' on?</p></div></div>' +
      '<div class="hc-modal-body"><div class="hc-takeover-cameras">' + rows + '</div><p class="hc-takeover-note">' + note + '</p></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-held-cameras">Keep ' + them + '</button><button class="hc-danger hc-danger-solid" data-hubble-button="danger" data-action="clear-held-cameras">Clear ' + them + '</button></div></section>';
    // Keep is the dialog's own cancel, so Escape keeps them (ui-hubble-controls.js openPageDialog).
    openPageDialog();
    icons();
    return new Promise(done => { heldAsk = { done }; });
  }
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="cancel-held-cameras"], [data-action="clear-held-cameras"]');
    if (button) settleHeldAsk(button.dataset.action === 'clear-held-cameras' ? 'clear' : 'keep');
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && heldAsk && !modalLayer.hidden) { event.preventDefault(); event.stopPropagation(); settleHeldAsk('keep'); }
  }, true);
  // Resolves to how many were cleared. `goingOn` are the project's cameras about to go on the box.
  async function clearBoxCameras(d, goingOn = []) {
    const held = cameras.filter(camera => camera.device === d.id && camera.foreign && camera.elementKey && !camera.deleting);
    if (!held.length || await askHeldCameras(d, held, goingOn) !== 'clear' || !device(d.id)) return 0;
    try { await clearDeviceCameras(d.id, 'outside'); } catch (error) { toast(error.message || 'The cameras on ' + d.serial + ' could not be cleared'); }
    return held.length;
  }
  function reviewUseForCamera(candidate, camera) {
    useForCameraPending = { candidate: candidate.id, camera: camera.id };
    const box = esc(candidate.serial), word = 'Camera ' + esc(camera.number), title = esc(camera.name || 'Camera'), kind = candidate.kind, label = esc(kindSingular[kind] ?? kind);
    const named = nameForCamera(kind, camera), from = device(wantedRoute(camera).source);
    const was = camera.wasOn?.name ? ' Its last one was ' + esc(camera.wasOn.name) + (camera.wasOn.serial ? ' (' + esc(camera.wasOn.serial) + ')' : '') + '.' : '';
    const lines = [
      named ? box + ' is added to Devices as ' + esc(named.name) + ', number ' + named.number + ', the camera’s number' + (named.lan ? ', LAN IP ' + esc(plainAddress(named.lan)) : '') + ', from Defaults.'
        : box + ' is added to Devices with its own name and number.',
      from ? word + ' ' + title + ' moves to it from ' + esc(from.name) + ', with its settings and REMI.' : word + ' ' + title + ' goes on it, with its settings and REMI.',
      CLEARS_BOX(box),
      ui.sendMode === 'Auto send' ? 'Send mode is Auto send, so this is sent when you confirm.' : 'It waits under Not sent until you press Send.',
    ];
    const sub = from ? title + ' is on ' + esc(from.name) + '.' : word + ' has no ' + label + '.' + was;
    modalLayer.innerHTML = '<section class="hc-modal hc-master-review hc-reassign-review hc-use-for-camera" aria-label="' + esc('Use ' + candidate.serial + ' for camera ' + camera.number) + '"><div class="hc-modal-head"><div><h3>Use ' + box + ' for ' + word + ' ' + title + '?</h3><p>' + sub + '</p></div></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="cancel-use-for-camera">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-use-for-camera">Use for ' + word + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="confirm-use-for-camera"]').focus();
  }
  async function settleUseForCamera(confirmed) {
    const pending = useForCameraPending;
    useForCameraPending = null;
    closePageDialog();
    renderLans();
    if (!pending) return;
    const camera = () => cameras.find(row => row.id === pending.camera);
    if (camera()) paintRoute(camera());
    if (!confirmed || deviceAddBusy) return;
    const candidate = results.find(item => item.id === pending.candidate);
    if (!candidate || !camera()) { toast('That device or camera is gone. Discover again.'); return; }
    if (devices.some(d => d.serial === candidate.serial)) { toast(candidate.serial + ' is already in Devices. Pick it as the camera’s Device.'); return; }
    const before = new Set(devices.map(d => d.id));
    deviceAddBusy = true;
    renderDeviceSheet();
    try { await addFoundDevice(candidate.id); }
    catch (error) { toast(error.message || 'The device could not be added'); }
    finally { deviceAddBusy = false; }
    const added = devices.find(d => !before.has(d.id));
    if (!added) { renderLans(); return; }
    const cleared = await clearBoxCameras(added, camera() ? [camera()] : []), now = camera();
    if (!now || !device(added.id)) { renderLans(); renderCameras(); return; }
    // The box a camera was on, added back, brings the camera back by itself.
    if (wantedRoute(now).source !== added.id) editCameraRoutes([{ rowId: now.id, columnId: 'source', value: added.id }], new Map(cameras.map(row => [row.id, row])), true);
    const named = wantedRoute(now).source === added.id ? nameForCamera(kindOf(added), now, added) : null;
    if (named && !numberTaken(added, named.number)) nameAfterCamera(added, named.number, named);
    renderLans();
    renderCameras();
    remember();
    if (ui.sendMode === 'Auto send') void sendHandover(null, added, [now]);
    toast(added.serial + ' is ' + added.name + ' · Camera ' + now.number + ' goes on it' + (ui.sendMode === 'Auto send' ? '' : ' when you send it') + (cleared ? ' · ' + cleared + (cleared === 1 ? ' camera' : ' cameras') + ' it had before ' + (cleared === 1 ? 'was' : 'were') + ' cleared from it' : ''));
  }
  root.addEventListener('change', event => {
    const select = event.target;
    if (select.tagName !== 'SELECT' || !select.dataset?.useAs || !select.value.startsWith('camera:')) return;
    const candidate = results.find(item => item.id === select.dataset.useAs), camera = cameras.find(row => row.id === select.value.slice(7));
    select.value = '';
    if (candidate && camera) reviewUseForCamera(candidate, camera);
  });
  root.addEventListener('click', event => {
    const button = event.target.closest?.('[data-action="confirm-use-for-camera"], [data-action="cancel-use-for-camera"]');
    if (button) void settleUseForCamera(button.dataset.action === 'confirm-use-for-camera');
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && useForCameraPending && pageDialogOpen()) { event.preventDefault(); event.stopPropagation(); void settleUseForCamera(false); }
  }, true);

  // ----- Found devices and Discover in a camera's Source list (asked Dec 6, 2026) -----
  // "i want to be able to discover a new device directly from the source select button too so it discovers then i see
  // the serial/ip and I can add it from that menu". The list ends with what Discover found that isn't on Devices, by
  // kind, serial and address, and Discover itself, which searches the network chosen on Devices. Hubble's list can't
  // fill in while it is open, so Discover closes it, and when the search is done a list of what it found opens on that
  // camera's Source by itself (asked Dec 11, 2026: "discovering from the camera page drop down closes the drop down,
  // discover should discover the new thing then you add the RCP there once its discovered"). Picking a found box asks
  // first: for a camera on a RIO, a found RIO takes that RIO's place (as Use as… does); otherwise the camera goes on it,
  // and the box is named after the camera from Defaults.
  const FOUND_SOURCE = 'found:', DISCOVER_SOURCE = 'discover:';
  const foundKindRank = kind => ['RIO', 'RCP', 'Gateway'].indexOf(kind);
  function discoverRange() { return $('scan-range').value === 'custom' ? $('custom-range').value.trim() : $('scan-range').value; }
  function foundSourceChoices() {
    const group = 'Found · not in Devices', range = discoverRange();
    const found = foundDevices().filter(candidate => deviceKinds.includes(candidate.kind)).sort((a, b) => foundKindRank(a.kind) - foundKindRank(b.kind) || String(a.serial).localeCompare(String(b.serial), undefined, { numeric: true }));
    return [...found.map(candidate => ({ value: FOUND_SOURCE + candidate.id, group, kind: candidate.kind,
      label: (kindSingular[candidate.kind] ?? candidate.kind) + ' · ' + candidate.serial + (candidate.base || candidate.address ? ' · ' + (candidate.base || candidate.address) : '') })),
      { value: DISCOVER_SOURCE, group, label: (found.length ? 'Discover again' : 'Discover') + (range ? ' · ' + range : ' · choose a network on Devices') }];
  }
  // The camera whose Source asked for the search that is running, and the search that was last heard of before it:
  // one that is already done says nothing about this one.
  let sourceDiscover = null, lastScanId = null;
  function discoverFromSource(camera = null) {
    const range = discoverRange();
    if (!range) { root.querySelector('[data-tab="devices"]')?.click(); $('scan-range').focus(); toast('Choose a network to discover on, then press Discover'); return; }
    const running = action('scan').disabled;
    sourceDiscover = camera ? { camera: camera.id, after: running ? null : lastScanId } : null;
    if (running) { toast('Discover is already looking on ' + range + (camera ? ' · what it finds opens here when it is done' : '')); return; }
    void startLiveScan();
    toast('Discovering on ' + range + (camera ? ' · what it finds opens here when it is done' : ' · what it finds is listed in Device and in Devices'));
  }
  // What the search found, as Hubble's menu on the camera's Source cell. The menu belongs to a button of its own that
  // is never seen: the cell is the sheet's, so a press on it selects it and Hubble's own list opens from it.
  let foundMenu = null;
  const foundMenuAnchor = document.createElement('button');
  Object.assign(foundMenuAnchor, { type: 'button', className: 'hc-visually-hidden', tabIndex: -1 });
  foundMenuAnchor.setAttribute('aria-label', 'Found devices');
  foundMenuAnchor.dataset.role = 'found-for-camera';
  root.append(foundMenuAnchor);
  function closeFoundForCamera() { foundMenu?.dispose(); foundMenu = null; }
  function openFoundForCamera(camera) {
    const cell = [...root.querySelectorAll('table[data-camera-device] td[data-camera="' + CSS.escape(camera.id) + '"][data-column="source"]')].find(item => item.getClientRects().length);
    const found = foundSourceChoices().filter(choice => choice.value !== DISCOVER_SOURCE);
    if (!found.length) { toast('Discover found no device that isn’t on Devices already'); return; }
    if (!cell) { toast('Discover found ' + found.length + (found.length === 1 ? ' device' : ' devices') + ' · pick one in Camera ' + camera.number + '’s Device'); return; }
    const group = 'Found · for Camera ' + camera.number, table = cell.closest('table');
    const pick = value => () => {
      closeFoundForCamera();
      const now = cameras.find(row => row.id === camera.id);
      if (!now) return;
      if (value === DISCOVER_SOURCE) discoverFromSource(now);
      else useFoundFromSource(now, value.slice(FOUND_SOURCE.length));
    };
    closeFoundForCamera();
    foundMenu = mountMenu({ anchor: foundMenuAnchor, label: group, groupLabels: { [group]: group },
      items: [...found.map(choice => ({ id: choice.value, label: choice.label, group, onSelect: pick(choice.value) })), { id: DISCOVER_SOURCE, label: 'Discover again', group: 'again', onSelect: pick(DISCOVER_SOURCE) }],
      onError: error => toast(error.message) });
    foundMenu.element.classList.add('hc-pick-menu');
    // Closed with Escape, the keyboard goes back to the sheet the camera is on, not to the button nobody sees.
    foundMenuAnchor.onfocus = () => { if (!foundMenu?.isOpen()) table?.focus({ preventScroll: true }); };
    const box = cell.getBoundingClientRect();
    foundMenu.open({ x: box.left, y: box.bottom });
  }
  const liveStateBeforeSourceDiscover = applyLiveState;
  applyLiveState = function(values) {
    const result = liveStateBeforeSourceDiscover(values), scan = values?.discovery;
    if (scan?.id) lastScanId = scan.id;
    if (sourceDiscover && scan) {
      if (scan.state !== 'scanning' && scan.id !== sourceDiscover.after) {
        const camera = cameras.find(row => row.id === sourceDiscover.camera);
        sourceDiscover = null;
        // The found rows are drawn first, so the list holds what the sheet does.
        if (camera) setTimeout(() => openFoundForCamera(camera), 0);
      }
    }
    return result;
  };
  function useFoundFromSource(camera, candidateId) {
    if (!camera) return;
    const locked = assignmentDisplay(camera, 'source', cameraSetupSheet).locked;
    if (locked) { toast(locked); return; }
    const candidate = results.find(item => item.id === candidateId);
    if (!candidate || devices.some(d => d.serial === candidate.serial)) { toast('That device isn’t listed as found any more. Discover again.'); return; }
    const from = device(wantedRoute(camera).source);
    if (from && candidate.kind === 'RIO' && kindOf(from) === 'RIO') reviewUseAs(candidate, from, camera);
    else reviewUseForCamera(candidate, camera);
  }
  const applyCameraGridEditsBeforeFound = applyCameraGridEdits;
  applyCameraGridEdits = function(edits, cameraById) {
    const picks = edits.filter(edit => edit.columnId === 'source' && typeof edit.value === 'string' && (edit.value === DISCOVER_SOURCE || edit.value.startsWith(FOUND_SOURCE)));
    if (!picks.length) return applyCameraGridEditsBeforeFound(edits, cameraById);
    // Each cell goes back to what it held; what was picked happens once, for one camera.
    for (const edit of picks) { const camera = cameraById.get(edit.rowId); if (camera) paintRoute(camera); }
    const asked = picks.find(edit => edit.value === DISCOVER_SOURCE);
    if (asked) discoverFromSource(cameraById.get(asked.rowId) ?? null);
    const found = picks.filter(edit => edit.value !== DISCOVER_SOURCE);
    if (found.length > 1) toast('Pick a found device for one camera at a time');
    else if (found.length) useFoundFromSource(cameraById.get(found[0].rowId), found[0].value.slice(FOUND_SOURCE.length));
    const rest = edits.filter(edit => !picks.includes(edit));
    return rest.length ? applyCameraGridEditsBeforeFound(rest, cameraById) : [];
  };

  // ----- Which box a camera's Source is (asked Dec 4, 2026) -----
  // The Source names a device, and beside the name, in brackets, the box: its serial without CY-RIO-, so Rio C6 (54-19).
  // The link beside it opens that box's own page. A camera whose device was removed reads Not set, and says which
  // device it was on, until it is given another.
  const shortSerial = serial => String(serial ?? '').replace(/^cy-[a-z]+-/i, '');
  const assignmentDisplayBeforeSerial = assignmentDisplay;
  assignmentDisplay = function(camera, field, sheetId = allCamerasSheet) {
    const shown = assignmentDisplayBeforeSerial(camera, field, sheetId);
    if (field !== 'source' || !shown.none || !camera.wasOn || !unassigned(camera) || cameraWaits(camera) || camera.wantedKind) return shown;
    const was = camera.wasOn.name ? ' · was ' + camera.wasOn.name + (camera.wasOn.serial ? ' (' + shortSerial(camera.wasOn.serial) + ')' : '') : '';
    // One whose Type is Master still follows the master: it has none now, and says which device that was.
    return { ...shown, label: (camera.followMaster === true ? 'No Master RCP' : 'Not set') + was };
  };
  const assignmentCellBeforeSerial = assignmentCell;
  assignmentCell = function(camera, field, sheetId = allCamerasSheet) {
    const markup = assignmentCellBeforeSerial(camera, field, sheetId);
    if (field !== 'source' || importedCamera(camera)) return markup;
    const shown = assignmentDisplay(camera, field, sheetId), box = device(shown.opens ?? shown.value);
    if (!box?.serial || shown.none) return markup;
    // Drawn beside the name (workbook-controls.css), so the cell still reads, copies and sorts as the device's name.
    const at = markup.startsWith('<span class="cv-cell-value') || markup.startsWith('<span class="hc-route-text') ? 6 : -1;
    return at < 0 ? markup : markup.slice(0, at) + 'data-serial="' + esc(shortSerial(box.serial)) + '" ' + markup.slice(at);
  };

  // A box typed into a device that isn't here yet asks what to do with the cameras it holds (Keep them or Clear them),
  // so a camera kept from it when it was removed isn't taken back first.
  const takeOverBeforeSwap = takeOver;
  takeOver = async function(...args) {
    reclaimPaused++;
    try { return await takeOverBeforeSwap(...args); } finally { reclaimPaused--; }
  };

  // ── A sheet's zoom is Hubble's (owner decision 17, Dec 11, 2026) ────────────────────────────────────────────────────
  // Every sheet on the page zooms on its own: Devices, Camera Configuration, the REMI Matrix, each controller's sheet,
  // Defaults' two tables and Panel settings. Hubble draws its zoom control (−, the percentage, which puts the sheet back
  // to 100%, and +) in the empty place the sheet's toolbar keeps for it, and a pinch or Control-scroll over the sheet
  // zooms it about the fingers. All of it is the sheet's viewport (mountSpreadsheetViewport). Hubble keeps each sheet's
  // zoom on this Mac under the name given here, as it keeps the Button Matrix's, and opens the sheet at it again; none
  // of it is in the project or in this window's saved place. ⌘+, ⌘− and ⌘0 are HubDash's window zoom and never reach
  // the page.
  // Until 0.9.0 the page drew a − 100% + of its own, drove the viewport with made-up pinches, and kept each sheet's
  // zoom in its saved place (remiView.devices.zoom for Devices and .cameraZoom by sheet, on the computer Hubble runs
  // on). Those zooms are handed to Hubble once, which keeps them from then on, and are then taken out of the
  // saved place (owner decision 35, Dec 13, 2026; seedSheetZooms below).

  /** The empty place in a sheet's toolbar where Hubble draws the zoom control. `owner` names the sheet on the page. */
  function sheetZoomSlot(owner) { return '<span class="cv-sheet-zoom" data-sheet-zoom="' + esc(owner) + '"></span>'; }
  /** The name Hubble keeps a sheet's zoom under: one a sheet, the same in every window. */
  function sheetZoomName(owner) {
    if (owner === cameraSetupSheet) return 'camera-configuration';
    if (owner === allCamerasSheet) return 'remi-matrix';
    if (['devices', 'panel-settings', 'defaults-devices', 'defaults-camera-models'].includes(owner)) return owner;
    // A controller's own sheet, under REMI's By controller. Its ID is made from its serial, with no spaces.
    return ('controller:' + owner).slice(0, 120);
  }
  /** The frozen cells of a sheet, as its viewport holds them while it zooms: each with the left it is frozen at. */
  function frozenCellsOf(table) {
    return [...table.querySelectorAll('[data-hubble-frozen]')].map(element => ({ element, left: Number.parseFloat(element.style.getPropertyValue('--hubble-frozen-left')) || 0, edge: element.getAttribute('data-hubble-frozen') === 'edge' }));
  }

  // ----- The zoom an earlier version kept is given to Hubble once -----
  // The saved place arrives after the first sheets are on the page, so the zooms it still holds are handed to Hubble
  // then (seedSpreadsheetZoom): Hubble keeps each for its sheet when that sheet has no zoom of its own on this Mac,
  // shown now or not, and lays a sheet on screen out at it. Hubble takes one zoom for a list of sheets, so sheets
  // kept at the same zoom go in one call. Once every call has answered true the values leave the saved place, which is
  // saved without them; on false (HubDash did not answer in time) they stay for the next opening. The REMI Matrix's own
  // sheet is gone, so what was kept for it is named to no sheet and leaves with the rest. A second Mac that opens the
  // workspace after that opens at 100%: the kept zoom is this Mac's.
  let seedingZooms = false;
  function seedSheetZooms() {
    if (seedingZooms || (deviceSheet.zoom === undefined && deviceSheet.cameraZoom === undefined)) return;
    const byZoom = new Map();
    const give = (owner, ratio) => { if (owner !== allCamerasSheet && typeof ratio === 'number' && Number.isFinite(ratio)) byZoom.set(ratio, [...(byZoom.get(ratio) ?? []), sheetZoomName(owner)]); };
    give('devices', deviceSheet.zoom);
    for (const [owner, ratio] of Object.entries(deviceSheet.cameraZoom ?? {})) give(owner, ratio);
    seedingZooms = true;
    Promise.all([...byZoom].map(([ratio, sheets]) => seedSpreadsheetZoom({ sheets, ratio }))).then(kept => {
      seedingZooms = false;
      if (!kept.every(Boolean)) return;
      delete deviceSheet.zoom; delete deviceSheet.cameraZoom;
      remember();
    }, () => { seedingZooms = false; });
  }
  const restoreRemiViewBeforeZoomSeed = restoreRemiView;
  restoreRemiView = function(data) { restoreRemiViewBeforeZoomSeed(data); seedSheetZooms(); };

  // ----- Devices -----
  // The Devices sheet's table and scroller stay across draws (ui-device-sheet.js), so its viewport is mounted once. Its
  // zoom ends the strip, after its view tools, where the page's own − 100% + was, with the page's text size left of it in
  // a group of their own (sheetSizeGroup, ui-text-size.js). The places are made now, before the sheet is first drawn, so
  // the viewport finds its place when it mounts.
  root.querySelector('#hc-devices [data-role="devices-view-tools"]')?.insertAdjacentHTML('afterend', sheetSizeGroup('devices', cameraSetupSheet));
  const deviceTable = () => root.querySelector('[data-role="device-sheet"] table[data-device-sheet]');
  let deviceViewport = null;
  function mountDeviceViewport() {
    const table = deviceTable(), viewport = table?.closest('[data-hubble-sheet-scroll]'), slot = root.querySelector('[data-sheet-zoom="devices"]');
    if (!table || !viewport || deviceViewport?.table === table) return;
    deviceViewport?.view?.dispose();
    const sheet = deviceViewport = { table, view: null };
    void mountSpreadsheetViewport({
      root: table, viewport, sheet: sheetZoomName('devices'), zoomControl: slot ?? undefined,
      // The columns that name a device stay put as the sheet zooms (the frozen marks, ui-device-sheet.js).
      getFrozen: () => frozenCellsOf(table),
      onZoom() { deviceGrid?.refresh(); },
    }).then(view => {
      if (deviceViewport !== sheet) { view.dispose(); return; }
      sheet.view = view;
    }, error => toast(error.message));
  }
  const renderDeviceSheetBeforeZoom = renderDeviceSheet;
  renderDeviceSheet = function(...args) {
    const drawn = renderDeviceSheetBeforeZoom(...args);
    if (deviceSheetSkipped) return drawn;
    mountDeviceViewport();
    // The frozen cells are drawn anew with the rows.
    deviceViewport?.view?.refresh();
    return drawn;
  };

  // ── Defaults' two tables on Hubble's sheet ──────────────────────────────────────────────────────
  // Devices (a name, LAN IP and mask pattern for each kind) and the camera models are sheets Hubble draws (the page
  // kit's sheet, Dec 11, 2026), as the Button Matrix draws its own: a click selects, typing opens Hubble's editor over
  // the cell, F2, Enter or a double-click edits what it holds, Enter goes down, Tab across, Escape takes it back, and
  // Delete, paste and the fill handles work on a selection. Hubble keeps undo for each table, and adding or removing a
  // camera model is a step too. A cell holds its value as text; an empty one shows what empty means (Keeps its serial,
  // No default, the mask or address a row falls back on) in Hubble's quieter text. The boxes outside the tables are
  // Hubble's fields, each with its own text undo while typed in.
  const defaultsGrids = [];
  // A camera model row has no ID of its own, and its place changes as rows are removed.
  const cameraTypeIds = new Map();
  let nextCameraTypeId = 1;
  const cameraTypeId = row => { if (!cameraTypeIds.has(row)) cameraTypeIds.set(row, 't' + nextCameraTypeId++); return cameraTypeIds.get(row); };
  const cameraTypeById = id => cameraTypes.find(row => cameraTypeId(row) === id);
  const defaultsGridSpecs = [
    {
      table: 'devices', label: 'Device defaults', zoom: 'defaults-devices',
      columns: [{ id: 'type', label: 'Type' }, { id: 'name', label: 'Name' }, { id: 'lan', label: 'LAN IP' }, { id: 'mask', label: 'Mask' }],
      rows: () => deviceKinds.slice(), key: (rowId, columnId) => columnId === 'type' ? '' : 'device:' + rowId + ':' + columnId,
    },
    {
      table: 'types', label: 'Camera models', zoom: 'defaults-camera-models',
      columns: [{ id: 'model', label: 'Camera model' }, { id: 'type', label: '%type%' }, { id: 'ip', label: 'Camera IP' }, { id: 'login', label: 'Username' }, { id: 'password', label: 'Password' }],
      rows: () => cameraTypes.map(cameraTypeId), key: (rowId, columnId) => { const index = cameraTypes.indexOf(cameraTypeById(rowId)); return index < 0 ? '' : 'type:' + index + ':' + columnId; },
    },
  ];
  const defaultsSpec = table => defaultsGridSpecs.find(spec => spec.table === table);
  // One cell of the tables, as Hubble draws it and as its markup shows it.
  // value: what it holds; shown: the words for an empty one; problem: why its pattern can't make an address.
  function defaultsCell(table, rowId, columnId) {
    if (table === 'devices') {
      const row = defaults.devices[rowId];
      if (!row) return null;
      if (columnId === 'type') return { value: kindPlural[rowId] ?? rowId, readOnly: true, identifies: true };
      const value = String(row[columnId] ?? ''), key = 'device:' + rowId + ':' + columnId;
      const shown = { name: 'Keeps its serial', lan: 'No default', mask: '16' }[columnId];
      return { value, shown, problem: columnId === 'lan' ? problemFor(defaultsProblems().devices, key) : '' };
    }
    const row = cameraTypeById(rowId), index = cameraTypes.indexOf(row);
    if (!row) return null;
    const value = String(row[columnId] ?? ''), usb = usbCamera(row.model);
    // A camera on USB has no address or login, so its row only gives it a type for its name.
    if (usb && ['ip', 'login', 'password'].includes(columnId)) return { value: '', disabledReason: 'A camera on USB has no address or login', shown: '' };
    if (columnId === 'model') return { value, shown: 'Choose a model…', choices: typeModelChoices(row.model) };
    if (columnId === 'type') return { value, shown: row.model || '' };
    if (columnId === 'ip') return { value, shown: defaults.camera.ip || 'No default', problem: problemFor(defaultsProblems().cameras, 'type:' + index + ':ip') };
    if (columnId === 'login') return { value, shown: defaults.camera.login || '' };
    return { value, shown: '' };
  }
  // What a cell shows: its value, else what empty means in quieter text (Hubble's inherited text), else Hubble's dash.
  function defaultsCellMarkup(table, rowId, columnId) {
    const cell = defaultsCell(table, rowId, columnId), place = ' data-hubble-row="' + esc(rowId) + '" data-hubble-column="' + esc(columnId) + '"';
    if (!cell) return '<td' + place + '></td>';
    return '<td' + place + '>' + (cell.value || !cell.shown ? sheetText(cell.value) : esc(cell.shown)) + '</td>';
  }
  // A table with a column of the page's own after its cells (Camera models' Remove) ends with that column's heading.
  function defaultsHeadings(table, more = false) {
    const columns = defaultsSpec(table).columns;
    return columns.map((column, index) => '<th scope="col" data-hubble-column-heading="' + (index === 0 ? 'start' : index === columns.length - 1 && !more ? 'end' : '') + '" data-hubble-column="' + esc(column.id) + '">' + esc(column.label) + '</th>').join('');
  }
  // Values change without a redraw of the tab (a camera IP typed in its box above the table): each cell's words follow.
  function paintDefaultsCells() {
    for (const grid of defaultsGrids) {
      for (const td of grid.host.querySelectorAll('td[data-hubble-row][data-hubble-column]')) {
        const markup = defaultsCellMarkup(grid.spec.table, td.dataset.hubbleRow, td.dataset.hubbleColumn).replace(/^<td[^>]*>|<\/td>$/g, '');
        if (td.innerHTML !== markup) td.innerHTML = markup;
      }
      grid.controls?.refresh();
    }
  }
  // Each table sits in a host that outlives the panel's redraws, so the grid and its undo do too. The host is the sheet
  // Hubble draws; the tab's work area is what it scrolls in, and its own box clips it sideways on a narrow window. The
  // table and that box outlive the redraws as well, with only their rows and headings drawn again, so the table's zoom
  // stays mounted on them; so does the place Hubble draws its zoom control in, under the table.
  function placeDefaultsGrids() {
    for (const grid of defaultsGrids) {
      const table = defaultsPanel?.querySelector('[data-defaults-table="' + grid.spec.table + '"]');
      const sheet = table?.closest('.hc-sheet');
      if (sheet && sheet.parentElement !== grid.host) {
        sheet.replaceWith(grid.host);
        if (grid.table) grid.table.replaceChildren(...table.childNodes);
        else { grid.host.replaceChildren(sheet); grid.table = table; }
        // As on the other sheets, each table is one lane of Hubble's (ui-camera-workbook.js).
        grid.host.setAttribute(SPREADSHEET_LANE_ATTRIBUTES.grid, '');
        if (grid.table.isConnected) markLaneCells(grid.table);
        grid.view?.refresh?.();
      }
      const slot = defaultsPanel?.querySelector('[data-sheet-zoom="' + grid.spec.zoom + '"]');
      if (slot && grid.zoomSlot && slot !== grid.zoomSlot) slot.replaceWith(grid.zoomSlot);
      else if (slot && !grid.zoomSlot) grid.zoomSlot = slot;
      if (grid.table && !grid.view) mountDefaultsZoom(grid);
    }
  }
  // Each table zooms on its own, as every sheet does (ui-sheet-zoom.js): Hubble's control under it, and a pinch or
  // Control-scroll over it, in the box that clips it sideways, marked as the sheet's scroller (ui-defaults.js). The tab
  // is a form that scrolls as one: Hubble stops a pan at a table's box only in the ways the box scrolls in
  // (data-hubble-sheet-scrolls, which the viewport writes), so a scroll down over a table goes on moving the tab.
  function mountDefaultsZoom(grid) {
    const table = grid.table, viewport = table.closest('.hc-scroll');
    if (!viewport) return;
    grid.view = { pending: true };
    void mountSpreadsheetViewport({
      root: table, viewport, sheet: sheetZoomName(grid.spec.zoom), zoomControl: grid.zoomSlot ?? undefined,
      onZoom() { grid.controls?.refresh(); },
    }).then(view => { grid.view = view; }, error => { grid.view = null; toast(error.message); });
  }
  // The cell an operator was last in, in Name or LAN IP of the device table: where + %number% writes.
  let lastDevicePatternCell = null;
  async function mountDefaultsGrid(spec) {
    const host = document.createElement('div');
    host.className = 'hc-defaults-grid';
    host.dataset.defaultsGrid = spec.table;
    // The controls' root; the table in it carries the mark on its own tag too (ui-defaults.js, kit-sheet-not-marked).
    host.setAttribute('data-hubble-sheet', '');
    host.setAttribute('aria-label', spec.label);
    // The tab is a form with two sheets in it: the tab scrolls as one, and each table's own box only clips it sideways.
    // The tab is the controls' viewport but not marked as a sheet's scroller: no viewport of Hubble's is mounted on it to
    // say which ways it scrolls, so Hubble would stop a pan there in neither way. The tab's own end (frame.css) stops it,
    // as on every other tab.
    const grid = { spec, host, controls: null, table: null, view: null, zoomSlot: null };
    defaultsGrids.push(grid);
    placeDefaultsGrids();
    const options = {
      root: host, viewport: defaultsPanel, extendedEditing: true, cellStates: true, cellEditor: true,
      getRows: () => spec.rows(),
      getColumns: () => spec.columns.map(column => ({ ...column, fill: column.id === 'model' || column.id === 'mask' || column.id === 'type' && spec.table === 'devices' ? 'copy' : 'series' })),
      getCell({ rowId, columnId }) {
        const cell = defaultsCell(spec.table, rowId, columnId);
        if (!cell) return null;
        const { shown, problem, ...state } = cell;
        return { ...state, ...(!cell.value && shown && !cell.readOnly ? { inherited: true } : {}), ...(problem ? { invalid: problem } : {}) };
      },
      onEdit(batch) {
        for (const edit of batch.edits) {
          const key = spec.key(edit.rowId, edit.columnId), cell = defaultsCell(spec.table, edit.rowId, edit.columnId);
          if (!key || !cell || cell.readOnly || cell.disabledReason) continue;
          // A model pasted or filled in is one of the list's, as it was when the cell was a list of its own.
          if (cell.choices && edit.value && !cell.choices.some(choice => choice.value === edit.value)) { toast(edit.value + ' is not a camera model here, or another row has it'); continue; }
          commitDefaultsValue(key, edit.value);
        }
        renderDefaults();
      },
      onSelection(address) {
        if (spec.table === 'devices' && address && devicePatternColumn(address)) lastDevicePatternCell = { ...address };
      },
      onError: error => toast(error.message),
    };
    try {
      grid.controls = await mountSpreadsheetControls({ ...options, history: true });
      followSheetTextSize(grid.controls, host);
    } catch (error) { toast(error.message); }
  }
  const typesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'types')?.controls;
  const devicesGrid = () => defaultsGrids.find(grid => grid.spec.table === 'devices')?.controls;
  const devicePatternColumn = address => address.columnId === 'name' || address.columnId === 'lan';
  // + %number% under the device table puts the wildcard where the caret is in the Name or LAN IP cell being typed in, as
  // the + beside a box does in its box: Hubble's editor keeps the keyboard (the button's press does not take it,
  // ui-defaults.js) and the typing goes on. With no such cell being typed in, Hubble's editor opens on the one last used,
  // on what it holds, and the wildcard goes in after it. Either way the editor's Cmd+Z takes the wildcard out, and the
  // cell changes when the typing is kept, as one edit.
  function insertDevicePattern(token) {
    const controls = devicesGrid();
    if (!controls) return;
    const open = controls.editing();
    if (open && open.by === 'text' && devicePatternColumn(open) && controls.insertText(token)) return;
    const address = lastDevicePatternCell ?? { rowId: 'RCP', columnId: 'name' };
    if (controls.editCell(address)) controls.insertText(token);
  }
  // Adding or removing a camera model is a step of the camera models table's undo.
  function recordCameraTypeChange(row, index, added) {
    const putBack = () => { if (!cameraTypes.includes(row)) { cameraTypes.splice(Math.min(index, cameraTypes.length), 0, row); renderDefaults(); remember(); } };
    const takeAway = () => { const at = cameraTypes.indexOf(row); if (at >= 0) { cameraTypes.splice(at, 1); renderDefaults(); remember(); } };
    typesGrid()?.history?.recordChange(added ? { undo: takeAway, redo: putBack } : { undo: putBack, redo: takeAway });
  }
  // The panel's own click handler adds or removes the row, and redraws, so the button is gone by the
  // time the click reaches here. What it was for is noted on the way in; the step is kept once it ran.
  let cameraTypeClick = null;
  root.addEventListener('click', event => {
    const button = event.target.closest?.('#hc-defaults button[data-action]'), index = Number(button?.dataset.index);
    cameraTypeClick = !button || button.disabled ? null
      : button.dataset.action === 'add-camera-type' ? { added: true, rows: cameraTypes.slice() }
      : button.dataset.action === 'remove-camera-type' && cameraTypes[index] ? { added: false, row: cameraTypes[index], index } : null;
  }, { capture: true });
  root.addEventListener('click', () => {
    const click = cameraTypeClick;
    cameraTypeClick = null;
    if (!click) return;
    if (!click.added) { if (!cameraTypes.includes(click.row)) recordCameraTypeChange(click.row, click.index, false); return; }
    const row = cameraTypes.find(item => !click.rows.includes(item));
    if (row) {
      recordCameraTypeChange(row, cameraTypes.indexOf(row), true);
      // The new row's Camera model list opens, with the keyboard in it.
      typesGrid()?.editCell({ rowId: cameraTypeId(row), columnId: 'model' });
    }
  });

  // A redraw draws new tables: they go back into their hosts, and each grid paints its selection and the cells' states
  // onto the new cells. The keyboard stays on the cell it was on (Hubble keeps it by row and column), and an editor open
  // over a cell keeps its text.
  const renderDefaultsBeforeGrid = renderDefaults;
  renderDefaults = function(...args) {
    // The panel's markup is drawn again around the tables' hosts, which takes the keyboard off a host for a moment.
    const focused = defaultsGrids.find(grid => grid.host === document.activeElement);
    const result = renderDefaultsBeforeGrid(...args);
    placeDefaultsGrids();
    if (focused && (!document.activeElement || document.activeElement === document.body)) focused.host.focus({ preventScroll: true });
    for (const grid of defaultsGrids) grid.controls?.refresh();
    return result;
  };
  const initializeDefaultsTabBeforeGrid = initializeDefaultsTab;
  initializeDefaultsTab = function(...args) {
    const result = initializeDefaultsTabBeforeGrid(...args);
    if (defaultsPanel && !defaultsGrids.length) for (const spec of defaultsGridSpecs) void mountDefaultsGrid(spec).then(() => { placeDefaultsGrids(); for (const grid of defaultsGrids) grid.controls?.refresh(); });
    return result;
  };

  // ── Feedback defaults ──────────────────────────────────────────────────────
  // A Feedback section at the end of Defaults (asked for Nov 29, 2026): named looks for Cyanview keys,
  // as many per action as the operator likes. Hubble keeps them with the workspace, because keys use
  // them from the Button Matrix as =Studio and follow them, so this page reads and changes them through
  // Hubble (module-feedback-defaults-v1) rather than saving them in the plan. The page requires
  // that feature. A default's looks are changed in Hubble's own feedback editor.
  let feedbackDefaults = null, feedbackAdding = null;
  const feedbackOwn = moduleLabel => esc(moduleLabel) + '’s own';
  const feedbackInk = hex => {
    const [r, g, b] = [1, 3, 5].map(index => parseInt(String(hex).slice(index, index + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#111' : '#fff';
  };
  // One block per trigger, in the module's order, as the Button Matrix's Feedback Color cell shows them.
  function feedbackSegments(action, looks) {
    return '<span class="hc-feedback-segments">' + action.triggers.map(trigger => {
      const change = looks?.[trigger.id] ?? {};
      if (change.off) return '<span class="hc-feedback-segment hc-feedback-off">' + esc(trigger.label) + ' · off</span>';
      const color = String(change.color ?? trigger.color).toUpperCase();
      return '<span class="hc-feedback-segment" style="background:' + color + ';color:' + feedbackInk(color) + '">' + esc(trigger.label) + '</span>';
    }).join('') + '</span>';
  }
  function feedbackDefaultsMarkup() {
    const value = feedbackDefaults;
    if (!value) return '';
    const shown = value.actions.filter(action => action.defaults.length > 0);
    const rows = shown.flatMap(action => {
      const anyNew = action.defaults.some(entry => entry.newKeys);
      const radio = (id, on, label) => '<input data-hubble-radio type="radio" class="hc-feedback-new" name="feedback-new:' + esc(action.actionType) + '" data-feedback-new="' + esc(action.actionType) + '" value="' + esc(id) + '"' + (on ? ' checked' : '') + ' aria-label="New ' + esc(action.label) + ' keys get ' + esc(label) + '">';
      const span = action.defaults.length + 1;
      return [
        '<tr data-feedback-action="' + esc(action.actionType) + '"><th scope="row" rowspan="' + span + '" class="hc-feedback-action">' + esc(action.label) + '</th>' +
          '<td><span class="hc-feedback-name">' + esc(value.moduleLabel) + '<small>' + feedbackOwn(value.moduleLabel) + '</small></span></td>' +
          '<td class="hc-feedback-face"><img alt="" src="' + esc(action.moduleFace) + '"></td>' +
          '<td>' + feedbackSegments(action, {}) + '</td>' +
          '<td class="hc-feedback-count" data-hubble-table-cell="number">' + action.moduleKeys + '</td>' +
          '<td class="hc-feedback-radio">' + radio('module', !anyNew, value.moduleLabel) + '</td><td></td></tr>',
        ...action.defaults.map(entry =>
          '<tr data-feedback-default="' + esc(entry.id) + '">' +
            '<td><input data-hubble-field data-hubble-key="feedback-name:' + esc(entry.id) + '" data-feedback-name="' + esc(entry.id) + '" value="' + esc(entry.name) + '" aria-label="Name of the ' + esc(action.label) + ' default ' + esc(entry.name) + '" maxlength="40" spellcheck="false" autocomplete="off"></td>' +
            '<td class="hc-feedback-face"><img alt="" src="' + esc(entry.face) + '"></td>' +
            '<td><button type="button" class="hc-feedback-looks" data-hubble-button="quiet" data-hubble-own="The looks of a default: the colours of its key are the button" data-action="edit-feedback-default" data-id="' + esc(entry.id) + '" aria-label="Change the looks of ' + esc(entry.name) + '" data-hubble-tip="Change these looks in Hubble’s feedback editor">' + feedbackSegments(action, entry.looks) + '</button></td>' +
            '<td class="hc-feedback-count" data-hubble-table-cell="number">' + entry.keys + '</td>' +
            '<td class="hc-feedback-radio">' + radio(entry.id, entry.newKeys, entry.name) + '</td>' +
            '<td class="hc-defaults-remove"><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="remove-feedback-default:' + esc(entry.id) + '" type="button" class="hc-row-remove-button" data-action="remove-feedback-default" data-id="' + esc(entry.id) + '" aria-label="Remove ' + esc(entry.name) + '" data-hubble-tip="Remove this default. Keys that use it keep its looks as their own.">' + icon('x') + '</button></td></tr>'),
      ];
    }).join('');
    const choices = value.actions.map(action => '<option value="' + esc(action.actionType) + '"' + (feedbackAdding?.actionType === action.actionType ? ' selected' : '') + '>' + esc(action.label) + '</option>').join('');
    const adding = feedbackAdding
      ? '<div class="hc-feedback-add" data-role="feedback-add"><select data-hubble-field data-hubble-key="feedback-add:action" data-feedback-add="action" aria-label="Action for the new default">' + choices + '</select>' +
        '<input data-hubble-field data-hubble-key="feedback-add:name" data-feedback-add="name" value="' + esc(feedbackAdding.name) + '" placeholder="Name, such as Studio" aria-label="Name of the new default" maxlength="40" spellcheck="false" autocomplete="off">' +
        '<button data-hubble-button="quiet" data-hubble-key="confirm-feedback-default" type="button" class="hc-button" data-action="confirm-feedback-default">Add</button><button data-hubble-button="quiet" data-hubble-key="cancel-feedback-default" type="button" class="hc-button" data-action="cancel-feedback-default">Cancel</button>' +
        '<span class="hc-muted">Letters, digits and _, starting with a letter. Keys use it as =Name.</span></div>'
      : '';
    return '<section class="hc-defaults-section" data-role="feedback-defaults" aria-labelledby="hc-defaults-feedback"><div class="hc-defaults-heading"><h4 id="hc-defaults-feedback">Feedback</h4><span>How ' + esc(value.moduleLabel) + ' keys light, by action. A key that uses a default follows it, so changing a look here changes every key that uses it.</span></div>' +
      (rows
        ? '<div class="hc-feedback-scroll"><table class="hc-feedback-table" data-hubble-table data-defaults-table="feedback" aria-label="Feedback defaults"><colgroup><col style="width:200px"><col style="width:190px"><col style="width:62px"><col><col style="width:70px"><col style="width:92px"><col style="width:44px"></colgroup>' +
          '<thead><tr><th scope="col">Action</th><th scope="col">Default</th><th scope="col">Key</th><th scope="col">Looks</th><th scope="col" data-hubble-table-cell="number">Keys</th><th scope="col">New keys</th><th scope="col"><span class="hc-visually-hidden">Remove</span></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="hc-muted hc-feedback-empty">No feedback defaults yet. Add one, or save a key’s look as a default from its Feedback Color cell in the Button Matrix.</p>') +
      adding +
      '<div class="hc-defaults-actions">' + (feedbackAdding ? '' : '<button data-hubble-button="quiet" data-hubble-key="add-feedback-default" type="button" class="hc-button" data-action="add-feedback-default">' + icon('plus') + 'Add a default</button>') +
      '<span class="hc-muted">Click a Looks cell to change it in the feedback editor. Actions with no row here use ' + feedbackOwn(value.moduleLabel) + ' looks.</span></div></section>';
  }
  // Redraws the section alone. A box being typed in keeps its text, caret and focus, so a change
  // arriving from another window never takes the cell in use.
  function renderFeedbackDefaults() {
    const section = defaultsPanel?.querySelector('[data-role="feedback-defaults"]');
    const markup = feedbackDefaultsMarkup();
    if (!defaultsPanel) return;
    const focused = section?.contains(document.activeElement) ? document.activeElement : null;
    const key = focused?.dataset?.feedbackName ? '[data-feedback-name="' + CSS.escape(focused.dataset.feedbackName) + '"]' : focused?.dataset?.feedbackAdd ? '[data-feedback-add="' + focused.dataset.feedbackAdd + '"]' : focused?.dataset?.action ? '[data-action="' + focused.dataset.action + '"]' + (focused.dataset.id ? '[data-id="' + CSS.escape(focused.dataset.id) + '"]' : '') : '';
    const typed = focused?.tagName === 'INPUT' ? { value: focused.value, start: focused.selectionStart, end: focused.selectionEnd } : null;
    if (section) section.outerHTML = markup;
    else if (markup) defaultsPanel.querySelector('.hc-defaults')?.insertAdjacentHTML('beforeend', markup);
    const next = defaultsPanel.querySelector('[data-role="feedback-defaults"]');
    if (next) {
      icons();
    }
    if (!key || !next) return;
    const element = next.querySelector(key);
    if (!element) return;
    if (typed) { element.value = typed.value; try { element.setSelectionRange(typed.start, typed.end); } catch { /* Not a text box. */ } }
    (element.tagName === 'SELECT' ? defaultsDropdown(element) : element)?.focus?.({ preventScroll: true });
  }
  const feedbackDefaultsAvailable = () => !!moduleBridge && !moduleBridge.preview;
  async function initializeFeedbackDefaults() {
    if (!feedbackDefaultsAvailable()) return;
    moduleBridge.onFeedbackDefaults(value => { feedbackDefaults = value; renderFeedbackDefaults(); });
    try { feedbackDefaults = await moduleBridge.feedbackDefaults(); renderFeedbackDefaults(); }
    catch (error) { toast(error.message || 'Feedback defaults could not be read'); }
  }
  // A change shows at once; Hubble's answer, here or from another window, then replaces it.
  function changeFeedbackDefaults(changes, local) {
    const before = feedbackDefaults;
    if (local) { feedbackDefaults = local(JSON.parse(JSON.stringify(feedbackDefaults))); renderFeedbackDefaults(); }
    return moduleBridge.changeFeedbackDefaults(changes).catch(error => {
      if (feedbackDefaults !== before && local) { feedbackDefaults = before; renderFeedbackDefaults(); }
      toast(error.message || 'The feedback defaults were not changed');
      throw error;
    });
  }
  const findFeedbackDefault = id => {
    for (const action of feedbackDefaults?.actions ?? []) { const entry = action.defaults.find(item => item.id === id); if (entry) return { action, entry }; }
    return null;
  };
  function commitFeedbackName(input) {
    const found = findFeedbackDefault(input.dataset.feedbackName), name = input.value.trim();
    if (!found || name === found.entry.name) return;
    if (!name) { input.value = found.entry.name; toast('A default needs a name'); return; }
    void changeFeedbackDefaults([{ kind: 'rename', id: found.entry.id, name }], value => {
      for (const action of value.actions) for (const entry of action.defaults) if (entry.id === found.entry.id) entry.name = name;
      return value;
    }).catch(() => {
      // The box was drawn again meanwhile, keeping what was typed; a refused name goes back.
      const box = defaultsPanel?.querySelector('[data-feedback-name="' + CSS.escape(found.entry.id) + '"]');
      if (box) box.value = found.entry.name;
    });
  }
  function confirmFeedbackAdd() {
    const box = defaultsPanel.querySelector('[data-feedback-add="name"]'), select = defaultsPanel.querySelector('[data-feedback-add="action"]');
    const name = box?.value.trim() ?? '', actionType = select?.value ?? feedbackAdding?.actionType ?? '';
    if (!name) { toast('Give the default a name, such as Studio'); box?.focus(); return; }
    feedbackAdding = null;
    renderFeedbackDefaults();
    void changeFeedbackDefaults([{ kind: 'add', actionType, name }]).catch(() => { feedbackAdding = { actionType, name }; renderFeedbackDefaults(); });
  }
  function bindFeedbackDefaults(panel) {
    panel.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button || button.disabled || !panel.querySelector('[data-role="feedback-defaults"]')?.contains(button)) return;
      const action = button.dataset.action;
      if (action === 'add-feedback-default') {
        feedbackAdding = { actionType: feedbackDefaults?.actions[0]?.actionType ?? '', name: '' };
        renderFeedbackDefaults();
        panel.querySelector('[data-feedback-add="name"]')?.focus();
      } else if (action === 'cancel-feedback-default') { feedbackAdding = null; renderFeedbackDefaults(); }
      else if (action === 'confirm-feedback-default') confirmFeedbackAdd();
      else if (action === 'remove-feedback-default') {
        const id = button.dataset.id;
        void changeFeedbackDefaults([{ kind: 'remove', id }], value => {
          for (const entry of value.actions) entry.defaults = entry.defaults.filter(item => item.id !== id);
          return value;
        }).catch(() => undefined);
      } else if (action === 'edit-feedback-default') {
        const box = button.getBoundingClientRect();
        void moduleBridge.editFeedbackDefault(button.dataset.id, { left: box.left, top: box.top, width: box.width, height: box.height }).catch(error => toast(error.message || 'The feedback editor could not open'));
      }
    });
    panel.addEventListener('change', event => {
      const target = event.target;
      if (target.dataset?.feedbackName) commitFeedbackName(target);
      else if (target.dataset?.feedbackNew) {
        const actionType = target.dataset.feedbackNew, id = target.value === 'module' ? null : target.value;
        void changeFeedbackDefaults([{ kind: 'new-keys', actionType, id }], value => {
          for (const entry of value.actions) if (entry.actionType === actionType) for (const item of entry.defaults) item.newKeys = item.id === id;
          return value;
        }).catch(() => undefined);
      } else if (target.dataset?.feedbackAdd === 'action' && feedbackAdding) feedbackAdding.actionType = target.value;
    });
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      const target = event.target;
      if (target.dataset?.feedbackName) {
        event.preventDefault();
        if (event.key === 'Escape') target.value = findFeedbackDefault(target.dataset.feedbackName)?.entry.name ?? target.value;
        else commitFeedbackName(target);
      } else if (target.dataset?.feedbackAdd === 'name') {
        event.preventDefault();
        if (event.key === 'Escape') { feedbackAdding = null; renderFeedbackDefaults(); } else confirmFeedbackAdd();
      }
    });
    panel.addEventListener('input', event => { if (event.target.dataset?.feedbackAdd === 'name' && feedbackAdding) feedbackAdding.name = event.target.value; });
  }
  // The section is drawn after the rest of Defaults, each time Defaults is drawn.
  const renderDefaultsBeforeFeedback = renderDefaults;
  renderDefaults = function() { renderDefaultsBeforeFeedback(); renderFeedbackDefaults(); };
  const initializeDefaultsTabBeforeFeedback = initializeDefaultsTab;
  initializeDefaultsTab = function() {
    const first = !defaultsPanel;
    initializeDefaultsTabBeforeFeedback();
    if (first && defaultsPanel) { bindFeedbackDefaults(defaultsPanel); void initializeFeedbackDefaults(); }
  };

  // The setup tour: Next and Back walk through this page in the order Cyanview is set up. Each stop
  // rings one part of the page and points at it with a short arrow and its name; a panel fixed at the
  // bottom says what that part is for and what to do there, and keeps Exit tour, Back and Next in the
  // same place on every stop so the mouse never has to follow them. Nothing has to be done to go on.
  // It starts by itself once, when the page first loads on a setup with no controllers, and Setup tour in the
  // header starts it again. Emptying the Devices list later never starts it.
  // Progress belongs to this Mac, not the workspace. The page's frame has no storage, so the worker keeps it.
  let setupGuideProgress = parseSetupGuideProgress(null), setupGuideSaving = Promise.resolve();
  let setupGuideLoaded = false, setupGuideKeys = 0, setupGuidePressed = false, setupGuideQueued = false;
  function saveSetupGuide(progress) {
    // Nothing is saved before the saved progress has been read, so an early update can't overwrite it.
    if (!setupGuideLoaded || !moduleBridge?.setupGuide) return;
    setupGuideSaving = setupGuideSaving.then(() => moduleBridge.setupGuide(progress)).catch(() => undefined);
  }
  const setupTourSvg = {
    check: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    route: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" class="hc-icon" aria-hidden="true"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>',
  };
  const setupTourToggle = document.createElement('button');
  setupTourToggle.type = 'button';
  setupTourToggle.className = 'cv-setup-tour-toggle';
  setupTourToggle.setAttribute('data-hubble-button', 'quiet');
  setupTourToggle.setAttribute('data-hubble-key', 'setup-tour');
  setupTourToggle.setAttribute('aria-pressed', 'false');
  setupTourToggle.setAttribute('data-hubble-tip', 'Walk through setting up Cyanview, one part of the page at a time');
  setupTourToggle.innerHTML = setupTourSvg.route + 'Setup tour';
  $('header-actions').append(setupTourToggle);
  // A simulated rig says so in the header, beside Live, wherever the page is.
  const simulatedPill = document.createElement('span');
  simulatedPill.className = 'cv-simulated-pill';
  simulatedPill.setAttribute('data-hubble-tag', '');
  simulatedPill.setAttribute('data-tone', 'simulated');
  simulatedPill.textContent = 'Simulated';
  simulatedPill.hidden = true;
  $('live-summary').parentElement.before(simulatedPill);

  const setupGuideNamed = d => { const name = String(d.name ?? '').trim(); return !!name && name.toLowerCase() !== String(d.serial ?? '').trim().toLowerCase(); };
  function setupGuideFacts() {
    const counts = pendingSendCounts();
    return {
      loaded: setupGuideLoaded,
      controllers: devices.length,
      online: devices.filter(d => d.online).length,
      unnamed: devices.filter(d => !setupGuideNamed(d)).length,
      // As Camera Configuration counts them: a REMI copy on another RCP is the same camera.
      cameras: matrixRows().length,
      pending: counts.total,
      ready: counts.ready,
      remiCopies: cameras.filter(c => c.remi).length,
      keys: setupGuideKeys,
      pressed: setupGuidePressed,
      simulated: !!moduleBridge?.simulated,
    };
  }
  const plural = (count, one, many = one + 's') => count + ' ' + (count === 1 ? one : many);

  // What each stop rings. Headings are found by the column they name, never by what they say, since
  // a sort arrow or an open group changes the words. A sheet heading rings its whole column down to the
  // last row that can be seen; in a sheet turned on its side the heading starts a row, and the row is
  // rung instead.
  const shown = el => !!el && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const openPanel = () => root.querySelector('.hc-panel:not([hidden])');
  const tabButton = id => root.querySelector('.hc-tabs [data-tab="' + id + '"]');
  const inPanel = selector => openPanel()?.querySelector(selector) ?? null;
  const dropdownFor = select => select;
  const deviceHead = id => root.querySelector('[data-role="device-sheet"] th[data-device-header="' + id + '"]');
  const deviceGroupHead = id => root.querySelector('[data-role="device-sheet"] th[data-device-group-header="' + id + '"]');
  const fieldHead = (sheet, field) => root.querySelector('[data-controller="' + sheet + '"] th[data-field-header="' + field + '"]');
  function sheetLine(...heads) {
    return heads.filter(shown).map(head => ({
      el: head,
      rect() {
        const a = head.getBoundingClientRect(), table = head.closest('table'), box = (head.closest('[data-role$="-sheet"]') ?? table).getBoundingClientRect();
        if (head.scope === 'row' || head.closest('tbody')) { const row = head.closest('tr').getBoundingClientRect(); return { left: a.left, top: row.top, right: Math.min(row.right, box.right), bottom: row.bottom }; }
        return { left: a.left, top: a.top, right: a.right, bottom: Math.min(table.getBoundingClientRect().bottom, box.bottom) };
      },
    }));
  }

  // The stops, in the order Cyanview is set up and, within a tab, the order the page reads. Each has
  // its setup step, the tab it is on, what it rings, its title (and the ring's tag, when that differs),
  // what that part is for, and what to do there. Moving to another tab is a stop of its own: it stays
  // on the tab just finished and rings the next one, so the change of tab is never a surprise. A stop
  // with nothing to ring is about something that happens in HubDash.
  const setupTourStops = [
    { step: 'find', tab: 'setup', at: () => [dropdownFor($('scan-range')), dropdownFor($('discovery-method')), action('scan')].filter(Boolean), title: 'Discover',
      what: f => 'Pick the network your controllers are on and press Discover. It only reads them, so nothing on them changes.' + (f.simulated ? ' This is Simulated: it finds a simulated RIO and two RCPs on any network.' : '') + ' Know a controller’s address? Type it in the New device row at the bottom of the list instead.',
      todo: 'Pick your network, press Discover, then Add them to Devices.' },
    // Setting up ahead of the equipment: a device that isn't here yet is a row like any other.
    { step: 'find', tab: 'setup', at: () => dropdownFor(root.querySelector('[data-blank-add]')), title: 'Plan a device',
      what: 'Setting up before the equipment arrives? Plan an RCP, RIO or Gateway here, for the camera it serves. It gets its number, name and LAN IP now, and cameras and keys can use it. Type its box’s IP on that row whenever you know it: it takes the row over once it answers there. Or press Discover and pick Use as beside Add.',
      todo: 'Optional. Plan the devices you are waiting for.' },
    { step: 'name', tab: 'setup', at: () => sheetLine(deviceHead('name')), title: 'Name', what: 'The name your crew uses. Keys, lists and the REMI lane all show it.', todo: 'Click a name and type over it.' },
    { step: 'name', tab: 'setup', at: () => sheetLine(deviceHead('status'), deviceHead('base')), title: 'Status and Base IP', what: 'Online or Offline, read from the controller. Click an IP to open the controller’s own page in Safari. Refresh all, top right, reads every controller again.' },
    { step: 'name', tab: 'setup', at: () => sheetLine(deviceGroupHead('lan'), deviceGroupHead('wan')), title: 'LAN and WAN', what: 'The controller’s network addresses. A change waits under Not sent until you send it.' },
    { step: 'name', tab: 'setup', at: () => dropdownFor(root.querySelector('[data-role="project"]')), title: 'Project',
      what: 'The setup this page is showing: its devices, cameras, REMI, Defaults and Master RCP. Everything you change is saved into it. Each show can have its own: choose New project here, and switch between them here or on the Projects tab. Opening a project sends nothing. Whatever its controllers hold differently waits under Not sent.',
      todo: 'Nothing to do for one show. For another show, choose New project.' },
    { step: 'name', tab: 'setup', at: () => dropdownFor(root.querySelector('[data-role="master-rcp"]')), title: 'Master RCP',
      what: 'The one RCP or Gateway your show runs from. A key whose Cyanview Controller is Master RCP goes to it, and a camera whose Type is Master sits on it. Change it here and both follow. Nothing is picked for you, and it can be one that is only planned.',
      todo: 'Pick your master.' },
    { step: 'name', tab: 'setup', at: () => root.querySelector('.cv-auto-add') ?? root.querySelector('.hc-master-auto'), title: 'Auto add cameras to master', tag: 'Auto add',
      what: 'Ticked, a new camera starts on the master, and a camera on a RIO or its own RCP is sent on to the master too. A Master RCP you chose for a camera yourself is never replaced.',
      todo: 'Optional. Tick it if every camera ends up on the master.' },
    { step: 'cameras', tab: 'setup', at: () => inPanel('input[aria-label="Number of cameras"]')?.parentElement, title: 'Number of cameras', what: 'Adds or removes camera rows. New rows join the end.', todo: 'Set how many cameras you have.' },
    { step: 'cameras', tab: 'setup', at: () => sheetLine(...['name', 'model', 'ip', 'port', 'login', 'password'].map(field => fieldHead(cameraSetupSheet, field))), title: 'Camera details',
      what: 'Each camera’s name, model, address and login, so the controller can reach it. The Defaults tab fills in a new camera’s name, address and login.', todo: 'Fill these in for each camera.' },
    { step: 'cameras', tab: 'setup', at: () => sheetLine(fieldHead(cameraSetupSheet, 'sourceType')), title: 'Type',
      what: 'What the camera is controlled by. RIO gives it a RIO of its own, numbered after the camera: the one in Devices with that number, or a planned one when there is none. RCP puts it on an RCP you then choose in Device. Master puts it on the Master RCP. A new camera is Not set. A cell copies, pastes and fills down like any other.',
      todo: 'Choose RIO, RCP or Master for each camera.' },
    { step: 'cameras', tab: 'setup', at: () => sheetLine(fieldHead(cameraSetupSheet, 'source')), title: 'Device', what: 'The device the camera is on, by name. Type fills it in or opens its list, and you can pick any other device of that type here. A camera needs one that is here before it can be sent. The small arrow opens that device’s own page in Safari.', todo: 'Check each camera is on the right device.' },
    { step: 'send', tab: 'setup', at: () => inPanel('[data-action="toggle-pending-sends"]'), title: 'Not sent', what: 'Every change waits here, and nothing reaches a controller until it is sent. The bottom right says All changes verified once the controllers have it.', todo: 'Open Not sent and press Send.' },
    { step: 'send', tab: 'setup', at: () => root.querySelector('[aria-label="Spreadsheet send mode"]'), title: 'Send mode', what: 'Manual waits for you to press Send. Auto send sends each edit as you make it.' },
    { step: 'remi', tab: 'setup', at: () => sheetLine(fieldHead(cameraSetupSheet, 'remiMaster')), title: 'Master RCP', tag: 'Master RCP column', what: 'REMI shares a camera with other RCPs: you only need it if a camera goes on to more than one. This is the RCP that controls the camera first, camera by camera. Auto add fills it in with the master picked in the header. None means the camera goes straight from its Source.' },
    { step: 'remi', tab: 'setup', at: () => sheetLine(root.querySelector('[data-controller="' + cameraSetupSheet + '"] th.hc-camera-band-remi')), title: 'REMI', what: 'One column per RCP. Fill a circle to put the camera on that RCP too, and empty it to take it off. An RCP that is only planned has a column too, in italics: what you set there is kept and waits under Not sent once it arrives.', todo: 'Optional. Skip it if each camera stays on one RCP.' },
    // The actions are set up in HubDash's Button Matrix, which this page can't show, so these stops draw an
    // example of it here (the stage) and ring its parts: + Action, then the Action, Cyanview Controller and
    // Camera columns, then each group of the Action list with rows that use it and what each Action does.
    { step: 'actions', stage: { group: false, rows: () => [['CAM 1'], ['CAM 2'], ['REC']] }, at: () => stagePart('add-action'), prefer: 'right', title: 'On to the Button Matrix', tag: '+ Action',
      what: 'Keys get their Cyanview actions in HubDash’s Button Matrix. This is an example of it. + Action adds an action column: pick Cyanview · Module actions and press Add action.', todo: 'In the Button Matrix, press + Action and add Cyanview.' },
    { step: 'actions', stage: { group: true, list: true, rows: () => [['CAM 1', '', '', ''], ['CAM 2', '', '', ''], ['REC', '', '', '']] }, at: () => [stageColumn('action'), { el: stagePart('list'), rect: () => stagePart('list').getBoundingClientRect() }], title: 'Action',
      what: 'What the key does. The list has two headings: RCP set active camera, which has Select camera, and Cyanview, which has the rest. The next stops say what each one does.', todo: 'Pick an Action on each row.' },
    { step: 'actions', stage: { group: true, rows: n => [['CAM 1', 'Select camera', n.rcp, n.cam1], ['CAM 2', 'Select camera', n.rcp, n.cam2], ['REC', 'Start Recording', n.rio, '']] },
      at: () => [stageColumn('controller'), stageColumn('camera')], title: 'Cyanview Controller and Camera', tag: 'Controller and Camera',
      what: 'Cyanview Controller is the controller the key talks to, by the name it has on Devices; Select camera lists RCPs and Gateways. Master RCP, first in the list, follows the master picked on this page, so those keys never need changing. Camera is the camera’s number, for Select camera, Record camera and Enable / Disable Camera. Feedback, further right, lights the key from what Cyanview reports.',
      todo: 'Pick the controller, and the camera where the Action needs one.' },
    { step: 'actions', stage: { group: true, rows: n => [['CAM 1', 'Select camera', n.rcp, n.cam1], ['REC 1', 'Record camera (Toggle)', n.rio, n.cam1]] }, at: () => stageColumn('action'), tag: 'Action', title: 'One camera',
      what: 'Select camera is under RCP set active camera in the Action list; Record camera is under Cyanview.', items: [
      ['Select camera', 'Switches an RCP to that camera, so its panel controls it. Pick the RCP or Gateway and the camera. The key lights Selected while that camera is up.'],
      ['Record camera (Toggle)', 'A tap starts that camera recording. A 2-second hold stops it, so a stray tap can’t cut a take. The key’s outline rings while it records.'],
    ] },
    { step: 'actions', stage: { group: true, rows: n => [['CAM 1 ON', 'Enable / Disable Camera', n.rio, n.cam1], ['ALL ON', 'Enable / Disable All Cameras', n.rio, ''], ['SINGLE', 'Single switch', '', '']] }, at: () => stageColumn('action'), tag: 'Action', title: 'Which cameras a group key uses',
      what: 'These change the Camera Control Enabled ticks and send nothing to the cameras. Leave Cyanview Controller blank to cover every controller.', items: [
      ['Enable / Disable Camera', 'Ticks or clears one camera.'],
      ['Enable / Disable All Cameras', 'Ticks or clears every camera on the controller.'],
      ['Single switch', 'Keeps one camera ticked at a time. Enable / Disable All Cameras ends it.'],
    ] },
    { step: 'actions', stage: { group: true, rows: n => [['REC', 'Start Recording', n.rio, ''], ['STOP', 'Stop Recording', n.rio, ''], ['REC / STOP', 'Toggle Recording', n.rio, '']] }, at: () => stageColumn('action'), tag: 'Action', title: 'Recording',
      what: 'Each goes to the ticked cameras on the controller. A camera that isn’t connected is sent nothing, and the press says so.', items: [
      ['Start Recording', 'Starts every ticked camera recording.'],
      ['Stop Recording', 'Stops every ticked camera.'],
      ['Toggle Recording', 'Stops each ticked camera that is recording and starts each one that isn’t.'],
    ] },
    { step: 'actions', stage: { group: true, rows: n => [['ND +', 'ND Up', n.rio, ''], ['ND −', 'ND Down', n.rio, ''], ['ND IN', 'ND In', n.rio, ''], ['ND OUT', 'ND Out (Clear)', n.rio, ''], ['ND IN / OUT', 'ND In / Out (Toggle)', n.rio, '']] }, at: () => stageColumn('action'), tag: 'Action', title: 'ND',
      what: 'Each goes to the ticked cameras on the controller.', items: [
      ['ND Up / ND Down', 'Steps the ND filter one step up or down.'],
      ['ND In', 'Puts the ND in, on cameras that have an ND in/out switch.'],
      ['ND Out (Clear)', 'Takes the ND out.'],
      ['ND In / Out (Toggle)', 'Takes it out when every such camera has it in, and puts it in otherwise.'],
    ] },
    { step: 'actions', stage: { group: true, rows: n => [['ISO +', 'ISO Up', n.rio, ''], ['ISO −', 'ISO Down', n.rio, ''], ['BASE +', 'Base Gain Up', n.rio, ''], ['BASE −', 'Base Gain Down', n.rio, '']] }, at: () => stageColumn('action'), tag: 'Action', title: 'ISO and Base Gain',
      what: 'Each goes to the ticked cameras on the controller.', items: [
      ['ISO Up / ISO Down', 'Steps the ISO one step up or down.'],
      ['Base Gain Up / Base Gain Down', 'Steps the base gain of cameras that report one. On a two-base camera such as the Burano, Up is High and Down is Low.'],
    ] },
    { step: 'actions', stage: { group: true, rows: n => [['WB', 'White Balance', n.rio, ''], ['PRESET', 'Add preset (Sony VENICE)', n.rio, '']] }, at: () => stageColumn('action'), tag: 'Action', title: 'White Balance and presets',
      what: 'Each goes to the ticked cameras on the controller.', items: [
      ['White Balance', 'Opens a box in HubDash to type a colour temperature (2,000 to 15,000 K) and tint (−99 to +99) for them.'],
      ['Add preset (Sony VENICE)', 'Stores each VENICE’s current white balance as a preset. It doesn’t pick a preset or run auto white balance.'],
    ] },
    { step: 'press', title: 'Press a key', what: f => 'Press a Select camera key on your deck. The ' + (f.simulated ? 'simulated ' : '') + 'RCP switches to that camera, and the key’s bar turns blue while the camera is online.' },
  ];
  // What the page can already see about a step, said on the step's first stop.
  function setupTourStatus(id, facts, done) {
    switch (id) {
      case 'find': return facts.controllers ? 'You have ' + plural(facts.controllers, 'controller') + '. ' + facts.online + ' ' + (facts.online === 1 ? 'is' : 'are') + ' online.' : '';
      case 'name': return !facts.controllers ? '' : facts.unnamed ? plural(facts.unnamed, 'controller is', 'controllers are') + ' still named by serial number.' : facts.controllers === 1 ? 'Your controller has a name.' : 'All ' + facts.controllers + ' controllers have names.';
      case 'cameras': return facts.cameras ? 'You have ' + plural(facts.cameras, 'camera') + '.' : '';
      case 'send': return facts.pending ? plural(facts.pending, 'change is', 'changes are') + ' waiting to send.' : facts.cameras ? 'Everything has been sent and confirmed.' : '';
      case 'remi': return facts.remiCopies ? plural(facts.remiCopies, 'REMI copy', 'REMI copies') + ' on other RCPs.' : '';
      case 'actions': return facts.keys ? plural(facts.keys, 'key uses', 'keys use') + ' Cyanview.' : '';
      case 'press': return done ? 'A Cyanview key has been pressed.' : '';
    }
    return '';
  }

  const setupTour = document.createElement('div');
  setupTour.className = 'cv-tour';
  setupTour.hidden = true;
  setupTour.innerHTML = '<div class="cv-tour-dim" aria-hidden="true"></div><div class="cv-tour-stage" aria-hidden="true" inert hidden></div><div class="cv-tour-spot" aria-hidden="true" data-hubble-own="The tour ringing the part a stop is about: no kit piece points at a place on the page"></div>' +
    '<svg class="cv-tour-lines" aria-hidden="true"><defs><marker id="cv-tour-tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z"/></marker></defs>' +
    '<g class="cv-tour-lead" data-hubble-own="The tour’s arrow from its card to the part a stop is about"><path marker-end="url(#cv-tour-tip)"/></g></svg><div class="cv-tour-tag" aria-hidden="true" data-hubble-own="The tour’s label beside the ringed part, in the ring’s colour"></div>' +
    '<section class="cv-tour-panel" data-hubble-own="The setup tour’s card, which points at the page and leaves it usable: the kit has no tour card" aria-labelledby="cv-tour-title" aria-describedby="cv-tour-what">' +
    '<progress class="cv-tour-progress" data-hubble-progress aria-label="Setup tour progress" max="1" value="0"></progress>' +
    '<div class="cv-tour-step"><b class="cv-tour-marker"></b><span class="cv-tour-step-title"></span><span class="cv-tour-count"></span></div>' +
    '<h3 id="cv-tour-title"></h3><p id="cv-tour-what" class="cv-tour-what"></p><dl class="cv-tour-defs"></dl><p class="cv-tour-status"></p>' +
    '<footer><p class="cv-tour-todo"><strong>What to do:</strong> <span></span></p><span class="cv-tour-buttons"><button data-hubble-button="quiet" data-hubble-key="exit" type="button" class="cv-tour-exit" data-tour="exit">Exit tour</button>' +
    '<button data-hubble-button="quiet" data-hubble-key="back" type="button" class="cv-tour-back" data-tour="back">Back</button><button data-hubble-button="main" data-hubble-key="next" type="button" class="cv-tour-next" data-tour="next">Next</button></span></footer>' +
    '</section>';
  document.body.append(setupTour);
  const tourDim = setupTour.querySelector('.cv-tour-dim'), tourSpot = setupTour.querySelector('.cv-tour-spot'), tourLines = setupTour.querySelector('.cv-tour-lines');
  const tourLead = setupTour.querySelector('.cv-tour-lead'), tourLine = setupTour.querySelector('.cv-tour-lead path'), tourTag = setupTour.querySelector('.cv-tour-tag');
  const tourPanel = setupTour.querySelector('.cv-tour-panel'), tourStage = setupTour.querySelector('.cv-tour-stage');
  const tourPart = selector => tourPanel.querySelector(selector);
  let setupTourAt = 0, setupTourTimer = null, setupTourPlaced = '';
  // The example Button Matrix: names from this setup where it has them, so the example reads like the user's own.
  const stagePart = name => tourStage.querySelector('[data-stage="' + name + '"]');
  const stageColumn = name => sheetLine(tourStage.querySelector('th[data-stage="' + name + '"]'))[0] ?? null;
  function stageNames() {
    const kind = (d, re) => re.test(String(d.kind ?? d.type ?? ''));
    const rcp = devices.find(d => kind(d, /rcp/i)), rio = devices.find(d => kind(d, /rio/i)) ?? devices.find(d => !kind(d, /rcp/i));
    const numbers = matrixRows().map(row => Number(row.number)).filter(Number.isFinite).sort((a, b) => a - b);
    return { rcp: String(rcp?.name || 'RCP 1'), rio: String(rio?.name || 'RIO 1'), cam1: String(numbers[0] ?? 1), cam2: String(numbers[1] ?? 2) };
  }
  // The example is drawn from Hubble's pieces, so it follows Hubble as the Button Matrix does: a read-only sheet Hubble
  // draws (data-hubble-sheet), with its row numbers, headings and the Cyanview action columns as a lane, Hubble's check
  // circle in the Enabled cells, and Hubble's strip and buttons above it. The stage is inert: nothing in it is pressed.
  const stageCheck = '<input type="checkbox" data-hubble-check checked tabindex="-1">';
  const stageList = '<div class="cv-stage-list" data-stage="list" data-hubble-own="A picture of the Button Matrix’s Action list held open for the tour, with this module’s actions: no kit piece draws a list that stays open as an example">' +
    '<span class="cv-stage-search">Type to search</span><b>RCP set active camera</b><span class="cv-stage-on">Select camera</span><b>Cyanview</b>' +
    ['Record camera (Toggle)', 'Enable / Disable Camera', 'Enable / Disable All Cameras', 'Single switch', 'Start Recording', 'Stop Recording'].map(item => '<span>' + item + '</span>').join('') + '<em>Clear</em></div>';
  function paintTourStage(stop) {
    tourStage.hidden = !stop.stage;
    if (!stop.stage) return;
    const { group, list } = stop.stage, rows = stop.stage.rows(stageNames()), last = rows.length - 1;
    // The lane's own marks on a cell of its column `at` (0 to 3) and row `row` (-2 and -1 are the two heading rows).
    const lane = (at, row) => ' data-hubble-lane="' + [row === -2 ? 'top' : '', row === last ? 'bottom' : '', at === 0 ? 'start' : '', at === 3 ? 'end' : ''].filter(Boolean).join(' ') + '"';
    const heading = (text, attributes = '') => '<th scope="col" data-hubble-column-heading' + attributes + '>' + text + '</th>';
    const head = '<tr class="cv-stage-groups"><th data-hubble-corner></th><th scope="colgroup" colspan="3" data-hubble-lane-header>Button definition</th>' +
      (group ? '<th scope="colgroup" colspan="4" data-hubble-lane-header data-hubble-lane="top start end" data-stage="group">Cyanview — Cyanview</th>' : '') + '<th class="cv-stage-fill"></th></tr>' +
      '<tr><th data-hubble-corner></th>' + heading('Button ID') + heading('Button Text') + heading('Enabled') +
      (group ? heading('Enabled', lane(0, -1)) + heading('Action', lane(1, -1) + ' data-stage="action"') + heading('Cyanview Controller', lane(2, -1) + ' data-stage="controller"') + heading('Camera', lane(3, -1) + ' data-stage="camera"') : '') +
      '<th class="cv-stage-fill"></th></tr>';
    const cell = (index, column, content, attributes = '') => '<td data-hubble-row="example-' + index + '" data-hubble-column="' + column + '"' + attributes + '>' + content + '</td>';
    const body = rows.map((row, index) => '<tr><td class="cv-stage-row" data-hubble-row-number>' + (index + 1) + '</td>' +
      cell(index, 'id', String(index + 1)) + cell(index, 'text', esc(row[0]), ' class="cv-stage-text"') + cell(index, 'enabled', stageCheck) +
      (group ? cell(index, 'cyanview-enabled', stageCheck, lane(0, index)) + cell(index, 'action', esc(row[1] ?? ''), ' class="cv-stage-action"' + lane(1, index)) +
        cell(index, 'controller', esc(row[2] ?? ''), lane(2, index)) + cell(index, 'camera', esc(row[3] ?? ''), lane(3, index)) : '') +
      '<td class="cv-stage-fill"></td></tr>').join('');
    tourStage.innerHTML = '<div class="cv-stage-head" data-hubble-strip="toolbar"><span data-hubble-strip-title>Button Matrix</span><span data-hubble-strip-text>In HubDash · an example</span></div>' +
      '<div class="cv-stage-toolbar" data-hubble-strip="toolbar"><button type="button" data-hubble-button="quiet" data-stage="add-button" tabindex="-1">+ Button</button><button type="button" data-hubble-button="quiet" data-stage="add-action" tabindex="-1">+ Action</button></div>' +
      '<table class="cv-stage-grid" data-hubble-sheet data-hubble-lanes aria-label="An example Button Matrix"><colgroup>' + [34, 84, 118, 76, ...(group ? [76, 230, 190, 90] : [])].map(width => '<col style="width:' + width + 'px">').join('') + '<col></colgroup><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
      (list ? stageList : '');
    // The open list hangs under the first row's Action cell. It is placed on the stage, since Hubble's cell clips what it holds.
    const listed = list && stagePart('list'), under = listed && tourStage.querySelector('tbody td.cv-stage-action');
    if (listed && under) {
      const box = tourStage.getBoundingClientRect(), at = under.getBoundingClientRect();
      listed.style.left = Math.round(at.left - box.left - tourStage.clientLeft) + 'px';
      listed.style.top = Math.round(at.bottom - box.top - tourStage.clientTop + 4) + 'px';
    }
  }
  // Scroll positions the tour changed, put back when it ends.
  const setupTourScrolled = new Map();

  const tourParts = stop => {
    const found = stop.at?.();
    const list = Array.isArray(found) ? found : found ? [found] : [];
    return list.map(part => part instanceof Element ? { el: part, rect: () => part.getBoundingClientRect() } : part).filter(part => shown(part.el));
  };
  // The panel sits just above the page's status line, so that line stays readable, and the tab gets as
  // much room at its end as the panel covers, so its last rows can still be scrolled into view.
  function placeTourPanel() {
    const status = $('saved-label')?.parentElement, bar = status && shown(status) ? status.getBoundingClientRect() : null;
    tourPanel.style.bottom = (bar && bar.top > innerHeight / 2 ? innerHeight - bar.top + 8 : 12) + 'px';
    const scroller = openPanel()?.getBoundingClientRect(), top = tourPanel.getBoundingClientRect().top;
    const tabs = root.querySelector('.hc-tabs')?.getBoundingClientRect();
    Object.assign(tourStage.style, { top: Math.round((tabs?.bottom ?? 60) + 14) + 'px', bottom: Math.round(innerHeight - top + 14) + 'px' });
    // As much as a stop is kept clear of the panel when it is scrolled into view (16 + 8 px, below).
    root.style.setProperty('--cv-tour-room', Math.max(0, Math.round((scroller?.bottom ?? innerHeight) - top + 24)) + 'px');
  }
  // Brings a stop into view: past a sheet's frozen columns sideways, and wholly above the panel when it
  // fits there, or else from its top down.
  function bringTourPartIntoView(part) {
    const target = part.el, scrollers = [];
    for (let el = target.parentElement; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowX + style.overflowY)) scrollers.push(el);
    }
    const remember = el => { if (!setupTourScrolled.has(el)) setupTourScrolled.set(el, { left: el.scrollLeft, top: el.scrollTop }); };
    for (const scroller of scrollers) {
      const box = scroller.getBoundingClientRect(), r = target.getBoundingClientRect();
      if (scroller.scrollWidth > scroller.clientWidth) {
        const frozen = [...(target.closest('table')?.querySelectorAll('th[data-hubble-frozen]') ?? [])].filter(shown).map(th => th.getBoundingClientRect().right);
        const left = Math.max(box.left, target.matches('[data-hubble-frozen]') ? box.left : Math.max(box.left, ...frozen)) + 8, right = box.right - 8;
        const shift = r.left < left ? r.left - left : r.right > right ? Math.min(r.right - right, r.left - left) : 0;
        if (shift) { remember(scroller); scroller.scrollLeft += shift; }
      }
      if (scroller.scrollHeight > scroller.clientHeight) {
        const lit = part.rect(), panelTop = tourPanel.getBoundingClientRect().top - 16, top = box.top + 8, bottom = Math.min(box.bottom, panelTop) - 8;
        const shift = lit.top < top || lit.bottom - lit.top > bottom - top ? lit.top - top : lit.bottom > bottom ? lit.bottom - bottom : 0;
        if (shift) { remember(scroller); scroller.scrollTop += shift; }
      }
    }
  }
  function paintTourPanel(facts = setupGuideFacts()) {
    const stop = setupTourStops[setupTourAt], steps = setupGuideSteps(facts, setupGuideProgress);
    const index = steps.findIndex(step => step.id === stop.step), done = steps[index]?.status === 'done';
    const first = setupTourStops.findIndex(item => item.step === stop.step) === setupTourAt, last = setupTourAt === setupTourStops.length - 1;
    const status = first ? setupTourStatus(stop.step, facts, done) : '';
    Object.assign(tourPart('.cv-tour-progress'), { max: setupTourStops.length, value: setupTourAt + 1 });
    tourPanel.dataset.done = String(done);
    tourPart('.cv-tour-marker').innerHTML = done ? setupTourSvg.check : String(index + 1);
    tourPart('.cv-tour-marker').setAttribute('aria-label', done ? 'Done' : 'Step ' + (index + 1));
    tourPart('.cv-tour-step-title').textContent = steps[index]?.title ?? '';
    tourPart('.cv-tour-count').textContent = (setupTourAt + 1) + ' of ' + setupTourStops.length;
    tourPart('#cv-tour-title').textContent = stop.title;
    tourPart('.cv-tour-what').textContent = typeof stop.what === 'function' ? stop.what(facts) : stop.what;
    const defs = tourPart('.cv-tour-defs');
    defs.replaceChildren(...(stop.items ?? []).map(([name, meaning]) => {
      const row = document.createElement('div'), term = document.createElement('dt'), text = document.createElement('dd');
      term.textContent = name; text.textContent = meaning; row.append(term, text); return row;
    }));
    defs.hidden = !stop.items;
    tourPart('.cv-tour-status').textContent = status;
    tourPart('.cv-tour-status').hidden = !status;
    tourPart('.cv-tour-todo span').textContent = stop.todo ?? '';
    tourPart('.cv-tour-todo').style.visibility = stop.todo ? '' : 'hidden';
    tourPart('.cv-tour-back').disabled = setupTourAt === 0;
    tourPart('.cv-tour-next').textContent = last ? 'Done' : 'Next';
    tourTag.textContent = (typeof stop.tag === 'function' ? stop.tag() : stop.tag) ?? stop.title;
  }
  // The ring goes round what can be seen of the stop, above the panel. Its arrow and name tag sit below
  // it when there is room, then above, then beside it, and never on the panel.
  function placeTour() {
    if (setupTour.hidden) return;
    placeTourPanel();
    const parts = tourParts(setupTourStops[setupTourAt]);
    const vw = innerWidth, vh = innerHeight, floor = tourPanel.getBoundingClientRect().top - 10, pad = 5, gap = 34, edge = 10;
    const rects = parts.map(part => part.rect());
    let r = rects.length ? { left: Math.min(...rects.map(x => x.left)), top: Math.min(...rects.map(x => x.top)), right: Math.max(...rects.map(x => x.right)), bottom: Math.max(...rects.map(x => x.bottom)) } : null;
    if (r) r = { left: Math.max(r.left, 2), top: Math.max(r.top, 2), right: Math.min(r.right, vw - 2), bottom: Math.min(r.bottom, floor - pad) };
    const onScreen = r && r.right - r.left > 4 && r.bottom - r.top > 4;
    const tw = tourTag.offsetWidth, th = tourTag.offsetHeight;
    const key = onScreen ? [r.left, r.top, r.right, r.bottom, tw, th, vw, vh, floor].map(Math.round).join(',') : 'none,' + vw + ',' + vh;
    if (key === setupTourPlaced) return;
    setupTourPlaced = key;
    tourSpot.hidden = tourTag.hidden = !onScreen;
    tourLines.toggleAttribute('hidden', !onScreen);
    if (!onScreen) { tourDim.style.clipPath = 'none'; return; }
    const hx = r.left - pad, hy = r.top - pad, hw = r.right - r.left + pad * 2, hh = r.bottom - r.top + pad * 2, k = Math.min(9, hw / 2, hh / 2);
    Object.assign(tourSpot.style, { left: hx + 'px', top: hy + 'px', width: hw + 'px', height: hh + 'px' });
    tourDim.style.clipPath = 'path(evenodd, "M0 0 H' + vw + ' V' + vh + ' H0 Z M' + (hx + k) + ' ' + hy + ' H' + (hx + hw - k) + ' A' + k + ' ' + k + ' 0 0 1 ' + (hx + hw) + ' ' + (hy + k) +
      ' V' + (hy + hh - k) + ' A' + k + ' ' + k + ' 0 0 1 ' + (hx + hw - k) + ' ' + (hy + hh) + ' H' + (hx + k) + ' A' + k + ' ' + k + ' 0 0 1 ' + hx + ' ' + (hy + hh - k) + ' V' + (hy + k) + ' A' + k + ' ' + k + ' 0 0 1 ' + (hx + k) + ' ' + hy + ' Z")';
    const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
    const cx = (r.left + r.right) / 2, cy = r.top + Math.min((r.bottom - r.top) / 2, 18);
    const places = [
      { fits: r.bottom + pad + gap + th <= floor, x: clamp(cx - tw / 2, edge, vw - tw - edge), y: r.bottom + pad + gap, from: y => [cx, y - 2], to: [cx, r.bottom + pad + 6], nudge: '--cv-tour-ny: -4px' },
      { fits: r.top - pad - gap - th >= edge, x: clamp(cx - tw / 2, edge, vw - tw - edge), y: r.top - pad - gap - th, from: y => [cx, y + th + 2], to: [cx, r.top - pad - 6], nudge: '--cv-tour-ny: 4px' },
      { fits: r.right + pad + gap + tw <= vw - edge, x: r.right + pad + gap, y: clamp(cy - th / 2, edge, floor - th), from: () => [r.right + pad + gap - 2, cy], to: [r.right + pad + 6, cy], nudge: '--cv-tour-nx: -4px' },
      { fits: true, x: Math.max(edge, r.left - pad - gap - tw), y: clamp(cy - th / 2, edge, floor - th), from: () => [r.left - pad - gap + 2, cy], to: [r.left - pad - 6, cy], nudge: '--cv-tour-nx: 4px' },
    ];
    // A stop can ask for a side, as a toolbar button with room beside it does, when the tag fits there.
    const preferred = { below: 0, above: 1, right: 2, left: 3 }[setupTourStops[setupTourAt].prefer];
    const place = (preferred !== undefined && places[preferred].fits ? places[preferred] : null) ?? places.find(item => item.fits);
    Object.assign(tourTag.style, { left: place.x + 'px', top: place.y + 'px' });
    const from = place.from(place.y);
    tourLine.setAttribute('d', 'M ' + from[0] + ' ' + from[1] + ' L ' + place.to[0] + ' ' + place.to[1]);
    tourLead.style.cssText = place.nudge;
  }
  function showTourStop(at) {
    setupTourAt = Math.max(0, Math.min(setupTourStops.length - 1, at));
    const stop = setupTourStops[setupTourAt];
    // The tour opens a stop's tab itself, as a click on the tab would. REMI Matrix shown by controller is the same tab.
    if (stop.tab && tab !== stop.tab) tabButton(stop.tab)?.click();
    const wasOpen = !setupTour.hidden;
    setupTour.hidden = false;
    root.classList.add('cv-touring');
    setupTourToggle.setAttribute('aria-pressed', 'true');
    paintTourPanel();
    paintTourStage(stop);
    placeTourPanel();
    const parts = tourParts(stop);
    if (parts[0]) bringTourPartIntoView(parts[0]);
    tourTag.classList.remove('cv-tour-fresh'); void tourTag.offsetWidth; tourTag.classList.add('cv-tour-fresh');
    setupTourPlaced = '';
    placeTour();
    if (setupTourTimer === null) setupTourTimer = setInterval(placeTour, 150);
    if (!wasOpen || tourPanel.contains(document.activeElement)) tourPart('.cv-tour-next').focus({ preventScroll: true });
  }
  function endTour() {
    if (setupTour.hidden) return;
    const hadFocus = tourPanel.contains(document.activeElement);
    setupTour.hidden = true;
    root.classList.remove('cv-touring');
    root.style.removeProperty('--cv-tour-room');
    setupTourToggle.setAttribute('aria-pressed', 'false');
    if (setupTourTimer !== null) { clearInterval(setupTourTimer); setupTourTimer = null; }
    setupTourPlaced = '';
    for (const [scroller, at] of setupTourScrolled) { scroller.scrollLeft = at.left; scroller.scrollTop = at.top; }
    setupTourScrolled.clear();
    if (hadFocus) setupTourToggle.focus();
  }
  tourPanel.addEventListener('click', event => {
    switch (event.target.closest('[data-tour]')?.dataset.tour) {
      case 'next': if (setupTourAt === setupTourStops.length - 1) endTour(); else showTourStop(setupTourAt + 1); break;
      case 'back': showTourStop(setupTourAt - 1); break;
      case 'exit': endTour(); break;
    }
  });
  tourPanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); endTour(); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); if (setupTourAt < setupTourStops.length - 1) showTourStop(setupTourAt + 1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); if (setupTourAt > 0) showTourStop(setupTourAt - 1); }
  });
  setupTourToggle.addEventListener('click', () => { if (setupTour.hidden) showTourStop(0); else endTour(); });
  addEventListener('resize', () => { setupTourPlaced = ''; placeTour(); });

  function paintSetupGuide() {
    const facts = setupGuideFacts();
    const next = nextSetupGuideProgress(setupGuideProgress, facts);
    // Settled once, on the first load here. A list emptied later is not a new setup.
    const startsItself = setupGuideStartsItself(setupGuideProgress, facts);
    if (next !== setupGuideProgress) { setupGuideProgress = next; saveSetupGuide(next); }
    simulatedPill.hidden = !facts.simulated;
    if (!setupTour.hidden) paintTourPanel(facts);
    if (startsItself && setupTour.hidden) showTourStop(0);
  }
  function scheduleSetupGuide() {
    if (setupGuideQueued) return;
    setupGuideQueued = true;
    queueMicrotask(() => { setupGuideQueued = false; paintSetupGuide(); });
  }
  async function setupGuideLoadedNow() {
    try { if (moduleBridge?.setupGuide) setupGuideProgress = parseSetupGuideProgress(await moduleBridge.setupGuide(null)); }
    catch { /* An older worker or a failed read starts afresh for this visit. */ }
    setupGuideLoaded = true; scheduleSetupGuide();
  }
  // Keys and presses are only known to the worker, which reports them with the camera control state.
  moduleBridge?.subscribe(values => {
    const control = values?.cameraControl;
    if (!control || typeof control !== 'object') return;
    const keys = Number(control.keys) || 0, pressed = control.pressed === true;
    if (keys === setupGuideKeys && pressed === setupGuidePressed) return;
    setupGuideKeys = keys; setupGuidePressed = pressed; scheduleSetupGuide();
  });

  // ----- Open in two places at once (Nov 25, 2026) -----
  // This page can be open in two HubDash windows, or in HubDash on two computers, all on one running module. Each
  // copy used to hold the plan it read when it opened and save its whole plan back, so a second copy silently undid
  // the first one's edits, and every tab click in one saved the plan and pulled the other along.
  // - Where the page is (its tab, sorts, open controllers, filter, the Pending sends panel and the REMI view) is
  //   this copy's own. It isn't saved in the plan; the worker keeps the last one on the computer Hubble runs on,
  //   for the next copy that opens.
  // - The worker publishes the saved plan's revision. A copy that sees one it doesn't hold reads the plan again and
  //   draws it where it is, once it has nothing of its own on the way: no save, no send, no read of a controller
  //   and no cell being typed in.
  // - A save made on an older plan than the saved one puts this copy's own changes onto it (plan-merge.ts).
  const pageViewKeys = ['tab', 'openControllers', 'cameraSortByDevice', 'deviceFilter', 'scanRange'];
  const remiViewKeys = ['panelOpen', 'byController', 'devices', 'parts'];
  // What remember() would save, taken without saving anything.
  function uiStateSnapshot() {
    capturingUiState = true;
    try { return remember(); } finally { capturingUiState = false; }
  }
  /** The page's state as remember() makes it, split into what is shared with every copy and where this copy is. */
  function splitUiState(snapshot) {
    if (!snapshot?.privateContent) return { shared: snapshot ?? null, view: null };
    const { activeTab, ...modelContent } = snapshot.modelContent ?? {};
    const privateContent = { ...snapshot.privateContent }, view = {};
    for (const key of pageViewKeys) if (key in privateContent) { view[key] = privateContent[key]; delete privateContent[key]; }
    if (privateContent.remiView) {
      const remiView = { ...privateContent.remiView };
      view.remiView = {};
      for (const key of remiViewKeys) if (key in remiView) { view.remiView[key] = remiView[key]; delete remiView[key]; }
      privateContent.remiView = remiView;
    }
    return { shared: { ...snapshot, modelContent, privateContent }, view };
  }
  /**
   * A saved page state with this copy's place laid over it. A plan last saved before 0.1.112 still holds the place it
   * was left in, which is newer than any kept on this computer, so a page opening on it (`saved`) starts there. This
   * version saves the plan without it the first time anything is saved.
   */
  const heldPlace = uiState => { const data = uiState?.privateContent; return !!data && (pageViewKeys.some(key => key in data) || remiViewKeys.some(key => key in (data.remiView ?? {}))); };
  function withPageView(uiState, view, saved = false) {
    if (!view || saved && heldPlace(uiState)) return uiState;
    const data = { revision: 6, ...(uiState?.privateContent ?? {}) };
    for (const key of pageViewKeys) if (key in view) data[key] = view[key];
    data.remiView = { ...(data.remiView ?? {}), ...(view.remiView ?? {}) };
    return { ...(uiState ?? {}), privateContent: data };
  }
  /** The plan this copy would save now. */
  function currentPlan() {
    const snapshot = uiStateSnapshot();
    if (!snapshot) throw new Error('Changes could not be saved');
    return copyPresentation(snapshotPlan(splitUiState(snapshot).shared));
  }

  // Where this copy is, saved as it changes. One save is out at a time and the latest place goes next.
  let lastPageView = '', pageViewWaiting = null, pageViewWriting = false;
  function savePageView(view) {
    if (!view || !moduleBridge?.pageView) return;
    const text = JSON.stringify(view);
    if (text === lastPageView) return;
    lastPageView = text; pageViewWaiting = view;
    if (!pageViewWriting) void writePageView();
  }
  async function writePageView() {
    pageViewWriting = true;
    try {
      while (pageViewWaiting) {
        const view = pageViewWaiting; pageViewWaiting = null;
        try { await moduleBridge.pageView(view); } catch { /* The next change saves it again. */ }
      }
    } finally { pageViewWriting = false; }
  }
  async function readPageView() {
    try { const reply = await moduleBridge.pageView(null), view = reply?.view ?? null; lastPageView = JSON.stringify(view); return view; }
    catch { return null; }
  }

  // ----- Following the saved plan -----
  let savedPlanRevision, followTimer = null, followReading = false;
  function typingInPage() {
    if (root.querySelector('input.hc-cell-editing') || deviceGrid?.editing?.() || cameraSheetEditing()) return true;
    const active = document.activeElement;
    return !!active && root.contains(active) && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(active.type)) && active.value !== active.defaultValue;
  }
  const followWaits = () => moduleBridge.busy() || autoReadWaits() || addingDiscovered || deviceAddBusy || persistence === 'draft' || typingInPage();
  function scheduleFollow(wait) { if (followTimer === null) followTimer = setTimeout(followSavedPlan, wait); }
  async function followSavedPlan() {
    followTimer = null;
    if (savedPlanRevision === undefined || savedPlanRevision === moduleBridge.revision || followReading) return;
    if (followWaits()) { scheduleFollow(250); return; }
    followReading = true;
    const held = moduleBridge.revision;
    let again = 250;
    try {
      const fresh = await moduleBridge.latest();
      // Something of this copy's own started meanwhile, and it brings its own plan back.
      if (moduleBridge.revision !== held || followWaits()) return;
      const from = moduleBridge.base;
      moduleBridge.accept(fresh.plan, fresh.revision);
      if (fresh.plan) adoptSavedPlan(from, fresh.plan);
    } catch (error) {
      again = 2000;
      // The saved plan is another project's: one was opened elsewhere, or Hubble's Undo put an older plan back.
      if (moduleBridge.isProjectChanged?.(error)) void reloadOpenProject();
    }
    finally {
      followReading = false;
      if (savedPlanRevision !== moduleBridge.revision) scheduleFollow(again);
    }
  }
  const applyLiveStateBeforeFollow = applyLiveState;
  applyLiveState = function(values) {
    const applied = applyLiveStateBeforeFollow(values);
    if (values && 'planRevision' in values && values.planRevision !== savedPlanRevision) { savedPlanRevision = values.planRevision; scheduleFollow(0); }
    return applied;
  };

  // ----- Drawing a saved plan where the page is -----
  // Fields that are this copy's own: live reports, work in progress, and what a controller read brought in.
  const ownFields = new Set(['online', 'lastSeen', 'jobs', 'deleting', 'modelCatalog', 'models', 'lensOptions', 'snapshot']);
  const plainCopy = value => value === undefined ? undefined : copyPresentation(value);
  const unassignedIn = plan => plan?.uiState?.privateContent?.remiView?.unassigned ?? [];
  const cameraRow = row => withoutFormerLensDefaults(restoredRow(row));
  /** What changed in a row between `was` and `now`, put into `local` where this copy hasn't changed it since `was`. */
  function adoptFields(local, was, now, restored) {
    const before = was ? restored(was) : {}, after = restored(now);
    for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (ownFields.has(field)) continue;
      if (field === 'dirty') {
        const old = new Set(before.dirty ?? []), next = new Set(after.dirty ?? []);
        for (const name of next) if (!old.has(name)) local.dirty.add(name);
        for (const name of old) if (!next.has(name)) local.dirty.delete(name);
        continue;
      }
      if (samePlanValue(after[field], before[field]) || !samePlanValue(local[field], before[field])) continue;
      if (after[field] === undefined) delete local[field]; else local[field] = plainCopy(after[field]);
    }
  }
  /** Rows the saved plan added, changed or removed between `fromRows` and `toRows`. A row with a send running is left as it is. */
  function adoptRows(list, fromRows, toRows, restored, add) {
    const before = new Map(fromRows.map(row => [row.id, row])), after = new Set(toRows.map(row => row.id));
    for (const now of toRows) {
      const local = list().find(row => row.id === now.id);
      if (!local) add(restored(now));
      else if (!local.jobs && !local.deleting) adoptFields(local, before.get(now.id), now, restored);
    }
    return [...before.keys()].filter(id => !after.has(id) && list().some(row => row.id === id && !row.jobs && !row.deleting));
  }
  /**
   * The saved plan `to` drawn into this copy, which held `from`. Fields this copy changed since `from` keep their
   * value. The tab, sorts, open controllers, filter, scroll and the cell in use stay as they are.
   */
  function adoptSavedPlan(from, to) {
    // What this copy holds before anything is drawn in, to tell what it has changed since `from`.
    const held = uiStateSnapshot(), place = splitUiState(held).view;
    const lists = plan => ({ savedDevices: plan?.savedDevices, cameraLogins: plan?.cameraLogins, defaults: plan?.defaults });
    const heldLists = { savedDevices: savedDeviceList(), cameraLogins: savedCameraLogins(), defaults: savedDefaults() };
    const shared = uiState => { const value = splitUiState(uiState).shared; if (value?.privateContent?.remiView) delete value.privateContent.remiView.unassigned; return value; };
    for (const id of adoptRows(() => devices, from?.devices ?? [], to.devices ?? [], row => plainCopy(row), row => devices.push({ ...row, online: null }))) {
      devices.splice(devices.findIndex(d => d.id === id), 1);
    }
    const goneCameras = new Set(adoptRows(() => cameras, [...(from?.cameras ?? []), ...unassignedIn(from)], [...(to.cameras ?? []), ...unassignedIn(to)], cameraRow, row => cameras.push(row)));
    if (goneCameras.size) cameras = cameras.filter(row => !goneCameras.has(row.id));
    const goneLans = new Set(adoptRows(() => lans, from?.lans ?? [], to.lans ?? [], restoredRow, row => lans.push(row)));
    if (goneLans.size) lans = lans.filter(row => !goneLans.has(row.id));
    lans = withoutDuplicateRows(lans);
    // The Defaults tab and Saved devices, where this copy hasn't changed them.
    if (!samePlanValue(lists(from), lists(to)) && (!from || samePlanValue(heldLists, lists(from)))) restoreSavedLists(to);
    // The Master RCP on its own, so a copy whose Defaults differ still follows a master picked elsewhere.
    adoptSavedMaster(from, to);
    adoptSavedBlankDevices(from, to);
    syncConnections();
    // Columns, layouts, controller order and settings are shared; where this copy is stays its own.
    if (!samePlanValue(shared(from?.uiState), shared(to.uiState)) && (!from || samePlanValue(shared(held), shared(from.uiState)))) {
      for (const state of remiPanels.values()) { state.drafts = new Map(); state.overrides = {}; }
      restore(withPageView(to.uiState, place));
    } else {
      for (const id of [...openControllers]) if (!device(id)) openControllers.delete(id);
      syncFilter(); renderLans(); renderCameras();
    }
    renderResults();
    syncSummary();
  }
  /** Who a merged save found the other copy had changed too, in the page's own words. */
  function mergeConflictName(item) {
    const row = item.row ?? {}, on = device(row.device) ? ' on ' + device(row.device).name : '';
    if (item.kind === 'devices') return row.name || row.serial || 'A controller';
    if (item.kind === 'lans') return 'The address ' + (row.planned || row.current || '') + on;
    if (item.kind === 'cameras' || item.kind === 'unassigned') return 'Camera ' + (row.number ?? '') + (row.name ? ' (' + row.name + ')' : '') + on;
    if (item.kind === 'logins') return 'The ' + (row.model || 'camera model') + ' row on Defaults';
    return 'Defaults';
  }
  function mergeConflictMessage(conflicts) {
    const kept = conflicts.filter(item => !item.removed), gone = conflicts.filter(item => item.removed);
    const names = list => list.slice(0, 3).map(mergeConflictName).join(', ') + (list.length > 3 ? ' and ' + (list.length - 3) + ' more' : '');
    return [
      kept.length ? names(kept) + (kept.length === 1 ? ' was' : ' were') + ' also changed in another window. What you typed is kept.' : '',
      gone.length ? names(gone) + (gone.length === 1 ? ' was' : ' were') + ' removed in another window, so your change' + (gone.length === 1 ? ' to it is' : 's to them are') + ' gone.' : '',
    ].filter(Boolean).join(' ');
  }
  if (moduleBridge?.onMerge) moduleBridge.onMerge((from, to, conflicts) => {
    adoptSavedPlan(from, to);
    if (conflicts.length) toast(mergeConflictMessage(conflicts));
  });

  // ----- Projects (0.5.0) -----
  // A project is one whole Cyanview setup: Devices, Camera Configuration, the REMI Matrix, Defaults and the Master
  // RCP. The open project is the plan this page has always saved, so every edit goes into it as it is made. The worker
  // keeps the others (projects.ts). The picker in the header switches between them on every tab, and the Projects tab
  // lists them: Open, rename by typing, Duplicate, Clear, Delete and New project.
  //
  // Opening a project sends nothing. Each controller of the opened project is marked, and the first read of a marked
  // controller compares it with the project instead of taking it as the truth: what the project wants and the
  // controller doesn't hold becomes a pending change, and a camera the project doesn't know is listed under Not set up
  // by Hubble. Declared with var because the header is painted by files set up before this one.
  var projectList = { current: '', load: 0, projects: [] };
  let projectBusy = false, projectUndo = null, projectsPanel = null, projectReloading = false, projectReloadAgain = false;
  const projectsAvailable = !!moduleBridge && typeof moduleBridge.projects === 'function';
  const openProject = () => projectList.projects.find(project => project.current) ?? null;
  const projectById = id => projectList.projects.find(project => project.id === id) ?? null;
  const projectCounts = project => project.devices + (project.devices === 1 ? ' device' : ' devices') + ' · ' + project.cameras + (project.cameras === 1 ? ' camera' : ' cameras');
  // What the list says of the open project is read off the page, so it follows every edit without asking the worker.
  function countOpenProject() {
    const open = openProject();
    if (!open) return;
    open.devices = devices.length + blankDeviceList().length;
    open.cameras = cameras.filter(camera => !importedCamera(camera) && !camera.foreign && !camera.leftBehind).length;
    open.master = masterName();
  }
  const projectControl = document.createElement('div');
  projectControl.className = 'hc-send-control hc-project-control';
  projectControl.setAttribute('data-hubble-group', '');
  projectControl.innerHTML = '<span data-hubble-label>Project</span><select data-hubble-field data-hubble-key="project" data-role="project" aria-label="Project"></select>';
  projectControl.hidden = true;
  root.querySelector('.hc-module-title').after(projectControl);
  const projectSelect = projectControl.querySelector('select');
  let projectOptions = '';
  function paintProjects() {
    const usable = projectsAvailable && !moduleBridge.preview && projectList.projects.length > 0;
    if (projectControl.hidden === usable) projectControl.hidden = !usable;
    const title = root.querySelector('.hc-module-title');
    if (title.nextElementSibling !== projectControl) title.after(projectControl);
    const tab = root.querySelector('.hc-tabs [data-tab="projects"]');
    if (tab) { if (tab.hidden !== !usable) tab.hidden = !usable; setTabCount(tab, projectList.projects.length); }
    if (!usable) return;
    countOpenProject();
    const open = openProject();
    const markup = '<optgroup label="Projects">' + projectList.projects.map(project => '<option value="' + esc(project.id) + '" data-note="' + esc(projectCounts(project)) + '">' + esc(project.name) + '</option>').join('') + '</optgroup>' +
      '<optgroup label="" data-separator><option value="__new">New project…</option>' + (open ? '<option value="__duplicate">Duplicate ' + esc(open.name) + '</option>' : '') + '<option value="__manage">Manage projects</option></optgroup>';
    if (markup !== projectOptions) { projectSelect.innerHTML = markup; projectOptions = markup; }
    if (projectSelect.value !== projectList.current) projectSelect.value = projectList.current;
    if (projectSelect.disabled !== projectBusy) projectSelect.disabled = projectBusy;
    renderProjects();
  }
  function showProjects() { root.querySelector('.hc-tabs [data-tab="projects"]')?.click(); }
  function takeProjectList(value) {
    if (!value || !Array.isArray(value.projects)) return;
    projectList = { current: String(value.current ?? ''), load: Number(value.load) || 0, projects: value.projects.filter(project => project && typeof project.id === 'string') };
    paintProjects();
  }
  // One change to the list. What is being typed is committed first, and saves already queued are written before the
  // worker stores the open project, so it is kept as the page has it.
  async function runProject(request, done) {
    if (!projectsAvailable || projectBusy) return;
    projectBusy = true;
    paintProjects();
    try {
      if (document.activeElement && root.contains(document.activeElement) && !document.activeElement.closest('#hc-projects,.hc-modal')) document.activeElement.blur();
      const reply = await moduleBridge.projects(request);
      takeProjectList(reply);
      if (reply.undo) projectUndo = { token: reply.undo, label: request.op === 'clear' ? 'Undo clear' : 'Undo delete' };
      else if (request.op === 'undo') projectUndo = null;
      if (reply.placed || reply.load !== moduleBridge.projectLoad) await reloadOpenProject();
      done?.(reply);
    } catch (error) {
      toast(error?.message || 'That could not be done');
      try { takeProjectList(await moduleBridge.projects({ op: 'list' })); } catch { /* The next state from the worker brings the list. */ }
    } finally {
      projectBusy = false;
      paintProjects();
    }
  }
  // The plan the worker holds now is another project's, or this one's put back whole. The page reads it and draws it
  // where it is: the tab stays, and everything that belonged to the project before goes.
  async function reloadOpenProject() {
    if (projectReloading) { projectReloadAgain = true; return; }
    projectReloading = true;
    try {
      do {
        projectReloadAgain = false;
        const place = splitUiState(uiStateSnapshot()).view;
        const plan = await moduleBridge.read();
        try { applyCameraControlState(await moduleBridge.controlState()); } catch { /* The next state brings it. */ }
        if (!projectBusy) try { takeProjectList(await moduleBridge.projects({ op: 'list' })); } catch { /* The worker's next state brings it. */ }
        closePageDialog();
        cameraHistories.clear();
        routeErrors.clear();
        queuedSends.clear();
        movesInFlight.clear();
        removedDevices.splice(0);
        selectedResults.clear();
        for (const state of remiPanels.values()) { state.drafts = new Map(); state.overrides = {}; }
        seenConfigChanges.clear();
        seenCameraChanges.clear();
        autoReads.clear();
        routeTreeMemo = null;
        if (plan) {
          restoreSavedLists(plan);
          devices.splice(0, devices.length, ...plan.devices);
          cameras = (plan.cameras || []).map(row => withoutFormerLensDefaults(restoredRow(row)));
          lans = withoutDuplicateRows((plan.lans || []).map(restoredRow));
          deviceOrder = devices.map(item => item.id);
          openControllers.clear();
          if (devices[0]) openControllers.add(devices[0].id);
          syncConnections();
          syncFilter();
          renderLans();
          renderCameras();
          const saved = withPageView(plan.uiState, { ...place, openControllers: [...openControllers], deviceFilter: 'all' });
          if (saved) restore(saved);
        }
        rememberedPlace = JSON.stringify(splitUiState(uiStateSnapshot())?.view ?? null);
        persistence = 'saved';
        syncSummary();
        renderResults();
        readOpenedControllers();
      } while (projectReloadAgain);
    } catch (error) {
      toast(error?.message || 'The project could not be loaded');
    } finally {
      projectReloading = false;
    }
  }
  // Controllers of a project that was just opened are read once, to compare them with it.
  function readOpenedControllers() {
    if (!moduleBridge || moduleBridge.preview) return;
    let any = false;
    for (const d of devices) if (d.projectOpened) { autoReads.add(d.id); any = true; }
    if (any) scheduleAutoRead(150);
  }
  // The header and the Projects tab follow the devices and cameras as they change.
  const syncSummaryBeforeProjects = syncSummary;
  syncSummary = function() { syncSummaryBeforeProjects(); if (projectList.projects.length) paintProjects(); };
  const preferBaseAddressesBeforeProjects = preferBaseAddresses;
  preferBaseAddresses = function() { preferBaseAddressesBeforeProjects(); readOpenedControllers(); };

  // ----- The first read of a controller after its project was opened -----
  const projectCameraFields = ['number', 'name', 'model', 'ip', 'login', 'password', 'lens', 'lensPort'];
  const projectLensFields = ['irisMotor', 'zoomMotor', 'focusMotor', 'irisMin', 'irisMax', 'irisTorque', 'zoomTorque', 'focusTorque', 'irisDirection', 'zoomDirection', 'focusDirection'];
  const sameText = (a, b) => String(a ?? '') === String(b ?? '');
  // A camera the project has that its controller no longer holds is one to add again, with everything it had. It is a
  // new row: the worker keeps a saved row's place on its controller whatever a page says, and this one has none now.
  function cameraToAddAgain(camera) {
    const { id, elementKey, newElementKey, createState, needsInitialization, remi, remiPeer, sentValues, jobs, deleting, dirty: was, ...settings } = camera;
    const row = { ...settings, id: 'new-camera-' + crypto.randomUUID(), isNew: true, pending: true, online: null, revision: 0, jobs: 0, deleting: false };
    const dirty = new Set(['number', 'name', 'model', 'ip']);
    if (row.lens && row.lens !== 'None') { dirty.add('lens'); if (row.lensPort && row.lensPort !== 'None') dirty.add('lensPort'); }
    for (const field of projectLensFields) if (row[field] !== undefined && row[field] !== '' && lensFieldUsed(row, field)) dirty.add(field);
    row.dirty = dirty;
    row.result = row.model === 'Choose model…' ? 'Incomplete' : 'Pending';
    return row;
  }
  let projectDifferences = 0, projectDifferenceTimer = null;
  function reconcileOpenedController(d, snapshot) {
    delete d.projectOpened;
    const there = new Map((snapshot.cameras || []).map(row => [row.elementKey, row]));
    const working = camera => !importedCamera(camera) && !unassigned(camera) && !camera.foreign && !camera.leftBehind && !camera.removeStaged;
    // Where the project wants each camera to go, read before anything of the controller's is drawn in.
    routeTreeMemo = null;
    const wanted = new Map(cameras.filter(working).map(camera => [camera, { route: wantedRoute(camera), master: camera.remiMaster, drafted: JSON.stringify(camera.routeDraft ?? null) }]));
    let found = 0;
    const ticks = [];
    for (const camera of cameras.filter(row => row.device === d.id)) {
      if (!camera.elementKey || camera.jobs || camera.deleting) continue;
      const remote = there.get(camera.elementKey);
      if (importedCamera(camera)) {
        // A copy that is gone, or whose place holds something else, goes. The camera it was made from asks for it again below.
        const peer = row => String(row?.remi?.peer ?? row?.remiPeer ?? '').toLowerCase();
        if (!remote || !importedCamera(remote) || peer(remote) !== peer(camera)) cameras = cameras.filter(row => row !== camera);
        continue;
      }
      if (camera.foreign || camera.leftBehind) continue;
      if (!remote || importedCamera(remote)) {
        if (camera.removeStaged) { cameras = cameras.filter(row => row !== camera); continue; }
        const again = cameraToAddAgain(camera), was = wanted.get(camera);
        cameras[cameras.indexOf(camera)] = again;
        if (was) { wanted.delete(camera); wanted.set(again, was); }
        // Its Camera Control tick is saved against the row, so it is given to the new one once that is saved.
        if (cameraControlDevice(d) && cameraControlEnabled(camera)) ticks.push({ kind: 'camera', controllerId: d.id, cameraId: again.id, enabled: true });
        found++;
        continue;
      }
      if (camera.removeStaged) continue;
      let differs = false;
      for (const field of projectCameraFields) {
        if (camera.dirty.has(field) || field === 'ip' && camera.model === 'Alpha-USB' || field === 'lensPort' && (!camera.lens || camera.lens === 'None')) continue;
        if (!sameText(camera[field], remote[field])) { camera.dirty.add(field); differs = true; }
      }
      if (sameText(camera.lens, remote.lens)) for (const field of projectLensFields) {
        if (camera.dirty.has(field) || camera[field] === undefined || camera[field] === '' || !lensFieldUsed(camera, field)) continue;
        if (!sameText(camera[field], remote[field])) { camera.dirty.add(field); differs = true; }
      }
      if (differs) { camera.pending = true; camera.result = 'Pending'; found++; }
    }
    // LAN addresses: one the project has and the controller doesn't is added again, and one that differs is a change.
    const addresses = new Map((snapshot.lans || []).map(row => [row.elementKey, row]));
    const restage = [];
    for (const row of lans.filter(item => item.device === d.id && item.type === 'LAN' && !item.readOnly && !item.blank && item.elementKey && !item.jobs)) {
      const remote = addresses.get(row.elementKey), plannedNow = String(row.planned ?? '');
      if (row.operation === 'Delete' || lanRemoving(row)) { if (!remote) lans = lans.filter(item => item !== row); continue; }
      if (!plannedNow) continue;
      if (remote && remote.type === 'LAN') { if (!row.dirty.has('planned') && plannedNow !== String(remote.current ?? '')) restage.push({ row, planned: plannedNow }); continue; }
      // The controller has this address under another entry: that entry is the row from now on.
      if ((snapshot.lans || []).some(other => other.type === 'LAN' && plainAddress(other.current) === plainAddress(plannedNow))) { lans = lans.filter(item => item !== row); continue; }
      lans[lans.indexOf(row)] = { id: 'new-lan-' + crypto.randomUUID(), device: d.id, type: 'LAN', iface: row.iface || 'LAN1', current: '', planned: plannedNow, operation: 'Add', pending: true, result: 'Pending', dhcp: false, gateway: '', dns1: '', dns2: '', dirty: new Set(['planned']), revision: 0, jobs: 0 };
      found++;
    }
    for (const { row } of restage) row.dirty.add('planned');
    mergeBeforeProjects(snapshot);
    for (const { row, planned } of restage) if (lans.includes(row)) {
      Object.assign(row, { planned, operation: row.current ? 'Replace' : 'Add', pending: true, result: 'Pending' });
      found++;
    }
    // REMI: where the project sends each camera on to, wherever a copy turned out not to be there.
    routeTreeMemo = null;
    for (const [camera, was] of wanted) {
      if (!cameras.includes(camera)) continue;
      if (was.master !== undefined) camera.remiMaster = was.master;
      setRouteDraft(camera, was.route);
      if (JSON.stringify(camera.routeDraft ?? null) !== was.drafted && camera.routeDraft) found++;
    }
    routeTreeMemo = null;
    if (ticks.length) queueMicrotask(() => { remember(); submitCameraControl(ticks); });
    if (found) {
      projectDifferences += found;
      clearTimeout(projectDifferenceTimer);
      projectDifferenceTimer = setTimeout(() => {
        const count = projectDifferences;
        projectDifferences = 0;
        toast('Nothing was sent. ' + count + (count === 1 ? ' thing this project wants is' : ' things this project wants are') + ' not on the controllers yet, and ' + (count === 1 ? 'waits' : 'wait') + ' under Not sent.');
      }, 400);
    }
  }
  const mergeBeforeProjects = mergeSnapshot;
  mergeSnapshot = function(snapshot) {
    const d = device(snapshot?.device?.id);
    if (!d?.projectOpened) { mergeBeforeProjects(snapshot); return; }
    reconcileOpenedController(d, snapshot);
  };

  // ----- Following the open project from every window -----
  const applyLiveStateBeforeProjects = applyLiveState;
  applyLiveState = function(values) {
    const applied = applyLiveStateBeforeProjects(values);
    if (values && values.projects) {
      takeProjectList(values.projects);
      // Another window opened a project, or put this one back whole: this copy reads it too.
      if (projectsAvailable && !moduleBridge.preview && !projectBusy && projectList.load !== moduleBridge.projectLoad) void reloadOpenProject();
    }
    return applied;
  };

  // ----- The header picker -----
  projectSelect.addEventListener('change', () => {
    const value = projectSelect.value, open = openProject();
    if (value === projectList.current) return;
    if (value.startsWith('__')) {
      projectSelect.value = projectList.current;
      if (value === '__new') reviewNewProject();
      else if (value === '__manage') showProjects();
      else if (value === '__duplicate' && open) void runProject({ op: 'duplicate', id: open.id }, () => toast('A copy of ' + open.name + ' was added to Projects.'));
      return;
    }
    const next = projectById(value);
    if (!next) { projectSelect.value = projectList.current; return; }
    void runProject({ op: 'open', id: next.id }, () => toast(next.name + ' is open. Nothing was sent to any controller.'));
  });

  // ----- The Projects tab -----
  const projectWhen = text => {
    const date = new Date(text);
    if (!text || Number.isNaN(date.getTime())) return '';
    const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return date.toDateString() === new Date().toDateString() ? 'Today ' + time : date.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + time;
  };
  let projectsMarkup = '';
  function renderProjects() {
    if (!projectsPanel || projectsPanel.hidden) return;
    const open = openProject(), count = projectList.projects.length;
    const summary = count + (count === 1 ? ' project' : ' projects') + (open ? ' · ' + open.name + ' is open' : '');
    const quiet = value => '<td class="hc-project-plain"' + (value.number ? ' data-hubble-table-cell="number"' : value.quiet ? ' data-hubble-table-cell="secondary"' : '') + '>' + esc(value.text) + '</td>';
    const rows = projectList.projects.map(project => {
      const id = esc(project.id), name = esc(project.name);
      // Hubble's table (the page kit): the open project is its selected row.
      return '<tr data-project-row="' + id + '"' + (project.current ? ' class="hc-project-open" aria-selected="true"' : '') + '><td>' +
        (project.current ? '<span class="hc-project-open-now" data-hubble-status data-tone="healthy">Open</span>' : '<div class="hc-project-tools"><button data-hubble-button="quiet" data-hubble-key="open-project:' + id + '" type="button" class="hc-project-open-button" data-action="open-project" data-id="' + id + '" aria-label="Open ' + name + '"' + (projectBusy ? ' disabled' : '') + '>Open</button></div>') + '</td>' +
        '<td><input data-hubble-field data-hubble-key="project-name:' + id + '" data-project-name="' + id + '" aria-label="Name of ' + name + '" maxlength="80" spellcheck="false" autocomplete="off" value="' + name + '"></td>' +
        quiet({ text: String(project.devices), number: true }) + quiet({ text: String(project.cameras), number: true }) + quiet({ text: project.master || 'Not set', quiet: !project.master }) + quiet({ text: project.current ? 'Open now' : projectWhen(project.modified), quiet: true }) +
        '<td><div class="hc-project-tools"><button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="duplicate-project:' + id + '" type="button" class="hc-project-tool" data-action="duplicate-project" data-id="' + id + '" aria-label="Duplicate ' + name + '" data-hubble-tip="Duplicate"' + (projectBusy ? ' disabled' : '') + '>' + icon('copy') + '</button>' +
        (project.current ? '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="clear-project:' + id + '" type="button" class="hc-project-tool" data-action="clear-project" data-id="' + id + '" aria-label="Clear ' + name + '" data-hubble-tip="Clear project: empty its devices and cameras"' + (projectBusy ? ' disabled' : '') + '>' + icon('eraser') + '</button>' : '<span class="hc-project-tool" aria-hidden="true"></span>') +
        '<button data-hubble-button="quiet" data-icon-only="true" data-hubble-key="delete-project:' + id + '" type="button" class="hc-project-tool hc-project-delete" data-action="delete-project" data-id="' + id + '" aria-label="Delete ' + name + '" data-hubble-tip="Delete project"' + (projectBusy ? ' disabled' : '') + '>' + icon('trash-2') + '</button></div></td></tr>';
    }).join('');
    const markup = summary + '\n' + rows + '\n' + (projectUndo?.label ?? '') + '\n' + projectBusy;
    if (markup === projectsMarkup) return;
    // A name being typed is left alone: the list is drawn again when it is committed.
    if (projectsPanel.contains(document.activeElement) && document.activeElement.matches('[data-project-name]') && document.activeElement.value !== document.activeElement.defaultValue) return;
    projectsMarkup = markup;
    const focused = document.activeElement?.dataset?.projectName;
    projectsPanel.querySelector('[data-role="projects-summary"]').textContent = summary;
    const undo = projectsPanel.querySelector('[data-action="undo-project"]');
    undo.hidden = !projectUndo;
    undo.disabled = projectBusy;
    if (projectUndo) undo.lastChild.textContent = projectUndo.label;
    projectsPanel.querySelector('[data-action="new-project"]').disabled = projectBusy;
    projectsPanel.querySelector('tbody').innerHTML = rows;
    icons();
    if (focused) projectsPanel.querySelector('[data-project-name="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
  }
  function commitProjectName(input) {
    const project = projectById(input.dataset.projectName), name = input.value.replace(/\s+/g, ' ').trim();
    if (!project) return;
    if (!name) { input.value = project.name; toast('Give the project a name'); return; }
    if (name === project.name) { input.value = project.name; return; }
    if (projectList.projects.some(other => other !== project && other.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { input.value = project.name; toast('There is already a project called ' + name); return; }
    // The name shows at once, here and in the header. A rename the worker refuses is put back.
    const before = project.name;
    project.name = name;
    input.defaultValue = name;
    input.value = name;
    paintProjects();
    moduleBridge.projects({ op: 'rename', id: project.id, name }).then(takeProjectList, error => {
      const current = projectById(project.id);
      if (current && current.name === name) current.name = before;
      projectsMarkup = '';
      paintProjects();
      toast(error?.message || 'The project could not be renamed');
    });
  }
  function reviewNewProject() {
    const open = openProject(), name = open?.name ?? 'This project';
    let suggestion = '';
    for (let number = projectList.projects.length + 1; !suggestion; number++) if (!projectList.projects.some(project => project.name.toLocaleLowerCase() === 'project ' + number)) suggestion = 'Project ' + number;
    const start = open && open.devices ? 'devices' : 'empty';
    const choice = (value, title, text) => '<label class="hc-project-choice" data-hubble-choice><input data-hubble-radio type="radio" name="hc-project-start" value="' + value + '"' + (value === start ? ' checked' : '') + '><span><span data-hubble-choice-title>' + title + '</span><span data-hubble-choice-text>' + text + '</span></span></label>';
    modalLayer.innerHTML = '<section class="hc-modal hc-project-modal" aria-label="New project"><div class="hc-modal-head"><div><h3>New project</h3><p>' + esc(name) + ' is saved as it is and stays in the list.</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body"><div class="hc-project-form"><label class="hc-project-field">Name<input data-hubble-field data-hubble-key="new-project-name" data-role="new-project-name" maxlength="80" spellcheck="false" autocomplete="off" value="' + esc(suggestion) + '"></label>' +
      '<div class="hc-project-field"><span id="hc-project-start">Start with</span><div class="hc-project-choices" data-hubble-choices role="radiogroup" aria-labelledby="hc-project-start">' +
      choice('empty', 'Nothing', 'An empty Devices list, with ' + esc(name) + '’s Defaults.') +
      choice('devices', 'The same devices, no cameras', esc(name) + '’s ' + (open ? open.devices + (open.devices === 1 ? ' device' : ' devices') : 'devices') + ' with their names, numbers and addresses, and its Defaults.') +
      choice('copy', 'A copy of ' + esc(name), 'Its devices' + (open ? ', ' + open.cameras + (open.cameras === 1 ? ' camera' : ' cameras') : ', cameras') + ', REMI, Defaults and Master RCP.') +
      '</div></div><p class="hc-project-note">Nothing is sent to any controller.</p></div></div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-primary" data-hubble-button="main" data-action="confirm-new-project">Create and open</button></div></section>';
    openPageDialog();
    icons();
    const input = modalLayer.querySelector('[data-role="new-project-name"]');
    input.focus();
    input.select();
  }
  function confirmNewProject() {
    const layer = modalLayer, input = layer.querySelector('[data-role="new-project-name"]');
    if (!input) return;
    const name = input.value.replace(/\s+/g, ' ').trim(), kind = layer.querySelector('input[name="hc-project-start"]:checked')?.value ?? 'empty';
    if (!name) { toast('Give the project a name'); input.focus(); return; }
    if (projectList.projects.some(project => project.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { toast('There is already a project called ' + name); input.focus(); input.select(); return; }
    closePageDialog();
    void runProject({ op: 'new', name, kind }, () => toast(name + ' is open. Nothing was sent to any controller.'));
  }
  // Delete and Clear take a whole setup away, so both ask first, and both can be undone from this tab.
  function reviewProjectRemoval(project, clearing) {
    const at = projectList.projects.indexOf(project), next = projectList.projects[at + 1] ?? projectList.projects[at - 1] ?? null;
    const lines = clearing ? [
      'Its devices, cameras, REMI, planned devices and Master RCP are emptied. Its name and its Defaults stay.',
      'Nothing is sent to any controller, so every controller keeps what it holds.',
      'Undo clear on the Projects tab puts it all back.',
    ] : [
      'The project goes from Hubble with everything in it: its devices, cameras, REMI, Defaults and Master RCP.',
      'Nothing is sent to any controller, so every controller keeps what it holds.',
      ...(project.current ? [next ? esc(next.name) + ' opens in its place.' : 'It is the only project, so a new empty one called Project 1 takes its place.'] : []),
      'Undo delete on the Projects tab brings it back.',
    ];
    const title = (clearing ? 'Clear ' : 'Delete ') + esc(project.name) + '?';
    modalLayer.innerHTML = '<section class="hc-modal hc-project-modal" aria-label="' + (clearing ? 'Clear project' : 'Delete project') + '"><div class="hc-modal-head"><div><h3>' + title + '</h3><p>' + esc(projectCounts(project)) + '</p></div><button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="close-modal" data-action="close-modal" aria-label="Close">' + icon('x') + '</button></div>' +
      '<div class="hc-modal-body">' + lines.map(line => '<p class="hc-master-review-line">' + line + '</p>').join('') + '</div>' +
      '<div class="hc-modal-foot"><button class="hc-button" data-hubble-button="quiet" data-action="close-modal">Cancel</button><button class="hc-danger" data-hubble-button="danger" data-action="' + (clearing ? 'confirm-clear-project' : 'confirm-delete-project') + '" data-id="' + esc(project.id) + '">' + (clearing ? 'Clear project' : 'Delete project') + '</button></div></section>';
    openPageDialog();
    icons();
    modalLayer.querySelector('[data-action="close-modal"].hc-button').focus();
  }
  function initializeProjectsTab() {
    const nav = root.querySelector('.hc-tabs'), main = root.querySelector('.hc-main');
    if (!nav || !main || projectsPanel || !projectsAvailable) return;
    const tab = pageTab('projects', 'Projects', 'hc-projects');
    tab.hidden = true;
    nav.appendChild(tab);
    const panel = document.createElement('section');
    panel.id = 'hc-projects'; panel.className = 'hc-panel cv-tab'; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'hc-tab-projects'); panel.hidden = true;
    panel.innerHTML = '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Projects tools"><div data-hubble-group data-strip="start"><button type="button" data-hubble-button="other" data-hubble-key="new-project" data-action="new-project">' + icon('plus') + 'New project</button>' +
      '<button type="button" data-hubble-button="quiet" data-hubble-key="undo-project" data-action="undo-project" hidden>' + icon('undo-2') + '<span>Undo</span></button></div>' +
      '<span data-hubble-spacer></span><span data-hubble-strip-text data-role="projects-summary"></span></div>' +
      '<div class="hc-defaults cv-work" data-hubble-region><p class="hc-defaults-intro hc-projects-intro">A project is one whole Cyanview setup: its <b>Configuration</b> (devices, cameras and REMI), <b>Defaults</b> and <b>Master RCP</b>. Everything you change is saved into the open project as you change it. Opening another project swaps this page to that setup and sends nothing: whatever its controllers hold differently waits under Not sent until you press Send.</p>' +
      '<div class="hc-projects-scroll"><table class="hc-projects-table" data-hubble-table aria-label="Projects"><colgroup><col style="width:104px"><col><col style="width:110px"><col style="width:110px"><col style="width:220px"><col style="width:200px"><col style="width:118px"></colgroup>' +
      '<thead><tr><th scope="col"><span class="hc-visually-hidden">Open</span></th><th scope="col">Name</th><th scope="col" data-hubble-table-cell="number">Devices</th><th scope="col" data-hubble-table-cell="number">Cameras</th><th scope="col">Master RCP</th><th scope="col">Last changed</th><th scope="col"><span class="hc-visually-hidden">Duplicate, clear or delete</span></th></tr></thead><tbody></tbody></table></div>' +
      '<p class="hc-defaults-intro">Type over a name to rename a project. Clearing or deleting a project asks first and can be undone. Saved devices and your Button Matrix keys are shared by every project.</p></div>';
    main.insertBefore(panel, main.querySelector('.hc-global-foot'));
    projectsPanel = panel;
    // The same switching as the Firmware and Defaults tabs: the page's own tabs don't know this one.
    const setSelected = (element, value) => { if (element.getAttribute('aria-selected') !== value) element.setAttribute('aria-selected', value); };
    const show = on => {
      if (!on && panel.hidden) return;
      panel.hidden = !on;
      setSelected(tab, String(on));
      if (on) {
        nav.querySelectorAll('[data-tab]').forEach(element => { if (element !== tab) setSelected(element, 'false'); });
        root.querySelectorAll('.hc-panel').forEach(element => { if (element !== panel && !element.hidden) element.hidden = true; });
        projectsMarkup = '';
        renderProjects();
      }
    };
    tab.addEventListener('click', () => show(true));
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== tab) show(false); });
    new MutationObserver(() => { if (!panel.hidden && nav.querySelector('[data-tab]:not([data-tab="projects"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    panel.addEventListener('change', event => { if (event.target.dataset?.projectName) commitProjectName(event.target); });
    panel.addEventListener('keydown', event => {
      const input = event.target;
      if (!input.dataset?.projectName) return;
      if (event.key === 'Enter') { event.preventDefault(); input.blur(); }
      else if (event.key === 'Escape') { event.stopPropagation(); input.value = input.defaultValue; input.blur(); }
    });
    panel.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button || button.disabled) return;
      const project = projectById(button.dataset.id), action = button.dataset.action;
      if (action === 'new-project') reviewNewProject();
      else if (action === 'undo-project' && projectUndo) { const label = projectUndo.label; void runProject({ op: 'undo', token: projectUndo.token }, () => toast(label === 'Undo clear' ? 'The project is back as it was. Nothing was sent.' : 'The project is back in the list.')); }
      else if (!project) return;
      else if (action === 'open-project') void runProject({ op: 'open', id: project.id }, () => toast(project.name + ' is open. Nothing was sent to any controller.'));
      else if (action === 'duplicate-project') void runProject({ op: 'duplicate', id: project.id }, () => toast('A copy of ' + project.name + ' was added.'));
      else if (action === 'clear-project') reviewProjectRemoval(project, true);
      else if (action === 'delete-project') reviewProjectRemoval(project, false);
    });
    paintProjects();
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'confirm-new-project') confirmNewProject();
    else if (action === 'confirm-delete-project' || action === 'confirm-clear-project') {
      const project = projectById(button.dataset.id), clearing = action === 'confirm-clear-project';
      closePageDialog();
      if (project) void runProject({ op: clearing ? 'clear' : 'delete', id: project.id }, () => toast(clearing ? project.name + ' was cleared. Nothing was sent.' : project.name + ' was deleted. Nothing was sent.'));
    }
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches?.('[data-role="new-project-name"]')) { event.preventDefault(); confirmNewProject(); }
  });
  // The tab goes after Defaults.
  const initializeFirmwareBeforeProjects = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeProjects(); initializeProjectsTab(); };
  // The list is read when the page opens, and follows the worker after that.
  const setupGuideLoadedBeforeProjects = setupGuideLoadedNow;
  setupGuideLoadedNow = async function() {
    if (projectsAvailable && !moduleBridge.preview) { try { takeProjectList(await moduleBridge.projects({ op: 'list' })); } catch { /* The worker's next state brings it. */ } }
    return setupGuideLoadedBeforeProjects();
  };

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
    if (type === 'heading') void mountSpreadsheetLaneHeading({ root: part.slot, getHeading: () => ({ label: id, ...(panelSectionNotes[id] ? { subLabel: panelSectionNotes[id] } : {}) }), onError: error => toast(error.message) }).then(keep, () => {});
    else if (type === 'header') {
      // A lane's header and footer are one control. The footer's slot is placed like the header's.
      const footer = { slot: document.createElement('div'), controls: null, gone: false };
      footer.slot.className = 'cv-lane-slot';
      panelLaneParts.set('footer:' + id, footer);
      void mountSpreadsheetColumnGroup({ root: part.slot, footer: footer.slot, getGroup: () => panelLaneGroup(id), onChange() { /* A lane of one column has nothing to collapse. */ }, onError: error => toast(error.message) }).then(keep, () => {});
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
  function panelGridCell(address) {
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
    const touched = new Set(), problems = [];
    for (const edit of edits) {
      const { setting, device: id } = panelAddress(edit);
      const def = PANEL_SETTING_BY_ID.get(setting);
      if (!def || !panelDevice(id)) continue;
      const problem = stagePanelEdit(id, def, edit.value);
      if (problem) problems.push(problem); else touched.add(id);
    }
    if (problems.length) toast(problems[0]);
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
      toast((panelDevice(id)?.name ?? 'The RCP') + ': ' + (error?.message || 'the settings could not be sent'));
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
      onError: error => toast(error.message),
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
    }).catch(error => { toast(error.message); return null; });
    try {
      panelControls = await mountSpreadsheetControls({ ...options, history: true });
      followSheetTextSize(panelControls, host);
    } catch (error) { toast(error.message); }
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

  // ── Panel settings presets (Dec 4, 2026) ───────────────────────────────────────────────────────────
  // An RCP's panel settings saved under a name, then applied to any RCPs. A preset keeps each setting by what it is,
  // so a button lands on the number each RCP's own firmware gives it, as Copy to other RCPs does. Presets are kept
  // with the workspace, so they go into its exports, and belong to every project, as Saved devices do. Applying one
  // stages its changes like any other edit: they wait under Not sent, or go at once in Auto send.
  /** The presets as this copy holds them, or null when the saved plan has none yet. */
  let panelPresets = null;
  const presetList = () => panelPresets ?? [];
  const presetKey = name => String(name ?? '').trim().toLocaleLowerCase();
  const presetId = () => 'preset-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const presetCount = preset => Object.keys(preset.values ?? {}).filter(id => PANEL_SETTING_BY_ID.has(id)).length;

  function restorePanelPresets(plan) {
    const saved = plan?.panelPresets;
    panelPresets = Array.isArray(saved) ? saved.filter(item => typeof item?.id === 'string' && typeof item.name === 'string' && item.values && typeof item.values === 'object').map(item => ({ ...item, values: { ...item.values } })) : null;
  }
  const savedPanelPresets = () => panelPresets ? panelPresets.map(item => ({ ...item, values: { ...item.values } })) : null;
  const restoreSavedListsBeforePresets = restoreSavedLists;
  restoreSavedLists = function(plan) { restoreSavedListsBeforePresets(plan); restorePanelPresets(plan); };
  const snapshotPlanBeforePresets = snapshotPlan;
  snapshotPlan = function(uiState) { const list = savedPanelPresets(); return { ...snapshotPlanBeforePresets(uiState), ...(list ? { panelPresets: list } : {}) }; };
  // Another copy's presets are drawn into this one unless this copy has changed its own since the plan it held.
  const adoptSavedPlanBeforePresets = adoptSavedPlan;
  adoptSavedPlan = function(from, to) {
    const of = plan => JSON.stringify(Array.isArray(plan?.panelPresets) ? plan.panelPresets : []);
    const held = savedPanelPresets(), changedHere = !!from && JSON.stringify(held ?? []) !== of(from);
    const result = adoptSavedPlanBeforePresets(from, to);
    // Drawing in the other saved lists reads the presets too, so this copy's own are put back when it changed them.
    if (changedHere) panelPresets = held;
    else if (of(from) !== of(to)) restorePanelPresets(to);
    paintPresetButton();
    return result;
  };

  function changePresets(next) {
    panelPresets = next;
    paintPresetButton();
    remember();
  }
  function paintPresetButton() {
    setAttr(panelSection?.querySelector('[data-action="panel-presets"]'), 'data-hubble-count', presetList().length || null);
  }

  /**
   * The Presets window: save an RCP's settings under a name, and apply, rename or delete a saved preset. `rcp` is the
   * RCP to save from and to apply to first, as when it is opened from an RCP's heading.
   */
  function openPanelPresets({ rcp = panelSelectionSource()?.id ?? panelCopySource?.id ?? null, only = false } = {}) {
    const reporting = () => panelRcps().filter(d => panelTopicsOf(d.id));
    const state = {
      view: 'list', preset: null,
      source: reporting().some(d => d.id === rcp) ? rcp : reporting()[0]?.id ?? null,
      name: '', sections: new Set(PANEL_SECTIONS), renaming: null, deleting: null, error: '',
      // Opened from one RCP's heading to apply a preset, it applies to that RCP; otherwise to every RCP that reports.
      targets: new Set(only && rcp && panelTopicsOf(rcp) ? [rcp] : reporting().map(d => d.id)),
    };
    // Hubble's dialog (mountDialog) draws the title, Close or Cancel and the commands, holds the keyboard inside and gives
    // focus back. The page fills its body. Going from the list to applying one preset and back is a new dialog, since a
    // dialog's title is fixed. Both are Hubble's wide dialog: the list's table of presets needs 430px or more (at 380px
    // its Delete ran past the dialog's edge), and applying one is the same review as Copy to other RCPs.
    const body = document.createElement('div');
    body.className = 'cv-copy-dialog cv-preset-dialog';
    let dialog = null, dialogView = null;
    const tick = (kind, value, on, label, small, disabled = false) => '<label class="cv-tick"><input type="checkbox" data-hubble-check data-hubble-key="preset-' + kind + ':' + esc(value) + '" data-preset-' + kind + '="' + esc(value) + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' + esc(label) + (small ? ' <small>' + esc(small) + '</small>' : '') + '</label>';
    const sourceIds = () => PANEL_SETTINGS.filter(def => state.sections.has(def.section)).map(def => def.id);
    const sourceValues = () => state.source ? panelPresetValues(panelTopicsOf(state.source), sourceIds()) : {};
    const existing = () => presetList().find(item => presetKey(item.name) === presetKey(state.name));
    const when = iso => { const date = iso ? new Date(iso) : null; return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };

    const listView = () => {
      const source = state.source ? panelDevice(state.source) : null, values = sourceValues(), count = Object.keys(values).length, replace = existing();
      const save = '<div class="cv-preset-save"><h3>Save an RCP’s settings</h3>' + (reporting().length ?
        '<div class="cv-copy-fields"><span>From</span><div class="cv-ticks"><select class="cv-preset-source" data-hubble-field data-hubble-key="preset-source" data-preset-source aria-label="RCP to save from">' + reporting().map(d => '<option value="' + esc(d.id) + '"' + (d.id === state.source ? ' selected' : '') + '>' + esc(d.name) + ' · ' + esc(panelLive[d.id]?.version ?? 'firmware not reported') + '</option>').join('') + '</select></div>' +
        '<span>Settings</span><div class="cv-ticks">' + PANEL_SECTIONS.map(section => { const ids = PANEL_SETTINGS.filter(def => def.section === section).map(def => def.id), known = Object.keys(source ? panelPresetValues(panelTopicsOf(source.id), ids) : {}).length; return tick('section', section, state.sections.has(section), section.split(' › ')[1], known + ' of ' + ids.length); }).join('') + '</div>' +
        '<span>Name</span><div class="cv-preset-name-row"><input type="text" class="cv-preset-name" data-hubble-field data-hubble-key="preset-name" data-preset-name maxlength="64" placeholder="Preset name" aria-label="Preset name" value="' + esc(state.name) + '">' +
        '<button type="button" class="cv-dialog-accept" data-hubble-button="main" data-hubble-key="preset-save" data-preset-save' + (state.name.trim() && count ? '' : ' disabled') + '>' + (replace ? 'Replace ' + esc(replace.name) : 'Save preset') + '</button></div></div>' +
        '<p class="cv-note">' + count + (count === 1 ? ' setting' : ' settings') + ' from ' + esc(source?.name ?? 'this RCP') + '. Encoders and buttons the RCP hasn’t reported aren’t saved.' + (replace ? ' This replaces the preset called ' + esc(replace.name) + '.' : '') + '</p>'
        : '<p class="cv-note">No RCP has reported its panel settings yet.</p>') + '</div>';
      const rows = presetList().map(preset => {
        const name = state.renaming === preset.id
          ? '<input type="text" class="cv-preset-name" data-hubble-field data-hubble-key="preset-rename:' + esc(preset.id) + '" data-preset-rename="' + esc(preset.id) + '" maxlength="64" value="' + esc(preset.name) + '" aria-label="New name for ' + esc(preset.name) + '">'
          : '<strong>' + esc(preset.name) + '</strong>';
        const from = [preset.from, preset.version, when(preset.savedAt)].filter(Boolean).join(' · ');
        const actions = state.deleting === preset.id
          ? '<span class="cv-preset-confirm">Delete ' + esc(preset.name) + '?</span><button type="button" class="cv-dialog-accept" data-hubble-button="danger" data-hubble-key="preset-delete-confirm:' + esc(preset.id) + '" data-preset-delete-confirm="' + esc(preset.id) + '">Delete</button><button type="button" class="cv-dialog-cancel" data-hubble-button="quiet" data-hubble-key="preset-delete-keep" data-preset-delete-keep>Keep</button>'
          : '<button type="button" class="cv-dialog-accept" data-hubble-button="main" data-hubble-key="preset-apply:' + esc(preset.id) + '" data-preset-apply="' + esc(preset.id) + '"' + (reporting().length ? '' : ' disabled') + '>Apply…</button><button type="button" class="cv-dialog-cancel" data-hubble-button="quiet" data-hubble-key="preset-rename-start:' + esc(preset.id) + '" data-preset-rename-start="' + esc(preset.id) + '">Rename</button><button type="button" class="cv-dialog-cancel" data-hubble-button="quiet" data-hubble-key="preset-delete:' + esc(preset.id) + '" data-preset-delete="' + esc(preset.id) + '">Delete</button>';
        return '<tr data-preset-row="' + esc(preset.id) + '"><td>' + name + '</td><td>' + presetCount(preset) + '</td><td>' + esc(from) + '</td><td class="cv-preset-actions">' + actions + '</td></tr>';
      }).join('');
      return save +
        '<div class="cv-preset-saved"><h3>Saved presets</h3>' + (rows ? '<table data-hubble-table class="hc-list-table cv-preset-table" aria-label="Saved presets"><thead><tr><th>Name</th><th>Settings</th><th>Saved from</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' : '<div class="hc-list-empty">No presets yet. Save an RCP’s settings above to make one.</div>') + '</div>' +
        (state.error ? '<div class="cv-preset-error" data-hubble-notice data-tone="failure" role="status"><p data-hubble-notice-body>' + esc(state.error) + '</p></div>' : '') +
        '<p class="cv-note">Presets are kept with the workspace and every project.</p>';
    };
    const line = (change, refused) => {
      const def = PANEL_SETTING_BY_ID.get(change.id);
      return '<div class="cv-copy-line' + (refused ? ' cv-copy-refused' : '') + '"><span class="cv-copy-name">' + esc(def.label) + '</span><span class="cv-copy-diff"><span class="cv-copy-before">' + esc(change.to.label || (change.to.reported ? '—' : 'Not reported')) + '</span> → <span class="cv-copy-after">' + esc(change.from.label) + '</span>' + (refused ? ' <span class="cv-copy-why">' + esc(change.error) + '</span>' : '') + '</span></div>';
    };
    const presetSections = preset => PANEL_SECTIONS.filter(section => PANEL_SETTINGS.some(def => def.section === section && def.id in preset.values));
    const applyIds = preset => PANEL_SETTINGS.filter(def => state.sections.has(def.section) && def.id in preset.values).map(def => def.id);
    const applyPlans = preset => [...state.targets].filter(id => panelTopicsOf(id)).map(id => ({ d: panelDevice(id), plan: panelPresetPlan(preset.values, panelTopicsOf(id), applyIds(preset)) })).filter(item => item.d);
    const applyView = () => {
      const preset = presetList().find(item => item.id === state.preset);
      if (!preset) { state.view = 'list'; return listView(); }
      const plans = applyPlans(preset);
      const changes = plans.reduce((sum, item) => sum + item.plan.changes.length, 0), refused = plans.reduce((sum, item) => sum + item.plan.refused.length, 0);
      state.applyChanges = changes;
      return '<p data-hubble-dialog-text>' + presetCount(preset) + ' settings' + (preset.from ? ', saved from ' + esc(preset.from) + (preset.version ? ' on ' + esc(preset.version) : '') : '') + '. Buttons are matched by what they do on each RCP’s firmware. ' + (ui.sendMode === 'Auto send' ? 'Auto send is on, so they go to the panels at once.' : 'The changes wait under Not sent until you press Send.') + '</p>' +
        '<div class="cv-copy-fields"><span>Apply</span><div class="cv-ticks">' + presetSections(preset).map(section => tick('section', section, state.sections.has(section), section.split(' › ')[1], String(PANEL_SETTINGS.filter(def => def.section === section && def.id in preset.values).length))).join('') + '</div>' +
        '<span>To</span><div class="cv-ticks">' + panelRcps().map(d => tick('target', d.id, state.targets.has(d.id) && !!panelTopicsOf(d.id), d.name, (panelLive[d.id]?.version ?? 'not reported') + (d.online === false ? ' · Offline' : ''), !panelTopicsOf(d.id))).join('') + '</div></div>' +
        '<div class="cv-copy-list">' + plans.map(({ d, plan }) => '<div class="cv-copy-target" data-preset-review="' + esc(d.id) + '"><div class="cv-copy-head"><strong>' + esc(d.name) + '</strong> <span>' + esc(panelLive[d.id]?.version ?? '') + '</span><span class="cv-copy-sum"><b>' + plan.changes.length + (plan.changes.length === 1 ? ' change' : ' changes') + '</b> · ' + plan.refused.length + ' can’t be applied · ' + plan.same + ' already match</span></div>' +
          (d.online === false ? '<div class="cv-copy-note">Offline: its changes wait under Not sent until it is back</div>' : '') +
          plan.changes.map(change => line(change, false)).join('') + plan.refused.map(change => line(change, true)).join('') + '</div>').join('') + '</div>' +
        '<p class="cv-note">' + changes + (changes === 1 ? ' change' : ' changes') + ' to ' + plans.length + (plans.length === 1 ? ' RCP' : ' RCPs') + (refused ? ' · ' + refused + ' can’t be applied' : '') + '</p>';
    };
    const showList = () => { state.view = 'list'; state.sections = new Set(PANEL_SECTIONS); };
    const mount = () => {
      dialog?.dispose();
      dialogView = state.view;
      const preset = presetList().find(item => item.id === state.preset);
      dialog = mountDialog({
        title: state.view === 'apply' && preset ? 'Apply ' + preset.name + ' to RCPs' : 'Panel presets', body, size: 'wide',
        cancelLabel: state.view === 'apply' ? 'Cancel' : 'Close',
        actions: () => state.view !== 'apply' ? [] : [
          { id: 'back', label: 'Back', kind: 'quiet', onPress: () => { queueMicrotask(() => { showList(); draw(); }); return false; } },
          { id: 'apply', label: 'Apply preset', kind: 'main', disabledReason: state.applyChanges ? undefined : 'Nothing to apply: tick a section and an RCP that differs', onPress: applyPreset },
        ],
        onError: error => console.error(error),
      });
    };
    const draw = (focus) => {
      body.innerHTML = state.view === 'apply' ? applyView() : listView();
      if (dialogView !== state.view) mount(); else dialog.update();
      const target = focus && body.querySelector(focus);
      if (target) { target.focus(); if (target.select && focus.includes('rename')) target.select(); else if (target.setSelectionRange) target.setSelectionRange(target.value.length, target.value.length); }
    };
    const close = () => dialog?.close();
    const savePreset = () => {
      const name = state.name.trim(), values = sourceValues(), source = panelDevice(state.source);
      if (!name || !Object.keys(values).length || !source) return;
      const replace = existing(), entry = { id: replace?.id ?? presetId(), name, values, from: source.name, ...(panelLive[source.id]?.version ? { version: panelLive[source.id].version } : {}), savedAt: new Date().toISOString() };
      if (!replace && presetList().length >= 64) { state.error = 'There are 64 presets already. Delete one to save another.'; draw(); return; }
      changePresets(replace ? presetList().map(item => item.id === replace.id ? entry : item) : [...presetList(), entry]);
      toast((replace ? 'Replaced ' : 'Saved ') + name + ' · ' + Object.keys(values).length + ' settings');
      state.name = ''; state.error = '';
      draw('[data-preset-name]');
    };
    const finishRename = (id, value, keep = true) => {
      const preset = presetList().find(item => item.id === id), name = String(value ?? '').trim();
      state.renaming = null;
      if (keep && preset && name && name !== preset.name) {
        if (presetList().some(item => item.id !== id && presetKey(item.name) === presetKey(name))) { state.error = 'There is already a preset called ' + name; draw(); return; }
        changePresets(presetList().map(item => item.id === id ? { ...item, name } : item));
      }
      state.error = '';
      draw();
    };
    const applyPreset = () => {
      const preset = presetList().find(item => item.id === state.preset);
      if (!preset) return;
      const touched = [];
      for (const { d, plan } of applyPlans(preset)) {
        for (const change of plan.changes) stagePanelEdit(d.id, PANEL_SETTING_BY_ID.get(change.id), change.from.value);
        if (plan.changes.length) touched.push(d.id);
      }
      redrawPanelSettings();
      schedulePendingSends();
      toast('Applied ' + preset.name + ' to ' + touched.length + (touched.length === 1 ? ' RCP' : ' RCPs'));
      if (ui.sendMode === 'Auto send') for (const id of touched) void sendPanelDrafts(id);
    };
    body.addEventListener('input', event => {
      if (event.target.matches('[data-preset-name]')) {
        state.name = event.target.value;
        const button = body.querySelector('[data-preset-save]'), replace = existing(), count = Object.keys(sourceValues()).length;
        if (button) { button.disabled = !state.name.trim() || !count; button.textContent = replace ? 'Replace ' + replace.name : 'Save preset'; }
        const note = body.querySelector('.cv-preset-save .cv-note');
        if (note) note.textContent = count + (count === 1 ? ' setting' : ' settings') + ' from ' + (panelDevice(state.source)?.name ?? 'this RCP') + '. Encoders and buttons the RCP hasn’t reported aren’t saved.' + (replace ? ' This replaces the preset called ' + replace.name + '.' : '');
      }
    });
    body.addEventListener('change', event => {
      const box = event.target;
      if (box.matches('[data-preset-source]')) { state.source = box.value; draw(); return; }
      const set = box.dataset.presetSection ? state.sections : box.dataset.presetTarget ? state.targets : null, value = box.dataset.presetSection ?? box.dataset.presetTarget;
      if (!set) return;
      if (box.checked) set.add(value); else set.delete(value);
      draw();
    });
    body.addEventListener('click', event => {
      const target = event.target;
      if (target.closest('[data-preset-save]')) { savePreset(); return; }
      const applyButton = target.closest('[data-preset-apply]');
      if (applyButton) { state.view = 'apply'; state.preset = applyButton.dataset.presetApply; state.sections = new Set(PANEL_SECTIONS); draw(); return; }
      const renameButton = target.closest('[data-preset-rename-start]');
      if (renameButton) { state.renaming = renameButton.dataset.presetRenameStart; state.deleting = null; draw('[data-preset-rename]'); return; }
      const deleteButton = target.closest('[data-preset-delete]');
      if (deleteButton) { state.deleting = deleteButton.dataset.presetDelete; state.renaming = null; draw('[data-preset-delete-keep]'); return; }
      if (target.closest('[data-preset-delete-keep]')) { state.deleting = null; draw(); return; }
      const confirm = target.closest('[data-preset-delete-confirm]');
      if (confirm) {
        const gone = presetList().find(item => item.id === confirm.dataset.presetDeleteConfirm);
        state.deleting = null;
        changePresets(presetList().filter(item => item.id !== confirm.dataset.presetDeleteConfirm));
        if (gone) toast('Deleted ' + gone.name);
        draw();
      }
    });
    body.addEventListener('keydown', event => {
      const rename = event.target.closest?.('[data-preset-rename]');
      if (rename && (event.key === 'Enter' || event.key === 'Escape')) { event.preventDefault(); event.stopPropagation(); finishRename(rename.dataset.presetRename, rename.value, event.key === 'Enter'); return; }
      if (event.target.matches?.('[data-preset-name]') && event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); savePreset(); }
    });
    body.addEventListener('focusout', event => {
      const rename = event.target.closest?.('[data-preset-rename]');
      if (rename && state.renaming === rename.dataset.presetRename && !body.contains(event.relatedTarget)) finishRename(rename.dataset.presetRename, rename.value);
    });
    draw('[data-preset-name]');
  }

  // ── Support capture ──────────────────────────────────────────────────────────────────────────────
  // Cyanview's support capture (firmware 26.11.1rc4 and later): a unit records its network traffic
  // and logs for Cyanview support until a size or time limit or Stop, then keeps one encrypted package
  // until it is downloaded or deleted. The worker downloads it to Downloads › Cyanview captures on the
  // Mac Hubble runs on, since a module page can't download, and Show in Finder opens that folder.
  // Every part of the tab stays where it is in every state: buttons grey out rather than go.
  const capture = { chosen: false, unit: '', units: {}, status: null, saved: null, folder: '', busy: '', timer: null, filter: 'all', target: '', maxMb: 50, maxMinutes: '', storage: 'memory', usb: [] };
  let captureSection = null, captureTabButton = null;
  const captureMounts = {};
  const captureDevices = () => orderedDevices().filter(d => ['RCP', 'RIO', 'Gateway'].includes(d.kind));
  const captureDevice = id => captureDevices().find(d => d.id === id);
  const captureMb = bytes => (bytes / 1e6).toFixed(1) + ' MB';
  const captureClock = ms => { const seconds = Math.floor(ms / 1000); return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'); };
  function captureUnitText(d) {
    const unit = capture.units[d.id];
    if (d.online === false) return 'Offline';
    if (d.online == null && !unit) return 'Not checked yet';
    if (!unit) return 'Checking';
    if (!unit.available) return unit.reason === 'no-capture' ? 'Needs firmware 26.11.1rc4 or later' : 'Not reachable';
    if (unit.phase === 'running') return 'Recording · ' + captureMb(unit.bytes ?? 0);
    if (unit.phase === 'stopping') return 'Building the package';
    if (unit.phase === 'ready') return 'Capture ready';
    return 'Can record';
  }
  const captureCan = id => !!capture.units[id]?.available && captureDevice(id)?.online !== false;
  function captureUnitsMarkup() {
    return captureDevices().map(d => {
      const chosen = d.id === capture.unit, usable = captureCan(d.id), text = captureUnitText(d), recording = capture.units[d.id]?.phase === 'running';
      // Hubble's table (the page kit): the chosen unit is its selected row, one that can't record now is quieted, and a
      // capture that is recording says so as a status.
      return '<tr data-capture-unit="' + esc(d.id) + '" class="' + (chosen ? 'cv-capture-chosen' : '') + (usable ? '' : ' cv-capture-unusable') + '"' + (chosen ? ' aria-selected="true"' : '') + (usable ? '' : ' aria-disabled="true"') + '>' +
        '<td>' + esc(d.name) + '</td><td data-hubble-table-cell="secondary">' + esc(d.kind) + '</td><td><span class="hubble-copyable">' + esc(d.base || d.address || '') + '</span></td>' +
        '<td>' + status(d.online) + '</td>' +
        '<td' + (recording ? ' class="cv-capture-recording"' : '') + '>' + (recording ? '<span data-hubble-status data-tone="failure">' + esc(text) + '</span>' : esc(text)) + '</td></tr>';
    }).join('');
  }
  function renderCapture() {
    if (!captureSection) return;
    if (!capture.unit || !captureDevice(capture.unit)) capture.unit = captureDevices().find(d => captureCan(d.id))?.id ?? captureDevices()[0]?.id ?? '';
    const d = captureDevice(capture.unit), status = capture.status, phase = status?.phase ?? 'idle';
    const running = phase === 'running' || phase === 'stopping', ready = phase === 'ready', usable = !!d && captureCan(d.id), name = d?.name ?? 'the unit';
    const select = captureSection.querySelector('[data-role="capture-unit"]');
    const options = '<option value="" disabled' + (d ? '' : ' selected') + '>Choose a unit</option>' + ['RCP', 'RIO', 'Gateway'].map(kind => {
      const list = captureDevices().filter(item => item.kind === kind);
      return list.length ? '<optgroup label="' + kind + 's">' + list.map(item => '<option value="' + esc(item.id) + '"' + (item.id === capture.unit ? ' selected' : '') + (captureCan(item.id) ? '' : ' disabled') + '>' + esc(item.name + ' · ' + (captureCan(item.id) ? (item.base || item.address || '') : captureUnitText(item).toLowerCase())) + '</option>').join('') + '</optgroup>' : '';
    }).join('');
    if (select.dataset.options !== options) { select.innerHTML = options; select.dataset.options = options; }
    select.disabled = running || !!capture.busy;
    // The button whose command is running says so and keeps its look; the others stay as they were, and one command
    // runs at a time (captureCommand). One that is off says why.
    const verbs = { start: 'Starting…', stop: 'Stopping…', download: 'Downloading…', delete: 'Deleting…' };
    const set = (role, on, why) => {
      const button = captureSection.querySelector('[data-action="' + role + '"]');
      if (!button) return;
      const working = !!capture.busy && role === 'capture-' + capture.busy && !!verbs[capture.busy];
      setButtonBusy(button, working);
      const off = !working && !on;
      if (button.disabled !== off) button.disabled = off;
      setTip(button, off ? why : '');
    };
    // Why this unit can't record, in the words its row uses: Offline, Not checked yet, Needs firmware 26.11.1rc4 or later.
    const noUnit = !d ? 'Choose a unit first' : !usable ? name + ': ' + captureUnitText(d).toLowerCase() : '';
    // What to record, Stop at and where to write are Hubble's controls. Their slots say why they are off.
    const lockedWhy = noUnit || (running ? 'A capture is running on ' + name : ready ? 'Download or delete the capture on ' + name + ' first' : '');
    for (const slot of captureSection.querySelectorAll('[data-slot="capture-what"], [data-slot="capture-size"], [data-slot="capture-where"]')) {
      setTip(slot, lockedWhy);
    }
    set('capture-start', usable && !running && !ready, noUnit || (running ? 'A capture is already running on ' + name : 'Download or delete the capture on ' + name + ' first'));
    set('capture-stop', usable && phase === 'running', noUnit || 'No capture is running');
    set('capture-download', usable && ready, noUnit || (running ? 'Stop the capture first' : 'Nothing to download yet'));
    set('capture-reveal', !!capture.saved, 'Nothing has been downloaded yet');
    set('capture-delete', usable && ready, noUnit || (running ? 'Stop the capture first' : 'There is no capture to delete'));
    const body = captureSection.querySelector('[data-role="capture-units"]');
    const units = captureUnitsMarkup();
    if (body.dataset.markup !== units) { body.innerHTML = units; body.dataset.markup = units; }
    captureSection.querySelector('[data-role="capture-heading"]').textContent = d ? 'Capture on ' + name : 'Choose a unit';
    captureSection.querySelector('[data-role="capture-what-line"]').textContent = capture.filter === 'all' ? 'Everything support needs, without the panel link, web page, broker and cloud tunnel. MQTT is kept separately.' : capture.filter === 'easy' ? 'Only traffic to and from one device: its IP address, and a port if you like.' : 'A tcpdump filter expression, as Cyanview support gives it.';
    const target = captureSection.querySelector('[data-role="capture-target"]');
    target.disabled = capture.filter === 'all' || running || ready;
    target.placeholder = capture.filter === 'all' ? 'Only for One device or Advanced filter' : capture.filter === 'easy' ? 'IP address, such as 10.20.101.5' : 'Such as host 10.0.0.5 and tcp port 80';
    captureSection.querySelector('[data-role="capture-minutes"]').disabled = running || ready;
    captureSection.querySelector('[data-role="capture-usb-line"]').textContent = capture.storage === 'usb' ? (capture.usb.length ? 'Written to ' + (capture.usb[0].label || capture.usb[0].device) : 'No USB drive in ' + name) : 'Kept in ' + name + '’s memory until downloaded';
    const statusLine = captureSection.querySelector('[data-role="capture-status"]');
    statusLine.textContent = phase === 'running' ? 'Recording · ' + captureClock(status.elapsedMs) + ' · stops at ' + captureMb(status.maxBytes) : phase === 'stopping' ? 'Building the package' : ready ? captureStopReasonText(status.stopReason) + ' after ' + captureClock(status.elapsedMs) : phase === 'error' ? 'The capture failed: ' + (status.error || 'unknown error') : d && !usable ? captureUnitText(d) : 'Not started';
    statusLine.dataset.kind = phase === 'running' ? 'recording' : phase === 'error' ? 'failed' : '';
    const file = captureSection.querySelector('[data-role="capture-file"]');
    file.innerHTML = capture.saved ? '<b class="hubble-copyable">' + esc(capture.saved.name) + '</b> in Downloads › Cyanview captures, on the Mac Hubble runs on' : ready ? 'Ready on ' + esc(name) + ' · ' + esc(captureMb(status.archive?.size ?? status.bytes)) + ' · not downloaded yet' : running ? 'Recording on ' + esc(name) : 'No capture on ' + esc(name);
    for (const mounted of Object.values(captureMounts)) mounted?.refresh?.();
  }
  async function captureProbe() {
    if (!moduleBridge || !captureSection || captureSection.hidden) return;
    try {
      const answer = await moduleBridge.captureProbe(captureDevices().filter(d => d.online !== false).map(d => d.id));
      capture.units = answer?.units ?? {};
    } catch { capture.units = {}; }
    // Until a unit is chosen by hand, the first one that can record is the one shown.
    if (!capture.chosen && !captureCan(capture.unit)) capture.unit = captureDevices().find(d => captureCan(d.id))?.id ?? capture.unit;
    renderCapture();
    await captureRead();
  }
  async function captureRead() {
    if (!moduleBridge || !capture.unit || !captureCan(capture.unit)) { capture.status = null; renderCapture(); return; }
    try {
      const answer = await moduleBridge.captureStatus(capture.unit);
      capture.status = answer?.status ?? null; capture.usb = answer?.usb ?? []; capture.folder = answer?.folder ?? '';
      if (answer?.saved) capture.saved = answer.saved;
      const unit = capture.units[capture.unit];
      if (unit && capture.status) { unit.phase = capture.status.phase; unit.bytes = capture.status.bytes; }
    } catch (error) { capture.status = null; }
    renderCapture();
    // A running capture is followed every second; the rest is read when the tab opens.
    clearTimeout(capture.timer);
    if (!captureSection.hidden && ['running', 'stopping'].includes(capture.status?.phase)) capture.timer = setTimeout(captureRead, 1000);
  }
  async function captureCommand(kind, run, done) {
    if (capture.busy) return;
    capture.busy = kind; renderCapture();
    try { await run(); if (done) await captureToast(done); }
    catch (error) { await captureToast(error?.message || 'The unit refused it', 'failure'); }
    finally { capture.busy = ''; await captureRead(); }
  }
  async function captureToast(message, kind = 'success', detail = '') {
    await hubbleToast({ kind, title: message, ...(detail ? { message: detail } : {}) });
  }
  async function captureStart() {
    const d = captureDevice(capture.unit);
    if (!d || capture.busy) return;
    const minutes = String(captureSection.querySelector('[data-role="capture-minutes"]').value).trim(), target = String(captureSection.querySelector('[data-role="capture-target"]').value).trim();
    const filter = capture.filter === 'easy' ? { mode: 'easy', ...(() => { const [ip, port] = target.split(':'); return { ip, ...(port ? { port: Number(port) } : {}) }; })() } : capture.filter === 'advanced' ? { mode: 'advanced', expr: target } : { mode: 'all' };
    const ok = await askFirst({ title: 'Start a capture on ' + d.name + '?', message: d.name + ' (' + (d.base || d.address) + ') records its network traffic and logs until the capture reaches ' + capture.maxMb + ' MB' + (minutes ? ' or ' + minutes + ' minutes' : '') + ' or you press Stop capture. The panel keeps working while it records, but only run a capture on a unit that isn’t on air.', confirmLabel: 'Start capture' });
    if (!ok) return;
    await captureCommand('start', async () => {
      capture.saved = null;
      await moduleBridge.captureStart({ deviceId: d.id, filter, maxMb: capture.maxMb, ...(minutes ? { maxMinutes: Number(minutes) } : {}), ...(capture.storage === 'usb' && capture.usb[0]?.mountpoint ? { storage: capture.usb[0].mountpoint } : {}) });
    }, 'Recording on ' + d.name);
  }
  async function captureDelete() {
    const d = captureDevice(capture.unit);
    if (!d || capture.busy) return;
    const ok = await askFirst({ title: 'Delete the capture on ' + d.name + '?', message: capture.saved ? 'It is saved on this Mac, in Downloads › Cyanview captures.' : 'It hasn’t been downloaded, so it will be gone.', confirmLabel: 'Delete capture', danger: true });
    if (ok) await captureCommand('delete', () => moduleBridge.captureDiscard(d.id), 'Deleted the capture on ' + d.name);
  }
  async function captureDownload() {
    const d = captureDevice(capture.unit);
    if (!d) return;
    await captureCommand('download', async () => {
      const answer = await moduleBridge.captureDownload(d.id);
      capture.saved = answer?.saved ?? null;
      if (capture.saved) await captureToast('Capture saved', 'success', capture.saved.name + ' is in Downloads › Cyanview captures');
    });
  }
  function initializeSupportCaptureTab() {
    const nav = root.querySelector('.hc-tabs'), main = root.querySelector('.hc-main');
    if (!nav || !main || captureSection || !moduleBridge || typeof moduleBridge.captureProbe !== 'function') return;
    captureTabButton = pageTab('capture', 'Support capture', 'hc-capture');
    captureTabButton.textContent = 'Support capture';
    const after = nav.querySelector('[data-tab="firmware"]');
    if (after) after.after(captureTabButton); else nav.append(captureTabButton);
    captureSection = document.createElement('section');
    captureSection.id = 'hc-capture'; captureSection.className = 'hc-panel cv-tab'; captureSection.setAttribute('role', 'tabpanel'); captureSection.setAttribute('aria-labelledby', 'hc-tab-capture'); captureSection.hidden = true;
    captureSection.innerHTML = '<div class="cv-strip hc-toolbar" data-hubble-strip="toolbar" role="toolbar" aria-label="Support capture tools">' +
      '<div data-hubble-group><span data-hubble-label>Unit</span><select data-hubble-field data-hubble-key="capture-unit" data-role="capture-unit" aria-label="Unit"></select></div><span data-hubble-divider></span>' +
      '<div data-hubble-group><button type="button" data-hubble-button="main" data-hubble-key="capture-start" data-busy-verb="Starting" data-action="capture-start" disabled>' + icon('circle') + 'Start capture</button><button type="button" data-hubble-button="quiet" data-hubble-key="capture-stop" data-busy-verb="Stopping" data-action="capture-stop" disabled>' + icon('square') + 'Stop capture</button></div><span data-hubble-divider></span>' +
      '<div data-hubble-group><button type="button" data-hubble-button="quiet" data-hubble-key="capture-download" data-busy-verb="Downloading" data-action="capture-download" disabled>' + icon('download') + 'Download to this Mac</button><button type="button" data-hubble-button="quiet" data-hubble-key="capture-reveal" data-action="capture-reveal" disabled>' + icon('folder') + 'Show in Finder</button></div>' +
      '<span data-hubble-spacer></span><div data-hubble-group><button type="button" data-hubble-button="danger" data-hubble-key="capture-delete" data-busy-verb="Deleting" data-action="capture-delete" disabled>' + icon('trash-2') + 'Delete capture</button></div></div>' +
      '<div class="cv-work cv-padded" data-hubble-region><div class="cv-capture-sheet"><table class="cv-capture-grid" data-hubble-table aria-label="Units"><colgroup><col style="width:200px"><col style="width:100px"><col style="width:180px"><col style="width:160px"><col></colgroup>' +
      '<thead><tr><th scope="col">Unit</th><th scope="col">Type</th><th scope="col">Address</th><th scope="col">Status</th><th scope="col">Capture</th></tr></thead><tbody data-role="capture-units"></tbody></table></div>' +
      '<section class="cv-capture-form" aria-labelledby="hc-capture-heading"><h2 id="hc-capture-heading" data-role="capture-heading">Choose a unit</h2>' +
      '<div class="cv-capture-fields">' +
      '<div class="cv-field"><span class="cv-control-slot" data-slot="capture-what"></span><span class="cv-field-line" data-role="capture-what-line"></span></div>' +
      '<label class="cv-field"><span class="cv-field-label">Device or filter</span><input class="cv-box" data-hubble-field data-hubble-key="capture-target" data-role="capture-target" disabled><span class="cv-field-line"></span></label>' +
      '<div class="cv-field"><span class="cv-control-slot" data-slot="capture-size"></span><span class="cv-inline"><input class="cv-box cv-box-short" data-hubble-field data-hubble-key="capture-minutes" data-role="capture-minutes" inputmode="numeric" placeholder="No limit" aria-label="Stop after minutes"> minutes at most</span></div>' +
      '<div class="cv-field"><span class="cv-control-slot" data-slot="capture-where"></span><span class="cv-field-line" data-role="capture-usb-line"></span></div></div>' +
      '<div class="cv-capture-progress"><span class="cv-control-slot cv-capture-meter" data-slot="capture-meter"></span><span class="cv-capture-status" data-role="capture-status" role="status"></span></div>' +
      '<div class="cv-capture-file"><span class="cv-field-label">File</span><span class="cv-capture-file-value" data-role="capture-file"></span>' +
      '<span class="cv-field-line">The file is encrypted for Cyanview support. Hubble saves it but can’t open it; send it to <span class="hubble-copyable">support@cyanview.com</span>. A unit keeps one capture until it is deleted.</span></div></section></div>';
    main.insertBefore(captureSection, main.querySelector('.hc-global-foot'));
    icons();
    const setSelected = (el, value) => { if (el.getAttribute('aria-selected') !== value) el.setAttribute('aria-selected', value); };
    const show = on => {
      if (!on && captureSection.hidden) return;
      captureSection.hidden = !on; setSelected(captureTabButton, String(on));
      if (on) {
        nav.querySelectorAll('[data-tab]').forEach(el => { if (el !== captureTabButton) setSelected(el, 'false'); });
        root.querySelectorAll('.hc-panel').forEach(el => { if (el !== captureSection && !el.hidden) el.hidden = true; });
        tab = 'capture';
        renderCapture();
        void captureProbe();
      } else clearTimeout(capture.timer);
    };
    captureTabButton.addEventListener('click', () => show(true));
    nav.addEventListener('click', event => { const other = event.target.closest('[data-tab]'); if (other && other !== captureTabButton) show(false); });
    new MutationObserver(() => { if (!captureSection.hidden && nav.querySelector('[data-tab]:not([data-tab="capture"])[aria-selected="true"]')) show(false); }).observe(nav, { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });
    captureSection.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (button?.dataset.action === 'capture-start') void captureStart();
      else if (button?.dataset.action === 'capture-stop') void captureCommand('stop', () => moduleBridge.captureStop(capture.unit), 'Capture stopped');
      else if (button?.dataset.action === 'capture-download') void captureDownload();
      else if (button?.dataset.action === 'capture-reveal' && capture.saved) void captureCommand('reveal', () => moduleBridge.captureReveal(capture.saved.path));
      else if (button?.dataset.action === 'capture-delete') void captureDelete();
      const row = event.target.closest('tr[data-capture-unit]');
      if (row && !button && !capture.busy && !['running', 'stopping'].includes(capture.status?.phase)) { capture.unit = row.dataset.captureUnit; capture.chosen = true; capture.saved = capture.units[capture.unit]?.saved ?? null; renderCapture(); void captureRead(); }
    });
    captureSection.addEventListener('change', event => {
      if (event.target.matches('[data-role="capture-unit"]')) { capture.unit = event.target.value; capture.chosen = true; capture.saved = capture.units[capture.unit]?.saved ?? null; renderCapture(); void captureRead(); }
    });
    const locked = () => ['running', 'stopping', 'ready'].includes(capture.status?.phase ?? '') || !captureCan(capture.unit);
    void segmentedControl(captureSection.querySelector('[data-slot="capture-what"]'), 'What to record', () => ({ value: capture.filter, disabled: locked(), options: [{ value: 'all', label: 'All traffic' }, { value: 'easy', label: 'One device' }, { value: 'advanced', label: 'Advanced filter' }] }), value => { capture.filter = value; renderCapture(); }, 'stacked').then(mounted => { captureMounts.what = mounted; });
    void hubbleStepper({ root: captureSection.querySelector('[data-slot="capture-size"]'), label: 'Stop at', getState: () => ({ value: capture.maxMb, min: 5, max: 3500, step: 5, unit: 'MB', disabled: locked() }), onValueChange: value => { capture.maxMb = value; } }).then(mounted => {
      captureMounts.size = mounted;
    });
    void segmentedControl(captureSection.querySelector('[data-slot="capture-where"]'), 'Write the capture to', () => ({ value: capture.storage, disabled: locked(), options: [{ value: 'memory', label: 'Unit’s memory' }, { value: 'usb', label: 'USB drive' }] }), value => { capture.storage = value; renderCapture(); }, 'stacked').then(mounted => { captureMounts.where = mounted; });
    void hubbleMeter({ root: captureSection.querySelector('[data-slot="capture-meter"]'), label: 'Captured', getState: () => { const status = capture.status; return { value: status ? Math.round((status.phase === 'ready' ? (status.archive?.size ?? status.bytes) : status.bytes) / 1e5) / 10 : 0, min: 0, max: Math.max(5, status?.maxBytes ? status.maxBytes / 1e6 : capture.maxMb), unit: ' MB' }; } }).then(mounted => {
      captureMounts.meter = mounted;
    });
    renderCapture();
  }
  // Each unit's Online / Offline / Not checked follows the page's own connection marks as the worker reports them.
  const syncConnectionsBeforeCapture = syncConnections;
  syncConnections = function(...args) {
    const result = syncConnectionsBeforeCapture(...args);
    const body = captureSection?.querySelector('[data-role="capture-units"]');
    if (body && body.dataset.markup !== captureUnitsMarkup()) renderCapture();
    return result;
  };
  const initializeFirmwareBeforeCapture = initializeFirmwareTab;
  initializeFirmwareTab = function() { initializeFirmwareBeforeCapture(); initializeSupportCaptureTab(); };

  // ── One Configuration page (asked Dec 11 and 12, 2026) ──────────────────────────────────────────
  // Devices, Camera Configuration and the REMI Matrix were three tabs. They are one, Configuration: the cameras on top,
  // with REMI as a lane of their sheet; the cameras Hubble did not set up under them; and the devices below. "So we
  // can discover everything together, cameras on top, devices separated out on the bottom."
  // Its tab is the one Camera Configuration had (data-tab="setup"), so a place saved on any of the three opens it, and a
  // link that asks for Devices or the REMI Matrix lands on it. The two other tabs' buttons stay in the page, hidden:
  // the parts that count on them, or put their own tab after them, find them as before.
  // The sheets of each controller, which were the REMI Matrix tab's By controller view, are a view of Configuration's
  // cameras (View in its toolbar): they show what one controller carries, REMI copies and the REMI panel among it,
  // which the one list of cameras does not. Whether that view stays is the owner's to say.
  const retiredTabs = new Set(['devices', 'discovery', 'assignment']);
  const partNames = { cameras: 'Cameras', devices: 'Devices' };
  // A part's own line, made of the kit's pieces so it has Hubble's look and can become a kit mark with little change:
  // the fold as a real button that says what it folds (aria-expanded, aria-controls), the name as a heading with how
  // many it holds as Hubble's count (data-hubble-count), what needs attention as the strip's text, and the tools that
  // act on that part alone in the same actions strip.
  const partBodyId = { cameras: 'hc-part-cameras', devices: 'hc-part-devices' };
  const partHead = part => '<div class="cv-part-head" data-hubble-strip="actions" data-part-head="' + part + '">' +
    '<button type="button" data-hubble-button="quiet" data-icon-only="true" data-hubble-key="toggle-part:' + part + '" data-action="toggle-part" data-part="' + part + '" aria-expanded="true" aria-controls="' + partBodyId[part] + '" aria-label="Fold ' + partNames[part] + '">' + icon('chevron-down') + '</button>' +
    '<h2 class="cv-part-name" data-hubble-strip-title data-hubble-count="0" data-role="' + part + '-part-name">' + partNames[part] + '</h2><span data-hubble-strip-text data-role="' + part + '-part-summary"></span><span data-hubble-spacer></span></div>';
  const partGroup = part => $(part === 'cameras' ? 'setup-group' : 'device-sheet-group');
  // ── The line between the cameras and the devices (asked Dec 14, 2026) ──
  // "I need to be able to move devices and cameras divider just like I can with advanced buttons": a bar across the page
  // with a grip, as the Button Matrix's Advanced action panel has, dragged up or down. Up gives the devices more room,
  // down gives it to the cameras. Arrow Up and Down move it 24px, as the panel's do, Home and End to its ends, and a
  // double-click puts it back where the page puts it (the devices taking what their rows need, up to under half).
  // Where it is left is kept with the folds, so the page opens with it there. It shows while Cameras is open; folding
  // Devices leaves it where it is.
  const DIVIDER_STEP = 24, DEVICES_MIN = 96, CAMERAS_MIN = 132;
  const partsDivider = () => root.querySelector('.cv-parts-divider');
  /** The tallest the devices can be: the work area less the line, the cameras' least and anything else in between. */
  function devicesMaxHeight() {
    const divider = partsDivider(), list = divider?.parentElement;
    if (!list) return DEVICES_MIN;
    let taken = divider.offsetHeight + CAMERAS_MIN;
    for (const child of list.children) if (child !== divider && child !== partGroup('devices') && child !== partGroup('cameras') && !child.hidden) taken += child.offsetHeight;
    return Math.max(DEVICES_MIN, list.clientHeight - taken);
  }
  // Folding Devices hides its rows and leaves its line and this bar where they were (asked Dec 14, 2026: "when i
  // collapse the devices the divider moves up, it shouldn't it should stay in the same spot"). Folded, the part keeps the
  // height it had: the one the bar was left at, or, if it was never moved, the height it had as it folded (not saved).
  let devicesFoldHeight = null;
  function foldedDevicesHeight() {
    const list = partGroup('devices').parentElement, box = list.getBoundingClientRect(), style = getComputedStyle(list);
    const end = box.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
    return Math.round(end - partGroup('devices').getBoundingClientRect().top);
  }
  const clampDevicesHeight = height => Math.round(Math.min(devicesMaxHeight(), Math.max(DEVICES_MIN, height)));
  function paintPartsDivider() {
    const divider = partsDivider(), group = partGroup('devices');
    if (!divider || !group) return;
    const shown = configurationParts.cameras !== false, folded = configurationParts.devices === false;
    const kept = devicesPartHeight ?? (folded ? devicesFoldHeight : null), sized = shown && kept !== null;
    if (divider.hidden === shown) divider.hidden = !shown;
    divider.parentElement.toggleAttribute('data-devices-sized', sized);
    const height = sized ? kept + 'px' : '';
    if (group.style.height !== height) group.style.height = height;
    const now = Math.round(sized ? kept : group.getBoundingClientRect().height);
    setAttr(divider, 'aria-valuenow', String(now));
    setAttr(divider, 'aria-valuemin', String(DEVICES_MIN));
    setAttr(divider, 'aria-valuemax', String(Math.round(devicesMaxHeight())));
    setAttr(divider, 'aria-valuetext', 'Devices ' + now + ' pixels tall');
  }
  function setDevicesHeight(height, save) {
    const next = height === null ? null : clampDevicesHeight(height);
    if (next !== devicesPartHeight) { devicesPartHeight = next; paintPartsDivider(); }
    if (save) remember();
  }
  function beginPartsDrag(event) {
    const divider = event.target.closest?.('.cv-parts-divider');
    if (!divider || event.button !== 0) return;
    event.preventDefault();
    const pointerId = event.pointerId, startY = event.clientY, startHeight = partGroup('devices').getBoundingClientRect().height;
    let dragging = false;
    divider.setPointerCapture?.(pointerId);
    const move = moveEvent => {
      if (moveEvent.pointerId !== pointerId) return;
      const distance = startY - moveEvent.clientY;
      if (!dragging && Math.abs(distance) < 4) return;
      if (!dragging) { dragging = true; divider.setAttribute('data-dragging', 'true'); }
      setDevicesHeight(startHeight + distance, false);
    };
    const finish = finishEvent => {
      if (finishEvent && finishEvent.pointerId !== undefined && finishEvent.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('blur', finish);
      divider.removeAttribute('data-dragging');
      if (dragging) remember();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('blur', finish);
  }
  root.addEventListener('pointerdown', beginPartsDrag);
  root.addEventListener('dblclick', event => { if (event.target.closest?.('.cv-parts-divider')) setDevicesHeight(null, true); });
  root.addEventListener('keydown', event => {
    if (!event.target.matches?.('.cv-parts-divider')) return;
    const now = partGroup('devices').getBoundingClientRect().height;
    const next = { ArrowUp: now + DIVIDER_STEP, ArrowDown: now - DIVIDER_STEP, Home: DEVICES_MIN, End: devicesMaxHeight() }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setDevicesHeight(next, true);
  });
  function paintConfigurationParts() {
    for (const part of Object.keys(partNames)) {
      const group = partGroup(part), open = configurationParts[part] !== false, button = group?.querySelector('[data-action="toggle-part"]');
      if (!group || !button) continue;
      if (group.hasAttribute('data-part-folded') === open) group.toggleAttribute('data-part-folded', !open);
      setAttr(button, 'aria-expanded', String(open));
      setAttr(button, 'aria-label', (open ? 'Fold ' : 'Show ') + partNames[part]);
      const glyph = open ? 'chevron-down' : 'chevron-right';
      if (button.dataset.glyph !== glyph) { button.dataset.glyph = glyph; button.innerHTML = icon(glyph); icons(); }
    }
    paintPartsDivider();
  }
  function buildConfigurationPage() {
    const tabButton = root.querySelector('#hc-tab-cameras'), panel = root.querySelector('#hc-setup'), strip = panel.querySelector('.cv-strip'), list = panel.querySelector('.hc-controller-list');
    tabButton.dataset.label = 'Configuration';
    tabButton.textContent = 'Configuration';
    tabButton.setAttribute('data-hubble-key', 'tab-configuration');
    for (const old of root.querySelectorAll('#hc-tab-devices, #hc-tab-assignment')) { old.hidden = true; old.tabIndex = -1; }
    root.querySelector('.hc-tabs').prepend(tabButton);
    strip.setAttribute('aria-label', 'Configuration tools');
    // One toolbar: the camera count, then finding devices on the network, then what reaches the devices.
    const found = $('found-summary')?.closest('[data-hubble-group]');
    strip.querySelector('[data-strip="start"]').after(...[$('scan-bar'), found].filter(Boolean));
    // What deletes (Delete camera, Clear workspace) is a group of its own at the toolbar's end, so a narrow toolbar wraps
    // it whole: inside the view tools the two ran over Columns and past the edge from 640px down.
    const destructive = strip.querySelector('[data-strip="view"] > .cv-destructive-end');
    if (destructive) strip.append(destructive);
    // The parts, each under its own line. The devices' own tools go on the Devices line.
    const camerasGroup = partGroup('cameras'), devicesGroup = partGroup('devices');
    camerasGroup.insertAdjacentHTML('afterbegin', partHead('cameras'));
    devicesGroup.insertAdjacentHTML('afterbegin', partHead('devices'));
    // What each fold button folds.
    $('setup-sheet').id = partBodyId.cameras;
    $('device-sheet').id = partBodyId.devices;
    list.classList.add('cv-config-parts');
    list.append(devicesGroup);
    devicesGroup.insertAdjacentHTML('beforebegin', '<div class="cv-parts-divider" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Resize Cameras and Devices" aria-controls="' + partBodyId.devices + '" title="Drag to give Cameras or Devices more room; double-click to put it back"><span aria-hidden="true"></span></div>');
    const devicesHead = devicesGroup.querySelector('.cv-part-head'), undoRemoval = $('devices-strip').querySelector('[data-action="undo-remove-device"]');
    if (undoRemoval) { const group = document.createElement('div'); group.setAttribute('data-hubble-group', ''); group.append(undoRemoval); devicesHead.append(group); }
    // The page has one text size, and its control is on the toolbar with the cameras' zoom (ui-text-size.js). The
    // Devices sheet zooms on its own, so its zoom comes to its line, without a second text-size control.
    const devicesSize = $('devices-strip').querySelector('[data-strip="size"]');
    devicesSize?.querySelector('[data-text-size]')?.remove();
    for (const tools of [$('devices-view-tools'), devicesSize, action('review-setup-clear')?.closest('[data-hubble-group]')]) if (tools) devicesHead.append(tools);
    icons();
    paintConfigurationParts();
  }
  // ── A workspace saved before Configuration ──
  // It kept a layout for the REMI Matrix's own sheet: the widths of Master RCP and of each RCP's column, and which
  // of them were hidden. Those columns are Configuration's REMI lane now, so what was set for them there comes with
  // them, where Configuration has nothing of its own for that column. It is told by Configuration's layout having no
  // lane order: this version always saves one. The old sheet's layout is left in the saved file as it was.
  const remiLaneColumn = field => field === 'remiMaster' || String(field).startsWith('remi:');
  const restoreLayoutsBeforeConfiguration = restoreCameraLayouts;
  restoreCameraLayouts = function(data) {
    restoreLayoutsBeforeConfiguration(data);
    if (Array.isArray(data.cameraLayouts?.[cameraSetupSheet]?.laneOrder)) return;
    const layout = cameraLayout(cameraSetupSheet), matrix = cameraLayouts.get(allCamerasSheet);
    for (const [field, size] of Object.entries(matrix?.columns ?? {})) if (remiLaneColumn(field) && layout.columns[field] === undefined) layout.columns[field] = size;
    for (const field of hiddenCameraColumnsByDevice[allCamerasSheet] ?? []) if (remiLaneColumn(field)) hiddenCameraColumns(cameraSetupSheet).add(field);
  };
  const initializeBeforeConfiguration = initializeDeviceWorkflow;
  initializeDeviceWorkflow = function() { initializeBeforeConfiguration(); buildConfigurationPage(); };
  const setTabBeforeConfiguration = setTab;
  setTab = function(next, save = true) {
    // What asks for Devices or the matrix wants the cameras over the devices, not the sheets of each controller.
    if (retiredTabs.has(next)) { remiByController = false; next = 'setup'; }
    return setTabBeforeConfiguration(next, save);
  };
  // What each part holds, on its line: the cameras and what stops any of them, and the devices.
  const cameraNeedsController = camera => unassigned(camera) && !cameraWaits(camera);
  function paintPartSummaries() {
    const rows = assignmentRows(), none = rows.filter(cameraNeedsController).length, waiting = rows.filter(camera => unassigned(camera) && cameraWaits(camera)).length;
    // Every kind of thing that stops a camera is counted, since its Sync cell can only say the first.
    const incomplete = rows.filter(camera => !camera.removeStaged && camera.model === 'Choose model…').length, taken = rows.filter(camera => numberTakenOn(camera)).length;
    // How many there are is the count on the part's name. The line beside it says only what needs something.
    const count = (part, total, word) => { const name = $(part + '-part-name'); setAttr(name, 'data-hubble-count', total); setAttr(name, 'aria-label', partNames[part] + ', ' + total + ' ' + word); };
    count('cameras', rows.length, rows.length === 1 ? 'camera' : 'cameras');
    setText($('cameras-part-summary'), [none ? none + (none === 1 ? ' needs a controller' : ' need a controller') : '', waiting ? waiting + ' waiting for a device' : '',
      incomplete ? incomplete + (incomplete === 1 ? ' needs a model' : ' need a model') : '', taken ? taken + (taken === 1 ? ' has a number its device already uses' : ' have a number their device already uses') : ''].filter(Boolean).join(' · '));
    // A camera whose Type is Master with no Master RCP chosen: the Master RCP box at the top is what is missing, so it
    // is marked.
    const masterBox = root.querySelector('[data-role="master-rcp"]'), needsMaster = rows.some(camera => camera.followMaster === true && unassigned(camera) && !cameraWaits(camera));
    if (masterBox && (masterBox.getAttribute('aria-invalid') === 'true') !== needsMaster) { if (needsMaster) masterBox.setAttribute('aria-invalid', 'true'); else masterBox.removeAttribute('aria-invalid'); }
    const planned = blankDeviceList().length, offline = devices.filter(d => d.online === false).length;
    count('devices', devices.length, devices.length === 1 ? 'device' : 'devices');
    setText($('devices-part-summary'), [planned ? planned + ' planned' : '', offline ? offline + ' offline' : '', cameraDeviceShown].filter(Boolean).join(' · '));
  }
  // Choosing a camera marks its device's row in Devices, and the Devices line names it: on a long show that row is
  // out of sight (Dec 12, 2026).
  let cameraDeviceShown = '';
  function markCameraDevice(cameraId) {
    const camera = cameraId ? cameras.find(row => row.id === cameraId) : null, own = camera ? cameraOwnDevice(camera) : null;
    cameraDeviceShown = camera && own ? 'Camera ' + camera.number + ' is on ' + own.name : '';
    const id = own && device(own.id) ? own.id : '';
    if (id && id !== selectedDeviceId) { selectedDeviceId = id; paintDeviceSheet(); }
    paintPartSummaries();
  }
  const syncBeforeConfiguration = syncSummary;
  syncSummary = function() { syncBeforeConfiguration(); paintConfigurationParts(); paintPartSummaries(); };
  root.addEventListener('click', event => {
    const button = event.target.closest?.('button[data-action="toggle-part"]');
    if (!button) return;
    const part = button.dataset.part;
    // Devices folding keeps the height it has now, so its line stays where it is (see devicesFoldHeight).
    // It is measured to the end of the parts' box, not its own end: with the bar never moved the cameras take only what their
    // rows need, and folded, the cameras take the rest, which would move the line by the room left under the devices.
    if (part === 'devices') devicesFoldHeight = configurationParts.devices !== false ? foldedDevicesHeight() : null;
    configurationParts[part] = configurationParts[part] === false;
    paintConfigurationParts();
    // A sheet shown again is measured again: its pinned headings and frozen columns are laid out for its box.
    if (configurationParts[part]) { if (part === 'cameras') renderCameras(); else renderDeviceSheet(); }
    remember();
  });

  // ----- One part of the page in a window of its own (Nov 27, 2026) -----
  // Right-click Cyanview in Hubble's sidebar, and Open in its own window › offers each part of this page
  // (window-parts.ts). Its window gets the part as `view` and shows only that part under the page's header, with no
  // tabs. Edits there save and follow like any other copy's. Where that window is (its sorts, open controllers and
  // filter) is its own and never saved, so the whole page opens where the operator left it. A link to another part,
  // such as Defaults beside a device type, opens that part's window. The Setup tour walks the whole page, so it stays
  // in the whole page.
  const partWindow = typeof moduleBridge?.view === 'string';
  // A window kept from before Configuration shows Devices or the REMI Matrix, which are Configuration now.
  const partView = partWindow && ['devices', 'assignment'].includes(moduleBridge.view) ? 'setup' : moduleBridge?.view;
  const shownPart = partWindow && windowParts.some(part => part.view === partView) ? partView : null;
  function openPartWindow(view) {
    const part = windowParts.find(item => item.view === view);
    if (!part || !moduleBridge?.canOpenWindows) return;
    moduleBridge.openWindow(part.view, part.title).catch(() => toast('Hubble could not open ' + part.title + ' in its own window.'));
  }
  if (partWindow) {
    root.classList.add('cv-part-window');
    const nav = root.querySelector('.hc-tabs');
    nav.hidden = true;
    // The tabs can't be seen, but a link may still click one, as Defaults beside a device type does.
    nav.addEventListener('click', event => {
      const button = event.target.closest?.('[data-tab]');
      if (!button) return;
      const wanted = windowPartOfTab(button.dataset.tab);
      if (shownPart && wanted === shownPart) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (wanted) openPartWindow(wanted);
    }, true);
    const gone = document.createElement('p');
    gone.className = 'cv-part-gone';
    gone.setAttribute('role', 'status');
    gone.textContent = 'This part of the page is no longer here.';
    gone.hidden = shownPart !== null;
    root.querySelector('.hc-main').insertBefore(gone, root.querySelector('.hc-global-foot'));
    // This window shows its own part whatever asks for another tab: the page's first drawing, a saved place being
    // put back, or a link. It never saves which tab it is on.
    const setTabBeforePart = setTab;
    setTab = function(next, save = true) {
      const wanted = windowPartOfTab(next);
      if (save && wanted && wanted !== shownPart) openPartWindow(wanted);
      setTabBeforePart(shownPart && wanted === shownPart ? next : windowPartTabs[shownPart ?? 'setup'][0], false);
      // Firmware and Defaults draw their own panels, which the page's tabs don't know.
      if (shownPart === 'firmware' || shownPart === 'defaults' || shownPart === 'projects') root.querySelector('#hc-' + shownPart).hidden = false;
      // Panel settings and Support capture draw their own panels too, and draw them when shown.
      if (shownPart === 'panel' || shownPart === 'capture') root.querySelector(shownPart === 'panel' ? '#hc-tab-panel' : '#hc-tab-capture')?.click();
      if (!shownPart) for (const panel of root.querySelectorAll('.hc-panel')) panel.hidden = true;
    };
    // Where the page is belongs to the whole page.
    const savePageViewOfPage = savePageView;
    savePageView = function() {};
    // A plan last saved before 0.1.112 holds where the whole page was left, and this window's first save leaves it
    // out of the plan, so it is kept for the whole page as the whole page's own first save would keep it.
    const withPageViewBeforePart = withPageView;
    withPageView = function(uiState, view, saved = false) {
      if (saved && heldPlace(uiState)) savePageViewOfPage(splitUiState(uiState).view);
      return withPageViewBeforePart(uiState, view, saved);
    };
    // The Setup tour goes from part to part, so it starts only in the whole page, and its progress is saved there.
    setupTourToggle.hidden = true;
    showTourStop = function() {};
    saveSetupGuide = function() {};
  }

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

  initializeDeviceWorkflow();initializeFirmwareTab();syncFilter();renderLans();renderCameras();setTab('devices',false);restore(window.openai?.widgetState);
  if(moduleBridge)void initializeBackend();else root.hidden=false;
  window.addEventListener('openai:set_globals',event=>{const snapshot=event.detail?.globals?.widgetState;if(snapshot&&JSON.stringify(snapshot.privateContent)!==lastSavedPrivateContent)restore(snapshot);});
  if(globalThis.Tweak){const tweak=new globalThis.Tweak({container:root,onChange:updateDesign});tweak.addSelect(ui,'density',{label:'Row density',options:['Compact','Comfortable']});tweak.addToggle(ui,'serials',{label:'Use full device serials'});}
})();
